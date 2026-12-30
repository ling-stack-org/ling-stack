import assert from "node:assert/strict";
import { unlinkSync } from "node:fs";
import test from "node:test";
import type { DeviceEventEnvelopeV1, DeviceEventPeerProjectionPageV1 } from "@ling-stack/contracts";
import { MobileDeviceEventPeerPageSink } from "../src/device/mobile-device-event-peer-page-sink.ts";
import type { MobileDeviceEventPeerPageBindingV1, MobileDeviceEventPeerPageStore } from "../src/device/mobile-device-event-peer-page-store.ts";
import { openMobileEventTestStore as opened } from "./mobile-device-event-test-store.ts";

const binding: MobileDeviceEventPeerPageBindingV1 = {
  inboxId: "mobile-event-outbox:phone-a:pc-a:stream-a",
  sourceOwnerKind: "mobile",
  sourceOwnerId: "phone-a",
  targetPeerId: "pc-a",
  streamId: "stream-a",
};

const scope = {
  gatewayId: "gateway-a", deviceId: "handset-a", deviceEpoch: 1,
  workspaceBindingId: "workspace-a", targetDeviceId: "register-a", connectionRevision: "connection-a",
};

function page(sequence: number): DeviceEventPeerProjectionPageV1 {
  return {
    schemaVersion: "1.0", projectionId: "projection-a", targetPeerId: binding.targetPeerId,
    sourceOwnerKind: "mobile", sourceOwnerId: binding.sourceOwnerId, streamId: binding.streamId,
    generation: 1, afterSequence: sequence - 1, nextSequence: sequence, hasMore: false,
    events: [{
      schemaVersion: "1.0", eventId: `event-${sequence}`, streamId: binding.streamId,
      sourceOwnerKind: "mobile", sourceOwnerId: binding.sourceOwnerId, generation: 1, sequence,
      subjectKind: "task", subjectId: "task-a", kind: "task_transition", occurredAt: "2026-12-20T10:00:00.000Z",
      receivedAt: "2026-12-20T10:00:00.000Z", provenance: ["mobile-journal"], redacted: true,
      payload: { source: "mobile_journal", journalKind: "task_created", taskStatus: "created", connection: { state: "disconnected", connectionRevision: "rev-a" } },
    }],
  };
}

function event(sequence: number, generation = 1): DeviceEventEnvelopeV1 {
  return {
    schemaVersion: "1.0", eventId: `event-${generation}-${sequence}`, streamId: binding.streamId, ownerKind: "mobile", ownerId: binding.sourceOwnerId,
    generation, sequence, subjectKind: "task", subjectId: "task-a", kind: "task_transition",
    occurredAt: "2026-12-20T10:00:00.000Z", receivedAt: "2026-12-20T10:00:00.000Z", provenance: ["mobile-journal"],
    redactionClass: "public", payload: { source: "mobile_journal", journalKind: "task_created", taskStatus: "created", connection: { state: "disconnected", connectionRevision: "rev-a" } },
  };
}

test("Mobile event pages survive a SQLite reopen and preserve exact-page acknowledgement", async () => {
  const path = `/tmp/ling-mobile-event-peer-${process.pid}-${Date.now()}.sqlite`;
  const first = await opened(path);
  try {
    await first.store.bind(binding, "2026-12-20T10:00:00.000Z");
    const firstPage = page(1);
    assert.equal((await first.store.enqueue(binding, firstPage)).status, "queued");
    assert.deepEqual(await first.store.pending(binding), firstPage);
    await first.store.close();

    const reopened = await opened(path);
    try {
      assert.deepEqual(await reopened.store.pending(binding), firstPage);
      assert.equal((await reopened.store.enqueue(binding, firstPage)).status, "duplicate");
      assert.equal((await reopened.store.acknowledge(binding, firstPage)).acknowledgedSequence, 1);
      assert.equal(await reopened.store.pending(binding), undefined);
      assert.deepEqual(await reopened.store.cursor(binding.inboxId), { generation: 1, acknowledgedSequence: 1, revision: 2 });
      assert.equal((await reopened.store.acknowledge(binding, firstPage)).acknowledgedSequence, 1);
    } finally {
      await reopened.store.close();
    }
  } finally {
    try { first.database.close(); } catch { /* already closed */ }
    unlinkSync(path);
  }
});

test("Mobile event page sink leaves the exact page pending after delivery loss and retries it idempotently", async () => {
  const path = `/tmp/ling-mobile-event-peer-sink-${process.pid}-${Date.now()}.sqlite`;
  const { store, database } = await opened(path);
  try {
    let deliveries = 0;
    const sink = new MobileDeviceEventPeerPageSink({
      store, scope, ownerId: binding.sourceOwnerId, targetPeerId: binding.targetPeerId, streamId: binding.streamId, generation: 1,
      deliver: async () => {
        deliveries++;
        if (deliveries === 1) throw new Error("gateway response lost");
        return "appended";
      },
    });
    await assert.rejects(sink.append(event(1)), /gateway response lost/);
    const inboxId = database.prepare("SELECT inbox_id FROM mobile_device_event_peer_inboxes").get()?.inbox_id;
    assert.equal(typeof inboxId, "string");
    const active = { ...binding, inboxId: String(inboxId) };
    const pending = await store.pending(active);
    assert.ok(pending);
    assert.equal(pending.nextSequence, 1);
    assert.equal(await sink.append(event(1)), "appended");
    assert.equal(deliveries, 2);
    assert.equal(await store.pending(active), undefined);
    assert.equal((await store.cursor(active.inboxId))?.acknowledgedSequence, 1);
  } finally {
    try { await store.close(); } catch { /* already closed */ }
    try { database.close(); } catch { /* already closed */ }
    unlinkSync(path);
  }
});

test("Mobile event page sink carries a redacted snapshot when a journal generation changes", async t => {
  const { store, database } = await opened(":memory:");
  t.after(() => store.close());
  let attempts = 0;
  const sink = new MobileDeviceEventPeerPageSink({
    store, scope, ownerId: binding.sourceOwnerId, targetPeerId: binding.targetPeerId, streamId: binding.streamId, generation: 2,
    deliver: async () => {
      attempts++;
      if (attempts === 1) throw new Error("gateway response lost");
      return "appended";
    },
  });
  await assert.rejects(sink.append(event(1, 2)), /gateway response lost/);
  const inboxId = String(database.prepare("SELECT inbox_id FROM mobile_device_event_peer_inboxes").get()?.inbox_id);
  const pending = await store.pending({ ...binding, inboxId });
  assert.equal(pending?.generation, 2);
  assert.equal(pending?.snapshot?.generation, 2);
  assert.equal(pending?.snapshot?.lastSequence, 1);
  assert.equal(pending?.snapshot?.redacted, true);
  assert.equal((await sink.append(event(1, 2))), "appended");
  assert.deepEqual(await store.cursor(inboxId), { generation: 2, acknowledgedSequence: 1, revision: 2 });
});

test("an interrupted acknowledgement keeps both the pending page and its last committed cursor", async t => {
  const { store, database } = await opened(":memory:");
  t.after(() => store.close());
  const first = page(1);
  await store.enqueue(binding, first);
  database.exec(`CREATE TRIGGER fail_cursor BEFORE UPDATE ON mobile_device_event_peer_inboxes
    BEGIN SELECT RAISE(ABORT, 'cursor unavailable'); END`);
  await assert.rejects(store.acknowledge(binding, first), /cursor unavailable/);
  assert.deepEqual(await store.pending(binding), first);
  assert.equal((await store.cursor(binding.inboxId))?.acknowledgedSequence, 0);
  database.exec("DROP TRIGGER fail_cursor");
  assert.equal((await store.acknowledge(binding, first)).acknowledgedSequence, 1);
});

test("reconnect resumes only the matching Gateway scope and unpair clears only that peer", async t => {
  const { store, database } = await opened(":memory:");
  t.after(() => store.close());
  let deliveries = 0;
  const replay = (changes: Partial<typeof scope>, peer = binding.targetPeerId) => new MobileDeviceEventPeerPageSink({
    store, scope: { ...scope, ...changes }, ownerId: binding.sourceOwnerId, targetPeerId: peer,
    streamId: binding.streamId, generation: 1,
    deliver: async () => { deliveries++; return "appended"; },
  }).append(event(1));
  assert.equal(await replay({}), "appended");
  assert.equal(await replay({}), "duplicate");
  for (const change of [
    { gatewayId: "gateway-b" }, { deviceId: "handset-b" }, { deviceEpoch: 2 },
    { workspaceBindingId: "workspace-b" }, { targetDeviceId: "register-b" }, { connectionRevision: "connection-b" },
  ]) assert.equal(await replay(change), "appended");
  assert.equal(deliveries, 7);
  assert.equal(await replay({}, "pc-b"), "appended");
  await store.clearTargetPeer(binding.targetPeerId);
  assert.equal(database.prepare("SELECT count(*) n FROM mobile_device_event_peer_pages").get()?.n, 1);
  assert.equal(database.prepare("SELECT count(*) n FROM mobile_device_event_peer_inboxes").get()?.n, 1);
  assert.equal(await replay({}, "pc-b"), "duplicate");
  assert.equal(await replay({}), "appended");
});

test("revocation while SQLite opens cannot recreate a cleared outbox", async t => {
  const { store, database } = await opened(":memory:");
  t.after(() => store.close());
  let resolveOpening!: (store: MobileDeviceEventPeerPageStore) => void;
  const opening = new Promise<MobileDeviceEventPeerPageStore>(resolve => { resolveOpening = resolve; });
  const lifetime = new AbortController();
  const sink = new MobileDeviceEventPeerPageSink({
    store: opening, scope, ownerId: binding.sourceOwnerId, targetPeerId: binding.targetPeerId,
    streamId: binding.streamId, generation: 1, deliver: async () => assert.fail("delivery after revocation"),
  });
  const attempt = sink.append(event(1), lifetime.signal);
  lifetime.abort();
  await store.clearTargetPeer(binding.targetPeerId);
  resolveOpening(store);
  await assert.rejects(attempt, /mobile_device_events_aborted/);
  assert.equal(database.prepare("SELECT count(*) n FROM mobile_device_event_peer_inboxes").get()?.n, 0);
});
