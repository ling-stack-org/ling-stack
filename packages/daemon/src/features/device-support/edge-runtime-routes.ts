import type { IncomingMessage, ServerResponse } from "node:http";

import {
  EdgeRuntimeError,
  EdgeRuntimeManager,
  EdgeRuntimeRemoteProjection,
  EdgeRuntimeRemoteProjectionError,
} from "@ling-stack/core";
import {
  isEdgeBridgeBindingV1,
  isEdgeRuntimeEnrollmentGrantV1,
  isEdgeRuntimeHealthV1,
  isEdgeRuntimeIdentityV1,
  isEdgeRuntimeKeyProofV1,
  isEdgeRuntimeCaptureV1,
  type EdgeBridgeBindingV1,
  type EdgeRuntimeEnrollmentGrantV1,
  type EdgeRuntimeHealthV1,
  type EdgeRuntimeIdentityV1,
  type EdgeRuntimeKeyProofV1,
} from "@ling-stack/contracts";

import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

const ROUTE_PREFIX = "/device-support/edge-runtimes";
const MAX_BODY_BYTES = 64 * 1024;

/** Daemon control and owner-scoped projection routes for enrolled edge runtimes. */
export async function handleEdgeRuntimeRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  manager: EdgeRuntimeManager,
  projection = new EdgeRuntimeRemoteProjection(manager),
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "edge-runtimes") return false;
    if (segments.length === 2 && request.method === "GET") {
      writeJson(response, 200, { runtimes: projection.list(readOwnerScope(url)) });
      return true;
    }
    if (segments.length === 3 && segments[2] !== "enroll" && request.method === "GET") {
      writeJson(response, 200, { runtime: projection.get(readOwnerScope(url), segments[2]!) });
      return true;
    }
    if (segments.length === 3 && segments[2] === "enroll" && request.method === "POST") {
      const input = parseEnrollment(await readJsonBody(request, MAX_BODY_BYTES));
      writeJson(response, 201, { runtime: manager.enroll(input.identity, input.grant, input.proof) });
      return true;
    }
    if (segments.length === 4 && segments[2] !== "enroll" && segments[3] === "health" && request.method === "POST") {
      assertOwner(manager, readOwnerScope(url), segments[2]!);
      writeJson(response, 200, { runtime: manager.updateHealth(segments[2]!, parseHealth(await readJsonBody(request, MAX_BODY_BYTES))) });
      return true;
    }
    if (segments.length === 4 && segments[2] !== "enroll" && segments[3] === "bindings" && request.method === "POST") {
      assertOwner(manager, readOwnerScope(url), segments[2]!);
      const binding = parseBinding(await readJsonBody(request, MAX_BODY_BYTES));
      if (binding.runtimeId !== segments[2]) throw new HttpError(400, "runtime_id_mismatch", "binding runtimeId must match the path");
      writeJson(response, 200, { runtime: manager.bind(segments[2]!, binding) });
      return true;
    }
    if (segments.length === 4 && segments[2] !== "enroll" && segments[3] === "revoke" && request.method === "POST") {
      assertOwner(manager, readOwnerScope(url), segments[2]!);
      writeJson(response, 200, { runtime: manager.revoke(segments[2]!) });
      return true;
    }
    if (segments.length === 4 && segments[2] !== "enroll" && segments[3] === "dispatch" && request.method === "POST") {
      assertOwner(manager, readOwnerScope(url), segments[2]!);
      const input = parseDispatch(await readJsonBody(request, MAX_BODY_BYTES));
      writeJson(response, 200, { lease: manager.beginDispatch(segments[2]!, input.bindingId, input.connectionRevision) });
      return true;
    }
    if (segments.length === 4 && segments[2] !== "enroll" && segments[3] === "captures" && request.method === "GET") {
      assertOwner(manager, readOwnerScope(url), segments[2]!);
      writeJson(response, 200, { captures: manager.store.listCaptures(segments[2]!) });
      return true;
    }
    if (segments.length === 5 && segments[2] !== "enroll" && segments[3] === "captures" && request.method === "GET") {
      assertOwner(manager, readOwnerScope(url), segments[2]!);
      const capture = manager.store.getCapture(segments[4]!);
      if (!capture || capture.runtimeId !== segments[2]) throw new HttpError(404, "capture_not_found", "edge capture was not found");
      writeJson(response, 200, { capture });
      return true;
    }
    if (segments.length === 4 && segments[2] !== "enroll" && segments[3] === "captures" && request.method === "POST") {
      assertOwner(manager, readOwnerScope(url), segments[2]!);
      const capture = await readJsonBody(request, MAX_BODY_BYTES);
      if (!isEdgeRuntimeCaptureV1(capture) || capture.runtimeId !== segments[2]) {
        throw new HttpError(400, "invalid_capture", "edge capture is invalid or belongs to another runtime");
      }
      const binding = manager.get(segments[2]!)?.bindings.find(item => item.bindingId === capture.bindingId);
      const runtime = manager.get(segments[2]!);
      if (!runtime || capture.runtimeEpoch !== runtime.identity.runtimeEpoch
        || !binding || !binding.active || binding.deviceId !== capture.deviceId || binding.connectionRevision !== capture.connectionRevision) {
        throw new HttpError(409, "capture_binding_mismatch", "edge capture binding is not the current active target");
      }
      writeJson(response, 201, { capture: manager.store.saveCapture(capture) });
      return true;
    }
    if (segments.length === 6 && segments[2] !== "enroll" && segments[3] === "dispatch" && segments[5] === "complete" && request.method === "POST") {
      assertOwner(manager, readOwnerScope(url), segments[2]!);
      writeJson(response, 200, { runtime: manager.endDispatch(segments[4]!, segments[2]!) });
      return true;
    }
    writeJson(response, 404, { error: "not_found", message: `No edge runtime route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof EdgeRuntimeRemoteProjectionError
        ? error.code === "not_found" ? 404 : 403
        : error instanceof EdgeRuntimeError
          ? edgeRuntimeErrorStatus(error.code)
          : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError
        ? error.code
        : error instanceof EdgeRuntimeRemoteProjectionError || error instanceof EdgeRuntimeError
          ? error.code
          : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function assertOwner(manager: EdgeRuntimeManager, ownerScope: string, runtimeId: string): void {
  const record = manager.get(runtimeId);
  if (!record) throw new EdgeRuntimeError("service_unavailable", `edge runtime is not enrolled: ${runtimeId}`);
  if (record.identity.ownerScope !== ownerScope) throw new EdgeRuntimeError("permission_denied", "edge runtime belongs to another owner scope");
}

function readOwnerScope(url: URL): string {
  const ownerScope = url.searchParams.get("ownerScope");
  if (!ownerScope || ownerScope.trim().length === 0 || ownerScope.length > 512) {
    throw new HttpError(400, "invalid_owner_scope", "ownerScope query parameter is required");
  }
  return ownerScope;
}

function parseEnrollment(value: unknown): { readonly identity: EdgeRuntimeIdentityV1; readonly grant: EdgeRuntimeEnrollmentGrantV1; readonly proof: EdgeRuntimeKeyProofV1 } {
  if (!isRecord(value) || !hasOnlyKeys(value, ["identity", "grant", "proof"])
    || !isEdgeRuntimeIdentityV1(value.identity) || !isEdgeRuntimeEnrollmentGrantV1(value.grant) || !isEdgeRuntimeKeyProofV1(value.proof)) {
    throw new HttpError(400, "invalid_enrollment", "identity, grant, and proof are required and must be valid");
  }
  return { identity: value.identity, grant: value.grant, proof: value.proof };
}

function parseHealth(value: unknown): EdgeRuntimeHealthV1 {
  if (!isEdgeRuntimeHealthV1(value)) throw new HttpError(400, "invalid_health", "edge runtime health is invalid");
  return value;
}

function parseBinding(value: unknown): EdgeBridgeBindingV1 {
  if (!isEdgeBridgeBindingV1(value)) throw new HttpError(400, "invalid_binding", "edge bridge binding is invalid");
  return value;
}

function parseDispatch(value: unknown): { readonly bindingId: string; readonly connectionRevision: string } {
  if (!isRecord(value) || !hasOnlyKeys(value, ["bindingId", "connectionRevision"])
    || typeof value.bindingId !== "string" || value.bindingId.length === 0
    || typeof value.connectionRevision !== "string" || value.connectionRevision.length === 0) {
    throw new HttpError(400, "invalid_dispatch", "bindingId and connectionRevision are required");
  }
  return { bindingId: value.bindingId, connectionRevision: value.connectionRevision };
}

function edgeRuntimeErrorStatus(code: EdgeRuntimeError["code"]): number {
  if (code === "permission_denied") return 403;
  if (code === "target_changed") return 409;
  if (code === "service_unavailable") return 503;
  return 400;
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
