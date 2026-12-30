import type { IncomingMessage, ServerResponse } from "node:http";

import {
  DeviceSafetyManager,
  DeviceSafetyManagerError,
} from "@ling-stack/core";
import {
  isDevicePhysicalEvidenceV1,
  isDeviceSafetyActionRequestV1,
  type DevicePhysicalEvidenceV1,
  type DeviceSafetyActionRequestV1,
} from "@ling-stack/contracts";

import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

const ROUTE_PREFIX = "/device-support/safety";
const MAX_BODY_BYTES = 128 * 1024;

/**
 * Target action admission and lifecycle routes. Secret material is intentionally
 * not exposed by HTTP; executors resolve it through the injected broker after
 * an admitted action has been bound to its target and authority.
 */
export async function handleDeviceSafetyRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  manager: DeviceSafetyManager,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "safety") return false;
    if (segments.length === 3 && segments[2] === "admit" && request.method === "POST") {
      const body = parseRecord(await readJsonBody(request, MAX_BODY_BYTES));
      const action = parseAction(body.action);
      const evidence = parseEvidence(body.evidence);
      writeJson(response, 201, { attempt: manager.admit(action, evidence) });
      return true;
    }
    if (segments.length === 3 && request.method === "GET") {
      const attempt = manager.get(segments[2]!);
      writeJson(response, 200, { attempt, audits: manager.store.listAudits(segments[2]!) });
      return true;
    }
    if (segments.length === 4 && request.method === "POST") {
      const actionId = segments[2]!;
      const operation = segments[3]!;
      let attempt;
      if (operation === "start") attempt = manager.start(actionId);
      else if (operation === "cancel") attempt = manager.requestCancel(actionId);
      else if (operation === "revoke") attempt = manager.revoke(actionId);
      else if (operation === "outcome") {
        const body = parseRecord(await readJsonBody(request, MAX_BODY_BYTES));
        if (!isChoice(body.outcome, ["verified", "failed", "unknown", "cancelled"] as const) || typeof body.outcomeRef !== "string" || body.outcomeRef.length === 0) {
          throw new HttpError(400, "invalid_outcome", "outcome and outcomeRef are required");
        }
        attempt = manager.recordOutcome(actionId, body.outcome, body.outcomeRef);
      } else if (operation === "reconcile") {
        const body = parseRecord(await readJsonBody(request, MAX_BODY_BYTES));
        if (!isChoice(body.result, ["verified", "failed"] as const) || typeof body.recoveryRef !== "string" || body.recoveryRef.length === 0) {
          throw new HttpError(400, "invalid_recovery", "result and recoveryRef are required");
        }
        attempt = manager.reconcile(actionId, body.result, body.recoveryRef);
      } else {
        writeJson(response, 404, { error: "not_found", message: `No safety action for ${request.method} ${url.pathname}` });
        return true;
      }
      writeJson(response, 200, { attempt });
      return true;
    }
    writeJson(response, 404, { error: "not_found", message: `No safety route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof DeviceSafetyManagerError
        ? safetyErrorStatus(error.code)
        : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError ? error.code : error instanceof DeviceSafetyManagerError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function parseAction(value: unknown): DeviceSafetyActionRequestV1 {
  if (!isDeviceSafetyActionRequestV1(value)) throw new HttpError(400, "invalid_action", "device safety action is invalid");
  return value;
}

function parseEvidence(value: unknown): readonly DevicePhysicalEvidenceV1[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 128 || !value.every(isDevicePhysicalEvidenceV1)) {
    throw new HttpError(400, "invalid_evidence", "physical evidence is invalid");
  }
  return value;
}

function parseRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "invalid_request", "request must be an object");
  return value as Record<string, unknown>;
}

function isChoice<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return typeof value === "string" && choices.includes(value as T);
}

function safetyErrorStatus(code: DeviceSafetyManagerError["code"]): number {
  if (code === "not_found") return 404;
  if (code === "invalid_transition" || code === "revoked" || code === "not_admissible") return 409;
  return 400;
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return undefined; }
}
