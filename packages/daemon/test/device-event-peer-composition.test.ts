import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { SqliteDeviceEventStore } from "@ling-stack/core";
import { createDaemonDeviceEventPeerDeliveryRegistry } from "../dist/index.js";
import { launchDeviceSupportDaemon } from "./fixtures/device-support-daemon.ts";

const event = {
  schemaVersion: "1.0" as const,
  eventId: "event-composition-1",
  streamId: "daemon:composition-owner",
  ownerKind: "daemon" as const,
  ownerId: "composition-owner",
  generation: 1,
  sequence: 1,
  subjectKind: "device" as const,
  subjectId: "device-composition-1",
  kind: "device_state" as const,
  occurredAt: "2026-12-20T01:00:00.000Z",
  receivedAt: "2026-12-20T01:00:00.100Z",
  provenance: ["composition-test"],
  redactionClass: "public" as const,
  payload: { connected: true },
};

test("default event peer composition uses durable SQLite cursors and authenticated credentials", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-event-peer-composition-"));
  const database = new DatabaseSync(":memory:");
  t.after(async () => {
    database.close();
    await rm(root, { recursive: true, force: true });
  });
  new SqliteDeviceEventStore({ database }).append(event);
  const credentialFile = join(root, "credential");
  const configFile = join(root, "config.json");
  await writeFile(credentialFile, "composition-secret\n", { mode: 0o600 });
  await chmod(credentialFile, 0o600);
  await writeFile(configFile, JSON.stringify({ deliveries: [{
    deliveryId: "delivery-composition-1",
    projectionId: "projection-composition-1",
    targetPeerId: "mobile-composition-1",
    sourceOwnerKind: "daemon",
    sourceOwnerId: "composition-owner",
    streamId: event.streamId,
    credentialFile,
  }] }), { mode: 0o600 });
  await chmod(configFile, 0o600);

  const registry = createDaemonDeviceEventPeerDeliveryRegistry(configFile, database);
  assert.equal(registry.getAuthenticated?.("delivery-composition-1", "wrong"), undefined);
  const runtime = registry.getAuthenticated?.("delivery-composition-1", "composition-secret");
  assert.ok(runtime);
  const pulled = runtime.pump(10);
  assert.equal(pulled.status, "queued");
  if (pulled.status !== "queued") return;
  assert.deepEqual(pulled.page.events.map(item => item.eventId), [event.eventId]);
  runtime.acknowledge({ page: pulled.page });
  assert.equal(runtime.pump(10).status, "idle");
});

test("default event peer composition reopens an unacknowledged page without advancing the cursor", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-event-peer-reopen-"));
  const databasePath = join(root, "events.sqlite");
  const database = new DatabaseSync(databasePath);
  let databaseClosed = false;
  const credentialFile = join(root, "credential");
  const configFile = join(root, "config.json");
  await writeFile(credentialFile, "reopen-secret\n", { mode: 0o600 });
  await chmod(credentialFile, 0o600);
  await writeFile(configFile, JSON.stringify({ deliveries: [{
    deliveryId: "delivery-reopen-1",
    projectionId: "projection-reopen-1",
    targetPeerId: "edge-reopen-1",
    sourceOwnerKind: "daemon",
    sourceOwnerId: "composition-owner",
    streamId: event.streamId,
    credentialFile,
  }] }), { mode: 0o600 });
  await chmod(configFile, 0o600);
  t.after(async () => {
    if (!databaseClosed) database.close();
    await rm(root, { recursive: true, force: true });
  });

  new SqliteDeviceEventStore({ database }).append({ ...event, eventId: "event-composition-reopen-1" });
  const first = createDaemonDeviceEventPeerDeliveryRegistry(configFile, database)
    .getAuthenticated?.("delivery-reopen-1", "reopen-secret");
  assert.ok(first);
  const queued = first.pump(10);
  assert.equal(queued.status, "queued");
  if (queued.status !== "queued") return;
  database.close();
  databaseClosed = true;

  const reopened = new DatabaseSync(databasePath);
  t.after(() => reopened.close());
  const second = createDaemonDeviceEventPeerDeliveryRegistry(configFile, reopened)
    .getAuthenticated?.("delivery-reopen-1", "reopen-secret");
  assert.ok(second);
  assert.deepEqual(second.pump(10), { status: "pending", page: queued.page });
  second.acknowledge({ page: queued.page });
  assert.equal(second.pump(10).status, "idle");
});

test("default Daemon startup composes an authenticated event peer route from the private config", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-event-peer-daemon-"));
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const credentialFile = join(root, "credential");
  const configFile = join(root, "config.json");
  await writeFile(credentialFile, "daemon-composition-secret\n", { mode: 0o600 });
  await chmod(credentialFile, 0o600);
  await writeFile(configFile, JSON.stringify({ deliveries: [{
    deliveryId: "daemon-delivery-1",
    projectionId: "daemon-projection-1",
    targetPeerId: "edge-daemon-1",
    sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-owner-1",
    streamId: "daemon:daemon-owner-1",
    credentialFile,
  }] }), { mode: 0o600 });
  await chmod(configFile, 0o600);
  const peerCredential = "daemon-composition-secret";
  const child = launchDeviceSupportDaemon(root, workspace, "daemon-management-secret", {
    LING_STACK_DEVICE_EVENT_PEER_CONFIG: configFile,
  });
  t.after(async () => { await child.kill(); await rm(root, { recursive: true, force: true }); });
  const base = await child.endpoint();
  const pull = await fetch(`${base}/events/peer/daemon-delivery-1/pull`, {
    method: "POST",
    headers: { authorization: ["Bearer", peerCredential].join(" "), "content-type": "application/json" },
    body: JSON.stringify({ limit: 10 }),
  });
  assert.equal(pull.status, 200);
  assert.equal((await pull.json()).status, "idle");
  const denied = await fetch(`${base}/events/peer/daemon-delivery-1/pull`, {
    method: "POST", headers: { authorization: "Bearer wrong-secret" }, body: JSON.stringify({ limit: 10 }),
  });
  assert.equal(denied.status, 401);
});
