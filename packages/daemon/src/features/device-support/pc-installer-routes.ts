import type { IncomingMessage, ServerResponse } from "node:http";

import {
  PcInstallerError,
  PcInstallerManager,
  type PcInstallerExecutorV1,
} from "@ling-stack/core";
import {
  isPcInstallerApprovalV1,
  isPcInstallerPlanInputV1,
  type PcInstallerApprovalV1,
  type PcInstallerBindingV1,
  type PcInstallerPlanInputV1,
} from "@ling-stack/contracts";

import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";

const ROUTE_PREFIX = "/device-support/pc-installers";
const MAX_BODY_BYTES = 128 * 1024;

/** Target-side typed executors are registered by the trusted daemon embedding. */
export interface PcInstallerExecutorRegistryV1 {
  get(binding: PcInstallerBindingV1): PcInstallerExecutorV1 | undefined;
}

/** Owner-scoped PC installer planning and typed target-executor handoff routes. */
export async function handlePcInstallerRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  manager: PcInstallerManager | undefined,
  executors: PcInstallerExecutorRegistryV1 | undefined,
): Promise<boolean> {
  if (!url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  const segments = decodeSegments(url.pathname);
  if (!segments || segments[0] !== "device-support" || segments[1] !== "pc-installers") return false;
  if (!manager) {
    writeJson(response, 503, { error: "pc_installer_unavailable", message: "PC installer execution is not configured" });
    return true;
  }
  try {
    const ownerScope = readOwnerScope(url);
    const deviceId = segments[2];
    if (!deviceId) throw new HttpError(404, "not_found", "A PC installer device is required.");

    if (segments.length === 3 && request.method === "GET") {
      writeJson(response, 200, { installers: manager.list(ownerScope, deviceId) });
      return true;
    }
    if (segments.length === 3 && request.method === "POST") {
      const input = parsePlan(await readJsonBody(request, MAX_BODY_BYTES), ownerScope, deviceId);
      writeJson(response, 201, { installer: manager.plan(input) });
      return true;
    }
    if (segments.length === 4 && request.method === "GET") {
      const installer = manager.get(segments[3]!);
      assertInstallerOwner(installer, ownerScope, deviceId);
      writeJson(response, 200, { installer });
      return true;
    }
    if (segments.length === 5 && request.method === "POST") {
      const installerId = segments[3]!;
      const action = segments[4]!;
      const installer = manager.get(installerId);
      assertInstallerOwner(installer, ownerScope, deviceId);
      if (action === "approve") {
        const approval = parseApproval(await readJsonBody(request, MAX_BODY_BYTES));
        writeJson(response, 200, { installer: manager.approve(installerId, approval) });
        return true;
      }
      if (action !== "execute" && action !== "retry") {
        writeJson(response, 404, { error: "not_found", message: `No PC installer action named ${action}` });
        return true;
      }
      const executor = executors?.get(installer.binding);
      if (!executor) {
        writeJson(response, 503, { error: "pc_installer_executor_unavailable", message: "Target PC installer executor is not registered" });
        return true;
      }
      if (action === "execute") {
        writeJson(response, 200, { installer: await manager.execute(installerId, executor) });
        return true;
      }
      if (action === "retry") {
        const approval = parseApproval(await readJsonBody(request, MAX_BODY_BYTES));
        writeJson(response, 200, { installer: await manager.retry(installerId, executor, approval) });
        return true;
      }
    }
    writeJson(response, 404, { error: "not_found", message: `No PC installer route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof PcInstallerError
        ? pcInstallerErrorStatus(error.code)
        : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError ? error.code : error instanceof PcInstallerError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function parsePlan(value: unknown, ownerScope: string, deviceId: string): PcInstallerPlanInputV1 {
  if (!isPcInstallerPlanInputV1(value) || value.ownerScope !== ownerScope || value.deviceId !== deviceId) {
    throw new HttpError(400, "invalid_pc_installer_plan", "ownerScope, deviceId, operation, package, binding, and scope are required");
  }
  return value;
}

function parseApproval(value: unknown): PcInstallerApprovalV1 {
  if (!isPcInstallerApprovalV1(value)) {
    throw new HttpError(400, "invalid_pc_installer_approval", "approvalId, actionDigest, approvedAt, and expiresAt are required");
  }
  return value;
}

function assertInstallerOwner(
  installer: { readonly ownerScope: string; readonly deviceId: string },
  ownerScope: string,
  deviceId: string,
): void {
  if (installer.ownerScope !== ownerScope || installer.deviceId !== deviceId) {
    throw new HttpError(403, "owner_scope_mismatch", "PC installer belongs to another owner scope or device");
  }
}

function readOwnerScope(url: URL): string {
  const ownerScope = url.searchParams.get("ownerScope");
  if (!ownerScope || ownerScope.trim().length === 0 || ownerScope.length > 512) {
    throw new HttpError(400, "invalid_owner_scope", "ownerScope query parameter is required");
  }
  return ownerScope;
}

function pcInstallerErrorStatus(code: PcInstallerError["code"]): number {
  if (code === "not_found") return 404;
  if (code === "scope_not_allowlisted" || code === "binding_mismatch") return 403;
  if (["invalid_transition", "approval_mismatch", "readback_mismatch", "execution_failed", "unknown_outcome"].includes(code)) return 409;
  return 400;
}

function decodeSegments(pathname: string): string[] | undefined {
  try {
    return pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return undefined;
  }
}
