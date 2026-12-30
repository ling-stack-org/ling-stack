import { createHash, randomUUID } from "node:crypto";
import {
  PcMobileCollaborationManager, SqlitePcMobileCollaborationStore, SqlitePcMobileSignedTransportStore,
} from "@ling-stack/core";
import type { PcMobileCollaborationV1, PcMobileTaskBindingV1 } from "@ling-stack/contracts";
import { matchesOwnerReceiptSelectionV1, validateReceiptSharingConfiguration } from "@ling-stack/remote-protocol";

export type OwnerReceiptServerSelection = ReturnType<typeof validateReceiptSharingConfiguration>;

interface Request {
  readonly status: "pending" | "approved" | "denied";
  readonly collaborationId: string;
  readonly generation: number;
  readonly task: PcMobileTaskBindingV1;
  readonly createdAt: string;
}

interface RequestRow { generation: number; status: Request["status"]; collaboration_id: string; task_json: string; created_at: string }

function parseRow(row: RequestRow): Request {
  return { generation: row.generation, status: row.status, collaborationId: row.collaboration_id, task: JSON.parse(row.task_json), createdAt: row.created_at };
}

export class OwnerReceiptStore {
  readonly records: SqlitePcMobileCollaborationStore;
  readonly transport: SqlitePcMobileSignedTransportStore;
  readonly collaboration: PcMobileCollaborationManager;

  constructor(databasePath: string) {
    this.records = new SqlitePcMobileCollaborationStore({ databasePath });
    const database = this.records.database;
    this.transport = new SqlitePcMobileSignedTransportStore({ database });
    this.collaboration = new PcMobileCollaborationManager({ persistence: this.records });
    database.exec(`
      CREATE TABLE IF NOT EXISTS owner_receipt_servers (
        scope TEXT PRIMARY KEY, selection_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS owner_receipt_grants (
        scope TEXT NOT NULL, task_id TEXT NOT NULL, collaboration_id TEXT UNIQUE NOT NULL,
        task_json TEXT NOT NULL, created_at TEXT NOT NULL,
        generation INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'denied')),
        PRIMARY KEY(scope, task_id)
      );
    `);
    database.exec("BEGIN IMMEDIATE");
    try {
      const columns = database.prepare("PRAGMA table_info(owner_receipt_grants)").all();
      if (!columns.some(column => column.name === "generation")) {
        database.exec("ALTER TABLE owner_receipt_grants ADD COLUMN generation INTEGER NOT NULL DEFAULT 0");
      }
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }

  selection(scope: string): OwnerReceiptServerSelection | undefined {
    const row = this.records.database.prepare("SELECT selection_json FROM owner_receipt_servers WHERE scope=?").get(scope);
    return row && validateReceiptSharingConfiguration(JSON.parse(String(row.selection_json)));
  }

  select(scope: string, selection: OwnerReceiptServerSelection): boolean {
    const database = this.records.database;
    const json = JSON.stringify(selection);
    const previous = this.selection(scope);
    if (previous && JSON.stringify(previous) === json) return false;
    database.exec("BEGIN IMMEDIATE");
    try {
      database.prepare("INSERT INTO owner_receipt_servers VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET selection_json=excluded.selection_json").run(scope, json);
      database.prepare("UPDATE owner_receipt_grants SET status='pending',generation=generation+1 WHERE scope=? AND status='approved'").run(scope);
      if (previous && previous.pcEnrollment.peerId !== selection.pcEnrollment.peerId) {
        // A signed envelope addressed to another PC cannot be forwarded into a new collaboration.
        const rotate = database.prepare("UPDATE owner_receipt_grants SET collaboration_id=? WHERE scope=? AND collaboration_id=?");
        for (const request of this.list(scope)) {
          if (this.records.get(request.collaborationId)) {
            rotate.run("receipt_" + randomUUID(), scope, request.collaborationId);
          }
        }
      }
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
    return true;
  }

  request(scope: string, task: PcMobileTaskBindingV1, now: string): Request {
    const database = this.records.database;
    const id = "receipt_" + createHash("sha256").update(JSON.stringify([scope, task.taskId])).digest("base64url");
    database.prepare(`INSERT INTO owner_receipt_grants(scope,task_id,collaboration_id,task_json,created_at,status)
      VALUES(?,?,?,?,?,'pending') ON CONFLICT(scope,task_id) DO NOTHING`).run(scope, task.taskId, id, JSON.stringify(task), now);
    const row = database.prepare("SELECT * FROM owner_receipt_grants WHERE scope=? AND task_id=?").get(scope, task.taskId);
    const request = parseRow(row as unknown as RequestRow);
    if (!matchesOwnerReceiptSelectionV1(request.task, task)) {
      throw new Error("Receipt task identity, target or journal revision differs from the original request");
    }
    return request;
  }

  list(scope: string): Request[] {
    const rows = this.records.database.prepare("SELECT * FROM owner_receipt_grants WHERE scope=? ORDER BY created_at, task_id").all(scope);
    return (rows as unknown as RequestRow[]).map(parseRow);
  }

  find(scope: string, id: string): Request | undefined {
    const row = this.records.database.prepare("SELECT * FROM owner_receipt_grants WHERE scope=? AND collaboration_id=?").get(scope, id);
    return row && parseRow(row as unknown as RequestRow);
  }

  decide(scope: string, id: string, approve: boolean, now: string): void {
    const request = this.find(scope, id);
    if (!request) throw new Error("Unknown receipt sharing request for this pairing");
    if (approve) {
      const config = this.selection(scope);
      if (!config || config.mobileEnrollment.peerId !== request.task.mobileOwnerId) throw new Error("Select a Ling Server enrollment for this Mobile owner first");
      const existing = this.records.get(id);
      if (existing && existing.pcId !== config.pcEnrollment.peerId) throw new Error("Receipt collaboration is bound to a different enrolled PC");
      if (!existing) this.collaboration.create(id, config.pcEnrollment.peerId, request.task.mobileOwnerId, request.task, now);
    }
    this.records.database.prepare("UPDATE owner_receipt_grants SET status=?,generation=generation+1 WHERE scope=? AND collaboration_id=? AND status<>?")
      .run(approve ? "approved" : "denied", scope, id, approve ? "approved" : "denied");
  }

  projection(request: Request, pcId: string): PcMobileCollaborationV1 {
    return this.records.get(request.collaborationId) ?? {
      schemaVersion: "1.0", state: "offered", collaborationId: request.collaborationId, pcId,
      mobileId: request.task.mobileOwnerId, task: request.task, updatedAt: request.createdAt,
      lastMobileRevision: request.task.mobileJournalRevision, lastPcSequence: 0,
    };
  }

  close(): void { this.records.close(); }
}
