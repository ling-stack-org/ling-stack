import type { DatabaseSync } from "node:sqlite";

import {
  AuthenticatedDeviceEventPeerDeliveryRuntimeRegistry,
  DeviceEventPeerDeliveryRuntime,
  DeviceEventPeerProjectionManager,
  SqliteDeviceEventPeerDeliveryStateStore,
  SqliteDeviceEventPeerProjectionSource,
  SqliteDeviceEventPeerProjectionStore,
  SqliteDeviceEventStore,
} from "@ling-stack/core";
import type { DeviceEventPeerDeliveryRuntimeRegistry } from "../../context.js";
import { readPrivateDeviceFile } from "./private-device-file.js";

const MAX_CONFIG_BYTES = 64 * 1024;
const MAX_CREDENTIAL_BYTES = 8 * 1024;

export interface DaemonDeviceEventPeerDeliveryConfigV1 {
  readonly deliveryId: string;
  readonly projectionId: string;
  readonly targetPeerId: string;
  readonly sourceOwnerKind: "daemon" | "mobile" | "edge";
  readonly sourceOwnerId: string;
  readonly streamId: string;
  readonly credentialFile: string;
  readonly generation?: number;
  readonly expiresAt?: string;
}

interface ConfigFileV1 {
  readonly deliveries: readonly DaemonDeviceEventPeerDeliveryConfigV1[];
}

/**
 * Composes the opt-in Daemon event peer plane from one owner-controlled SQLite
 * database. The event stream, projection cursor, and in-flight delivery page
 * share the same database as the device support journal, so a restart cannot
 * advance a peer cursor without the owner event being durable.
 */
export function createDaemonDeviceEventPeerDeliveryRegistry(
  configPath: string,
  database: DatabaseSync,
): DeviceEventPeerDeliveryRuntimeRegistry {
  const config = parseConfig(JSON.parse(readPrivateDeviceFile(configPath, MAX_CONFIG_BYTES)) as unknown);
  const events = new SqliteDeviceEventStore({ database });
  const projections = new SqliteDeviceEventPeerProjectionStore({ database });
  const deliveries = new SqliteDeviceEventPeerDeliveryStateStore({ database });
  const registry = new AuthenticatedDeviceEventPeerDeliveryRuntimeRegistry();
  const sources = new Map<string, SqliteDeviceEventPeerProjectionSource>();
  const projectionIds = new Set<string>();

  for (const entry of config.deliveries) {
    if (projectionIds.has(entry.projectionId)) throw new Error(`Duplicate device event peer projection: ${entry.projectionId}`);
    projectionIds.add(entry.projectionId);
    const credential = readPrivateDeviceFile(entry.credentialFile, MAX_CREDENTIAL_BYTES).trim();
    if (!credential) throw new Error(`Device event peer credential is empty: ${entry.deliveryId}`);
    let source = sources.get(entry.streamId);
    if (!source) {
      source = new SqliteDeviceEventPeerProjectionSource({ store: events, streamId: entry.streamId });
      sources.set(entry.streamId, source);
    }
    const runtime = new DeviceEventPeerDeliveryRuntime({
      deliveryId: entry.deliveryId,
      projectionId: entry.projectionId,
      targetPeerId: entry.targetPeerId,
      sourceOwnerKind: entry.sourceOwnerKind,
      sourceOwnerId: entry.sourceOwnerId,
      streamId: entry.streamId,
      generation: entry.generation,
      source,
      projection: new DeviceEventPeerProjectionManager({ store: projections }),
      stateStore: deliveries,
    });
    registry.register({
      deliveryId: entry.deliveryId,
      runtime,
      credential,
      ...(entry.expiresAt === undefined ? {} : { expiresAt: entry.expiresAt }),
    });
  }
  return registry;
}

function parseConfig(value: unknown): ConfigFileV1 {
  if (!isRecord(value) || !Array.isArray(value.deliveries) || value.deliveries.length < 1 || value.deliveries.length > 64) {
    throw new Error("Device event peer configuration must contain one to 64 deliveries");
  }
  const deliveries = value.deliveries.map((item, index) => parseDelivery(item, `deliveries[${index}]`));
  const ids = new Set<string>();
  for (const entry of deliveries) {
    if (ids.has(entry.deliveryId)) throw new Error(`Duplicate device event peer delivery: ${entry.deliveryId}`);
    ids.add(entry.deliveryId);
  }
  return { deliveries };
}

function parseDelivery(value: unknown, path: string): DaemonDeviceEventPeerDeliveryConfigV1 {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  const allowed = new Set(["deliveryId", "projectionId", "targetPeerId", "sourceOwnerKind", "sourceOwnerId", "streamId", "credentialFile", "generation", "expiresAt"]);
  if (Object.keys(value).some(key => !allowed.has(key))) throw new Error(`${path} contains an unknown field`);
  const deliveryId = requiredText(value.deliveryId, `${path}.deliveryId`, 512);
  const projectionId = requiredText(value.projectionId, `${path}.projectionId`, 512);
  const targetPeerId = requiredText(value.targetPeerId, `${path}.targetPeerId`, 512);
  const sourceOwnerId = requiredText(value.sourceOwnerId, `${path}.sourceOwnerId`, 512);
  const streamId = requiredText(value.streamId, `${path}.streamId`, 512);
  const credentialFile = requiredText(value.credentialFile, `${path}.credentialFile`, 4096);
  const sourceOwnerKind = value.sourceOwnerKind;
  if (sourceOwnerKind !== "daemon" && sourceOwnerKind !== "mobile" && sourceOwnerKind !== "edge") {
    throw new Error(`${path}.sourceOwnerKind is invalid`);
  }
  const generation = value.generation;
  if (generation !== undefined && (!Number.isSafeInteger(generation) || typeof generation !== "number" || generation < 1)) {
    throw new Error(`${path}.generation is invalid`);
  }
  const expiresAt = value.expiresAt;
  if (expiresAt !== undefined && (typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt)))) {
    throw new Error(`${path}.expiresAt is invalid`);
  }
  return {
    deliveryId, projectionId, targetPeerId,
    sourceOwnerKind,
    sourceOwnerId, streamId, credentialFile,
    ...(generation === undefined ? {} : { generation: generation as number }),
    ...(expiresAt === undefined ? {} : { expiresAt }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maximum && value.trim() === value;
}

function requiredText(value: unknown, path: string, maximum: number): string {
  if (!isText(value, maximum)) throw new Error(`${path} is invalid`);
  return value;
}
