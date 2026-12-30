import { decodeBase64Url, domainSeparatedCanonicalBytes, encodeBase64Url } from "./canonical.js";

import { webPcMobileReceiptCryptoV1, type PcMobileReceiptCryptoV1 } from "./pc-mobile-receipt-crypto.js";

export const LING_SERVER_RELAY_CIPHER_VERSION_V1 = 1 as const;
export const LING_SERVER_RELAY_CIPHER_IV_BYTES_V1 = 12 as const;
export const LING_SERVER_RELAY_CIPHER_TAG_BYTES_V1 = 16 as const;

export interface LingServerRelayCipherContextV1 {
  readonly serverId: string;
  readonly routeId: string;
  readonly relayId: string;
  readonly fromPeerId: string;
  readonly toPeerId: string;
  readonly senderSequence: number;
  readonly nonce: string;
}

export interface LingServerRelayCipherInputV1 {
  readonly key: Uint8Array;
  readonly plaintext: Uint8Array;
  readonly context: LingServerRelayCipherContextV1;
  readonly crypto?: Crypto;
  readonly aead?: PcMobileReceiptCryptoV1;
}

export interface LingServerRelayDecipherInputV1 {
  readonly key: Uint8Array;
  readonly payloadBase64Url: string;
  readonly context: LingServerRelayCipherContextV1;
  readonly crypto?: Crypto;
  readonly aead?: PcMobileReceiptCryptoV1;
}

export type LingServerRelayCipherErrorCodeV1 = "invalid_key" | "invalid_payload" | "authentication_failed";

export class LingServerRelayCipherError extends Error {
  constructor(readonly code: LingServerRelayCipherErrorCodeV1, message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = "LingServerRelayCipherError";
  }
}

/**
 * Encrypt a peer-to-peer relay payload before it reaches the server.
 *
 * The relay server only sees the returned base64url bytes.  The route and
 * sequence metadata is authenticated as AAD, so a frame cannot be moved to a
 * different channel, peer pair, or sender sequence without failing open().
 */
export async function sealLingServerRelayPayloadV1(input: LingServerRelayCipherInputV1): Promise<string> {
  assertKey(input.key);
  assertContext(input.context);
  const aead = input.aead ?? webPcMobileReceiptCryptoV1(requireCrypto(input.crypto));
  const iv = await aead.randomBytes(LING_SERVER_RELAY_CIPHER_IV_BYTES_V1);
  if (iv.byteLength !== LING_SERVER_RELAY_CIPHER_IV_BYTES_V1) throw new LingServerRelayCipherError("invalid_payload", "Invalid relay IV length");
  const aad = cipherContextBytes(input.context);
  const ciphertext = await aead.encrypt(input.key, iv, aad, input.plaintext);
  const encoded = new Uint8Array(1 + iv.byteLength + ciphertext.byteLength);
  encoded[0] = LING_SERVER_RELAY_CIPHER_VERSION_V1;
  encoded.set(iv, 1);
  encoded.set(new Uint8Array(ciphertext), 1 + iv.byteLength);
  return encodeBase64Url(encoded);
}

/** Decrypt and authenticate a payload received from the opaque relay. */
export async function openLingServerRelayPayloadV1(input: LingServerRelayDecipherInputV1): Promise<Uint8Array> {
  assertKey(input.key);
  assertContext(input.context);
  let encoded: Uint8Array;
  try {
    encoded = decodeBase64Url(input.payloadBase64Url);
  } catch (error) {
    throw new LingServerRelayCipherError("invalid_payload", "Relay ciphertext is not canonical base64url", { cause: error });
  }
  const minimum = 1 + LING_SERVER_RELAY_CIPHER_IV_BYTES_V1 + LING_SERVER_RELAY_CIPHER_TAG_BYTES_V1;
  if (encoded.length < minimum || encoded[0] !== LING_SERVER_RELAY_CIPHER_VERSION_V1) {
    throw new LingServerRelayCipherError("invalid_payload", "Relay ciphertext version or length is invalid");
  }
  const iv = encoded.slice(1, 1 + LING_SERVER_RELAY_CIPHER_IV_BYTES_V1);
  const ciphertext = encoded.slice(1 + LING_SERVER_RELAY_CIPHER_IV_BYTES_V1);
  const aad = cipherContextBytes(input.context);
  try {
    const aead = input.aead ?? webPcMobileReceiptCryptoV1(requireCrypto(input.crypto));
    return await aead.decrypt(input.key, iv, aad, ciphertext);
  } catch (error) {
    throw new LingServerRelayCipherError("authentication_failed", "Relay ciphertext authentication failed", { cause: error });
  }
}

function cipherContextBytes(context: LingServerRelayCipherContextV1): Uint8Array {
  return domainSeparatedCanonicalBytes("ling-server-relay-payload-v1", context);
}

function assertKey(key: Uint8Array): void {
  if (!(key instanceof Uint8Array) || key.byteLength !== 32) {
    throw new LingServerRelayCipherError("invalid_key", "Relay AES-GCM key must be exactly 32 bytes");
  }
}

function assertContext(context: LingServerRelayCipherContextV1): void {
  if (!context || typeof context !== "object"
    || !nonEmpty(context.serverId) || !nonEmpty(context.routeId) || !nonEmpty(context.relayId)
    || !nonEmpty(context.fromPeerId) || !nonEmpty(context.toPeerId) || !Number.isSafeInteger(context.senderSequence)
    || context.senderSequence <= 0 || !nonEmpty(context.nonce)) {
    throw new LingServerRelayCipherError("invalid_payload", "Relay cipher context is invalid");
  }
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512;
}

function requireCrypto(candidate?: Crypto): Crypto {
  const crypto = candidate ?? globalThis.crypto;
  if (!crypto?.subtle || typeof crypto.getRandomValues !== "function") {
    throw new LingServerRelayCipherError("invalid_payload", "Web Crypto AES-GCM is unavailable");
  }
  return crypto;
}
