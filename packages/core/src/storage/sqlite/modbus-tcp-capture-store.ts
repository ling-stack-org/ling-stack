import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isModbusTcpCaptureSnapshotV1,
  type ModbusTcpCaptureSnapshotV1,
} from "@ling-stack/contracts";

export interface SqliteModbusTcpCaptureStoreOptionsV1 {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export type ModbusTcpCaptureStoreErrorCodeV1 = "invalid_capture" | "capture_id_conflict";

export class ModbusTcpCaptureStoreError extends Error {
  constructor(readonly code: ModbusTcpCaptureStoreErrorCodeV1, message: string) {
    super(message);
    this.name = "ModbusTcpCaptureStoreError";
  }
}

type Row = Record<string, SQLOutputValue>;

/** Durable, endpoint-bound Modbus TCP capture snapshots for offline replay. */
export class SqliteModbusTcpCaptureStore {
  readonly database: DatabaseSync;
  readonly #ownsDatabase: boolean;

  constructor(options: SqliteModbusTcpCaptureStoreOptionsV1 = {}) {
    if (options.database) {
      this.database = options.database;
      this.#ownsDatabase = false;
    } else {
      const path = options.databasePath ?? ":memory:";
      if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
      this.database = new DatabaseSync(path);
      this.#ownsDatabase = true;
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS modbus_tcp_capture_snapshots (
        capture_id TEXT PRIMARY KEY NOT NULL,
        connection_revision TEXT NOT NULL,
        created_at TEXT NOT NULL,
        capture_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_modbus_tcp_capture_snapshots_revision
        ON modbus_tcp_capture_snapshots(connection_revision, capture_id);
    `);
  }

  save(capture: ModbusTcpCaptureSnapshotV1): ModbusTcpCaptureSnapshotV1 {
    assertCapture(capture);
    try {
      this.database.prepare(`
        INSERT INTO modbus_tcp_capture_snapshots(capture_id,connection_revision,created_at,capture_json)
        VALUES(?,?,?,?)
      `).run(capture.captureId, capture.connectionRevision, capture.createdAt, JSON.stringify(capture));
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ModbusTcpCaptureStoreError("capture_id_conflict", `Modbus TCP capture already exists: ${capture.captureId}`);
      }
      throw error;
    }
    return cloneCapture(capture);
  }

  get(captureId: string): ModbusTcpCaptureSnapshotV1 | undefined {
    const row = this.database.prepare("SELECT capture_json FROM modbus_tcp_capture_snapshots WHERE capture_id=?").get(captureId) as Row | undefined;
    return row ? cloneCapture(parseCapture(row.capture_json)) : undefined;
  }

  list(): readonly ModbusTcpCaptureSnapshotV1[] {
    return (this.database.prepare("SELECT capture_json FROM modbus_tcp_capture_snapshots ORDER BY created_at,capture_id").all() as Row[])
      .map(row => cloneCapture(parseCapture(row.capture_json)));
  }

  close(): void {
    if (this.#ownsDatabase) this.database.close();
  }
}

function assertCapture(value: unknown): asserts value is ModbusTcpCaptureSnapshotV1 {
  if (!isModbusTcpCaptureSnapshotV1(value)) throw new ModbusTcpCaptureStoreError("invalid_capture", "Modbus TCP capture is invalid");
}

function parseCapture(raw: SQLOutputValue): ModbusTcpCaptureSnapshotV1 {
  if (typeof raw !== "string") throw new ModbusTcpCaptureStoreError("invalid_capture", "Stored Modbus TCP capture is not JSON");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new ModbusTcpCaptureStoreError("invalid_capture", "Stored Modbus TCP capture contains invalid JSON"); }
  assertCapture(value);
  return value;
}

function cloneCapture(capture: ModbusTcpCaptureSnapshotV1): ModbusTcpCaptureSnapshotV1 {
  return { ...capture, records: capture.records.map(record => ({ ...record })) };
}

function isUniqueConstraint(error: unknown): boolean {
  return error instanceof Error && /unique constraint|primary key/u.test(error.message.toLowerCase());
}
