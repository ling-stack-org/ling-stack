import type { LingServerRelayChannelV1 } from "@ling-stack/contracts";
import {
  canonicalJsonBytes, canonicalizeJson, decodeBase64Url, domainSeparatedCanonicalBytes, encodeBase64Url, equalBytes,
} from "./canonical.js";
import { hmacSha256 } from "./hmac.js";
import type { LingServerControlClientV1 } from "./ling-server-control-client.js";
import { PcMobileOwnerReceiptRelay, type PcMobileOwnerReceiptRelayGrantV1 } from "./pc-mobile-owner-receipt-relay.js";
import { deriveReceiptKeyV1, webPcMobileReceiptCryptoV1, type PcMobileReceiptCryptoV1 } from "./pc-mobile-receipt-crypto.js";
import { parseJsonInput } from "./validation/json-input.js";

import type { PcMobilePairAuthorityV1 } from "./pc-mobile-pair-authority.js";
export type { PcMobilePairAuthorityV1 as PcMobileReceiptPairAuthorityV1, PcMobilePairingV1 as PcMobileReceiptPairingV1 } from "./pc-mobile-pair-authority.js";

type Grant = Omit<PcMobileOwnerReceiptRelayGrantV1, "key">;
export interface PcMobilePairedReceiptRelayOptionsV1 {
  readonly client: LingServerControlClientV1;
  readonly relay: LingServerRelayChannelV1;
  readonly authorization: () => Grant | undefined;
  readonly crypto?: PcMobileReceiptCryptoV1;
  readonly timeoutMs?: number;
  readonly onFailure?: (error: Error) => void;
  readonly authorizationSignal?: AbortSignal;
}

type PublicShare = { publicKey: string; nonce: string };
type Phase = "offer" | "accept" | "finish";
const protocol = "ling-owner-receipt-agreement-v1";

function checkEncoded(value: unknown, length: number): string {
  if (typeof value !== "string" || decodeBase64Url(value).length !== length) throw new Error("Invalid owner receipt handshake field");
  return value;
}

function parseFrame(encoded: string, phase: Phase): Record<string, unknown> {
  if (encoded.length > 2048) throw new Error("Owner receipt handshake frame exceeds its byte limit");
  const value = parseJsonInput(decodeBase64Url(encoded), 1536);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid owner receipt handshake frame");
  const record = value as Record<string, unknown>;
  const keys = phase === "finish" ? ["v", "phase", "confirm"] : ["v", "phase", "publicKey", "nonce", "signature", ...(phase === "accept" ? ["confirm"] : [])];
  if (record.v !== 1 || record.phase !== phase || Object.keys(record).length !== keys.length || keys.some(key => !(key in record))) {
    throw new Error("Unexpected owner receipt handshake version or phase");
  }
  return record;
}

function publicShare(frame: Record<string, unknown>): PublicShare {
  const publicKey = checkEncoded(frame.publicKey, 65);
  if (decodeBase64Url(publicKey)[0] !== 4) throw new Error("Expected uncompressed P-256 public key");
  return { publicKey, nonce: checkEncoded(frame.nonce, 32) };
}

function confirmation(secret: Uint8Array, transcript: Uint8Array, role: "pc" | "mobile"): Uint8Array {
  const key = deriveReceiptKeyV1(secret, transcript, role + "-finished");
  const result = hmacSha256(key, transcript);
  key.fill(0);
  return result;
}

/** Opens a fresh, explicitly authorized receipt relay using the identities from an active Gateway pairing. */
export async function connectPairedOwnerReceiptRelayV1(options: PcMobilePairedReceiptRelayOptionsV1, pair: PcMobilePairAuthorityV1): Promise<PcMobileOwnerReceiptRelay> {
  const { client, relay } = options;
  const crypto = options.crypto ?? webPcMobileReceiptCryptoV1();
  const timeout = options.timeoutMs ?? 15_000;
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120_000) throw new Error("Invalid owner receipt handshake timeout");
  const until = Date.now() + timeout;
  const revocationSignals = [pair.revocation, options.authorizationSignal].filter((signal): signal is AbortSignal => !!signal);
  if (relay.state !== "open" || relay.lastServerSequence !== 0 || relay.serverId !== client.serverId) throw new Error("Owner receipt agreement needs a fresh authenticated relay");
  const scope = () => {
    if (revocationSignals.some(signal => signal.aborted)) throw new Error("Paired owner receipt route is not authorized");
    const auth = options.authorization();
    const binding = pair.read();
    if (!auth || !auth.collaborationId || !binding || auth.serverId !== relay.serverId || auth.pcId === auth.mobileId) {
      throw new Error("Paired owner receipt route is not authorized");
    }
    const localId = pair.role === "pc" ? auth.pcId : auth.mobileId;
    const localEpoch = pair.role === "pc" ? auth.pcEpoch : auth.mobileEpoch;
    const pcInitiates = relay.initiatorPeerId === auth.pcId && relay.initiatorPeerEpoch === auth.pcEpoch
      && relay.responderPeerId === auth.mobileId && relay.responderPeerEpoch === auth.mobileEpoch;
    const mobileInitiates = relay.initiatorPeerId === auth.mobileId && relay.initiatorPeerEpoch === auth.mobileEpoch
      && relay.responderPeerId === auth.pcId && relay.responderPeerEpoch === auth.pcEpoch;
    if (client.peerId !== localId || client.peerEpoch !== localEpoch || (!pcInitiates && !mobileInitiates)) {
      throw new Error("Paired owner receipt peer identity differs from the authorized relay");
    }
    return { authorization: auth, binding, relayId: relay.relayId, routeId: relay.routeId };
  };
  const initial = scope();
  const fixed = canonicalizeJson(initial);
  const peerId = pair.role === "pc" ? initial.authorization.mobileId : initial.authorization.pcId;
  const peerEpoch = pair.role === "pc" ? initial.authorization.mobileEpoch : initial.authorization.pcEpoch;
  const check = () => {
    if (Date.now() >= until) throw new Error("Owner receipt handshake timed out");
    if (canonicalizeJson(scope()) !== fixed) throw new Error("Owner receipt authorization changed during handshake");
  };
  let cursor = 0;
  let senderSequence = 0;
  const send = async (data: Record<string, unknown>) => {
    const nonce = encodeBase64Url(await crypto.randomBytes(32));
    check();
    const frame = await client.sendRelay({ relayId: relay.relayId, toPeerId: peerId, senderSequence: ++senderSequence, nonce,
      payloadBase64Url: encodeBase64Url(canonicalJsonBytes({ v: 1, ...data })) });
    return frame.serverSequence;
  };
  const receive = async (phase: Phase) => {
    while (true) {
      check();
      const page = await client.pollRelay(relay.relayId, cursor, 4);
      check();
      for (const frame of page.frames) {
        cursor = frame.serverSequence;
        if (frame.fromPeerId === client.peerId) continue;
        if (frame.routeId !== relay.routeId || frame.fromPeerId !== peerId || frame.fromPeerEpoch !== peerEpoch || frame.toPeerId !== client.peerId) {
          throw new Error("Invalid owner receipt handshake sender");
        }
        return parseFrame(frame.payloadBase64Url, phase);
      }
      if (!page.hasMore) await new Promise(resolve => setTimeout(resolve, Math.min(100, Math.max(1, until - Date.now()))));
    }
  };
  const local = await crypto.createAgreement();
  let shared: Uint8Array | undefined;
  try {
    const self = { publicKey: encodeBase64Url(local.publicKey), nonce: encodeBase64Url(await crypto.randomBytes(32)) };
    let pc: PublicShare;
    let mobile: PublicShare;
    let peerResponse: Record<string, unknown> | undefined;
    if (pair.role === "pc") {
      pc = self;
      const signature = await pair.sign(domainSeparatedCanonicalBytes(protocol + "-offer", { scope: initial, pc }));
      await send({ phase: "offer", ...pc, signature });
      peerResponse = await receive("accept");
      mobile = publicShare(peerResponse);
    } else {
      const incoming = await receive("offer");
      pc = publicShare(incoming);
      if (!await pair.verifyPeer(domainSeparatedCanonicalBytes(protocol + "-offer", { scope: initial, pc }), checkEncoded(incoming.signature, 64))) {
        throw new Error("Paired Gateway signature did not authenticate the receipt key offer");
      }
      mobile = self;
    }
    const transcript = domainSeparatedCanonicalBytes(protocol, { scope: initial, pc, mobile });
    if (peerResponse && !await pair.verifyPeer(transcript, checkEncoded(peerResponse.signature, 64))) {
      throw new Error("Paired Mobile signature did not authenticate the receipt key acceptance");
    }
    shared = await local.deriveSecret(decodeBase64Url(pair.role === "pc" ? mobile.publicKey : pc.publicKey));
    if (shared.length !== 32) throw new Error("Invalid P-256 shared secret");
    const mobileProof = confirmation(shared, transcript, "mobile");
    const pcProof = confirmation(shared, transcript, "pc");
    if (peerResponse) {
      if (!equalBytes(mobileProof, decodeBase64Url(checkEncoded(peerResponse.confirm, 32)))) throw new Error("Mobile receipt key confirmation failed");
      cursor = await send({ phase: "finish", confirm: encodeBase64Url(pcProof) });
    } else {
      const signature = await pair.sign(transcript);
      await send({ phase: "accept", ...mobile, signature, confirm: encodeBase64Url(mobileProof) });
      const finish = await receive("finish");
      if (!equalBytes(pcProof, decodeBase64Url(checkEncoded(finish.confirm, 32)))) throw new Error("Gateway receipt key confirmation failed");
    }
    check();
    let key: Uint8Array | undefined = deriveReceiptKeyV1(shared, transcript, "traffic-root");
    const releaseKey = () => { key?.fill(0); key = undefined; };
    const initiator = relay.initiatorPeerId === client.peerId;
    return new PcMobileOwnerReceiptRelay({
      ...options, crypto, afterServerSequence: cursor,
      relay: { ...relay, lastServerSequence: cursor,
        lastInitiatorSequence: initiator ? senderSequence : cursor - senderSequence,
        lastResponderSequence: initiator ? cursor - senderSequence : senderSequence },
      releaseKey, revocationSignals,
      getGrant: () => {
        if (!key) return undefined;
        try {
          if (canonicalizeJson(scope()) === fixed) return { ...initial.authorization, key };
        } catch (error) {
          releaseKey();
          throw error;
        }
        releaseKey();
        return undefined;
      },
    });
  } finally {
    shared?.fill(0);
    await local.close();
  }
}
