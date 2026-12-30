import assert from "node:assert/strict";
import test from "node:test";
import type { PcMobileArtifactChunkV1, PcMobileTaskBindingV1 } from "@ling-stack/contracts";
import { canonicalJsonBytes } from "../dist/index.js";
import {
  artifactRelayBindingDigestV1,
  createPcMobileArtifactRelayMessageV1,
  decodePcMobileArtifactChunkBytesV1,
  PC_MOBILE_ARTIFACT_RELAY_CHUNK_MAX_BYTES_V1,
  sha256HexV1,
  validatePcMobileArtifactRelayMessageV1,
  verifyPcMobileArtifactCompleteV1,
  PcMobileArtifactRelay,
  deriveArtifactKeyV1,
  openLingServerRelayPayloadV1,
  sealLingServerRelayPayloadV1,
} from "../dist/index.js";
import type { LingServerRelayChannelV1, LingServerRelayFrameV1, PcMobileCollaborationMessageV1, PcMobileSignedTransportEnvelopeV1 } from "@ling-stack/contracts";

const now = "2026-12-28T10:00:00.000Z";
const bytes = new TextEncoder().encode("artifact relay fixture");
const task: PcMobileTaskBindingV1 = {
  taskId: "task-1", mobileOwnerId: "mobile-1", workspaceBindingId: "workspace-1",
  targetDeviceId: "target-1", targetConnectionRevision: "connection-1", mobileJournalRevision: 7,
};
const binding = {
  collaborationId: "collaboration-1", taskId: task.taskId, mobileOwnerId: task.mobileOwnerId,
  workspaceBindingId: task.workspaceBindingId!, transferId: "transfer-1", artifactId: "artifact-1",
  targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision,
  totalBytes: bytes.byteLength, contentSha256: sha256HexV1(bytes),
} as const;

function metadata(senderId = "mobile-1", sequence = 1) {
  return { messageId: `message-${sequence}`, collaborationId: binding.collaborationId, senderId, sequence, task, createdAt: now };
}

function payload(kind: "accept" | "chunk" | "complete") {
  const common = {
    transferId: binding.transferId, artifactId: binding.artifactId, sourceWorkspaceId: binding.workspaceBindingId,
    targetDeviceId: binding.targetDeviceId, targetConnectionRevision: binding.targetConnectionRevision,
  };
  if (kind === "accept") return { ...common, acceptedAt: now } as const;
  if (kind === "chunk") return { ...common, offset: 0, bytesBase64: Buffer.from(bytes).toString("base64") } as const;
  return { ...common, sizeBytes: binding.totalBytes, contentSha256: binding.contentSha256, verification: "verified" as const, verifiedAt: now };
}

function envelope(message: PcMobileCollaborationMessageV1, senderId: "pc-1" | "mobile-1", sequence: number): PcMobileSignedTransportEnvelopeV1 {
  const pc = senderId === "pc-1";
  return {
    schemaVersion: "1.0", transportId: `transport-${senderId}-${sequence}`, collaborationId: binding.collaborationId,
    senderId, senderKind: pc ? "pc" : "mobile", senderEpoch: pc ? 3 : 4,
    recipientId: pc ? "mobile-1" : "pc-1", recipientKind: pc ? "mobile" : "pc", recipientEpoch: pc ? 4 : 3,
    sequence, nonce: `nonce-${senderId}-${sequence}`, targetDeviceId: binding.targetDeviceId,
    targetConnectionRevision: binding.targetConnectionRevision, createdAt: now, message, signature: "signature",
  };
}

async function waitForReceivedEnvelope(received: readonly PcMobileSignedTransportEnvelopeV1[], count: number): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (received.length < count) {
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${count} artifact relay envelope(s)`);
    await new Promise<void>(resolve => setTimeout(resolve, 1));
  }
}

test("artifact relay validates accept, bounded chunk, and verified completion against one binding", () => {
  const offer = createPcMobileArtifactRelayMessageV1(metadata("pc-1", 0 + 1), "artifact_offer", {
    artifact: { artifactId: binding.artifactId, contentSha256: binding.contentSha256, createdAt: now },
    sourceWorkspaceId: binding.workspaceBindingId, transferId: binding.transferId, expiresAt: "2027-01-01T00:00:00.000Z", sizeBytes: binding.totalBytes,
  }, binding);
  const accept = createPcMobileArtifactRelayMessageV1(metadata(), "artifact_accept", payload("accept"), binding);
  const chunk = createPcMobileArtifactRelayMessageV1(metadata("pc-1", 2), "artifact_chunk", payload("chunk"), binding);
  const complete = createPcMobileArtifactRelayMessageV1(metadata("mobile-1", 3), "artifact_complete", payload("complete"), binding);
  assert.equal(offer.kind, "artifact_offer");
  assert.equal(accept.kind, "artifact_accept");
  assert.deepEqual(decodePcMobileArtifactChunkBytesV1(chunk.payload as PcMobileArtifactChunkV1), bytes);
  assert.equal(verifyPcMobileArtifactCompleteV1(complete, binding, bytes).verification, "verified");
  assert.match(artifactRelayBindingDigestV1(binding), /^[A-Za-z0-9_-]{43}$/u);
});

test("artifact relay rejects collaboration, workspace, target, and digest drift", () => {
  const accept = createPcMobileArtifactRelayMessageV1(metadata(), "artifact_accept", payload("accept"), binding);
  assert.throws(() => validatePcMobileArtifactRelayMessageV1({ ...accept, collaborationId: "other" }, binding), /binding mismatch/u);
  assert.throws(() => validatePcMobileArtifactRelayMessageV1({ ...accept, task: { ...task, workspaceBindingId: "other" } }, binding), /binding mismatch/u);
  assert.throws(() => validatePcMobileArtifactRelayMessageV1({ ...accept, payload: { ...accept.payload as object, targetDeviceId: "other" } }, binding), /binding mismatch/u);
  const complete = createPcMobileArtifactRelayMessageV1(metadata("mobile-1", 3), "artifact_complete", payload("complete"), binding);
  assert.throws(() => verifyPcMobileArtifactCompleteV1(complete, binding, new TextEncoder().encode("different")), /digest|size/u);
});

test("artifact relay enforces the 64 KiB chunk limit", () => {
  const oversized = new Uint8Array(PC_MOBILE_ARTIFACT_RELAY_CHUNK_MAX_BYTES_V1 + 1);
  const chunk = {
    schemaVersion: "1.0" as const, ...metadata("pc-1", 2), kind: "artifact_chunk" as const,
    payload: { transferId: binding.transferId, artifactId: binding.artifactId, sourceWorkspaceId: binding.workspaceBindingId,
      targetDeviceId: binding.targetDeviceId, targetConnectionRevision: binding.targetConnectionRevision, offset: 0,
      bytesBase64: Buffer.from(oversized).toString("base64") },
  };
  assert.throws(() => validatePcMobileArtifactRelayMessageV1(chunk, { ...binding, totalBytes: oversized.byteLength }), /artifact relay message|chunk/u);
  assert.throws(() => decodePcMobileArtifactChunkBytesV1(chunk.payload as PcMobileArtifactChunkV1), /64 KiB|chunk/u);
});

test("encrypted artifact relay enforces participant direction and binds route metadata", async () => {
  const relay: LingServerRelayChannelV1 = {
    schemaVersion: "1.0", relayId: "relay-1", serverId: "server-1", routeId: "route-1",
    initiatorPeerId: "pc-1", initiatorPeerEpoch: 3, responderPeerId: "mobile-1", responderPeerEpoch: 4,
    state: "open", createdAt: now, expiresAt: "2027-01-01T00:00:00.000Z", revision: 1,
    lastServerSequence: 0, lastInitiatorSequence: 0, lastResponderSequence: 0,
  };
  const key = new Uint8Array(32).fill(9);
  const frames: LingServerRelayFrameV1[] = [];
  const listeners: Array<(event: any) => void> = [];
  let serverSequence = 0;
  const client = {
    serverId: relay.serverId, peerId: "pc-1", peerEpoch: 3,
    async pollRelay() { return { relayId: relay.relayId, frames: frames.splice(0), nextServerSequence: serverSequence, hasMore: false }; },
    async sendRelay(input: { readonly relayId: string; readonly toPeerId: string; readonly senderSequence: number; readonly nonce: string; readonly payloadBase64Url: string }) {
      serverSequence += 1;
      const frame: LingServerRelayFrameV1 = { schemaVersion: "1.0", ...input, serverId: relay.serverId, routeId: relay.routeId,
        fromPeerId: "pc-1", fromPeerEpoch: 3, serverSequence, sentAt: now };
      frames.push(frame);
      return frame;
    },
    onRelayEvent(listener: (event: any) => void) { listeners.push(listener); return () => listeners.splice(listeners.indexOf(listener), 1); },
  } as any;
  const grant = { collaborationId: binding.collaborationId, serverId: relay.serverId, pcId: "pc-1", pcEpoch: 3,
    mobileId: "mobile-1", mobileEpoch: 4, binding, key };
  const relayClient = new PcMobileArtifactRelay({ client, relay, getGrant: () => grant });
  const received: PcMobileSignedTransportEnvelopeV1[] = [];
  relayClient.onEnvelope(message => { received.push(message); });
  const chunk = createPcMobileArtifactRelayMessageV1(metadata("pc-1", 2), "artifact_chunk", payload("chunk"), binding);
  const chunkEnvelope = envelope(chunk, "pc-1", 2);
  await relayClient.send(chunkEnvelope);
  assert.equal(frames.length, 1);
  const outbound = frames[0]!;
  const traffic = deriveArtifactKeyV1(key, canonicalJsonBytes({
    serverId: relay.serverId, relayId: relay.relayId, routeId: relay.routeId, collaborationId: binding.collaborationId, binding,
  }), "pc-to-mobile");
  const plaintext = await openLingServerRelayPayloadV1({ key: traffic, payloadBase64Url: outbound.payloadBase64Url,
    context: { serverId: relay.serverId, routeId: relay.routeId, relayId: relay.relayId, fromPeerId: "pc-1", toPeerId: "mobile-1", senderSequence: outbound.senderSequence, nonce: outbound.nonce } });
  assert.deepEqual(JSON.parse(new TextDecoder().decode(plaintext)), chunkEnvelope);
  await assert.rejects(() => relayClient.send(envelope(createPcMobileArtifactRelayMessageV1(metadata("pc-1", 3), "artifact_accept", payload("accept"), binding), "pc-1", 3)), /direction/u);

  const incoming = createPcMobileArtifactRelayMessageV1(metadata("mobile-1", 4), "artifact_accept", payload("accept"), binding);
  const incomingEnvelope = envelope(incoming, "mobile-1", 4);
  const mobileTraffic = deriveArtifactKeyV1(key, canonicalJsonBytes({
    serverId: relay.serverId, relayId: relay.relayId, routeId: relay.routeId, collaborationId: binding.collaborationId, binding,
  }), "mobile-to-pc");
  const nonce = "nonce-mobile";
  const encoded = await sealLingServerRelayPayloadV1({ key: mobileTraffic, plaintext: new TextEncoder().encode(JSON.stringify(incomingEnvelope)),
    context: { serverId: relay.serverId, routeId: relay.routeId, relayId: relay.relayId, fromPeerId: "mobile-1", toPeerId: "pc-1", senderSequence: 1, nonce } });
  frames.push({ schemaVersion: "1.0", relayId: relay.relayId, serverId: relay.serverId, routeId: relay.routeId,
    fromPeerId: "mobile-1", fromPeerEpoch: 4, toPeerId: "pc-1", senderSequence: 1, serverSequence: 2, nonce, sentAt: now, payloadBase64Url: encoded });
  listeners[0]!({ type: "relay_frame", frame: frames[0] });
  await waitForReceivedEnvelope(received, 1);
  assert.deepEqual(received, [incomingEnvelope]);
  relayClient.close();
});
