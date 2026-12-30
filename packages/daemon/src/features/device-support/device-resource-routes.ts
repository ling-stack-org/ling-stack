import type { IncomingMessage, ServerResponse } from "node:http";

import {
  DeviceResourceArtifactTransferError,
  DeviceResourceArtifactTransferManager,
  DeviceResourceDeliveryError,
  DeviceResourceDeliveryManager,
  DeviceResourcePublisherKeyError,
  DeviceResourcePublisherKeyManager,
  DeviceResourceRegistry,
  DeviceResourceRegistryError,
  type DeviceResourceChannelExecutorV1,
} from "@ling-stack/core";
import {
  isDeviceResourceCompatibilityContextV1,
  isDeviceResourceDeliveryBindingV1,
  isDeviceResourceHealthV1,
  isDeviceResourceManifestV1,
  type DeviceResourceDeliveryRuntimeKindV1,
  type DeviceResourceKindV1,
} from "@ling-stack/contracts";

import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

const ROUTE_PREFIX = "/device-support/resources";
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export interface DeviceResourceChannelExecutorRegistry {
  get(runtimeId: string, runtimeKind: DeviceResourceDeliveryRuntimeKindV1, resourceKind?: DeviceResourceKindV1): DeviceResourceChannelExecutorV1 | undefined;
}

/** Durable resource catalog routes with signature and compatibility checks owned by Core. */
export async function handleDeviceResourceRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  registry: DeviceResourceRegistry,
  deliveryManager: DeviceResourceDeliveryManager,
  artifactTransferManager?: DeviceResourceArtifactTransferManager,
  channelExecutors?: DeviceResourceChannelExecutorRegistry,
  publisherKeyManager?: DeviceResourcePublisherKeyManager,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "resources") return false;
    if (segments[2] === "publisher-keys") {
      const manager = publisherKeyManager;
      if (!manager) throw new HttpError(503, "publisher_key_catalog_unavailable", "Resource publisher key catalog is not configured");
      if (segments.length === 3 && request.method === "GET") {
        writeJson(response, 200, { keys: manager.list() });
        return true;
      }
      if (segments.length === 3 && request.method === "POST") {
        const key = manager.register(parsePublisherKey(await readJsonBody(request, MAX_BODY_BYTES)));
        writeJson(response, 201, { key });
        return true;
      }
      if (segments.length === 5 && request.method === "GET") {
        const key = manager.read(segments[3]!, segments[4]!);
        if (!key) throw new HttpError(404, "not_found", "Resource publisher key is not found");
        writeJson(response, 200, { key });
        return true;
      }
      if (segments.length === 6 && segments[5] === "revoke" && request.method === "POST") {
        const key = manager.revoke(segments[3]!, segments[4]!);
        writeJson(response, 200, { key });
        return true;
      }
      writeJson(response, 404, { error: "not_found", message: `No publisher key route for ${request.method} ${url.pathname}` });
      return true;
    }
    if (segments[2] === "artifacts") {
      const transferManager = artifactTransferManager;
      if (!transferManager) throw new HttpError(503, "artifact_transfer_unavailable", "Resource artifact transfer is not configured");
      if (segments.length === 3 && request.method === "GET") {
        writeJson(response, 200, { transfers: transferManager.list() });
        return true;
      }
      if (segments.length === 4 && request.method === "GET") {
        const transfer = transferManager.read(segments[3]!);
        if (!transfer) throw new HttpError(404, "not_found", `Resource artifact transfer is not found: ${segments[3]}`);
        writeJson(response, 200, { transfer });
        return true;
      }
      if (segments.length === 4 && segments[3] === "begin" && request.method === "POST") {
        const transfer = transferManager.begin(parseArtifactBegin(await readJsonBody(request, MAX_BODY_BYTES)));
        writeJson(response, 201, { transfer });
        return true;
      }
      if (segments.length === 5 && request.method === "POST") {
        const transferId = segments[3]!;
        const action = segments[4];
        const transfer = action === "chunk"
          ? transferManager.append(transferId, ...parseArtifactChunk(await readJsonBody(request, MAX_BODY_BYTES)))
          : action === "complete"
            ? transferManager.complete(transferId)
            : action === "abort"
              ? transferManager.abort(transferId)
              : undefined;
        if (!transfer) {
          writeJson(response, 404, { error: "not_found", message: `No artifact transfer action for ${request.method} ${url.pathname}` });
          return true;
        }
        writeJson(response, 200, { transfer });
        return true;
      }
      writeJson(response, 404, { error: "not_found", message: `No artifact transfer route for ${request.method} ${url.pathname}` });
      return true;
    }
    if (segments[2] === "deliveries") {
      if (segments.length === 3 && request.method === "GET") {
        writeJson(response, 200, { deliveries: deliveryManager.list() });
        return true;
      }
      if (segments.length === 4 && request.method === "GET") {
        const delivery = deliveryManager.read(segments[3]!);
        if (!delivery) throw new HttpError(404, "not_found", `Resource delivery is not found: ${segments[3]}`);
        writeJson(response, 200, { delivery });
        return true;
      }
      if (segments.length === 4 && segments[3] === "stage" && request.method === "POST") {
        const delivery = deliveryManager.stage(parseStage(await readJsonBody(request, MAX_BODY_BYTES)));
        writeJson(response, 201, { delivery });
        return true;
      }
      if (segments.length === 5 && request.method === "GET" && segments[4] === "channel-profile") {
        const delivery = deliveryManager.read(segments[3]!);
        if (!delivery) throw new HttpError(404, "not_found", "Resource delivery is not found");
        if (delivery.state !== "active") throw new HttpError(409, "invalid_transition", "Profile delivery is not active");
        const channel = channelExecutors?.get(delivery.binding.runtimeId, delivery.binding.runtimeKind, delivery.manifest.kind);
        if (!channel?.readActiveProfile) throw new HttpError(503, "resource_channel_unavailable", "Installed profile reader is unavailable");
        writeJson(response, 200, { profile: await channel.readActiveProfile(delivery) });
        return true;
      }
      if (segments.length === 5 && request.method === "POST") {
        const deliveryId = segments[3]!;
        const action = segments[4];
        const candidate = deliveryManager.read(deliveryId);
        const channel = candidate && channelExecutors?.get(candidate.binding.runtimeId, candidate.binding.runtimeKind, candidate.manifest.kind);
        const edgeDelivery = candidate?.binding.channel === "edge_runtime"
          && (candidate.manifest.kind === "edge_package" || candidate.manifest.kind === "profile");
        const pcDelivery = candidate?.binding.channel === "pc_runtime"
          && (candidate.manifest.kind === "adapter" || candidate.manifest.kind === "transport" || candidate.manifest.kind === "codec");
        if (action === "channel-activate" || action === "channel-rollback"
          || ((edgeDelivery || pcDelivery) && (action === "activate" || action === "rollback"))) {
          if (!candidate) throw new HttpError(404, "not_found", `Resource delivery is not found: ${deliveryId}`);
          if (!channel) {
            writeJson(response, 503, { error: "resource_channel_unavailable", message: "Native resource channel executor is not registered" });
            return true;
          }
          const result = action === "channel-activate" || action === "activate"
            ? await deliveryManager.activateThroughChannel(deliveryId, channel)
            : await deliveryManager.rollbackThroughChannel(deliveryId, channel);
          writeJson(response, 200, { delivery: result });
          return true;
        }
        const delivery = action === "verify"
          ? deliveryManager.verify(deliveryId)
          : action === "activate"
            ? deliveryManager.activate(deliveryId)
            : action === "rollback"
              ? deliveryManager.rollback(deliveryId)
              : undefined;
        if (!delivery) {
          writeJson(response, 404, { error: "not_found", message: `No resource delivery action for ${request.method} ${url.pathname}` });
          return true;
        }
        writeJson(response, 200, { delivery });
        return true;
      }
      writeJson(response, 404, { error: "not_found", message: `No resource delivery route for ${request.method} ${url.pathname}` });
      return true;
    }
    if (segments.length === 2 && request.method === "GET") {
      writeJson(response, 200, { resources: registry.store.list() });
      return true;
    }
    if (segments.length === 3 && request.method === "GET") {
      const record = registry.read(segments[2]!);
      if (!record) throw new HttpError(404, "not_found", `Resource is not installed: ${segments[2]}`);
      writeJson(response, 200, { resource: record });
      return true;
    }
    if (segments.length === 3 && segments[2] === "install" && request.method === "POST") {
      const input = parseInstall(await readJsonBody(request, MAX_BODY_BYTES));
      writeJson(response, 201, { resource: registry.install(input) });
      return true;
    }
    if (segments.length === 4 && request.method === "POST") {
      const resourceId = segments[2]!;
      const action = segments[3];
      const resource = action === "health"
        ? registry.updateHealth(resourceId, parseHealth(await readJsonBody(request, MAX_BODY_BYTES)))
        : action === "activate"
        ? registry.activate(resourceId)
        : action === "disable"
          ? registry.disable(resourceId)
          : action === "rollback"
            ? registry.rollback(resourceId)
            : undefined;
      if (!resource) {
        writeJson(response, 404, { error: "not_found", message: `No resource action for ${request.method} ${url.pathname}` });
        return true;
      }
      writeJson(response, 200, { resource });
      return true;
    }
    writeJson(response, 404, { error: "not_found", message: `No resource route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof DeviceResourceRegistryError
        ? resourceErrorStatus(error.code)
        : error instanceof DeviceResourceDeliveryError
          ? deliveryErrorStatus(error.code)
        : error instanceof DeviceResourceArtifactTransferError
          ? artifactTransferErrorStatus(error.code)
        : error instanceof DeviceResourcePublisherKeyError
          ? publisherKeyErrorStatus(error.code)
        : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError
        ? error.code
        : error instanceof DeviceResourceRegistryError || error instanceof DeviceResourceDeliveryError || error instanceof DeviceResourceArtifactTransferError || error instanceof DeviceResourcePublisherKeyError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function parsePublisherKey(value: unknown): Parameters<DeviceResourcePublisherKeyManager["register"]>[0] {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["publisherId", "keyId", "publicKey"])
    || !isBoundedString(value.publisherId, 256)
    || !isBoundedString(value.keyId, 128)
    || !isBoundedString(value.publicKey, 8192)) {
    throw new HttpError(400, "invalid_publisher_key", "publisherId, keyId, and publicKey are required");
  }
  return { publisherId: value.publisherId, keyId: value.keyId, publicKey: value.publicKey };
}

function parseInstall(value: unknown): Parameters<DeviceResourceRegistry["install"]>[0] {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["manifest", "compatibility", "artifactDigest"])
    || !isDeviceResourceManifestV1(value.manifest)
    || !isDeviceResourceCompatibilityContextV1(value.compatibility)
    || typeof value.artifactDigest !== "string") {
    throw new HttpError(400, "invalid_install", "manifest, compatibility, and artifactDigest are required");
  }
  return { manifest: value.manifest, compatibility: value.compatibility, artifactDigest: value.artifactDigest };
}

function parseHealth(value: unknown): Parameters<DeviceResourceRegistry["updateHealth"]>[1] {
  if (!isDeviceResourceHealthV1(value)) {
    throw new HttpError(400, "invalid_health", "status, checkedAt, and optional message are required");
  }
  return value;
}

function parseStage(value: unknown): Parameters<DeviceResourceDeliveryManager["stage"]>[0] {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["deliveryId", "manifest", "compatibility", "artifactDigest", "artifactTransferId", "binding"])
    || (value.deliveryId !== undefined && typeof value.deliveryId !== "string")
    || (value.artifactTransferId !== undefined && typeof value.artifactTransferId !== "string")
    || !isDeviceResourceManifestV1(value.manifest)
    || !isDeviceResourceCompatibilityContextV1(value.compatibility)
    || typeof value.artifactDigest !== "string"
    || !isDeviceResourceDeliveryBindingV1(value.binding)) {
    throw new HttpError(400, "invalid_stage", "manifest, compatibility, artifactDigest, and binding are required");
  }
  return {
    ...(value.deliveryId === undefined ? {} : { deliveryId: value.deliveryId }),
    manifest: value.manifest,
    compatibility: value.compatibility,
    artifactDigest: value.artifactDigest,
    ...(value.artifactTransferId === undefined ? {} : { artifactTransferId: value.artifactTransferId }),
    binding: value.binding,
  };
}

function resourceErrorStatus(code: DeviceResourceRegistryError["code"]): number {
  if (code === "not_found") return 404;
  if (code === "invalid_transition" || code === "dependency_missing") return 409;
  return 400;
}

function deliveryErrorStatus(code: DeviceResourceDeliveryError["code"]): number {
  if (code === "not_found") return 404;
  if (code === "invalid_transition" || code === "binding_mismatch" || code === "already_exists") return 409;
  return 400;
}

function artifactTransferErrorStatus(code: DeviceResourceArtifactTransferError["code"]): number {
  if (code === "not_found") return 404;
  if (code === "already_exists" || code === "invalid_transition") return 409;
  return 400;
}

function publisherKeyErrorStatus(code: DeviceResourcePublisherKeyError["code"]): number {
  if (code === "not_found") return 404;
  if (code === "already_exists" || code === "revoked") return 409;
  return 400;
}

function parseArtifactBegin(value: unknown): Parameters<DeviceResourceArtifactTransferManager["begin"]>[0] {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["transferId", "deliveryId", "artifactDigest", "totalBytes"])
    || (value.transferId !== undefined && typeof value.transferId !== "string")
    || typeof value.deliveryId !== "string"
    || typeof value.artifactDigest !== "string"
    || typeof value.totalBytes !== "number") {
    throw new HttpError(400, "invalid_artifact_begin", "transferId, deliveryId, artifactDigest, and totalBytes are required");
  }
  return {
    ...(value.transferId === undefined ? {} : { transferId: value.transferId }),
    deliveryId: value.deliveryId,
    artifactDigest: value.artifactDigest,
    totalBytes: value.totalBytes,
  };
}

function parseArtifactChunk(value: unknown): [number, Uint8Array] {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["offset", "bytesBase64"])
    || typeof value.offset !== "number"
    || typeof value.bytesBase64 !== "string"
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value.bytesBase64)) {
    throw new HttpError(400, "invalid_artifact_chunk", "offset and canonical base64 bytesBase64 are required");
  }
  return [value.offset, Buffer.from(value.bytesBase64, "base64")];
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return undefined; }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = new Set(allowed);
  return Object.keys(value).every(key => keys.has(key));
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength && value.trim() === value;
}
