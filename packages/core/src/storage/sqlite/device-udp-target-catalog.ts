import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  isHardwareProtocolUdpConnectionProfileV1,
  type HardwareProtocolUdpConnectionProfileV1,
} from "@ling-stack/contracts";

export type HardwareProtocolUdpTargetProtocolV1 = "bacnet-ip" | "coap";
export type HardwareProtocolUdpTargetLifecycleStatusV1 = "active" | "revoked";

export interface HardwareProtocolUdpTargetRegistrationV1 {
  readonly targetId: string;
  readonly protocol: HardwareProtocolUdpTargetProtocolV1;
  readonly profile: HardwareProtocolUdpConnectionProfileV1;
}

export interface HardwareProtocolUdpTargetRecordV1 extends HardwareProtocolUdpTargetRegistrationV1 {
  readonly lifecycleStatus: HardwareProtocolUdpTargetLifecycleStatusV1;
  readonly registeredAt: string;
  readonly updatedAt: string;
  readonly revokedAt?: string;
}

export interface HardwareProtocolUdpTargetReplacementV1 extends HardwareProtocolUdpTargetRegistrationV1 {
  readonly expectedConnectionRevision: string;
}

export interface SqliteHardwareProtocolUdpTargetCatalogOptionsV1 {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export type HardwareProtocolUdpTargetCatalogErrorCodeV1 =
  | "invalid_target"
  | "target_not_found"
  | "revision_conflict"
  | "already_revoked";

export class HardwareProtocolUdpTargetCatalogError extends Error {
  constructor(readonly code: HardwareProtocolUdpTargetCatalogErrorCodeV1, message: string) {
    super(message);
    this.name = "HardwareProtocolUdpTargetCatalogError";
  }
}

/** Durable target/profile records shared by the BACnet/IP and CoAP UDP workbenches. */
export class SqliteHardwareProtocolUdpTargetCatalog {
  readonly database: DatabaseSync;
  readonly #ownsDatabase: boolean;

  constructor(options: SqliteHardwareProtocolUdpTargetCatalogOptionsV1 = {}) {
    if (options.database) {
      this.database = options.database;
      this.#ownsDatabase = false;
    } else {
      const path = options.databasePath ?? ":memory:";
      if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
      this.database = new DatabaseSync(path);
      this.#ownsDatabase = true;
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.applySchema();
  }

  registerTarget(target: HardwareProtocolUdpTargetRegistrationV1, now: string): HardwareProtocolUdpTargetRecordV1 {
    assertTarget(target);
    const existing = this.getTarget(target.targetId);
    if (existing) {
      if (existing.lifecycleStatus === "revoked") {
        throw new HardwareProtocolUdpTargetCatalogError("already_revoked", `UDP target is revoked: ${target.targetId}`);
      }
      if (existing.protocol !== target.protocol || JSON.stringify(existing.profile) !== JSON.stringify(target.profile)) {
        throw new HardwareProtocolUdpTargetCatalogError("revision_conflict", `UDP target already has a different profile: ${target.targetId}`);
      }
      return existing;
    }
    this.database.prepare(`
      INSERT INTO hardware_protocol_udp_target_catalog
        (target_id,protocol,profile_json,lifecycle_status,registered_at,updated_at,revoked_at)
      VALUES (?,?,?,'active',?,?,NULL)
    `).run(target.targetId, target.protocol, JSON.stringify(target.profile), now, now);
    return this.requireTarget(target.targetId);
  }

  replaceTarget(target: HardwareProtocolUdpTargetReplacementV1, now: string): HardwareProtocolUdpTargetRecordV1 {
    assertTarget(target);
    const current = this.requireTarget(target.targetId);
    if (current.lifecycleStatus === "revoked") {
      throw new HardwareProtocolUdpTargetCatalogError("already_revoked", `UDP target is revoked: ${target.targetId}`);
    }
    if (current.protocol !== target.protocol || current.profile.connectionRevision !== target.expectedConnectionRevision) {
      throw new HardwareProtocolUdpTargetCatalogError("revision_conflict", `UDP target revision changed: ${target.targetId}`);
    }
    const result = this.database.prepare(`
      UPDATE hardware_protocol_udp_target_catalog
      SET protocol=?, profile_json=?, updated_at=?
      WHERE target_id=? AND lifecycle_status='active' AND profile_json=?
    `).run(target.protocol, JSON.stringify(target.profile), now, target.targetId, JSON.stringify(current.profile));
    if (result.changes !== 1) {
      throw new HardwareProtocolUdpTargetCatalogError("revision_conflict", `UDP target revision changed: ${target.targetId}`);
    }
    return this.requireTarget(target.targetId);
  }

  revokeTarget(targetId: string, expectedConnectionRevision: string, now: string): HardwareProtocolUdpTargetRecordV1 {
    if (!isTargetId(targetId) || !isNonEmpty(expectedConnectionRevision)) {
      throw new HardwareProtocolUdpTargetCatalogError("invalid_target", "UDP target id and revision are invalid");
    }
    const current = this.requireTarget(targetId);
    if (current.lifecycleStatus === "revoked") return current;
    if (current.profile.connectionRevision !== expectedConnectionRevision) {
      throw new HardwareProtocolUdpTargetCatalogError("revision_conflict", `UDP target revision changed: ${targetId}`);
    }
    const result = this.database.prepare(`
      UPDATE hardware_protocol_udp_target_catalog
      SET lifecycle_status='revoked', revoked_at=?, updated_at=?
      WHERE target_id=? AND lifecycle_status='active' AND profile_json=?
    `).run(now, now, targetId, JSON.stringify(current.profile));
    if (result.changes !== 1) {
      throw new HardwareProtocolUdpTargetCatalogError("revision_conflict", `UDP target revision changed: ${targetId}`);
    }
    return this.requireTarget(targetId);
  }

  getTarget(targetId: string): HardwareProtocolUdpTargetRecordV1 | undefined {
    if (!isTargetId(targetId)) return undefined;
    const row = this.database.prepare(`
      SELECT target_id,protocol,profile_json,lifecycle_status,registered_at,updated_at,revoked_at
      FROM hardware_protocol_udp_target_catalog WHERE target_id=?
    `).get(targetId) as Row | undefined;
    return row ? mapTarget(row) : undefined;
  }

  listTargets(options: { readonly includeRevoked?: boolean } = {}): readonly HardwareProtocolUdpTargetRecordV1[] {
    const query = options.includeRevoked
      ? `SELECT target_id,protocol,profile_json,lifecycle_status,registered_at,updated_at,revoked_at FROM hardware_protocol_udp_target_catalog ORDER BY target_id`
      : `SELECT target_id,protocol,profile_json,lifecycle_status,registered_at,updated_at,revoked_at FROM hardware_protocol_udp_target_catalog WHERE lifecycle_status='active' ORDER BY target_id`;
    return (this.database.prepare(query).all() as unknown as Row[]).map(mapTarget);
  }

  close(): void {
    if (this.#ownsDatabase) this.database.close();
  }

  private requireTarget(targetId: string): HardwareProtocolUdpTargetRecordV1 {
    const target = this.getTarget(targetId);
    if (!target) throw new HardwareProtocolUdpTargetCatalogError("target_not_found", `UDP target is not registered: ${targetId}`);
    return target;
  }

  private applySchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS hardware_protocol_udp_target_catalog (
        target_id TEXT PRIMARY KEY,
        protocol TEXT NOT NULL CHECK (protocol IN ('bacnet-ip','coap')),
        profile_json TEXT NOT NULL,
        lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active','revoked')),
        registered_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        revoked_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_hardware_protocol_udp_target_status
        ON hardware_protocol_udp_target_catalog(lifecycle_status, target_id);
    `);
  }
}

interface Row {
  readonly target_id: string;
  readonly protocol: string;
  readonly profile_json: string;
  readonly lifecycle_status: string;
  readonly registered_at: string;
  readonly updated_at: string;
  readonly revoked_at: string | null;
}

function mapTarget(row: Row): HardwareProtocolUdpTargetRecordV1 {
  const target = {
    targetId: row.target_id,
    protocol: row.protocol,
    profile: parseProfile(row.profile_json),
    lifecycleStatus: row.lifecycle_status,
    registeredAt: row.registered_at,
    updatedAt: row.updated_at,
    ...(row.revoked_at === null ? {} : { revokedAt: row.revoked_at }),
  };
  if ((target.protocol !== "bacnet-ip" && target.protocol !== "coap")
    || (target.lifecycleStatus !== "active" && target.lifecycleStatus !== "revoked")) {
    throw new HardwareProtocolUdpTargetCatalogError("invalid_target", "Persisted UDP target is invalid");
  }
  return target as HardwareProtocolUdpTargetRecordV1;
}

function parseProfile(value: string): HardwareProtocolUdpConnectionProfileV1 {
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { throw new HardwareProtocolUdpTargetCatalogError("invalid_target", "Persisted UDP profile is invalid"); }
  if (!isHardwareProtocolUdpConnectionProfileV1(parsed)) {
    throw new HardwareProtocolUdpTargetCatalogError("invalid_target", "Persisted UDP profile is invalid");
  }
  return parsed;
}

function assertTarget(target: Pick<HardwareProtocolUdpTargetRegistrationV1, "targetId" | "protocol" | "profile">): void {
  if (!isTargetId(target.targetId) || (target.protocol !== "bacnet-ip" && target.protocol !== "coap")
    || !isHardwareProtocolUdpConnectionProfileV1(target.profile)) {
    throw new HardwareProtocolUdpTargetCatalogError("invalid_target", "UDP target is invalid");
  }
}

function isTargetId(value: unknown): value is string {
  return isNonEmpty(value) && value.length <= 128 && /^[A-Za-z0-9._:-]+$/u.test(value);
}

function isNonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}
