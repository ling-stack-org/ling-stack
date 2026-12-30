import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceEventPeerProjectionCursorV1,
  type DeviceEventPeerProjectionCursorV1,
} from "@ling-stack/contracts";
import {
  DeviceEventPeerProjectionError,
  type DeviceEventPeerProjectionStoreV1,
} from "../../device-event-peer.js";

export interface SqliteDeviceEventPeerProjectionStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable cursors and last pages for owner-scoped peer event projections. */
export class SqliteDeviceEventPeerProjectionStore implements DeviceEventPeerProjectionStoreV1 {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceEventPeerProjectionStoreOptions = {}) {
    if (options.database) this.database = options.database;
    else {
      const path = options.databasePath ?? ":memory:";
      if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
      this.database = new DatabaseSync(path);
    }
    this.database.exec("PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_event_peer_projection_cursors (
        projection_id TEXT PRIMARY KEY NOT NULL,
        revision INTEGER NOT NULL,
        last_sent_sequence INTEGER NOT NULL,
        cursor_json TEXT NOT NULL CHECK(json_valid(cursor_json))
      );
    `);
  }

  read(projectionId: string): DeviceEventPeerProjectionCursorV1 | undefined {
    const row = this.database.prepare("SELECT cursor_json FROM device_event_peer_projection_cursors WHERE projection_id=?").get(projectionId) as Row | undefined;
    return row ? parseCursor(row.cursor_json) : undefined;
  }

  write(cursor: DeviceEventPeerProjectionCursorV1, expectedRevision?: number): DeviceEventPeerProjectionCursorV1 {
    if (!isDeviceEventPeerProjectionCursorV1(cursor)) throw new DeviceEventPeerProjectionError("invalid_request", "projection cursor is invalid");
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const current = this.read(cursor.projectionId);
      if (expectedRevision !== undefined && (!current || current.revision !== expectedRevision)) {
        throw new DeviceEventPeerProjectionError("store_conflict", "projection cursor revision changed");
      }
      if (current && cursor.revision !== current.revision + 1) throw new DeviceEventPeerProjectionError("store_conflict", "projection cursor revision is stale");
      if (!current && cursor.revision !== 1) throw new DeviceEventPeerProjectionError("store_conflict", "projection cursor must start at revision one");
      this.database.prepare(`
        INSERT INTO device_event_peer_projection_cursors(projection_id,revision,last_sent_sequence,cursor_json)
        VALUES(?,?,?,?)
        ON CONFLICT(projection_id) DO UPDATE SET revision=excluded.revision,last_sent_sequence=excluded.last_sent_sequence,cursor_json=excluded.cursor_json
      `).run(cursor.projectionId, cursor.revision, cursor.lastSentSequence, JSON.stringify(cursor));
      this.database.exec("COMMIT;");
      return cursor;
    } catch (error) {
      this.database.exec("ROLLBACK;");
      if (error instanceof DeviceEventPeerProjectionError) throw error;
      throw new DeviceEventPeerProjectionError("store_conflict", error instanceof Error ? error.message : String(error));
    }
  }

  close(): void { this.database.close(); }
}

function parseCursor(raw: SQLOutputValue): DeviceEventPeerProjectionCursorV1 {
  if (typeof raw !== "string") throw new DeviceEventPeerProjectionError("store_conflict", "stored projection cursor is not text");
  let value: unknown;
  try { value = JSON.parse(raw) as unknown; }
  catch (error) { throw new DeviceEventPeerProjectionError("store_conflict", `stored projection cursor is invalid JSON: ${error instanceof Error ? error.message : String(error)}`); }
  if (!isDeviceEventPeerProjectionCursorV1(value)) throw new DeviceEventPeerProjectionError("store_conflict", "stored projection cursor is invalid");
  return value;
}
