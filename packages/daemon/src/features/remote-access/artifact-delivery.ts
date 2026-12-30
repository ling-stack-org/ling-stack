import { createHash, createPublicKey, randomUUID, verify } from "node:crypto";
import type {
  PcMobileArtifactTransferV1, RemoteArtifactPreparationV1, RemoteArtifactSelectionV1,
} from "@ling-stack/contracts";
import {
  PcMobileArtifactTransferManager, PcMobileArtifactTransportCoordinatorV1, PcMobileSignedTransportManager,
  PcMobileSignedTransportRuntime, SqlitePcMobileArtifactTransferStore, pcMobileSignedTransportSigningBytesV1,
  type PcMobileArtifactTargetChannelV1,
} from "@ling-stack/core";
import {
  canonicalizeJson, remoteArtifactGrantV1, validateRemoteArtifactPreparationV1, validateRemoteArtifactSelectionV1,
  type LingServerControlClientV1, type PcMobileArtifactRelay,
} from "@ling-stack/remote-protocol";
import type { OwnerReceiptServerSelection, OwnerReceiptStore } from "./owner-receipt-store.js";
import type { RemotePairingAuthService } from "./pairing-auth-service.js";

export interface PairedArtifactOffer {
  readonly selection: RemoteArtifactSelectionV1;
  readonly bytes: Uint8Array;
  readonly targetChannel: PcMobileArtifactTargetChannelV1;
}

interface Options {
  readonly auth: RemotePairingAuthService;
  readonly store: OwnerReceiptStore;
  readonly config: OwnerReceiptServerSelection;
  readonly now: () => string;
  readonly createSocket?: (url: string) => WebSocket;
  readonly isCurrent: () => boolean;
}

const lifetime = 60_000;

/** A single PC grant permits one matching Mobile request. No receipt authorization is consumed. */
export class PairedArtifactDelivery {
  private readonly selection: RemoteArtifactSelectionV1;
  private readonly bytes: Uint8Array;
  private readonly target: PcMobileArtifactTargetChannelV1;
  private readonly abort = new AbortController();
  private readonly expiry: NodeJS.Timeout;
  private readonly expiresAt: string;
  private claimed = false;
  private client?: LingServerControlClientV1;
  private relayId?: string;
  private relay?: PcMobileArtifactRelay;
  private runtime?: PcMobileSignedTransportRuntime;
  private done!: (transfer: PcMobileArtifactTransferV1) => void;
  private fail!: (error: Error) => void;
  readonly completion = new Promise<PcMobileArtifactTransferV1>((resolve, reject) => { this.done = resolve; this.fail = reject; });

  constructor(input: PairedArtifactOffer, private readonly options: Options) {
    this.selection = structuredClone(validateRemoteArtifactSelectionV1(input.selection));
    const { task, artifact, sizeBytes } = this.selection;
    const projectWorkspaceId = task.projectAction?.workspaceId ?? task.workspaceBindingId;
    if (projectWorkspaceId !== options.auth.state().workspaceBindingId || task.mobileOwnerId !== options.config.mobileEnrollment.peerId
      || !(input.bytes instanceof Uint8Array) || sizeBytes !== input.bytes.length || typeof input.targetChannel?.verify !== "function") {
      throw new Error("Artifact selection does not match the paired target");
    }
    this.bytes = new Uint8Array(input.bytes);
    if (createHash("sha256").update(this.bytes).digest("hex") !== artifact.contentSha256) {
      throw new Error("Artifact bytes do not match the reviewed digest");
    }
    this.target = input.targetChannel;
    this.expiresAt = new Date(Date.parse(options.now()) + lifetime).toISOString();
    this.expiry = setTimeout(() => this.close(new Error("Artifact approval expired")), lifetime);
    this.expiry.unref();
  }

  private check() {
    if (this.abort.signal.aborted || Date.parse(this.options.now()) >= Date.parse(this.expiresAt) || !this.options.isCurrent()) {
      throw new Error("Artifact delivery approval changed");
    }
  }

  async prepare(selection: RemoteArtifactSelectionV1): Promise<RemoteArtifactPreparationV1> {
    if (this.claimed || canonicalizeJson(selection) !== canonicalizeJson(this.selection)) {
      throw new Error("No matching artifact approval");
    }
    this.claimed = true;
    const { auth, store, config, now, createSocket } = this.options;
    const { server, pcEnrollment, mobileEnrollment } = config;
    const pc = { peerId: pcEnrollment.peerId, peerEpoch: pcEnrollment.peerEpoch };
    const mobile = { peerId: mobileEnrollment.peerId, peerEpoch: mobileEnrollment.peerEpoch };
    const id = "artifact_" + randomUUID();
    try {
      this.check();
      const client = await auth.connectOwnerReceiptControl({ pinnedIdentity: server, ...pc, createSocket, now });
      if (this.abort.signal.aborted) { await client.close(); throw new Error("Artifact approval was revoked"); }
      this.client = client;
      this.check();
      const routeMetadataDigest = createHash("sha256").update(canonicalizeJson(["ling-artifact-route-v1", id, pc, mobile, selection])).digest("base64url");
      const lease = await client.requestRouteLease({ kind: "relay", routeMetadataDigest, ttlMs: lifetime });
      this.check();
      const relay = await client.openRelay({ routeId: lease.routeId, responderPeerId: mobile.peerId, ttlMs: lifetime });
      this.relayId = relay.relayId;
      this.check();
      const collaboration = store.collaboration.create(id, pc.peerId, mobile.peerId, this.selection.task, now());
      const prepared = validateRemoteArtifactPreparationV1({
        status: "ready", server, pc, mobile, relay, collaboration,
        offer: { artifact: this.selection.artifact, transferId: randomUUID(), sizeBytes: this.selection.sizeBytes,
          expiresAt: this.expiresAt, sourceWorkspaceId: this.selection.task.projectAction?.workspaceId ?? this.selection.task.workspaceBindingId ?? this.selection.task.mobileOwnerId },
      });
      // Mobile needs the relay coordinates before the authenticated handshake can finish.
      void this.deliver(prepared, client).catch(error => this.close(error instanceof Error ? error : new Error("Artifact delivery failed", { cause: error })));
      return prepared;
    } catch (error) {
      this.close(error instanceof Error ? error : new Error("Artifact preparation failed", { cause: error }));
      throw error;
    }
  }

  private async deliver(prepared: RemoteArtifactPreparationV1, client: LingServerControlClientV1) {
    const { auth, store, config, now } = this.options;
    const grant = remoteArtifactGrantV1(prepared, this.selection);
    const relay = await auth.connectArtifactRelay({
      client, relay: prepared.relay, binding: grant.binding, authorizationSignal: this.abort.signal,
      authorization: () => { this.check(); return grant; }, onFailure: error => this.close(error),
    });
    this.relay = relay;
    this.check();
    const key = createPublicKey({ format: "jwk", key: config.mobileEnrollment.publicKeyJwk as JsonWebKey });
    const resolvePeerEpoch = (id: string) => id === grant.pcId ? grant.pcEpoch : id === grant.mobileId ? grant.mobileEpoch : undefined;
    const transport = new PcMobileSignedTransportManager({
      store: store.transport, resolvePeerEpoch,
      verifier: { verify: (unsigned, signature) => unsigned.senderId === grant.mobileId
        && canonicalizeJson(unsigned.message.task) === canonicalizeJson(this.selection.task)
        && verify("sha256", pcMobileSignedTransportSigningBytesV1(unsigned),
          { key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")) },
    });
    const runtime = new PcMobileSignedTransportRuntime({
      collaboration: store.collaboration, transport, resolvePeerEpoch, now,
      peer: { id: grant.pcId, kind: "pc", epoch: grant.pcEpoch, workspaceBindingId: grant.binding.workspaceBindingId },
      signer: { sign: unsigned => { this.check(); return auth.signArtifactEnvelope(unsigned); } },
      // This connection must never flush other tasks from the shared SQLite outbox.
      outbox: {
        listPendingOutgoingCollaborations: () => [grant.collaborationId],
        listPendingOutgoing: store.transport.listPendingOutgoing.bind(store.transport),
        readLastOutgoingSequence: store.transport.readLastOutgoingSequence.bind(store.transport),
        enqueueOutgoing: store.transport.enqueueOutgoing.bind(store.transport),
        markOutgoingDelivered: store.transport.markOutgoingDelivered.bind(store.transport),
      },
    });
    this.runtime = runtime;
    const coordinator = new PcMobileArtifactTransportCoordinatorV1({
      runtime, collaboration: store.collaboration, now, createTransferId: () => prepared.offer.transferId,
      transfer: new PcMobileArtifactTransferManager({ store: new SqlitePcMobileArtifactTransferStore({ database: store.records.database }), now }),
      targetChannel: { verify: async input => {
        this.check();
        const result = await this.target.verify(input);
        this.check();
        return result;
      } },
    });
    await runtime.connect({ send: envelope => relay.send(envelope) });
    this.check();
    relay.onEnvelope(async envelope => {
      this.check();
      const result = await coordinator.receiveEnvelope(envelope, this.bytes);
      if (result.transfer?.state === "verified") {
        this.check();
        this.close(result.transfer);
      }
    });
    await coordinator.offerArtifact(grant.collaborationId, this.selection.artifact, this.bytes, this.expiresAt);
  }

  close(outcome: Error | PcMobileArtifactTransferV1 = new Error("Artifact delivery cancelled")) {
    if (this.abort.signal.aborted) return;
    clearTimeout(this.expiry);
    this.runtime?.disconnect();
    this.relay?.close();
    this.abort.abort();
    if (outcome instanceof Error) this.fail(outcome);
    else this.done(outcome);
    const client = this.client;
    if (client && this.relayId) {
      void client.closeRelay(this.relayId).then(() => client.close(), () => client.close());
    } else {
      void client?.close();
    }
  }
}
