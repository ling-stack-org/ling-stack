import {
  REMOTE_RESOURCE_CHUNK_BYTES,
  REMOTE_RESOURCE_MAX_BYTES,
  checkDeviceResourceCompatibilityV1,
  isDeviceResourceDeliveryRecordV1,
  type RemoteResourceChunkV1,
  type RemoteResourcePreparationV1,
  type RemoteResourceReceiptV1,
  type RemoteResourceRelayBindingV1,
  type RemoteResourceSelectionV1,
} from "@ling-stack/contracts";
import { canonicalizeJson, decodeBase64Url } from "../canonical.js";
import { RemoteProtocolError } from "../errors.js";
import { sha256HexV1 } from "../pc-mobile-artifact-relay.js";
import {
  assertStrictKeys, expectBoolean, expectEnum, expectIdentifier, expectLiteral, expectRecord, expectRfc3339,
  expectSafeInteger, expectString,
} from "./primitives.js";

export function validateRemoteResourceSelectionV1(value: unknown, path = "$resource"): RemoteResourceSelectionV1 {
  const selection = expectRecord(value, path);
  assertStrictKeys(selection, ["action", "workspaceBindingId", "deliveryId", "resourceId", "revision", "artifactDigest", "binding"], [], path);
  const binding = expectRecord(selection.binding, path + ".binding");
  assertStrictKeys(binding, ["runtimeId", "runtimeKind", "platform", "channel"], ["targetId"], path + ".binding");
  if (typeof selection.artifactDigest !== "string" || !/^sha256:[a-f0-9]{64}$/u.test(selection.artifactDigest)) {
    throw new RemoteProtocolError("invalid_field", "Expected a SHA-256 resource digest", path + ".artifactDigest");
  }
  return {
    action: expectEnum(selection.action, ["activate", "rollback"], path + ".action"),
    workspaceBindingId: expectIdentifier(selection.workspaceBindingId, path + ".workspaceBindingId"),
    deliveryId: expectIdentifier(selection.deliveryId, path + ".deliveryId"),
    resourceId: expectIdentifier(selection.resourceId, path + ".resourceId"),
    revision: expectString(selection.revision, path + ".revision", { minBytes: 1, maxBytes: 128 }),
    artifactDigest: selection.artifactDigest,
    binding: {
      runtimeId: expectIdentifier(binding.runtimeId, path + ".binding.runtimeId"),
      runtimeKind: expectLiteral(binding.runtimeKind, "mobile", path + ".binding.runtimeKind"),
      platform: expectEnum(binding.platform, ["mobile", "ios", "android"], path + ".binding.platform"),
      channel: expectLiteral(binding.channel, "mobile_app", path + ".binding.channel"),
      ...(binding.targetId === undefined ? {} : { targetId: expectIdentifier(binding.targetId, path + ".binding.targetId") }),
    },
  };
}

export function validateRemoteResourceRelayBindingV1(value: unknown, path = "$resource.binding"): RemoteResourceRelayBindingV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["selection", "operationId", "transferId", "totalBytes", "expiresAt"], [], path);
  return {
    selection: validateRemoteResourceSelectionV1(record.selection, path + ".selection"),
    operationId: expectIdentifier(record.operationId, path + ".operationId"),
    transferId: expectIdentifier(record.transferId, path + ".transferId"),
    totalBytes: expectSafeInteger(record.totalBytes, path + ".totalBytes", { minimum: 1, maximum: REMOTE_RESOURCE_MAX_BYTES }),
    expiresAt: expectRfc3339(record.expiresAt, path + ".expiresAt"),
  };
}

export function validateRemoteResourcePreparationV1(value: unknown, path = "$resource"): RemoteResourcePreparationV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["binding", "delivery"], [], path);
  const binding = validateRemoteResourceRelayBindingV1(record.binding, path + ".binding");
  const { selection } = binding;
  const delivery = record.delivery;
  if (!isDeviceResourceDeliveryRecordV1(delivery) || delivery.failure !== undefined
    || (selection.action === "activate" ? delivery.state !== "verified" && delivery.state !== "activating" : delivery.state !== "active")
    || delivery.deliveryId !== selection.deliveryId || delivery.artifactTransferId !== binding.transferId
    || delivery.resourceId !== selection.resourceId || delivery.revision !== selection.revision
    || delivery.artifactDigest !== selection.artifactDigest || delivery.manifest.digest !== selection.artifactDigest
    || canonicalizeJson(delivery.binding) !== canonicalizeJson(selection.binding)
    || delivery.compatibility.platform !== selection.binding.platform
    || !checkDeviceResourceCompatibilityV1(delivery.manifest, delivery.compatibility).compatible) {
    throw new RemoteProtocolError("invalid_field", "Resource delivery differs from the selected revision or runtime", path);
  }
  // Executable Mobile modules are distributed by the signed app build.
  if (delivery.manifest.entrypoint !== undefined || !["profile", "simulator", "capture"].includes(delivery.manifest.kind)) {
    throw new RemoteProtocolError("invalid_field", "Expected a Mobile data profile or fixture", path + ".delivery.manifest");
  }
  return { binding, delivery };
}

export function validateRemoteResourceReceiptV1(value: unknown, path = "$resource.receipt"): RemoteResourceReceiptV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["binding", "verified"], [], path);
  return {
    binding: validateRemoteResourceRelayBindingV1(record.binding, path + ".binding"),
    verified: expectBoolean(record.verified, path + ".verified"),
  };
}

export function validateResourceChunkOffset(value: unknown, totalBytes: number, path: string): number {
  const offset = expectSafeInteger(value, path, { minimum: 0, maximum: totalBytes - 1 });
  if (offset % REMOTE_RESOURCE_CHUNK_BYTES !== 0) {
    throw new RemoteProtocolError("invalid_field", "Expected a resource chunk boundary", path);
  }
  return offset;
}

function readChunk(value: unknown, path: string) {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["binding", "offset", "bytesBase64Url"], [], path);
  const binding = validateRemoteResourceRelayBindingV1(record.binding, path + ".binding");
  const offset = validateResourceChunkOffset(record.offset, binding.totalBytes, path + ".offset");
  const length = Math.min(REMOTE_RESOURCE_CHUNK_BYTES, binding.totalBytes - offset);
  const bytesBase64Url = expectString(record.bytesBase64Url, path + ".bytesBase64Url", { minBytes: 1, maxBytes: Math.ceil(length * 4 / 3) });
  const bytes = decodeBase64Url(bytesBase64Url);
  if (bytes.byteLength !== length) {
    throw new RemoteProtocolError("invalid_field", "Resource chunk length differs from the transfer window", path);
  }
  return { chunk: { binding, offset, bytesBase64Url }, bytes };
}

export function validateRemoteResourceChunkV1(value: unknown, path = "$resource.chunk"): RemoteResourceChunkV1 {
  return readChunk(value, path).chunk;
}

export function decodeRemoteResourceChunkV1(value: unknown, expected: RemoteResourceRelayBindingV1, offset: number): Uint8Array {
  const { chunk, bytes } = readChunk(value, "$resource.chunk");
  if (chunk.offset !== offset || canonicalizeJson(chunk.binding) !== canonicalizeJson(expected)) {
    throw new RemoteProtocolError("invalid_field", "Resource chunk differs from the requested transfer or offset", "$resource.chunk");
  }
  return bytes;
}

/** Validate the reassembled bytes against the reviewed transfer before activating the resource. */
export function verifyRemoteResourceBytesV1(binding: RemoteResourceRelayBindingV1, bytes: Uint8Array): void {
  const { totalBytes, selection } = validateRemoteResourceRelayBindingV1(binding);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== totalBytes || "sha256:" + sha256HexV1(bytes) !== selection.artifactDigest) {
    throw new RemoteProtocolError("invalid_field", "Resource size or digest differs from the selected artifact", "$resource.bytes");
  }
}
