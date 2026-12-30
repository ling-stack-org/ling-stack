import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { DeviceTaskGraphDispatchReceiptV1 } from "@ling-stack/contracts";
import {
  DeviceTaskGraphReceiptReplicationError,
  DeviceTaskGraphReceiptReplicationRuntime,
  InMemoryDeviceTaskGraphReceiptReplicationStore,
  SqliteDeviceTaskGraphReceiptReplicationStore,
} from "../dist/index.js";

function receipt(overrides: Partial<DeviceTaskGraphDispatchReceiptV1> = {}): DeviceTaskGraphDispatchReceiptV1 {
  return {
    schemaVersion: "1.0",
    actionId: "graph-1:node-1",
    graphId: "graph-1",
    nodeId: "node-1",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    idempotencyKey: "graph-1:node-1",
    fingerprint: "a".repeat(64),
    routeRevision: "route-1",
    status: "verified",
    resultRefs: ["evidence-1"],
    issuedAt: "2026-11-30T12:00:00.000Z",
    completedAt: "2026-11-30T12:00:01.000Z",
    ...overrides,
  };
}

test("receipt replication binds peer scope, deduplicates replay, and fences route revisions", () => {
  const source = new DeviceTaskGraphReceiptReplicationRuntime({
    store: new InMemoryDeviceTaskGraphReceiptReplicationStore(),
    now: () => "2026-11-30T12:00:02.000Z",
    nonce: () => "nonce-1",
  });
  const first = source.publish({ targetOwnerKind: "mobile", targetOwnerId: "phone-1", receipt: receipt() });
  const duplicate = source.publish({ targetOwnerKind: "mobile", targetOwnerId: "phone-1", receipt: receipt() });
  assert.deepEqual(duplicate, first);
  assert.equal(first.sequence, 1);
  assert.equal(first.revision, 1);

  const receiver = new DeviceTaskGraphReceiptReplicationRuntime({
    store: new InMemoryDeviceTaskGraphReceiptReplicationStore(),
  });
  assert.equal(receiver.accept(first, {
    targetOwnerKind: "mobile", targetOwnerId: "phone-1", routeRevision: "route-1",
  }).status, "appended");
  assert.equal(receiver.accept(first, {
    targetOwnerKind: "mobile", targetOwnerId: "phone-1", routeRevision: "route-1",
  }).status, "duplicate");
  assert.throws(() => receiver.accept(first, {
    targetOwnerKind: "mobile", targetOwnerId: "phone-1", routeRevision: "route-2",
  }), (error: unknown) => error instanceof DeviceTaskGraphReceiptReplicationError && error.code === "stale_route");

  const second = source.publish({
    targetOwnerKind: "mobile",
    targetOwnerId: "phone-1",
    receipt: receipt({ status: "partial", resultRefs: ["evidence-1", "evidence-2"] }),
    nonce: "nonce-2",
  });
  assert.equal(second.sequence, 2);
  assert.equal(second.revision, 2);
  assert.equal(receiver.accept(second, {
    targetOwnerKind: "mobile", targetOwnerId: "phone-1", routeRevision: "route-1",
  }).status, "appended");

  assert.throws(() => receiver.accept({ ...second, nonce: "nonce-3", replicationId: "replication-stale-sequence", revision: 3 }, {
    targetOwnerKind: "mobile", targetOwnerId: "phone-1", routeRevision: "route-1",
  }), (error: unknown) => error instanceof DeviceTaskGraphReceiptReplicationError && error.code === "sequence_conflict");
  assert.throws(() => receiver.accept({ ...second, sequence: 4, nonce: "nonce-4", replicationId: "replication-gap" }, {
    targetOwnerKind: "mobile", targetOwnerId: "phone-1", routeRevision: "route-1",
  }), (error: unknown) => error instanceof DeviceTaskGraphReceiptReplicationError && error.code === "sequence_gap");
});

test("sqlite receipt replication reopens sequence and action revision state", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-task-graph-receipt-replication-"));
  const databasePath = join(directory, "receipts.sqlite");
  try {
    const firstStore = new SqliteDeviceTaskGraphReceiptReplicationStore({ databasePath });
    const firstRuntime = new DeviceTaskGraphReceiptReplicationRuntime({
      store: firstStore,
      now: () => "2026-11-30T12:00:02.000Z",
      nonce: () => "nonce-sqlite-1",
    });
    const first = firstRuntime.publish({ targetOwnerKind: "edge", targetOwnerId: "edge-1", receipt: receipt() });
    assert.equal(firstStore.readLastSequence({
      sourceOwnerKind: "daemon", sourceOwnerId: "daemon-1", targetOwnerKind: "edge", targetOwnerId: "edge-1",
    }), 1);
    firstStore.close();

    const reopenedStore = new SqliteDeviceTaskGraphReceiptReplicationStore({ databasePath });
    const reopenedRuntime = new DeviceTaskGraphReceiptReplicationRuntime({
      store: reopenedStore,
      now: () => "2026-11-30T12:00:03.000Z",
      nonce: () => "nonce-sqlite-2",
    });
    assert.deepEqual(reopenedStore.readAction({
      sourceOwnerKind: "daemon", sourceOwnerId: "daemon-1", targetOwnerKind: "edge", targetOwnerId: "edge-1",
    }, first.receipt.actionId), first);
    const second = reopenedRuntime.publish({
      targetOwnerKind: "edge",
      targetOwnerId: "edge-1",
      receipt: receipt({ status: "failed", resultRefs: ["evidence-failure"] }),
    });
    assert.equal(second.sequence, 2);
    assert.equal(second.revision, 2);
    reopenedStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
