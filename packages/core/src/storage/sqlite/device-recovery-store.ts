import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceRecoveryExecutionReceiptV1,
  isDeviceRecoveryExecutionRequestV1,
} from "@ling-stack/contracts";
import {
  DeviceRecoveryRuntimeError,
  type DeviceRecoveryRecordV1,
  type DeviceRecoveryStoreV1,
} from "../../device-recovery-runtime.js";

export interface SqliteDeviceRecoveryStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** SQLite journal for recovery attempts and their terminal or unknown receipts. */
export class SqliteDeviceRecoveryStore implements DeviceRecoveryStoreV1 {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceRecoveryStoreOptions = {}) {
    if (options.database) this.database = options.database;
    else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_recovery_attempts (
        recovery_id TEXT PRIMARY KEY NOT NULL,
        revision INTEGER NOT NULL,
        status TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL CHECK(json_valid(record_json))
      );
      CREATE INDEX IF NOT EXISTS idx_device_recovery_status ON device_recovery_attempts(status, updated_at);
    `);
  }

  get(recoveryId: string): DeviceRecoveryRecordV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM device_recovery_attempts WHERE recovery_id=?").get(recoveryId) as Row | undefined;
    return row ? parseRecord(row.record_json) : undefined;
  }

  list(): readonly DeviceRecoveryRecordV1[] {
    return (this.database.prepare("SELECT record_json FROM device_recovery_attempts ORDER BY recovery_id").all() as Row[])
      .map(row => parseRecord(row.record_json));
  }

  save(record: DeviceRecoveryRecordV1, expectedRevision?: number): DeviceRecoveryRecordV1 {
    assertRecord(record);
    const current = this.get(record.request.recoveryId);
    if (expectedRevision !== undefined && (!current || current.revision !== expectedRevision)) {
      throw new DeviceRecoveryRuntimeError("store_conflict", "recovery record revision changed");
    }
    if (current && record.revision !== current.revision + 1) {
      throw new DeviceRecoveryRuntimeError("store_conflict", "recovery record revision is stale");
    }
    if (!current && record.revision !== 1) {
      throw new DeviceRecoveryRuntimeError("store_conflict", "recovery record must start at revision one");
    }
    if (current) {
      const result = this.database.prepare(`
        UPDATE device_recovery_attempts SET revision=?,status=?,updated_at=?,record_json=?
        WHERE recovery_id=? AND revision=?
      `).run(record.revision, record.status, record.updatedAt, JSON.stringify(record), record.request.recoveryId, current.revision);
      if (Number(result.changes) !== 1) throw new DeviceRecoveryRuntimeError("store_conflict", "recovery record changed concurrently");
    } else {
      this.database.prepare(`
        INSERT INTO device_recovery_attempts(recovery_id,revision,status,updated_at,record_json)
        VALUES(?,?,?,?,?)
      `).run(record.request.recoveryId, record.revision, record.status, record.updatedAt, JSON.stringify(record));
    }
    return cloneRecord(record);
  }

  close(): void { this.database.close(); }
}

function parseRecord(raw: SQLOutputValue): DeviceRecoveryRecordV1 {
  if (typeof raw !== "string") throw new DeviceRecoveryRuntimeError("store_conflict", "stored recovery record is not text");
  let value: unknown;
  try { value = JSON.parse(raw) as unknown; }
  catch { throw new DeviceRecoveryRuntimeError("store_conflict", "stored recovery record is invalid JSON"); }
  assertRecord(value);
  return cloneRecord(value);
}

function assertRecord(value: unknown): asserts value is DeviceRecoveryRecordV1 {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new DeviceRecoveryRuntimeError("store_conflict", "stored recovery record is invalid");
  }
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== "1.0"
    || !Number.isSafeInteger(record.revision) || (record.revision as number) < 1
    || !Number.isSafeInteger(record.attempts) || (record.attempts as number) < 0
    || !["planned", "running", "verified", "failed", "unknown", "exhausted"].includes(record.status as string)
    || !isDeviceRecoveryExecutionRequestV1(record.request)
    || typeof record.requestDigest !== "string" || record.requestDigest.length !== 64
    || typeof record.createdAt !== "string" || !Number.isFinite(Date.parse(record.createdAt))
    || typeof record.updatedAt !== "string" || !Number.isFinite(Date.parse(record.updatedAt))
    || (record.lastReceipt !== undefined && !isDeviceRecoveryExecutionReceiptV1(record.lastReceipt))) {
    throw new DeviceRecoveryRuntimeError("store_conflict", "stored recovery record is invalid");
  }
}

function cloneRecord(record: DeviceRecoveryRecordV1): DeviceRecoveryRecordV1 {
  return {
    ...record,
    request: { ...record.request, plan: { ...record.request.plan, baselineObservationIds: [...record.request.plan.baselineObservationIds] } },
    ...(record.lastReceipt === undefined ? {} : { lastReceipt: { ...record.lastReceipt, evidenceRefs: [...record.lastReceipt.evidenceRefs] } }),
  };
}
