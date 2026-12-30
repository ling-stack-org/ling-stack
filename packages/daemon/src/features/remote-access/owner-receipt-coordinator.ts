import { createHash, createPublicKey, verify } from "node:crypto";
import { join } from "node:path";
import type { RemoteArtifactSelectionV1, PcMobileTaskBindingV1, RemoteOwnerReceiptPreparationV1 } from "@ling-stack/contracts";
import { PcMobileSignedTransportManager, pcMobileSignedTransportSigningBytesV1 } from "@ling-stack/core";
import {
  lingServerPeerEnrollmentSigningBytes, validateReceiptSharingConfiguration, verifyLingServerEs256,
  type LingServerControlClientV1, type PcMobileOwnerReceiptRelay,
} from "@ling-stack/remote-protocol";
import { PairedArtifactDelivery, type PairedArtifactOffer } from "./artifact-delivery.js";
import { OwnerReceiptStore, type OwnerReceiptServerSelection } from "./owner-receipt-store.js";
import type { RemotePairingAuthService } from "./pairing-auth-service.js";

export interface ReceiptSessionPeer {
  readonly deviceId: string;
  readonly deviceEpoch: number;
  readonly workspaceBindingId: string;
}

type Ready = Extract<RemoteOwnerReceiptPreparationV1, { status: "ready" }>;
interface ActiveRoute {
  readonly abort: AbortController;
  preparing?: Promise<Ready>;
  client?: LingServerControlClientV1;
  relayId?: string;
  adapter?: PcMobileOwnerReceiptRelay;
  expiry?: NodeJS.Timeout;
}

export class OwnerReceiptCoordinator {
  private store?: OwnerReceiptStore;
  private artifact?: PairedArtifactDelivery;
  private readonly routes = new Map<string, ActiveRoute>();

  constructor(
    private readonly auth: RemotePairingAuthService, private readonly stateDir: string, private readonly now: () => string,
    private readonly createSocket?: (url: string) => WebSocket,
  ) {}

  private get storage(): OwnerReceiptStore {
    return this.store ??= new OwnerReceiptStore(join(this.stateDir, "owner-receipts.sqlite"));
  }

  private pairing(session?: ReceiptSessionPeer) {
    const state = this.auth.state();
    const device = state.pairedDevice;
    if (!state.enabled || !device || !state.gatewayOrigin || device.deviceEpoch !== state.deviceEpoch
      || (session && (device.deviceId !== session.deviceId || state.deviceEpoch !== session.deviceEpoch || state.workspaceBindingId !== session.workspaceBindingId))) {
      throw new Error("Receipt sharing requires the active paired device and workspace");
    }
    const gateway = this.auth.identity;
    const scope = createHash("sha256").update(JSON.stringify([gateway.gatewayId, gateway.publicKeyFingerprint, state.gatewayOrigin, device.deviceId,
      device.publicKeyFingerprint, device.deviceEpoch, state.workspaceBindingId])).digest("base64url");
    return { scope, device, gateway };
  }

  list() {
    const { scope, gateway } = this.pairing();
    const config = this.storage.selection(scope);
    return {
      ...(config ? { server: config.server, pc: peer(config.pcEnrollment), mobile: peer(config.mobileEnrollment) } : {}),
      requests: this.storage.list(scope).map(request => ({
        status: request.status, collaboration: this.storage.projection(request, config?.pcEnrollment.peerId ?? gateway.gatewayId),
      })),
    };
  }

  async select(input: Record<string, unknown>) {
    const initial = this.pairing();
    const selection = validateReceiptSharingConfiguration(input);
    const { server, pcEnrollment, mobileEnrollment } = selection;
    if (pcEnrollment.publicKeyFingerprint !== initial.gateway.publicKeyFingerprint
      || mobileEnrollment.publicKeyFingerprint !== initial.device.publicKeyFingerprint) {
      throw new Error("Ling Server enrollments must match the paired Gateway and Mobile signing keys and roles");
    }
    for (const { serverSignature, ...enrollment } of [pcEnrollment, mobileEnrollment]) {
      if (!await verifyLingServerEs256(server.publicKeyJwk, lingServerPeerEnrollmentSigningBytes(enrollment), serverSignature)) {
        throw new Error("Ling Server enrollment signature or server identity binding is invalid");
      }
    }
    if (initial.scope !== this.pairing().scope) throw new Error("Pairing changed during server selection");
    if (this.storage.select(initial.scope, selection)) this.clearRoutes();
    return this.list();
  }

  decide(id: string, approve: boolean) {
    this.storage.decide(this.pairing().scope, id, approve, this.now());
    if (!approve) this.closeRoute(id);
    return this.list();
  }

  offerArtifact(input: PairedArtifactOffer) {
    const { scope } = this.pairing();
    const config = this.storage.selection(scope);
    if (!config || this.artifact) throw new Error("Select a paired server and finish the active artifact transfer first");
    const delivery: PairedArtifactDelivery = new PairedArtifactDelivery(input, {
      auth: this.auth, store: this.storage, config, now: this.now, createSocket: this.createSocket,
      isCurrent: () => this.artifact === delivery && this.pairing().scope === scope,
    });
    this.artifact = delivery;
    const release = () => { if (this.artifact === delivery) this.artifact = undefined; };
    void delivery.completion.then(release, release);
    return { completion: delivery.completion, cancel: () => delivery.close() };
  }

  async prepareArtifact(session: ReceiptSessionPeer, selection: RemoteArtifactSelectionV1) {
    this.pairing(session);
    if (!this.artifact) throw new Error("No matching artifact approval");
    return this.artifact.prepare(selection);
  }

  async prepare(session: ReceiptSessionPeer, task: PcMobileTaskBindingV1): Promise<RemoteOwnerReceiptPreparationV1> {
    const { scope, gateway } = this.pairing(session);
    const store = this.storage;
    const request = store.request(scope, task, this.now());
    const config = store.selection(scope);
    const { pendingArtifact: _artifact, lastReceipt: _receipt, ...collaboration } = store.projection(request, config?.pcEnrollment.peerId ?? gateway.gatewayId);
    if (request.status !== "approved") return { status: request.status, collaboration };
    if (!config || config.mobileEnrollment.peerId !== task.mobileOwnerId || config.pcEnrollment.peerId !== collaboration.pcId) {
      throw new Error("Receipt owner differs from the approved server enrollment");
    }
    const id = collaboration.collaborationId;
    const existing = this.routes.get(id);
    if (existing?.preparing && !existing.adapter) return existing.preparing;
    this.closeRoute(id);
    const route: ActiveRoute = { abort: new AbortController() };
    this.routes.set(id, route);
    route.preparing = this.open(route, store, scope, session, config, collaboration, request.generation).catch(error => {
      this.closeRoute(id, route);
      throw error;
    });
    return route.preparing;
  }

  private async open(
    route: ActiveRoute, store: OwnerReceiptStore, scope: string, session: ReceiptSessionPeer,
    config: OwnerReceiptServerSelection, collaboration: Ready["collaboration"], generation: number,
  ): Promise<Ready> {
    const { server, pcEnrollment, mobileEnrollment } = config;
    const id = collaboration.collaborationId;
    const grant = { collaborationId: id, serverId: server.serverId, pcId: pcEnrollment.peerId, pcEpoch: pcEnrollment.peerEpoch,
      mobileId: mobileEnrollment.peerId, mobileEpoch: mobileEnrollment.peerEpoch };
    const authorized = () => {
      if (route.abort.signal.aborted || this.pairing(session).scope !== scope) return false;
      const current = store.find(scope, id);
      return current?.status === "approved" && current.generation === generation;
    };
    const check = () => { if (!authorized()) throw new Error("PC owner receipt approval changed"); };
    const client = await this.auth.connectOwnerReceiptControl({ pinnedIdentity: server, ...peer(pcEnrollment), createSocket: this.createSocket, now: this.now });
    if (route.abort.signal.aborted) { await client.close(); throw new Error("PC owner receipt approval changed"); }
    route.client = client;
    check();
    const routeMetadataDigest = createHash("sha256").update(JSON.stringify([
      "ling-owner-receipt-wss-v1", server.serverId, server.identityEpoch, grant.pcId, grant.pcEpoch, grant.mobileId, grant.mobileEpoch,
    ])).digest("base64url");
    const lease = await client.requestRouteLease({ kind: "relay", routeMetadataDigest, ttlMs: 60_000 });
    check();
    const relay = await client.openRelay({ routeId: lease.routeId, responderPeerId: mobileEnrollment.peerId, ttlMs: 60_000 });
    check();
    route.relayId = relay.relayId;
    if (relay.initiatorPeerEpoch !== pcEnrollment.peerEpoch || relay.responderPeerEpoch !== mobileEnrollment.peerEpoch
      || relay.state !== "open" || relay.lastServerSequence !== 0) throw new Error("Fresh receipt relay differs from the approved peer epochs");
    route.expiry = setTimeout(() => this.closeRoute(id, route), Math.max(1, Date.parse(relay.expiresAt) - Date.parse(this.now())));
    route.expiry.unref();
    const onFailure = () => this.closeRoute(id, route);
    void this.auth.connectOwnerReceiptRelay({ client, relay, authorization: () => authorized() ? grant : undefined,
      authorizationSignal: route.abort.signal, onFailure }).then(adapter => {
      check();
      route.adapter = adapter;
      const key = createPublicKey({ format: "jwk", key: mobileEnrollment.publicKeyJwk as JsonWebKey });
      const transport = new PcMobileSignedTransportManager({
        store: store.transport,
        resolvePeerEpoch: peerId => peerId === grant.mobileId ? grant.mobileEpoch : peerId === grant.pcId ? grant.pcEpoch : undefined,
        verifier: { verify(unsigned, signature) {
          return unsigned.senderId === grant.mobileId && verify("sha256", pcMobileSignedTransportSigningBytesV1(unsigned),
            { key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
        } },
      });
      adapter.onEnvelope(envelope => {
        check();
        if (envelope.message.kind !== "receipt" || envelope.recipientId !== grant.pcId || envelope.collaborationId !== id) {
          throw new Error("PC receipt relay accepts only Mobile receipts for its approved task");
        }
        const message = transport.accept(envelope, store.collaboration.get(id));
        return store.collaboration.applyMessage(message, this.now());
      });
    }).catch(onFailure);
    return { status: "ready", server, pc: peer(pcEnrollment), mobile: peer(mobileEnrollment), relay, collaboration };
  }

  private closeRoute(id: string, route = this.routes.get(id)): void {
    if (!route || route !== this.routes.get(id)) return;
    this.routes.delete(id);
    if (route.expiry) clearTimeout(route.expiry);
    route.abort.abort();
    route.adapter?.close();
    const client = route.client;
    if (client && route.relayId) {
      // A closed socket or an expired relay already prevents this endpoint from using it.
      void client.closeRelay(route.relayId).then(() => client.close(), () => client.close());
    } else {
      void client?.close();
    }
  }

  private clearRoutes(): void {
    this.artifact?.close();
    this.artifact = undefined;
    for (const id of this.routes.keys()) this.closeRoute(id);
  }

  close(): void {
    this.clearRoutes();
    this.store?.close();
    this.store = undefined;
  }
}

function peer(enrollment: OwnerReceiptServerSelection["pcEnrollment"]) {
  return { peerId: enrollment.peerId, peerEpoch: enrollment.peerEpoch };
}
