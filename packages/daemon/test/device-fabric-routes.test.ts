import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  createSqliteRunStore,
  DeviceFabricRuntime,
  deviceFabricRuntimeSnapshotDigest,
  registerResolvedWorkspace,
  SqliteDeviceFabricStore,
} from "@ling-stack/core";
import type { DeviceFabricRuntimeSnapshotV1 } from "@ling-stack/contracts";
import { createDaemonServer } from "../dist/index.js";
import { createSqliteWorkspaceFixture } from "./test-support/sqlite-workspace-fixture.ts";

const identity = {
  schemaVersion: "1.0" as const,
  id: "device-linux-1",
  kind: "linux" as const,
  ownerScope: "workspace-1",
  displayName: "Linux edge board",
  lifecycleRevision: "lifecycle-3",
  identityRevision: "identity-4",
};

const connection = {
  schemaVersion: "1.0" as const,
  id: "connection-ssh-1",
  deviceId: identity.id,
  adapterId: "linux-ssh",
  transport: "ssh" as const,
  endpointRef: "endpoint://secret-host",
  executionHostId: "host-mobile-1",
  authorizationScope: "device:secret-scope",
  connectionRevision: "connection-7",
  status: "available" as const,
  observedAt: "2026-11-29T15:00:00.000Z",
};

test("daemon exposes owner-scoped read-only Device Fabric projection", async (t) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ling-device-fabric-route-"));
  const cwd = await createSqliteWorkspaceFixture(join(root, "workspace"));
  await mkdir(cwd, { recursive: true });
  registerResolvedWorkspace(cwd);
  const runStore = createSqliteRunStore(cwd);
  const fabricStore = new SqliteDeviceFabricStore({ databasePath: join(root, "fabric.sqlite") });
  fabricStore.saveIdentity(identity);
  fabricStore.saveIdentity({ ...identity, id: "device-other-1", ownerScope: "workspace-2", displayName: "Other" });
  fabricStore.saveConnection(connection);
  const runtime = new DeviceFabricRuntime({ store: fabricStore });
  const sensor = runtime.registerComponent({
    schemaVersion: "1.0", id: "temperature", ownerScope: identity.ownerScope, deviceId: identity.id,
    kind: "sensor", displayName: "Temperature", componentRevision: "1", capabilityRefs: ["temperature.read"],
  });
  const relation = runtime.recordRelationship({
    schemaVersion: "1.0", id: "sensor-on-board", ownerScope: identity.ownerScope,
    sourceKind: "device", sourceId: identity.id, targetKind: "component", targetId: sensor.id,
    kind: "contains", observedAt: connection.observedAt, relationshipRevision: "1", evidenceRef: "operator:private",
  });
  fabricStore.saveTwin(identity.id, {
    schemaVersion: "1.0",
    property: "network.wifi.connected",
    view: "reported",
    value: true,
    sourceId: connection.id,
    observedAt: "2026-11-29T15:00:00.000Z",
    receivedAt: "2026-11-29T15:00:01.000Z",
    freshnessUntil: "2026-11-29T15:05:00.000Z",
    quality: "good",
    revision: "twin-9",
    provenance: ["linux-network-adapter"],
  });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd }, {
    storeFactory: () => runStore,
    deviceFabricStore: fabricStore,
  });
  t.after(async () => {
    await daemon.stop();
    fabricStore.close();
    runStore.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;

  const missingScope = await fetch(`${base}/device-support/fabric`);
  assert.equal(missingScope.status, 400);

  const listed = await fetch(`${base}/device-support/fabric?ownerScope=workspace-1`);
  assert.equal(listed.status, 200);
  const snapshot = await listed.json() as {
    devices: Array<{ identity: { id: string }; components: Array<{ id: string }>; connections: Array<Record<string, unknown>> }>;
    relationships: Array<{ id: string; targetId: string; evidenceRef?: string }>;
  };
  assert.deepEqual(snapshot.devices[0]?.components.map(component => component.id), [sensor.id]);
  assert.deepEqual(snapshot.relationships.map(edge => [edge.id, edge.targetId]), [[relation.id, sensor.id]]);
  assert.ok(snapshot.relationships.every(edge => edge.evidenceRef === undefined));
  const other = await fetch(`${base}/device-support/fabric?ownerScope=workspace-2`);
  assert.equal(other.status, 200);
  assert.ok(!(await other.text()).includes(sensor.id));
  assert.deepEqual(snapshot.devices.map((device) => device.identity.id), [identity.id]);
  assert.equal(snapshot.devices[0]?.connections[0]?.endpointRef, undefined);
  assert.equal(snapshot.devices[0]?.connections[0]?.authorizationScope, undefined);

  const hidden = await fetch(`${base}/device-support/fabric/identities/${identity.id}?ownerScope=workspace-2`);
  assert.equal(hidden.status, 404);
});

test("daemon ingests an authenticated cross-runtime Fabric snapshot with replay and scope fences", async (t) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ling-device-fabric-ingest-"));
  const cwd = await createSqliteWorkspaceFixture(join(root, "workspace"));
  await mkdir(cwd, { recursive: true });
  registerResolvedWorkspace(cwd);
  const runStore = createSqliteRunStore(cwd);
  const fabricStore = new SqliteDeviceFabricStore({ databasePath: join(root, "fabric.sqlite") });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd }, {
    storeFactory: () => runStore,
    deviceFabricStore: fabricStore,
    deviceFabricIngestAuthorizer: (sourceRuntimeId, ownerScope, authorization) =>
      sourceRuntimeId === "edge-runtime-1" && ownerScope === "workspace-1" && authorization === "Bearer ingest-secret",
  });
  t.after(async () => {
    await daemon.stop();
    fabricStore.close();
    runStore.close();
    await rm(root, { recursive: true, force: true });
  });
  const unsigned = {
    schemaVersion: "1.0" as const,
    sourceRuntimeId: "edge-runtime-1",
    ownerScope: "workspace-1",
    sourceRevision: "edge-revision-1",
    generatedAt: "2026-11-29T15:00:00.000Z",
    identities: [{ ...identity, id: "edge-device-1" }],
    connections: [{ ...connection, id: "edge-connection-1", deviceId: "edge-device-1" }],
    twins: [], components: [], relationships: [],
  } satisfies Omit<DeviceFabricRuntimeSnapshotV1, "digest">;
  const snapshot: DeviceFabricRuntimeSnapshotV1 = { ...unsigned, digest: deviceFabricRuntimeSnapshotDigest(unsigned) };
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/device-support/fabric/ingest?ownerScope=workspace-1`;
  const denied = await fetch(base, { method: "POST", headers: { authorization: "Bearer wrong", "content-type": "application/json" }, body: JSON.stringify(snapshot) });
  assert.equal(denied.status, 403);
  const applied = await fetch(base, { method: "POST", headers: { authorization: "Bearer ingest-secret", "content-type": "application/json" }, body: JSON.stringify(snapshot) });
  assert.equal(applied.status, 200);
  assert.equal((await applied.json() as { status: string }).status, "applied");
  const replay = await fetch(base, { method: "POST", headers: { authorization: "Bearer ingest-secret", "content-type": "application/json" }, body: JSON.stringify(snapshot) });
  assert.equal(replay.status, 200);
  assert.equal((await replay.json() as { status: string }).status, "replayed");
  const listed = await fetch(`${base.replace("/ingest", "")}`);
  assert.equal(listed.status, 200);
  assert.deepEqual((await listed.json() as { devices: Array<{ identity: { id: string } }> }).devices.map(device => device.identity.id), ["edge-device-1"]);
  const tampered = await fetch(base, { method: "POST", headers: { authorization: "Bearer ingest-secret", "content-type": "application/json" }, body: JSON.stringify({ ...snapshot, digest: `sha256:${"0".repeat(64)}` }) });
  assert.equal(tampered.status, 400);
});
