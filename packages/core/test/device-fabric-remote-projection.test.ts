import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceFabricRemoteProjection,
  DeviceFabricRuntime,
  DeviceFabricRemoteProjectionError,
  SqliteDeviceFabricStore,
} from "../dist/index.js";

const identity = {
  schemaVersion: "1.0" as const,
  id: "device-linux-1",
  kind: "linux" as const,
  ownerScope: "workspace-1",
  displayName: "Linux edge board",
  lifecycleRevision: "lifecycle-3",
  identityRevision: "identity-4",
};

const otherIdentity = {
  ...identity,
  id: "device-other-1",
  ownerScope: "workspace-2",
  displayName: "Other workspace device",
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

const otherConnection = {
  ...connection,
  id: "connection-other-1",
  deviceId: otherIdentity.id,
  endpointRef: "endpoint://other-secret-host",
  authorizationScope: "device:other-secret-scope",
};

const twin = {
  schemaVersion: "1.0" as const,
  property: "network.wifi.connected",
  view: "reported" as const,
  value: true,
  sourceId: connection.id,
  observedAt: "2026-11-29T15:00:00.000Z",
  receivedAt: "2026-11-29T15:00:01.000Z",
  freshnessUntil: "2026-11-29T15:05:00.000Z",
  quality: "good" as const,
  revision: "twin-9",
  provenance: ["linux-network-adapter"],
};

test("remote fabric projection is owner-scoped and redacts connection handles", () => {
  const store = new SqliteDeviceFabricStore();
  store.saveIdentity(identity);
  store.saveIdentity(otherIdentity);
  store.saveConnection(connection);
  store.saveConnection(otherConnection);
  store.saveTwin(identity.id, twin);

  const projection = new DeviceFabricRemoteProjection({
    store,
    now: () => "2026-11-29T15:01:00.000Z",
  });
  const snapshot = projection.list("workspace-1");

  assert.equal(snapshot.schemaVersion, "1.0");
  assert.equal(snapshot.projection, "device_fabric_remote");
  assert.equal(snapshot.ownerScope, "workspace-1");
  assert.equal(snapshot.devices.length, 1);
  assert.equal(snapshot.devices[0]?.identity.id, identity.id);
  assert.deepEqual(snapshot.devices[0]?.connections[0], {
    schemaVersion: "1.0",
    id: connection.id,
    deviceId: identity.id,
    adapterId: connection.adapterId,
    transport: connection.transport,
    executionHostId: connection.executionHostId,
    connectionRevision: connection.connectionRevision,
    status: connection.status,
    observedAt: connection.observedAt,
  });
  assert.deepEqual(snapshot.devices[0]?.twins[0], twin);
  const encoded = JSON.stringify(snapshot);
  assert.equal(encoded.includes(connection.endpointRef), false);
  assert.equal(encoded.includes(connection.authorizationScope), false);
  assert.equal(encoded.includes(otherIdentity.id), false);
  assert.match(snapshot.revision, /^sha256:[0-9a-f]{64}$/u);
  store.close();
});

test("remote fabric projection marks expired twins stale and rejects cross-scope access", () => {
  const store = new SqliteDeviceFabricStore();
  store.saveIdentity(identity);
  store.saveConnection(connection);
  store.saveTwin(identity.id, {
    ...twin,
    observedAt: "2026-11-29T14:50:00.000Z",
    receivedAt: "2026-11-29T14:51:00.000Z",
    freshnessUntil: "2026-11-29T14:59:00.000Z",
  });
  const projection = new DeviceFabricRemoteProjection({
    store,
    now: () => "2026-11-29T15:01:00.000Z",
  });

  assert.equal(projection.list("workspace-1").devices[0]?.twins[0]?.quality, "stale");
  assert.throws(() => projection.get("workspace-2", identity.id), (error: unknown) =>
    error instanceof DeviceFabricRemoteProjectionError && error.code === "not_found");
  assert.throws(() => projection.list(""), (error: unknown) =>
    error instanceof DeviceFabricRemoteProjectionError && error.code === "invalid_owner_scope");
  store.close();
});

test("Fabric snapshot fingerprints follow component edits and relationship validity", t => {
  const store = new SqliteDeviceFabricStore();
  t.after(() => store.close());
  const runtime = new DeviceFabricRuntime({ store });
  runtime.registerIdentity(identity);
  const component = runtime.registerComponent({
    schemaVersion: "1.0", id: "probe", deviceId: identity.id, ownerScope: identity.ownerScope,
    kind: "sensor", displayName: "Probe", componentRevision: "1",
  });
  let now = "2026-11-29T15:05:00.000Z";
  const projection = new DeviceFabricRemoteProjection({ store, now: () => now });
  const before = projection.list(identity.ownerScope);
  const relation = runtime.recordRelationship({
    schemaVersion: "1.0", id: "probe-on-board", ownerScope: identity.ownerScope, kind: "contains",
    sourceKind: "device", sourceId: identity.id, targetKind: "component", targetId: component.id,
    observedAt: now, validUntil: "2026-11-30T15:05:00.000Z", evidenceRef: "local:inspection",
    relationshipRevision: "1",
  });
  const active = projection.list(identity.ownerScope);
  assert.deepEqual(active.relationships.map(edge => edge.id), [relation.id]);
  assert.notEqual(active.revision, before.revision);
  assert.equal(active.revision, projection.list(identity.ownerScope).revision);

  now = "2026-12-01T00:00:00.000Z";
  assert.equal(projection.list(identity.ownerScope).revision, before.revision);
  runtime.registerComponent({ ...component, displayName: "Outside probe", componentRevision: "2" }, "1");
  assert.notEqual(projection.list(identity.ownerScope).revision, before.revision);
  assert.equal(runtime.getRelationship(identity.ownerScope, relation.id)?.evidenceRef, "local:inspection");
});
