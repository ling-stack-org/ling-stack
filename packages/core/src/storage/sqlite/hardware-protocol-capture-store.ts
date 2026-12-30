import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import type { HardwareProtocolCaptureV1 } from "@ling-stack/contracts";
import { assertValidHardwareProtocolCapture } from "../../device-protocol.js";

export interface SqliteHardwareProtocolCaptureStoreOptionsV1 {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export type HardwareProtocolCaptureStoreErrorCodeV1 = "invalid_capture" | "capture_id_conflict";

export class HardwareProtocolCaptureStoreError extends Error {
  constructor(readonly code: HardwareProtocolCaptureStoreErrorCodeV1, message: string) {
    super(message);
    this.name = "HardwareProtocolCaptureStoreError";
  }
}

type Row = Record<string, SQLOutputValue>;

/** Durable protocol-neutral capture snapshots for BACnet/IP and CoAP replay. */
export class SqliteHardwareProtocolCaptureStore {
  readonly database: DatabaseSync;
  readonly #ownsDatabase: boolean;

  constructor(options: SqliteHardwareProtocolCaptureStoreOptionsV1 = {}) {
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
      CREATE TABLE IF NOT EXISTS hardware_protocol_capture_snapshots (
        capture_id TEXT PRIMARY KEY NOT NULL,
        transport TEXT NOT NULL,
        target_device_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        capture_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_hardware_protocol_capture_snapshots_target
        ON hardware_protocol_capture_snapshots(target_device_id, created_at, capture_id);
    `);
  }

  save(capture: HardwareProtocolCaptureV1): HardwareProtocolCaptureV1 {
    assertCapture(capture);
    try {
      this.database.prepare(`
        INSERT INTO hardware_protocol_capture_snapshots(capture_id,transport,target_device_id,created_at,capture_json)
        VALUES(?,?,?,?,?)
      `).run(capture.captureId, capture.transport, capture.targetDeviceId, capture.createdAt, JSON.stringify(capture));
    } catch (error) {
      if (isUniqueConstraint(error)) throw new HardwareProtocolCaptureStoreError("capture_id_conflict", `Hardware protocol capture already exists: ${capture.captureId}`);
      throw error;
    }
    return cloneCapture(capture);
  }

  get(captureId: string): HardwareProtocolCaptureV1 | undefined {
    const row = this.database.prepare("SELECT capture_json FROM hardware_protocol_capture_snapshots WHERE capture_id=?").get(captureId) as Row | undefined;
    return row ? cloneCapture(parseCapture(row.capture_json)) : undefined;
  }

  list(): readonly HardwareProtocolCaptureV1[] {
    return (this.database.prepare("SELECT capture_json FROM hardware_protocol_capture_snapshots ORDER BY created_at,capture_id").all() as Row[])
      .map(row => cloneCapture(parseCapture(row.capture_json)));
  }

  close(): void {
    if (this.#ownsDatabase) this.database.close();
  }
}

function assertCapture(value: unknown): asserts value is HardwareProtocolCaptureV1 {
  try { assertValidHardwareProtocolCapture(value as HardwareProtocolCaptureV1); }
  catch (error) { throw new HardwareProtocolCaptureStoreError("invalid_capture", error instanceof Error ? error.message : "Hardware protocol capture is invalid"); }
}

function parseCapture(raw: SQLOutputValue): HardwareProtocolCaptureV1 {
  if (typeof raw !== "string") throw new HardwareProtocolCaptureStoreError("invalid_capture", "Stored hardware protocol capture is not JSON");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new HardwareProtocolCaptureStoreError("invalid_capture", "Stored hardware protocol capture contains invalid JSON"); }
  assertCapture(value);
  return value;
}

function cloneCapture(capture: HardwareProtocolCaptureV1): HardwareProtocolCaptureV1 {
  return structuredClone(capture);
}

function isUniqueConstraint(error: unknown): boolean {
  return error instanceof Error && /unique constraint|primary key/u.test(error.message.toLowerCase());
}
