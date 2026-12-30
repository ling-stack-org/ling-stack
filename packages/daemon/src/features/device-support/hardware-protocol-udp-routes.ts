import type { IncomingMessage, ServerResponse } from "node:http";

import {
  isHardwareProtocolUdpConnectionProfileV1,
  type BacnetIpReadPropertyV1,
  type CoapRequestV1,
  type HardwareProtocolUdpConnectionProfileV1,
} from "@ling-stack/contracts";
import {
  HardwareProtocolUdpRuntime,
  HardwareProtocolUdpRuntimeError,
  HardwareProtocolUdpRuntimeExecutionError,
  type HardwareProtocolUdpRuntimeTargetV1,
  type HardwareProtocolUdpSessionScopeV1,
} from "./hardware-protocol-udp-runtime.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";
import { HttpError } from "../../errors.js";

const ROUTE_PREFIX = "/device-support/hardware-udp";
const MAX_BODY_BYTES = 64 * 1024;

/** Handles daemon-side BACnet/IP and CoAP UDP workbench routes. */
export async function handleHardwareProtocolUdpRuntimeRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  runtime: HardwareProtocolUdpRuntime,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "hardware-udp") return false;
    if (segments.length === 3 && segments[2] === "targets" && request.method === "GET") {
      writeJson(response, 200, { targets: runtime.listTargets() });
      return true;
    }
    if (segments.length === 3 && segments[2] === "targets" && request.method === "POST") {
      writeJson(response, 201, { target: runtime.registerTarget(parseTarget(await readJsonBody(request, MAX_BODY_BYTES))) });
      return true;
    }
    if (segments.length === 4 && segments[2] === "targets" && request.method === "PUT") {
      const input = parseTargetReplacement(await readJsonBody(request, MAX_BODY_BYTES));
      if (input.targetId !== segments[3]) throw new HttpError(400, "target_id_mismatch", "target id in the path must match the request body");
      writeJson(response, 200, { target: runtime.replaceTarget(input.targetId, input.protocol, input.profile, input.expectedConnectionRevision) });
      return true;
    }
    if (segments.length === 4 && segments[2] === "targets" && request.method === "DELETE") {
      const input = parseTargetRevoke(await readJsonBody(request, MAX_BODY_BYTES));
      runtime.revokeTarget(segments[3]!, input.expectedConnectionRevision);
      writeJson(response, 200, { targetId: segments[3], revoked: true });
      return true;
    }
    return await handleUdpOperation(request, response, segments.slice(2), runtime);
  } catch (error) {
    return writeUdpError(response, error);
  }
}

/** Developer sessions have no path to target administration. */
export async function handleScopedHardwareProtocolUdpRoute(
  request: IncomingMessage,
  response: ServerResponse,
  operation: readonly string[],
  runtime: HardwareProtocolUdpRuntime,
  scope: HardwareProtocolUdpSessionScopeV1,
): Promise<boolean> {
  const path = operation[0] === "captures" ? operation : ["targets", scope.session.target.deviceId, ...operation];
  try {
    return await handleUdpOperation(request, response, path, runtime, scope);
  } catch (error) {
    return writeUdpError(response, error);
  }
}

async function handleUdpOperation(
  request: IncomingMessage,
  response: ServerResponse,
  path: readonly string[],
  runtime: HardwareProtocolUdpRuntime,
  scope?: HardwareProtocolUdpSessionScopeV1,
): Promise<boolean> {
  const [resource, id, action] = path;
  if (path.length === 3 && resource === "targets" && action === "bacnet-read-property" && request.method === "POST") {
    const input = parseBacnetReadProperty(await readJsonBody(request, MAX_BODY_BYTES));
    writeJson(response, 200, await runtime.readProperty(id!, input, scope));
    return true;
  }
  if (path.length === 3 && resource === "targets" && action === "coap-request" && request.method === "POST") {
    const input = parseCoapRequest(await readJsonBody(request, MAX_BODY_BYTES));
    writeJson(response, 200, await runtime.request(id!, input, scope));
    return true;
  }
  if (path.length === 2 && resource === "captures" && request.method === "GET") {
    const capture = runtime.getCapture(id!, scope);
    if (!capture) throw new HttpError(404, "capture_not_found", "UDP capture was not found");
    writeJson(response, 200, { capture });
    return true;
  }
  if (path.length === 3 && resource === "captures" && action === "replay" && request.method === "POST") {
    const { analysis, ...capture } = runtime.replayCapture(id!, scope);
    writeJson(response, 200, { capture, analysis });
    return true;
  }
  throw new HttpError(404, "not_found", "No matching hardware UDP operation.");
}

function writeUdpError(response: ServerResponse, error: unknown): true {
  const statusCode = error instanceof HttpError
    ? error.statusCode
    : error instanceof HardwareProtocolUdpRuntimeError
      ? runtimeErrorStatus(error.code)
      : error instanceof HardwareProtocolUdpRuntimeExecutionError
        ? transportErrorStatus(error.transportCode)
        : 400;
  writeJson(response, statusCode, {
    error: error instanceof HttpError
      ? error.code
      : error instanceof HardwareProtocolUdpRuntimeError
        ? error.code
        : error instanceof HardwareProtocolUdpRuntimeExecutionError
          ? error.code
          : "bad_request",
    message: error instanceof Error ? error.message : String(error),
    ...(error instanceof HardwareProtocolUdpRuntimeExecutionError
      ? { captureId: error.captureId, transportCode: error.transportCode }
      : {}),
  });
  return true;
}

function parseTarget(value: unknown, allowExpectedConnectionRevision = false): HardwareProtocolUdpRuntimeTargetV1 {
  if (!isRecord(value) || typeof value.targetId !== "string" || (value.protocol !== "bacnet-ip" && value.protocol !== "coap")
    || !isHardwareProtocolUdpConnectionProfileV1(value.profile)) {
    throw new HttpError(400, "invalid_target", "targetId, protocol, and a valid UDP profile are required");
  }
  assertOnlyKeys(value, allowExpectedConnectionRevision
    ? ["targetId", "protocol", "profile", "expectedConnectionRevision"]
    : ["targetId", "protocol", "profile"]);
  return { targetId: value.targetId, protocol: value.protocol, profile: value.profile };
}

function parseTargetReplacement(value: unknown): HardwareProtocolUdpRuntimeTargetV1 & { readonly expectedConnectionRevision: string } {
  const target = parseTarget(value, true);
  if (!isRecord(value) || typeof value.expectedConnectionRevision !== "string" || value.expectedConnectionRevision.trim().length === 0) {
    throw new HttpError(400, "invalid_target", "expectedConnectionRevision is required for target replacement");
  }
  assertOnlyKeys(value, ["targetId", "protocol", "profile", "expectedConnectionRevision"]);
  return { ...target, expectedConnectionRevision: value.expectedConnectionRevision };
}

function parseTargetRevoke(value: unknown): { readonly expectedConnectionRevision: string } {
  if (!isRecord(value) || typeof value.expectedConnectionRevision !== "string" || value.expectedConnectionRevision.trim().length === 0) {
    throw new HttpError(400, "invalid_target", "expectedConnectionRevision is required for target revocation");
  }
  assertOnlyKeys(value, ["expectedConnectionRevision"]);
  return { expectedConnectionRevision: value.expectedConnectionRevision };
}

function parseBacnetReadProperty(value: unknown): BacnetIpReadPropertyV1 {
  if (!isRecord(value)) throw new HttpError(400, "invalid_request", "BACnet ReadProperty input must be an object");
  assertOnlyKeys(value, ["invokeId", "objectType", "objectInstance", "propertyId"]);
  return {
    invokeId: boundedInteger(value.invokeId, "invokeId", 0, 255),
    objectType: boundedInteger(value.objectType, "objectType", 0, 1023),
    objectInstance: boundedInteger(value.objectInstance, "objectInstance", 0, 0x3fffff),
    propertyId: boundedInteger(value.propertyId, "propertyId", 0, 0xffffffff),
  };
}

function parseCoapRequest(value: unknown): CoapRequestV1 {
  if (!isRecord(value)) throw new HttpError(400, "invalid_request", "CoAP request input must be an object");
  assertOnlyKeys(value, ["messageId", "tokenHex", "method", "path", "query", "payloadBase64", "confirmable"]);
  if (typeof value.method !== "string" || !["get", "post", "put", "delete"].includes(value.method)) {
    throw new HttpError(400, "invalid_request", "CoAP method is invalid");
  }
  if (typeof value.path !== "string" || !value.path.startsWith("/") || /[\u0000-\u001f\u007f]/u.test(value.path)) {
    throw new HttpError(400, "invalid_request", "CoAP path is invalid");
  }
  if (value.query !== undefined && (typeof value.query !== "string" || /[\u0000-\u001f\u007f]/u.test(value.query))) {
    throw new HttpError(400, "invalid_request", "CoAP query is invalid");
  }
  if (value.confirmable !== undefined && typeof value.confirmable !== "boolean") {
    throw new HttpError(400, "invalid_request", "CoAP confirmable must be boolean");
  }
  const token = value.tokenHex === undefined ? new Uint8Array() : decodeHex(value.tokenHex, "tokenHex", 8);
  const payload = value.payloadBase64 === undefined ? undefined : decodeBase64(value.payloadBase64, "payloadBase64", 48 * 1024);
  return {
    messageId: boundedInteger(value.messageId, "messageId", 0, 65_535),
    token,
    method: value.method as CoapRequestV1["method"],
    path: value.path,
    ...(value.query === undefined ? {} : { query: value.query }),
    ...(payload === undefined ? {} : { payload }),
    ...(value.confirmable === undefined ? {} : { confirmable: value.confirmable }),
  };
}

function boundedInteger(value: unknown, label: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) {
    throw new HttpError(400, "invalid_request", `${label} must be an integer between ${minimum} and ${maximum}`);
  }
  return value as number;
}

function decodeHex(value: unknown, label: string, maxBytes: number): Uint8Array {
  if (typeof value !== "string" || value.length % 2 !== 0 || value.length > maxBytes * 2 || !/^[0-9a-f]*$/u.test(value)) {
    throw new HttpError(400, "invalid_request", `${label} must be lowercase hexadecimal`);
  }
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}

function decodeBase64(value: unknown, label: string, maxBytes: number): Uint8Array {
  if (typeof value !== "string" || value.length > Math.ceil(maxBytes * 4 / 3) + 4 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(value)) {
    throw new HttpError(400, "invalid_request", `${label} must be base64`);
  }
  const bytes = Buffer.from(value, "base64");
  if (bytes.length > maxBytes || value.replace(/=+$/u, "").length % 4 === 1) throw new HttpError(400, "invalid_request", `${label} is invalid`);
  return new Uint8Array(bytes);
}

function assertOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedKeys = new Set(allowed);
  const unexpected = Object.keys(value).find(key => !allowedKeys.has(key));
  if (unexpected) throw new HttpError(400, "invalid_request", `Unexpected field: ${unexpected}`);
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return undefined; }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function runtimeErrorStatus(code: HardwareProtocolUdpRuntimeError["code"]): number {
  if (code === "protocol_capability_denied") return 403;
  if (code === "target_not_found" || code === "capture_not_found") return 404;
  if (code === "invalid_capture") return 422;
  if (code === "target_revision_conflict" || code === "capture_id_conflict") return 409;
  if (code === "target_revoked") return 410;
  return 400;
}

function transportErrorStatus(code: string): number {
  return code === "connect_timeout" || code === "request_timeout" ? 504 : 502;
}
