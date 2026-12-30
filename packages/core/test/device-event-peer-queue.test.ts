import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type {
  DeviceEventEnvelopeV1,
  DeviceEventSnapshotV1,
} from "@ling-stack/contracts";
import {
  DeviceEventPeerDeliveryError,
  DeviceEventPeerDeliveryRuntime,
  DeviceEventPeerProjectionManager,
  InMemoryDeviceEventPeerDeliveryStateStore,
  SqliteDeviceEventPeerDeliveryStateStore,
  type DeviceEventPeerProjectionSourceV1,
} from "../dist/index.js";

const event = (sequence: number, generation = 1, kind: DeviceEventEnvelopeV1["kind"] = "device_state", payload: DeviceEventEnvelopeV1["payload"] = { value: sequence }): DeviceEventEnvelopeV1 => ({
  schemaVersion: "1.0",
  eventId: `event-${generation}-${sequence}`,
  streamId: "stream-1",
  ownerKind: "daemon",
  ownerId: "daemon-1",
  generation,
  sequence,
  subjectKind: "device",
  subjectId: "device-1",
  kind,
  occurredAt: `2026-11-30T12:00:0${sequence}.000Z`,
  receivedAt: `2026-11-30T12:00:0${sequence}.100Z`,
  provenance: ["fixture"],
  redactionClass: "public",
  payload,
});

function sourceState(events: DeviceEventEnvelopeV1[], generation = 1, snapshotLastSequence = 0): {
  readonly source: DeviceEventPeerProjectionSourceV1;
  setGeneration(nextGeneration: number, nextEvents: DeviceEventEnvelopeV1[], nextSnapshotLastSequence?: number): void;
} {
  let currentGeneration = generation;
  let currentEvents = events;
  let currentSnapshotLastSequence = snapshotLastSequence;
  const source: DeviceEventPeerProjectionSourceV1 = {
    read: (streamId, afterSequence, limit) => {
      const selected = currentEvents.filter(item => item.streamId === streamId && item.sequence > afterSequence).slice(0, limit);
      return {
        streamId,
        generation: currentGeneration,
        events: selected,
        nextSequence: selected.at(-1)?.sequence ?? afterSequence,
        hasMore: currentEvents.filter(item => item.sequence > afterSequence).length > limit,
      };
    },
    snapshot: streamId => ({
      schemaVersion: "1.0",
      snapshotId: `snapshot-${currentGeneration}`,
      streamId,
      generation: currentGeneration,
      lastSequence: currentSnapshotLastSequence,
      generatedAt: "2026-11-30T12:01:00.000Z",
      state: { status: "recovered" },
    } satisfies DeviceEventSnapshotV1),
  };
  return {
    source,
    setGeneration(nextGeneration, nextEvents, nextSnapshotLastSequence = 0) {
      currentGeneration = nextGeneration;
      currentEvents = nextEvents;
      currentSnapshotLastSequence = nextSnapshotLastSequence;
    },
  };
}

test("peer delivery queues a redacted page and advances only after peer acknowledgement", async () => {
  const { source } = sourceState([event(1), { ...event(2), redactionClass: "secret_adjacent", payload: { token: "secret" } }]);
  const runtime = new DeviceEventPeerDeliveryRuntime({
    deliveryId: "delivery-1",
    projectionId: "projection-1",
    targetPeerId: "mobile-1",
    sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-1",
    streamId: "stream-1",
    source,
    now: () => "2026-11-30T12:02:00.000Z",
    nonce: () => "nonce-1",
  });
  const pulled = runtime.pump(10);
  assert.equal(pulled.status, "queued");
  if (pulled.status !== "queued") return;
  assert.equal(pulled.page.events.length, 2);
  assert.deepEqual(pulled.page.events[1]?.payload, { redacted: true });
  const sent: string[] = [];
  assert.deepEqual(await runtime.deliver({ send: page => { sent.push(page.projectionId); } }), { status: "sent", page: pulled.page });
  assert.deepEqual(sent, ["projection-1:generation:1"]);
  assert.equal(runtime.state.acknowledgedSequence, 0);
  runtime.acknowledge({ page: pulled.page });
  assert.equal(runtime.state.acknowledgedSequence, 2);
  assert.equal(runtime.pump().status, "idle");
});

test("peer delivery retains the same page across disconnect and runtime reopen", async () => {
  const { source } = sourceState([event(1)]);
  const projection = new DeviceEventPeerProjectionManager();
  const stateStore = new InMemoryDeviceEventPeerDeliveryStateStore();
  const first = new DeviceEventPeerDeliveryRuntime({
    deliveryId: "delivery-2", projectionId: "projection-2", targetPeerId: "pc-1", sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-1", streamId: "stream-1", source, projection, stateStore,
  });
  const pulled = first.pump();
  assert.equal(pulled.status, "queued");
  if (pulled.status !== "queued") return;
  const failure = await first.deliver({ send: () => { throw new Error("link down"); } });
  assert.equal(failure.status, "disconnected");
  assert.equal(first.state.acknowledgedSequence, 0);

  const reopened = new DeviceEventPeerDeliveryRuntime({
    deliveryId: "delivery-2", projectionId: "projection-2", targetPeerId: "pc-1", sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-1", streamId: "stream-1", source, projection, stateStore,
  });
  const replay = reopened.reconnect();
  assert.equal(replay.status, "pending");
  if (replay.status !== "pending") return;
  assert.deepEqual(replay.page, pulled.page);
  assert.equal((await reopened.deliver({ send: page => assert.deepEqual(page, pulled.page) })).status, "sent");
  reopened.acknowledge({ page: replay.page });
  assert.equal(reopened.state.acknowledgedSequence, 1);
});

test("generation change requires an applied snapshot before switching projection generation", () => {
  const state = sourceState([event(1)]);
  const projection = new DeviceEventPeerProjectionManager();
  const runtime = new DeviceEventPeerDeliveryRuntime({
    deliveryId: "delivery-3", projectionId: "projection-3", targetPeerId: "mobile-2", sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-1", streamId: "stream-1", source: state.source, projection,
  });
  const first = runtime.pump();
  assert.equal(first.status, "queued");
  if (first.status !== "queued") return;
  runtime.acknowledge({ page: first.page });
  state.setGeneration(2, [event(2, 2)], 1);
  const snapshot = runtime.pump();
  assert.equal(snapshot.status, "snapshot_required");
  if (snapshot.status !== "snapshot_required") return;
  assert.ok(snapshot.page.snapshot);
  assert.throws(() => runtime.acknowledge({ page: snapshot.page }), (error: unknown) =>
    error instanceof DeviceEventPeerDeliveryError && error.code === "snapshot_required");
  runtime.acknowledge({ page: snapshot.page, snapshotApplied: true });
  assert.equal(runtime.state.generation, 2);
  assert.equal(runtime.state.acknowledgedSequence, 1);
  const next = runtime.pump();
  assert.equal(next.status, "queued");
  if (next.status === "queued") assert.equal(next.page.events[0]?.sequence, 2);
});

test("a newer snapshot can reset the sequence but an older generation cannot roll it back", () => {
  const state = sourceState([event(1), event(2)]);
  const runtime = new DeviceEventPeerDeliveryRuntime({
    deliveryId: "delivery-reset", projectionId: "projection-reset", targetPeerId: "mobile-2",
    sourceOwnerKind: "daemon", sourceOwnerId: "daemon-1", streamId: "stream-1", source: state.source,
  });
  runtime.acknowledge({ page: runtime.pump().page });
  assert.equal(runtime.state.acknowledgedSequence, 2);
  state.setGeneration(2, [event(1, 2)], 0);
  const reset = runtime.pump();
  assert.equal(reset.status, "snapshot_required");
  runtime.acknowledge({ page: reset.page, snapshotApplied: true });
  assert.equal(runtime.state.acknowledgedSequence, 0);
  const active = runtime.pump();
  assert.equal(active.page.events[0]?.sequence, 1);
  runtime.acknowledge({ page: active.page });
  state.setGeneration(1, [], 8);
  assert.throws(() => runtime.pump(), { code: "generation_mismatch" });
  assert.equal(runtime.pendingPage, undefined);
  assert.equal(runtime.state.generation, 2);
  assert.equal(runtime.state.acknowledgedSequence, 1);
});

test("page budget reports backpressure without acknowledging or losing telemetry", () => {
  const { source } = sourceState([event(1, 1, "telemetry", { value: "x".repeat(300) })]);
  const projection = new DeviceEventPeerProjectionManager();
  const stateStore = new InMemoryDeviceEventPeerDeliveryStateStore();
  const blocked = new DeviceEventPeerDeliveryRuntime({
    deliveryId: "delivery-4", projectionId: "projection-4", targetPeerId: "mobile-3", sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-1", streamId: "stream-1", source, projection, stateStore, maxPageBytes: 20,
  });
  const result = blocked.pump();
  assert.equal(result.status, "backpressure");
  assert.equal(blocked.state.acknowledgedSequence, 0);
  assert.equal(blocked.pendingPage, undefined);

  const recovered = new DeviceEventPeerDeliveryRuntime({
    deliveryId: "delivery-4", projectionId: "projection-4", targetPeerId: "mobile-3", sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-1", streamId: "stream-1", source, projection, stateStore, maxPageBytes: 20_000,
  });
  const replay = recovered.reconnect();
  assert.equal(replay.status, "recovered");
  if (replay.status === "recovered") assert.equal(replay.page.events[0]?.kind, "telemetry");
  assert.equal(recovered.state.acknowledgedSequence, 0);
});

test("sqlite delivery state reopens the in-flight page and cursor", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-event-peer-delivery-"));
  const databasePath = join(directory, "delivery.sqlite");
  try {
    const stateStore = new SqliteDeviceEventPeerDeliveryStateStore({ databasePath });
    const { source } = sourceState([event(1)]);
    const projection = new DeviceEventPeerProjectionManager();
    const first = new DeviceEventPeerDeliveryRuntime({
      deliveryId: "delivery-5", projectionId: "projection-5", targetPeerId: "mobile-5", sourceOwnerKind: "daemon",
      sourceOwnerId: "daemon-1", streamId: "stream-1", source, projection, stateStore,
    });
    const page = first.pump();
    assert.equal(page.status, "queued");
    stateStore.close();

    const reopenedStore = new SqliteDeviceEventPeerDeliveryStateStore({ databasePath });
    const reopened = new DeviceEventPeerDeliveryRuntime({
      deliveryId: "delivery-5", projectionId: "projection-5", targetPeerId: "mobile-5", sourceOwnerKind: "daemon",
      sourceOwnerId: "daemon-1", streamId: "stream-1", source, projection, stateStore: reopenedStore,
    });
    const pending = reopened.reconnect();
    assert.equal(pending.status, "pending");
    if (pending.status === "pending" && page.status === "queued") assert.deepEqual(pending.page, page.page);
    if (pending.status === "pending") reopened.acknowledge({ page: pending.page });
    assert.equal(reopened.state.acknowledgedSequence, 1);
    reopenedStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
