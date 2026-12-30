import { remoteMobileDeviceEventSnapshot } from "@ling-stack/remote-protocol";
import type {
  DeviceEventEnvelopeV1,
  DeviceEventPeerProjectionEventV1,
  DeviceEventPeerProjectionPageV1,
  DeviceEventPeerProjectionSnapshotV1,
} from "@ling-stack/contracts";
import { mobileDeviceDigest } from "./mobile-device-digest.ts";
import {
  MobileDeviceEventPeerPageStore,
  type MobileDeviceEventPeerPageBindingV1,
} from "./mobile-device-event-peer-page-store.ts";
import type { MobileDeviceEventSink } from "./mobile-device-event-projection.ts";

export interface MobileDeviceEventPeerPageSinkOptions {
  readonly store: MobileDeviceEventPeerPageStore | Promise<MobileDeviceEventPeerPageStore>;
  readonly ownerId: string;
  readonly targetPeerId: string;
  readonly scope: {
    readonly gatewayId: string;
    readonly deviceId: string;
    readonly deviceEpoch: number;
    readonly workspaceBindingId: string;
    readonly targetDeviceId: string;
    readonly connectionRevision: string;
  };
  readonly streamId: string;
  readonly generation: number;
  readonly deliver: (
    event: DeviceEventEnvelopeV1,
    signal?: AbortSignal,
    snapshot?: DeviceEventPeerProjectionSnapshotV1,
  ) => Promise<"appended" | "duplicate">;
  readonly now?: () => string;
}

/** Persists one redacted page before Gateway delivery and acknowledges it after the exact response. */
export class MobileDeviceEventPeerPageSink implements MobileDeviceEventSink {
  readonly #store: MobileDeviceEventPeerPageStore | Promise<MobileDeviceEventPeerPageStore>;
  readonly #binding: MobileDeviceEventPeerPageBindingV1;
  readonly #projectionId: string;
  readonly #generation: number;
  readonly #scope: Pick<MobileDeviceEventPeerPageSinkOptions["scope"], "targetDeviceId" | "connectionRevision">;
  readonly #deliver: MobileDeviceEventPeerPageSinkOptions["deliver"];
  readonly #now: () => string;

  constructor(options: MobileDeviceEventPeerPageSinkOptions) {
    this.#store = options.store;
    this.#generation = options.generation;
    this.#deliver = options.deliver;
    this.#now = options.now ?? (() => new Date().toISOString());
    // Match the Gateway inbox scope across reconnects without retaining raw pairing metadata in a page.
    const scope = options.scope;
    this.#scope = { targetDeviceId: scope.targetDeviceId, connectionRevision: scope.connectionRevision };
    const deliveryId = mobileDeviceDigest([
      options.ownerId, options.targetPeerId, options.streamId, scope.gatewayId, scope.deviceId, scope.deviceEpoch,
      scope.workspaceBindingId, scope.targetDeviceId, scope.connectionRevision,
    ]);
    this.#projectionId = `mobile-event-projection:${deliveryId}`;
    const inboxId = `mobile-event-outbox:${deliveryId}`;
    this.#binding = {
      inboxId, sourceOwnerKind: "mobile", sourceOwnerId: options.ownerId,
      targetPeerId: options.targetPeerId, streamId: options.streamId,
    };
  }

  async append(event: DeviceEventEnvelopeV1, signal?: AbortSignal): Promise<"appended" | "duplicate"> {
    if (signal?.aborted) throw new Error("mobile_device_events_aborted");
    if (event.ownerKind !== "mobile" || event.ownerId !== this.#binding.sourceOwnerId
      || event.streamId !== this.#binding.streamId || event.generation !== this.#generation) {
      throw new Error("mobile_device_event_binding_changed");
    }
    const store = await this.#store;
    if (signal?.aborted) throw new Error("mobile_device_events_aborted");
    const snapshot = event.generation > 1 ? remoteMobileDeviceEventSnapshot(event, this.#scope) : undefined;
    const page = pageFor(event, this.#projectionId, this.#binding.targetPeerId, snapshot);
    const queued = await store.enqueue(this.#binding, page, this.#now());
    if (signal?.aborted) throw new Error("mobile_device_events_aborted");
    const cursor = await store.cursor(this.#binding.inboxId);
    if (signal?.aborted) throw new Error("mobile_device_events_aborted");
    const status = queued.status === "duplicate" && cursor?.generation === event.generation
      && cursor.acknowledgedSequence >= event.sequence
      ? "duplicate"
      : await this.#deliver(event, signal, queued.page.snapshot);
    if (signal?.aborted) throw new Error("mobile_device_events_aborted");
    await store.acknowledge(this.#binding, page, this.#now());
    return status;
  }
}

function pageFor(
  event: DeviceEventEnvelopeV1,
  projectionId: string,
  targetPeerId: string,
  snapshot?: DeviceEventPeerProjectionSnapshotV1,
): DeviceEventPeerProjectionPageV1 {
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
    ...(event.freshnessUntil === undefined ? {} : { freshnessUntil: event.freshnessUntil }),
    provenance: event.provenance,
    redacted: true,
    payload: event.payload,
  };
  return {
    schemaVersion: "1.0", projectionId, targetPeerId,
    sourceOwnerKind: "mobile", sourceOwnerId: event.ownerId, streamId: event.streamId,
    generation: event.generation, afterSequence: event.sequence - 1, nextSequence: event.sequence,
    hasMore: false, events: [projected],
    ...(snapshot === undefined ? {} : { snapshot }),
  };
}
