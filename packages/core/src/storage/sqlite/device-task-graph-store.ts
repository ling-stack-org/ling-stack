import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceTaskGraphDispatchReceiptV1,
  type DeviceTaskGraphDispatchReceiptV1,
  isDeviceTaskGraphNodeV1,
  isDeviceTaskGraphV1,
  type DeviceTaskGraphNodeV1,
} from "@ling-stack/contracts";
import {
  DeviceTaskGraphError,
  DeviceTaskGraphManager,
  type DeviceTaskGraphLeaseV1,
  type DeviceTaskGraphRecordV1,
} from "../../device-task-graph.js";

import { DeviceTaskGraphDispatchJournal } from "../../device-task-graph-runtime.js";

export interface SqliteDeviceTaskGraphStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export interface VersionedDeviceTaskGraphRecordV1 {
  readonly record: DeviceTaskGraphRecordV1;
  readonly revision: number;
}

export type DeviceTaskGraphStoreErrorCode = "invalid_record" | "not_found" | "revision_conflict";

export class DeviceTaskGraphStoreError extends Error {
  constructor(readonly code: DeviceTaskGraphStoreErrorCode, message: string) {
    super(message);
    this.name = "DeviceTaskGraphStoreError";
  }
}

type Row = Record<string, SQLOutputValue>;

export class SqliteDeviceTaskGraphStore {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceTaskGraphStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_task_graphs (
        graph_id TEXT PRIMARY KEY NOT NULL,
        revision INTEGER NOT NULL,
        status TEXT NOT NULL,
        coordinating_host_id TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_task_graph_dispatch_receipts (
        action_id TEXT PRIMARY KEY NOT NULL,
        status TEXT NOT NULL,
        receipt_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_task_graphs_host_status
        ON device_task_graphs(coordinating_host_id, status, graph_id);
    `);
  }

  get(graphId: string): DeviceTaskGraphRecordV1 | undefined {
    return this.getVersioned(graphId)?.record;
  }

  getVersioned(graphId: string): VersionedDeviceTaskGraphRecordV1 | undefined {
    const row = this.database.prepare("SELECT revision,record_json FROM device_task_graphs WHERE graph_id=?")
      .get(graphId) as Row | undefined;
    if (!row) return undefined;
    return { revision: readInteger(row, "revision"), record: parseRecord(row.record_json) };
  }

  list(): readonly VersionedDeviceTaskGraphRecordV1[] {
    return (this.database.prepare("SELECT revision,record_json FROM device_task_graphs ORDER BY graph_id").all() as Row[])
      .map(row => ({ revision: readInteger(row, "revision"), record: parseRecord(row.record_json) }));
  }

  save(record: DeviceTaskGraphRecordV1, expectedRevision?: number | null): VersionedDeviceTaskGraphRecordV1 {
    assertRecord(record);
    const current = this.getVersioned(record.graph.id);
    if (expectedRevision !== undefined && (current?.revision ?? null) !== expectedRevision) {
      throw new DeviceTaskGraphStoreError("revision_conflict", `Graph revision is stale: ${record.graph.id}`);
    }
    if (current) {
      const revision = current.revision + 1;
      const result = this.database.prepare(`
        UPDATE device_task_graphs
        SET revision=?, status=?, coordinating_host_id=?, updated_at=?, record_json=?
        WHERE graph_id=? AND revision=?
      `).run(
        revision,
        record.graph.status,
        record.graph.coordinatingHostId,
        record.graph.updatedAt,
        JSON.stringify(record),
        record.graph.id,
        current.revision,
      );
      if (Number(result.changes) !== 1) {
        throw new DeviceTaskGraphStoreError("revision_conflict", `Graph revision is stale: ${record.graph.id}`);
      }
      return { record, revision };
    }
    const inserted = this.database.prepare(`
      INSERT INTO device_task_graphs(graph_id,revision,status,coordinating_host_id,updated_at,record_json)
      VALUES(?,?,?,?,?,?) ON CONFLICT(graph_id) DO NOTHING
    `).run(
      record.graph.id,
      1,
      record.graph.status,
      record.graph.coordinatingHostId,
      record.graph.updatedAt,
      JSON.stringify(record),
    );
    if (Number(inserted.changes) !== 1) throw new DeviceTaskGraphStoreError("revision_conflict", `Graph already exists: ${record.graph.id}`);
    return { record, revision: 1 };
  }

  remove(graphId: string, expectedRevision?: number): void {
    const current = this.getVersioned(graphId);
    if (!current) {
      if (expectedRevision !== undefined) throw new DeviceTaskGraphStoreError("revision_conflict", `Graph does not exist: ${graphId}`);
      throw new DeviceTaskGraphStoreError("not_found", `Graph not found: ${graphId}`);
    }
    if (expectedRevision !== undefined && expectedRevision !== current.revision) {
      throw new DeviceTaskGraphStoreError("revision_conflict", `Graph revision is stale: ${graphId}`);
    }
    const result = this.database.prepare("DELETE FROM device_task_graphs WHERE graph_id=? AND revision=?")
      .run(graphId, current.revision);
    if (Number(result.changes) !== 1) throw new DeviceTaskGraphStoreError("revision_conflict", `Graph revision is stale: ${graphId}`);
  }

  close(): void {
    this.database.close();
  }
}

export interface DurableDeviceTaskGraphManagerOptions {
  readonly store: SqliteDeviceTaskGraphStore;
  readonly now?: () => string;
  readonly leaseDurationMs?: number;
}

/**
 * Rehydrates one graph per operation and commits owner lease transitions with CAS.
 * Cross-runtime dispatch remains outside this boundary; the durable record is the
 * authority that a coordinator can hand to the owning runtime.
 */
export class DurableDeviceTaskGraphManager {
  readonly store: SqliteDeviceTaskGraphStore;
  readonly dispatchJournal: DeviceTaskGraphDispatchJournal;
  readonly now: () => string;
  readonly leaseDurationMs: number | undefined;

  constructor(options: DurableDeviceTaskGraphManagerOptions) {
    this.store = options.store;
    const db = this.store.database;
    this.dispatchJournal = new DeviceTaskGraphDispatchJournal({
      get: actionId => {
        const row = db.prepare("SELECT receipt_json FROM device_task_graph_dispatch_receipts WHERE action_id=?").get(actionId);
        return row && readReceipt(row);
      },
      list: () => db.prepare("SELECT receipt_json FROM device_task_graph_dispatch_receipts ORDER BY action_id").all().map(readReceipt),
      insert: receipt => db.prepare(`
        INSERT INTO device_task_graph_dispatch_receipts(action_id,status,receipt_json) VALUES(?,?,?)
        ON CONFLICT(action_id) DO NOTHING
      `).run(receipt.actionId, receipt.status, JSON.stringify(receipt)).changes === 1,
      replace: (receipt, expected) => db.prepare(`
        UPDATE device_task_graph_dispatch_receipts SET status=?,receipt_json=? WHERE action_id=? AND receipt_json=?
      `).run(receipt.status, JSON.stringify(receipt), receipt.actionId, JSON.stringify(expected)).changes === 1,
    });
    this.now = options.now ?? (() => new Date().toISOString());
    this.leaseDurationMs = options.leaseDurationMs;
  }

  create(graph: Parameters<DeviceTaskGraphManager["create"]>[0], nodes: readonly DeviceTaskGraphNodeV1[]): DeviceTaskGraphRecordV1 {
    const manager = this.manager();
    const record = manager.create(graph, nodes);
    return this.store.save(record, null).record;
  }

  get(graphId: string): DeviceTaskGraphRecordV1 {
    return this.requireVersioned(graphId).record;
  }

  ready(graphId: string): readonly DeviceTaskGraphNodeV1[] {
    const { manager, versioned } = this.hydrate(graphId);
    const before = JSON.stringify(manager.get(graphId));
    const ready = manager.ready(graphId);
    const after = manager.get(graphId);
    if (JSON.stringify(after) !== before) this.store.save(after, versioned.revision);
    return ready;
  }

  acquire(...args: Parameters<DeviceTaskGraphManager["acquire"]>): DeviceTaskGraphLeaseV1 {
    const { manager, versioned } = this.hydrate(args[0]);
    const lease = manager.acquire(...args);
    this.store.save(manager.get(args[0]), versioned.revision);
    return lease;
  }

  complete(...args: Parameters<DeviceTaskGraphManager["complete"]>): DeviceTaskGraphRecordV1 {
    const { manager, versioned } = this.hydrate(args[0]);
    return this.store.save(manager.complete(...args), versioned.revision).record;
  }

  reconcileUnknown(...args: Parameters<DeviceTaskGraphManager["reconcileUnknown"]>): DeviceTaskGraphRecordV1 {
    const { manager, versioned } = this.hydrate(args[0]);
    return this.store.save(manager.reconcileUnknown(...args), versioned.revision).record;
  }

  retryUnknown(...args: Parameters<DeviceTaskGraphManager["retryUnknown"]>): DeviceTaskGraphRecordV1 {
    const { manager, versioned } = this.hydrate(args[0]);
    return this.store.save(manager.retryUnknown(...args), versioned.revision).record;
  }

  cancel(...args: Parameters<DeviceTaskGraphManager["cancel"]>): DeviceTaskGraphRecordV1 {
    const { manager, versioned } = this.hydrate(args[0]);
    return this.store.save(manager.cancel(...args), versioned.revision).record;
  }

  assertTarget(...args: Parameters<DeviceTaskGraphManager["assertTarget"]>): DeviceTaskGraphNodeV1 {
    const manager = this.manager();
    manager.restore(this.get(args[0]));
    return manager.assertTarget(...args);
  }

  result(graphId: string) {
    const { manager, versioned } = this.hydrate(graphId);
    const before = JSON.stringify(manager.get(graphId));
    const result = manager.result(graphId);
    const after = manager.get(graphId);
    if (JSON.stringify(after) !== before) this.store.save(after, versioned.revision);
    return result;
  }

  recoverExpired(): readonly DeviceTaskGraphRecordV1[] {
    const recovered: DeviceTaskGraphRecordV1[] = [];
    const now = Date.parse(this.now());
    for (const versioned of this.store.list()) {
      if (!versioned.record.leases.some(lease => Date.parse(lease.expiresAt) <= now)) continue;
      const manager = this.manager();
      manager.restore(versioned.record);
      const before = JSON.stringify(manager.get(versioned.record.graph.id));
      manager.ready(versioned.record.graph.id);
      const after = manager.get(versioned.record.graph.id);
      if (JSON.stringify(after) === before) continue;
      recovered.push(this.store.save(after, versioned.revision).record);
    }
    return recovered;
  }

  private manager(): DeviceTaskGraphManager {
    return new DeviceTaskGraphManager({ now: this.now, leaseDurationMs: this.leaseDurationMs });
  }

  private hydrate(graphId: string): { manager: DeviceTaskGraphManager; versioned: VersionedDeviceTaskGraphRecordV1 } {
    const versioned = this.requireVersioned(graphId);
    const manager = this.manager();
    manager.restore(versioned.record);
    return { manager, versioned };
  }

  private requireVersioned(graphId: string): VersionedDeviceTaskGraphRecordV1 {
    const value = this.store.getVersioned(graphId);
    if (!value) throw new DeviceTaskGraphStoreError("not_found", `Graph not found: ${graphId}`);
    return value;
  }
}

function assertRecord(record: DeviceTaskGraphRecordV1): void {
  if (!isDeviceTaskGraphV1(record.graph)
    || record.nodes.length !== record.graph.nodeIds.length
    || new Set(record.nodes.map(node => node.id)).size !== record.nodes.length
    || record.nodes.some(node => !isDeviceTaskGraphNodeV1(node) || !record.graph.nodeIds.includes(node.id))
    || record.leases.some(lease => !isLease(lease))) {
    throw new DeviceTaskGraphStoreError("invalid_record", "stored graph record is invalid");
  }
  try {
    const manager = new DeviceTaskGraphManager();
    manager.restore(record);
  } catch (error) {
    if (error instanceof DeviceTaskGraphError) {
      throw new DeviceTaskGraphStoreError("invalid_record", error.message);
    }
    throw error;
  }
}

function parseRecord(raw: SQLOutputValue): DeviceTaskGraphRecordV1 {
  if (typeof raw !== "string") throw new DeviceTaskGraphStoreError("invalid_record", "stored graph record is not JSON");
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new DeviceTaskGraphStoreError("invalid_record", "stored graph record contains invalid JSON");
  }
  assertRecord(value as DeviceTaskGraphRecordV1);
  return value as DeviceTaskGraphRecordV1;
}

function isLease(value: DeviceTaskGraphLeaseV1): boolean {
  return Boolean(value)
    && typeof value.graphId === "string"
    && typeof value.nodeId === "string"
    && typeof value.ownerKind === "string"
    && typeof value.ownerId === "string"
    && typeof value.leaseId === "string"
    && typeof value.attemptId === "string"
    && typeof value.expiresAt === "string"
    && !Number.isNaN(Date.parse(value.expiresAt));
}

function readReceipt(row: Row): DeviceTaskGraphDispatchReceiptV1 {
  const parsed: unknown = typeof row.receipt_json === "string" ? JSON.parse(row.receipt_json) : undefined;
  if (!isDeviceTaskGraphDispatchReceiptV1(parsed)) throw new DeviceTaskGraphStoreError("invalid_record", "stored dispatch receipt is invalid");
  return parsed;
}

function readInteger(row: Row, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new DeviceTaskGraphStoreError("invalid_record", `SQLite column ${key} is not an integer`);
  }
  return value;
}
