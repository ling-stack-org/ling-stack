import {
  isDeviceEventPeerProjectionPageV1,
  type DeviceEventOwnerKindV1,
  type DeviceEventPeerProjectionPageV1,
} from "@ling-stack/contracts";

export interface MobileDeviceEventPeerPageBindingV1 {
  readonly inboxId: string;
  readonly sourceOwnerKind: DeviceEventOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly targetPeerId: string;
  readonly streamId: string;
}

export interface MobileDeviceEventPeerPageDatabase {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params?: readonly (string | number | null)[]): Promise<unknown>;
  getFirstAsync<T>(source: string, params?: readonly (string | number | null)[]): Promise<T | null>;
  getAllAsync<T>(source: string, params?: readonly (string | number | null)[]): Promise<T[]>;
  closeAsync?(): Promise<void>;
}

export type MobileDeviceEventPeerPageEnqueueResultV1 =
  | { readonly status: "queued"; readonly page: DeviceEventPeerProjectionPageV1 }
  | { readonly status: "duplicate"; readonly page: DeviceEventPeerProjectionPageV1 };

export interface MobileDeviceEventPeerPageCursorV1 {
  readonly generation: number;
  readonly acknowledgedSequence: number;
  readonly revision: number;
}

export class MobileDeviceEventPeerPageStoreError extends Error {
  readonly code: "invalid_binding" | "invalid_page" | "identity_conflict" | "sequence_gap" | "generation_mismatch" | "storage_conflict";

  constructor(
    code: "invalid_binding" | "invalid_page" | "identity_conflict" | "sequence_gap" | "generation_mismatch" | "storage_conflict",
    message: string,
  ) {
    super(message);
    this.code = code;
    this.name = "MobileDeviceEventPeerPageStoreError";
  }
}

type InboxRow = {
  inbox_id: string;
  source_owner_kind: string;
  source_owner_id: string;
  target_peer_id: string;
  stream_id: string;
  generation: number;
  acknowledged_sequence: number;
  revision: number;
};

type PageRow = {
  page_key: string;
  generation: number;
  after_sequence: number;
  next_sequence: number;
  page_json: string;
  acknowledged: number;
};

/**
 * Independent Mobile outbox for D17 projection pages.
 *
 * The execution journal remains the source of truth. This store only retains a
 * redacted page and its delivery cursor, so a lost Gateway response can replay
 * the exact page without rewriting the phone-owned task journal.
 */
export class MobileDeviceEventPeerPageStore {
  readonly #database: MobileDeviceEventPeerPageDatabase;
  #writeQueue: Promise<void> = Promise.resolve();

  constructor(database: MobileDeviceEventPeerPageDatabase) {
    this.#database = database;
  }

  async initialize(): Promise<void> {
    await this.#database.execAsync(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS mobile_device_event_peer_inboxes (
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
      CREATE TABLE IF NOT EXISTS mobile_device_event_peer_pages (
        inbox_id TEXT NOT NULL,
        page_key TEXT NOT NULL,
        generation INTEGER NOT NULL,
        after_sequence INTEGER NOT NULL,
        next_sequence INTEGER NOT NULL,
        page_json TEXT NOT NULL,
        acknowledged INTEGER NOT NULL DEFAULT 0,
        received_at TEXT NOT NULL,
        acknowledged_at TEXT,
        PRIMARY KEY(inbox_id, page_key),
        FOREIGN KEY(inbox_id) REFERENCES mobile_device_event_peer_inboxes(inbox_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_mobile_device_event_peer_pages_pending
        ON mobile_device_event_peer_pages(inbox_id, acknowledged, generation, next_sequence, page_key);
    `);
  }

  async bind(binding: MobileDeviceEventPeerPageBindingV1, now = new Date().toISOString()): Promise<void> {
    assertBinding(binding);
    assertTimestamp(now, "inbox timestamp");
    await this.write(async () => {
      const existing = await this.#database.getFirstAsync<InboxRow>(
        `SELECT source_owner_kind,source_owner_id,target_peer_id,stream_id FROM mobile_device_event_peer_inboxes WHERE inbox_id=?`,
        [binding.inboxId],
      );
      if (existing) {
        assertStoredBinding(binding, existing);
        return;
      }
      await this.#database.runAsync(
        `INSERT INTO mobile_device_event_peer_inboxes(
          inbox_id,source_owner_kind,source_owner_id,target_peer_id,stream_id,
          generation,acknowledged_sequence,revision,updated_at
        ) VALUES(?,?,?,?,?,1,0,1,?)`,
        [binding.inboxId, binding.sourceOwnerKind, binding.sourceOwnerId, binding.targetPeerId, binding.streamId, now],
      );
    });
  }

  async enqueue(
    binding: MobileDeviceEventPeerPageBindingV1,
    page: DeviceEventPeerProjectionPageV1,
    receivedAt = new Date().toISOString(),
  ): Promise<MobileDeviceEventPeerPageEnqueueResultV1> {
    assertBinding(binding);
    assertPage(page);
    assertTimestamp(receivedAt, "event peer receipt timestamp");
    assertPageBinding(binding, page);
    return this.write(async () => {
      const inbox = await this.#database.getFirstAsync<InboxRow>(
        `SELECT source_owner_kind,source_owner_id,target_peer_id,stream_id,generation,acknowledged_sequence,revision
         FROM mobile_device_event_peer_inboxes WHERE inbox_id=?`,
        [binding.inboxId],
      );
      if (!inbox) {
        await this.#database.runAsync(
          `INSERT INTO mobile_device_event_peer_inboxes(
            inbox_id,source_owner_kind,source_owner_id,target_peer_id,stream_id,
            generation,acknowledged_sequence,revision,updated_at
          ) VALUES(?,?,?,?,?,1,0,1,?)`,
          [binding.inboxId, binding.sourceOwnerKind, binding.sourceOwnerId, binding.targetPeerId, binding.streamId, receivedAt],
        );
      } else {
        assertStoredBinding(binding, inbox);
      }
      const current = inbox ?? {
        inbox_id: binding.inboxId,
        generation: 1,
        acknowledged_sequence: 0,
        revision: 1,
        source_owner_kind: binding.sourceOwnerKind,
        source_owner_id: binding.sourceOwnerId,
        target_peer_id: binding.targetPeerId,
        stream_id: binding.streamId,
      } satisfies InboxRow;
      if (page.generation < current.generation) {
        throw new MobileDeviceEventPeerPageStoreError("generation_mismatch", "event peer page belongs to an older generation");
      }
      const pageKey = pageKeyFor(page);
      const duplicate = await this.#database.getFirstAsync<PageRow>(
        `SELECT page_key,generation,after_sequence,next_sequence,page_json,acknowledged
         FROM mobile_device_event_peer_pages WHERE inbox_id=? AND page_key=?`,
        [binding.inboxId, pageKey],
      );
      if (duplicate) {
        const stored = parsePage(duplicate.page_json);
        if (JSON.stringify(stored) !== JSON.stringify(page)) {
          throw new MobileDeviceEventPeerPageStoreError("sequence_gap", "event peer page key contains another page");
        }
        return { status: "duplicate", page: stored };
      }
      assertCanEnqueue(current, page);
      const pending = await this.#database.getFirstAsync<PageRow>(
        `SELECT page_key,generation,after_sequence,next_sequence,page_json,acknowledged
         FROM mobile_device_event_peer_pages WHERE inbox_id=? AND acknowledged=0
         ORDER BY generation,next_sequence,page_key LIMIT 1`,
        [binding.inboxId],
      );
      if (pending) throw new MobileDeviceEventPeerPageStoreError("sequence_gap", "another event peer page is still pending");
      await this.#database.runAsync(
        `INSERT INTO mobile_device_event_peer_pages(
          inbox_id,page_key,generation,after_sequence,next_sequence,page_json,acknowledged,received_at
        ) VALUES(?,?,?,?,?,?,0,?)`,
        [binding.inboxId, pageKey, page.generation, page.afterSequence, page.nextSequence, JSON.stringify(page), receivedAt],
      );
      return { status: "queued", page };
    });
  }

  async acknowledge(
    binding: MobileDeviceEventPeerPageBindingV1,
    page: DeviceEventPeerProjectionPageV1,
    acknowledgedAt = new Date().toISOString(),
  ): Promise<MobileDeviceEventPeerPageCursorV1> {
    assertBinding(binding);
    assertPage(page);
    assertTimestamp(acknowledgedAt, "event peer acknowledgement timestamp");
    assertPageBinding(binding, page);
    return this.write(async () => {
      const inbox = await this.#database.getFirstAsync<InboxRow>(
        `SELECT source_owner_kind,source_owner_id,target_peer_id,stream_id,generation,acknowledged_sequence,revision
         FROM mobile_device_event_peer_inboxes WHERE inbox_id=?`,
        [binding.inboxId],
      );
      if (!inbox) throw new MobileDeviceEventPeerPageStoreError("storage_conflict", "event peer inbox is not bound");
      assertStoredBinding(binding, inbox);
      const pageKey = pageKeyFor(page);
      const stored = await this.#database.getFirstAsync<PageRow>(
        `SELECT page_key,generation,after_sequence,next_sequence,page_json,acknowledged
         FROM mobile_device_event_peer_pages WHERE inbox_id=? AND page_key=?`,
        [binding.inboxId, pageKey],
      );
      if (!stored) throw new MobileDeviceEventPeerPageStoreError("storage_conflict", "event peer page is not pending");
      const exact = parsePage(stored.page_json);
      if (JSON.stringify(exact) !== JSON.stringify(page)) {
        throw new MobileDeviceEventPeerPageStoreError("sequence_gap", "event peer acknowledgement contains another page");
      }
      if (stored.acknowledged !== 0) return cursorFrom(inbox);
      const next = nextCursor(inbox, page);
      await this.#database.runAsync(
        `UPDATE mobile_device_event_peer_pages SET acknowledged=1,acknowledged_at=? WHERE inbox_id=? AND page_key=?`,
        [acknowledgedAt, binding.inboxId, pageKey],
      );
      await this.#database.runAsync(
        `UPDATE mobile_device_event_peer_inboxes
         SET generation=?,acknowledged_sequence=?,revision=revision+1,updated_at=? WHERE inbox_id=?`,
        [next.generation, next.acknowledgedSequence, acknowledgedAt, binding.inboxId],
      );
      return { ...next, revision: inbox.revision + 1 };
    });
  }

  async pending(binding: MobileDeviceEventPeerPageBindingV1): Promise<DeviceEventPeerProjectionPageV1 | undefined> {
    assertBinding(binding);
    const row = await this.serialized(() => this.#database.getFirstAsync<PageRow>(
      `SELECT page_key,generation,after_sequence,next_sequence,page_json,acknowledged
       FROM mobile_device_event_peer_pages WHERE inbox_id=? AND acknowledged=0
       ORDER BY generation,next_sequence,page_key LIMIT 1`,
      [binding.inboxId],
    ));
    if (!row) return undefined;
    const page = parsePage(row.page_json);
    assertPageBinding(binding, page);
    return page;
  }

  async cursor(inboxId: string): Promise<MobileDeviceEventPeerPageCursorV1 | undefined> {
    if (!isText(inboxId)) throw new MobileDeviceEventPeerPageStoreError("invalid_binding", "event peer inbox id is invalid");
    const row = await this.serialized(() => this.#database.getFirstAsync<InboxRow>(
      `SELECT generation,acknowledged_sequence,revision FROM mobile_device_event_peer_inboxes WHERE inbox_id=?`,
      [inboxId],
    ));
    return row ? cursorFrom(row) : undefined;
  }

  async clearTargetPeer(targetPeerId: string): Promise<void> {
    if (!isText(targetPeerId, 512)) throw new MobileDeviceEventPeerPageStoreError("invalid_binding", "event peer target id is invalid");
    await this.write(async () => {
      await this.#database.runAsync(`DELETE FROM mobile_device_event_peer_inboxes WHERE target_peer_id=?`, [targetPeerId]);
    });
  }

  async close(): Promise<void> {
    await this.serialized(async () => this.#database.closeAsync?.());
  }

  private async write<T>(operation: () => Promise<T>): Promise<T> {
    return this.serialized(async () => {
      await this.#database.execAsync("BEGIN IMMEDIATE");
      try {
        const result = await operation();
        await this.#database.execAsync("COMMIT");
        return result;
      } catch (error) {
        await this.#database.execAsync("ROLLBACK");
        throw error;
      }
    });
  }

  private async serialized<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.#writeQueue;
    let release!: () => void;
    this.#writeQueue = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try { return await operation(); }
    finally { release(); }
  }
}

function assertBinding(binding: MobileDeviceEventPeerPageBindingV1): void {
  if (!binding || binding.sourceOwnerKind !== "mobile"
    || [binding.inboxId, binding.sourceOwnerId, binding.targetPeerId, binding.streamId].some(value => !isText(value, 512))) {
    throw new MobileDeviceEventPeerPageStoreError("invalid_binding", "event peer inbox binding is invalid");
  }
}

function assertPage(page: DeviceEventPeerProjectionPageV1): void {
  if (!isDeviceEventPeerProjectionPageV1(page)) throw new MobileDeviceEventPeerPageStoreError("invalid_page", "event peer page is invalid");
  if (page.sourceOwnerKind !== "mobile" || page.events.some(event => !event.redacted)) {
    throw new MobileDeviceEventPeerPageStoreError("invalid_page", "mobile event peer pages must be redacted mobile events");
  }
  let expected = page.afterSequence + 1;
  for (const event of page.events) {
    if (event.sequence !== expected || event.generation !== page.generation || event.streamId !== page.streamId) {
      throw new MobileDeviceEventPeerPageStoreError("sequence_gap", "event peer page is not contiguous");
    }
    expected += 1;
  }
  const next = page.events.length > 0 ? expected - 1 : page.afterSequence;
  if (next !== page.nextSequence) throw new MobileDeviceEventPeerPageStoreError("sequence_gap", "event peer page next sequence is invalid");
  if (page.snapshot && (page.snapshot.generation !== page.generation || page.snapshot.streamId !== page.streamId)) {
    throw new MobileDeviceEventPeerPageStoreError("generation_mismatch", "event peer page snapshot does not match the page");
  }
}

function assertPageBinding(binding: MobileDeviceEventPeerPageBindingV1, page: DeviceEventPeerProjectionPageV1): void {
  if (page.targetPeerId !== binding.targetPeerId || page.sourceOwnerId !== binding.sourceOwnerId
    || page.streamId !== binding.streamId) throw new MobileDeviceEventPeerPageStoreError("identity_conflict", "event peer page does not match the configured inbox");
  if (page.events.some(event => event.sourceOwnerKind !== "mobile" || event.sourceOwnerId !== binding.sourceOwnerId)) {
    throw new MobileDeviceEventPeerPageStoreError("identity_conflict", "event peer page contains a foreign event");
  }
}

function assertStoredBinding(binding: MobileDeviceEventPeerPageBindingV1, row: Pick<InboxRow, "source_owner_kind" | "source_owner_id" | "target_peer_id" | "stream_id">): void {
  if (row.source_owner_kind !== binding.sourceOwnerKind || row.source_owner_id !== binding.sourceOwnerId
    || row.target_peer_id !== binding.targetPeerId || row.stream_id !== binding.streamId) {
    throw new MobileDeviceEventPeerPageStoreError("identity_conflict", "event peer inbox binding changed");
  }
}

function assertCanEnqueue(row: Pick<InboxRow, "generation" | "acknowledged_sequence">, page: DeviceEventPeerProjectionPageV1): void {
  if (page.generation > row.generation) {
    if (!page.snapshot || page.snapshot.generation !== page.generation || page.snapshot.lastSequence !== page.nextSequence) {
      throw new MobileDeviceEventPeerPageStoreError("generation_mismatch", "a new event generation requires a matching snapshot");
    }
    return;
  }
  if (page.afterSequence !== row.acknowledged_sequence) {
    throw new MobileDeviceEventPeerPageStoreError("sequence_gap", `event peer page starts at ${page.afterSequence}, expected ${row.acknowledged_sequence}`);
  }
}

function nextCursor(row: Pick<InboxRow, "generation" | "acknowledged_sequence">, page: DeviceEventPeerProjectionPageV1): MobileDeviceEventPeerPageCursorV1 {
  if (page.generation > row.generation) return { generation: page.generation, acknowledgedSequence: page.snapshot?.lastSequence ?? page.nextSequence, revision: 0 };
  return { generation: row.generation, acknowledgedSequence: page.nextSequence, revision: 0 };
}

function cursorFrom(row: Pick<InboxRow, "generation" | "acknowledged_sequence" | "revision">): MobileDeviceEventPeerPageCursorV1 {
  return { generation: row.generation, acknowledgedSequence: row.acknowledged_sequence, revision: row.revision };
}

function parsePage(value: string): DeviceEventPeerProjectionPageV1 {
  let parsed: unknown;
  try { parsed = JSON.parse(value); }
  catch (error) { throw new MobileDeviceEventPeerPageStoreError("storage_conflict", `stored event peer page is invalid JSON: ${error instanceof Error ? error.message : String(error)}`); }
  assertPage(parsed as DeviceEventPeerProjectionPageV1);
  return parsed as DeviceEventPeerProjectionPageV1;
}

function pageKeyFor(page: DeviceEventPeerProjectionPageV1): string {
  return `${page.projectionId}:${page.generation}:${page.afterSequence}:${page.nextSequence}`;
}

function isText(value: unknown, max = 512): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value && !value.includes("\0");
}

function assertTimestamp(value: string, label: string): void {
  if (!Number.isFinite(Date.parse(value))) throw new MobileDeviceEventPeerPageStoreError("storage_conflict", `${label} is invalid`);
}
