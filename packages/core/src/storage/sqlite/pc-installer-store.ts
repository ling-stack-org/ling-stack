import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isPcInstallerRecordV1,
  type PcInstallerRecordV1,
} from "@ling-stack/contracts";

import type { PcInstallerStoreV1 } from "../../device-pc-installer.js";

export interface SqlitePcInstallerStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable journal for owner-scoped PC installer plans and outcomes. */
export class SqlitePcInstallerStore implements PcInstallerStoreV1 {
  readonly database: DatabaseSync;
  readonly #owned: boolean;

  constructor(options: SqlitePcInstallerStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
      this.#owned = false;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
      this.#owned = true;
    }
    this.database.exec("PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS pc_installers (
        installer_id TEXT PRIMARY KEY NOT NULL,
        owner_scope TEXT NOT NULL,
        device_id TEXT NOT NULL,
        state TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL CHECK(json_valid(record_json))
      );
      CREATE INDEX IF NOT EXISTS idx_pc_installers_owner_device
        ON pc_installers(owner_scope, device_id, updated_at, installer_id);
    `);
  }

  read(installerId: string): PcInstallerRecordV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM pc_installers WHERE installer_id=?")
      .get(installerId) as Row | undefined;
    return row ? parseRecord(row.record_json) : undefined;
  }

  list(ownerScope?: string, deviceId?: string): readonly PcInstallerRecordV1[] {
    let rows: Row[];
    if (ownerScope === undefined && deviceId === undefined) {
      rows = this.database.prepare("SELECT record_json FROM pc_installers ORDER BY updated_at, installer_id").all() as Row[];
    } else if (ownerScope !== undefined && deviceId !== undefined) {
      rows = this.database.prepare("SELECT record_json FROM pc_installers WHERE owner_scope=? AND device_id=? ORDER BY updated_at, installer_id")
        .all(ownerScope, deviceId) as Row[];
    } else if (ownerScope !== undefined) {
      rows = this.database.prepare("SELECT record_json FROM pc_installers WHERE owner_scope=? ORDER BY updated_at, installer_id")
        .all(ownerScope) as Row[];
    } else {
      rows = this.database.prepare("SELECT record_json FROM pc_installers WHERE device_id=? ORDER BY updated_at, installer_id")
        .all(deviceId!) as Row[];
    }
    return rows.map(row => parseRecord(row.record_json));
  }

  write(record: PcInstallerRecordV1): void {
    if (!isPcInstallerRecordV1(record)) throw new Error("Invalid PC installer record");
    this.database.prepare(`
      INSERT INTO pc_installers(installer_id,owner_scope,device_id,state,updated_at,record_json)
      VALUES(?,?,?,?,?,?)
      ON CONFLICT(installer_id) DO UPDATE SET
        owner_scope=excluded.owner_scope,
        device_id=excluded.device_id,
        state=excluded.state,
        updated_at=excluded.updated_at,
        record_json=excluded.record_json
    `).run(
      record.installerId,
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
    if (this.#owned) this.database.close();
  }
}

function parseRecord(raw: SQLOutputValue): PcInstallerRecordV1 {
  if (typeof raw !== "string") throw new Error("Stored PC installer record is not text");
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error("Stored PC installer record is invalid JSON", { cause: error });
  }
  if (!isPcInstallerRecordV1(value)) throw new Error("Stored PC installer record is invalid");
  return structuredClone(value);
}
