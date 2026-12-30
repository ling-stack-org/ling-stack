import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceRuntimeUpgradeRecordV1,
  type DeviceRuntimeUpgradeRecordV1,
} from "@ling-stack/contracts";

import type { DeviceRuntimeUpgradeStore } from "../../device-runtime-upgrade.js";

export interface SqliteDeviceRuntimeUpgradeStoreOptions {
  readonly databasePath?: string;
  readonly lifecycleDatabase?: DatabaseSync;
}

export class SqliteDeviceRuntimeUpgradeStore implements DeviceRuntimeUpgradeStore {
  readonly database: DatabaseSync;
  readonly #attached: boolean;

  constructor(options: SqliteDeviceRuntimeUpgradeStoreOptions = {}) {
    const path = options.databasePath ?? ":memory:";
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#attached = options.lifecycleDatabase !== undefined;
    this.database = options.lifecycleDatabase ?? new DatabaseSync(path);
    if (this.#attached) this.database.prepare("ATTACH DATABASE ? AS upgrade_journal").run(path);
    const schema = this.#attached ? "upgrade_journal." : "";
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS ${schema}device_runtime_upgrades (
        upgrade_id TEXT PRIMARY KEY NOT NULL,
        owner_scope TEXT NOT NULL,
        device_id TEXT NOT NULL,
        state TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ${schema}idx_device_runtime_upgrades_owner_device
        ON device_runtime_upgrades(owner_scope, device_id, updated_at);
    `);
  }

  read(upgradeId: string): DeviceRuntimeUpgradeRecordV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM device_runtime_upgrades WHERE upgrade_id=?")
      .get(upgradeId) as Row | undefined;
    return row ? parseRecord(row.record_json) : undefined;
  }

  list(ownerScope?: string, deviceId?: string): readonly DeviceRuntimeUpgradeRecordV1[] {
    let rows: Row[];
    if (ownerScope === undefined && deviceId === undefined) {
      rows = this.database.prepare("SELECT record_json FROM device_runtime_upgrades ORDER BY updated_at, upgrade_id").all() as Row[];
    } else if (ownerScope !== undefined && deviceId !== undefined) {
      rows = this.database.prepare("SELECT record_json FROM device_runtime_upgrades WHERE owner_scope=? AND device_id=? ORDER BY updated_at, upgrade_id").all(ownerScope, deviceId) as Row[];
    } else if (ownerScope !== undefined) {
      rows = this.database.prepare("SELECT record_json FROM device_runtime_upgrades WHERE owner_scope=? ORDER BY updated_at, upgrade_id").all(ownerScope) as Row[];
    } else {
      rows = this.database.prepare("SELECT record_json FROM device_runtime_upgrades WHERE device_id=? ORDER BY updated_at, upgrade_id").all(deviceId!) as Row[];
    }
    return rows.map(row => parseRecord(row.record_json));
  }

  write(record: DeviceRuntimeUpgradeRecordV1): void {
    if (!isDeviceRuntimeUpgradeRecordV1(record)) throw new Error("Invalid device runtime upgrade record");
    this.database.prepare(`
      INSERT INTO device_runtime_upgrades(upgrade_id, owner_scope, device_id, state, updated_at, record_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(upgrade_id) DO UPDATE SET
        owner_scope=excluded.owner_scope,
        device_id=excluded.device_id,
        state=excluded.state,
        updated_at=excluded.updated_at,
        record_json=excluded.record_json
    `).run(
      record.upgradeId,
      record.ownerScope,
      record.deviceId,
      record.state,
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
    if (!this.#attached) this.database.close();
  }
}

type Row = Record<string, SQLOutputValue>;

function parseRecord(raw: SQLOutputValue): DeviceRuntimeUpgradeRecordV1 {
  if (typeof raw !== "string") throw new Error("Stored device runtime upgrade is not JSON");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("Stored device runtime upgrade JSON is invalid"); }
  if (!isDeviceRuntimeUpgradeRecordV1(value)) throw new Error("Stored device runtime upgrade record is invalid");
  return value;
}
