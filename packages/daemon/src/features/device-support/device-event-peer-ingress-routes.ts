import type { IncomingMessage, ServerResponse } from "node:http";

import { SqliteDeviceEventPeerInboxStoreError } from "@ling-stack/core";
import { isDeviceEventPeerProjectionPageV1 } from "@ling-stack/contracts";

import type { DeviceEventPeerIngressRegistry } from "../../context.js";
import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

const ROUTE_PREFIX = "/device-support/events/peer-ingress";
const MAX_BODY_BYTES = 1024 * 1024;

/** Authenticated append-only page ingress for an independent Edge event source. */
export async function handleDeviceEventPeerIngressRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  registry?: DeviceEventPeerIngressRegistry,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "events" || segments[2] !== "peer-ingress") return false;
    if (!registry) {
      writeJson(response, 503, { error: "device_event_peer_ingress_unavailable", message: "No device event peer ingress is configured" });
      return true;
    }
    if (segments.length !== 5 || request.method !== "POST" || segments[4] !== "append") {
      writeJson(response, 404, { error: "not_found", message: `No device event peer ingress route for ${request.method} ${url.pathname}` });
      return true;
    }
    const credential = bearerCredential(request.headers.authorization);
    const runtime = registry.getAuthenticated(segments[3]!, credential);
    if (!runtime) throw new HttpError(403, "device_event_peer_ingress_forbidden", "Device event peer ingress credential is invalid or expired");
    const body = await readJsonBody(request, MAX_BODY_BYTES);
    if (!isRecord(body) || !hasOnlyKeys(body, ["page"]) || !isDeviceEventPeerProjectionPageV1(body.page)) {
      throw new HttpError(400, "invalid_request", "event peer ingress body must contain one valid page");
    }
    const result = runtime.append(body.page);
    writeJson(response, 200, {
      status: result.status,
      inboxId: runtime.inboxId,
      generation: body.page.generation,
      acknowledgedSequence: result.acknowledgedSequence,
    });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError ? error.statusCode : error instanceof SqliteDeviceEventPeerInboxStoreError ? ingressErrorStatus(error.code) : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError ? error.code : error instanceof SqliteDeviceEventPeerInboxStoreError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function bearerCredential(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("Bearer ") || !value.slice("Bearer ".length).trim()) {
    throw new HttpError(401, "device_event_peer_ingress_unauthorized", "Bearer credential is required");
  }
  return value.slice("Bearer ".length).trim();
}

function ingressErrorStatus(code: SqliteDeviceEventPeerInboxStoreError["code"]): number {
  if (code === "identity_conflict" || code === "sequence_gap" || code === "generation_mismatch") return 409;
  return 400;
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); }
  catch { return undefined; }
}
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean { return Object.keys(value).every(key => allowed.includes(key)); }
