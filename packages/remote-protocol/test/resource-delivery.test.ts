import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  REMOTE_RESOURCE_CHUNK_BYTES,
  REMOTE_RESOURCE_MAX_BYTES,
  type RemoteResourcePreparationV1,
  type RemoteResourceRelayBindingV1,
  type RemoteResourceSelectionV1,
} from "@ling-stack/contracts";
import {
  decodeRemoteResourceChunkV1, parseRemoteClientFrameV1, parseRemoteServerFrameV1, RemoteProtocolError,
  verifyRemoteResourceBytesV1,
} from "../dist/index.js";

const now = "2026-12-28T10:00:00.000Z";
const expiresAt = "2026-12-28T10:00:30.000Z";
const bytes = Buffer.alloc(REMOTE_RESOURCE_CHUNK_BYTES + 5, 0x37);
const selection: RemoteResourceSelectionV1 = {
  action: "activate", workspaceBindingId: "workspace-a", deliveryId: "delivery-1", resourceId: "device.profile",
  revision: "rev-1", artifactDigest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
  binding: { runtimeId: "phone-a", runtimeKind: "mobile", platform: "android", channel: "mobile_app", targetId: "target-1" },
};
const binding: RemoteResourceRelayBindingV1 = {
  selection, operationId: "operation-1", transferId: "transfer-1", totalBytes: bytes.length, expiresAt,
};
const preparation: RemoteResourcePreparationV1 = {
  binding,
  delivery: {
    schemaVersion: "1.0", deliveryId: selection.deliveryId, resourceId: selection.resourceId, revision: selection.revision,
    binding: selection.binding, state: "verified", attempt: 1, artifactTransferId: binding.transferId, artifactDigest: selection.artifactDigest,
    compatibility: { platform: "android", contractMajor: 1 }, createdAt: now, updatedAt: now,
    manifest: {
      schemaVersion: "1.0", resourceId: selection.resourceId, revision: selection.revision, digest: selection.artifactDigest,
      kind: "profile", publisherId: "publisher-1", version: "1.0.0", contractMajor: 1, platforms: ["android"],
      license: { spdxId: "Apache-2.0" }, signature: { algorithm: "ed25519", keyId: "publisher-key", value: "signature" },
      dependencies: [], requiredPermissions: [], deviceKinds: [], createdAt: now,
    },
  },
};
const frame = { version: 1, gatewayId: "gateway-1", sessionId: "session-1", messageId: "message-1", sentAt: now };
function command(action: string, fields: object) {
  const payload = { commandId: "command-1", workspaceId: "workspace", ...fields };
  const input = { ...frame, type: "device.resource." + action, payload, clientSeq: 1, expiresAt };
  const parsed = parseRemoteClientFrameV1(JSON.stringify(input), { nowMs: Date.parse(now) });
  assert.deepEqual(parsed, input);
  return parsed;
}
function completion(action: string, result: object) {
  const payload = { commandId: "command-1", commandType: "device.resource." + action, result, completedAt: now };
  const input = { ...frame, type: "command.completed", payload, streamId: "control", eventId: "event-1", serverSeq: 1, occurredAt: now };
  const parsed = parseRemoteServerFrameV1(JSON.stringify(input));
  assert.deepEqual(parsed, input);
  return parsed;
}

test("resource preparation pins the reviewed workspace and Mobile channel without command-supplied bytes or routing", () => {
  command("prepare", { selection });
  for (const drift of [
    { workspaceBindingId: undefined }, { deliveryId: "" }, { resourceId: "" }, { revision: "" }, { action: "execute" },
    { artifactDigest: selection.artifactDigest.slice(7) }, { artifactDigest: "sha256:" + "A".repeat(64) },
    { offer: {} }, { task: {} }, { manifest: preparation.delivery.manifest }, { bytesBase64Url: "AQ" },
  ]) assert.throws(() => command("prepare", { selection: { ...selection, ...drift } }), RemoteProtocolError);
  for (const drift of [
    { platform: "edge" }, { runtimeKind: "pc" }, { runtimeId: "" }, { targetId: "" }, { channel: "daemon" }, { grant: "unexpected" },
  ]) assert.throws(() => command("prepare", { selection: { ...selection, binding: { ...selection.binding, ...drift } } }), RemoteProtocolError);
});

test("Mobile preparation requires a verified compatible data resource and the exact selected transfer", () => {
  const prepare = (value: object) => completion("prepare", { kind: "device_resource_preparation", preparation: value });
  prepare(preparation);
  const { delivery } = preparation;
  const rollback = { ...binding, selection: { ...selection, action: "rollback" } };
  prepare({ binding: rollback, delivery: { ...delivery, state: "active" } });
  assert.throws(() => prepare({ binding: rollback, delivery }), RemoteProtocolError);
  for (const drift of [
    { state: "staged" }, { state: "active" }, { deliveryId: "other" }, { artifactTransferId: undefined }, { artifactTransferId: "other" },
    { resourceId: "other" }, { revision: "r2" }, { artifactDigest: "sha256:" + "a".repeat(64) },
    { binding: { ...selection.binding, runtimeId: "phone-b" } }, { binding: { ...selection.binding, targetId: undefined } },
    { binding: { ...selection.binding, targetId: "target-2" } }, { compatibility: { platform: "ios", contractMajor: 1 } },
    { failure: { code: "interrupted", message: "Interrupted", at: now } },
  ]) assert.throws(() => prepare({ binding, delivery: { ...delivery, ...drift } }), RemoteProtocolError);
  for (const drift of [
    { digest: "sha256:" + "a".repeat(64) }, { signature: undefined }, { kind: "adapter" }, { entrypoint: "bin/start" },
    { platforms: ["ios"] }, { requiredPermissions: ["missing"] }, { firmwareRanges: ["^2"] },
  ]) assert.throws(() => prepare({ binding, delivery: { ...delivery, manifest: { ...delivery.manifest, ...drift } } }), RemoteProtocolError);
});

test("resource chunks cover the reviewed digest with aligned bounded reads, including a short final frame", () => {
  const parts: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.length; offset += REMOTE_RESOURCE_CHUNK_BYTES) {
    command("read_chunk", { binding, offset });
    const chunk = { binding, offset, bytesBase64Url: bytes.subarray(offset, offset + REMOTE_RESOURCE_CHUNK_BYTES).toString("base64url") };
    completion("read_chunk", { kind: "device_resource_chunk", chunk });
    parts.push(decodeRemoteResourceChunkV1(chunk, binding, offset));
    assert.throws(() => decodeRemoteResourceChunkV1(chunk, binding, offset + 1), RemoteProtocolError);
    for (const drift of [
      { operationId: "other" }, { transferId: "other" }, { selection: { ...selection, workspaceBindingId: "workspace-b" } },
      { expiresAt: "2026-12-28T10:10:00.000Z" },
    ]) assert.throws(() => decodeRemoteResourceChunkV1(chunk, { ...binding, ...drift }, offset), RemoteProtocolError);
  }
  const assembled = Buffer.concat(parts);
  verifyRemoteResourceBytesV1(binding, assembled);
  assert.throws(() => verifyRemoteResourceBytesV1(binding, assembled.subarray(1)), RemoteProtocolError);
  assembled[0] ^= 1;
  assert.throws(() => verifyRemoteResourceBytesV1(binding, assembled), RemoteProtocolError);
});

test("resource frames reject unaligned offsets, oversized transfers, noncanonical bytes and truncated windows", () => {
  command("read_chunk", { binding: { ...binding, totalBytes: REMOTE_RESOURCE_MAX_BYTES }, offset: 0 });
  for (const offset of [-1, 1, 4.5, binding.totalBytes, REMOTE_RESOURCE_MAX_BYTES]) {
    assert.throws(() => command("read_chunk", { binding, offset }), RemoteProtocolError);
  }
  for (const totalBytes of [0, -1, REMOTE_RESOURCE_MAX_BYTES + 1]) {
    assert.throws(() => command("read_chunk", { binding: { ...binding, totalBytes }, offset: 0 }), RemoteProtocolError);
  }
  for (const bytesBase64Url of ["", "AAAA", "AAAAAAB", "AAAAAAA=", "invalid!", bytes.toString("base64url")]) {
    const chunk = { binding, offset: REMOTE_RESOURCE_CHUNK_BYTES, bytesBase64Url };
    assert.throws(() => completion("read_chunk", { kind: "device_resource_chunk", chunk }), RemoteProtocolError);
  }
});

test("completion binds one operation and accepts only a readback verdict and its typed acknowledgement", () => {
  for (const verified of [true, false]) command("complete", { receipt: { binding, verified } });
  for (const drift of [{ verified: 1 }, { verified: undefined }, { binding: { ...binding, operationId: "" } },
    { binding: { ...binding, expiresAt: "tomorrow" } }, { secret: "unexpected" }, { state: "active" }]) {
    assert.throws(() => command("complete", { receipt: { binding, verified: true, ...drift } }), RemoteProtocolError);
  }
  const ack = { kind: "device_resource_ack", operationId: binding.operationId, deliveryId: selection.deliveryId, state: "active" };
  completion("complete", ack);
  assert.throws(() => completion("prepare", ack), RemoteProtocolError);
  assert.throws(() => completion("complete", { ...ack, state: "activating" }), RemoteProtocolError);
  assert.throws(() => completion("complete", { ...ack, operationId: undefined }), RemoteProtocolError);
});
