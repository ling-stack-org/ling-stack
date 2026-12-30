import type {
  DeviceEventPeerProjectionSourceV1,
} from "./device-event-peer.js";
import type {
  DeviceEventSnapshotV1,
} from "@ling-stack/contracts";
import {
  SqliteDeviceEventStore,
  type DeviceEventCursorPageV1,
} from "./storage/sqlite/device-event-store.js";

/**
 * Adapts the owner event store to the peer projection source contract.
 *
 * The projection layer must read the same durable stream that accepts source
 * observations. Keeping this adapter explicit prevents a peer from being
 * projected from an unrelated in-memory fixture or a second cursor store.
 */
export class SqliteDeviceEventPeerProjectionSource implements DeviceEventPeerProjectionSourceV1 {
  readonly #store: SqliteDeviceEventStore;
  readonly #streamId: string;

  constructor(options: { readonly store: SqliteDeviceEventStore; readonly streamId: string }) {
    if (!options.streamId.trim()) throw new Error("device event peer stream id is required");
    this.#store = options.store;
    this.#streamId = options.streamId;
  }

  read(streamId: string, afterSequence: number, limit: number): DeviceEventCursorPageV1 {
    this.assertStream(streamId);
    return this.#store.read(streamId, afterSequence, limit);
  }

  snapshot(streamId: string): DeviceEventSnapshotV1 | undefined {
    this.assertStream(streamId);
    return this.#store.getSnapshot(streamId);
  }

  private assertStream(streamId: string): void {
    if (streamId !== this.#streamId) throw new Error("device event peer source stream mismatch");
  }
}
