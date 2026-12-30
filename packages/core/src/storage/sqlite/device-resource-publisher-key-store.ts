import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceResourcePublisherKeyV1,
  type DeviceResourcePublisherKeyV1,
} from "@ling-stack/contracts";

import type { DeviceResourcePublisherKeyStore } from "../../device-resource-publisher-keys.js";

export interface SqliteDeviceResourcePublisherKeyStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable public-key catalog for resource publisher verification. */
export class SqliteDeviceResourcePublisherKeyStore implements DeviceResourcePublisherKeyStore {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceResourcePublisherKeyStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_resource_publisher_keys (
        publisher_id TEXT NOT NULL,
        key_id TEXT NOT NULL,
        state TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL,
        PRIMARY KEY (publisher_id, key_id)
      );
      CREATE INDEX IF NOT EXISTS idx_device_resource_publisher_keys_state
        ON device_resource_publisher_keys(state, publisher_id, key_id);
    `);
  }

  read(publisherId: string, keyId: string): DeviceResourcePublisherKeyV1 | undefined {
    const row = this.database.prepare(
      "SELECT record_json FROM device_resource_publisher_keys WHERE publisher_id=? AND key_id=?",
    ).get(publisherId, keyId) as Row | undefined;
    return row ? parseRecord(row.record_json) : undefined;
  }

  list(): readonly DeviceResourcePublisherKeyV1[] {
    return (this.database.prepare(
      "SELECT record_json FROM device_resource_publisher_keys ORDER BY publisher_id, key_id",
    ).all() as Row[]).map(row => parseRecord(row.record_json));
  }

  write(record: DeviceResourcePublisherKeyV1): void {
    assertRecord(record);
    this.database.prepare(`
      INSERT INTO device_resource_publisher_keys(publisher_id,key_id,state,updated_at,record_json)
      VALUES(?,?,?,?,?)
      ON CONFLICT(publisher_id,key_id) DO UPDATE SET
        state=excluded.state,
        updated_at=excluded.updated_at,
        record_json=excluded.record_json
    `).run(
      record.publisherId,
      record.keyId,
      record.state,
      record.updatedAt,
      JSON.stringify(record),
    );
  }

  close(): void {
    this.database.close();
  }
}

function assertRecord(value: unknown): asserts value is DeviceResourcePublisherKeyV1 {
  if (!isDeviceResourcePublisherKeyV1(value)) throw new Error("Invalid device resource publisher key record");
  assertNoSecretFields(value);
}

function assertNoSecretFields(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) assertNoSecretFields(item);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, item] of Object.entries(value)) {
    if (/^(?:secret|secretValue|token|password|privateKey|credentialValue)$/iu.test(key)) {
      throw new Error(`Device resource publisher key store refuses secret field: ${key}`);
    }
    assertNoSecretFields(item);
  }
}

function parseRecord(raw: SQLOutputValue): DeviceResourcePublisherKeyV1 {
  if (typeof raw !== "string") throw new Error("Stored publisher key is not JSON");
  const value: unknown = JSON.parse(raw);
  assertRecord(value);
  return value;
}
