import type { IncomingMessage, ServerResponse } from "node:http";

import {
  DeviceEventPeerDeliveryError,
  type DeviceEventPeerDeliveryAckV1,
} from "@ling-stack/core";
import { isDeviceEventPeerProjectionPageV1 } from "@ling-stack/contracts";

import type { DeviceEventPeerDeliveryRuntimeRegistry } from "../../context.js";
import { HttpError } from "../../errors.js";
import { readOptionalJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

const ROUTE_PREFIX = "/device-support/events/peer";
const MAX_BODY_BYTES = 1024 * 1024;

/**
 * Transport-neutral owner-to-peer event delivery boundary.
 *
 * The daemon only serves runtimes assembled by trusted startup composition or
 * an embedding. Missing configuration remains explicitly unavailable.
 */
export async function handleDeviceEventPeerRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  registry?: DeviceEventPeerDeliveryRuntimeRegistry,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "events" || segments[2] !== "peer") return false;
    if (!registry) {
      writeJson(response, 503, {
        error: "device_event_peer_unavailable",
        message: "No device event peer delivery registry is configured",
      });
      return true;
    }
    if (segments.length < 5) {
      writeJson(response, 404, { error: "not_found", message: `No device event peer route for ${request.method} ${url.pathname}` });
      return true;
    }
    const runtime = lookupRuntime(request, registry, segments[3]!);
    if (!runtime) throw new HttpError(404, "not_found", `Device event peer delivery is not found: ${segments[3]}`);
    const action = segments[4];
    if (segments.length === 5 && request.method === "POST" && action === "pull") {
      const body = await readOptionalJsonBody(request, MAX_BODY_BYTES);
      const limit = parseLimit(body);
      writeJson(response, 200, runtime.pump(limit));
      return true;
    }
    if (segments.length === 5 && request.method === "POST" && action === "reconnect") {
      await readOptionalJsonBody(request, MAX_BODY_BYTES);
      writeJson(response, 200, runtime.reconnect());
      return true;
    }
    if (segments.length === 5 && request.method === "POST" && action === "ack") {
      const input = parseAck(await readOptionalJsonBody(request, MAX_BODY_BYTES));
      writeJson(response, 200, { state: runtime.acknowledge(input) });
      return true;
    }
    writeJson(response, 404, { error: "not_found", message: `No device event peer route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof DeviceEventPeerDeliveryError
        ? deliveryErrorStatus(error.code)
        : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError
        ? error.code
        : error instanceof DeviceEventPeerDeliveryError
          ? error.code
          : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function lookupRuntime(
  request: IncomingMessage,
  registry: DeviceEventPeerDeliveryRuntimeRegistry,
  deliveryId: string,
): import("@ling-stack/core").DeviceEventPeerDeliveryRuntime {
  if (registry.getAuthenticated) {
    const authorization = request.headers.authorization;
    const credential = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length).trim()
      : "";
    if (!credential) throw new HttpError(401, "device_event_peer_unauthorized", "Bearer credential is required");
    const runtime = registry.getAuthenticated(deliveryId, credential);
    if (!runtime) throw new HttpError(403, "device_event_peer_forbidden", "Device event peer credential is invalid or expired");
    return runtime;
  }
  const runtime = registry.get(deliveryId);
  if (!runtime) throw new HttpError(404, "not_found", `Device event peer delivery is not found: ${deliveryId}`);
  return runtime;
}

function parseLimit(value: unknown): number {
  if (value === undefined) return 100;
  if (!isRecord(value) || !hasOnlyKeys(value, ["limit"]) || value.limit === undefined) {
    throw new HttpError(400, "invalid_request", "pull body may contain only a positive integer limit");
  }
  if (!Number.isSafeInteger(value.limit) || (value.limit as number) < 1 || (value.limit as number) > 512) {
    throw new HttpError(400, "invalid_request", "limit must be an integer between 1 and 512");
  }
  return value.limit as number;
}

function parseAck(value: unknown): DeviceEventPeerDeliveryAckV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["page", "snapshotApplied"]) || !isDeviceEventPeerProjectionPageV1(value.page)) {
    throw new HttpError(400, "invalid_request", "ack body must contain a valid page");
  }
  if (value.snapshotApplied !== undefined && typeof value.snapshotApplied !== "boolean") {
    throw new HttpError(400, "invalid_request", "snapshotApplied must be boolean");
  }
  return {
    page: value.page,
    ...(value.snapshotApplied === undefined ? {} : { snapshotApplied: value.snapshotApplied }),
  };
}

function deliveryErrorStatus(code: DeviceEventPeerDeliveryError["code"]): number {
  if (code === "closed") return 410;
  if (code === "backpressure") return 429;
  if (code === "projection_conflict" || code === "snapshot_required" || code === "generation_mismatch" || code === "ack_conflict" || code === "store_conflict") return 409;
  return 400;
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); }
  catch { return undefined; }
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedKeys = new Set(allowed);
  return Object.keys(value).every(key => allowedKeys.has(key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
