import {
  type DeviceEventEnvelopeV1,
  type DeviceEventSnapshotV1,
  isDeviceEventEnvelopeV1,
  isDeviceEventSnapshotV1,
} from "@ling-stack/contracts";
import {
  SqliteDeviceEventStore,
  type DeviceEventConsumerCheckpointV1,
  type DeviceEventConsumerPageV1,
  type SqliteDeviceEventStoreOptions,
} from "./storage/sqlite/device-event-store.js";

export type DeviceEventAppendResult =
  | { readonly status: "appended"; readonly event: DeviceEventEnvelopeV1 }
  | { readonly status: "duplicate"; readonly event: DeviceEventEnvelopeV1 }
  | { readonly status: "gap"; readonly expectedSequence: number; readonly event: DeviceEventEnvelopeV1 };

export class DeviceEventStreamError extends Error {
  constructor(readonly code: "invalid_event" | "invalid_snapshot" | "generation_mismatch", message: string) {
    super(message);
    this.name = "DeviceEventStreamError";
  }
}

export class InMemoryDeviceEventStream {
  readonly #events = new Map<string, DeviceEventEnvelopeV1>();
  #generation = 1;
  #lastSequence = 0;
  #snapshot?: DeviceEventSnapshotV1;

  get generation(): number {
    return this.#generation;
  }

  get lastSequence(): number {
    return this.#lastSequence;
  }

  append(event: DeviceEventEnvelopeV1): DeviceEventAppendResult {
    if (!isDeviceEventEnvelopeV1(event)) throw new DeviceEventStreamError("invalid_event", "device event is invalid");
    if (event.generation !== this.#generation) {
      throw new DeviceEventStreamError("generation_mismatch", "device event belongs to another stream generation");
    }
    const existing = this.#events.get(event.eventId);
    if (existing) return { status: "duplicate", event: existing };
    if (event.sequence <= this.#lastSequence) {
      const bySequence = [...this.#events.values()].find(item => item.sequence === event.sequence);
      if (bySequence) return { status: "duplicate", event: bySequence };
    }
    if (event.sequence > this.#lastSequence + 1) {
      return { status: "gap", expectedSequence: this.#lastSequence + 1, event };
    }
    this.#events.set(event.eventId, event);
    this.#lastSequence = event.sequence;
    return { status: "appended", event };
  }

  applySnapshot(snapshot: DeviceEventSnapshotV1): void {
    if (!isDeviceEventSnapshotV1(snapshot)) throw new DeviceEventStreamError("invalid_snapshot", "device event snapshot is invalid");
    if (snapshot.streamId === "") throw new DeviceEventStreamError("invalid_snapshot", "snapshot stream id is required");
    this.#generation = snapshot.generation;
    this.#lastSequence = snapshot.lastSequence;
    this.#snapshot = snapshot;
    this.#events.clear();
  }

  snapshot(): DeviceEventSnapshotV1 | undefined {
    return this.#snapshot;
  }

  events(): readonly DeviceEventEnvelopeV1[] {
    return [...this.#events.values()].sort((left, right) => left.sequence - right.sequence);
  }
}

export interface SqliteDeviceEventStreamOptions extends SqliteDeviceEventStoreOptions {
  readonly streamId: string;
}

/** Event stream facade that preserves the in-memory API while reopening from SQLite. */
export class SqliteDeviceEventStream {
  readonly store: SqliteDeviceEventStore;
  readonly streamId: string;

  constructor(options: SqliteDeviceEventStreamOptions) {
    if (!options.streamId) throw new DeviceEventStreamError("invalid_event", "event stream id is required");
    this.store = new SqliteDeviceEventStore(options);
    this.streamId = options.streamId;
  }

  get generation(): number {
    return this.store.getHead(this.streamId)?.generation ?? this.store.getSnapshot(this.streamId)?.generation ?? 1;
  }

  get lastSequence(): number {
    return this.store.getHead(this.streamId)?.lastSequence ?? this.store.getSnapshot(this.streamId)?.lastSequence ?? 0;
  }

  append(event: DeviceEventEnvelopeV1): DeviceEventAppendResult {
    if (event.streamId !== this.streamId) {
      throw new DeviceEventStreamError("invalid_event", "event belongs to another stream");
    }
    return this.store.append(event);
  }

  applySnapshot(snapshot: DeviceEventSnapshotV1): void {
    if (snapshot.streamId !== this.streamId) {
      throw new DeviceEventStreamError("invalid_snapshot", "snapshot belongs to another stream");
    }
    this.store.applySnapshot(snapshot);
  }

  snapshot(): DeviceEventSnapshotV1 | undefined {
    return this.store.getSnapshot(this.streamId);
  }

  events(limit = 1000): readonly DeviceEventEnvelopeV1[] {
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      throw new DeviceEventStreamError("invalid_event", "event limit is invalid");
    }
    return this.store.read(this.streamId, 0, limit).events;
  }

  acknowledge(consumerId: string, generation: number, lastAckSequence: number, updatedAt: string): DeviceEventConsumerCheckpointV1 {
    return this.store.acknowledge(this.streamId, consumerId, generation, lastAckSequence, updatedAt);
  }

  pending(consumerId: string, limit = 100): DeviceEventConsumerPageV1 {
    return this.store.readPending(this.streamId, consumerId, limit);
  }

  close(): void {
    this.store.close();
  }
}
