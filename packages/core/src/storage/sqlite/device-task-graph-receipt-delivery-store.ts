import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceTaskGraphReceiptReplicationEnvelopeV1,
  type DeviceTaskGraphDispatchReceiptV1,
  type DeviceTaskGraphReceiptReplicationEnvelopeV1,
} from "@ling-stack/contracts";

import {
  DeviceTaskGraphReceiptReplicationTransportError,
  type DeviceTaskGraphReceiptReplicationDeliveryStoreV1,
} from "../../device-task-graph-receipt-transport.js";
import {
  DeviceTaskGraphReceiptReplicationError, DeviceTaskGraphReceiptReplicationRuntime,
  type DeviceTaskGraphReceiptReplicationScopeV1,
} from "../../device-task-graph-receipt-replication.js";
import { SqliteDeviceTaskGraphReceiptReplicationStore } from "./device-task-graph-receipt-replication-store.js";

export interface SqliteDeviceTaskGraphReceiptDeliveryStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

class DeliveryJournal extends SqliteDeviceTaskGraphReceiptReplicationStore {
  stage(scope: DeviceTaskGraphReceiptReplicationScopeV1, receipt: DeviceTaskGraphDispatchReceiptV1,
    enqueue: (envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1) => void) {
    return this.commitJournal(journal => {
      const envelope = journal.publish({ targetOwnerKind: scope.targetOwnerKind, targetOwnerId: scope.targetOwnerId, receipt });
      enqueue(envelope);
      return envelope;
    });
  }

  /** An outbox with an in-memory sender journal has no durable sequence checkpoint. */
  restorePending(): void {
    this.commitJournal(journal => {
      const rows = this.database.prepare(`
        SELECT o.* FROM device_task_graph_receipt_delivery_outbox o
        LEFT JOIN device_task_graph_receipt_replications r ON r.replication_id=o.replication_id
        WHERE r.replication_id IS NULL OR r.envelope_json<>o.envelope_json
        ORDER BY o.sequence
      `).all();
      for (const row of rows) {
        const envelope = parseEnvelope(row.envelope_json);
        if (row.replication_id !== envelope.replicationId || row.sequence !== envelope.sequence
          || row.source_owner_kind !== envelope.sourceOwnerKind || row.source_owner_id !== envelope.sourceOwnerId
          || row.target_owner_kind !== envelope.targetOwnerKind || row.target_owner_id !== envelope.targetOwnerId) {
          throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_envelope", "pending receipt metadata does not match the envelope");
        }
        try {
          journal.accept(envelope, { targetOwnerKind: envelope.targetOwnerKind, targetOwnerId: envelope.targetOwnerId,
            routeRevision: envelope.receipt.routeRevision });
        } catch (error) {
          if (!(error instanceof DeviceTaskGraphReceiptReplicationError)) throw error;
          throw new DeviceTaskGraphReceiptReplicationTransportError("reconciliation_required",
            "cannot reconstruct the sender journal from pending receipts", error);
        }
      }
    });
  }
}

/** Durable outbox for graph receipt envelopes waiting on a peer channel. */
export class SqliteDeviceTaskGraphReceiptDeliveryStore implements DeviceTaskGraphReceiptReplicationDeliveryStoreV1 {
  readonly database: DatabaseSync;
  readonly journal: DeviceTaskGraphReceiptReplicationRuntime;
  readonly #store: DeliveryJournal;
  readonly #owned: boolean;

  constructor(options: SqliteDeviceTaskGraphReceiptDeliveryStoreOptions = {}) {
    this.#owned = !options.database;
    if (options.database) this.database = options.database;
    else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA busy_timeout = 5000;");
    this.#store = new DeliveryJournal({ database: this.database });
    this.journal = new DeviceTaskGraphReceiptReplicationRuntime({ store: this.#store });
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_task_graph_receipt_delivery_outbox (
        replication_id TEXT PRIMARY KEY NOT NULL,
        source_owner_kind TEXT NOT NULL,
        source_owner_id TEXT NOT NULL,
        target_owner_kind TEXT NOT NULL,
        target_owner_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        envelope_json TEXT NOT NULL CHECK(json_valid(envelope_json))
      );
      CREATE INDEX IF NOT EXISTS idx_device_task_graph_receipt_delivery_scope
        ON device_task_graph_receipt_delivery_outbox(
          source_owner_kind, source_owner_id, target_owner_kind, target_owner_id, sequence
        );
    `);
    try {
      this.#store.restorePending();
    } catch (error) {
      this.close();
      throw error;
    }
  }

  /** Commit the peer sequence and its replayable delivery record as a unit. */
  enqueueReceipt(scope: DeviceTaskGraphReceiptReplicationScopeV1, receipt: DeviceTaskGraphDispatchReceiptV1) {
    return this.#store.stage(scope, receipt, envelope => this.enqueue(scope, envelope));
  }

  listPending(scope: DeviceTaskGraphReceiptReplicationScopeV1): readonly DeviceTaskGraphReceiptReplicationEnvelopeV1[] {
    const rows = this.database.prepare(`
      SELECT envelope_json FROM device_task_graph_receipt_delivery_outbox
      WHERE source_owner_kind=? AND source_owner_id=? AND target_owner_kind=? AND target_owner_id=?
      ORDER BY sequence ASC
    `).all(scope.sourceOwnerKind, scope.sourceOwnerId, scope.targetOwnerKind, scope.targetOwnerId) as Row[];
    return rows.map(row => parseEnvelope(row.envelope_json));
  }

  enqueue(scope: DeviceTaskGraphReceiptReplicationScopeV1, envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): void {
    assertScope(scope, envelope);
    const existing = this.database.prepare(`
      SELECT envelope_json FROM device_task_graph_receipt_delivery_outbox WHERE replication_id=?
    `).get(envelope.replicationId) as Row | undefined;
    if (existing) {
      const prior = parseEnvelope(existing.envelope_json);
      if (JSON.stringify(prior) !== JSON.stringify(envelope)) {
        throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_envelope", "replication id is bound to another pending envelope");
      }
      return;
    }
    this.database.prepare(`
      INSERT INTO device_task_graph_receipt_delivery_outbox(
        replication_id, source_owner_kind, source_owner_id, target_owner_kind, target_owner_id, sequence, envelope_json
      ) VALUES(?,?,?,?,?,?,?)
    `).run(
      envelope.replicationId,
      envelope.sourceOwnerKind,
      envelope.sourceOwnerId,
      envelope.targetOwnerKind,
      envelope.targetOwnerId,
      envelope.sequence,
      JSON.stringify(envelope),
    );
  }

  remove(scope: DeviceTaskGraphReceiptReplicationScopeV1, replicationId: string): void {
    this.database.prepare(`
      DELETE FROM device_task_graph_receipt_delivery_outbox
      WHERE replication_id=? AND source_owner_kind=? AND source_owner_id=? AND target_owner_kind=? AND target_owner_id=?
    `).run(replicationId, scope.sourceOwnerKind, scope.sourceOwnerId, scope.targetOwnerKind, scope.targetOwnerId);
  }

  close(): void { if (this.#owned) this.database.close(); }
}

function assertScope(scope: DeviceTaskGraphReceiptReplicationScopeV1, envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): void {
  if (envelope.sourceOwnerKind !== scope.sourceOwnerKind
    || envelope.sourceOwnerId !== scope.sourceOwnerId
    || envelope.targetOwnerKind !== scope.targetOwnerKind
    || envelope.targetOwnerId !== scope.targetOwnerId) {
    throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_scope", "receipt envelope does not match the delivery scope");
  }
}

function parseEnvelope(raw: SQLOutputValue): DeviceTaskGraphReceiptReplicationEnvelopeV1 {
  if (typeof raw !== "string") throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_envelope", "stored receipt envelope is not text");
  let value: unknown;
  try { value = JSON.parse(raw) as unknown; }
  catch (error) { throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_envelope", "stored receipt envelope is invalid JSON", error); }
  if (!isDeviceTaskGraphReceiptReplicationEnvelopeV1(value)) {
    throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_envelope", "stored receipt envelope is invalid");
  }
  return value;
}
