import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceResourceDeliveryRecordV1,
  type DeviceResourceDeliveryRecordV1,
} from "@ling-stack/contracts";

import type { DeviceResourceDeliveryStore } from "../../device-resource-delivery.js";

export interface SqliteDeviceResourceDeliveryStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
  /** Attach the existing journal to a catalog connection for atomic channel commits. */
  readonly catalogDatabase?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable staging and activation journal for resource artifacts. */
export class SqliteDeviceResourceDeliveryStore implements DeviceResourceDeliveryStore {
  readonly database: DatabaseSync;
  readonly #usesCatalogConnection: boolean;

  constructor(options: SqliteDeviceResourceDeliveryStoreOptions = {}) {
    this.#usesCatalogConnection = options.catalogDatabase !== undefined;
    if (options.catalogDatabase) {
      if (!options.databasePath) throw new Error("An attached resource delivery journal needs a database path");
      this.database = options.catalogDatabase;
      this.database.prepare("ATTACH DATABASE ? AS delivery_journal").run(options.databasePath);
    } else if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    const schema = this.#usesCatalogConnection ? "delivery_journal." : "";
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS ${schema}device_resource_deliveries (
        delivery_id TEXT PRIMARY KEY NOT NULL,
        resource_id TEXT NOT NULL,
        revision TEXT NOT NULL,
        state TEXT NOT NULL,
        runtime_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ${schema}idx_device_resource_deliveries_resource
        ON device_resource_deliveries(resource_id, updated_at);
      CREATE INDEX IF NOT EXISTS ${schema}idx_device_resource_deliveries_runtime
        ON device_resource_deliveries(runtime_id, state, updated_at);
    `);
  }

  read(deliveryId: string): DeviceResourceDeliveryRecordV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM device_resource_deliveries WHERE delivery_id=?").get(deliveryId) as Row | undefined;
    return row ? parseRecord(row.record_json) : undefined;
  }

  list(): readonly DeviceResourceDeliveryRecordV1[] {
    return (this.database.prepare("SELECT record_json FROM device_resource_deliveries ORDER BY updated_at, delivery_id").all() as Row[])
      .map(row => parseRecord(row.record_json));
  }

  write(record: DeviceResourceDeliveryRecordV1): void {
    assertRecord(record);
    this.database.prepare(`
      INSERT INTO device_resource_deliveries(
        delivery_id,resource_id,revision,state,runtime_id,channel,updated_at,record_json
      ) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(delivery_id) DO UPDATE SET
        resource_id=excluded.resource_id,
        revision=excluded.revision,
        state=excluded.state,
        runtime_id=excluded.runtime_id,
        channel=excluded.channel,
        updated_at=excluded.updated_at,
        record_json=excluded.record_json
    `).run(
      record.deliveryId,
      record.resourceId,
      record.revision,
      record.state,
      record.binding.runtimeId,
      record.binding.channel,
      record.updatedAt,
      JSON.stringify(record),
    );
  }

  transaction<T>(operation: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    if (!this.#usesCatalogConnection) this.database.close();
  }
}

function assertRecord(value: unknown): asserts value is DeviceResourceDeliveryRecordV1 {
  if (!isDeviceResourceDeliveryRecordV1(value)) throw new Error("Invalid device resource delivery record");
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
      throw new Error(`Device resource delivery refuses secret field: ${key}`);
    }
    assertNoSecretFields(item);
  }
}

function parseRecord(raw: SQLOutputValue): DeviceResourceDeliveryRecordV1 {
  if (typeof raw !== "string") throw new Error("Stored device resource delivery is not JSON");
  const value: unknown = JSON.parse(raw);
  assertRecord(value);
  return value;
}
