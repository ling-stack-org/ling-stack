import { randomUUID } from "node:crypto";
import {
  isDeviceEventPeerProjectionPageV1,
  type DeviceEventPeerProjectionPageV1,
  type DeviceEventPeerProjectionRequestV1,
} from "@ling-stack/contracts";
import {
  DeviceEventPeerProjectionManager,
  type DeviceEventPeerProjectionResultV1,
  type DeviceEventPeerProjectionSourceV1,
} from "./device-event-peer.js";

export const DEVICE_EVENT_PEER_DELIVERY_STATE_SCHEMA_VERSION_V1 = "1.0" as const;

export interface DeviceEventPeerDeliveryStateV1 {
  readonly schemaVersion: typeof DEVICE_EVENT_PEER_DELIVERY_STATE_SCHEMA_VERSION_V1;
  readonly deliveryId: string;
  readonly projectionId: string;
  readonly targetPeerId: string;
  readonly sourceOwnerKind: DeviceEventPeerProjectionRequestV1["sourceOwnerKind"];
  readonly sourceOwnerId: string;
  readonly streamId: string;
  readonly generation: number;
  readonly acknowledgedSequence: number;
  readonly pendingPage?: DeviceEventPeerProjectionPageV1;
  readonly revision: number;
}

export interface DeviceEventPeerDeliveryStateStoreV1 {
  read(deliveryId: string): DeviceEventPeerDeliveryStateV1 | undefined;
  write(state: DeviceEventPeerDeliveryStateV1, expectedRevision?: number): DeviceEventPeerDeliveryStateV1;
}

export class DeviceEventPeerDeliveryError extends Error {
  constructor(readonly code:
    | "invalid_state"
    | "closed"
    | "projection_conflict"
    | "snapshot_required"
    | "generation_mismatch"
    | "ack_conflict"
    | "backpressure"
    | "store_conflict",
  message: string) {
    super(message);
    this.name = "DeviceEventPeerDeliveryError";
  }
}

export interface DeviceEventPeerPageSinkV1 {
  send(page: DeviceEventPeerProjectionPageV1): Promise<void> | void;
}

export type DeviceEventPeerDeliveryPumpResultV1 =
  | { readonly status: "queued" | "recovered" | "pending"; readonly page: DeviceEventPeerProjectionPageV1 }
  | { readonly status: "idle"; readonly page: DeviceEventPeerProjectionPageV1 }
  | { readonly status: "snapshot_required"; readonly page: DeviceEventPeerProjectionPageV1 }
  | { readonly status: "gap"; readonly expectedSequence: number; readonly page: DeviceEventPeerProjectionPageV1 }
  | { readonly status: "backpressure"; readonly page: DeviceEventPeerProjectionPageV1 };

export type DeviceEventPeerDeliverySendResultV1 =
  | { readonly status: "sent"; readonly page: DeviceEventPeerProjectionPageV1 }
  | { readonly status: "disconnected"; readonly page: DeviceEventPeerProjectionPageV1; readonly error: unknown }
  | { readonly status: "idle" };

/**
 * Result of one bounded source-to-peer delivery attempt. A blocked result never
 * advances the acknowledged cursor, and a disconnected result retains the
 * exact page in the durable delivery state for replay.
 */
export type DeviceEventPeerDeliverySyncResultV1 =
  | { readonly status: "idle"; readonly pending: false; readonly acknowledgedSequence: number }
  | { readonly status: "sent"; readonly pending: boolean; readonly acknowledgedSequence: number; readonly page: DeviceEventPeerProjectionPageV1 }
  | { readonly status: "disconnected"; readonly pending: true; readonly acknowledgedSequence: number; readonly page: DeviceEventPeerProjectionPageV1; readonly error: unknown }
  | { readonly status: "blocked"; readonly reason: "gap" | "backpressure" | "snapshot_required"; readonly pending: false; readonly acknowledgedSequence: number; readonly page: DeviceEventPeerProjectionPageV1; readonly expectedSequence?: number };

export interface DeviceEventPeerDeliveryAckV1 {
  readonly page: DeviceEventPeerProjectionPageV1;
  /** Required when a generation change supplies a snapshot page. */
  readonly snapshotApplied?: boolean;
}

export class InMemoryDeviceEventPeerDeliveryStateStore implements DeviceEventPeerDeliveryStateStoreV1 {
  readonly #states = new Map<string, DeviceEventPeerDeliveryStateV1>();

  read(deliveryId: string): DeviceEventPeerDeliveryStateV1 | undefined {
    const state = this.#states.get(deliveryId);
    return state ? clone(state) : undefined;
  }

  write(state: DeviceEventPeerDeliveryStateV1, expectedRevision?: number): DeviceEventPeerDeliveryStateV1 {
    validateState(state);
    const current = this.#states.get(state.deliveryId);
    if (expectedRevision !== undefined && (!current || current.revision !== expectedRevision)) {
      throw new DeviceEventPeerDeliveryError("store_conflict", "peer delivery state revision changed");
    }
    if (current && state.revision !== current.revision + 1) {
      throw new DeviceEventPeerDeliveryError("store_conflict", "peer delivery state revision is stale");
    }
    if (!current && state.revision !== 1) {
      throw new DeviceEventPeerDeliveryError("store_conflict", "peer delivery state must start at revision one");
    }
    const stored = clone(state);
    this.#states.set(state.deliveryId, stored);
    return clone(stored);
  }
}

export function isDeviceEventPeerDeliveryStateV1(value: unknown): value is DeviceEventPeerDeliveryStateV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return record.schemaVersion === DEVICE_EVENT_PEER_DELIVERY_STATE_SCHEMA_VERSION_V1
    && typeof record.deliveryId === "string" && record.deliveryId.length > 0
    && typeof record.projectionId === "string" && record.projectionId.length > 0
    && typeof record.targetPeerId === "string" && record.targetPeerId.length > 0
    && (record.sourceOwnerKind === "daemon" || record.sourceOwnerKind === "mobile" || record.sourceOwnerKind === "edge")
    && typeof record.sourceOwnerId === "string" && record.sourceOwnerId.length > 0
    && typeof record.streamId === "string" && record.streamId.length > 0
    && Number.isSafeInteger(record.generation) && (record.generation as number) >= 1
    && Number.isSafeInteger(record.acknowledgedSequence) && (record.acknowledgedSequence as number) >= 0
    && Number.isSafeInteger(record.revision) && (record.revision as number) >= 1
    && (record.pendingPage === undefined || isDeviceEventPeerProjectionPageV1(record.pendingPage));
}

/**
 * Binds an owner event stream to a peer projection and keeps one durable page
 * in flight until the peer acknowledges applying it. The page is retained on
 * transport failure, so reconnects replay the same redacted projection rather
 * than advancing a cursor without peer evidence.
 */
export class DeviceEventPeerDeliveryRuntime {
  readonly #projection: DeviceEventPeerProjectionManager;
  readonly #source: DeviceEventPeerProjectionSourceV1;
  readonly #store: DeviceEventPeerDeliveryStateStoreV1;
  readonly #deliveryId: string;
  readonly #baseProjectionId: string;
  readonly #targetPeerId: string;
  readonly #sourceOwnerKind: DeviceEventPeerProjectionRequestV1["sourceOwnerKind"];
  readonly #sourceOwnerId: string;
  readonly #streamId: string;
  readonly #now: () => string;
  readonly #nonce: () => string;
  readonly #maxPageBytes: number;
  #state: DeviceEventPeerDeliveryStateV1;
  #closed = false;

  constructor(options: {
    readonly deliveryId: string;
    readonly projectionId: string;
    readonly targetPeerId: string;
    readonly sourceOwnerKind: DeviceEventPeerProjectionRequestV1["sourceOwnerKind"];
    readonly sourceOwnerId: string;
    readonly streamId: string;
    readonly generation?: number;
    readonly source: DeviceEventPeerProjectionSourceV1;
    readonly projection?: DeviceEventPeerProjectionManager;
    readonly stateStore?: DeviceEventPeerDeliveryStateStoreV1;
    readonly now?: () => string;
    readonly nonce?: () => string;
    readonly maxPageBytes?: number;
  }) {
    assertText(options.deliveryId, "delivery id");
    assertText(options.projectionId, "projection id");
    assertText(options.targetPeerId, "target peer id");
    assertText(options.sourceOwnerId, "source owner id");
    assertText(options.streamId, "stream id");
    if (!Number.isSafeInteger(options.generation ?? 1) || (options.generation ?? 1) < 1) {
      throw new DeviceEventPeerDeliveryError("invalid_state", "peer delivery generation is invalid");
    }
    if (options.maxPageBytes !== undefined && (!Number.isSafeInteger(options.maxPageBytes) || options.maxPageBytes <= 0)) {
      throw new DeviceEventPeerDeliveryError("invalid_state", "peer delivery page budget is invalid");
    }
    this.#projection = options.projection ?? new DeviceEventPeerProjectionManager();
    this.#source = options.source;
    this.#store = options.stateStore ?? new InMemoryDeviceEventPeerDeliveryStateStore();
    this.#deliveryId = options.deliveryId;
    this.#baseProjectionId = options.projectionId;
    this.#targetPeerId = options.targetPeerId;
    this.#sourceOwnerKind = options.sourceOwnerKind;
    this.#sourceOwnerId = options.sourceOwnerId;
    this.#streamId = options.streamId;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#nonce = options.nonce ?? (() => `${options.deliveryId}:${randomUUID()}`);
    this.#maxPageBytes = options.maxPageBytes ?? 512 * 1024;

    const existing = this.#store.read(this.#deliveryId);
    if (existing) {
      if (existing.projectionId !== this.projectionIdFor(existing.generation)
        || existing.targetPeerId !== this.#targetPeerId
        || existing.sourceOwnerKind !== this.#sourceOwnerKind
        || existing.sourceOwnerId !== this.#sourceOwnerId
        || existing.streamId !== this.#streamId) {
        throw new DeviceEventPeerDeliveryError("projection_conflict", "peer delivery identity changed");
      }
      this.#state = clone(existing);
    } else {
      const generation = options.generation ?? 1;
      this.#state = this.persist({
        schemaVersion: DEVICE_EVENT_PEER_DELIVERY_STATE_SCHEMA_VERSION_V1,
        deliveryId: this.#deliveryId,
        projectionId: this.projectionIdFor(generation),
        targetPeerId: this.#targetPeerId,
        sourceOwnerKind: this.#sourceOwnerKind,
        sourceOwnerId: this.#sourceOwnerId,
        streamId: this.#streamId,
        generation,
        acknowledgedSequence: 0,
        revision: 1,
      }, undefined, true);
    }
  }

  get state(): DeviceEventPeerDeliveryStateV1 { return clone(this.#state); }
  get pendingPage(): DeviceEventPeerProjectionPageV1 | undefined { return this.#state.pendingPage ? clone(this.#state.pendingPage) : undefined; }

  /** Pull one page from the owner stream, or return the page already in flight. */
  pump(limit = 100): DeviceEventPeerDeliveryPumpResultV1 {
    this.assertOpen();
    if (!Number.isSafeInteger(limit) || limit <= 0 || limit > 512) {
      throw new DeviceEventPeerDeliveryError("invalid_state", "peer delivery page limit is invalid");
    }
    if (this.#state.pendingPage) return { status: "pending", page: clone(this.#state.pendingPage) };

    const recovered = this.recoverProjectedPage();
    if (recovered) return recovered;

    const cursor = this.#projection.store.read(this.#state.projectionId);
    const afterSequence = cursor?.lastSentSequence ?? this.#state.acknowledgedSequence;
    const request: DeviceEventPeerProjectionRequestV1 = {
      schemaVersion: "1.0",
      projectionId: this.#state.projectionId,
      targetPeerId: this.#targetPeerId,
      sourceOwnerKind: this.#sourceOwnerKind,
      sourceOwnerId: this.#sourceOwnerId,
      streamId: this.#streamId,
      generation: this.#state.generation,
      afterSequence,
      limit,
      requestNonce: this.#nonce(),
      requestedAt: this.#now(),
    };
    const result = this.#projection.project(request, this.#source);
    return this.handleProjectionResult(result, afterSequence);
  }

  /** Retry the durable in-flight page after a peer transport reconnect. */
  reconnect(): DeviceEventPeerDeliveryPumpResultV1 {
    this.assertOpen();
    if (this.#state.pendingPage) return { status: "pending", page: clone(this.#state.pendingPage) };
    const recovered = this.recoverProjectedPage();
    return recovered ?? this.pump();
  }

  async deliver(sink: DeviceEventPeerPageSinkV1): Promise<DeviceEventPeerDeliverySendResultV1> {
    this.assertOpen();
    const page = this.#state.pendingPage;
    if (!page) return { status: "idle" };
    try {
      await sink.send(clone(page));
      return { status: "sent", page: clone(page) };
    } catch (error) {
      return { status: "disconnected", page: clone(page), error };
    }
  }

  /** Advance the cursor only after the peer confirms applying the page. */
  acknowledge(input: DeviceEventPeerDeliveryAckV1): DeviceEventPeerDeliveryStateV1 {
    this.assertOpen();
    if (!isDeviceEventPeerProjectionPageV1(input.page)) {
      throw new DeviceEventPeerDeliveryError("ack_conflict", "peer acknowledgement page is invalid");
    }
    const pending = this.#state.pendingPage;
    if (!pending || JSON.stringify(pending) !== JSON.stringify(input.page)) {
      throw new DeviceEventPeerDeliveryError("ack_conflict", "peer acknowledgement does not match the in-flight page");
    }
    if (pending.generation !== this.#state.generation) {
      if (!pending.snapshot || input.snapshotApplied !== true) {
        throw new DeviceEventPeerDeliveryError("snapshot_required", "generation change requires an applied snapshot acknowledgement");
      }
      this.assertNewGeneration(pending);
    } else if (input.snapshotApplied === true) {
      throw new DeviceEventPeerDeliveryError("ack_conflict", "snapshot acknowledgement is not valid for an event page");
    }

    const nextGeneration = pending.generation;
    const nextSequence = pending.snapshot && input.snapshotApplied === true
      ? pending.snapshot.lastSequence
      : pending.nextSequence;
    if (nextGeneration === this.#state.generation && nextSequence < this.#state.acknowledgedSequence) {
      throw new DeviceEventPeerDeliveryError("ack_conflict", "peer acknowledgement moves the cursor backwards");
    }
    const nextProjectionId = this.projectionIdFor(nextGeneration);
    this.#state = this.persist({
      ...this.#state,
      projectionId: nextProjectionId,
      generation: nextGeneration,
      acknowledgedSequence: nextSequence,
      pendingPage: undefined,
      revision: this.#state.revision + 1,
    }, this.#state.revision);
    return this.state;
  }

  close(): void { this.#closed = true; }

  private handleProjectionResult(result: DeviceEventPeerProjectionResultV1, afterSequence: number): DeviceEventPeerDeliveryPumpResultV1 {
    if (result.status === "gap") return result;
    const page = result.page;
    if (result.status === "snapshot_required") {
      if (!page.snapshot) return { status: "snapshot_required", page: clone(page) };
      this.assertNewGeneration(page);
      return this.stage(page, "snapshot_required");
    }
    if (result.status === "duplicate" && page.nextSequence <= this.#state.acknowledgedSequence) {
      return { status: "idle", page: clone(page) };
    }
    if (page.nextSequence === afterSequence && page.events.length === 0) return { status: "idle", page: clone(page) };
    return this.stage(page, result.status === "duplicate" ? "recovered" : "queued");
  }

  private assertNewGeneration(page: DeviceEventPeerProjectionPageV1): void {
    if (page.generation <= this.#state.generation || page.snapshot?.generation !== page.generation
      || page.snapshot.streamId !== this.#streamId || page.streamId !== this.#streamId) {
      throw new DeviceEventPeerDeliveryError("generation_mismatch", "peer snapshot does not fence the new generation");
    }
  }

  private stage(page: DeviceEventPeerProjectionPageV1, status: "queued" | "recovered" | "snapshot_required"): DeviceEventPeerDeliveryPumpResultV1 {
    if (encodedBytes(page) > this.#maxPageBytes) return { status: "backpressure", page: clone(page) };
    this.#state = this.persist({ ...this.#state, pendingPage: clone(page), revision: this.#state.revision + 1 }, this.#state.revision);
    return { status, page: clone(page) };
  }

  private recoverProjectedPage(): DeviceEventPeerDeliveryPumpResultV1 | undefined {
    const cursor = this.#projection.store.read(this.#state.projectionId);
    if (!cursor || cursor.lastSentSequence <= this.#state.acknowledgedSequence) return undefined;
    const page = cursor.lastPage;
    if (page.nextSequence <= this.#state.acknowledgedSequence) return undefined;
    if (encodedBytes(page) > this.#maxPageBytes) return { status: "backpressure", page: clone(page) };
    this.#state = this.persist({ ...this.#state, pendingPage: clone(page), revision: this.#state.revision + 1 }, this.#state.revision);
    return { status: "recovered", page: clone(page) };
  }

  private persist(next: DeviceEventPeerDeliveryStateV1, expectedRevision?: number, initial = false): DeviceEventPeerDeliveryStateV1 {
    const state = initial ? next : { ...next, revision: next.revision };
    try { return this.#store.write(state, expectedRevision); }
    catch (error) {
      if (error instanceof DeviceEventPeerDeliveryError) throw error;
      throw new DeviceEventPeerDeliveryError("store_conflict", error instanceof Error ? error.message : String(error));
    }
  }

  private projectionIdFor(generation: number): string { return `${this.#baseProjectionId}:generation:${generation}`; }
  private assertOpen(): void { if (this.#closed) throw new DeviceEventPeerDeliveryError("closed", "peer delivery runtime is closed"); }
}

/**
 * Synchronize at most one durable page. The caller owns the transport sink,
 * while this helper owns the pump, exact-page acknowledgement, and replay
 * semantics. It deliberately returns blocked and disconnected outcomes so a
 * caller cannot mistake a transport failure for a committed cursor advance.
 */
export async function syncDeviceEventPeerDelivery(
  runtime: DeviceEventPeerDeliveryRuntime,
  sink: DeviceEventPeerPageSinkV1,
  limit = 100,
): Promise<DeviceEventPeerDeliverySyncResultV1> {
  const pulled = runtime.pump(limit);
  if (pulled.status === "idle") {
    return { status: "idle", pending: false, acknowledgedSequence: runtime.state.acknowledgedSequence };
  }
  if (pulled.status === "gap") {
    return {
      status: "blocked", reason: "gap", pending: false,
      acknowledgedSequence: runtime.state.acknowledgedSequence,
      page: pulled.page, expectedSequence: pulled.expectedSequence,
    };
  }
  if (pulled.status === "backpressure") {
    return {
      status: "blocked", reason: "backpressure", pending: false,
      acknowledgedSequence: runtime.state.acknowledgedSequence, page: pulled.page,
    };
  }
  if (pulled.status === "snapshot_required" && !runtime.pendingPage) {
    return {
      status: "blocked", reason: "snapshot_required", pending: false,
      acknowledgedSequence: runtime.state.acknowledgedSequence, page: pulled.page,
    };
  }
  const sent = await runtime.deliver(sink);
  if (sent.status === "disconnected") {
    return {
      status: "disconnected", pending: true,
      acknowledgedSequence: runtime.state.acknowledgedSequence,
      page: sent.page, error: sent.error,
    };
  }
  if (sent.status === "idle") {
    return { status: "idle", pending: false, acknowledgedSequence: runtime.state.acknowledgedSequence };
  }
  runtime.acknowledge({ page: sent.page, ...(sent.page.snapshot ? { snapshotApplied: true } : {}) });
  const after = runtime.pump(limit);
  return {
    status: "sent",
    pending: after.status !== "idle",
    acknowledgedSequence: runtime.state.acknowledgedSequence,
    page: sent.page,
  };
}

function validateState(state: DeviceEventPeerDeliveryStateV1): void {
  if (!isDeviceEventPeerDeliveryStateV1(state)) {
    throw new DeviceEventPeerDeliveryError("invalid_state", "peer delivery state is invalid");
  }
}

function assertText(value: string, label: string): void {
  if (typeof value !== "string" || value.trim() === "") throw new DeviceEventPeerDeliveryError("invalid_state", `${label} is required`);
}

function encodedBytes(value: unknown): number { return new TextEncoder().encode(JSON.stringify(value)).byteLength; }

function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
