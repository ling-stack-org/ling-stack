import { timingSafeEqual } from "node:crypto";

import type { DeviceCredentialDeliveryBindingV1 } from "@ling-stack/core";

import type { DeviceCredentialDeliveryRuntimeRegistry } from "../../context.js";
import { privateCredentialFingerprint, readPrivateDeviceFile } from "./private-device-file.js";

const MAX_CONFIG_BYTES = 64 * 1024;
const MAX_CREDENTIAL_BYTES = 8 * 1024;

export interface DaemonDeviceCredentialDeliveryRuntimeConfigV1 {
  readonly leaseId: string;
  readonly actionId: string;
  readonly recipientOwnerKind: DeviceCredentialDeliveryBindingV1["recipientOwnerKind"];
  readonly recipientOwnerId: string;
  readonly routeRevision: string;
  readonly credentialFile: string;
  readonly expiresAt?: string;
}

interface ConfigFileV1 {
  readonly deliveries: readonly DaemonDeviceCredentialDeliveryRuntimeConfigV1[];
}

interface RuntimeEntry {
  readonly credential: string;
  readonly binding: DeviceCredentialDeliveryBindingV1;
  readonly expiresAt?: string;
}

/** Compose per-lease bearer credentials without persisting target secret material. */
export function createDaemonDeviceCredentialDeliveryRuntimeRegistry(
  configPath: string,
): DeviceCredentialDeliveryRuntimeRegistry {
  const config = parseConfig(JSON.parse(readPrivateDeviceFile(configPath, MAX_CONFIG_BYTES)) as unknown);
  const entries = new Map<string, RuntimeEntry>();
  for (const item of config.deliveries) {
    const credential = readPrivateDeviceFile(item.credentialFile, MAX_CREDENTIAL_BYTES).trim();
    if (!credential) throw new Error(`Device credential delivery credential is empty: ${item.leaseId}`);
    entries.set(item.leaseId, {
      credential,
      binding: {
        actionId: item.actionId,
        recipientOwnerKind: item.recipientOwnerKind,
        recipientOwnerId: item.recipientOwnerId,
        routeRevision: item.routeRevision,
      },
      ...(item.expiresAt === undefined ? {} : { expiresAt: item.expiresAt }),
    });
  }
  return {
    credentialFingerprints: () => [...entries.values()].map(entry => privateCredentialFingerprint(entry.credential)),
    getAuthenticated(leaseId, credential) {
      const entry = entries.get(leaseId);
      if (!entry || !constantTimeEqual(entry.credential, credential) || isExpired(entry.expiresAt)) return undefined;
      return { ...entry.binding };
    },
    acceptsCredential(authorization) {
      const credential = bearerCredential(authorization);
      if (!credential) return false;
      return [...entries.values()].some(entry => !isExpired(entry.expiresAt) && constantTimeEqual(entry.credential, credential));
    },
  };
}

function parseConfig(value: unknown): ConfigFileV1 {
  if (!isRecord(value) || !Array.isArray(value.deliveries) || value.deliveries.length < 1 || value.deliveries.length > 128) {
    throw new Error("Device credential delivery configuration must contain one to 128 deliveries");
  }
  const deliveries = value.deliveries.map((item, index) => parseDelivery(item, `deliveries[${index}]`));
  const ids = new Set<string>();
  for (const delivery of deliveries) {
    if (ids.has(delivery.leaseId)) throw new Error(`Duplicate device credential delivery lease: ${delivery.leaseId}`);
    ids.add(delivery.leaseId);
  }
  return { deliveries };
}

function parseDelivery(value: unknown, path: string): DaemonDeviceCredentialDeliveryRuntimeConfigV1 {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  const allowed = new Set(["leaseId", "actionId", "recipientOwnerKind", "recipientOwnerId", "routeRevision", "credentialFile", "expiresAt"]);
  if (Object.keys(value).some(key => !allowed.has(key))) throw new Error(`${path} contains an unknown field`);
  const leaseId = requiredText(value.leaseId, `${path}.leaseId`, 256);
  const actionId = requiredText(value.actionId, `${path}.actionId`, 256);
  const recipientOwnerKind = value.recipientOwnerKind;
  if (recipientOwnerKind !== "daemon" && recipientOwnerKind !== "mobile" && recipientOwnerKind !== "edge") {
    throw new Error(`${path}.recipientOwnerKind is invalid`);
  }
  const recipientOwnerId = requiredText(value.recipientOwnerId, `${path}.recipientOwnerId`, 512);
  const routeRevision = requiredText(value.routeRevision, `${path}.routeRevision`, 128);
  const credentialFile = requiredText(value.credentialFile, `${path}.credentialFile`, 4096);
  const expiresAt = value.expiresAt;
  if (expiresAt !== undefined && (typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt)))) {
    throw new Error(`${path}.expiresAt is invalid`);
  }
  return { leaseId, actionId, recipientOwnerKind, recipientOwnerId, routeRevision, credentialFile,
    ...(expiresAt === undefined ? {} : { expiresAt }) };
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function bearerCredential(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("Bearer ")) return "";
  return value.slice("Bearer ".length).trim();
}

function isExpired(value: string | undefined): boolean {
  return value !== undefined && (!Number.isFinite(Date.parse(value)) || Date.parse(value) <= Date.now());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredText(value: unknown, path: string, maximum: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > maximum || value.trim() !== value) throw new Error(`${path} is invalid`);
  return value;
}
