import { mkdirSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isPcMobileCollaborationV1,
  isPcMobileCollaborationMessageV1,
  type PcMobileCollaborationMessageV1,
  type PcMobileCollaborationV1,
} from "@ling-stack/contracts";

export interface SqlitePcMobileCollaborationStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export interface VersionedPcMobileCollaborationV1 {
  readonly record: PcMobileCollaborationV1;
  readonly revision: number;
}

export type PcMobileCollaborationStoreErrorCode = "invalid_record" | "not_found" | "revision_conflict";

export class PcMobileCollaborationStoreError extends Error {
  constructor(readonly code: PcMobileCollaborationStoreErrorCode, message: string) {
    super(message);
    this.name = "PcMobileCollaborationStoreError";
  }
}

type Row = Record<string, SQLOutputValue>;

export class SqlitePcMobileCollaborationStore {
  readonly database: DatabaseSync;

  constructor(options: SqlitePcMobileCollaborationStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS pc_mobile_collaborations (
        collaboration_id TEXT PRIMARY KEY NOT NULL,
        revision INTEGER NOT NULL,
        state TEXT NOT NULL,
        mobile_owner_id TEXT NOT NULL,
        target_device_id TEXT NOT NULL,
        last_mobile_revision INTEGER NOT NULL,
        last_pc_sequence INTEGER NOT NULL,
        last_mobile_sequence INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pc_mobile_collaboration_messages (
        collaboration_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY(collaboration_id, message_id),
        FOREIGN KEY(collaboration_id) REFERENCES pc_mobile_collaborations(collaboration_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS pc_mobile_applied_messages (
        collaboration_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        message_json TEXT NOT NULL CHECK(json_valid(message_json)),
        PRIMARY KEY(collaboration_id, message_id),
        FOREIGN KEY(collaboration_id, message_id) REFERENCES pc_mobile_collaboration_messages(collaboration_id, message_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_pc_mobile_collaboration_messages_sequence
        ON pc_mobile_collaboration_messages(collaboration_id, sequence);
    `);
    const columns = this.database.prepare("PRAGMA table_info(pc_mobile_collaborations)").all() as Row[];
    if (!columns.some(column => column.name === "last_mobile_sequence")) {
      this.database.exec("ALTER TABLE pc_mobile_collaborations ADD COLUMN last_mobile_sequence INTEGER NOT NULL DEFAULT 0");
    }
  }

  get(collaborationId: string): PcMobileCollaborationV1 | undefined {
    return this.getVersioned(collaborationId)?.record;
  }

  getVersioned(collaborationId: string): VersionedPcMobileCollaborationV1 | undefined {
    const row = this.database.prepare("SELECT revision,record_json FROM pc_mobile_collaborations WHERE collaboration_id=?")
      .get(collaborationId) as Row | undefined;
    return row ? { revision: readInteger(row, "revision"), record: parseCollaboration(row.record_json) } : undefined;
  }

  list(): readonly VersionedPcMobileCollaborationV1[] {
    return (this.database.prepare("SELECT revision,record_json FROM pc_mobile_collaborations ORDER BY collaboration_id").all() as Row[])
      .map(row => ({ revision: readInteger(row, "revision"), record: parseCollaboration(row.record_json) }));
  }

  save(record: PcMobileCollaborationV1, expectedRevision?: number): VersionedPcMobileCollaborationV1 {
    assertCollaboration(record);
    const current = this.getVersioned(record.collaborationId);
    if (expectedRevision !== undefined && (!current || current.revision !== expectedRevision)) {
      throw new PcMobileCollaborationStoreError("revision_conflict", `Collaboration revision is stale: ${record.collaborationId}`);
    }
    if (current) {
      const revision = current.revision + 1;
      const result = this.database.prepare(`
        UPDATE pc_mobile_collaborations
        SET revision=?, state=?, mobile_owner_id=?, target_device_id=?, last_mobile_revision=?, last_pc_sequence=?, last_mobile_sequence=?, updated_at=?, record_json=?
        WHERE collaboration_id=? AND revision=?
      `).run(revision, record.state, record.mobileId, record.task.targetDeviceId, record.lastMobileRevision, record.lastPcSequence, record.lastMobileSequence ?? 0, record.updatedAt, JSON.stringify(record), record.collaborationId, current.revision);
      if (Number(result.changes) !== 1) throw new PcMobileCollaborationStoreError("revision_conflict", `Collaboration revision is stale: ${record.collaborationId}`);
      return { record, revision };
    }
    if (expectedRevision !== undefined) throw new PcMobileCollaborationStoreError("revision_conflict", `Collaboration does not exist: ${record.collaborationId}`);
    this.database.prepare(`
      INSERT INTO pc_mobile_collaborations(collaboration_id,revision,state,mobile_owner_id,target_device_id,last_mobile_revision,last_pc_sequence,last_mobile_sequence,updated_at,record_json)
      VALUES(?,?,?,?,?,?,?,?,?,?)
    `).run(record.collaborationId, 1, record.state, record.mobileId, record.task.targetDeviceId, record.lastMobileRevision, record.lastPcSequence, record.lastMobileSequence ?? 0, record.updatedAt, JSON.stringify(record));
    return { record, revision: 1 };
  }

  readAppliedMessage(collaborationId: string, messageId: string): PcMobileCollaborationMessageV1 | undefined {
    const row = this.database.prepare("SELECT message_json FROM pc_mobile_applied_messages WHERE collaboration_id=? AND message_id=?")
      .get(collaborationId, messageId);
    if (!row) return undefined;
    const value: unknown = JSON.parse(String(row.message_json));
    if (!isPcMobileCollaborationMessageV1(value)) throw new PcMobileCollaborationStoreError("invalid_record", "Stored collaboration message is invalid");
    return value;
  }

  saveAppliedMessage(record: PcMobileCollaborationV1, message: PcMobileCollaborationMessageV1, expectedRevision?: number): VersionedPcMobileCollaborationV1 {
    const expectedSequence = message.senderId === record.mobileId ? (record.lastMobileSequence ?? 0) : record.lastPcSequence;
    if (!isPcMobileCollaborationMessageV1(message) || message.collaborationId !== record.collaborationId || message.sequence !== expectedSequence) {
      throw new PcMobileCollaborationStoreError("invalid_record", "Applied message does not match the collaboration state");
    }
    this.database.exec("SAVEPOINT apply_pc_mobile_message");
    try {
      const previous = this.readAppliedMessage(message.collaborationId, message.messageId);
      if (previous) {
        if (!isDeepStrictEqual(previous, message)) throw new PcMobileCollaborationStoreError("revision_conflict", "Message ID is bound to another message");
        const saved = this.getVersioned(record.collaborationId)!;
        this.database.exec("RELEASE apply_pc_mobile_message");
        return saved;
      }
      const saved = this.save(record, expectedRevision);
      this.recordMessage(record.collaborationId, message.messageId, message.sequence, message.createdAt);
      this.database.prepare("INSERT INTO pc_mobile_applied_messages(collaboration_id,message_id,message_json) VALUES(?,?,?)")
        .run(record.collaborationId, message.messageId, JSON.stringify(message));
      this.database.exec("RELEASE apply_pc_mobile_message");
      return saved;
    } catch (error) {
      this.database.exec("ROLLBACK TO apply_pc_mobile_message; RELEASE apply_pc_mobile_message");
      throw error;
    }
  }

  recordMessage(collaborationId: string, messageId: string, sequence: number, createdAt: string): boolean {
    if (!this.get(collaborationId)) throw new PcMobileCollaborationStoreError("not_found", `Collaboration does not exist: ${collaborationId}`);
    const result = this.database.prepare(`
      INSERT INTO pc_mobile_collaboration_messages(collaboration_id,message_id,sequence,created_at)
      VALUES(?,?,?,?) ON CONFLICT(collaboration_id,message_id) DO NOTHING
    `).run(collaborationId, messageId, sequence, createdAt);
    return Number(result.changes) === 1;
  }

  hasMessage(collaborationId: string, messageId: string): boolean {
    return Boolean(this.database.prepare("SELECT 1 FROM pc_mobile_collaboration_messages WHERE collaboration_id=? AND message_id=?")
      .get(collaborationId, messageId));
  }

  close(): void {
    this.database.close();
  }
}

function assertCollaboration(value: unknown): asserts value is PcMobileCollaborationV1 {
  if (!isPcMobileCollaborationV1(value)) throw new PcMobileCollaborationStoreError("invalid_record", "PC-Mobile collaboration is invalid");
}

function parseCollaboration(raw: SQLOutputValue): PcMobileCollaborationV1 {
  if (typeof raw !== "string") throw new PcMobileCollaborationStoreError("invalid_record", "Stored collaboration is not JSON");
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new PcMobileCollaborationStoreError("invalid_record", "Stored collaboration contains invalid JSON");
  }
  assertCollaboration(value);
  return value;
}

function readInteger(row: Row, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new PcMobileCollaborationStoreError("invalid_record", `SQLite column ${key} is not an integer`);
  return value;
}
