import type { DatabaseSync } from "node:sqlite";

import {
  AuthenticatedDeviceEventPeerIngressRegistry,
  SqliteDeviceEventPeerInboxStore,
  type DeviceEventPeerInboxBindingV1,
} from "@ling-stack/core";
import type { DeviceEventOwnerKindV1, DeviceEventPeerProjectionPageV1 } from "@ling-stack/contracts";

import type { DeviceEventPeerIngressRegistry } from "../../context.js";
import { readPrivateDeviceFile } from "./private-device-file.js";

const MAX_CONFIG_BYTES = 64 * 1024;
const MAX_CREDENTIAL_BYTES = 8 * 1024;

export interface DaemonDeviceEventPeerIngressConfigV1 extends DeviceEventPeerInboxBindingV1 {
  readonly credentialFile: string;
  readonly expiresAt?: string;
}

interface ConfigFileV1 { readonly ingresses: readonly DaemonDeviceEventPeerIngressConfigV1[] }

/** Compose receiver-side Edge/Mobile event inboxes from owner-only config. */
export function createDaemonDeviceEventPeerIngressRegistry(
  configPath: string,
  database: DatabaseSync,
): DeviceEventPeerIngressRegistry {
  const config = parseConfig(JSON.parse(readPrivateDeviceFile(configPath, MAX_CONFIG_BYTES)) as unknown);
  const store = new SqliteDeviceEventPeerInboxStore({ database });
  const registry = new AuthenticatedDeviceEventPeerIngressRegistry();
  for (const entry of config.ingresses) {
    const credential = readPrivateDeviceFile(entry.credentialFile, MAX_CREDENTIAL_BYTES).trim();
    if (!credential) throw new Error(`Device event peer ingress credential is empty: ${entry.inboxId}`);
    const binding: DeviceEventPeerInboxBindingV1 = {
      inboxId: entry.inboxId,
      sourceOwnerKind: entry.sourceOwnerKind,
      sourceOwnerId: entry.sourceOwnerId,
      targetPeerId: entry.targetPeerId,
      streamId: entry.streamId,
    };
    store.bind(binding);
    registry.register({
      inboxId: entry.inboxId,
      credential,
      store,
      binding,
      ...(entry.expiresAt === undefined ? {} : { expiresAt: entry.expiresAt }),
    });
  }
  return registry;
}

function parseConfig(value: unknown): ConfigFileV1 {
  if (!isRecord(value) || !Array.isArray(value.ingresses) || value.ingresses.length < 1 || value.ingresses.length > 64) {
    throw new Error("Device event peer ingress configuration must contain one to 64 ingresses");
  }
  const ingresses = value.ingresses.map((item, index) => parseIngress(item, `ingresses[${index}]`));
  const ids = new Set<string>();
  for (const entry of ingresses) {
    if (ids.has(entry.inboxId)) throw new Error(`Duplicate device event peer ingress: ${entry.inboxId}`);
    ids.add(entry.inboxId);
  }
  return { ingresses };
}

function parseIngress(value: unknown, path: string): DaemonDeviceEventPeerIngressConfigV1 {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  const allowed = new Set(["inboxId", "sourceOwnerKind", "sourceOwnerId", "targetPeerId", "streamId", "credentialFile", "expiresAt"]);
  if (Object.keys(value).some(key => !allowed.has(key))) throw new Error(`${path} contains an unknown field`);
  const inboxId = requiredText(value.inboxId, `${path}.inboxId`, 512);
  const sourceOwnerId = requiredText(value.sourceOwnerId, `${path}.sourceOwnerId`, 512);
  const targetPeerId = requiredText(value.targetPeerId, `${path}.targetPeerId`, 512);
  const streamId = requiredText(value.streamId, `${path}.streamId`, 512);
  const credentialFile = requiredText(value.credentialFile, `${path}.credentialFile`, 4096);
  const sourceOwnerKind = value.sourceOwnerKind;
  if (sourceOwnerKind !== "daemon" && sourceOwnerKind !== "mobile" && sourceOwnerKind !== "edge") {
    throw new Error(`${path}.sourceOwnerKind is invalid`);
  }
  const expiresAt = value.expiresAt;
  if (expiresAt !== undefined && (typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt)))) {
    throw new Error(`${path}.expiresAt is invalid`);
  }
  return { inboxId, sourceOwnerKind, sourceOwnerId, targetPeerId, streamId, credentialFile,
    ...(expiresAt === undefined ? {} : { expiresAt }) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredText(value: unknown, path: string, maximum: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > maximum || value.trim() !== value) throw new Error(`${path} is invalid`);
  return value;
}
