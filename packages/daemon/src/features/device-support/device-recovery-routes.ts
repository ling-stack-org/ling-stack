import type { IncomingMessage, ServerResponse } from "node:http";

import {
  DeviceBrokerError,
  DeviceRecoveryRuntime,
  DeviceRecoveryRuntimeError,
  type DeviceRecoveryExecutorRegistryV1,
} from "@ling-stack/core";
import { isDeviceRecoveryExecutionRequestV1 } from "@ling-stack/contracts";

import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

const ROUTE_PREFIX = "/device-support/recovery";
const MAX_BODY_BYTES = 128 * 1024;

/** Durable recovery-plan creation, execution, and explicit retry routes. */
export async function handleDeviceRecoveryRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  runtime: DeviceRecoveryRuntime,
  executors?: DeviceRecoveryExecutorRegistryV1,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "recovery") return false;
    if (segments.length === 2 && request.method === "POST") {
      const body = await readJsonBody(request, MAX_BODY_BYTES);
      if (typeof body === "object" && body !== null && Object.keys(body).length === 1
        && "originalAttemptId" in body && typeof body.originalAttemptId === "string") {
        writeJson(response, 201, { recovery: runtime.createFromAttempt(body.originalAttemptId) });
        return true;
      }
      if (!isDeviceRecoveryExecutionRequestV1(body)) {
        throw new HttpError(400, "invalid_request", "recovery execution request is invalid");
      }
      writeJson(response, 201, { recovery: runtime.create(body) });
      return true;
    }
    if (segments.length === 3 && request.method === "GET") {
      writeJson(response, 200, { recovery: runtime.get(segments[2]!) });
      return true;
    }
    if (segments.length === 4 && request.method === "POST") {
      const recoveryId = segments[2]!;
      const operation = segments[3]!;
      if (operation === "retry") {
        writeJson(response, 200, { recovery: runtime.retryUnknown(recoveryId) });
        return true;
      }
      if (operation === "execute") {
        const recovery = runtime.get(recoveryId);
        const executor = executors?.get(recoveryId, {
          targetDeviceId: recovery.request.targetDeviceId,
          ownerKind: recovery.request.ownerKind,
          ownerId: recovery.request.ownerId,
          routeRevision: recovery.request.routeRevision,
          connectionRevision: recovery.request.connectionRevision,
        });
        if (!executor) {
          writeJson(response, 503, { error: "service_unavailable", message: "no recovery executor is registered for this recovery" });
          return true;
        }
        writeJson(response, 200, { recovery: await runtime.execute(recoveryId, executor) });
        return true;
      }
    }
    writeJson(response, 404, { error: "not_found", message: `No recovery route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    if (error instanceof DeviceBrokerError) {
      writeJson(response, error.code === "missing_target" ? 404 : 409, { error: error.code, message: error.message });
      return true;
    }
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof DeviceRecoveryRuntimeError
        ? recoveryErrorStatus(error.code)
        : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError ? error.code : error instanceof DeviceRecoveryRuntimeError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function recoveryErrorStatus(code: DeviceRecoveryRuntimeError["code"]): number {
  if (code === "not_found") return 404;
  if (code === "already_running" || code === "conflict" || code === "deadline_expired" || code === "attempts_exhausted" || code === "store_conflict" || code === "executor_binding_mismatch") return 409;
  if (code === "invalid_outcome") return 502;
  return 400;
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return undefined; }
}
