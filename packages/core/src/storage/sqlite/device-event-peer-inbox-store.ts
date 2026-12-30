import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceEventPeerProjectionPageV1,
  type DeviceEventOwnerKindV1,
  type DeviceEventPeerProjectionPageV1,
} from "@ling-stack/contracts";

export interface DeviceEventPeerInboxBindingV1 {
  readonly inboxId: string;
  readonly sourceOwnerKind: DeviceEventOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly targetPeerId: string;
  readonly streamId: string;
}

export type DeviceEventPeerInboxAppendResultV1 =
  | { readonly status: "appended"; readonly page: DeviceEventPeerProjectionPageV1; readonly acknowledgedSequence: number }
  | { readonly status: "duplicate"; readonly page: DeviceEventPeerProjectionPageV1; readonly acknowledgedSequence: number };

export class SqliteDeviceEventPeerInboxStoreError extends Error {
  constructor(readonly code: "invalid_page" | "identity_conflict" | "sequence_gap" | "generation_mismatch" | "storage_conflict", message: string) {
    super(message);
    this.name = "SqliteDeviceEventPeerInboxStoreError";
  }
}

export interface SqliteDeviceEventPeerInboxStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type Row = Record<string, SQLOutputValue>;

/**
 * Durable receiver-side inbox for redacted event projection pages.
 *
 * The source runtime owns the projection and its delivery cursor. This store
 * only commits a page after checking the exact owner/stream binding and the
 * contiguous acknowledged sequence. A repeated page is idempotent and returns
 * the same acknowledgement, which lets an Edge sender retry after an HTTP
 * response was lost.
 */
export class SqliteDeviceEventPeerInboxStore {
  readonly database: DatabaseSync;
  readonly #ownsDatabase: boolean;

  constructor(options: SqliteDeviceEventPeerInboxStoreOptions = {}) {
    this.#ownsDatabase = options.database === undefined;
    if (options.database) this.database = options.database;
    else {
      const path = options.databasePath ?? ":memory:";
      if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
      this.database = new DatabaseSync(path);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_event_peer_inboxes (
        inbox_id TEXT PRIMARY KEY NOT NULL,
        source_owner_kind TEXT NOT NULL,
        source_owner_id TEXT NOT NULL,
        target_peer_id TEXT NOT NULL,
        stream_id TEXT NOT NULL,
        generation INTEGER NOT NULL,
        acknowledged_sequence INTEGER NOT NULL,
        revision INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_event_peer_inbox_pages (
        inbox_id TEXT NOT NULL,
        page_key TEXT NOT NULL,
        generation INTEGER NOT NULL,
        after_sequence INTEGER NOT NULL,
        next_sequence INTEGER NOT NULL,
        page_json TEXT NOT NULL CHECK(json_valid(page_json)),
        received_at TEXT NOT NULL,
        PRIMARY KEY(inbox_id, page_key),
        FOREIGN KEY(inbox_id) REFERENCES device_event_peer_inboxes(inbox_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_device_event_peer_inbox_pages_order
        ON device_event_peer_inbox_pages(inbox_id, generation, next_sequence);
    `);
  }

  bind(binding: DeviceEventPeerInboxBindingV1, now = new Date().toISOString()): void {
    assertBinding(binding);
    if (!Number.isFinite(Date.parse(now))) throw new SqliteDeviceEventPeerInboxStoreError("storage_conflict", "inbox timestamp is invalid");
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const existing = this.database.prepare(`
        SELECT source_owner_kind,source_owner_id,target_peer_id,stream_id
        FROM device_event_peer_inboxes WHERE inbox_id=?
      `).get(binding.inboxId) as Row | undefined;
      if (existing) {
        if (readText(existing, "source_owner_kind") !== binding.sourceOwnerKind
          || readText(existing, "source_owner_id") !== binding.sourceOwnerId
          || readText(existing, "target_peer_id") !== binding.targetPeerId
          || readText(existing, "stream_id") !== binding.streamId) {
          throw new SqliteDeviceEventPeerInboxStoreError("identity_conflict", "event peer inbox binding changed");
        }
      } else {
        this.database.prepare(`
          INSERT INTO device_event_peer_inboxes(
            inbox_id,source_owner_kind,source_owner_id,target_peer_id,stream_id,
            generation,acknowledged_sequence,revision,updated_at
          ) VALUES(?,?,?,?,?,1,0,1,?)
        `).run(binding.inboxId, binding.sourceOwnerKind, binding.sourceOwnerId, binding.targetPeerId, binding.streamId, now);
      }
      this.database.exec("COMMIT;");
    } catch (error) {
      rollback(this.database);
      if (error instanceof SqliteDeviceEventPeerInboxStoreError) throw error;
      throw new SqliteDeviceEventPeerInboxStoreError("storage_conflict", error instanceof Error ? error.message : String(error));
    }
  }

  append(binding: DeviceEventPeerInboxBindingV1, page: DeviceEventPeerProjectionPageV1, receivedAt = new Date().toISOString()): DeviceEventPeerInboxAppendResultV1 {
    assertBinding(binding);
    if (!isDeviceEventPeerProjectionPageV1(page)) throw new SqliteDeviceEventPeerInboxStoreError("invalid_page", "event peer page is invalid");
    if (!Number.isFinite(Date.parse(receivedAt))) throw new SqliteDeviceEventPeerInboxStoreError("invalid_page", "event peer receipt timestamp is invalid");
    assertPageBinding(binding, page);
    this.database.exec("BEGIN IMMEDIATE;");
    try {
      const inbox = this.database.prepare(`
        SELECT source_owner_kind,source_owner_id,target_peer_id,stream_id,generation,acknowledged_sequence,revision
        FROM device_event_peer_inboxes WHERE inbox_id=?
      `).get(binding.inboxId) as Row | undefined;
      if (!inbox) {
        this.database.prepare(`
          INSERT INTO device_event_peer_inboxes(
            inbox_id,source_owner_kind,source_owner_id,target_peer_id,stream_id,
            generation,acknowledged_sequence,revision,updated_at
          ) VALUES(?,?,?,?,?,1,0,1,?)
        `).run(binding.inboxId, binding.sourceOwnerKind, binding.sourceOwnerId, binding.targetPeerId, binding.streamId, receivedAt);
      } else {
        assertStoredBinding(binding, inbox);
      }

      const pageKey = pageKeyFor(page);
      const duplicate = this.database.prepare(`
        SELECT page_json FROM device_event_peer_inbox_pages WHERE inbox_id=? AND page_key=?
      `).get(binding.inboxId, pageKey) as Row | undefined;
      const generation = inbox ? readNumber(inbox, "generation") : 1;
      const acknowledged = inbox ? readNumber(inbox, "acknowledged_sequence") : 0;
      if (page.generation < generation) {
        throw new SqliteDeviceEventPeerInboxStoreError("generation_mismatch", "event peer page belongs to an older generation");
      }
      if (duplicate) {
        const stored = parsePage(duplicate.page_json);
        if (JSON.stringify(stored) !== JSON.stringify(page)) {
          throw new SqliteDeviceEventPeerInboxStoreError("sequence_gap", "event peer page key contains another page");
        }
        this.database.exec("COMMIT;");
        return { status: "duplicate", page: stored, acknowledgedSequence: acknowledged };
      }

      let nextGeneration = generation;
      let nextAcknowledged = acknowledged;
      assertContiguousPage(page);
      if (page.generation > generation) {
        if (!page.snapshot || page.snapshot.generation !== page.generation || page.snapshot.streamId !== page.streamId
          || (page.events.length > 0 && page.snapshot.lastSequence !== page.nextSequence)) {
          throw new SqliteDeviceEventPeerInboxStoreError("generation_mismatch", "a new event generation requires a matching snapshot");
        }
        nextGeneration = page.generation;
        nextAcknowledged = page.snapshot.lastSequence;
      } else {
        if (page.afterSequence !== acknowledged) {
          throw new SqliteDeviceEventPeerInboxStoreError("sequence_gap", `event peer page starts at ${page.afterSequence}, expected ${acknowledged}`);
        }
        if (page.snapshot && (page.snapshot.generation !== generation || page.snapshot.streamId !== page.streamId
          || page.snapshot.lastSequence !== page.nextSequence)) {
          throw new SqliteDeviceEventPeerInboxStoreError("generation_mismatch", "event peer snapshot conflicts with the current page");
        }
        nextAcknowledged = page.nextSequence;
      }
      this.database.prepare(`
        INSERT INTO device_event_peer_inbox_pages(
          inbox_id,page_key,generation,after_sequence,next_sequence,page_json,received_at
        ) VALUES(?,?,?,?,?,?,?)
      `).run(binding.inboxId, pageKey, page.generation, page.afterSequence, page.nextSequence, JSON.stringify(page), receivedAt);
      this.database.prepare(`
        UPDATE device_event_peer_inboxes
        SET generation=?,acknowledged_sequence=?,revision=revision+1,updated_at=?
        WHERE inbox_id=?
      `).run(nextGeneration, nextAcknowledged, receivedAt, binding.inboxId);
      this.database.exec("COMMIT;");
      return { status: "appended", page, acknowledgedSequence: nextAcknowledged };
    } catch (error) {
      rollback(this.database);
      if (error instanceof SqliteDeviceEventPeerInboxStoreError) throw error;
      throw new SqliteDeviceEventPeerInboxStoreError("storage_conflict", error instanceof Error ? error.message : String(error));
    }
  }

  readBinding(inboxId: string): DeviceEventPeerInboxBindingV1 | undefined {
    const row = this.database.prepare(`
      SELECT inbox_id,source_owner_kind,source_owner_id,target_peer_id,stream_id
      FROM device_event_peer_inboxes WHERE inbox_id=?
    `).get(inboxId) as Row | undefined;
    return row ? {
      inboxId: readText(row, "inbox_id"),
      sourceOwnerKind: readText(row, "source_owner_kind") as DeviceEventOwnerKindV1,
      sourceOwnerId: readText(row, "source_owner_id"),
      targetPeerId: readText(row, "target_peer_id"),
      streamId: readText(row, "stream_id"),
    } : undefined;
  }

  readPages(inboxId: string): readonly DeviceEventPeerProjectionPageV1[] {
    const rows = this.database.prepare(`
      SELECT page_json FROM device_event_peer_inbox_pages
      WHERE inbox_id=? ORDER BY generation, next_sequence, page_key
    `).all(inboxId) as Row[];
    return rows.map(row => parsePage(row.page_json));
  }

  acknowledged(inboxId: string): { readonly generation: number; readonly sequence: number } | undefined {
    const row = this.database.prepare(`SELECT generation,acknowledged_sequence FROM device_event_peer_inboxes WHERE inbox_id=?`).get(inboxId) as Row | undefined;
    return row ? { generation: readNumber(row, "generation"), sequence: readNumber(row, "acknowledged_sequence") } : undefined;
  }

  close(): void { if (this.#ownsDatabase) this.database.close(); }
}

function assertBinding(binding: DeviceEventPeerInboxBindingV1): void {
  if (!binding || !["daemon", "mobile", "edge"].includes(binding.sourceOwnerKind)
    || [binding.inboxId, binding.sourceOwnerId, binding.targetPeerId, binding.streamId].some(value => typeof value !== "string" || !value.trim())) {
    throw new SqliteDeviceEventPeerInboxStoreError("identity_conflict", "event peer inbox binding is invalid");
  }
}

function assertPageBinding(binding: DeviceEventPeerInboxBindingV1, page: DeviceEventPeerProjectionPageV1): void {
  if (page.sourceOwnerKind !== binding.sourceOwnerKind || page.sourceOwnerId !== binding.sourceOwnerId
    || page.targetPeerId !== binding.targetPeerId || page.streamId !== binding.streamId) {
    throw new SqliteDeviceEventPeerInboxStoreError("identity_conflict", "event peer page does not match the configured inbox");
  }
  for (const event of page.events) {
    if (event.streamId !== binding.streamId || event.sourceOwnerKind !== binding.sourceOwnerKind || event.sourceOwnerId !== binding.sourceOwnerId
      || event.generation !== page.generation) {
      throw new SqliteDeviceEventPeerInboxStoreError("identity_conflict", "event peer page contains a foreign event");
    }
  }
}

function assertStoredBinding(binding: DeviceEventPeerInboxBindingV1, row: Row): void {
  if (readText(row, "source_owner_kind") !== binding.sourceOwnerKind
    || readText(row, "source_owner_id") !== binding.sourceOwnerId
    || readText(row, "target_peer_id") !== binding.targetPeerId
    || readText(row, "stream_id") !== binding.streamId) {
    throw new SqliteDeviceEventPeerInboxStoreError("identity_conflict", "event peer inbox binding changed");
  }
}

function assertContiguousPage(page: DeviceEventPeerProjectionPageV1): void {
  let expected = page.afterSequence + 1;
  for (const event of page.events) {
    if (event.sequence !== expected) throw new SqliteDeviceEventPeerInboxStoreError("sequence_gap", `event peer page expected sequence ${expected}`);
    expected += 1;
  }
  const expectedNext = page.events.length > 0 ? expected - 1 : page.afterSequence;
  if (page.nextSequence !== expectedNext) throw new SqliteDeviceEventPeerInboxStoreError("sequence_gap", "event peer page next sequence is invalid");
}

function pageKeyFor(page: DeviceEventPeerProjectionPageV1): string {
  return `${page.projectionId}:${page.generation}:${page.afterSequence}:${page.nextSequence}`;
}

function parsePage(value: SQLOutputValue): DeviceEventPeerProjectionPageV1 {
  if (typeof value !== "string") throw new SqliteDeviceEventPeerInboxStoreError("storage_conflict", "stored event peer page is not text");
  let parsed: unknown;
  try { parsed = JSON.parse(value); }
  catch { throw new SqliteDeviceEventPeerInboxStoreError("storage_conflict", "stored event peer page is invalid JSON"); }
  if (!isDeviceEventPeerProjectionPageV1(parsed)) throw new SqliteDeviceEventPeerInboxStoreError("storage_conflict", "stored event peer page is invalid");
  return parsed;
}

function readText(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new SqliteDeviceEventPeerInboxStoreError("storage_conflict", `stored inbox ${key} is invalid`);
  return value;
}

function readNumber(row: Row, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new SqliteDeviceEventPeerInboxStoreError("storage_conflict", `stored inbox ${key} is invalid`);
  return value;
}

function rollback(database: DatabaseSync): void {
  try { database.exec("ROLLBACK;"); } catch { /* the transaction may already have been rolled back by SQLite */ }
}
