import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { DeviceTaskGraphReceiptReplicationRuntime } from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";

const dispatchReceipt = {
  schemaVersion: "1.0" as const,
  actionId: "graph-route:node-route",
  graphId: "graph-route",
  nodeId: "node-route",
  ownerKind: "daemon" as const,
  ownerId: "daemon-route",
  idempotencyKey: "graph-route:node-route",
  fingerprint: "a".repeat(64),
  routeRevision: "route-1",
  status: "verified" as const,
  resultRefs: ["evidence-route"],
  issuedAt: "2026-11-30T12:00:00.000Z",
  completedAt: "2026-11-30T12:00:01.000Z",
};

async function startDaemon(options: Parameters<typeof createDaemonServer>[1] = {}) {
  const root = await mkdtemp(join(tmpdir(), "ling-device-task-graph-receipt-route-"));
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, options);
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  return {
    daemon,
    root,
    base: `http://127.0.0.1:${address.port}`,
  };
}

test("daemon receipt routes publish and accept a peer-scoped envelope", async t => {
  const source = new DeviceTaskGraphReceiptReplicationRuntime({ nonce: () => "route-nonce-1" });
  const target = new DeviceTaskGraphReceiptReplicationRuntime();
  const server = await startDaemon({
    deviceTaskGraphReceiptReplication: {
      resolveRoute: () => ({
        sourceOwnerKind: "daemon", sourceOwnerId: "daemon-route", targetOwnerKind: "mobile",
        targetOwnerId: "phone-route", routeRevision: "route-1",
      }),
      get(ownerKind, ownerId) {
        if (ownerKind === "daemon" && ownerId === "daemon-route") return source;
        if (ownerKind === "mobile" && ownerId === "phone-route") return target;
        return undefined;
      },
    },
  });
  t.after(async () => {
    await server.daemon.stop();
    await rm(server.root, { recursive: true, force: true });
  });

  const published = await fetch(`${server.base}/device-support/task-graph/receipts/publish`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ targetOwnerKind: "mobile", targetOwnerId: "phone-route", receipt: dispatchReceipt }),
  });
  assert.equal(published.status, 201);
  const publishedBody = await published.json() as { envelope: Record<string, unknown> };
  assert.equal(publishedBody.envelope.targetOwnerId, "phone-route");

  const accepted = await fetch(`${server.base}/device-support/task-graph/receipts/accept`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ envelope: publishedBody.envelope, routeRevision: "route-1" }),
  });
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json() as { result: { status: string } }).result.status, "appended");

  const duplicate = await fetch(`${server.base}/device-support/task-graph/receipts/accept`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ envelope: publishedBody.envelope, routeRevision: "route-1" }),
  });
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json() as { result: { status: string } }).result.status, "duplicate");

  const stale = await fetch(`${server.base}/device-support/task-graph/receipts/accept`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ envelope: publishedBody.envelope, routeRevision: "route-2" }),
  });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json() as { error: string }).error, "stale_route");

  for (const [ownerId, routeRevision, expected] of [["other", "route-1", 403], ["daemon-route", "route-2", 409]] as const) {
    const envelope = { ...publishedBody.envelope, sourceOwnerId: ownerId, receipt: { ...dispatchReceipt, ownerId, routeRevision } };
    const response = await fetch(`${server.base}/device-support/task-graph/receipts/accept`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ envelope, routeRevision }),
    });
    assert.equal(response.status, expected);
  }
});

test("daemon receipt routes fail closed without a registry and reject unknown owners", async t => {
  const disabled = await startDaemon();
  t.after(async () => {
    await disabled.daemon.stop();
    await rm(disabled.root, { recursive: true, force: true });
  });
  const unavailable = await fetch(`${disabled.base}/device-support/task-graph/receipts/accept`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ envelope: {}, routeRevision: "route-1" }),
  });
  assert.equal(unavailable.status, 503);

  const source = new DeviceTaskGraphReceiptReplicationRuntime({ nonce: () => "route-nonce-unknown" });
  const server = await startDaemon({
    deviceTaskGraphReceiptReplication: { get: () => undefined },
  });
  t.after(async () => {
    await server.daemon.stop();
    await rm(server.root, { recursive: true, force: true });
  });
  const published = source.publish({ targetOwnerKind: "mobile", targetOwnerId: "missing-phone", receipt: dispatchReceipt });
  const unknown = await fetch(`${server.base}/device-support/task-graph/receipts/accept`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ envelope: published, routeRevision: "route-1" }),
  });
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json() as { error: string }).error, "not_found");
});
