import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isLingServerSignalingFrameV1,
  isLingServerSignalingPresenceV1,
  isLingServerSignalingSessionV1,
  type LingServerSignalingFrameV1,
  type LingServerSignalingPresenceV1,
  type LingServerSignalingSessionV1,
} from "@ling-stack/contracts";
import {
  LingServerSignalingStoreError,
  type LingServerSignalingStoreV1,
} from "../../ling-server-signaling.js";

export interface SqliteLingServerSignalingStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable signaling sessions, frames and presence. Raw SDP/candidates are retained only for bounded resume. */
export class SqliteLingServerSignalingStore implements LingServerSignalingStoreV1 {
  readonly database: DatabaseSync;

  constructor(options: SqliteLingServerSignalingStoreOptions = {}) {
    if (options.database) this.database = options.database;
    else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS ling_server_signaling_sessions (
        session_id TEXT PRIMARY KEY NOT NULL,
        server_id TEXT NOT NULL,
        state TEXT NOT NULL,
        revision INTEGER NOT NULL,
        last_sequence INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        session_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ling_server_signaling_sessions_expiry
        ON ling_server_signaling_sessions(expires_at, state);
      CREATE INDEX IF NOT EXISTS idx_ling_server_pending_peers ON ling_server_signaling_sessions (
        json_extract(session_json,'$.responderPeerId'), json_extract(session_json,'$.initiatorPeerId'), expires_at
      ) WHERE state IN ('awaiting_offer','answer_pending');
      CREATE TABLE IF NOT EXISTS ling_server_signaling_frames (
        session_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        from_peer_id TEXT NOT NULL,
        nonce TEXT NOT NULL,
        frame_json TEXT NOT NULL,
        PRIMARY KEY(session_id, sequence),
        UNIQUE(session_id, from_peer_id, nonce)
      );
      CREATE INDEX IF NOT EXISTS idx_ling_server_signaling_frames_page
        ON ling_server_signaling_frames(session_id, sequence);
      CREATE TABLE IF NOT EXISTS ling_server_signaling_presence (
        peer_id TEXT PRIMARY KEY NOT NULL,
        revision INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        presence_json TEXT NOT NULL
      );
    `);
  }

  readSession(sessionId: string): LingServerSignalingSessionV1 | undefined {
    const row = this.database.prepare("SELECT session_json FROM ling_server_signaling_sessions WHERE session_id=?").get(sessionId) as Row | undefined;
    return row ? parseSession(row.session_json) : undefined;
  }

  listSessions(): readonly LingServerSignalingSessionV1[] {
    return (this.database.prepare("SELECT session_json FROM ling_server_signaling_sessions ORDER BY session_id").all() as Row[])
      .map(row => parseSession(row.session_json));
  }

  listPendingInvitations(from: string, fromEpoch: number, to: string, toEpoch: number, now: string, limit: number) {
    const rows = this.database.prepare(`
      SELECT session_json FROM ling_server_signaling_sessions WHERE state IN ('awaiting_offer','answer_pending')
        AND json_extract(session_json,'$.responderPeerId')=? AND json_extract(session_json,'$.initiatorPeerId')=?
        AND json_extract(session_json,'$.responderPeerEpoch')=? AND json_extract(session_json,'$.initiatorPeerEpoch')=? AND expires_at>?
      ORDER BY json_extract(session_json,'$.createdAt') DESC, session_id LIMIT ?
    `).all(to, from, toEpoch, fromEpoch, now, limit) as Row[];
    return rows.map(row => parseSession(row.session_json));
  }

  writeSession(session: LingServerSignalingSessionV1): void {
    assertSession(session);
    const current = this.readSession(session.sessionId);
    if (current && session.revision !== current.revision + 1) throw new LingServerSignalingStoreError("conflict", "signaling session revision changed");
    if (!current && session.revision !== 1) throw new LingServerSignalingStoreError("conflict", "new signaling session must start at revision one");
    this.database.prepare(`
      INSERT INTO ling_server_signaling_sessions(session_id,server_id,state,revision,last_sequence,expires_at,session_json)
      VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(session_id) DO UPDATE SET
        server_id=excluded.server_id,
        state=excluded.state,
        revision=excluded.revision,
        last_sequence=excluded.last_sequence,
        expires_at=excluded.expires_at,
        session_json=excluded.session_json
    `).run(session.sessionId, session.serverId, session.state, session.revision, session.lastSequence, session.expiresAt, JSON.stringify(session));
  }

  readFrameByNonce(sessionId: string, fromPeerId: string, nonce: string): LingServerSignalingFrameV1 | undefined {
    const row = this.database.prepare("SELECT frame_json FROM ling_server_signaling_frames WHERE session_id=? AND from_peer_id=? AND nonce=?")
      .get(sessionId, fromPeerId, nonce) as Row | undefined;
    return row ? parseFrame(row.frame_json) : undefined;
  }

  appendFrame(frame: LingServerSignalingFrameV1, session: LingServerSignalingSessionV1): void {
    assertFrame(frame);
    assertSession(session);
    if (frame.sessionId !== session.sessionId || frame.sequence !== session.lastSequence) {
      throw new LingServerSignalingStoreError("invalid_record", "signaling frame and session do not match");
    }
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const current = this.readSession(session.sessionId);
      if (!current || session.revision !== current.revision + 1 || session.lastSequence !== current.lastSequence + 1) {
        throw new LingServerSignalingStoreError("conflict", "signaling frame append is stale");
      }
      const duplicate = this.readFrameByNonce(frame.sessionId, frame.fromPeerId, frame.nonce);
      if (duplicate) throw new LingServerSignalingStoreError("conflict", "signaling frame nonce already exists");
      this.database.prepare("INSERT INTO ling_server_signaling_frames(session_id,sequence,from_peer_id,nonce,frame_json) VALUES(?,?,?,?,?)")
        .run(frame.sessionId, frame.sequence, frame.fromPeerId, frame.nonce, JSON.stringify(frame));
      this.database.prepare(`
        UPDATE ling_server_signaling_sessions SET
          server_id=?,state=?,revision=?,last_sequence=?,expires_at=?,session_json=?
        WHERE session_id=?
      `).run(session.serverId, session.state, session.revision, session.lastSequence, session.expiresAt, JSON.stringify(session), session.sessionId);
      this.database.exec("COMMIT;");
    } catch (error) {
      this.database.exec("ROLLBACK;");
      if (error instanceof LingServerSignalingStoreError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE|constraint/i.test(message)) throw new LingServerSignalingStoreError("conflict", "signaling frame identity already exists");
      throw error;
    }
  }

  listFrames(sessionId: string, afterSequence: number, limit: number): readonly LingServerSignalingFrameV1[] {
    const rows = this.database.prepare(`
      SELECT frame_json FROM ling_server_signaling_frames
      WHERE session_id=? AND sequence>?
      ORDER BY sequence LIMIT ?
    `).all(sessionId, afterSequence, limit + 1) as Row[];
    return rows.map(row => parseFrame(row.frame_json));
  }

  readPresence(peerId: string): LingServerSignalingPresenceV1 | undefined {
    const row = this.database.prepare("SELECT presence_json FROM ling_server_signaling_presence WHERE peer_id=?").get(peerId) as Row | undefined;
    return row ? parsePresence(row.presence_json) : undefined;
  }

  writePresence(presence: LingServerSignalingPresenceV1): void {
    assertPresence(presence);
    const current = this.readPresence(presence.peerId);
    if (current && presence.revision !== current.revision + 1) throw new LingServerSignalingStoreError("conflict", "signaling presence revision changed");
    if (!current && presence.revision !== 1) throw new LingServerSignalingStoreError("conflict", "new signaling presence must start at revision one");
    this.database.prepare(`
      INSERT INTO ling_server_signaling_presence(peer_id,revision,expires_at,presence_json)
      VALUES(?,?,?,?)
      ON CONFLICT(peer_id) DO UPDATE SET
        revision=excluded.revision,
        expires_at=excluded.expires_at,
        presence_json=excluded.presence_json
    `).run(presence.peerId, presence.revision, presence.expiresAt, JSON.stringify(presence));
  }

  close(): void { this.database.close(); }
}

function parseJson(raw: SQLOutputValue, label: string): unknown {
  if (typeof raw !== "string") throw new LingServerSignalingStoreError("invalid_storage", `${label} is not text`);
  try { return JSON.parse(raw) as unknown; }
  catch (error) { throw new LingServerSignalingStoreError("invalid_storage", `${label} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`); }
}

function parseSession(raw: SQLOutputValue): LingServerSignalingSessionV1 {
  const value = parseJson(raw, "signaling session");
  assertSession(value);
  return value;
}

function parseFrame(raw: SQLOutputValue): LingServerSignalingFrameV1 {
  const value = parseJson(raw, "signaling frame");
  assertFrame(value);
  return value;
}

function parsePresence(raw: SQLOutputValue): LingServerSignalingPresenceV1 {
  const value = parseJson(raw, "signaling presence");
  assertPresence(value);
  return value;
}

function assertSession(value: unknown): asserts value is LingServerSignalingSessionV1 {
  if (!isLingServerSignalingSessionV1(value)) throw new LingServerSignalingStoreError("invalid_record", "signaling session is invalid");
}

function assertFrame(value: unknown): asserts value is LingServerSignalingFrameV1 {
  if (!isLingServerSignalingFrameV1(value)) throw new LingServerSignalingStoreError("invalid_record", "signaling frame is invalid");
}

function assertPresence(value: unknown): asserts value is LingServerSignalingPresenceV1 {
  if (!isLingServerSignalingPresenceV1(value)) throw new LingServerSignalingStoreError("invalid_record", "signaling presence is invalid");
}
