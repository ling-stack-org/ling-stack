import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeveloperDeviceSessionV1,
  type DeveloperDeviceSessionV1,
} from "@ling-stack/contracts";

export interface SqliteDeveloperDeviceSessionStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export interface VersionedDeveloperDeviceSessionV1 {
  readonly record: DeveloperDeviceSessionV1;
  readonly revision: number;
}

export type DeveloperDeviceSessionStoreErrorCode = "invalid_record" | "not_found" | "revision_conflict";

export class DeveloperDeviceSessionStoreError extends Error {
  constructor(readonly code: DeveloperDeviceSessionStoreErrorCode, message: string) {
    super(message);
    this.name = "DeveloperDeviceSessionStoreError";
  }
}

type Row = Record<string, SQLOutputValue>;

export class SqliteDeveloperDeviceSessionStore {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeveloperDeviceSessionStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS developer_device_sessions (
        session_id TEXT PRIMARY KEY NOT NULL,
        revision INTEGER NOT NULL,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        state TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        session_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_developer_device_sessions_owner
        ON developer_device_sessions(owner_id, workspace_id, session_id);
    `);
  }

  get(sessionId: string): DeveloperDeviceSessionV1 | undefined {
    return this.getVersioned(sessionId)?.record;
  }

  getVersioned(sessionId: string): VersionedDeveloperDeviceSessionV1 | undefined {
    const row = this.database.prepare("SELECT revision,session_json FROM developer_device_sessions WHERE session_id=?")
      .get(sessionId) as Row | undefined;
    return row ? { revision: readInteger(row, "revision"), record: parseSession(row.session_json) } : undefined;
  }

  list(): readonly VersionedDeveloperDeviceSessionV1[] {
    return (this.database.prepare("SELECT revision,session_json FROM developer_device_sessions ORDER BY session_id").all() as Row[])
      .map(row => ({ revision: readInteger(row, "revision"), record: parseSession(row.session_json) }));
  }

  save(record: DeveloperDeviceSessionV1, expectedRevision?: number): VersionedDeveloperDeviceSessionV1 {
    assertSession(record);
    const current = this.getVersioned(record.sessionId);
    if (expectedRevision !== undefined && (!current || current.revision !== expectedRevision)) {
      throw new DeveloperDeviceSessionStoreError("revision_conflict", `Session revision is stale: ${record.sessionId}`);
    }
    if (current) {
      const revision = current.revision + 1;
      const result = this.database.prepare(`
        UPDATE developer_device_sessions
        SET revision=?, owner_id=?, workspace_id=?, state=?, updated_at=?, session_json=?
        WHERE session_id=? AND revision=?
      `).run(revision, record.ownerId, record.workspaceId, record.state, record.updatedAt, JSON.stringify(record), record.sessionId, current.revision);
      if (Number(result.changes) !== 1) throw new DeveloperDeviceSessionStoreError("revision_conflict", `Session revision is stale: ${record.sessionId}`);
      return { record, revision };
    }
    if (expectedRevision !== undefined) throw new DeveloperDeviceSessionStoreError("revision_conflict", `Session does not exist: ${record.sessionId}`);
    this.database.prepare(`
      INSERT INTO developer_device_sessions(session_id,revision,owner_id,workspace_id,state,updated_at,session_json)
      VALUES(?,?,?,?,?,?,?)
    `).run(record.sessionId, 1, record.ownerId, record.workspaceId, record.state, record.updatedAt, JSON.stringify(record));
    return { record, revision: 1 };
  }

  recoverInFlight(now: string): readonly DeveloperDeviceSessionV1[] {
    const recovered: DeveloperDeviceSessionV1[] = [];
    for (const versioned of this.list()) {
      const jobs = versioned.record.jobs.map(job => job.state === "running" || job.state === "queued"
        ? { ...job, state: "unknown" as const, finishedAt: now, errorCode: "unknown_outcome" as const }
        : job);
      if (jobs.every((job, index) => job === versioned.record.jobs[index])) continue;
      const record: DeveloperDeviceSessionV1 = {
        ...versioned.record,
        state: versioned.record.state === "revoked" || versioned.record.state === "suspended"
          ? versioned.record.state
          : "reconnecting",
        jobs,
        updatedAt: now,
        lastReconciledAt: now,
      };
      recovered.push(this.save(record, versioned.revision).record);
    }
    return recovered;
  }

  close(): void {
    this.database.close();
  }
}

function assertSession(value: unknown): asserts value is DeveloperDeviceSessionV1 {
  if (!isDeveloperDeviceSessionV1(value)) throw new DeveloperDeviceSessionStoreError("invalid_record", "Developer device session is invalid");
}

function parseSession(raw: SQLOutputValue): DeveloperDeviceSessionV1 {
  if (typeof raw !== "string") throw new DeveloperDeviceSessionStoreError("invalid_record", "Stored developer session is not JSON");
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new DeveloperDeviceSessionStoreError("invalid_record", "Stored developer session contains invalid JSON");
  }
  assertSession(value);
  return value;
}

function readInteger(row: Row, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new DeveloperDeviceSessionStoreError("invalid_record", `SQLite column ${key} is not an integer`);
  return value;
}
