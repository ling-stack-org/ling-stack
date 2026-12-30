import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isLingServerRelayChannelV1,
  isLingServerRelayFrameV1,
  type LingServerRelayChannelV1,
  type LingServerRelayFrameV1,
} from "@ling-stack/contracts";
import {
  LingServerRelayStoreError,
  type LingServerRelayStoreV1,
} from "../../ling-server-relay.js";

export interface SqliteLingServerRelayStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/** Durable opaque relay channels and frames for a single control database. */
export class SqliteLingServerRelayStore implements LingServerRelayStoreV1 {
  readonly database: DatabaseSync;

  constructor(options: SqliteLingServerRelayStoreOptions = {}) {
    if (options.database) this.database = options.database;
    else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS ling_server_relay_channels (
        relay_id TEXT PRIMARY KEY NOT NULL,
        server_id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        last_server_sequence INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        channel_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ling_server_relay_channels_expiry
        ON ling_server_relay_channels(expires_at);
      CREATE TABLE IF NOT EXISTS ling_server_relay_frames (
        relay_id TEXT NOT NULL,
        server_sequence INTEGER NOT NULL,
        from_peer_id TEXT NOT NULL,
        nonce TEXT NOT NULL,
        frame_json TEXT NOT NULL,
        PRIMARY KEY(relay_id, server_sequence),
        UNIQUE(relay_id, from_peer_id, nonce)
      );
      CREATE INDEX IF NOT EXISTS idx_ling_server_relay_frames_page
        ON ling_server_relay_frames(relay_id, server_sequence);
    `);
  }

  readChannel(relayId: string): LingServerRelayChannelV1 | undefined {
    const row = this.database.prepare("SELECT channel_json FROM ling_server_relay_channels WHERE relay_id=?")
      .get(relayId) as Row | undefined;
    return row ? parseChannel(row.channel_json) : undefined;
  }

  listChannels(): readonly LingServerRelayChannelV1[] {
    return (this.database.prepare("SELECT channel_json FROM ling_server_relay_channels ORDER BY relay_id").all() as Row[])
      .map(row => parseChannel(row.channel_json));
  }

  writeChannel(channel: LingServerRelayChannelV1): void {
    assertChannel(channel);
    const current = this.readChannel(channel.relayId);
    if (current && channel.revision !== current.revision + 1) {
      throw new LingServerRelayStoreError("conflict", "relay channel revision changed");
    }
    if (!current && channel.revision !== 1) {
      throw new LingServerRelayStoreError("conflict", "new relay channel must start at revision one");
    }
    this.database.prepare(`
      INSERT INTO ling_server_relay_channels(relay_id,server_id,revision,last_server_sequence,expires_at,channel_json)
      VALUES(?,?,?,?,?,?)
      ON CONFLICT(relay_id) DO UPDATE SET
        server_id=excluded.server_id,
        revision=excluded.revision,
        last_server_sequence=excluded.last_server_sequence,
        expires_at=excluded.expires_at,
        channel_json=excluded.channel_json
    `).run(channel.relayId, channel.serverId, channel.revision, channel.lastServerSequence, channel.expiresAt, JSON.stringify(channel));
  }

  readFrameByNonce(relayId: string, fromPeerId: string, nonce: string): LingServerRelayFrameV1 | undefined {
    const row = this.database.prepare(
      "SELECT frame_json FROM ling_server_relay_frames WHERE relay_id=? AND from_peer_id=? AND nonce=?",
    ).get(relayId, fromPeerId, nonce) as Row | undefined;
    return row ? parseFrame(row.frame_json) : undefined;
  }

  appendFrame(frame: LingServerRelayFrameV1, channel: LingServerRelayChannelV1): void {
    assertFrame(frame);
    assertChannel(channel);
    if (frame.relayId !== channel.relayId || frame.serverSequence !== channel.lastServerSequence) {
      throw new LingServerRelayStoreError("invalid_record", "relay frame and channel do not match");
    }
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const current = this.readChannel(channel.relayId);
      if (!current || channel.revision !== current.revision + 1 || channel.lastServerSequence !== current.lastServerSequence + 1) {
        throw new LingServerRelayStoreError("conflict", "relay frame append is stale");
      }
      if (this.readFrameByNonce(frame.relayId, frame.fromPeerId, frame.nonce)) {
        throw new LingServerRelayStoreError("conflict", "relay frame nonce already exists");
      }
      this.database.prepare(
        "INSERT INTO ling_server_relay_frames(relay_id,server_sequence,from_peer_id,nonce,frame_json) VALUES(?,?,?,?,?)",
      ).run(frame.relayId, frame.serverSequence, frame.fromPeerId, frame.nonce, JSON.stringify(frame));
      this.database.prepare(`
        UPDATE ling_server_relay_channels SET
          server_id=?,revision=?,last_server_sequence=?,expires_at=?,channel_json=?
        WHERE relay_id=?
      `).run(channel.serverId, channel.revision, channel.lastServerSequence, channel.expiresAt, JSON.stringify(channel), channel.relayId);
      this.database.exec("COMMIT;");
    } catch (error) {
      this.database.exec("ROLLBACK;");
      if (error instanceof LingServerRelayStoreError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE|constraint/i.test(message)) throw new LingServerRelayStoreError("conflict", "relay frame identity already exists");
      throw error;
    }
  }

  listFrames(relayId: string, afterServerSequence: number, limit: number): readonly LingServerRelayFrameV1[] {
    const rows = this.database.prepare(`
      SELECT frame_json FROM ling_server_relay_frames
      WHERE relay_id=? AND server_sequence>?
      ORDER BY server_sequence LIMIT ?
    `).all(relayId, afterServerSequence, limit + 1) as Row[];
    return rows.map(row => parseFrame(row.frame_json));
  }

  close(): void { this.database.close(); }
}

function parseJson(raw: SQLOutputValue, label: string): unknown {
  if (typeof raw !== "string") throw new LingServerRelayStoreError("invalid_record", `${label} is not text`);
  try { return JSON.parse(raw) as unknown; }
  catch (error) { throw new LingServerRelayStoreError("invalid_record", `${label} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`); }
}

function parseChannel(raw: SQLOutputValue): LingServerRelayChannelV1 {
  const value = parseJson(raw, "relay channel");
  assertChannel(value);
  return value;
}

function parseFrame(raw: SQLOutputValue): LingServerRelayFrameV1 {
  const value = parseJson(raw, "relay frame");
  assertFrame(value);
  return value;
}

function assertChannel(value: unknown): asserts value is LingServerRelayChannelV1 {
  if (!isLingServerRelayChannelV1(value)) throw new LingServerRelayStoreError("invalid_record", "relay channel is invalid");
}

function assertFrame(value: unknown): asserts value is LingServerRelayFrameV1 {
  if (!isLingServerRelayFrameV1(value)) throw new LingServerRelayStoreError("invalid_record", "relay frame is invalid");
}
