import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  DeviceEventPeerDeliveryError,
  isDeviceEventPeerDeliveryStateV1,
  type DeviceEventPeerDeliveryStateStoreV1,
  type DeviceEventPeerDeliveryStateV1,
} from "../../device-event-peer-queue.js";

export interface SqliteDeviceEventPeerDeliveryStateStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable owner-to-peer delivery cursor and in-flight page state. */
export class SqliteDeviceEventPeerDeliveryStateStore implements DeviceEventPeerDeliveryStateStoreV1 {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceEventPeerDeliveryStateStoreOptions = {}) {
    if (options.database) this.database = options.database;
    else {
      const path = options.databasePath ?? ":memory:";
      if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
      this.database = new DatabaseSync(path);
    }
    this.database.exec("PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_event_peer_delivery_states (
        delivery_id TEXT PRIMARY KEY NOT NULL,
        revision INTEGER NOT NULL,
        state_json TEXT NOT NULL CHECK(json_valid(state_json))
      );
    `);
  }

  read(deliveryId: string): DeviceEventPeerDeliveryStateV1 | undefined {
    if (!deliveryId || deliveryId.trim() === "") throw new DeviceEventPeerDeliveryError("invalid_state", "delivery id is required");
    const row = this.database.prepare("SELECT state_json FROM device_event_peer_delivery_states WHERE delivery_id=?").get(deliveryId) as Row | undefined;
    if (!row) return undefined;
    const raw = row.state_json;
    if (typeof raw !== "string") throw new DeviceEventPeerDeliveryError("store_conflict", "stored delivery state is not text");
    let value: unknown;
    try { value = JSON.parse(raw) as unknown; }
    catch (error) { throw new DeviceEventPeerDeliveryError("store_conflict", `stored delivery state is invalid JSON: ${error instanceof Error ? error.message : String(error)}`); }
    if (!isDeviceEventPeerDeliveryStateV1(value)) throw new DeviceEventPeerDeliveryError("store_conflict", "stored delivery state is invalid");
    return value;
  }

  write(state: DeviceEventPeerDeliveryStateV1, expectedRevision?: number): DeviceEventPeerDeliveryStateV1 {
    if (!isDeviceEventPeerDeliveryStateV1(state)) throw new DeviceEventPeerDeliveryError("invalid_state", "peer delivery state is invalid");
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const current = this.read(state.deliveryId);
      if (expectedRevision !== undefined && (!current || current.revision !== expectedRevision)) {
        throw new DeviceEventPeerDeliveryError("store_conflict", "peer delivery state revision changed");
      }
      if (current && state.revision !== current.revision + 1) {
        throw new DeviceEventPeerDeliveryError("store_conflict", "peer delivery state revision is stale");
      }
      if (!current && state.revision !== 1) {
        throw new DeviceEventPeerDeliveryError("store_conflict", "peer delivery state must start at revision one");
      }
      this.database.prepare(`
        INSERT INTO device_event_peer_delivery_states(delivery_id,revision,state_json)
        VALUES(?,?,?)
        ON CONFLICT(delivery_id) DO UPDATE SET revision=excluded.revision,state_json=excluded.state_json
      `).run(state.deliveryId, state.revision, JSON.stringify(state));
      this.database.exec("COMMIT;");
      return state;
    } catch (error) {
      this.database.exec("ROLLBACK;");
      if (error instanceof DeviceEventPeerDeliveryError) throw error;
      throw new DeviceEventPeerDeliveryError("store_conflict", error instanceof Error ? error.message : String(error));
    }
  }

  close(): void { this.database.close(); }
}
