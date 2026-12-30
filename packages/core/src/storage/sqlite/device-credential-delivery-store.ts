import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceCredentialDeliveryLeaseV1,
  type DeviceCredentialDeliveryLeaseV1,
} from "@ling-stack/contracts";

import {
  DeviceCredentialDeliveryStoreError,
  type DeviceCredentialDeliveryStoreV1,
} from "../../device-credential-delivery.js";

export interface SqliteDeviceCredentialDeliveryStoreOptionsV1 {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable metadata-only credential delivery lease journal. */
export class SqliteDeviceCredentialDeliveryStore implements DeviceCredentialDeliveryStoreV1 {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceCredentialDeliveryStoreOptionsV1 = {}) {
    if (options.database) this.database = options.database;
    else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_credential_delivery_leases (
        lease_id TEXT PRIMARY KEY NOT NULL,
        owner_scope TEXT NOT NULL,
        target_device_id TEXT NOT NULL,
        state TEXT NOT NULL,
        journal_revision INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        record_json TEXT NOT NULL CHECK(json_valid(record_json))
      );
      CREATE INDEX IF NOT EXISTS idx_device_credential_delivery_owner
        ON device_credential_delivery_leases(owner_scope, updated_at, lease_id);
      CREATE INDEX IF NOT EXISTS idx_device_credential_delivery_target
        ON device_credential_delivery_leases(target_device_id, state, lease_id);
    `);
  }

  create(lease: DeviceCredentialDeliveryLeaseV1): DeviceCredentialDeliveryLeaseV1 {
    assertLease(lease);
    if (this.get(lease.leaseId)) throw new DeviceCredentialDeliveryStoreError("duplicate", "credential delivery lease already exists");
    this.database.prepare(`
      INSERT INTO device_credential_delivery_leases(
        lease_id, owner_scope, target_device_id, state, journal_revision, updated_at, record_json
      ) VALUES(?,?,?,?,?,?,?)
    `).run(
      lease.leaseId,
      lease.ownerScope,
      lease.targetDeviceId,
      lease.state,
      lease.journalRevision,
      lease.updatedAt,
      JSON.stringify(lease),
    );
    return cloneLease(lease);
  }

  get(leaseId: string): DeviceCredentialDeliveryLeaseV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM device_credential_delivery_leases WHERE lease_id=?").get(leaseId) as Row | undefined;
    return row ? parseLease(row.record_json) : undefined;
  }

  list(ownerScope?: string): readonly DeviceCredentialDeliveryLeaseV1[] {
    const rows = ownerScope === undefined
      ? this.database.prepare("SELECT record_json FROM device_credential_delivery_leases ORDER BY updated_at, lease_id").all() as Row[]
      : this.database.prepare("SELECT record_json FROM device_credential_delivery_leases WHERE owner_scope=? ORDER BY updated_at, lease_id").all(ownerScope) as Row[];
    return rows.map(row => parseLease(row.record_json));
  }

  save(lease: DeviceCredentialDeliveryLeaseV1, expectedRevision: number): DeviceCredentialDeliveryLeaseV1 {
    assertLease(lease);
    const result = this.database.prepare(`
      UPDATE device_credential_delivery_leases
      SET owner_scope=?, target_device_id=?, state=?, journal_revision=?, updated_at=?, record_json=?
      WHERE lease_id=? AND journal_revision=?
    `).run(
      lease.ownerScope,
      lease.targetDeviceId,
      lease.state,
      lease.journalRevision,
      lease.updatedAt,
      JSON.stringify(lease),
      lease.leaseId,
      expectedRevision,
    );
    if (Number(result.changes) !== 1) {
      if (!this.get(lease.leaseId)) throw new DeviceCredentialDeliveryStoreError("not_found", "credential delivery lease is not known");
      throw new DeviceCredentialDeliveryStoreError("revision_conflict", "credential delivery lease revision is stale");
    }
    return cloneLease(lease);
  }

  close(): void { this.database.close(); }
}

function assertLease(lease: DeviceCredentialDeliveryLeaseV1): void {
  if (!isDeviceCredentialDeliveryLeaseV1(lease)) throw new DeviceCredentialDeliveryStoreError("invalid_record", "credential delivery lease is invalid");
}

function parseLease(raw: SQLOutputValue): DeviceCredentialDeliveryLeaseV1 {
  if (typeof raw !== "string") throw new DeviceCredentialDeliveryStoreError("invalid_record", "stored credential delivery lease is not JSON");
  let value: unknown;
  try { value = JSON.parse(raw) as unknown; }
  catch { throw new DeviceCredentialDeliveryStoreError("invalid_record", "stored credential delivery lease contains invalid JSON"); }
  assertLease(value as DeviceCredentialDeliveryLeaseV1);
  return cloneLease(value as DeviceCredentialDeliveryLeaseV1);
}

function cloneLease(lease: DeviceCredentialDeliveryLeaseV1): DeviceCredentialDeliveryLeaseV1 {
  return { ...lease, secretReference: { ...lease.secretReference }, evidenceRefs: [...lease.evidenceRefs] };
}
