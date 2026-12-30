import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isPcMobileSignedTransportEnvelopeV1,
  type PcMobileSignedTransportEnvelopeV1,
} from "@ling-stack/contracts";
import {
  PcMobileSignedTransportError,
  type PcMobileSignedTransportOutboxStoreV1,
  type PcMobileSignedTransportStoreV1,
} from "../../pc-mobile-signed-transport.js";

export interface SqlitePcMobileSignedTransportStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable nonce and sender-sequence fencing for signed PC-Mobile envelopes. */
export class SqlitePcMobileSignedTransportStore implements PcMobileSignedTransportStoreV1, PcMobileSignedTransportOutboxStoreV1 {
  readonly database: DatabaseSync;

  constructor(options: SqlitePcMobileSignedTransportStoreOptions = {}) {
    if (options.database) this.database = options.database;
    else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS pc_mobile_signed_transport_envelopes (
        collaboration_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        nonce TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        digest TEXT NOT NULL,
        envelope_json TEXT NOT NULL,
        PRIMARY KEY(collaboration_id, sender_id, nonce),
        UNIQUE(collaboration_id, sender_id, sequence)
      );
      CREATE INDEX IF NOT EXISTS idx_pc_mobile_signed_transport_sequence
        ON pc_mobile_signed_transport_envelopes(collaboration_id, sender_id, sequence);
      CREATE TABLE IF NOT EXISTS pc_mobile_signed_transport_outbox (
        transport_id TEXT PRIMARY KEY NOT NULL,
        collaboration_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        envelope_json TEXT NOT NULL CHECK(json_valid(envelope_json)),
        UNIQUE(collaboration_id, sender_id, sequence)
      );
      CREATE INDEX IF NOT EXISTS idx_pc_mobile_signed_transport_outbox_sequence
        ON pc_mobile_signed_transport_outbox(collaboration_id, sender_id, sequence);
      CREATE TABLE IF NOT EXISTS pc_mobile_signed_transport_outbox_sequences (
        collaboration_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        last_sequence INTEGER NOT NULL,
        PRIMARY KEY(collaboration_id, sender_id)
      );
    `);
  }

  readNonce(collaborationId: string, senderId: string, nonce: string): PcMobileSignedTransportEnvelopeV1 | undefined {
    const row = this.database.prepare(`
      SELECT envelope_json FROM pc_mobile_signed_transport_envelopes
      WHERE collaboration_id=? AND sender_id=? AND nonce=?
    `).get(collaborationId, senderId, nonce) as Row | undefined;
    return row ? parseEnvelope(row.envelope_json) : undefined;
  }

  readLastSequence(collaborationId: string, senderId: string): number {
    const row = this.database.prepare(`
      SELECT COALESCE(MAX(sequence), 0) AS last_sequence
      FROM pc_mobile_signed_transport_envelopes
      WHERE collaboration_id=? AND sender_id=?
    `).get(collaborationId, senderId) as Row | undefined;
    const value = row?.last_sequence ?? 0;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
      throw new PcMobileSignedTransportError("sequence_conflict", "stored transport sequence is invalid");
    }
    return value;
  }

  append(envelope: PcMobileSignedTransportEnvelopeV1, digest: string): void {
    if (!isPcMobileSignedTransportEnvelopeV1(envelope) || !digest) {
      throw new PcMobileSignedTransportError("invalid_envelope", "signed transport envelope is invalid");
    }
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const existing = this.database.prepare(`
        SELECT digest FROM pc_mobile_signed_transport_envelopes
        WHERE collaboration_id=? AND sender_id=? AND nonce=?
      `).get(envelope.collaborationId, envelope.senderId, envelope.nonce) as Row | undefined;
      if (existing) {
        if (existing.digest !== digest) throw new PcMobileSignedTransportError("replay_conflict", "transport nonce is bound to another envelope");
        this.database.exec("COMMIT;");
        return;
      }
      const last = this.readLastSequence(envelope.collaborationId, envelope.senderId);
      if (envelope.sequence <= last) throw new PcMobileSignedTransportError("sequence_conflict", "transport sequence is stale");
      this.database.prepare(`
        INSERT INTO pc_mobile_signed_transport_envelopes(collaboration_id,sender_id,nonce,sequence,digest,envelope_json)
        VALUES(?,?,?,?,?,?)
      `).run(envelope.collaborationId, envelope.senderId, envelope.nonce, envelope.sequence, digest, JSON.stringify(envelope));
      this.database.exec("COMMIT;");
    } catch (error) {
      this.database.exec("ROLLBACK;");
      if (error instanceof PcMobileSignedTransportError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE|constraint/i.test(message)) throw new PcMobileSignedTransportError("sequence_conflict", "transport sequence changed concurrently");
      throw error;
    }
  }

  readLastOutgoingSequence(collaborationId: string, senderId: string): number {
    const row = this.database.prepare(`
      SELECT COALESCE(last_sequence, 0) AS last_sequence
      FROM pc_mobile_signed_transport_outbox_sequences
      WHERE collaboration_id=? AND sender_id=?
    `).get(collaborationId, senderId) as Row | undefined;
    return row ? readSequence(row.last_sequence) : 0;
  }

  enqueueOutgoing(envelope: PcMobileSignedTransportEnvelopeV1): void {
    if (!isPcMobileSignedTransportEnvelopeV1(envelope)) {
      throw new PcMobileSignedTransportError("invalid_envelope", "signed transport envelope is invalid");
    }
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const existing = this.database.prepare("SELECT envelope_json FROM pc_mobile_signed_transport_outbox WHERE transport_id=?")
        .get(envelope.transportId) as Row | undefined;
      if (existing) {
        if (existing.envelope_json !== JSON.stringify(envelope)) throw new PcMobileSignedTransportError("replay_conflict", "transport id is bound to another envelope");
        this.database.exec("COMMIT;");
        return;
      }
      const last = this.readLastOutgoingSequence(envelope.collaborationId, envelope.senderId);
      if (envelope.sequence <= last) throw new PcMobileSignedTransportError("sequence_conflict", "outgoing transport sequence is stale");
      this.database.prepare(`
        INSERT INTO pc_mobile_signed_transport_outbox_sequences(collaboration_id,sender_id,last_sequence)
        VALUES(?,?,?)
        ON CONFLICT(collaboration_id,sender_id) DO UPDATE SET last_sequence=excluded.last_sequence
      `).run(envelope.collaborationId, envelope.senderId, envelope.sequence);
      this.database.prepare(`
        INSERT INTO pc_mobile_signed_transport_outbox(transport_id,collaboration_id,sender_id,sequence,envelope_json)
        VALUES(?,?,?,?,?)
      `).run(envelope.transportId, envelope.collaborationId, envelope.senderId, envelope.sequence, JSON.stringify(envelope));
      this.database.exec("COMMIT;");
    } catch (error) {
      this.database.exec("ROLLBACK;");
      if (error instanceof PcMobileSignedTransportError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE|constraint/i.test(message)) throw new PcMobileSignedTransportError("sequence_conflict", "outgoing transport sequence changed concurrently");
      throw error;
    }
  }

  listPendingOutgoing(collaborationId: string, senderId: string): readonly PcMobileSignedTransportEnvelopeV1[] {
    return (this.database.prepare(`
      SELECT envelope_json FROM pc_mobile_signed_transport_outbox
      WHERE collaboration_id=? AND sender_id=? ORDER BY sequence ASC
    `).all(collaborationId, senderId) as Row[]).map(row => parseEnvelope(row.envelope_json));
  }

  listPendingOutgoingCollaborations(senderId: string): readonly string[] {
    return (this.database.prepare(`
      SELECT DISTINCT collaboration_id FROM pc_mobile_signed_transport_outbox
      WHERE sender_id=? ORDER BY collaboration_id ASC
    `).all(senderId) as Row[]).flatMap(row => typeof row.collaboration_id === "string" ? [row.collaboration_id] : []);
  }

  markOutgoingDelivered(transportId: string): void {
    this.database.prepare("DELETE FROM pc_mobile_signed_transport_outbox WHERE transport_id=?").run(transportId);
  }

  close(): void { this.database.close(); }
}

function parseEnvelope(raw: SQLOutputValue): PcMobileSignedTransportEnvelopeV1 {
  if (typeof raw !== "string") throw new PcMobileSignedTransportError("invalid_envelope", "stored transport envelope is not text");
  let value: unknown;
  try { value = JSON.parse(raw) as unknown; }
  catch (error) { throw new PcMobileSignedTransportError("invalid_envelope", `stored transport envelope is invalid JSON: ${error instanceof Error ? error.message : String(error)}`); }
  if (!isPcMobileSignedTransportEnvelopeV1(value)) throw new PcMobileSignedTransportError("invalid_envelope", "stored transport envelope is invalid");
  return value;
}

function readSequence(value: SQLOutputValue): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new PcMobileSignedTransportError("sequence_conflict", "stored transport sequence is invalid");
  }
  return value;
}
