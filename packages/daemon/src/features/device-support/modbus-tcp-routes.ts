import type { IncomingMessage, ServerResponse } from "node:http";

import { isModbusTcpConnectionProfileV1 } from "@ling-stack/contracts";
import type { ModbusTcpRuntimeDiagnosticRequestV1, ModbusTcpRuntimeRegisterOperationV1, ModbusTcpSessionScopeV1 } from "./modbus-tcp-runtime.js";
import { ModbusTcpRuntime, ModbusTcpRuntimeError, ModbusTcpRuntimeExecutionError } from "./modbus-tcp-runtime.js";
import { parseRegisterRead, type ModbusRegisterReadTasks } from "./modbus-register-read-tasks.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";
import { HttpError } from "../../errors.js";

const ROUTE_PREFIX = "/device-support/modbus-tcp";
const MAX_BODY_BYTES = 64 * 1024;

/** Handles the authenticated daemon-side Modbus TCP developer workbench routes. */
export async function handleModbusTcpRuntimeRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  runtime: ModbusTcpRuntime,
  readTasks?: ModbusRegisterReadTasks,
  scope?: ModbusTcpSessionScopeV1,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "modbus-tcp") {
      return false;
    }
    if (segments.length === 3 && segments[2] === "targets" && request.method === "GET") {
      writeJson(response, 200, { targets: runtime.listTargets() });
      return true;
    }
    if (segments.length === 3 && segments[2] === "targets" && request.method === "POST") {
      const input = parseTarget(await readJsonBody(request, MAX_BODY_BYTES));
      writeJson(response, 201, { target: runtime.registerTarget(input) });
      return true;
    }
    if (segments.length === 4 && segments[2] === "targets" && request.method === "PUT") {
      const input = parseTargetReplacement(await readJsonBody(request, MAX_BODY_BYTES));
      if (input.targetId !== segments[3]) throw new HttpError(400, "target_id_mismatch", "target id in the path must match the request body");
      writeJson(response, 200, { target: runtime.replaceTarget(input.targetId, input.profile, input.expectedConnectionRevision) });
      return true;
    }
    if (segments.length === 4 && segments[2] === "targets" && request.method === "DELETE") {
      const input = parseTargetRevoke(await readJsonBody(request, MAX_BODY_BYTES));
      runtime.revokeTarget(segments[3]!, input.expectedConnectionRevision);
      writeJson(response, 200, { targetId: segments[3], revoked: true });
      return true;
    }
    if (segments[2] === "targets" && segments[4] === "read-tasks") {
      if (!readTasks) throw new HttpError(503, "broker_unavailable", "The register read broker is unavailable.");
      if (segments.length === 5 && request.method === "POST") {
        const input = parseRegisterRead(await readJsonBody(request, MAX_BODY_BYTES));
        writeJson(response, 202, await readTasks.create(segments[3]!, input));
        return true;
      }
      if (segments.length === 6 && request.method === "GET") {
        writeJson(response, 200, readTasks.get(segments[3]!, segments[5]!));
        return true;
      }
    }
    if (segments.length === 5 && segments[2] === "targets" && segments[4] === "diagnose" && request.method === "POST") {
      const input = parseDiagnostic(await readJsonBody(request, MAX_BODY_BYTES));
      if ([5, 6, 15, 16, 22, 23].includes(input.functionCode)) {
        throw new HttpError(409, "write_review_required", "Mutating Modbus function codes require a prepare and exact-digest confirmation.");
      }
      const result = await runtime.diagnose(segments[3]!, input, scope);
      writeJson(response, 200, { ...result, response: serializeFrame(result.response) });
      return true;
    }
    if (segments.length === 5 && segments[2] === "targets" && segments[4] === "register-operation" && request.method === "POST") {
      const input = parseRegisterOperation(await readJsonBody(request, MAX_BODY_BYTES));
      if (isWriteOperation(input)) {
        throw new HttpError(409, "write_review_required", "Mutating Modbus operations require a prepare and exact-digest confirmation.");
      }
      const result = await runtime.registerOperation(segments[3]!, input, scope);
      writeJson(response, 200, result);
      return true;
    }
    if (segments.length === 5 && segments[2] === "targets" && segments[4] === "write-review" && request.method === "POST") {
      const input = parseRegisterOperation(await readJsonBody(request, MAX_BODY_BYTES));
      if (!isWriteOperation(input)) throw new HttpError(400, "invalid_request", "A Modbus FC06 or FC16 write operation is required.");
      writeJson(response, 202, { review: runtime.prepareWriteReview(segments[3]!, input, 5 * 60_000, scope) });
      return true;
    }
    if (segments.length === 6 && segments[2] === "targets" && segments[4] === "write-review" && request.method === "GET") {
      const review = runtime.getWriteReview(segments[5]!, scope);
      if (review.targetId !== segments[3]) throw new HttpError(409, "target_changed", "The write review belongs to another target.");
      writeJson(response, 200, { review });
      return true;
    }
    if (segments.length === 7 && segments[2] === "targets" && segments[4] === "write-review" && segments[6] === "confirm" && request.method === "POST") {
      const input = parseWriteReviewConfirmation(await readJsonBody(request, MAX_BODY_BYTES));
      const review = runtime.getWriteReview(segments[5]!, scope);
      if (review.targetId !== segments[3]) throw new HttpError(409, "target_changed", "The write review belongs to another target.");
      writeJson(response, 200, { review: await runtime.confirmWriteReview(segments[5]!, input.actionDigest, scope) });
      return true;
    }
    if (segments.length === 4 && segments[2] === "captures" && request.method === "GET") {
      const capture = runtime.getCapture(segments[3]!, scope);
      if (!capture) throw new HttpError(404, "capture_not_found", "Modbus TCP capture was not found");
      writeJson(response, 200, { capture });
      return true;
    }
    if (segments.length === 5 && segments[2] === "captures" && segments[4] === "replay" && request.method === "POST") {
      writeJson(response, 200, runtime.replayCapture(segments[3]!, scope));
      return true;
    }
    writeJson(response, 404, { error: "not_found", message: `No Modbus TCP route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof ModbusTcpRuntimeError
        ? runtimeErrorStatus(error.code)
        : error instanceof ModbusTcpRuntimeExecutionError
          ? transportErrorStatus(error.transportCode)
        : isTransportError(error)
          ? transportErrorStatus(error.code)
          : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError ? error.code : error instanceof ModbusTcpRuntimeError ? error.code : error instanceof ModbusTcpRuntimeExecutionError ? error.code : isTransportError(error) ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
      ...(error instanceof ModbusTcpRuntimeExecutionError ? { captureId: error.captureId, transportCode: error.transportCode } : {}),
    });
    return true;
  }
}

/** Developer sessions can use only the pinned target and protocol operations. */
export function handleScopedModbusTcpRoute(
  request: IncomingMessage,
  response: ServerResponse,
  operation: readonly string[],
  runtime: ModbusTcpRuntime,
  scope: ModbusTcpSessionScopeV1,
): Promise<boolean> {
  const forwarded = new URL(`http://localhost/device-support/modbus-tcp/targets/${encodeURIComponent(scope.session.target.deviceId)}/${operation.map(encodeURIComponent).join("/")}`);
  return handleModbusTcpRuntimeRoute(request, response, forwarded, runtime, undefined, scope);
}

function parseTarget(value: unknown): { readonly targetId: string; readonly profile: import("@ling-stack/contracts").ModbusTcpConnectionProfileV1 } {
  if (!isRecord(value) || typeof value.targetId !== "string" || !isModbusTcpConnectionProfileV1(value.profile)) {
    throw new HttpError(400, "invalid_target", "targetId and a valid Modbus TCP profile are required");
  }
  return { targetId: value.targetId, profile: value.profile };
}

function parseTargetReplacement(value: unknown): {
  readonly targetId: string;
  readonly profile: import("@ling-stack/contracts").ModbusTcpConnectionProfileV1;
  readonly expectedConnectionRevision: string;
} {
  const target = parseTarget(value);
  if (!isRecord(value) || typeof value.expectedConnectionRevision !== "string" || value.expectedConnectionRevision.trim().length === 0) {
    throw new HttpError(400, "invalid_target", "expectedConnectionRevision is required for target replacement");
  }
  return { ...target, expectedConnectionRevision: value.expectedConnectionRevision };
}

function parseTargetRevoke(value: unknown): { readonly expectedConnectionRevision: string } {
  if (!isRecord(value) || typeof value.expectedConnectionRevision !== "string" || value.expectedConnectionRevision.trim().length === 0) {
    throw new HttpError(400, "invalid_target", "expectedConnectionRevision is required for target revocation");
  }
  return { expectedConnectionRevision: value.expectedConnectionRevision };
}

function parseDiagnostic(value: unknown): ModbusTcpRuntimeDiagnosticRequestV1 {
  if (!isRecord(value) || !Number.isSafeInteger(value.transactionId) || !Number.isSafeInteger(value.functionCode)) {
    throw new HttpError(400, "invalid_request", "transactionId and functionCode are required integers");
  }
  const unitId = value.unitId === undefined ? undefined : asInteger(value.unitId, "unitId");
  const dataHex = value.dataHex === undefined ? undefined : value.dataHex;
  if (dataHex !== undefined && (typeof dataHex !== "string" || dataHex.length > 504 || dataHex.length % 2 !== 0 || !/^[0-9a-f]*$/u.test(dataHex))) {
    throw new HttpError(400, "invalid_request", "dataHex must be lowercase hexadecimal with at most 252 bytes");
  }
  return {
    transactionId: asInteger(value.transactionId, "transactionId"),
    functionCode: asInteger(value.functionCode, "functionCode"),
    ...(unitId === undefined ? {} : { unitId }),
    ...(dataHex === undefined ? {} : { data: hexBytes(dataHex) }),
  };
}

function parseRegisterOperation(value: unknown): ModbusTcpRuntimeRegisterOperationV1 {
  if (!isRecord(value) || typeof value.kind !== "string") {
    throw new HttpError(400, "invalid_request", "A typed Modbus register operation kind is required");
  }
  const transactionId = asInteger(value.transactionId, "transactionId");
  const unitId = value.unitId === undefined ? undefined : asBoundedInteger(value.unitId, "unitId", 0, 255);
  const address = asBoundedInteger(value.address, "address", 0, 65_535);
  if (value.kind === "read_holding_registers" || value.kind === "read_input_registers") {
    assertOnlyKeys(value, ["kind", "transactionId", "unitId", "address", "quantity"]);
    return {
      kind: value.kind,
      transactionId,
      ...(unitId === undefined ? {} : { unitId }),
      address,
      quantity: asBoundedInteger(value.quantity, "quantity", 1, 125),
    };
  }
  if (value.kind === "write_single_register") {
    assertOnlyKeys(value, ["kind", "transactionId", "unitId", "address", "value"]);
    return {
      kind: value.kind,
      transactionId,
      ...(unitId === undefined ? {} : { unitId }),
      address,
      value: asBoundedInteger(value.value, "value", 0, 65_535),
    };
  }
  if (value.kind === "write_multiple_registers") {
    assertOnlyKeys(value, ["kind", "transactionId", "unitId", "address", "values"]);
    if (!Array.isArray(value.values) || value.values.length < 1 || value.values.length > 123) {
      throw new HttpError(400, "invalid_request", "values must contain between 1 and 123 registers");
    }
    return {
      kind: value.kind,
      transactionId,
      ...(unitId === undefined ? {} : { unitId }),
      address,
      values: value.values.map((entry, index) => asBoundedInteger(entry, `values[${index}]`, 0, 65_535)),
    };
  }
  throw new HttpError(400, "invalid_request", "Unsupported typed Modbus register operation");
}

function parseWriteReviewConfirmation(value: unknown): { readonly actionDigest: string } {
  if (!isRecord(value) || typeof value.actionDigest !== "string" || !/^[a-f0-9]{64}$/u.test(value.actionDigest)) {
    throw new HttpError(400, "invalid_request", "An exact 64-character write action digest is required.");
  }
  assertOnlyKeys(value, ["actionDigest"]);
  return { actionDigest: value.actionDigest };
}

function isWriteOperation(value: ModbusTcpRuntimeRegisterOperationV1): value is Extract<ModbusTcpRuntimeRegisterOperationV1, { readonly kind: "write_single_register" | "write_multiple_registers" }> {
  return value.kind === "write_single_register" || value.kind === "write_multiple_registers";
}

function asInteger(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value)) throw new HttpError(400, "invalid_request", `${label} must be an integer`);
  return value as number;
}

function asBoundedInteger(value: unknown, label: string, minimum: number, maximum: number): number {
  const integer = asInteger(value, label);
  if (integer < minimum || integer > maximum) throw new HttpError(400, "invalid_request", `${label} must be between ${minimum} and ${maximum}`);
  return integer;
}

function assertOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedKeys = new Set(allowed);
  const unexpected = Object.keys(value).find((key) => !allowedKeys.has(key));
  if (unexpected) throw new HttpError(400, "invalid_request", `Unexpected field: ${unexpected}`);
}

function hexBytes(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}

function serializeFrame(frame: import("@ling-stack/core").ModbusTcpFrameV1): Record<string, unknown> {
  return {
    transactionId: frame.transactionId,
    protocolId: frame.protocolId,
    length: frame.length,
    unitId: frame.unitId,
    functionCode: frame.pdu.functionCode,
    dataHex: [...frame.pdu.data].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
    ...(frame.pdu.exceptionCode === undefined ? {} : { exceptionCode: frame.pdu.exceptionCode }),
  };
}

function decodeSegments(pathname: string): string[] | undefined {
  try {
    return pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function runtimeErrorStatus(code: ModbusTcpRuntimeError["code"]): number {
  if (code === "target_not_found" || code === "capture_not_found") return 404;
  if (code === "target_revision_conflict" || code === "write_review_conflict" || code === "write_review_expired") return 409;
  if (code === "write_review_not_found") return 404;
  if (code === "target_revoked") return 410;
  if (code === "authorization_expired" || code === "protocol_capability_denied") return 403;
  return 400;
}

function isTransportError(error: unknown): error is { readonly code: string } {
  return isRecord(error) && typeof error.code === "string" && error.name === "ModbusTcpTransportError";
}

function transportErrorStatus(code: string): number {
  return code === "connect_timeout" || code === "request_timeout" ? 504 : 502;
}
