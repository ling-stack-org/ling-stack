import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  AuthenticatedDeviceEventPeerDeliveryRuntimeRegistry,
  DeviceEventPeerDeliveryRuntime,
  DeviceEventPeerProjectionManager,
  InMemoryDeviceEventPeerDeliveryStateStore,
  type DeviceEventPeerProjectionSourceV1,
} from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";

const event = {
  schemaVersion: "1.0" as const,
  eventId: "event-route-1",
  streamId: "stream-route-1",
  ownerKind: "daemon" as const,
  ownerId: "daemon-route-1",
  generation: 1,
  sequence: 1,
  subjectKind: "device" as const,
  subjectId: "device-route-1",
  kind: "device_state" as const,
  occurredAt: "2026-11-30T12:00:00.000Z",
  receivedAt: "2026-11-30T12:00:00.100Z",
  provenance: ["route-fixture"],
  redactionClass: "public" as const,
  payload: { connected: true },
};

function createRuntime(): DeviceEventPeerDeliveryRuntime {
  const source: DeviceEventPeerProjectionSourceV1 = {
    read: (streamId, afterSequence, limit) => ({
      streamId,
      generation: 1,
      events: afterSequence < 1 ? [event].slice(0, limit) : [],
      nextSequence: afterSequence < 1 ? 1 : afterSequence,
      hasMore: false,
    }),
    snapshot: streamId => ({
      schemaVersion: "1.0",
      snapshotId: "snapshot-route-1",
      streamId,
      generation: 1,
      lastSequence: 0,
      generatedAt: "2026-11-30T12:00:01.000Z",
      state: {},
    }),
  };
  return new DeviceEventPeerDeliveryRuntime({
    deliveryId: "delivery-route-1",
    projectionId: "projection-route-1",
    targetPeerId: "mobile-route-1",
    sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-route-1",
    streamId: "stream-route-1",
    source,
    projection: new DeviceEventPeerProjectionManager(),
    stateStore: new InMemoryDeviceEventPeerDeliveryStateStore(),
    now: () => "2026-11-30T12:00:02.000Z",
    nonce: () => "route-nonce-1",
  });
}

async function baseUrl(daemon: ReturnType<typeof createDaemonServer>): Promise<string> {
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}`;
}

test("daemon peer event routes pull, acknowledge, and reconnect an injected runtime", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-event-peer-route-"));
  const runtime = createRuntime();
  const daemon = createDaemonServer(
    { host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root },
    { deviceEventPeerDeliveries: new Map([["delivery-route-1", runtime]]) },
  );
  t.after(async () => {
    await daemon.stop();
    await rm(root, { recursive: true, force: true });
  });
  const base = await baseUrl(daemon);

  const pulled = await fetch(`${base}/device-support/events/peer/delivery-route-1/pull`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ limit: 10 }),
  });
  assert.equal(pulled.status, 200);
  const pulledBody = await pulled.json() as { status: string; page: Record<string, unknown> & { events: Array<{ eventId: string }> } };
  assert.equal(pulledBody.status, "queued");
  assert.deepEqual(pulledBody.page.events.map(item => item.eventId), [event.eventId]);

  const acknowledged = await fetch(`${base}/device-support/events/peer/delivery-route-1/ack`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ page: pulledBody.page }),
  });
  assert.equal(acknowledged.status, 200);
  assert.equal((await acknowledged.json() as { state: { acknowledgedSequence: number } }).state.acknowledgedSequence, 1);

  const reconnected = await fetch(`${base}/device-support/events/peer/delivery-route-1/reconnect`, { method: "POST" });
  assert.equal(reconnected.status, 200);
  assert.equal((await reconnected.json() as { status: string }).status, "idle");

  const missing = await fetch(`${base}/device-support/events/peer/missing/pull`, { method: "POST" });
  assert.equal(missing.status, 404);
});

test("daemon peer event routes fail closed without an injected registry", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-event-peer-route-disabled-"));
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root });
  t.after(async () => {
    await daemon.stop();
    await rm(root, { recursive: true, force: true });
  });
  const base = await baseUrl(daemon);
  const response = await fetch(`${base}/device-support/events/peer/any/pull`, { method: "POST" });
  assert.equal(response.status, 503);
  assert.equal((await response.json() as { error: string }).error, "device_event_peer_unavailable");
});

test("daemon peer event routes require credentials for an authenticated registry", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-event-peer-route-auth-"));
  const registry = new AuthenticatedDeviceEventPeerDeliveryRuntimeRegistry();
  registry.register({ deliveryId: "delivery-route-1", runtime: createRuntime(), credential: "peer-secret" });
  const daemon = createDaemonServer(
    { host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root },
    { deviceEventPeerDeliveries: registry },
  );
  t.after(async () => {
    await daemon.stop();
    await rm(root, { recursive: true, force: true });
  });
  const base = await baseUrl(daemon);
  const unauthorized = await fetch(`${base}/device-support/events/peer/delivery-route-1/pull`, { method: "POST" });
  assert.equal(unauthorized.status, 401);
  const forbidden = await fetch(`${base}/device-support/events/peer/delivery-route-1/pull`, {
    method: "POST", headers: { authorization: "Bearer wrong-secret" },
  });
  assert.equal(forbidden.status, 403);
  const authorized = await fetch(`${base}/device-support/events/peer/delivery-route-1/pull`, {
    method: "POST", headers: { authorization: "Bearer peer-secret" },
  });
  assert.equal(authorized.status, 200);
});
