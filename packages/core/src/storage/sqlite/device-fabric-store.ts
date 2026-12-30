import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceFabricComponentV1,
  isDeviceFabricRelationshipV1,
  isDeviceGraphConnectionAliasV1,
  isDeviceGraphIdentityV1,
  isDeviceTwinViewV1,
  type DeviceGraphConnectionAliasV1,
  type DeviceGraphIdentityV1,
  type DeviceTwinViewV1,
} from "@ling-stack/contracts";

import { permitsFabricConnection, permitsFabricIdentity } from "../../device-fabric-registry-revision.js";
import type { DeviceFabricRelationStore } from "../../device-fabric-revision-store.js";
import { SqliteFabricRevisionStore } from "./device-fabric-revision-store.js";
import type { DeviceFabricIdentityChange, DeviceFabricIdentityEvidenceV1, DeviceFabricSnapshotIngestHead, DeviceFabricStore } from "../../device-fabric-runtime.js";

export interface DeviceFabricStoreOptions {
  readonly databasePath?: string;
}

export type DeviceFabricStoreErrorCode = "invalid_record" | "not_found" | "revision_conflict" | "redirect_conflict";

export class DeviceFabricStoreError extends Error {
  constructor(readonly code: DeviceFabricStoreErrorCode, message: string) {
    super(message);
    this.name = "DeviceFabricStoreError";
  }
}

/** Durable identity, connection alias, twin, and merge redirect storage for the device fabric. */
export class SqliteDeviceFabricStore implements DeviceFabricStore {
  readonly database: DatabaseSync;
  readonly relations: DeviceFabricRelationStore;

  constructor(options: DeviceFabricStoreOptions = {}) {
    const path = options.databasePath ?? ":memory:";
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.database = new DatabaseSync(path);
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_fabric_identities (
        device_id TEXT PRIMARY KEY NOT NULL,
        owner_scope TEXT NOT NULL,
        identity_revision TEXT NOT NULL,
        record_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_fabric_connections (
        connection_id TEXT PRIMARY KEY NOT NULL,
        device_id TEXT NOT NULL,
        connection_revision TEXT NOT NULL,
        record_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_fabric_connections_device
        ON device_fabric_connections(device_id, connection_id);
      CREATE TABLE IF NOT EXISTS device_fabric_twins (
        device_id TEXT NOT NULL,
        property TEXT NOT NULL,
        view_kind TEXT NOT NULL,
        observed_at TEXT NOT NULL,
        record_json TEXT NOT NULL,
        PRIMARY KEY(device_id, property, view_kind)
      );
      CREATE TABLE IF NOT EXISTS device_fabric_revisions (
        sequence INTEGER PRIMARY KEY,
        owner_scope TEXT NOT NULL,
        record_kind TEXT NOT NULL,
        record_id TEXT NOT NULL,
        revision TEXT NOT NULL,
        record_json TEXT NOT NULL,
        UNIQUE(owner_scope, record_kind, record_id, revision)
      );
      CREATE INDEX IF NOT EXISTS idx_device_fabric_revision_heads
        ON device_fabric_revisions(owner_scope, record_kind, record_id, sequence DESC);
      CREATE TABLE IF NOT EXISTS device_fabric_retired_revisions (
        record_kind TEXT NOT NULL, record_id TEXT NOT NULL, revision TEXT NOT NULL,
        PRIMARY KEY(record_kind, record_id, revision)
      );
      CREATE TABLE IF NOT EXISTS device_fabric_identity_changes (
        sequence INTEGER PRIMARY KEY,
        operation TEXT NOT NULL CHECK(operation IN ('merge','split')),
        source_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        evidence_ref TEXT, authority TEXT, revision TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_device_fabric_changes_source ON device_fabric_identity_changes(source_id, sequence);
      CREATE INDEX IF NOT EXISTS idx_device_fabric_changes_target ON device_fabric_identity_changes(target_id, sequence);
      CREATE TABLE IF NOT EXISTS device_fabric_redirects (
        source_device_id TEXT PRIMARY KEY NOT NULL,
        target_device_id TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_fabric_snapshot_heads (
        source_runtime_id TEXT PRIMARY KEY NOT NULL,
        owner_scope TEXT NOT NULL,
        source_revision TEXT NOT NULL,
        digest TEXT NOT NULL,
        generated_at TEXT NOT NULL
      );
    `);
    this.relations = {
      components: new SqliteFabricRevisionStore(this.database, "component", record => record.componentRevision, isDeviceFabricComponentV1),
      relationships: new SqliteFabricRevisionStore(this.database, "relationship", record => record.relationshipRevision, isDeviceFabricRelationshipV1),
    };
  }

  getIdentity(deviceId: string): DeviceGraphIdentityV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM device_fabric_identities WHERE device_id=?")
      .get(deviceId) as Row | undefined;
    return row ? parseIdentity(row.record_json) : undefined;
  }

  getSnapshotIngestHead(sourceRuntimeId: string): DeviceFabricSnapshotIngestHead | undefined {
    const row = this.database.prepare("SELECT source_runtime_id, owner_scope, source_revision, digest, generated_at FROM device_fabric_snapshot_heads WHERE source_runtime_id=?")
      .get(sourceRuntimeId) as SnapshotHeadRow | undefined;
    return row ? {
      sourceRuntimeId: row.source_runtime_id, ownerScope: row.owner_scope,
      sourceRevision: row.source_revision, digest: row.digest, generatedAt: row.generated_at,
    } : undefined;
  }

  saveSnapshotIngestHead(head: DeviceFabricSnapshotIngestHead): void {
    this.writeRegistry(() => {
      const current = this.getSnapshotIngestHead(head.sourceRuntimeId);
      this.retireRevision("snapshot", head.sourceRuntimeId, current?.sourceRevision, head.sourceRevision);
      this.database.prepare(`
        INSERT INTO device_fabric_snapshot_heads(source_runtime_id, owner_scope, source_revision, digest, generated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(source_runtime_id) DO UPDATE SET owner_scope=excluded.owner_scope,
          source_revision=excluded.source_revision, digest=excluded.digest, generated_at=excluded.generated_at
      `).run(head.sourceRuntimeId, head.ownerScope, head.sourceRevision, head.digest, head.generatedAt);
    });
  }

  saveIdentity(identity: DeviceGraphIdentityV1, expectedRevision?: string): void {
    assertIdentity(identity);
    this.writeRegistry(() => {
      const current = this.getIdentity(identity.id);
      if (!permitsFabricIdentity(current, identity, expectedRevision)) {
        throw new DeviceFabricStoreError("revision_conflict", `device identity revision conflicts: ${identity.id}`);
      }
      this.retireRevision("identity", identity.id, current?.identityRevision, identity.identityRevision);
      this.database.prepare(`
        INSERT INTO device_fabric_identities(device_id, owner_scope, identity_revision, record_json)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(device_id) DO UPDATE SET
          owner_scope=excluded.owner_scope,
          identity_revision=excluded.identity_revision,
          record_json=excluded.record_json
      `).run(identity.id, identity.ownerScope, identity.identityRevision, JSON.stringify(identity));
    });
  }

  getConnection(connectionId: string): DeviceGraphConnectionAliasV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM device_fabric_connections WHERE connection_id=?")
      .get(connectionId) as Row | undefined;
    return row ? parseConnection(row.record_json) : undefined;
  }

  saveConnection(alias: DeviceGraphConnectionAliasV1, expectedRevision?: string): void {
    assertConnection(alias);
    this.writeRegistry(() => {
      const current = this.getConnection(alias.id);
      if (!permitsFabricConnection(current, alias, expectedRevision)) {
        throw new DeviceFabricStoreError("revision_conflict", `connection alias revision conflicts: ${alias.id}`);
      }
      this.retireRevision("connection", alias.id, current?.connectionRevision, alias.connectionRevision);
      this.database.prepare(`
        INSERT INTO device_fabric_connections(connection_id, device_id, connection_revision, record_json)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(connection_id) DO UPDATE SET
          device_id=excluded.device_id,
          connection_revision=excluded.connection_revision,
          record_json=excluded.record_json
      `).run(alias.id, alias.deviceId, alias.connectionRevision, JSON.stringify(alias));
    });
  }

  getTwin(deviceId: string, property: string, view: DeviceTwinViewV1["view"]): DeviceTwinViewV1 | undefined {
    const row = this.database.prepare(`
      SELECT record_json FROM device_fabric_twins WHERE device_id=? AND property=? AND view_kind=?
    `).get(deviceId, property, view) as Row | undefined;
    return row ? parseTwin(row.record_json) : undefined;
  }

  saveTwin(deviceId: string, view: DeviceTwinViewV1): void {
    assertTwin(view);
    const current = this.getTwin(deviceId, view.property, view.view);
    if (current && Date.parse(view.observedAt) < Date.parse(current.observedAt)) {
      throw new DeviceFabricStoreError("revision_conflict", "twin observation is older than the stored view");
    }
    this.database.prepare(`
      INSERT INTO device_fabric_twins(device_id, property, view_kind, observed_at, record_json)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(device_id, property, view_kind) DO UPDATE SET
        observed_at=excluded.observed_at,
        record_json=excluded.record_json
    `).run(deviceId, view.property, view.view, view.observedAt, JSON.stringify(view));
  }

  getRedirect(deviceId: string): string | undefined {
    const row = this.database.prepare("SELECT target_device_id FROM device_fabric_redirects WHERE source_device_id=?")
      .get(deviceId) as Row | undefined;
    return row && typeof row.target_device_id === "string" ? row.target_device_id : undefined;
  }

  saveRedirect(sourceDeviceId: string, targetDeviceId: string, evidence?: DeviceFabricIdentityEvidenceV1): void {
    if (!nonEmpty(sourceDeviceId) || !nonEmpty(targetDeviceId) || sourceDeviceId === targetDeviceId) {
      throw new DeviceFabricStoreError("redirect_conflict", "identity redirect is invalid");
    }
    this.changeRedirect("merge", sourceDeviceId, targetDeviceId, evidence);
  }

  deleteRedirect(sourceDeviceId: string, targetDeviceId?: string, evidence?: DeviceFabricIdentityEvidenceV1): void {
    this.changeRedirect("split", sourceDeviceId, targetDeviceId, evidence);
  }

  private retireRevision(kind: "identity" | "connection" | "snapshot", id: string, previous: string | undefined, next: string): void {
    if (previous === undefined || previous === next) return;
    const seen = this.database.prepare("SELECT 1 FROM device_fabric_retired_revisions WHERE record_kind=? AND record_id=? AND revision=?")
      .get(kind, id, next);
    if (seen) throw new DeviceFabricStoreError("revision_conflict", `${kind} revision has already retired: ${id}`);
    this.database.prepare("INSERT INTO device_fabric_retired_revisions VALUES (?, ?, ?)").run(kind, id, previous);
  }

  /** Commits related identity and connection changes together, including nested registry writes. */
  writeRegistry(write: () => void): void {
    const nested = this.database.isTransaction;
    this.database.exec(nested ? "SAVEPOINT device_fabric_registry" : "BEGIN IMMEDIATE");
    try {
      write();
      this.database.exec(nested ? "RELEASE device_fabric_registry" : "COMMIT");
    } catch (error) {
      this.database.exec(nested ? "ROLLBACK TO device_fabric_registry; RELEASE device_fabric_registry" : "ROLLBACK");
      throw error;
    }
  }

  private changeRedirect(operation: DeviceFabricIdentityChange["operation"], source: string, target: string | undefined, evidence?: DeviceFabricIdentityEvidenceV1): void {
    this.writeRegistry(() => {
      const current = this.getRedirect(source);
      if (operation === "merge") {
        if (current !== undefined && current !== target) throw new DeviceFabricStoreError("redirect_conflict", "redirect already points to another device");
        if (current === undefined) {
          if (this.getRedirect(target!) !== undefined) throw new DeviceFabricStoreError("redirect_conflict", "merge target is no longer canonical");
          this.database.prepare("INSERT INTO device_fabric_redirects(source_device_id, target_device_id) VALUES (?, ?)").run(source, target!);
        }
      } else {
        if (target !== undefined && current !== target) throw new DeviceFabricStoreError("redirect_conflict", "split does not match the stored redirect");
        this.database.prepare("DELETE FROM device_fabric_redirects WHERE source_device_id=?").run(source);
      }
      if ((operation === "merge" && current === undefined) || (operation === "split" && current !== undefined)) {
        this.database.prepare(`
          INSERT INTO device_fabric_identity_changes(operation, source_id, target_id, evidence_ref, authority, revision)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(operation, source, (operation === "merge" ? target : current)!, evidence?.evidenceRef ?? null, evidence?.authority ?? null, evidence?.revision ?? null);
      }
    });
  }

  getTopologyRevision(deviceId: string): number {
    const row = this.database.prepare(`
      SELECT COALESCE(MAX(sequence), 0) AS revision FROM device_fabric_identity_changes WHERE source_id=? OR target_id=?
    `).get(deviceId, deviceId)!;
    return Number(row.revision);
  }

  listIdentityChanges(deviceId: string): readonly DeviceFabricIdentityChange[] {
    return this.database.prepare(`
      SELECT * FROM device_fabric_identity_changes WHERE source_id=? OR target_id=? ORDER BY sequence
    `).all(deviceId, deviceId).map(row => ({
      sequence: Number(row.sequence), operation: row.operation as DeviceFabricIdentityChange["operation"],
      sourceDeviceId: String(row.source_id), targetDeviceId: String(row.target_id),
      ...(row.evidence_ref !== null && { evidence: { evidenceRef: String(row.evidence_ref), authority: String(row.authority), revision: String(row.revision) } }),
    }));
  }

  listIdentities(): readonly DeviceGraphIdentityV1[] {
    const rows = this.database.prepare("SELECT record_json FROM device_fabric_identities ORDER BY device_id").all() as Row[];
    return rows.map(row => parseIdentity(row.record_json));
  }

  listConnections(): readonly DeviceGraphConnectionAliasV1[] {
    const rows = this.database.prepare("SELECT record_json FROM device_fabric_connections ORDER BY connection_id").all() as Row[];
    return rows.map(row => parseConnection(row.record_json));
  }

  listTwins(deviceId?: string): readonly DeviceTwinViewV1[] {
    const rows = deviceId === undefined
      ? this.database.prepare("SELECT record_json FROM device_fabric_twins ORDER BY device_id, property, view_kind").all() as Row[]
      : this.database.prepare("SELECT record_json FROM device_fabric_twins WHERE device_id=? ORDER BY property, view_kind").all(deviceId) as Row[];
    return rows.map(row => parseTwin(row.record_json));
  }

  close(): void {
    this.database.close();
  }
}

type Row = Record<string, SQLOutputValue>;
type SnapshotHeadRow = {
  readonly source_runtime_id: string;
  readonly owner_scope: string;
  readonly source_revision: string;
  readonly digest: string;
  readonly generated_at: string;
};

function assertIdentity(value: DeviceGraphIdentityV1): void {
  if (!isDeviceGraphIdentityV1(value)) throw new DeviceFabricStoreError("invalid_record", "device graph identity is invalid");
}

function assertConnection(value: DeviceGraphConnectionAliasV1): void {
  if (!isDeviceGraphConnectionAliasV1(value)) throw new DeviceFabricStoreError("invalid_record", "device graph connection is invalid");
}

function assertTwin(value: DeviceTwinViewV1): void {
  if (!isDeviceTwinViewV1(value)) throw new DeviceFabricStoreError("invalid_record", "device twin view is invalid");
}

function parseIdentity(raw: SQLOutputValue): DeviceGraphIdentityV1 {
  const value = parseJson(raw);
  assertIdentity(value as DeviceGraphIdentityV1);
  return value as DeviceGraphIdentityV1;
}

function parseConnection(raw: SQLOutputValue): DeviceGraphConnectionAliasV1 {
  const value = parseJson(raw);
  assertConnection(value as DeviceGraphConnectionAliasV1);
  return value as DeviceGraphConnectionAliasV1;
}

function parseTwin(raw: SQLOutputValue): DeviceTwinViewV1 {
  const value = parseJson(raw);
  assertTwin(value as DeviceTwinViewV1);
  return value as DeviceTwinViewV1;
}

function parseJson(raw: SQLOutputValue): unknown {
  if (typeof raw !== "string") throw new DeviceFabricStoreError("invalid_record", "stored fabric record is not JSON");
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new DeviceFabricStoreError("invalid_record", "stored fabric record contains invalid JSON");
  }
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
