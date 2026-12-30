import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isMobileDeviceExecutionRecordV1,
  type MobileDeviceExecutionRecordV1,
} from "@ling-stack/contracts";

import type { MobileDeviceExecutionJournal } from "../../mobile-device-execution.js";

export interface SqliteMobileDeviceExecutionJournalOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export class MobileDeviceExecutionJournalError extends Error {
  constructor(
    readonly code: "invalid_record" | "invalid_storage",
    message: string,
  ) {
    super(message);
    this.name = "MobileDeviceExecutionJournalError";
  }
}

type Row = Record<string, SQLOutputValue>;

export class SqliteMobileDeviceExecutionJournal implements MobileDeviceExecutionJournal {
  readonly database: DatabaseSync;

  constructor(options: SqliteMobileDeviceExecutionJournalOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS mobile_device_execution_journal (
        task_id TEXT PRIMARY KEY NOT NULL,
        owner_id TEXT NOT NULL,
        target_device_id TEXT NOT NULL,
        task_status TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_mobile_device_execution_owner
        ON mobile_device_execution_journal(owner_id, updated_at, task_id);
    `);
  }

  read(taskId: string): MobileDeviceExecutionRecordV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM mobile_device_execution_journal WHERE task_id=?")
      .get(taskId) as Row | undefined;
    return row ? parseRecord(row.record_json) : undefined;
  }

  list(ownerId?: string): readonly MobileDeviceExecutionRecordV1[] {
    const rows = ownerId === undefined
      ? this.database.prepare("SELECT record_json FROM mobile_device_execution_journal ORDER BY updated_at, task_id").all() as Row[]
      : this.database.prepare("SELECT record_json FROM mobile_device_execution_journal WHERE owner_id=? ORDER BY updated_at, task_id").all(ownerId) as Row[];
    return rows.map(row => parseRecord(row.record_json));
  }

  write(record: MobileDeviceExecutionRecordV1): void {
    if (!isMobileDeviceExecutionRecordV1(record)) {
      throw new MobileDeviceExecutionJournalError("invalid_record", "mobile execution record is invalid");
    }
    this.database.prepare(`
      INSERT INTO mobile_device_execution_journal(
        task_id, owner_id, target_device_id, task_status, updated_at, record_json
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(task_id) DO UPDATE SET
        owner_id=excluded.owner_id,
        target_device_id=excluded.target_device_id,
        task_status=excluded.task_status,
        updated_at=excluded.updated_at,
        record_json=excluded.record_json
    `).run(
      record.taskId,
      record.ownerId,
      record.targetDeviceId,
      record.taskStatus,
      record.updatedAt,
      JSON.stringify(record),
    );
  }

  close(): void {
    this.database.close();
  }
}

function parseRecord(raw: SQLOutputValue): MobileDeviceExecutionRecordV1 {
  if (typeof raw !== "string") {
    throw new MobileDeviceExecutionJournalError("invalid_storage", "stored mobile execution record is not JSON");
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new MobileDeviceExecutionJournalError("invalid_storage", "stored mobile execution record contains invalid JSON");
  }
  if (!isMobileDeviceExecutionRecordV1(value)) {
    throw new MobileDeviceExecutionJournalError("invalid_storage", "stored mobile execution record is invalid");
  }
  return value;
}
