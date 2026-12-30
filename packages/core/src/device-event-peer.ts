import {
  isDeviceEventPeerProjectionCursorV1,
  isDeviceEventPeerProjectionPageV1,
  isDeviceEventPeerProjectionRequestV1,
  type DeviceEventPeerProjectionCursorV1,
  type DeviceEventPeerProjectionEventV1,
  type DeviceEventPeerProjectionPageV1,
  type DeviceEventPeerProjectionRequestV1,
} from "@ling-stack/contracts";
import type { DeviceEventEnvelopeV1, DeviceEventSnapshotV1 } from "@ling-stack/contracts";
import type { DeviceEventCursorPageV1 } from "./storage/sqlite/device-event-store.js";

export interface DeviceEventPeerProjectionSourceV1 {
  read(streamId: string, afterSequence: number, limit: number): DeviceEventCursorPageV1;
  snapshot(streamId: string): DeviceEventSnapshotV1 | undefined;
}

export interface DeviceEventPeerProjectionStoreV1 {
  read(projectionId: string): DeviceEventPeerProjectionCursorV1 | undefined;
  write(cursor: DeviceEventPeerProjectionCursorV1, expectedRevision?: number): DeviceEventPeerProjectionCursorV1;
}

export class DeviceEventPeerProjectionError extends Error {
  constructor(readonly code: "invalid_request" | "projection_conflict" | "owner_scope" | "generation_mismatch" | "cursor_gap" | "store_conflict", message: string) {
    super(message);
    this.name = "DeviceEventPeerProjectionError";
  }
}

export type DeviceEventPeerProjectionResultV1 =
  | { readonly status: "projected" | "duplicate"; readonly page: DeviceEventPeerProjectionPageV1 }
  | { readonly status: "snapshot_required"; readonly page: DeviceEventPeerProjectionPageV1 }
  | { readonly status: "gap"; readonly expectedSequence: number; readonly page: DeviceEventPeerProjectionPageV1 };

export class InMemoryDeviceEventPeerProjectionStore implements DeviceEventPeerProjectionStoreV1 {
  readonly #cursors = new Map<string, DeviceEventPeerProjectionCursorV1>();

  read(projectionId: string): DeviceEventPeerProjectionCursorV1 | undefined {
    const value = this.#cursors.get(projectionId);
    return value ? clone(value) : undefined;
  }

  write(cursor: DeviceEventPeerProjectionCursorV1, expectedRevision?: number): DeviceEventPeerProjectionCursorV1 {
    if (!isDeviceEventPeerProjectionCursorV1(cursor)) throw new DeviceEventPeerProjectionError("invalid_request", "projection cursor is invalid");
    const current = this.#cursors.get(cursor.projectionId);
    if (expectedRevision !== undefined && (!current || current.revision !== expectedRevision)) {
      throw new DeviceEventPeerProjectionError("store_conflict", "projection cursor revision changed");
    }
    if (current && cursor.revision !== current.revision + 1) throw new DeviceEventPeerProjectionError("store_conflict", "projection cursor revision is stale");
    if (!current && cursor.revision !== 1) throw new DeviceEventPeerProjectionError("store_conflict", "projection cursor must start at revision one");
    this.#cursors.set(cursor.projectionId, clone(cursor));
    return cursor;
  }
}

export class DeviceEventPeerProjectionManager {
  readonly store: DeviceEventPeerProjectionStoreV1;

  constructor(options: { readonly store?: DeviceEventPeerProjectionStoreV1 } = {}) {
    this.store = options.store ?? new InMemoryDeviceEventPeerProjectionStore();
  }

  project(input: DeviceEventPeerProjectionRequestV1, source: DeviceEventPeerProjectionSourceV1): DeviceEventPeerProjectionResultV1 {
    if (!isDeviceEventPeerProjectionRequestV1(input)) throw new DeviceEventPeerProjectionError("invalid_request", "device event peer projection request is invalid");
    const current = this.store.read(input.projectionId);
    if (current) {
      if (current.targetPeerId !== input.targetPeerId || current.streamId !== input.streamId
        || current.sourceOwnerKind !== input.sourceOwnerKind || current.sourceOwnerId !== input.sourceOwnerId) {
        throw new DeviceEventPeerProjectionError("projection_conflict", "projection identity changed");
      }
      if (input.requestNonce === current.lastRequestNonce && input.afterSequence === current.lastPage.afterSequence) {
        return { status: "duplicate", page: current.lastPage };
      }
      if (input.generation !== current.generation) return this.snapshotRequired(input, source);
      if (input.afterSequence < current.lastSentSequence) return { status: "duplicate", page: current.lastPage };
      if (input.afterSequence > current.lastSentSequence) {
        const page = this.emptyPage(input);
        return { status: "gap", expectedSequence: current.lastSentSequence, page };
      }
    }

    const sourcePage = source.read(input.streamId, input.afterSequence, input.limit);
    if (sourcePage.generation !== input.generation) return this.snapshotRequired(input, source, sourcePage.generation);
    const page = this.mapPage(input, sourcePage);
    const cursor: DeviceEventPeerProjectionCursorV1 = {
      schemaVersion: "1.0",
      projectionId: input.projectionId,
      targetPeerId: input.targetPeerId,
      sourceOwnerKind: input.sourceOwnerKind,
      sourceOwnerId: input.sourceOwnerId,
      streamId: input.streamId,
      generation: input.generation,
      lastSentSequence: page.nextSequence,
      revision: (current?.revision ?? 0) + 1,
      lastRequestNonce: input.requestNonce,
      lastPage: page,
    };
    try {
      this.store.write(cursor, current?.revision);
    } catch (error) {
      if (error instanceof DeviceEventPeerProjectionError) throw error;
      throw new DeviceEventPeerProjectionError("store_conflict", error instanceof Error ? error.message : String(error));
    }
    return { status: "projected", page };
  }

  private snapshotRequired(input: DeviceEventPeerProjectionRequestV1, source: DeviceEventPeerProjectionSourceV1, generation?: number): DeviceEventPeerProjectionResultV1 {
    const snapshot = source.snapshot(input.streamId);
    const page: DeviceEventPeerProjectionPageV1 = {
      ...this.emptyPage(input),
      generation: generation ?? snapshot?.generation ?? input.generation,
      snapshot: snapshot ? {
        schemaVersion: "1.0",
        snapshotId: snapshot.snapshotId,
        streamId: snapshot.streamId,
        generation: snapshot.generation,
        lastSequence: snapshot.lastSequence,
        generatedAt: snapshot.generatedAt,
        redacted: true,
      } : undefined,
    };
    return { status: "snapshot_required", page };
  }

  private emptyPage(input: DeviceEventPeerProjectionRequestV1): DeviceEventPeerProjectionPageV1 {
    return {
      schemaVersion: "1.0",
      projectionId: input.projectionId,
      targetPeerId: input.targetPeerId,
      sourceOwnerKind: input.sourceOwnerKind,
      sourceOwnerId: input.sourceOwnerId,
      streamId: input.streamId,
      generation: input.generation,
      afterSequence: input.afterSequence,
      nextSequence: input.afterSequence,
      hasMore: false,
      events: [],
    };
  }

  private mapPage(input: DeviceEventPeerProjectionRequestV1, sourcePage: DeviceEventCursorPageV1): DeviceEventPeerProjectionPageV1 {
    const events = sourcePage.events.map(event => this.mapEvent(event, input));
    const page: DeviceEventPeerProjectionPageV1 = {
      schemaVersion: "1.0",
      projectionId: input.projectionId,
      targetPeerId: input.targetPeerId,
      sourceOwnerKind: input.sourceOwnerKind,
      sourceOwnerId: input.sourceOwnerId,
      streamId: input.streamId,
      generation: sourcePage.generation,
      afterSequence: input.afterSequence,
      nextSequence: sourcePage.nextSequence,
      hasMore: sourcePage.hasMore,
      events,
    };
    if (!isDeviceEventPeerProjectionPageV1(page)) throw new DeviceEventPeerProjectionError("invalid_request", "projected event page is invalid");
    return page;
  }

  private mapEvent(event: DeviceEventEnvelopeV1, input: DeviceEventPeerProjectionRequestV1): DeviceEventPeerProjectionEventV1 {
    if (event.ownerKind !== input.sourceOwnerKind || event.ownerId !== input.sourceOwnerId) {
      throw new DeviceEventPeerProjectionError("owner_scope", "event owner does not match the projection scope");
    }
    const redacted = event.kind === "protocol_capture" || event.redactionClass !== "public";
    const projected: DeviceEventPeerProjectionEventV1 = {
      schemaVersion: "1.0",
      eventId: event.eventId,
      streamId: event.streamId,
      sourceOwnerKind: event.ownerKind,
      sourceOwnerId: event.ownerId,
      generation: event.generation,
      sequence: event.sequence,
      subjectKind: event.subjectKind,
      subjectId: event.subjectId,
      kind: event.kind,
      occurredAt: event.occurredAt,
      receivedAt: event.receivedAt,
      ...(event.freshnessUntil ? { freshnessUntil: event.freshnessUntil } : {}),
      provenance: redacted ? ["redacted"] : [...event.provenance],
      redacted,
      payload: redacted ? { redacted: true } : event.payload,
    };
    return projected;
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
