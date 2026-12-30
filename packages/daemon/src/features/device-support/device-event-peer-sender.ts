import { closeSync, constants, fstatSync, lstatSync, openSync, realpathSync, type Stats } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  DeviceEventPeerDeliveryRuntime,
  type DeviceEventPeerPageSinkV1,
  DeviceEventPeerProjectionManager,
  edgeRuntimeEventStreamId,
  type EdgeRuntimeExecutor,
  syncDeviceEventPeerDelivery,
  SqliteDeviceEventPeerDeliveryStateStore,
  SqliteDeviceEventPeerProjectionSource,
  SqliteDeviceEventPeerProjectionStore,
  SqliteDeviceEventStore,
} from "@ling-stack/core";
import type { DeviceEventOwnerKindV1 } from "@ling-stack/contracts";
import { readPrivateDeviceFile } from "./private-device-file.js";

const MAX_CONFIG_BYTES = 64 * 1024;
const MAX_CREDENTIAL_BYTES = 8 * 1024;
const MAX_FRAME_BYTES = 1024 * 1024;

export interface DeviceEventPeerSenderConfigV1 {
  readonly deliveryId: string;
  readonly projectionId: string;
  readonly targetPeerId: string;
  readonly sourceOwnerKind: DeviceEventOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly streamId: string;
  readonly baseUrl: string;
  readonly credentialFile: string;
  readonly sourceDatabase: string;
  readonly outboxDatabase: string;
}

export type DeviceEventPeerSenderResultV1 =
  | { readonly status: "idle"; readonly pending: false }
  | { readonly status: "sent" | "duplicate"; readonly pending: boolean; readonly acknowledgedSequence: number };

export class DeviceEventPeerSenderError extends Error {
  constructor(readonly code: "invalid_configuration" | "source_unavailable" | "delivery_failed" | "delivery_busy" | "acknowledgement_invalid", message: string) {
    super(message);
    this.name = "DeviceEventPeerSenderError";
  }
}

/**
 * Runs one bounded page attempt from an Edge-owned event journal. Projection
 * cursor and in-flight page state live in the separate outbox database, so a
 * lost HTTP response causes an exact page replay after the next invocation.
 */
export async function sendDeviceEventPeerPage(configPath: string): Promise<DeviceEventPeerSenderResultV1> {
  return sendPage(configPath);
}

/** Keep the live journal pinned while the operator can rotate the private peer credential. */
export function createEdgeEventPeerSync(configPath: string, database: DatabaseSync, executor: EdgeRuntimeExecutor) {
  const location = database.location();
  if (!location) throw new DeviceEventPeerSenderError("invalid_configuration", "Edge event sync requires a persistent journal");
  const source = regularOwnerFile(location, "Edge event journal");
  let sending = false;
  return async (): Promise<DeviceEventPeerSenderResultV1> => {
    if (sending) throw new DeviceEventPeerSenderError("delivery_busy", "Edge event sync is already in progress");
    sending = true;
    try {
      return await sendPage(configPath, { database, executor, source });
    } finally {
      sending = false;
    }
  };
}

async function sendPage(configPath: string, edge?: {
  readonly database: DatabaseSync;
  readonly executor: EdgeRuntimeExecutor;
  readonly source: Stats;
}): Promise<DeviceEventPeerSenderResultV1> {
  const config = readConfig(configPath);
  const sourceFile = regularOwnerFile(config.sourceDatabase, "source event database");
  if (edge && (config.sourceOwnerKind !== "edge" || config.sourceOwnerId !== edge.executor.runtimeId
    || config.streamId !== edgeRuntimeEventStreamId(edge.executor.runtimeId)
    || sourceFile.dev !== edge.source.dev || sourceFile.ino !== edge.source.ino || sourceFile.nlink !== 1)) {
    throw new DeviceEventPeerSenderError("invalid_configuration", "Event sender does not match the running Edge journal");
  }
  const credential = readPrivateDeviceFile(config.credentialFile, MAX_CREDENTIAL_BYTES).trim();
  if (!credential) throw new DeviceEventPeerSenderError("invalid_configuration", "event peer sender credential is empty");
  const outbox = openOutbox(config.outboxDatabase, sourceFile);
  let sourceDatabase = edge?.database;
  try {
    sourceDatabase ??= new DatabaseSync(config.sourceDatabase, { readOnly: true });
    const sourceStore = new SqliteDeviceEventStore({ database: sourceDatabase, initializeSchema: false });
    const runtime = new DeviceEventPeerDeliveryRuntime({
      deliveryId: config.deliveryId,
      projectionId: config.projectionId,
      targetPeerId: config.targetPeerId,
      sourceOwnerKind: config.sourceOwnerKind,
      sourceOwnerId: config.sourceOwnerId,
      streamId: config.streamId,
      source: new SqliteDeviceEventPeerProjectionSource({ store: sourceStore, streamId: config.streamId }),
      projection: new DeviceEventPeerProjectionManager({ store: new SqliteDeviceEventPeerProjectionStore({ database: outbox }) }),
      stateStore: new SqliteDeviceEventPeerDeliveryStateStore({ database: outbox }),
    });
    let responseStatus: "appended" | "duplicate" | undefined;
    const sink: DeviceEventPeerPageSinkV1 = {
      send: async page => {
        const response = await postPage(config, credential, page);
        const expected = page.snapshot?.lastSequence ?? page.nextSequence;
        if (response.inboxId !== config.deliveryId || response.generation !== page.generation || response.acknowledgedSequence !== expected) {
          throw new DeviceEventPeerSenderError("acknowledgement_invalid", "Daemon acknowledged a different event peer cursor");
        }
        responseStatus = response.status;
      },
    };
    const result = edge
      ? await edge.executor.syncEventPeer(runtime, sink)
      : await syncDeviceEventPeerDelivery(runtime, sink);
    if (result.status === "idle") return { status: "idle", pending: false };
    if (result.status === "disconnected") {
      const error = result.error;
      if (error instanceof DeviceEventPeerSenderError) throw error;
      throw new DeviceEventPeerSenderError("delivery_failed", error instanceof Error ? error.message : String(error));
    }
    if (result.status === "blocked") {
      if (result.reason === "backpressure") throw new DeviceEventPeerSenderError("delivery_failed", "event peer page exceeds the configured page budget");
      if (result.reason === "gap") throw new DeviceEventPeerSenderError("delivery_failed", `event peer source gap before sequence ${result.expectedSequence}`);
      throw new DeviceEventPeerSenderError("delivery_failed", "event peer source requires a snapshot before delivery");
    }
    if (!responseStatus) throw new DeviceEventPeerSenderError("acknowledgement_invalid", "Daemon event peer response status is missing");
    return { status: responseStatus === "appended" ? "sent" : "duplicate", pending: result.pending, acknowledgedSequence: result.acknowledgedSequence };
  } finally {
    if (!edge) sourceDatabase?.close();
    outbox.close();
  }
}

function readConfig(path: string): DeviceEventPeerSenderConfigV1 {
  let value: unknown;
  try { value = JSON.parse(readPrivateDeviceFile(path, MAX_CONFIG_BYTES)); }
  catch (error) { throw new DeviceEventPeerSenderError("invalid_configuration", error instanceof Error ? error.message : String(error)); }
  if (!isRecord(value) || Object.keys(value).some(key => !["deliveryId", "projectionId", "targetPeerId", "sourceOwnerKind", "sourceOwnerId", "streamId", "baseUrl", "credentialFile", "sourceDatabase", "outboxDatabase"].includes(key))) {
    throw new DeviceEventPeerSenderError("invalid_configuration", "event peer sender configuration contains unknown fields");
  }
  const text = (key: string, max: number): string => {
    const item = value[key];
    if (typeof item !== "string" || !item.trim() || item.length > max || item.trim() !== item || item.includes("\0")) throw new DeviceEventPeerSenderError("invalid_configuration", `event peer sender ${key} is invalid`);
    return item;
  };
  const sourceOwnerKind = value.sourceOwnerKind;
  if (sourceOwnerKind !== "daemon" && sourceOwnerKind !== "mobile" && sourceOwnerKind !== "edge") throw new DeviceEventPeerSenderError("invalid_configuration", "event peer sender sourceOwnerKind is invalid");
  const baseUrl = text("baseUrl", 2048);
  let endpoint: URL;
  try { endpoint = new URL(baseUrl); } catch { throw new DeviceEventPeerSenderError("invalid_configuration", "event peer sender baseUrl is invalid"); }
  const local = endpoint.hostname === "127.0.0.1" || endpoint.hostname === "localhost" || endpoint.hostname === "[::1]";
  if (!((endpoint.protocol === "https:") || (endpoint.protocol === "http:" && local)) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || !/^\/device-support\/?$/.test(endpoint.pathname)) {
    throw new DeviceEventPeerSenderError("invalid_configuration", "event peer sender baseUrl must be a local HTTP or HTTPS /device-support endpoint");
  }
  const sourceDatabase = text("sourceDatabase", 4096);
  const outboxDatabase = text("outboxDatabase", 4096);
  if (!isAbsolute(sourceDatabase) || !isAbsolute(outboxDatabase) || realpathSafe(sourceDatabase) === realpathSafe(outboxDatabase)) throw new DeviceEventPeerSenderError("invalid_configuration", "event peer sender databases must be absolute and separate");
  return {
    deliveryId: text("deliveryId", 512), projectionId: text("projectionId", 512), targetPeerId: text("targetPeerId", 512),
    sourceOwnerKind, sourceOwnerId: text("sourceOwnerId", 512), streamId: text("streamId", 512), baseUrl, credentialFile: text("credentialFile", 4096), sourceDatabase, outboxDatabase,
  };
}

async function postPage(config: DeviceEventPeerSenderConfigV1, credential: string, page: unknown): Promise<{ readonly status: "appended" | "duplicate"; readonly inboxId: string; readonly generation: number; readonly acknowledgedSequence: number }> {
  const endpoint = new URL(config.baseUrl);
  endpoint.pathname = `/device-support/events/peer-ingress/${encodeURIComponent(config.deliveryId)}/append`;
  const body = JSON.stringify({ page });
  if (Buffer.byteLength(body, "utf8") > MAX_FRAME_BYTES) throw new DeviceEventPeerSenderError("delivery_failed", "event peer page exceeds the HTTP frame limit");
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${credential}`, "content-type": "application/json" }, body,
    });
  } catch (error) {
    throw new DeviceEventPeerSenderError("delivery_failed", `event peer delivery failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new DeviceEventPeerSenderError("delivery_failed", `Daemon rejected event peer page (HTTP ${response.status})`);
  }
  let value: unknown;
  try { value = await response.json(); } catch { throw new DeviceEventPeerSenderError("acknowledgement_invalid", "Daemon event peer acknowledgement is not JSON"); }
  if (!isRecord(value) || (value.status !== "appended" && value.status !== "duplicate") || typeof value.inboxId !== "string" || !Number.isSafeInteger(value.generation) || !Number.isSafeInteger(value.acknowledgedSequence)) {
    throw new DeviceEventPeerSenderError("acknowledgement_invalid", "Daemon event peer acknowledgement is invalid");
  }
  return {
    status: value.status,
    inboxId: value.inboxId,
    generation: value.generation as number,
    acknowledgedSequence: value.acknowledgedSequence as number,
  };
}

function regularOwnerFile(path: string, label: string): Stats {
  let stat: Stats;
  try { stat = lstatSync(path); } catch (error) { throw new DeviceEventPeerSenderError("source_unavailable", `${label} is unavailable: ${error instanceof Error ? error.message : String(error)}`); }
  if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) throw new DeviceEventPeerSenderError("source_unavailable", `${label} must be an owner-only regular file`);
  return stat;
}

function openOutbox(path: string, source: Stats): DatabaseSync {
  if (!isAbsolute(path)) throw new DeviceEventPeerSenderError("invalid_configuration", "event peer outbox path must be absolute");
  let directory: Stats;
  try { directory = lstatSync(dirname(path)); } catch { throw new DeviceEventPeerSenderError("source_unavailable", "event peer outbox directory is unavailable"); }
  if (!directory.isDirectory() || directory.uid !== process.getuid?.() || (directory.mode & 0o077)) throw new DeviceEventPeerSenderError("source_unavailable", "event peer outbox directory must be owner-only");
  const fd = openSync(path, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.uid !== directory.uid || (file.mode & 0o077) || file.nlink !== 1 || (file.dev === source.dev && file.ino === source.ino)) throw new DeviceEventPeerSenderError("source_unavailable", "event peer outbox must be a separate private file");
  } finally { closeSync(fd); }
  return new DatabaseSync(path);
}

function realpathSafe(path: string): string { try { return realpathSync(path); } catch { return path; } }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
