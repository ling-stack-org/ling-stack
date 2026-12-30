import type { IncomingMessage, ServerResponse } from "node:http";

import {
  isMqttDeviceCommandRequestV1,
  type JsonValue,
  type MqttDeviceCommandRequestV1,
} from "@ling-stack/contracts";
import { MqttDeviceCommandError } from "@ling-stack/core";
import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";
import { MqttDeviceCommandRuntime, MqttDeviceCommandRuntimeError } from "./mqtt-command-runtime.js";

const ROUTE_PREFIX = "/device-support/mqtt";
const MAX_BODY_BYTES = 256 * 1024;

export async function handleMqttDeviceCommandRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  runtime?: MqttDeviceCommandRuntime,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "mqtt") return false;
    if (!runtime) throw new HttpError(503, "broker_unavailable", "The MQTT command runtime is unavailable.");
    if (segments.length === 3 && segments[2] === "targets" && request.method === "GET") {
      writeJson(response, 200, { targets: runtime.listTargets() });
      return true;
    }
    if (segments.length === 5 && segments[2] === "targets" && segments[4] === "command" && request.method === "POST") {
      const targetDeviceId = segments[3]!;
      const input = parseCommand(await readJsonBody(request, MAX_BODY_BYTES), targetDeviceId);
      const result = await runtime.execute({
        targetDeviceId,
        ownerId: input.ownerId,
        capabilityId: input.capabilityId,
        request: input.request,
      });
      writeJson(response, 200, { targetDeviceId, capabilityId: input.capabilityId, ...result });
      return true;
    }
    throw new HttpError(404, "not_found", "No matching MQTT command operation.");
  } catch (error) {
    const status = error instanceof HttpError ? error.statusCode
      : error instanceof MqttDeviceCommandRuntimeError ? runtimeErrorStatus(error.code)
      : error instanceof MqttDeviceCommandError ? commandErrorStatus(error.code)
      : 400;
    writeJson(response, status, {
      error: error instanceof HttpError ? error.code : error instanceof MqttDeviceCommandRuntimeError ? error.code : error instanceof MqttDeviceCommandError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function parseCommand(value: unknown, targetDeviceId: string): {
  readonly ownerId: string;
  readonly capabilityId: string;
  readonly request: MqttDeviceCommandRequestV1;
} {
  if (!isRecord(value)) throw new HttpError(400, "invalid_request", "MQTT command body must be an object");
  assertOnlyKeys(value, ["commandId", "dispatchId", "ownerId", "capabilityId", "connectionRevision", "payload", "requestedAt", "deadlineAt"]);
  for (const key of ["commandId", "dispatchId", "ownerId", "capabilityId", "connectionRevision", "requestedAt", "deadlineAt"] as const) {
    if (typeof value[key] !== "string" || value[key].length === 0 || value[key].length > 512) {
      throw new HttpError(400, "invalid_request", `${key} is required`);
    }
  }
  if (!isJsonValue(value.payload)) throw new HttpError(400, "invalid_request", "payload must be JSON");
  const request: MqttDeviceCommandRequestV1 = {
    schemaVersion: "1.0",
    commandId: value.commandId as string,
    dispatchId: value.dispatchId as string,
    bindingId: "route-bound",
    targetDeviceId,
    ownerKind: "daemon",
    ownerId: value.ownerId as string,
    connectionRevision: value.connectionRevision as string,
    payload: value.payload,
    requestedAt: value.requestedAt as string,
    deadlineAt: value.deadlineAt as string,
  };
  if (!isMqttDeviceCommandRequestV1(request)) throw new HttpError(400, "invalid_request", "MQTT command request is invalid");
  return { ownerId: value.ownerId as string, capabilityId: value.capabilityId as string, request };
}

function runtimeErrorStatus(code: MqttDeviceCommandRuntimeError["code"]): number {
  if (code === "target_not_found") return 404;
  if (code === "owner_mismatch" || code === "capability_mismatch") return 403;
  if (code === "binding_conflict") return 409;
  return 400;
}

function commandErrorStatus(code: MqttDeviceCommandError["code"]): number {
  if (code === "publish_failed") return 502;
  if (code === "observation_failed") return 502;
  if (code === "binding_conflict") return 409;
  return 400;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  return isRecord(value) && Object.values(value).every(isJsonValue);
}

function assertOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
  const keys = new Set(allowed);
  const unexpected = Object.keys(value).find(key => !keys.has(key));
  if (unexpected) throw new HttpError(400, "invalid_request", `Unexpected field: ${unexpected}`);
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return undefined; }
}
