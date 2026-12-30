import {
  pcMobileSignedTransportSigningTextV1, type PcMobileArtifactTransferV1, type PcMobileCollaborationMessageV1,
  type PcMobileSignedTransportEnvelopeV1, type PcMobileSignedTransportUnsignedV1,
  type RemoteArtifactPreparationV1, type RemoteArtifactSelectionV1,
} from "@ling-stack/contracts";
import {
  canonicalizeJson, connectPairedArtifactRelayV1, remoteArtifactGrantV1,
  type LingServerControlClientV1, type PcMobilePairAuthorityV1, type PcMobileReceiptCryptoV1,
} from "@ling-stack/remote-protocol";
import type { RemoteClock, RemoteEntropy } from "./types.js";

type Outbound = Omit<PcMobileCollaborationMessageV1, "senderId" | "sequence" | "createdAt"> & { readonly createdAt?: string };

export interface RemoteArtifactReceiverV1 {
  readonly preparation: RemoteArtifactPreparationV1;
  readonly now: () => string;
  readonly check: () => void;
  readonly sendMessage: (message: Outbound) => Promise<PcMobileSignedTransportEnvelopeV1>;
}

export type RemoteArtifactReceiverFactoryV1 = (options: RemoteArtifactReceiverV1) =>
  (envelope: PcMobileSignedTransportEnvelopeV1) => Promise<PcMobileArtifactTransferV1 | undefined>;

interface Options {
  readonly preparation: RemoteArtifactPreparationV1;
  readonly selection: RemoteArtifactSelectionV1;
  readonly client: LingServerControlClientV1;
  readonly pair: PcMobilePairAuthorityV1;
  readonly crypto?: PcMobileReceiptCryptoV1;
  readonly entropy: RemoteEntropy;
  readonly clock: RemoteClock;
  readonly signal: AbortSignal;
  readonly current: () => boolean;
  readonly receiver: RemoteArtifactReceiverFactoryV1;
}

const signingBytes = (unsigned: PcMobileSignedTransportUnsignedV1) =>
  new TextEncoder().encode(pcMobileSignedTransportSigningTextV1(unsigned));

/** Verify PC envelopes before staging and sign only the Mobile responses for this reviewed grant. */
export async function receivePairedArtifact(options: Options): Promise<PcMobileArtifactTransferV1> {
  const { preparation, selection, client, pair, clock, entropy, signal } = options;
  const { relay, offer } = preparation;
  const grant = remoteArtifactGrantV1(preparation, selection);
  const deadline = Math.min(Date.parse(offer.expiresAt), Date.parse(relay.expiresAt));
  let open = true;
  const active = () => open && !signal.aborted && options.current() && Date.parse(clock.now()) < deadline;
  const check = () => { if (!active()) throw new Error("artifact_route_changed"); };
  check();
  let fail!: (error: Error) => void;
  let done!: (transfer: PcMobileArtifactTransferV1) => void;
  const completion = new Promise<PcMobileArtifactTransferV1>((resolve, reject) => { done = resolve; fail = reject; });
  const adapter = await connectPairedArtifactRelayV1({
    client, relay, binding: grant.binding, authorizationSignal: signal, crypto: options.crypto,
    authorization: () => active() ? grant : undefined, onFailure: fail,
  }, pair);
  let pcSequence = 0;
  let mobileSequence = 0;
  const nonces = new Set<string>();
  const expiry = setTimeout(() => fail(new Error("artifact_route_expired")), Math.max(1, deadline - Date.parse(clock.now())));
  try {
    check();
    const receive = options.receiver({
      preparation, check, now: () => clock.now(),
      async sendMessage(input) {
        check();
        if (input.kind !== (mobileSequence === 0 ? "artifact_accept" : "artifact_complete") || mobileSequence >= 2
          || input.collaborationId !== grant.collaborationId || canonicalizeJson(input.task) !== canonicalizeJson(selection.task)) {
          throw new Error("artifact_response_mismatch");
        }
        const sequence = ++mobileSequence;
        const createdAt = input.createdAt ?? clock.now();
        const unsigned: PcMobileSignedTransportUnsignedV1 = {
          schemaVersion: "1.0", transportId: await entropy.randomId("artifact"), nonce: await entropy.randomId("nonce"),
          collaborationId: grant.collaborationId, senderId: grant.mobileId, senderKind: "mobile", senderEpoch: grant.mobileEpoch,
          recipientId: grant.pcId, recipientKind: "pc", recipientEpoch: grant.pcEpoch, sequence, createdAt,
          targetDeviceId: selection.task.targetDeviceId, targetConnectionRevision: selection.task.targetConnectionRevision,
          message: { ...input, senderId: grant.mobileId, sequence, createdAt },
        };
        check();
        const signature = await pair.sign(signingBytes(unsigned));
        check();
        const envelope = { ...unsigned, signature };
        await adapter.send(envelope);
        return envelope;
      },
    });
    adapter.onEnvelope(async envelope => {
      check();
      const { signature, ...unsigned } = envelope;
      const { message, sequence, nonce } = unsigned;
      if (sequence !== pcSequence + 1 || nonces.has(nonce)
        || canonicalizeJson(message.task) !== canonicalizeJson(selection.task)
        || (sequence === 1 ? message.kind !== "artifact_offer" || canonicalizeJson(message.payload) !== canonicalizeJson(offer)
          : message.kind !== "artifact_chunk")
        || !await pair.verifyPeer(signingBytes(unsigned), signature)) throw new Error("invalid_signed_artifact");
      check();
      pcSequence = sequence;
      nonces.add(nonce);
      const result = await receive(envelope);
      if (result) {
        check();
        if (mobileSequence !== 2 || result.state !== "verified" || result.transferId !== offer.transferId) throw new Error("artifact_unverified");
        done(result);
      }
    });
    return await completion;
  } finally {
    open = false;
    clearTimeout(expiry);
    adapter.close();
  }
}
