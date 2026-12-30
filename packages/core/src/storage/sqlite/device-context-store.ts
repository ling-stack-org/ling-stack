import { mkdirSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceContextPackV1,
  isDeviceContextPlanJournalV1,
  isDeviceGraphProposalV1,
  type DeviceContextPackV1,
  type DeviceContextPlanJournalV1,
  type DeviceGraphProposalV1,
} from "@ling-stack/contracts";

import { DeviceContextManagerError, type DeviceContextPlanClaimSlot, type DeviceContextStore } from "../../device-context.js";

export interface SqliteDeviceContextStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export class SqliteDeviceContextStoreError extends Error {
  constructor(readonly code: "invalid_record" | "invalid_storage", message: string) {
    super(message);
    this.name = "SqliteDeviceContextStoreError";
  }
}

type Row = Record<string, SQLOutputValue>;

/** Durable context packs and accepted graph proposals; device output remains untrusted in the stored pack. */
export class SqliteDeviceContextStore implements DeviceContextStore {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceContextStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_context_packs (
        pack_id TEXT PRIMARY KEY NOT NULL,
        revision TEXT NOT NULL,
        provider TEXT NOT NULL,
        built_at TEXT NOT NULL,
        pack_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_graph_proposals (
        proposal_id TEXT PRIMARY KEY NOT NULL,
        context_pack_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        proposal_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_graph_proposals_pack ON device_graph_proposals(context_pack_id, generated_at, proposal_id);
      CREATE TABLE IF NOT EXISTS device_context_plans (
        plan_id TEXT PRIMARY KEY NOT NULL,
        context_pack_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        revision TEXT NOT NULL,
        state TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        plan_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_context_plans_pack ON device_context_plans(context_pack_id, updated_at, plan_id);
      CREATE TABLE IF NOT EXISTS device_context_model_claims (
        plan_id TEXT PRIMARY KEY REFERENCES device_context_plans(plan_id),
        owner TEXT NOT NULL, expires_at INTEGER NOT NULL, input_fingerprint TEXT NOT NULL
      );
    `);
  }

  readPack(packId: string): DeviceContextPackV1 | undefined {
    const row = this.database.prepare("SELECT pack_json FROM device_context_packs WHERE pack_id=?").get(packId) as Row | undefined;
    return row ? parsePack(row.pack_json) : undefined;
  }

  writePack(pack: DeviceContextPackV1): void {
    assertPack(pack);
    this.database.prepare(`
      INSERT INTO device_context_packs(pack_id,revision,provider,built_at,pack_json)
      VALUES(?,?,?,?,?)
      ON CONFLICT(pack_id) DO UPDATE SET
        revision=excluded.revision,
        provider=excluded.provider,
        built_at=excluded.built_at,
        pack_json=excluded.pack_json
    `).run(pack.id, pack.revision, pack.provider, pack.builtAt, JSON.stringify(pack));
  }

  readProposal(proposalId: string): DeviceGraphProposalV1 | undefined {
    const row = this.database.prepare("SELECT proposal_json FROM device_graph_proposals WHERE proposal_id=?").get(proposalId) as Row | undefined;
    return row ? parseProposal(row.proposal_json) : undefined;
  }

  writeProposal(proposal: DeviceGraphProposalV1): void {
    assertProposal(proposal);
    const serialized = JSON.stringify(proposal);
    const inserted = this.database.prepare(`
      INSERT INTO device_graph_proposals(proposal_id,context_pack_id,provider,generated_at,proposal_json)
      VALUES(?,?,?,?,?) ON CONFLICT(proposal_id) DO NOTHING
    `).run(proposal.proposalId, proposal.contextPackId, proposal.provider, proposal.generatedAt, serialized);
    if (inserted.changes === 0 && !isDeepStrictEqual(this.readProposal(proposal.proposalId), JSON.parse(serialized))) {
      throw new DeviceContextManagerError("invalid_proposal", "The proposal ID already belongs to another review.");
    }
  }

  readPlan(planId: string): DeviceContextPlanJournalV1 | undefined {
    const row = this.database.prepare("SELECT plan_json FROM device_context_plans WHERE plan_id=?").get(planId) as Row | undefined;
    return row ? parsePlan(row.plan_json) : undefined;
  }

  withModelPlanClaim<T>(planId: string, update: (slot: DeviceContextPlanClaimSlot) => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const row = this.database.prepare("SELECT owner,expires_at,input_fingerprint FROM device_context_model_claims WHERE plan_id=?").get(planId);
      const claim = row && { owner: String(row.owner), expiresAt: Number(row.expires_at), inputFingerprint: String(row.input_fingerprint) };
      const slot: DeviceContextPlanClaimSlot = { claim };
      const result = update(slot);
      if (slot.claim !== claim) {
        if (slot.claim) {
          this.database.prepare(`INSERT INTO device_context_model_claims(plan_id,owner,expires_at,input_fingerprint) VALUES(?,?,?,?)
            ON CONFLICT(plan_id) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at,input_fingerprint=excluded.input_fingerprint`)
            .run(planId, slot.claim.owner, slot.claim.expiresAt, slot.claim.inputFingerprint);
        } else {
          this.database.prepare("DELETE FROM device_context_model_claims WHERE plan_id=?").run(planId);
        }
      }
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  writePlan(plan: DeviceContextPlanJournalV1): void {
    assertPlan(plan);
    this.database.prepare(`
      INSERT INTO device_context_plans(plan_id,context_pack_id,provider,revision,state,updated_at,plan_json)
      VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(plan_id) DO UPDATE SET
        context_pack_id=excluded.context_pack_id,
        provider=excluded.provider,
        revision=excluded.revision,
        state=excluded.state,
        updated_at=excluded.updated_at,
        plan_json=excluded.plan_json
    `).run(plan.planId, plan.contextPackId, plan.provider, plan.revision, plan.state, plan.updatedAt, JSON.stringify(plan));
  }

  withAtomic<T>(operation: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.database.close();
  }
}

function assertPack(value: DeviceContextPackV1): void {
  if (!isDeviceContextPackV1(value)) throw new SqliteDeviceContextStoreError("invalid_record", "device context pack is invalid");
}

function assertProposal(value: DeviceGraphProposalV1): void {
  if (!isDeviceGraphProposalV1(value)) throw new SqliteDeviceContextStoreError("invalid_record", "device graph proposal is invalid");
}

function assertPlan(value: DeviceContextPlanJournalV1): void {
  if (!isDeviceContextPlanJournalV1(value)) throw new SqliteDeviceContextStoreError("invalid_record", "device context plan is invalid");
}

function parsePack(raw: SQLOutputValue): DeviceContextPackV1 {
  const value = parseJson(raw, "device context pack");
  assertPack(value as DeviceContextPackV1);
  return value as DeviceContextPackV1;
}

function parseProposal(raw: SQLOutputValue): DeviceGraphProposalV1 {
  const value = parseJson(raw, "device graph proposal");
  assertProposal(value as DeviceGraphProposalV1);
  return value as DeviceGraphProposalV1;
}

function parsePlan(raw: SQLOutputValue): DeviceContextPlanJournalV1 {
  const value = parseJson(raw, "device context plan");
  assertPlan(value as DeviceContextPlanJournalV1);
  return value as DeviceContextPlanJournalV1;
}

function parseJson(raw: SQLOutputValue, label: string): unknown {
  if (typeof raw !== "string") throw new SqliteDeviceContextStoreError("invalid_storage", `stored ${label} is not JSON`);
  try {
    return JSON.parse(raw);
  } catch {
    throw new SqliteDeviceContextStoreError("invalid_storage", `stored ${label} contains invalid JSON`);
  }
}
