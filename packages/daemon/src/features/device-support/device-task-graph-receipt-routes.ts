import type { IncomingMessage, ServerResponse } from "node:http";

import {
  DeviceTaskGraphReceiptReplicationError,
  type DeviceTaskGraphReceiptReplicationRuntime,
} from "@ling-stack/core";
import {
  isDeviceTaskGraphDispatchReceiptV1,
  isDeviceTaskGraphReceiptReplicationEnvelopeV1,
  type DeviceTaskGraphDispatchReceiptV1,
  type DeviceTaskGraphReceiptReplicationEnvelopeV1,
} from "@ling-stack/contracts";

import type { DeviceTaskGraphReceiptReplicationRuntimeRegistry } from "../../context.js";
import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

const ROUTE_PREFIX = "/device-support/task-graph/receipts";
const MAX_BODY_BYTES = 512 * 1024;

/** Both owner identities and the live route revision must match the authenticated channel. */
export async function handleDeviceTaskGraphReceiptRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  registry?: DeviceTaskGraphReceiptReplicationRuntimeRegistry,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments.length !== 4
      || segments[0] !== "device-support"
      || segments[1] !== "task-graph"
      || segments[2] !== "receipts") return false;
    if (!registry) {
      writeJson(response, 503, {
        error: "device_task_graph_receipt_unavailable",
        message: "No device task graph receipt replication registry is configured",
      });
      return true;
    }
    if (request.method !== "POST") {
      writeJson(response, 404, { error: "not_found", message: `No device task graph receipt route for ${request.method} ${url.pathname}` });
      return true;
    }
    if (segments[3] === "read") {
      if (!registry.readVerified) {
        throw new HttpError(503, "device_task_graph_receipt_unavailable", "Verified graph receipt lookup is unavailable");
      }
      const body = await readJsonBody(request, 4096);
      if (!isRecord(body) || !hasOnlyKeys(body, ["actionId", "replicationId"]) || !isReceiptId(body.actionId)
        || (body.replicationId !== undefined && !isReceiptId(body.replicationId))) {
        throw new HttpError(400, "invalid_request", "A receipt action ID and optional replication ID are required");
      }
      const proof = registry.readVerified(request.headers.authorization, body.actionId, body.replicationId);
      if (!proof) throw new HttpError(404, "not_found", "No current verified receipt matches this action");
      response.setHeader("cache-control", "no-store");
      writeJson(response, 200, proof);
      return true;
    }
    const body = await readJsonBody(request, MAX_BODY_BYTES);
    if (segments[3] === "publish") {
      const input = parsePublish(body);
      const runtime = requireRuntime(registry, input.receipt.ownerKind, input.receipt.ownerId);
      authorize(registry.resolveRoute?.(request, "publish"), input);
      writeJson(response, 201, {
        envelope: runtime.publish({
          targetOwnerKind: input.targetOwnerKind,
          targetOwnerId: input.targetOwnerId,
          receipt: input.receipt,
          ...(input.replicationId === undefined ? {} : { replicationId: input.replicationId }),
          ...(input.nonce === undefined ? {} : { nonce: input.nonce }),
        }),
      });
      return true;
    }
    if (segments[3] === "accept") {
      const input = parseAccept(body);
      const runtime = requireRuntime(registry, input.envelope.targetOwnerKind, input.envelope.targetOwnerId);
      const route = authorize(registry.resolveRoute?.(request, "accept", input.envelope), input.envelope);
      if (route.routeRevision !== input.routeRevision) throw new HttpError(409, "stale_route", "Receipt route is stale");
      writeJson(response, 200, {
        result: route.acceptVerified ? route.acceptVerified() : runtime.accept(input.envelope, {
          targetOwnerKind: route.targetOwnerKind,
          targetOwnerId: route.targetOwnerId,
          routeRevision: route.routeRevision,
        }),
      });
      return true;
    }
    writeJson(response, 404, { error: "not_found", message: `No device task graph receipt route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof DeviceTaskGraphReceiptReplicationError
        ? receiptErrorStatus(error.code)
        : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError
        ? error.code
        : error instanceof DeviceTaskGraphReceiptReplicationError
          ? error.code
          : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function authorize(
  route: ReturnType<NonNullable<DeviceTaskGraphReceiptReplicationRuntimeRegistry["resolveRoute"]>>,
  input: Pick<DeviceTaskGraphReceiptReplicationEnvelopeV1, "targetOwnerKind" | "targetOwnerId" | "receipt">,
) {
  if (!route || route.sourceOwnerKind !== input.receipt.ownerKind || route.sourceOwnerId !== input.receipt.ownerId
    || route.targetOwnerKind !== input.targetOwnerKind || route.targetOwnerId !== input.targetOwnerId) {
    throw new HttpError(403, "receipt_peer_forbidden", "The receipt does not match an authorized peer route");
  }
  if (route.routeRevision !== input.receipt.routeRevision) throw new HttpError(409, "stale_route", "Receipt route is stale");
  return route;
}

function parsePublish(value: unknown): {
  readonly targetOwnerKind: DeviceTaskGraphDispatchReceiptV1["ownerKind"];
  readonly targetOwnerId: string;
  readonly receipt: DeviceTaskGraphDispatchReceiptV1;
  readonly replicationId?: string;
  readonly nonce?: string;
} {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["targetOwnerKind", "targetOwnerId", "receipt", "replicationId", "nonce"])
    || !isOwnerKind(value.targetOwnerKind)
    || !isText(value.targetOwnerId)
    || !isDeviceTaskGraphDispatchReceiptV1(value.receipt)
    || !isOptionalText(value.replicationId)
    || !isOptionalText(value.nonce)) {
    throw new HttpError(400, "invalid_request", "receipt publish input is invalid");
  }
  return {
    targetOwnerKind: value.targetOwnerKind,
    targetOwnerId: value.targetOwnerId,
    receipt: value.receipt,
    ...(value.replicationId === undefined ? {} : { replicationId: value.replicationId }),
    ...(value.nonce === undefined ? {} : { nonce: value.nonce }),
  };
}

function parseAccept(value: unknown): {
  readonly envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1;
  readonly routeRevision: string;
} {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["envelope", "routeRevision"])
    || !isDeviceTaskGraphReceiptReplicationEnvelopeV1(value.envelope)
    || !isText(value.routeRevision, 128)) {
    throw new HttpError(400, "invalid_request", "receipt accept input is invalid");
  }
  return { envelope: value.envelope, routeRevision: value.routeRevision };
}

function requireRuntime(
  registry: DeviceTaskGraphReceiptReplicationRuntimeRegistry,
  ownerKind: DeviceTaskGraphDispatchReceiptV1["ownerKind"],
  ownerId: string,
): DeviceTaskGraphReceiptReplicationRuntime {
  const runtime = registry.get(ownerKind, ownerId);
  if (!runtime) throw new HttpError(404, "not_found", `Receipt replication runtime is not registered: ${ownerKind}/${ownerId}`);
  return runtime;
}

function receiptErrorStatus(code: DeviceTaskGraphReceiptReplicationError["code"]): number {
  if (code === "invalid_envelope") return 400;
  if (code === "store_conflict" || code === "invalid_target") return 409;
  return 409;
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); }
  catch { return undefined; }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedKeys = new Set(allowed);
  return Object.keys(value).every(key => allowedKeys.has(key));
}

function isText(value: unknown, max = 512): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

function isOptionalText(value: unknown, max = 256): value is string | undefined {
  return value === undefined || isText(value, max);
}

function isReceiptId(value: unknown): value is string {
  return isText(value, 256) && value.trim() === value && !value.includes("\0");
}

function isOwnerKind(value: unknown): value is DeviceTaskGraphDispatchReceiptV1["ownerKind"] {
  return value === "daemon" || value === "mobile" || value === "edge";
}
