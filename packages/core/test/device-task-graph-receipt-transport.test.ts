import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import type { DeviceTaskGraphDispatchReceiptV1, DeviceTaskGraphReceiptReplicationEnvelopeV1 } from "@ling-stack/contracts";
import {
  DeviceTaskGraphReceiptReplicationTransportError,
  DeviceTaskGraphReceiptReplicationTransportRuntime,
  InMemoryDeviceTaskGraphReceiptReplicationDeliveryStore,
  SqliteDeviceTaskGraphReceiptDeliveryStore,
} from "../dist/index.js";
import type { DeviceTaskGraphReceiptReplicationAppendResultV1, DeviceTaskGraphReceiptReplicationDeliveryStoreV1 } from "../dist/index.js";

const receipt = (overrides: Partial<DeviceTaskGraphDispatchReceiptV1> = {}): DeviceTaskGraphDispatchReceiptV1 => ({
  schemaVersion: "1.0",
  actionId: "graph-transport:node-1",
  graphId: "graph-transport",
  nodeId: "node-1",
  ownerKind: "mobile",
  ownerId: "phone-transport",
  idempotencyKey: "graph-transport:node-1",
  fingerprint: "a".repeat(64),
  routeRevision: "phone-route-1",
  status: "verified",
  resultRefs: ["evidence:transport"],
  issuedAt: "2026-11-30T18:00:00.000Z",
  completedAt: "2026-11-30T18:00:01.000Z",
  ...overrides,
});

class PeerChannel {
  peer?: PeerChannel;
  #listener?: (envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1) => DeviceTaskGraphReceiptReplicationAppendResultV1;

  async send(envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): Promise<DeviceTaskGraphReceiptReplicationAppendResultV1> {
    const peer = this.peer;
    if (!peer || !peer.#listener) throw new Error("peer channel is offline");
    return peer.#listener(envelope);
  }

  onEnvelope(listener: (envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1) => DeviceTaskGraphReceiptReplicationAppendResultV1): () => void {
    this.#listener = listener;
    return () => {
      if (this.#listener === listener) this.#listener = undefined;
    };
  }
}

function pair(): readonly [PeerChannel, PeerChannel] {
  const left = new PeerChannel();
  const right = new PeerChannel();
  left.peer = right;
  right.peer = left;
  return [left, right];
}

function transport(
  sourceOwnerKind: "mobile" | "daemon" = "mobile",
  deliveryStore: DeviceTaskGraphReceiptReplicationDeliveryStoreV1 = new InMemoryDeviceTaskGraphReceiptReplicationDeliveryStore(),
  targetRouteRevision: string | (() => string) = "phone-route-1",
) {
  return new DeviceTaskGraphReceiptReplicationTransportRuntime({
    sourceOwnerKind,
    sourceOwnerId: sourceOwnerKind === "mobile" ? "phone-transport" : "daemon-transport",
    targetOwnerKind: sourceOwnerKind === "mobile" ? "daemon" : "mobile",
    targetOwnerId: sourceOwnerKind === "mobile" ? "daemon-transport" : "phone-transport",
    targetRouteRevision,
    deliveryStore,
  });
}

test("receipt transport queues, sends, and accepts a graph receipt across a peer channel", async () => {
  const source = transport();
  const target = new DeviceTaskGraphReceiptReplicationTransportRuntime({
    sourceOwnerKind: "mobile",
    sourceOwnerId: "phone-transport",
    targetOwnerKind: "daemon",
    targetOwnerId: "daemon-transport",
    targetRouteRevision: "phone-route-1",
  });
  const [sourceChannel, targetChannel] = pair();
  await target.connect(targetChannel);
  await source.connect(sourceChannel);

  const envelope = await source.publish({ receipt: receipt() });
  assert.equal(source.pending().length, 0);
  assert.deepEqual(target.replication.store.readAction(target.scope, envelope.receipt.actionId), envelope);
});

test("failed delivery keeps the exact envelope for reconnect replay", async () => {
  const source = transport();
  await source.connect({ send: async () => { throw new Error("link down"); } });
  await assert.rejects(
    () => source.publish({ receipt: receipt({ actionId: "graph-transport:node-failed", nodeId: "node-failed" }) }),
    (error: unknown) => error instanceof DeviceTaskGraphReceiptReplicationTransportError && error.code === "delivery_failed",
  );
  assert.equal(source.pending().length, 1);
  source.disconnect();

  const target = new DeviceTaskGraphReceiptReplicationTransportRuntime({
    sourceOwnerKind: "mobile",
    sourceOwnerId: "phone-transport",
    targetOwnerKind: "daemon",
    targetOwnerId: "daemon-transport",
    targetRouteRevision: "phone-route-1",
  });
  const [sourceChannel, targetChannel] = pair();
  await target.connect(targetChannel);
  await source.connect(sourceChannel);
  assert.equal(source.pending().length, 0);
  assert.equal(target.replication.store.readLastSequence(target.scope), 1);
});

test("SQLite delivery outbox reopens pending envelopes", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-task-graph-receipt-delivery-"));
  const databasePath = join(directory, "delivery.sqlite");
  try {
    const firstStore = new SqliteDeviceTaskGraphReceiptDeliveryStore({ databasePath });
    const source = transport("mobile", firstStore);
    await source.connect({ send: async () => { throw new Error("offline"); } });
    await assert.rejects(() => source.publish({ receipt: receipt({ actionId: "graph-transport:node-sqlite", nodeId: "node-sqlite" }) }));
    assert.equal(firstStore.listPending(source.scope).length, 1);
    firstStore.close();

    const reopenedStore = new SqliteDeviceTaskGraphReceiptDeliveryStore({ databasePath });
    const reopened = transport("mobile", reopenedStore);
    const target = new DeviceTaskGraphReceiptReplicationTransportRuntime({
      sourceOwnerKind: "mobile",
      sourceOwnerId: "phone-transport",
      targetOwnerKind: "daemon",
      targetOwnerId: "daemon-transport",
      targetRouteRevision: "phone-route-1",
    });
    const [sourceChannel, targetChannel] = pair();
    await target.connect(targetChannel);
    await reopened.connect(sourceChannel);
    assert.equal(reopened.pending().length, 0);
    assert.equal(target.replication.store.readLastSequence(target.scope), 1);
    const next = await reopened.publish({ receipt: receipt({ actionId: "node-next", nodeId: "node-next" }) });
    assert.equal(next.sequence, 2);
    assert.equal(target.replication.store.readLastSequence(target.scope), 2);
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("target route revision is checked before accepting a received envelope", () => {
  const target = new DeviceTaskGraphReceiptReplicationTransportRuntime({
    sourceOwnerKind: "mobile",
    sourceOwnerId: "phone-transport",
    targetOwnerKind: "daemon",
    targetOwnerId: "daemon-transport",
    targetRouteRevision: "phone-route-2",
  });
  const source = transport();
  const envelope = source.replication.publish({
    targetOwnerKind: "daemon",
    targetOwnerId: "daemon-transport",
    receipt: receipt(),
  });
  assert.throws(() => target.receive(envelope), (error: unknown) =>
    error instanceof DeviceTaskGraphReceiptReplicationTransportError
    && error.code === "receive_failed"
    && error.cause instanceof Error
    && "code" in error.cause
    && error.cause.code === "stale_route");
});

test("receipt transport rejects a different source even when owner fields agree within the envelope", async () => {
  const source = transport();
  const envelope = await source.publish({ receipt: receipt() });
  const target = transport();
  assert.throws(() => target.receive({
    ...envelope, sourceOwnerId: "other-phone", receipt: { ...envelope.receipt, ownerId: "other-phone" },
  }), { code: "invalid_scope" });
  assert.equal(target.replication.store.readLastSequence({ ...target.scope, sourceOwnerId: "other-phone" }), 0);
});

test("a successful write without an exact durable acknowledgement stays queued", async () => {
  const source = transport();
  const target = transport();
  const envelope = await source.publish({ receipt: receipt() });
  await assert.rejects(source.connect({ async send(record) { target.receive(record); } }), { code: "delivery_failed" });
  await assert.rejects(source.connect({ async send(record) {
    return { status: "duplicate", envelope: { ...record, receipt: { ...record.receipt, resultRefs: ["wrong"] } } };
  } }), { code: "delivery_failed" });
  assert.deepEqual(source.pending(), [envelope]);
  const delivered = await source.connect({ async send(record) {
    const result = target.receive(record);
    assert.equal(result.status, "duplicate");
    return result;
  } });
  assert.equal(delivered, 1);
  assert.equal(source.pending().length, 0);
});

for (const change of ["disconnect", "revision"]) {
  test(`a late acknowledgement cannot consume the outbox after a ${change} change`, async () => {
    let revision = "phone-route-1";
    const source = transport("mobile", undefined, () => revision);
    const target = transport();
    const envelope = await source.publish({ receipt: receipt() });
    await assert.rejects(source.connect({ async send(record) {
      const result = target.receive(record);
      if (change === "disconnect") source.disconnect();
      else revision = "phone-route-2";
      return result;
    } }), { code: change === "disconnect" ? "not_connected" : "delivery_failed" });
    assert.deepEqual(source.pending(), [envelope]);
    if (change === "revision") await assert.rejects(source.flush(), { code: "not_connected" });
    revision = "phone-route-1";
    assert.equal(await source.connect({ async send(record) { return target.receive(record); } }), 1);
  });
}

test("SQLite outbox failure rolls back the sender sequence and action together", async t => {
  const store = new SqliteDeviceTaskGraphReceiptDeliveryStore();
  const source = transport("mobile", store);
  t.after(() => source.close());
  store.database.exec(`CREATE TRIGGER fail_delivery BEFORE INSERT ON device_task_graph_receipt_delivery_outbox
    BEGIN SELECT RAISE(ABORT, 'outbox unavailable'); END`);
  await assert.rejects(source.publish({ receipt: receipt() }), /outbox unavailable/);
  assert.equal(source.replication.store.readLastSequence(source.scope), 0);
  assert.equal(source.replication.store.readAction(source.scope, receipt().actionId), undefined);
  assert.deepEqual(source.pending(), []);
  store.database.exec("DROP TRIGGER fail_delivery");
  const envelope = await source.publish({ receipt: receipt() });
  assert.equal(envelope.sequence, 1);
  assert.deepEqual(source.pending(), [envelope]);
});

test("an outbox-only upgrade preserves the exact legacy envelope, sequence and action revision", async t => {
  const database = new DatabaseSync(":memory:");
  t.after(() => database.close());
  const legacy = new SqliteDeviceTaskGraphReceiptDeliveryStore({ database });
  const source = transport();
  const first = source.replication.publish({
    ...source.scope, receipt: receipt(), replicationId: "legacy:node-1:1",
  });
  legacy.enqueue(source.scope, first);
  database.exec("DROP TABLE device_task_graph_receipt_replications");
  const upgraded = transport("mobile", new SqliteDeviceTaskGraphReceiptDeliveryStore({ database }));
  const target = transport();
  assert.deepEqual(upgraded.pending(), [first]);
  assert.equal(await upgraded.connect({ async send(record) { return target.receive(record); } }), 1);
  assert.deepEqual(target.replication.store.readNonce(source.scope, first.nonce), first);
  upgraded.close();
  const reopened = transport("mobile", new SqliteDeviceTaskGraphReceiptDeliveryStore({ database }));
  await reopened.connect({ async send(record) { return target.receive(record); } });
  const next = await reopened.publish({ receipt: receipt({ resultRefs: ["evidence:updated"] }) });
  assert.equal(next.sequence, 2);
  assert.equal(next.revision, 2);
  assert.equal(target.replication.store.readLastSequence(target.scope), 2);
});

test("a gap in pending legacy receipts requires reconciliation and preserves every queued row", async t => {
  const database = new DatabaseSync(":memory:");
  t.after(() => database.close());
  const legacy = new SqliteDeviceTaskGraphReceiptDeliveryStore({ database });
  const source = transport();
  const first = await source.publish({ receipt: receipt() });
  const third = { ...first, replicationId: "legacy:third", nonce: "nonce-3", sequence: 3, revision: 3 };
  legacy.enqueue(source.scope, first);
  legacy.enqueue(source.scope, third);
  assert.throws(() => new SqliteDeviceTaskGraphReceiptDeliveryStore({ database }), { code: "reconciliation_required" });
  assert.deepEqual(legacy.listPending(source.scope), [first, third]);
  assert.equal(legacy.journal.store.readLastSequence(source.scope), 0);
});

test("receiver cannot acknowledge an append or duplicate inside a caller transaction", async t => {
  const store = new SqliteDeviceTaskGraphReceiptDeliveryStore();
  const target = transport("mobile", store);
  const source = transport();
  t.after(() => target.close());
  const envelope = await source.publish({ receipt: receipt() });
  store.database.exec("BEGIN");
  await assert.rejects(source.connect({ async send(record) { return target.receive(record); } }), { code: "delivery_failed" });
  assert.equal(store.database.isTransaction, true);
  store.database.exec("ROLLBACK");
  assert.deepEqual(source.pending(), [envelope]);
  assert.equal(target.replication.store.readLastSequence(target.scope), 0);
  assert.equal(await source.flush(), 1);
  store.database.exec("BEGIN");
  assert.throws(() => target.receive(envelope), { code: "receive_failed" });
  store.database.exec("ROLLBACK");
  assert.equal(target.receive(envelope).status, "duplicate");
});

test("stale routes never allocate a sequence or bury a queued receipt behind a replacement", async t => {
  let revision = "phone-route-1";
  const source = transport("mobile", new SqliteDeviceTaskGraphReceiptDeliveryStore(), () => revision);
  t.after(() => source.close());
  await assert.rejects(source.publish({ receipt: receipt({ routeRevision: "obsolete" }) }), { code: "not_connected" });
  assert.deepEqual(source.pending(), []);
  const first = await source.publish({ receipt: receipt() });
  assert.equal(first.sequence, 1);
  revision = "phone-route-2";
  await assert.rejects(source.publish({ receipt: receipt({ routeRevision: revision }) }), { code: "reconciliation_required" });
  assert.deepEqual(source.pending(), [first]);
  assert.equal(source.replication.store.readLastSequence(source.scope), 1);
});
