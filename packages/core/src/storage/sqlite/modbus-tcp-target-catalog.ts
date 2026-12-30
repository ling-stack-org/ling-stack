import { mkdirSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isModbusTcpConnectionProfileV1,
  type ModbusTcpConnectionProfileV1,
} from "@ling-stack/contracts";

export type ModbusTcpTargetLifecycleStatusV1 = "active" | "revoked";

export interface ModbusTcpTargetRecordV1 {
  readonly targetId: string;
  readonly profile: ModbusTcpConnectionProfileV1;
  readonly lifecycleStatus: ModbusTcpTargetLifecycleStatusV1;
  readonly registeredAt: string;
  readonly updatedAt: string;
  readonly revokedAt?: string;
}

export interface ModbusTcpTargetRegistrationV1 {
  readonly targetId: string;
  readonly profile: ModbusTcpConnectionProfileV1;
}

export interface ModbusTcpTargetReplacementV1 extends ModbusTcpTargetRegistrationV1 {
  readonly expectedConnectionRevision: string;
}

export interface SqliteModbusTcpTargetCatalogOptionsV1 {
  readonly databasePath?: string;
  /** Reuse a host-owned SQLite connection when the catalog is embedded in a store. */
  readonly database?: DatabaseSync;
}

export type ModbusTcpTargetCatalogErrorCodeV1 =
  | "invalid_target"
  | "target_not_found"
  | "revision_conflict"
  | "already_revoked";

export class ModbusTcpTargetCatalogError extends Error {
  constructor(readonly code: ModbusTcpTargetCatalogErrorCodeV1, message: string) {
    super(message);
    this.name = "ModbusTcpTargetCatalogError";
  }
}

/** Durable target/profile records for the daemon's Modbus TCP workbench. */
export class SqliteModbusTcpTargetCatalog {
  readonly database: DatabaseSync;
  readonly #ownsDatabase: boolean;

  constructor(options: SqliteModbusTcpTargetCatalogOptionsV1 = {}) {
    if (options.database) {
      this.database = options.database;
      this.#ownsDatabase = false;
      this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
      this.applySchema();
      return;
    }
    const path = options.databasePath ?? ":memory:";
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.database = new DatabaseSync(path);
    this.#ownsDatabase = true;
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.applySchema();
  }

  registerTarget(target: ModbusTcpTargetRegistrationV1, now: string): ModbusTcpTargetRecordV1;
  registerTarget(targetId: string, profile: ModbusTcpConnectionProfileV1, now: string): ModbusTcpTargetRecordV1;
  registerTarget(
    targetOrId: ModbusTcpTargetRegistrationV1 | string,
    profileOrNow: ModbusTcpConnectionProfileV1 | string,
    maybeNow?: string,
  ): ModbusTcpTargetRecordV1 {
    const targetId = typeof targetOrId === "string" ? targetOrId : targetOrId.targetId;
    const profile = typeof targetOrId === "string" ? profileOrNow as ModbusTcpConnectionProfileV1 : targetOrId.profile;
    const now = typeof targetOrId === "string" ? maybeNow! : profileOrNow as string;
    assertTarget(targetId, profile);
    this.database.prepare(`
      INSERT INTO modbus_tcp_target_catalog
        (target_id,profile_json,lifecycle_status,registered_at,updated_at,revoked_at)
      VALUES (?,?,'active',?,?,NULL) ON CONFLICT(target_id) DO NOTHING
    `).run(targetId, JSON.stringify(profile), now, now);
    const current = this.requireTarget(targetId);
    if (current.lifecycleStatus === "revoked") {
      throw new ModbusTcpTargetCatalogError("already_revoked", `Modbus TCP target is revoked: ${targetId}`);
    }
    if (!isDeepStrictEqual(current.profile, profile)) {
      throw new ModbusTcpTargetCatalogError("revision_conflict", `Modbus TCP target already has a different profile: ${targetId}`);
    }
    return current;
  }

  replaceTarget(
    target: ModbusTcpTargetReplacementV1,
    now: string,
  ): ModbusTcpTargetRecordV1;
  replaceTarget(
    targetId: string,
    profile: ModbusTcpConnectionProfileV1,
    expectedConnectionRevision: string,
    now: string,
  ): ModbusTcpTargetRecordV1;
  replaceTarget(
    targetOrId: ModbusTcpTargetReplacementV1 | string,
    profileOrNow: ModbusTcpConnectionProfileV1 | string,
    expectedOrNow?: string,
    maybeNow?: string,
  ): ModbusTcpTargetRecordV1 {
    const targetId = typeof targetOrId === "string" ? targetOrId : targetOrId.targetId;
    const profile = typeof targetOrId === "string" ? profileOrNow as ModbusTcpConnectionProfileV1 : targetOrId.profile;
    const expectedConnectionRevision = typeof targetOrId === "string" ? expectedOrNow! : targetOrId.expectedConnectionRevision;
    const now = typeof targetOrId === "string" ? maybeNow! : profileOrNow as string;
    assertTarget(targetId, profile);
    const current = this.requireTarget(targetId);
    if (current.lifecycleStatus === "revoked") {
      throw new ModbusTcpTargetCatalogError("already_revoked", `Modbus TCP target is revoked: ${targetId}`);
    }
    if (current.profile.connectionRevision !== expectedConnectionRevision) {
      throw new ModbusTcpTargetCatalogError("revision_conflict", `Modbus TCP target revision changed: ${targetId}`);
    }
    if (isDeepStrictEqual(current.profile, profile)) return current;
    if (profile.connectionRevision === current.profile.connectionRevision) {
      throw new ModbusTcpTargetCatalogError("revision_conflict", "Changed target profiles require a new connection revision");
    }
    const result = this.database.prepare(`
      UPDATE modbus_tcp_target_catalog
      SET profile_json=?, updated_at=?
      WHERE target_id=? AND lifecycle_status='active' AND profile_json=?
        AND NOT EXISTS (SELECT 1 FROM modbus_tcp_retired_revisions WHERE target_id=? AND revision=?)
    `).run(JSON.stringify(profile), now, targetId, JSON.stringify(current.profile), targetId, profile.connectionRevision);
    if (result.changes !== 1) {
      throw new ModbusTcpTargetCatalogError("revision_conflict", `Modbus TCP target revision changed: ${targetId}`);
    }
    return this.requireTarget(targetId);
  }

  revokeTarget(target: Pick<ModbusTcpTargetReplacementV1, "targetId" | "expectedConnectionRevision">, now: string): ModbusTcpTargetRecordV1;
  revokeTarget(targetId: string, expectedConnectionRevision: string, now: string): ModbusTcpTargetRecordV1;
  revokeTarget(
    targetOrId: Pick<ModbusTcpTargetReplacementV1, "targetId" | "expectedConnectionRevision"> | string,
    expectedOrNow: string,
    maybeNow?: string,
  ): ModbusTcpTargetRecordV1 {
    const targetId = typeof targetOrId === "string" ? targetOrId : targetOrId.targetId;
    const expectedConnectionRevision = typeof targetOrId === "string" ? expectedOrNow : targetOrId.expectedConnectionRevision;
    const now = typeof targetOrId === "string" ? maybeNow! : expectedOrNow;
    const current = this.requireTarget(targetId);
    if (current.lifecycleStatus === "revoked") return current;
    if (current.profile.connectionRevision !== expectedConnectionRevision) {
      throw new ModbusTcpTargetCatalogError("revision_conflict", `Modbus TCP target revision changed: ${targetId}`);
    }
    const result = this.database.prepare(`
      UPDATE modbus_tcp_target_catalog
      SET lifecycle_status='revoked', revoked_at=?, updated_at=?
      WHERE target_id=? AND lifecycle_status='active' AND profile_json=?
    `).run(now, now, targetId, JSON.stringify(current.profile));
    if (result.changes !== 1) {
      throw new ModbusTcpTargetCatalogError("revision_conflict", `Modbus TCP target revision changed: ${targetId}`);
    }
    return this.requireTarget(targetId);
  }

  getTarget(targetId: string): ModbusTcpTargetRecordV1 | undefined {
    const row = this.database.prepare("SELECT target_id,profile_json,lifecycle_status,registered_at,updated_at,revoked_at FROM modbus_tcp_target_catalog WHERE target_id=?")
      .get(targetId) as Row | undefined;
    return row ? mapTarget(row) : undefined;
  }

  get(targetId: string): ModbusTcpTargetRecordV1 | undefined {
    return this.getTarget(targetId);
  }

  listTargets(options: { readonly includeRevoked?: boolean } = {}): readonly ModbusTcpTargetRecordV1[] {
    const rows = (options.includeRevoked
      ? this.database.prepare("SELECT target_id,profile_json,lifecycle_status,registered_at,updated_at,revoked_at FROM modbus_tcp_target_catalog ORDER BY target_id")
      : this.database.prepare("SELECT target_id,profile_json,lifecycle_status,registered_at,updated_at,revoked_at FROM modbus_tcp_target_catalog WHERE lifecycle_status='active' ORDER BY target_id")).all() as Row[];
    return rows.map(mapTarget);
  }

  list(options: { readonly includeRevoked?: boolean } = {}): readonly ModbusTcpTargetRecordV1[] {
    return this.listTargets(options);
  }

  close(): void {
    if (this.#ownsDatabase) this.database.close();
  }

  private requireTarget(targetId: string): ModbusTcpTargetRecordV1 {
    const target = this.getTarget(targetId);
    if (!target) throw new ModbusTcpTargetCatalogError("target_not_found", `Modbus TCP target is not registered: ${targetId}`);
    return target;
  }

  private applySchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS modbus_tcp_target_catalog (
        target_id TEXT PRIMARY KEY NOT NULL,
        profile_json TEXT NOT NULL,
        lifecycle_status TEXT NOT NULL,
        registered_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        revoked_at TEXT
      );
      CREATE TABLE IF NOT EXISTS modbus_tcp_retired_revisions (
        target_id TEXT NOT NULL, revision TEXT NOT NULL, PRIMARY KEY(target_id, revision)
      );
      CREATE TRIGGER IF NOT EXISTS modbus_tcp_remember_previous_revision
      AFTER UPDATE OF profile_json ON modbus_tcp_target_catalog
      WHEN json_extract(OLD.profile_json, '$.connectionRevision') <> json_extract(NEW.profile_json, '$.connectionRevision')
      BEGIN
        INSERT OR IGNORE INTO modbus_tcp_retired_revisions(target_id,revision)
        VALUES (OLD.target_id,json_extract(OLD.profile_json,'$.connectionRevision'));
      END;
      CREATE INDEX IF NOT EXISTS idx_modbus_tcp_target_catalog_status
        ON modbus_tcp_target_catalog(lifecycle_status,target_id);
    `);
  }
}

export const SqliteModbusTcpTargetStore = SqliteModbusTcpTargetCatalog;

function assertTarget(targetId: string, profile: ModbusTcpConnectionProfileV1): void {
  if (typeof targetId !== "string" || targetId.trim().length === 0 || targetId.length > 128
    || !isModbusTcpConnectionProfileV1(profile)) {
    throw new ModbusTcpTargetCatalogError("invalid_target", "Modbus TCP target or profile is invalid");
  }
}

type Row = Record<string, SQLOutputValue>;

function mapTarget(row: Row): ModbusTcpTargetRecordV1 {
  const profile = typeof row.profile_json === "string" ? JSON.parse(row.profile_json) as unknown : undefined;
  if (typeof row.target_id !== "string" || !isModbusTcpConnectionProfileV1(profile)) {
    throw new ModbusTcpTargetCatalogError("invalid_target", "Stored Modbus TCP target is invalid");
  }
  const lifecycleStatus = row.lifecycle_status === "active" || row.lifecycle_status === "revoked"
    ? row.lifecycle_status : undefined;
  if (!lifecycleStatus || typeof row.registered_at !== "string" || typeof row.updated_at !== "string") {
    throw new ModbusTcpTargetCatalogError("invalid_target", "Stored Modbus TCP target metadata is invalid");
  }
  return {
    targetId: row.target_id,
    profile,
    lifecycleStatus,
    registeredAt: row.registered_at,
    updatedAt: row.updated_at,
    ...(typeof row.revoked_at === "string" ? { revokedAt: row.revoked_at } : {}),
  };
}
