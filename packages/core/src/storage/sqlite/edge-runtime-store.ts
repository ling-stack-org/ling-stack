import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isEdgeRuntimeRecordV1,
  type EdgeRuntimeRecordV1,
  isEdgeRuntimeCaptureV1,
  isEdgeRuntimeOperationResultV1,
  type EdgeRuntimeCaptureV1,
} from "@ling-stack/contracts";

import { SqliteDeviceEventStream } from "../../device-events.js";
import { edgeRuntimeEventStreamId } from "../../edge-runtime-event-journal.js";
import type { EdgeRuntimeOperationIntentV1, EdgeRuntimeStore } from "../../edge-runtime.js";

export interface SqliteEdgeRuntimeStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export class SqliteEdgeRuntimeStoreError extends Error {
  constructor(readonly code: "invalid_record" | "invalid_storage", message: string) {
    super(message);
    this.name = "SqliteEdgeRuntimeStoreError";
  }
}

type Row = Record<string, SQLOutputValue>;

/** Durable enrollment and bridge state for an edge runtime process. */
export class SqliteEdgeRuntimeStore implements EdgeRuntimeStore {
  readonly database: DatabaseSync;

  constructor(options: SqliteEdgeRuntimeStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS edge_runtime_records (
        runtime_id TEXT PRIMARY KEY NOT NULL,
        owner_scope TEXT NOT NULL,
        runtime_epoch INTEGER NOT NULL,
        health_status TEXT NOT NULL,
        observed_at TEXT NOT NULL,
        record_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_edge_runtime_records_scope
        ON edge_runtime_records(owner_scope, health_status, runtime_id);
      CREATE TABLE IF NOT EXISTS edge_runtime_captures (
        capture_id TEXT PRIMARY KEY NOT NULL,
        runtime_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        connection_revision TEXT NOT NULL,
        created_at TEXT NOT NULL,
        capture_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_edge_runtime_captures_runtime
        ON edge_runtime_captures(runtime_id, created_at, capture_id);
      CREATE TABLE IF NOT EXISTS edge_runtime_operation_intents (
        runtime_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        operation_id TEXT NOT NULL,
        runtime_epoch INTEGER NOT NULL,
        binding_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        connection_revision TEXT NOT NULL,
        operation_kind TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        lease_id TEXT NOT NULL,
        issued_at TEXT NOT NULL,
        operation_status TEXT NOT NULL,
        result_json TEXT,
        PRIMARY KEY(runtime_id, idempotency_key),
        UNIQUE(runtime_id, operation_id)
      );
      CREATE INDEX IF NOT EXISTS idx_edge_runtime_operation_intents_operation
        ON edge_runtime_operation_intents(runtime_id, operation_id);
    `);
  }

  openEventStream(runtimeId: string): SqliteDeviceEventStream {
    return new SqliteDeviceEventStream({ database: this.database, streamId: edgeRuntimeEventStreamId(runtimeId) });
  }

  read(runtimeId: string): EdgeRuntimeRecordV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM edge_runtime_records WHERE runtime_id=?").get(runtimeId) as Row | undefined;
    return row ? parseRecord(row.record_json) : undefined;
  }

  write(record: EdgeRuntimeRecordV1): void {
    if (!isEdgeRuntimeRecordV1(record)) {
      throw new SqliteEdgeRuntimeStoreError("invalid_record", "edge runtime record is invalid");
    }
    this.database.prepare(`
      INSERT INTO edge_runtime_records(
        runtime_id, owner_scope, runtime_epoch, health_status, observed_at, record_json
      ) VALUES(?,?,?,?,?,?)
      ON CONFLICT(runtime_id) DO UPDATE SET
        owner_scope=excluded.owner_scope,
        runtime_epoch=excluded.runtime_epoch,
        health_status=excluded.health_status,
        observed_at=excluded.observed_at,
        record_json=excluded.record_json
    `).run(
      record.identity.runtimeId,
      record.identity.ownerScope,
      record.identity.runtimeEpoch,
      record.health.status,
      record.health.observedAt,
      JSON.stringify(record),
    );
  }

  list(ownerScope?: string): readonly EdgeRuntimeRecordV1[] {
    const rows = ownerScope === undefined
      ? this.database.prepare("SELECT record_json FROM edge_runtime_records ORDER BY runtime_id").all() as Row[]
      : this.database.prepare("SELECT record_json FROM edge_runtime_records WHERE owner_scope=? ORDER BY runtime_id").all(ownerScope) as Row[];
    return rows.map(row => parseRecord(row.record_json));
  }

  saveCapture(capture: EdgeRuntimeCaptureV1): EdgeRuntimeCaptureV1 {
    if (!isEdgeRuntimeCaptureV1(capture)) throw new SqliteEdgeRuntimeStoreError("invalid_record", "edge runtime capture is invalid");
    try {
      this.database.prepare(`
        INSERT INTO edge_runtime_captures(capture_id,runtime_id,device_id,connection_revision,created_at,capture_json)
        VALUES(?,?,?,?,?,?)
      `).run(capture.captureId, capture.runtimeId, capture.deviceId, capture.connectionRevision, capture.createdAt, JSON.stringify(capture));
    } catch (error) {
      if (isUniqueConstraint(error)) {
        const existing = this.getCapture(capture.captureId);
        if (existing && JSON.stringify(existing) === JSON.stringify(capture)) return cloneCapture(capture);
        throw new SqliteEdgeRuntimeStoreError("invalid_record", `Edge runtime capture already exists: ${capture.captureId}`);
      }
      throw error;
    }
    return cloneCapture(capture);
  }

  getCapture(captureId: string): EdgeRuntimeCaptureV1 | undefined {
    const row = this.database.prepare("SELECT * FROM edge_runtime_captures WHERE capture_id=?").get(captureId) as Row | undefined;
    return row ? parseCapture(row) : undefined;
  }

  listCaptures(runtimeId?: string): readonly EdgeRuntimeCaptureV1[] {
    const rows = runtimeId === undefined
      ? this.database.prepare("SELECT * FROM edge_runtime_captures ORDER BY created_at,capture_id").all() as Row[]
      : this.database.prepare("SELECT * FROM edge_runtime_captures WHERE runtime_id=? ORDER BY created_at,capture_id").all(runtimeId) as Row[];
    return rows.map(parseCapture);
  }

  readOperationIntent(runtimeId: string, idempotencyKey: string): EdgeRuntimeOperationIntentV1 | undefined {
    const row = this.database.prepare(`
      SELECT * FROM edge_runtime_operation_intents WHERE runtime_id=? AND idempotency_key=?
    `).get(runtimeId, idempotencyKey) as Row | undefined;
    return row ? parseOperationIntent(row) : undefined;
  }

  readOperationIntentByOperationId(runtimeId: string, operationId: string): EdgeRuntimeOperationIntentV1 | undefined {
    const row = this.database.prepare(`
      SELECT * FROM edge_runtime_operation_intents WHERE runtime_id=? AND operation_id=?
    `).get(runtimeId, operationId) as Row | undefined;
    return row ? parseOperationIntent(row) : undefined;
  }

  writeOperationIntent(intent: EdgeRuntimeOperationIntentV1): void {
    try {
      this.database.prepare(`
        INSERT INTO edge_runtime_operation_intents(
          runtime_id,idempotency_key,operation_id,runtime_epoch,binding_id,device_id,
          connection_revision,operation_kind,fingerprint,lease_id,issued_at,operation_status,result_json
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        intent.runtimeId, intent.idempotencyKey, intent.operationId, intent.runtimeEpoch,
        intent.bindingId, intent.deviceId, intent.connectionRevision, intent.kind,
        intent.fingerprint, intent.leaseId, intent.issuedAt, intent.status,
        intent.result === undefined ? null : JSON.stringify(intent.result),
      );
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new SqliteEdgeRuntimeStoreError("invalid_record", `Edge runtime operation intent already exists: ${intent.idempotencyKey}`);
      }
      throw error;
    }
  }

  updateOperationIntent(intent: EdgeRuntimeOperationIntentV1): void {
    const result = this.database.prepare(`
      UPDATE edge_runtime_operation_intents SET
        runtime_epoch=?, binding_id=?, device_id=?, connection_revision=?, operation_kind=?,
        fingerprint=?, lease_id=?, issued_at=?, operation_status=?, result_json=?
      WHERE runtime_id=? AND idempotency_key=? AND operation_id=?
    `).run(
      intent.runtimeEpoch, intent.bindingId, intent.deviceId, intent.connectionRevision, intent.kind,
      intent.fingerprint, intent.leaseId, intent.issuedAt, intent.status,
      intent.result === undefined ? null : JSON.stringify(intent.result),
      intent.runtimeId, intent.idempotencyKey, intent.operationId,
    );
    if (result.changes !== 1) throw new SqliteEdgeRuntimeStoreError("invalid_storage", `Edge runtime operation intent is missing: ${intent.idempotencyKey}`);
  }

  close(): void {
    this.database.close();
  }
}

function parseRecord(raw: SQLOutputValue): EdgeRuntimeRecordV1 {
  if (typeof raw !== "string") throw new SqliteEdgeRuntimeStoreError("invalid_storage", "stored edge runtime record is not JSON");
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new SqliteEdgeRuntimeStoreError("invalid_storage", "stored edge runtime record contains invalid JSON");
  }
  if (!isEdgeRuntimeRecordV1(value)) throw new SqliteEdgeRuntimeStoreError("invalid_storage", "stored edge runtime record is invalid");
  return value;
}

function parseCapture(row: Row): EdgeRuntimeCaptureV1 {
  const raw = row.capture_json;
  if (typeof raw !== "string") throw new SqliteEdgeRuntimeStoreError("invalid_storage", "stored edge runtime capture is not JSON");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new SqliteEdgeRuntimeStoreError("invalid_storage", "stored edge runtime capture contains invalid JSON"); }
  if (!isEdgeRuntimeCaptureV1(value) || value.captureId !== row.capture_id || value.runtimeId !== row.runtime_id
    || value.deviceId !== row.device_id || value.connectionRevision !== row.connection_revision || value.createdAt !== row.created_at) {
    throw new SqliteEdgeRuntimeStoreError("invalid_storage", "stored edge runtime capture is invalid");
  }
  return value;
}

function parseOperationIntent(row: Row): EdgeRuntimeOperationIntentV1 {
  const runtimeId = row.runtime_id;
  const idempotencyKey = row.idempotency_key;
  const operationId = row.operation_id;
  const runtimeEpoch = row.runtime_epoch;
  const bindingId = row.binding_id;
  const deviceId = row.device_id;
  const connectionRevision = row.connection_revision;
  const kind = row.operation_kind;
  const fingerprint = row.fingerprint;
  const leaseId = row.lease_id;
  const issuedAt = row.issued_at;
  const status = row.operation_status;
  if (typeof runtimeId !== "string" || typeof idempotencyKey !== "string" || typeof operationId !== "string"
    || typeof runtimeEpoch !== "number" || !Number.isSafeInteger(runtimeEpoch) || runtimeEpoch < 1
    || typeof bindingId !== "string" || typeof deviceId !== "string" || typeof connectionRevision !== "string"
    || typeof kind !== "string" || typeof fingerprint !== "string" || typeof leaseId !== "string"
    || typeof issuedAt !== "string" || typeof status !== "string") {
    throw new SqliteEdgeRuntimeStoreError("invalid_storage", "stored edge runtime operation intent is invalid");
  }
  let result: unknown;
  if (row.result_json !== null && typeof row.result_json !== "string") {
    throw new SqliteEdgeRuntimeStoreError("invalid_storage", "stored edge runtime operation result is not JSON");
  }
  if (typeof row.result_json === "string") {
    try { result = JSON.parse(row.result_json); } catch { throw new SqliteEdgeRuntimeStoreError("invalid_storage", "stored edge runtime operation result contains invalid JSON"); }
  }
  const matchesIntent = status === "in_flight"
    ? result === undefined
    : isEdgeRuntimeOperationResultV1(result) && result.status === status
      && result.runtimeId === runtimeId && result.runtimeEpoch === runtimeEpoch
      && result.operationId === operationId && result.leaseId === leaseId
      && Date.parse(issuedAt) <= Date.parse(result.startedAt) && Date.parse(result.startedAt) <= Date.parse(result.finishedAt);
  if (!matchesIntent || ![
    "discover", "observe", "execute", "verify", "capture", "cancel", "disconnect",
  ].includes(kind)) {
    throw new SqliteEdgeRuntimeStoreError("invalid_storage", "stored edge runtime operation intent is invalid");
  }
  const intent = {
    runtimeId, idempotencyKey, operationId, runtimeEpoch, bindingId, deviceId,
    connectionRevision, kind, fingerprint, leaseId, issuedAt, status,
    ...(result === undefined ? {} : { result }),
  } as EdgeRuntimeOperationIntentV1;
  return structuredClone(intent);
}

function cloneCapture(capture: EdgeRuntimeCaptureV1): EdgeRuntimeCaptureV1 {
  return structuredClone(capture);
}

function isUniqueConstraint(error: unknown): boolean {
  return error instanceof Error && /unique constraint|primary key/u.test(error.message.toLowerCase());
}
