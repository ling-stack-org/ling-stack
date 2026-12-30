import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceTaskGraphReceiptReplicationEnvelopeV1,
  type DeviceTaskGraphReceiptReplicationEnvelopeV1,
} from "@ling-stack/contracts";
import {
  DeviceTaskGraphReceiptReplicationError,
  DeviceTaskGraphReceiptReplicationRuntime,
  type DeviceTaskGraphReceiptReplicationAppendResultV1,
  type DeviceTaskGraphReceiptReplicationScopeV1,
  type DeviceTaskGraphReceiptReplicationStoreV1,
} from "../../device-task-graph-receipt-replication.js";

export interface SqliteDeviceTaskGraphReceiptReplicationStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable peer-scoped graph receipt replication journal. */
export class SqliteDeviceTaskGraphReceiptReplicationStore implements DeviceTaskGraphReceiptReplicationStoreV1 {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceTaskGraphReceiptReplicationStoreOptions = {}) {
    if (options.database) this.database = options.database;
    else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_task_graph_receipt_replications (
        replication_id TEXT PRIMARY KEY NOT NULL,
        source_owner_kind TEXT NOT NULL,
        source_owner_id TEXT NOT NULL,
        target_owner_kind TEXT NOT NULL,
        target_owner_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        nonce TEXT NOT NULL,
        action_id TEXT NOT NULL,
        receipt_revision INTEGER NOT NULL,
        digest TEXT NOT NULL,
        envelope_json TEXT NOT NULL CHECK(json_valid(envelope_json)),
        UNIQUE(source_owner_kind, source_owner_id, target_owner_kind, target_owner_id, nonce),
        UNIQUE(source_owner_kind, source_owner_id, target_owner_kind, target_owner_id, sequence),
        UNIQUE(source_owner_kind, source_owner_id, target_owner_kind, target_owner_id, action_id, receipt_revision)
      );
      CREATE INDEX IF NOT EXISTS idx_device_task_graph_receipt_replication_action
        ON device_task_graph_receipt_replications(source_owner_kind, source_owner_id, target_owner_kind, target_owner_id, action_id, receipt_revision);
      CREATE INDEX IF NOT EXISTS idx_device_task_graph_receipt_replication_sequence
        ON device_task_graph_receipt_replications(source_owner_kind, source_owner_id, target_owner_kind, target_owner_id, sequence);
    `);
  }

  readNonce(scope: DeviceTaskGraphReceiptReplicationScopeV1, nonce: string): DeviceTaskGraphReceiptReplicationEnvelopeV1 | undefined {
    const row = this.database.prepare(`
      SELECT envelope_json FROM device_task_graph_receipt_replications
      WHERE source_owner_kind=? AND source_owner_id=? AND target_owner_kind=? AND target_owner_id=? AND nonce=?
    `).get(scope.sourceOwnerKind, scope.sourceOwnerId, scope.targetOwnerKind, scope.targetOwnerId, nonce) as Row | undefined;
    return row ? parseEnvelope(row.envelope_json) : undefined;
  }

  readLastSequence(scope: DeviceTaskGraphReceiptReplicationScopeV1): number {
    const row = this.database.prepare(`
      SELECT COALESCE(MAX(sequence),0) AS last_sequence
      FROM device_task_graph_receipt_replications
      WHERE source_owner_kind=? AND source_owner_id=? AND target_owner_kind=? AND target_owner_id=?
    `).get(scope.sourceOwnerKind, scope.sourceOwnerId, scope.targetOwnerKind, scope.targetOwnerId) as Row | undefined;
    return readInteger(row?.last_sequence, "stored receipt replication sequence");
  }

  readAction(scope: DeviceTaskGraphReceiptReplicationScopeV1, actionId: string): DeviceTaskGraphReceiptReplicationEnvelopeV1 | undefined {
    const row = this.database.prepare(`
      SELECT envelope_json FROM device_task_graph_receipt_replications
      WHERE source_owner_kind=? AND source_owner_id=? AND target_owner_kind=? AND target_owner_id=? AND action_id=?
      ORDER BY receipt_revision DESC LIMIT 1
    `).get(scope.sourceOwnerKind, scope.sourceOwnerId, scope.targetOwnerKind, scope.targetOwnerId, actionId) as Row | undefined;
    return row ? parseEnvelope(row.envelope_json) : undefined;
  }

  append(
    envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1,
    digest: string,
  ): DeviceTaskGraphReceiptReplicationAppendResultV1 {
    if (!isDeviceTaskGraphReceiptReplicationEnvelopeV1(envelope) || digest.length === 0) {
      throw new DeviceTaskGraphReceiptReplicationError("invalid_envelope", "receipt replication envelope is invalid");
    }
    return this.#transaction(() => this.#append(envelope, digest));
  }

  /** Synchronously stage related records with a receipt. Only the outer commit may produce an acknowledgement. */
  protected commitJournal<T>(write: (journal: DeviceTaskGraphReceiptReplicationRuntime) => T): T {
    return this.#transaction(() => write(new DeviceTaskGraphReceiptReplicationRuntime({ store: {
      readNonce: this.readNonce.bind(this),
      readAction: this.readAction.bind(this),
      readLastSequence: this.readLastSequence.bind(this),
      append: this.#append.bind(this),
    } })));
  }

  #transaction<T>(write: () => T): T {
    if (this.database.isTransaction) {
      throw new DeviceTaskGraphReceiptReplicationError("store_conflict", "receipt acknowledgement requires its own commit");
    }
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = write();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.database.isTransaction) this.database.exec("ROLLBACK");
      throw error;
    }
  }

  #append(envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1, digest: string): DeviceTaskGraphReceiptReplicationAppendResultV1 {
    try {
      const byReplicationId = this.database.prepare(`
        SELECT digest,envelope_json FROM device_task_graph_receipt_replications WHERE replication_id=?
      `).get(envelope.replicationId) as Row | undefined;
      if (byReplicationId) {
        if (byReplicationId.digest !== digest) throw new DeviceTaskGraphReceiptReplicationError("replay_conflict", "replication id is bound to another envelope");
        const stored = parseEnvelope(byReplicationId.envelope_json);
        return { status: "duplicate", envelope: stored };
      }
      const byNonce = this.database.prepare(`
        SELECT digest,envelope_json FROM device_task_graph_receipt_replications
        WHERE source_owner_kind=? AND source_owner_id=? AND target_owner_kind=? AND target_owner_id=? AND nonce=?
      `).get(envelope.sourceOwnerKind, envelope.sourceOwnerId, envelope.targetOwnerKind, envelope.targetOwnerId, envelope.nonce) as Row | undefined;
      if (byNonce) {
        if (byNonce.digest !== digest) throw new DeviceTaskGraphReceiptReplicationError("replay_conflict", "replication nonce is bound to another envelope");
        const stored = parseEnvelope(byNonce.envelope_json);
        return { status: "duplicate", envelope: stored };
      }
      const last = this.readLastSequence({
        sourceOwnerKind: envelope.sourceOwnerKind,
        sourceOwnerId: envelope.sourceOwnerId,
        targetOwnerKind: envelope.targetOwnerKind,
        targetOwnerId: envelope.targetOwnerId,
      });
      if (envelope.sequence <= last) throw new DeviceTaskGraphReceiptReplicationError("sequence_conflict", "receipt replication sequence is stale");
      if (envelope.sequence !== last + 1) throw new DeviceTaskGraphReceiptReplicationError("sequence_gap", "receipt replication sequence has a gap");
      const existing = this.database.prepare(`
        SELECT envelope_json FROM device_task_graph_receipt_replications
        WHERE source_owner_kind=? AND source_owner_id=? AND target_owner_kind=? AND target_owner_id=? AND action_id=?
        ORDER BY receipt_revision DESC LIMIT 1
      `).get(envelope.sourceOwnerKind, envelope.sourceOwnerId, envelope.targetOwnerKind, envelope.targetOwnerId, envelope.receipt.actionId) as Row | undefined;
      if (existing) {
        const prior = parseEnvelope(existing.envelope_json);
        if (prior.receipt.idempotencyKey !== envelope.receipt.idempotencyKey
          || prior.receipt.fingerprint !== envelope.receipt.fingerprint) {
          throw new DeviceTaskGraphReceiptReplicationError("idempotency_conflict", "action receipt is bound to another request");
        }
        if (envelope.revision <= prior.revision) {
          throw new DeviceTaskGraphReceiptReplicationError("revision_conflict", "receipt revision is stale");
        }
      }
      this.database.prepare(`
        INSERT INTO device_task_graph_receipt_replications(
          replication_id,source_owner_kind,source_owner_id,target_owner_kind,target_owner_id,
          sequence,nonce,action_id,receipt_revision,digest,envelope_json
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        envelope.replicationId,
        envelope.sourceOwnerKind,
        envelope.sourceOwnerId,
        envelope.targetOwnerKind,
        envelope.targetOwnerId,
        envelope.sequence,
        envelope.nonce,
        envelope.receipt.actionId,
        envelope.revision,
        digest,
        JSON.stringify(envelope),
      );
      return { status: "appended", envelope };
    } catch (error) {
      if (error instanceof DeviceTaskGraphReceiptReplicationError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE|constraint/i.test(message)) {
        throw new DeviceTaskGraphReceiptReplicationError("store_conflict", "receipt replication changed concurrently");
      }
      throw new DeviceTaskGraphReceiptReplicationError("store_conflict", message);
    }
  }

  close(): void { this.database.close(); }
}

function parseEnvelope(raw: SQLOutputValue): DeviceTaskGraphReceiptReplicationEnvelopeV1 {
  if (typeof raw !== "string") throw new DeviceTaskGraphReceiptReplicationError("store_conflict", "stored receipt replication is not text");
  let value: unknown;
  try { value = JSON.parse(raw) as unknown; }
  catch (error) { throw new DeviceTaskGraphReceiptReplicationError("store_conflict", `stored receipt replication is invalid JSON: ${error instanceof Error ? error.message : String(error)}`); }
  if (!isDeviceTaskGraphReceiptReplicationEnvelopeV1(value)) {
    throw new DeviceTaskGraphReceiptReplicationError("store_conflict", "stored receipt replication envelope is invalid");
  }
  return value;
}

function readInteger(value: SQLOutputValue | undefined, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new DeviceTaskGraphReceiptReplicationError("store_conflict", `${label} is invalid`);
  }
  return value;
}
