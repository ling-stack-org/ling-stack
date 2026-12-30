import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceResourceArtifactTransferRecordV1,
  type DeviceResourceArtifactTransferRecordV1,
} from "@ling-stack/contracts";

import type { DeviceResourceArtifactTransferStore } from "../../device-resource-artifact-transfer.js";

export interface SqliteDeviceResourceArtifactTransferStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable resumable artifact transfer journal and byte staging store. */
export class SqliteDeviceResourceArtifactTransferStore implements DeviceResourceArtifactTransferStore {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceResourceArtifactTransferStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_resource_artifact_transfers (
        transfer_id TEXT PRIMARY KEY NOT NULL,
        delivery_id TEXT NOT NULL,
        state TEXT NOT NULL,
        received_bytes INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL,
        artifact_bytes BLOB NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_resource_artifact_transfers_delivery
        ON device_resource_artifact_transfers(delivery_id, updated_at);
    `);
  }

  read(transferId: string): DeviceResourceArtifactTransferRecordV1 | undefined {
    const row = this.database.prepare(
      "SELECT record_json FROM device_resource_artifact_transfers WHERE transfer_id=?",
    ).get(transferId) as Row | undefined;
    return row ? parseRecord(row.record_json) : undefined;
  }

  list(): readonly DeviceResourceArtifactTransferRecordV1[] {
    return (this.database.prepare(
      "SELECT record_json FROM device_resource_artifact_transfers ORDER BY updated_at, transfer_id",
    ).all() as Row[]).map(row => parseRecord(row.record_json));
  }

  readBytes(transferId: string): Uint8Array {
    const row = this.database.prepare(
      "SELECT artifact_bytes FROM device_resource_artifact_transfers WHERE transfer_id=?",
    ).get(transferId) as Row | undefined;
    if (!row) return new Uint8Array();
    const value = row.artifact_bytes;
    if (value instanceof Uint8Array) return new Uint8Array(value);
    throw new Error("Stored artifact transfer bytes are not binary");
  }

  write(record: DeviceResourceArtifactTransferRecordV1, bytes: Uint8Array): void {
    assertRecord(record);
    this.database.prepare(`
      INSERT INTO device_resource_artifact_transfers(
        transfer_id,delivery_id,state,received_bytes,updated_at,record_json,artifact_bytes
      ) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(transfer_id) DO UPDATE SET
        delivery_id=excluded.delivery_id,
        state=excluded.state,
        received_bytes=excluded.received_bytes,
        updated_at=excluded.updated_at,
        record_json=excluded.record_json,
        artifact_bytes=excluded.artifact_bytes
    `).run(
      record.transferId,
      record.deliveryId,
      record.state,
      record.receivedBytes,
      record.updatedAt,
      JSON.stringify(record),
      Buffer.from(bytes),
    );
  }

  close(): void {
    this.database.close();
  }
}

function assertRecord(value: unknown): asserts value is DeviceResourceArtifactTransferRecordV1 {
  if (!isDeviceResourceArtifactTransferRecordV1(value)) throw new Error("Invalid device resource artifact transfer record");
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
      throw new Error(`Device resource artifact transfer refuses secret field: ${key}`);
    }
    assertNoSecretFields(item);
  }
}

function parseRecord(raw: SQLOutputValue): DeviceResourceArtifactTransferRecordV1 {
  if (typeof raw !== "string") throw new Error("Stored artifact transfer is not JSON");
  const value: unknown = JSON.parse(raw);
  assertRecord(value);
  return value;
}
