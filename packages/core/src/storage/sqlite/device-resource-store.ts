import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceResourceRecordV1,
  type DeviceResourceRecordV1,
} from "@ling-stack/contracts";

import type { DeviceResourceRegistryStore } from "../../resource-registry.js";

export interface SqliteDeviceResourceRegistryStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}
type Row = Record<string, SQLOutputValue>;

const SECRET_FIELD = /^(?:secret|secretValue|token|password|privateKey|credentialValue)$/iu;

function assertRecord(value: unknown): asserts value is DeviceResourceRecordV1 {
  if (!isDeviceResourceRecordV1(value)) throw new Error("Invalid device resource record");
  assertNoSecretFields(value);
}

function assertNoSecretFields(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) assertNoSecretFields(item);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_FIELD.test(key)) throw new Error(`Device resource registry refuses secret field: ${key}`);
    assertNoSecretFields(item);
  }
}

function readString(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new Error(`Expected SQLite column ${key} to be a string`);
  return value;
}

function parseRecord(row: Row): DeviceResourceRecordV1 {
  const raw = row.record_json;
  if (typeof raw !== "string") throw new Error("Stored device resource is not JSON");
  const value: unknown = JSON.parse(raw);
  assertRecord(value);
  return value;
}

/** Durable registry backing for adapter and protocol resource revisions. */
export class SqliteDeviceResourceRegistryStore implements DeviceResourceRegistryStore {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceResourceRegistryStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.applySchema();
  }

  readCurrent(resourceId: string): DeviceResourceRecordV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM device_resource_current WHERE resource_id=?").get(resourceId) as Row | undefined;
    return row ? parseRecord(row) : undefined;
  }

  readRevision(resourceId: string, revision: string): DeviceResourceRecordV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM device_resource_revisions WHERE resource_id=? AND revision=?").get(resourceId, revision) as Row | undefined;
    return row ? parseRecord(row) : undefined;
  }

  list(): readonly DeviceResourceRecordV1[] {
    return (this.database.prepare("SELECT record_json FROM device_resource_current ORDER BY resource_id").all() as Row[]).map(parseRecord);
  }

  writeCurrent(record: DeviceResourceRecordV1): void {
    assertRecord(record);
    this.database.prepare(`
      INSERT INTO device_resource_current(resource_id,revision,state,health_status,updated_at,record_json)
      VALUES(?,?,?,?,?,?)
      ON CONFLICT(resource_id) DO UPDATE SET
        revision=excluded.revision,state=excluded.state,health_status=excluded.health_status,
        updated_at=excluded.updated_at,record_json=excluded.record_json
    `).run(
      record.manifest.resourceId,
      record.manifest.revision,
      record.state,
      record.health.status,
      record.updatedAt,
      JSON.stringify(record),
    );
  }

  writeRevision(record: DeviceResourceRecordV1): void {
    assertRecord(record);
    this.database.prepare(`
      INSERT INTO device_resource_revisions(resource_id,revision,state,health_status,updated_at,record_json)
      VALUES(?,?,?,?,?,?)
      ON CONFLICT(resource_id,revision) DO UPDATE SET
        state=excluded.state,health_status=excluded.health_status,
        updated_at=excluded.updated_at,record_json=excluded.record_json
    `).run(
      record.manifest.resourceId,
      record.manifest.revision,
      record.state,
      record.health.status,
      record.updatedAt,
      JSON.stringify(record),
    );
  }

  private applySchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_resource_current (
        resource_id TEXT PRIMARY KEY NOT NULL,
        revision TEXT NOT NULL,
        state TEXT NOT NULL,
        health_status TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_resource_revisions (
        resource_id TEXT NOT NULL,
        revision TEXT NOT NULL,
        state TEXT NOT NULL,
        health_status TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL,
        PRIMARY KEY(resource_id, revision)
      );
      CREATE INDEX IF NOT EXISTS idx_device_resource_revisions_resource
        ON device_resource_revisions(resource_id, updated_at);
    `);
  }
}
