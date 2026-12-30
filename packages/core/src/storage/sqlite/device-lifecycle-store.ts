import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceLifecycleDispatchableV1,
  isDeviceLifecycleRecordV1,
  type DeviceLifecycleRecordV1,
} from "@ling-stack/contracts";

export interface DeviceLifecycleStoreOptions {
  readonly databasePath?: string;
}

export type DeviceLifecycleStoreErrorCode = "invalid_record" | "not_found" | "revision_conflict" | "not_dispatchable";

export class DeviceLifecycleStoreError extends Error {
  constructor(readonly code: DeviceLifecycleStoreErrorCode, message: string) {
    super(message);
    this.name = "DeviceLifecycleStoreError";
  }
}

export class SqliteDeviceLifecycleStore {
  readonly database: DatabaseSync;

  constructor(options: DeviceLifecycleStoreOptions = {}) {
    const path = options.databasePath ?? ":memory:";
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.database = new DatabaseSync(path);
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_lifecycle_records (
        device_id TEXT PRIMARY KEY NOT NULL,
        lifecycle_revision TEXT NOT NULL,
        lifecycle_state TEXT NOT NULL,
        owner_scope TEXT NOT NULL,
        record_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_lifecycle_owner
        ON device_lifecycle_records(owner_scope, device_id);
    `);
  }

  enroll(record: DeviceLifecycleRecordV1): DeviceLifecycleRecordV1 {
    assertRecord(record);
    if (this.get(record.deviceId)) throw new DeviceLifecycleStoreError("revision_conflict", `device is already enrolled: ${record.deviceId}`);
    this.database.prepare(`
      INSERT INTO device_lifecycle_records(
        device_id, lifecycle_revision, lifecycle_state, owner_scope, record_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      record.deviceId,
      record.lifecycleRevision,
      record.lifecycleState,
      record.ownership.ownerScope,
      JSON.stringify(record),
      record.ownership.changedAt,
    );
    return record;
  }

  get(deviceId: string): DeviceLifecycleRecordV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM device_lifecycle_records WHERE device_id=?")
      .get(deviceId) as Row | undefined;
    return row ? parseJson(row.record_json) : undefined;
  }

  list(ownerScope?: string): readonly DeviceLifecycleRecordV1[] {
    const rows = ownerScope === undefined
      ? this.database.prepare("SELECT record_json FROM device_lifecycle_records ORDER BY device_id").all() as Row[]
      : this.database.prepare("SELECT record_json FROM device_lifecycle_records WHERE owner_scope=? ORDER BY device_id").all(ownerScope) as Row[];
    return rows.map(row => parseJson(row.record_json));
  }

  save(record: DeviceLifecycleRecordV1, expectedRevision: string): DeviceLifecycleRecordV1 {
    assertRecord(record);
    const result = this.database.prepare(`
      UPDATE device_lifecycle_records
      SET lifecycle_revision=?, lifecycle_state=?, owner_scope=?, record_json=?, updated_at=?
      WHERE device_id=? AND lifecycle_revision=?
    `).run(
      record.lifecycleRevision,
      record.lifecycleState,
      record.ownership.ownerScope,
      JSON.stringify(record),
      record.ownership.changedAt,
      record.deviceId,
      expectedRevision,
    );
    if (Number(result.changes) !== 1) {
      if (!this.get(record.deviceId)) throw new DeviceLifecycleStoreError("not_found", `device is not enrolled: ${record.deviceId}`);
      throw new DeviceLifecycleStoreError("revision_conflict", `lifecycle revision is stale: ${record.deviceId}`);
    }
    return record;
  }

  assertDispatchable(deviceId: string, now: string): DeviceLifecycleRecordV1 {
    const record = this.get(deviceId);
    if (!record) throw new DeviceLifecycleStoreError("not_found", `device is not enrolled: ${deviceId}`);
    if (!isDeviceLifecycleDispatchableV1(record, now)) throw new DeviceLifecycleStoreError("not_dispatchable", `device is not dispatchable: ${deviceId}`);
    return record;
  }

  close(): void {
    this.database.close();
  }
}

type Row = Record<string, SQLOutputValue>;

function assertRecord(record: DeviceLifecycleRecordV1): void {
  if (!isDeviceLifecycleRecordV1(record)) throw new DeviceLifecycleStoreError("invalid_record", "device lifecycle record is invalid");
}

function parseJson(raw: SQLOutputValue): DeviceLifecycleRecordV1 {
  if (typeof raw !== "string") throw new DeviceLifecycleStoreError("invalid_record", "stored lifecycle record is not JSON");
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new DeviceLifecycleStoreError("invalid_record", "stored lifecycle record contains invalid JSON");
  }
  assertRecord(value as DeviceLifecycleRecordV1);
  return value as DeviceLifecycleRecordV1;
}
