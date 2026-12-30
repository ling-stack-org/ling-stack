import type { IncomingMessage, ServerResponse } from "node:http";

import {
  DeviceRuntimeUpgradeError,
  DeviceRuntimeUpgradeManager,
  type DeviceRuntimeUpgradeTarget,
} from "@ling-stack/core";
import {
  isDeviceRuntimeUpgradePlanInputV1,
  type DeviceRuntimeUpgradePlanInputV1,
  type DeviceRuntimeUpgradeRuntimeKindV1,
} from "@ling-stack/contracts";

import { HttpError } from "../../errors.js";
import { readJsonBody, readOptionalJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

const ROUTE_PREFIX = "/device-support/lifecycle";
const MAX_BODY_BYTES = 128 * 1024;

export interface DeviceRuntimeUpgradeExecutorRegistry {
  /** The resource kind is supplied so installations with several channels can select the matching target. */
  get(runtimeId: string, runtimeKind: DeviceRuntimeUpgradeRuntimeKindV1, resourceKind?: string): DeviceRuntimeUpgradeTarget | undefined;
}

export interface DeviceRuntimeUpgradeDeliveryReader {
  read(deliveryId: string): { readonly manifest?: { readonly kind?: string } } | undefined;
}

/** Owner-scoped runtime upgrade planning and target-executor handoff routes. */
export async function handleDeviceRuntimeUpgradeRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  manager: DeviceRuntimeUpgradeManager | undefined,
  executors: DeviceRuntimeUpgradeExecutorRegistry | undefined,
  deliveries?: DeviceRuntimeUpgradeDeliveryReader,
): Promise<boolean> {
  if (!url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  const segments = decodeSegments(url.pathname);
  if (!segments || segments[0] !== "device-support" || segments[1] !== "lifecycle" || segments[3] !== "upgrades") return false;
  if (!manager) {
    writeJson(response, 503, { error: "runtime_upgrade_unavailable", message: "Runtime upgrade execution is not configured" });
    return true;
  }
  try {
    const ownerScope = readOwnerScope(url);
    const deviceId = segments[2]!;
    if (segments.length === 4 && request.method === "GET") {
      assertDeviceOwner(manager, ownerScope, deviceId);
      writeJson(response, 200, { upgrades: manager.list(ownerScope, deviceId) });
      return true;
    }
    if (segments.length === 4 && request.method === "POST") {
      const input = parsePlan(await readJsonBody(request, MAX_BODY_BYTES), ownerScope, deviceId);
      writeJson(response, 201, { upgrade: manager.plan(input) });
      return true;
    }
    if (segments.length === 5 && request.method === "GET") {
      const upgrade = manager.get(segments[4]!);
      assertUpgradeOwner(upgrade, ownerScope, deviceId);
      writeJson(response, 200, { upgrade });
      return true;
    }
    if (segments.length === 6 && request.method === "POST") {
      const upgradeId = segments[4]!;
      const upgrade = manager.get(upgradeId);
      assertUpgradeOwner(upgrade, ownerScope, deviceId);
      const action = segments[5];
      if (action === "retry") {
        writeJson(response, 200, { upgrade: manager.retry(upgradeId) });
        return true;
      }
      if (action === "unknown") {
        const body = await readOptionalJsonBody(request, MAX_BODY_BYTES);
        writeJson(response, 200, { upgrade: manager.markUnknown(upgradeId, evidenceRef(body)) });
        return true;
      }
      const resourceKind = upgrade.resourceDeliveryId === undefined ? undefined
        : deliveries?.read(upgrade.resourceDeliveryId)?.manifest?.kind;
      const executor = executors?.get(upgrade.binding.runtimeId, upgrade.binding.runtimeKind, resourceKind);
      if (!executor) {
        writeJson(response, 503, { error: "runtime_upgrade_executor_unavailable", message: "Target runtime upgrade executor is not registered" });
        return true;
      }
      if (action === "execute") {
        writeJson(response, 200, { upgrade: await manager.execute(upgradeId, executor) });
        return true;
      }
      if (action === "rollback") {
        writeJson(response, 200, { upgrade: await manager.rollback(upgradeId, executor) });
        return true;
      }
    }
    writeJson(response, 404, { error: "not_found", message: `No runtime upgrade route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof DeviceRuntimeUpgradeError
        ? runtimeUpgradeErrorStatus(error.code)
        : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError ? error.code : error instanceof DeviceRuntimeUpgradeError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function parsePlan(value: unknown, ownerScope: string, deviceId: string): DeviceRuntimeUpgradePlanInputV1 {
  if (!isDeviceRuntimeUpgradePlanInputV1(value)
    || value.ownerScope !== ownerScope
    || value.deviceId !== deviceId) {
    throw new HttpError(400, "invalid_runtime_upgrade_plan", "ownerScope, deviceId, targetProfile, targetRuntimeVersion, and binding are required");
  }
  return value;
}

function evidenceRef(value: unknown): string {
  if (value === undefined) return "runtime upgrade outcome was marked unknown by the owner";
  if (!isRecord(value) || !hasOnlyKeys(value, ["evidenceRef"]) || (value.evidenceRef !== undefined && typeof value.evidenceRef !== "string")) {
    throw new HttpError(400, "invalid_runtime_upgrade_evidence", "evidenceRef is required as a string when provided");
  }
  return value.evidenceRef ?? "runtime upgrade outcome was marked unknown by the owner";
}

function assertDeviceOwner(manager: DeviceRuntimeUpgradeManager, ownerScope: string, deviceId: string): void {
  const device = manager.lifecycle.get(deviceId);
  if (device.ownership.ownerScope !== ownerScope) throw new HttpError(403, "owner_scope_mismatch", "device belongs to another owner scope");
}

function assertUpgradeOwner(upgrade: { readonly ownerScope: string; readonly deviceId: string }, ownerScope: string, deviceId: string): void {
  if (upgrade.ownerScope !== ownerScope || upgrade.deviceId !== deviceId) throw new HttpError(403, "owner_scope_mismatch", "runtime upgrade belongs to another owner scope or device");
}

function readOwnerScope(url: URL): string {
  const ownerScope = url.searchParams.get("ownerScope");
  if (!ownerScope || ownerScope.trim().length === 0 || ownerScope.length > 512) throw new HttpError(400, "invalid_owner_scope", "ownerScope query parameter is required");
  return ownerScope;
}

function runtimeUpgradeErrorStatus(code: DeviceRuntimeUpgradeError["code"]): number {
  if (code === "not_found") return 404;
  if (code === "owner_scope_mismatch") return 403;
  if (["invalid_transition", "lifecycle_conflict", "apply_failed", "verification_failed", "interrupted", "rollback_failed", "already_exists"].includes(code)) return 409;
  return 400;
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return undefined; }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key));
}
