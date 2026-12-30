import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceSafetyAttemptV1,
  isDeviceSecretUseAuditV1,
  type DeviceSafetyAttemptV1,
  type DeviceSecretUseAuditV1,
} from "@ling-stack/contracts";

import type { DeviceSafetyStore } from "../../device-safety.js";

export interface SqliteDeviceSafetyStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export class SqliteDeviceSafetyStoreError extends Error {
  constructor(readonly code: "invalid_record" | "invalid_storage", message: string) {
    super(message);
    this.name = "SqliteDeviceSafetyStoreError";
  }
}

type Row = Record<string, SQLOutputValue>;

/** Durable safety attempt and secret-use audit storage; secret values never enter this store. */
export class SqliteDeviceSafetyStore implements DeviceSafetyStore {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceSafetyStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_safety_attempts (
        action_id TEXT PRIMARY KEY NOT NULL,
        target_device_id TEXT NOT NULL,
        state TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        attempt_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_safety_attempts_target
        ON device_safety_attempts(target_device_id, state, updated_at);
      CREATE TABLE IF NOT EXISTS device_secret_use_audits (
        audit_id TEXT PRIMARY KEY NOT NULL,
        action_id TEXT NOT NULL,
        target_device_id TEXT NOT NULL,
        secret_ref TEXT NOT NULL,
        state TEXT NOT NULL,
        requested_at TEXT NOT NULL,
        audit_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_secret_use_audits_action
        ON device_secret_use_audits(action_id, requested_at, audit_id);
    `);
  }

  readAttempt(actionId: string): DeviceSafetyAttemptV1 | undefined {
    const row = this.database.prepare("SELECT attempt_json FROM device_safety_attempts WHERE action_id=?").get(actionId) as Row | undefined;
    return row ? parseAttempt(row.attempt_json) : undefined;
  }

  writeAttempt(attempt: DeviceSafetyAttemptV1): void {
    assertAttempt(attempt);
    this.database.prepare(`
      INSERT INTO device_safety_attempts(action_id,target_device_id,state,updated_at,attempt_json)
      VALUES(?,?,?,?,?)
      ON CONFLICT(action_id) DO UPDATE SET
        target_device_id=excluded.target_device_id,
        state=excluded.state,
        updated_at=excluded.updated_at,
        attempt_json=excluded.attempt_json
    `).run(
      attempt.action.actionId,
      attempt.action.targetDeviceId,
      attempt.state,
      attempt.updatedAt,
      JSON.stringify(attempt),
    );
  }

  readAudit(auditId: string): DeviceSecretUseAuditV1 | undefined {
    const row = this.database.prepare("SELECT audit_json FROM device_secret_use_audits WHERE audit_id=?").get(auditId) as Row | undefined;
    return row ? parseAudit(row.audit_json) : undefined;
  }

  writeAudit(audit: DeviceSecretUseAuditV1): void {
    assertAudit(audit);
    this.database.prepare(`
      INSERT INTO device_secret_use_audits(audit_id,action_id,target_device_id,secret_ref,state,requested_at,audit_json)
      VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(audit_id) DO UPDATE SET
        action_id=excluded.action_id,
        target_device_id=excluded.target_device_id,
        secret_ref=excluded.secret_ref,
        state=excluded.state,
        requested_at=excluded.requested_at,
        audit_json=excluded.audit_json
    `).run(
      audit.auditId,
      audit.actionId,
      audit.targetDeviceId,
      audit.secretRef,
      audit.state,
      audit.requestedAt,
      JSON.stringify(audit),
    );
  }

  listAudits(actionId: string): readonly DeviceSecretUseAuditV1[] {
    return (this.database.prepare("SELECT audit_json FROM device_secret_use_audits WHERE action_id=? ORDER BY requested_at,audit_id").all(actionId) as Row[])
      .map(row => parseAudit(row.audit_json));
  }

  close(): void {
    this.database.close();
  }
}

function assertAttempt(value: DeviceSafetyAttemptV1): void {
  if (!isDeviceSafetyAttemptV1(value)) throw new SqliteDeviceSafetyStoreError("invalid_record", "device safety attempt is invalid");
  assertNoSecretValues(value);
}

function assertAudit(value: DeviceSecretUseAuditV1): void {
  if (!isDeviceSecretUseAuditV1(value)) throw new SqliteDeviceSafetyStoreError("invalid_record", "device secret-use audit is invalid");
  if (value.valueExposed !== false) throw new SqliteDeviceSafetyStoreError("invalid_record", "secret-use audit cannot expose a value");
}

function assertNoSecretValues(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) assertNoSecretValues(item);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, item] of Object.entries(value)) {
    if (/^(?:value|secretValue|password|token|privateKey|credentialValue)$/iu.test(key)) {
      throw new SqliteDeviceSafetyStoreError("invalid_record", `safety store refuses secret value field: ${key}`);
    }
    assertNoSecretValues(item);
  }
}

function parseAttempt(raw: SQLOutputValue): DeviceSafetyAttemptV1 {
  const value = parseJson(raw, "device safety attempt");
  assertAttempt(value as DeviceSafetyAttemptV1);
  return value as DeviceSafetyAttemptV1;
}

function parseAudit(raw: SQLOutputValue): DeviceSecretUseAuditV1 {
  const value = parseJson(raw, "device secret-use audit");
  assertAudit(value as DeviceSecretUseAuditV1);
  return value as DeviceSecretUseAuditV1;
}

function parseJson(raw: SQLOutputValue, label: string): unknown {
  if (typeof raw !== "string") throw new SqliteDeviceSafetyStoreError("invalid_storage", `stored ${label} is not JSON`);
  try {
    return JSON.parse(raw);
  } catch {
    throw new SqliteDeviceSafetyStoreError("invalid_storage", `stored ${label} contains invalid JSON`);
  }
}
