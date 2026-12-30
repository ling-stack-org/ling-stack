import type { IncomingMessage, ServerResponse } from "node:http";

import {
  DeviceCredentialDeliveryError,
  DeviceCredentialDeliveryManager,
  type DeviceCredentialDeliveryBindingV1,
  type DeviceCredentialDeliveryIssueInputV1,
  DeviceLifecycleError,
  DeviceLifecycleManager,
} from "@ling-stack/core";
import {
  isDeviceAccessGrantV1,
  isDeviceCredentialRevisionV1,
  isDeviceSecretReferenceV1,
  isDeviceLifecycleHealthRecordV1,
  isDeviceLifecycleRecordV1,
  isDeviceOwnershipRevisionV1,
  isDeviceRuntimeProfileV1,
  type DeviceAccessGrantV1,
  type DeviceCredentialRevisionV1,
  type DeviceLifecycleHealthRecordV1,
  type DeviceLifecycleRecordV1,
  type DeviceOwnershipRevisionV1,
  type DeviceRuntimeProfileV1,
} from "@ling-stack/contracts";

import { HttpError } from "../../errors.js";
import { readJsonBody, readOptionalJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";
import type { DeviceCredentialDeliveryRuntimeRegistry } from "../../context.js";

const ROUTE_PREFIX = "/device-support/lifecycle";
const MAX_BODY_BYTES = 128 * 1024;

/** Owner-scoped fleet lifecycle routes backed by the durable lifecycle manager. */
export async function handleDeviceLifecycleRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  manager: DeviceLifecycleManager,
  credentialDelivery?: DeviceCredentialDeliveryManager,
  credentialDeliveryRuntime?: DeviceCredentialDeliveryRuntimeRegistry,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "lifecycle") return false;
    // A native Mobile/Edge runtime receives a per-lease bearer credential. This
    // path is intentionally handled before the owner-scoped management routes
    // so the runtime does not need the Daemon's management ownerScope token.
    if (segments.length === 6 && segments[3] === "credential-delivery" && segments[5] === "resolve" && request.method === "POST") {
      if (!credentialDelivery) {
        writeJson(response, 503, { error: "credential_delivery_unavailable", message: "Credential delivery is not configured" });
        return true;
      }
      const leaseId = segments[4]!;
      const nativeBinding = credentialDeliveryRuntime?.getAuthenticated(leaseId, bearerCredential(request.headers.authorization));
      if (!nativeBinding) throw new HttpError(403, "credential_delivery_forbidden", "Credential delivery credential is invalid or expired");
      const lease = credentialDelivery.get(leaseId);
      if (lease.targetDeviceId !== segments[2]) throw new HttpError(403, "owner_scope_mismatch", "credential delivery lease belongs to another device");
      const body = await readOptionalJsonBody(request, MAX_BODY_BYTES);
      if (body !== undefined) {
        const supplied = parseCredentialDeliveryBinding(body).binding;
        if (!sameCredentialDeliveryBinding(supplied, nativeBinding)) {
          throw new HttpError(403, "binding_conflict", "credential delivery binding does not match the authenticated runtime");
        }
      }
      const resolved = credentialDelivery.resolve(leaseId, nativeBinding);
      writeJson(response, 200, { lease: resolved.lease, resolution: resolved.resolution });
      return true;
    }
    const ownerScope = readOwnerScope(url);
    if (segments.length === 2 && request.method === "GET") {
      writeJson(response, 200, { devices: manager.list(ownerScope) });
      return true;
    }
    if (segments.length === 3 && segments[2] === "fleet" && request.method === "GET") {
      writeJson(response, 200, { fleet: manager.projectFleet(ownerScope) });
      return true;
    }
    if (segments.length === 3 && request.method === "GET") {
      assertOwner(manager, ownerScope, segments[2]!);
      writeJson(response, 200, { device: manager.get(segments[2]!) });
      return true;
    }
    if (segments.length === 3 && segments[2] === "enroll" && request.method === "POST") {
      const record = parseRecord(await readJsonBody(request, MAX_BODY_BYTES));
      if (record.ownership.ownerScope !== ownerScope) throw new HttpError(403, "owner_scope_mismatch", "record ownership does not match ownerScope");
      writeJson(response, 201, { device: manager.enroll(record) });
      return true;
    }
    if (segments.length >= 4 && segments[3] === "credential-delivery") {
      if (!credentialDelivery) {
        writeJson(response, 503, { error: "credential_delivery_unavailable", message: "Credential delivery is not configured" });
        return true;
      }
      const deviceId = segments[2]!;
      assertOwner(manager, ownerScope, deviceId);
      if (segments.length === 4 && request.method === "GET") {
        const leases = credentialDelivery.list(ownerScope).filter(lease => lease.targetDeviceId === deviceId);
        writeJson(response, 200, { leases });
        return true;
      }
      if (segments.length === 4 && request.method === "POST") {
        const input = parseCredentialDeliveryIssue(await readJsonBody(request, MAX_BODY_BYTES), deviceId);
        writeJson(response, 201, { lease: credentialDelivery.issue(input) });
        return true;
      }
      if (segments.length === 5 && request.method === "GET") {
        const lease = credentialDelivery.get(segments[4]!);
        assertCredentialLeaseOwner(lease, ownerScope, deviceId);
        writeJson(response, 200, { lease });
        return true;
      }
      if (segments.length === 6 && request.method === "POST") {
        const lease = credentialDelivery.get(segments[4]!);
        assertCredentialLeaseOwner(lease, ownerScope, deviceId);
        const action = segments[5];
        if (action === "acknowledge") {
          const input = parseCredentialDeliveryBinding(await readJsonBody(request, MAX_BODY_BYTES));
          writeJson(response, 200, { lease: credentialDelivery.acknowledge(lease.leaseId, input.binding, input.evidenceRef) });
          return true;
        }
        if (action === "resolve") {
          const input = parseCredentialDeliveryBinding(await readJsonBody(request, MAX_BODY_BYTES));
          const resolved = credentialDelivery.resolve(lease.leaseId, input.binding);
          writeJson(response, 200, { lease: resolved.lease, resolution: resolved.resolution });
          return true;
        }
        if (action === "unknown") {
          const input = parseCredentialDeliveryBinding(await readJsonBody(request, MAX_BODY_BYTES));
          writeJson(response, 200, { lease: credentialDelivery.markUnknown(lease.leaseId, input.binding, input.evidenceRef ?? "") });
          return true;
        }
        if (action === "retry") {
          const input = parseCredentialDeliveryBinding(await readJsonBody(request, MAX_BODY_BYTES));
          writeJson(response, 200, { lease: credentialDelivery.retryUnknown(lease.leaseId, input.binding, input.evidenceRef ?? "") });
          return true;
        }
        if (action === "revoke") {
          writeJson(response, 200, { lease: credentialDelivery.revoke(lease.leaseId) });
          return true;
        }
      }
      writeJson(response, 404, { error: "not_found", message: `No credential delivery route for ${request.method} ${url.pathname}` });
      return true;
    }
    if (segments.length === 4 && request.method === "POST") {
      const deviceId = segments[2]!;
      const current = assertOwner(manager, ownerScope, deviceId);
      const action = segments[3];
      let device: DeviceLifecycleRecordV1;
      if (action === "ownership") device = manager.transferOwnership(deviceId, parseOwnership(await readJsonBody(request, MAX_BODY_BYTES)));
      else if (action === "access") device = manager.grant(deviceId, parseAccess(await readJsonBody(request, MAX_BODY_BYTES)));
      else if (action === "credential") device = manager.rotateCredential(deviceId, parseCredential(await readJsonBody(request, MAX_BODY_BYTES)));
      else if (action === "profile") device = manager.updateProfile(deviceId, parseProfile(await readJsonBody(request, MAX_BODY_BYTES)));
      else if (action === "health") device = manager.updateHealth(deviceId, parseHealth(await readJsonBody(request, MAX_BODY_BYTES)), current.lifecycleRevision);
      else if (action === "retire") device = manager.retire(deviceId);
      else if (action === "dispatchable") device = manager.assertDispatchable(deviceId);
      else {
        writeJson(response, 404, { error: "not_found", message: `No lifecycle action for ${request.method} ${url.pathname}` });
        return true;
      }
      writeJson(response, 200, { device });
      return true;
    }
    writeJson(response, 404, { error: "not_found", message: `No lifecycle route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof DeviceCredentialDeliveryError
        ? credentialDeliveryErrorStatus(error.code)
        : error instanceof DeviceLifecycleError
        ? lifecycleErrorStatus(error.code)
        : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError
        ? error.code
        : error instanceof DeviceCredentialDeliveryError
          ? error.code
          : error instanceof DeviceLifecycleError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function assertCredentialLeaseOwner(lease: import("@ling-stack/contracts").DeviceCredentialDeliveryLeaseV1, ownerScope: string, deviceId: string): void {
  if (lease.ownerScope !== ownerScope || lease.targetDeviceId !== deviceId) {
    throw new HttpError(403, "owner_scope_mismatch", "credential delivery lease belongs to another owner scope or device");
  }
}

function parseCredentialDeliveryIssue(value: unknown, deviceId: string): DeviceCredentialDeliveryIssueInputV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "leaseId", "targetDeviceId", "credentialId", "credentialRevision", "credentialFingerprint",
    "recipientOwnerKind", "recipientOwnerId", "routeRevision", "actionId", "secretReference", "expiresAt",
  ]) || value.targetDeviceId !== deviceId
    || typeof value.credentialId !== "string"
    || typeof value.credentialRevision !== "string"
    || typeof value.credentialFingerprint !== "string"
    || !isOwnerKind(value.recipientOwnerKind)
    || typeof value.recipientOwnerId !== "string"
    || typeof value.routeRevision !== "string"
    || typeof value.actionId !== "string"
    || !isDeviceSecretReferenceV1(value.secretReference)
    || typeof value.expiresAt !== "string") {
    throw new HttpError(400, "invalid_credential_delivery", "credential delivery request is invalid");
  }
  return {
    ...(value.leaseId === undefined ? {} : { leaseId: value.leaseId as string }),
    targetDeviceId: deviceId,
    credentialId: value.credentialId,
    credentialRevision: value.credentialRevision,
    credentialFingerprint: value.credentialFingerprint,
    recipientOwnerKind: value.recipientOwnerKind,
    recipientOwnerId: value.recipientOwnerId,
    routeRevision: value.routeRevision,
    actionId: value.actionId,
    secretReference: value.secretReference,
    expiresAt: value.expiresAt,
  };
}

function parseCredentialDeliveryBinding(value: unknown): { readonly binding: DeviceCredentialDeliveryBindingV1; readonly evidenceRef?: string } {
  if (!isRecord(value) || !hasOnlyKeys(value, ["actionId", "recipientOwnerKind", "recipientOwnerId", "routeRevision", "evidenceRef"])
    || typeof value.actionId !== "string"
    || !isOwnerKind(value.recipientOwnerKind)
    || typeof value.recipientOwnerId !== "string"
    || typeof value.routeRevision !== "string"
    || (value.evidenceRef !== undefined && typeof value.evidenceRef !== "string")) {
    throw new HttpError(400, "invalid_credential_delivery_binding", "credential delivery binding is invalid");
  }
  return {
    binding: {
      actionId: value.actionId,
      recipientOwnerKind: value.recipientOwnerKind,
      recipientOwnerId: value.recipientOwnerId,
      routeRevision: value.routeRevision,
    },
    ...(value.evidenceRef === undefined ? {} : { evidenceRef: value.evidenceRef }),
  };
}

function sameCredentialDeliveryBinding(
  left: DeviceCredentialDeliveryBindingV1,
  right: DeviceCredentialDeliveryBindingV1,
): boolean {
  return left.actionId === right.actionId
    && left.recipientOwnerKind === right.recipientOwnerKind
    && left.recipientOwnerId === right.recipientOwnerId
    && left.routeRevision === right.routeRevision;
}

function bearerCredential(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return "";
  return value?.startsWith("Bearer ") ? value.slice("Bearer ".length).trim() : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key));
}

function isOwnerKind(value: unknown): value is DeviceCredentialDeliveryBindingV1["recipientOwnerKind"] {
  return value === "daemon" || value === "mobile" || value === "edge";
}

function credentialDeliveryErrorStatus(code: DeviceCredentialDeliveryError["code"]): number {
  if (code === "not_found") return 404;
  if (code === "binding_conflict" || code === "state_conflict" || code === "expired" || code === "credential_changed" || code === "secret_rejected") return 409;
  return 400;
}

function assertOwner(manager: DeviceLifecycleManager, ownerScope: string, deviceId: string): DeviceLifecycleRecordV1 {
  const device = manager.get(deviceId);
  if (device.ownership.ownerScope !== ownerScope) throw new HttpError(403, "owner_scope_mismatch", "device belongs to another owner scope");
  return device;
}

function readOwnerScope(url: URL): string {
  const ownerScope = url.searchParams.get("ownerScope");
  if (!ownerScope || ownerScope.trim().length === 0 || ownerScope.length > 512) {
    throw new HttpError(400, "invalid_owner_scope", "ownerScope query parameter is required");
  }
  return ownerScope;
}

function parseRecord(value: unknown): DeviceLifecycleRecordV1 {
  if (!isDeviceLifecycleRecordV1(value)) throw new HttpError(400, "invalid_record", "device lifecycle record is invalid");
  return value;
}

function parseOwnership(value: unknown): DeviceOwnershipRevisionV1 {
  if (!isDeviceOwnershipRevisionV1(value)) throw new HttpError(400, "invalid_ownership", "ownership revision is invalid");
  return value;
}

function parseAccess(value: unknown): DeviceAccessGrantV1 {
  if (!isDeviceAccessGrantV1(value)) throw new HttpError(400, "invalid_access", "access grant is invalid");
  return value;
}

function parseCredential(value: unknown): DeviceCredentialRevisionV1 {
  if (!isDeviceCredentialRevisionV1(value)) throw new HttpError(400, "invalid_credential", "credential revision is invalid");
  return value;
}

function parseProfile(value: unknown): DeviceRuntimeProfileV1 {
  if (!isDeviceRuntimeProfileV1(value)) throw new HttpError(400, "invalid_profile", "runtime profile is invalid");
  return value;
}

function parseHealth(value: unknown): DeviceLifecycleHealthRecordV1 {
  if (!isDeviceLifecycleHealthRecordV1(value)) throw new HttpError(400, "invalid_health", "health record is invalid");
  return value;
}

function lifecycleErrorStatus(code: DeviceLifecycleError["code"]): number {
  if (code === "not_found") return 404;
  if (code === "retired" || code === "invalid_transition" || code === "incompatible") return 409;
  return 400;
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return undefined; }
}
