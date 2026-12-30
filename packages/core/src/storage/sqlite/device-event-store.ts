import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceEventEnvelopeV1,
  isDeviceEventSnapshotV1,
  type DeviceEventEnvelopeV1,
  type DeviceEventSnapshotV1,
} from "@ling-stack/contracts";

export interface SqliteDeviceEventStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
  /** Skip schema creation when opening an already-created owner journal read-only. */
  readonly initializeSchema?: boolean;
}

export type SqliteDeviceEventAppendResult =
  | { readonly status: "appended"; readonly event: DeviceEventEnvelopeV1 }
  | { readonly status: "duplicate"; readonly event: DeviceEventEnvelopeV1 }
  | { readonly status: "gap"; readonly expectedSequence: number; readonly event: DeviceEventEnvelopeV1 };

export interface DeviceEventCursorPageV1 {
  readonly streamId: string;
  readonly generation: number;
  readonly events: readonly DeviceEventEnvelopeV1[];
  readonly nextSequence: number;
  readonly hasMore: boolean;
}

export interface DeviceEventConsumerCheckpointV1 {
  readonly streamId: string;
  readonly consumerId: string;
  readonly generation: number;
  readonly lastAckSequence: number;
  readonly updatedAt: string;
}

export interface DeviceEventConsumerPageV1 extends DeviceEventCursorPageV1 {
  readonly consumerId: string;
  readonly acknowledgedSequence: number;
}

export class SqliteDeviceEventStoreError extends Error {
  constructor(
    readonly code: "invalid_event" | "invalid_snapshot" | "generation_mismatch" | "sequence_conflict" | "not_found" | "invalid_consumer" | "ack_conflict",
    message: string,
  ) {
    super(message);
    this.name = "SqliteDeviceEventStoreError";
  }
}

export class SqliteDeviceEventStore {
  readonly database: DatabaseSync;
  readonly #ownsDatabase: boolean;

  constructor(options: SqliteDeviceEventStoreOptions = {}) {
    this.#ownsDatabase = options.database === undefined;
    if (options.database) {
      this.database = options.database;
    } else {
      const path = options.databasePath ?? ":memory:";
      if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
      this.database = new DatabaseSync(path);
      this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    }
    if (options.initializeSchema !== false) this.applySchema();
  }

  append(event: DeviceEventEnvelopeV1): SqliteDeviceEventAppendResult {
    return this.withAppendTransaction(append => append(event));
  }

  /** Commits appended events together with the synchronous producer's source checkpoint. */
  withAppendTransaction<T>(write: (append: (event: DeviceEventEnvelopeV1) => SqliteDeviceEventAppendResult) => T): T {
    this.database.exec("BEGIN IMMEDIATE;");
    let active = true;
    try {
      const result = write(event => {
        if (!active) throw new SqliteDeviceEventStoreError("invalid_event", "the event write transaction is closed");
        return this.appendWithinTransaction(event);
      });
      this.database.exec("COMMIT;");
      return result;
    } catch (error) {
      rollback(this.database);
      throw error;
    } finally {
      active = false;
    }
  }

  private appendWithinTransaction(event: DeviceEventEnvelopeV1): SqliteDeviceEventAppendResult {
    if (!isDeviceEventEnvelopeV1(event)) throw new SqliteDeviceEventStoreError("invalid_event", "device event is invalid");
    const existingRow = this.database.prepare("SELECT event_json FROM device_event_outbox WHERE event_id=?").get(event.eventId) as Row | undefined;
    if (existingRow) {
      const existing = parseEvent(existingRow.event_json);
      if (JSON.stringify(existing) !== JSON.stringify(event)) {
        throw new SqliteDeviceEventStoreError("sequence_conflict", `event id already contains another payload: ${event.eventId}`);
      }
      return { status: "duplicate", event: existing };
    }

    const head = this.database.prepare("SELECT generation,last_sequence FROM device_event_heads WHERE stream_id=?").get(event.streamId) as Row | undefined;
    if (head) {
      const generation = readNumber(head, "generation");
      const lastSequence = readNumber(head, "last_sequence");
      if (event.generation !== generation) {
        throw new SqliteDeviceEventStoreError("generation_mismatch", `event belongs to generation ${event.generation}, expected ${generation}`);
      }
      if (event.sequence > lastSequence + 1) {
        return { status: "gap", expectedSequence: lastSequence + 1, event };
      }
      if (event.sequence <= lastSequence) {
        throw new SqliteDeviceEventStoreError("sequence_conflict", `event sequence is already committed: ${event.streamId}/${event.sequence}`);
      }
    } else if (event.sequence !== 1) {
      return { status: "gap", expectedSequence: 1, event };
    }

    this.database.prepare(`
      INSERT INTO device_event_outbox (
        event_id, stream_id, generation, sequence, event_json, occurred_at, received_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      event.eventId,
      event.streamId,
      event.generation,
      event.sequence,
      JSON.stringify(event),
      event.occurredAt,
      event.receivedAt,
    );
    this.database.prepare(`
      INSERT INTO device_event_heads(stream_id,generation,last_sequence,updated_at)
      VALUES(?,?,?,?)
      ON CONFLICT(stream_id) DO UPDATE SET generation=excluded.generation,last_sequence=excluded.last_sequence,updated_at=excluded.updated_at
    `).run(event.streamId, event.generation, event.sequence, event.receivedAt);
    return { status: "appended", event };
  }

  applySnapshot(snapshot: DeviceEventSnapshotV1): void {
    if (!isDeviceEventSnapshotV1(snapshot)) throw new SqliteDeviceEventStoreError("invalid_snapshot", "device event snapshot is invalid");
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const head = this.database.prepare("SELECT generation,last_sequence FROM device_event_heads WHERE stream_id=?").get(snapshot.streamId) as Row | undefined;
      if (head) {
        const generation = readNumber(head, "generation");
        const sequence = readNumber(head, "last_sequence");
        if (snapshot.generation < generation || (snapshot.generation === generation && snapshot.lastSequence < sequence)) {
          throw new SqliteDeviceEventStoreError("sequence_conflict", "snapshot is older than the current event head");
        }
      }
      this.database.prepare("DELETE FROM device_event_outbox WHERE stream_id=? AND (generation < ? OR (generation = ? AND sequence <= ?))")
        .run(snapshot.streamId, snapshot.generation, snapshot.generation, snapshot.lastSequence);
      this.database.prepare(`
        INSERT INTO device_event_snapshots(snapshot_id,stream_id,generation,last_sequence,snapshot_json,generated_at)
        VALUES(?,?,?,?,?,?)
        ON CONFLICT(stream_id) DO UPDATE SET snapshot_id=excluded.snapshot_id,generation=excluded.generation,last_sequence=excluded.last_sequence,snapshot_json=excluded.snapshot_json,generated_at=excluded.generated_at
      `).run(snapshot.snapshotId, snapshot.streamId, snapshot.generation, snapshot.lastSequence, JSON.stringify(snapshot), snapshot.generatedAt);
      this.database.prepare(`
        INSERT INTO device_event_heads(stream_id,generation,last_sequence,updated_at)
        VALUES(?,?,?,?)
        ON CONFLICT(stream_id) DO UPDATE SET generation=excluded.generation,last_sequence=excluded.last_sequence,updated_at=excluded.updated_at
      `).run(snapshot.streamId, snapshot.generation, snapshot.lastSequence, snapshot.generatedAt);
      this.database.exec("COMMIT;");
    } catch (error) {
      rollback(this.database);
      throw error;
    }
  }

  getSnapshot(streamId: string): DeviceEventSnapshotV1 | undefined {
    const row = this.database.prepare("SELECT snapshot_json FROM device_event_snapshots WHERE stream_id=?").get(streamId) as Row | undefined;
    return row ? parseSnapshot(row.snapshot_json) : undefined;
  }

  getHead(streamId: string): { readonly generation: number; readonly lastSequence: number } | undefined {
    const row = this.database.prepare("SELECT generation,last_sequence FROM device_event_heads WHERE stream_id=?").get(streamId) as Row | undefined;
    return row ? { generation: readNumber(row, "generation"), lastSequence: readNumber(row, "last_sequence") } : undefined;
  }

  read(streamId: string, afterSequence = 0, limit = 100): DeviceEventCursorPageV1 {
    if (!streamId || !Number.isSafeInteger(afterSequence) || afterSequence < 0 || !Number.isSafeInteger(limit) || limit <= 0) {
      throw new SqliteDeviceEventStoreError("invalid_event", "event cursor is invalid");
    }
    const head = this.getHead(streamId);
    if (!head) return { streamId, generation: 1, events: [], nextSequence: afterSequence, hasMore: false };
    const rows = this.database.prepare(`
      SELECT event_json FROM device_event_outbox
      WHERE stream_id=? AND generation=? AND sequence>?
      ORDER BY sequence LIMIT ?
    `).all(streamId, head.generation, afterSequence, limit + 1) as Row[];
    const parsed = rows.map(row => parseEvent(row.event_json));
    const events = parsed.slice(0, limit);
    return {
      streamId,
      generation: head.generation,
      events,
      nextSequence: events.length > 0 ? events[events.length - 1]!.sequence : afterSequence,
      hasMore: parsed.length > limit,
    };
  }

  getConsumerCheckpoint(streamId: string, consumerId: string): DeviceEventConsumerCheckpointV1 | undefined {
    assertConsumer(streamId, consumerId);
    const row = this.database.prepare(`
      SELECT stream_id,consumer_id,generation,last_ack_sequence,updated_at
      FROM device_event_consumers WHERE stream_id=? AND consumer_id=?
    `).get(streamId, consumerId) as Row | undefined;
    if (!row) return undefined;
    return {
      streamId: readText(row, "stream_id"),
      consumerId: readText(row, "consumer_id"),
      generation: readNumber(row, "generation"),
      lastAckSequence: readNumber(row, "last_ack_sequence"),
      updatedAt: readText(row, "updated_at"),
    };
  }

  acknowledge(
    streamId: string,
    consumerId: string,
    generation: number,
    lastAckSequence: number,
    updatedAt: string,
  ): DeviceEventConsumerCheckpointV1 {
    assertConsumer(streamId, consumerId);
    if (!Number.isSafeInteger(generation) || generation < 1 || !Number.isSafeInteger(lastAckSequence) || lastAckSequence < 0) {
      throw new SqliteDeviceEventStoreError("invalid_consumer", "event consumer checkpoint is invalid");
    }
    if (typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt))) {
      throw new SqliteDeviceEventStoreError("invalid_consumer", "event consumer timestamp is invalid");
    }
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const head = this.getHead(streamId);
      if (head && generation !== head.generation) {
        throw new SqliteDeviceEventStoreError("generation_mismatch", "consumer checkpoint belongs to another stream generation");
      }
      if (!head && lastAckSequence > 0) {
        throw new SqliteDeviceEventStoreError("ack_conflict", "consumer cannot acknowledge an event before the stream exists");
      }
      if (head && lastAckSequence > head.lastSequence) {
        throw new SqliteDeviceEventStoreError("ack_conflict", "consumer checkpoint is ahead of the event head");
      }
      const existing = this.getConsumerCheckpoint(streamId, consumerId);
      if (existing && existing.generation > generation) {
        throw new SqliteDeviceEventStoreError("generation_mismatch", "consumer checkpoint belongs to another stream generation");
      }
      if (existing && existing.generation === generation && lastAckSequence < existing.lastAckSequence) {
        throw new SqliteDeviceEventStoreError("ack_conflict", "consumer checkpoint cannot move backwards");
      }
      this.database.prepare(`
        INSERT INTO device_event_consumers(stream_id,consumer_id,generation,last_ack_sequence,updated_at)
        VALUES(?,?,?,?,?)
        ON CONFLICT(stream_id,consumer_id) DO UPDATE SET
          generation=excluded.generation,last_ack_sequence=excluded.last_ack_sequence,updated_at=excluded.updated_at
      `).run(streamId, consumerId, generation, lastAckSequence, updatedAt);
      this.database.exec("COMMIT;");
      return this.getConsumerCheckpoint(streamId, consumerId)!;
    } catch (error) {
      rollback(this.database);
      throw error;
    }
  }

  readPending(streamId: string, consumerId: string, limit = 100): DeviceEventConsumerPageV1 {
    assertConsumer(streamId, consumerId);
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      throw new SqliteDeviceEventStoreError("invalid_consumer", "event consumer page limit is invalid");
    }
    const head = this.getHead(streamId);
    const checkpoint = this.getConsumerCheckpoint(streamId, consumerId);
    if (!head) {
      return { streamId, consumerId, generation: 1, events: [], nextSequence: 0, hasMore: false, acknowledgedSequence: checkpoint?.lastAckSequence ?? 0 };
    }
    if (checkpoint && checkpoint.generation !== head.generation) {
      throw new SqliteDeviceEventStoreError("generation_mismatch", "consumer checkpoint requires a fresh snapshot for the current generation");
    }
    const acknowledgedSequence = checkpoint?.lastAckSequence ?? 0;
    const page = this.read(streamId, acknowledgedSequence, limit);
    return { ...page, consumerId, acknowledgedSequence };
  }

  prune(streamId: string, beforeSequence: number): number {
    if (!streamId || !Number.isSafeInteger(beforeSequence) || beforeSequence < 1) {
      throw new SqliteDeviceEventStoreError("invalid_event", "retention sequence is invalid");
    }
    const result = this.database.prepare("DELETE FROM device_event_outbox WHERE stream_id=? AND sequence<?").run(streamId, beforeSequence);
    return Number(result.changes);
  }

  /** Remove expired high-rate telemetry while retaining task and control events. */
  pruneTelemetry(streamId: string, beforeReceivedAt: string): number {
    if (!streamId || typeof beforeReceivedAt !== "string" || !Number.isFinite(Date.parse(beforeReceivedAt))) {
      throw new SqliteDeviceEventStoreError("invalid_event", "telemetry retention boundary is invalid");
    }
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const rows = this.database.prepare(`
        SELECT event_id,event_json FROM device_event_outbox
        WHERE stream_id=? AND received_at<?
      `).all(streamId, beforeReceivedAt) as Row[];
      const deleteEvent = this.database.prepare("DELETE FROM device_event_outbox WHERE event_id=?");
      let deleted = 0;
      for (const row of rows) {
        const event = parseEvent(row.event_json);
        if (event.kind !== "telemetry") continue;
        deleteEvent.run(readText(row, "event_id"));
        deleted += 1;
      }
      this.database.exec("COMMIT;");
      return deleted;
    } catch (error) {
      rollback(this.database);
      throw error;
    }
  }

  close(): void {
    if (this.#ownsDatabase) this.database.close();
  }

  private applySchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_event_heads (
        stream_id TEXT PRIMARY KEY NOT NULL,
        generation INTEGER NOT NULL,
        last_sequence INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_event_outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        stream_id TEXT NOT NULL,
        generation INTEGER NOT NULL,
        sequence INTEGER NOT NULL,
        event_json TEXT NOT NULL CHECK(json_valid(event_json)),
        occurred_at TEXT NOT NULL,
        received_at TEXT NOT NULL,
        UNIQUE(stream_id,generation,sequence)
      );
      CREATE TABLE IF NOT EXISTS device_event_snapshots (
        stream_id TEXT PRIMARY KEY NOT NULL,
        snapshot_id TEXT NOT NULL,
        generation INTEGER NOT NULL,
        last_sequence INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
        generated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_event_outbox_cursor ON device_event_outbox(stream_id,generation,sequence);
      CREATE TABLE IF NOT EXISTS device_event_consumers (
        stream_id TEXT NOT NULL,
        consumer_id TEXT NOT NULL,
        generation INTEGER NOT NULL,
        last_ack_sequence INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(stream_id,consumer_id)
      );
    `);
  }
}

type Row = Record<string, SQLOutputValue>;

function parseEvent(raw: SQLOutputValue): DeviceEventEnvelopeV1 {
  if (typeof raw !== "string") throw new SqliteDeviceEventStoreError("invalid_event", "stored event is not JSON");
  const value: unknown = JSON.parse(raw);
  if (!isDeviceEventEnvelopeV1(value)) throw new SqliteDeviceEventStoreError("invalid_event", "stored event is invalid");
  return value;
}

function parseSnapshot(raw: SQLOutputValue): DeviceEventSnapshotV1 {
  if (typeof raw !== "string") throw new SqliteDeviceEventStoreError("invalid_snapshot", "stored snapshot is not JSON");
  const value: unknown = JSON.parse(raw);
  if (!isDeviceEventSnapshotV1(value)) throw new SqliteDeviceEventStoreError("invalid_snapshot", "stored snapshot is invalid");
  return value;
}

function readNumber(row: Row, key: string): number {
  const value = row[key];
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  throw new SqliteDeviceEventStoreError("invalid_event", `stored ${key} is not numeric`);
}

function readText(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new SqliteDeviceEventStoreError("invalid_event", `stored ${key} is not text`);
  }
  return value;
}

function assertConsumer(streamId: string, consumerId: string): void {
  if (typeof streamId !== "string" || streamId.length === 0 || streamId.length > 128
    || typeof consumerId !== "string" || consumerId.length === 0 || consumerId.length > 128) {
    throw new SqliteDeviceEventStoreError("invalid_consumer", "event consumer identity is invalid");
  }
}

function rollback(database: Pick<DatabaseSync, "exec">): void {
  try {
    database.exec("ROLLBACK;");
  } catch {
    // Preserve the original error when SQLite has already closed the transaction.
  }
}
