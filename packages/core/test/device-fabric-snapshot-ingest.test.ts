import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { DeviceFabricRuntimeSnapshotV1 } from "@ling-stack/contracts";
import { DeviceFabricRuntime, SqliteDeviceFabricStore, deviceFabricRuntimeSnapshotDigest } from "../dist/index.js";

const identity = { schemaVersion: "1.0" as const, id: "linux-edge-1", kind: "linux" as const, ownerScope: "owner-1",
  displayName: "Edge one", lifecycleRevision: "life-1", identityRevision: "identity-1" };
const connection = { schemaVersion: "1.0" as const, id: "ssh-edge-1", deviceId: identity.id, adapterId: "linux-ssh",
  transport: "ssh" as const, endpointRef: "endpoint://redacted", executionHostId: "edge-runtime-1",
  authorizationScope: "device:owner-1", connectionRevision: "connection-1", status: "available" as const,
  observedAt: "2026-12-27T00:00:00.000Z" };
const twin = { schemaVersion: "1.0" as const, property: "network.wifi.connected", view: "reported" as const, value: true,
  sourceId: connection.id, observedAt: "2026-12-27T00:00:00.000Z", receivedAt: "2026-12-27T00:00:01.000Z",
  freshnessUntil: "2026-12-27T00:05:00.000Z", quality: "good" as const, revision: "twin-1", provenance: ["edge"] };

function snapshot(sourceRevision = "source-1", generatedAt = "2026-12-27T00:01:00.000Z") {
  const body = { schemaVersion: "1.0" as const, sourceRuntimeId: "edge-runtime-1", ownerScope: "owner-1", sourceRevision,
    generatedAt, identities: [identity], connections: [connection], twins: [twin], components: [], relationships: [] };
  return { ...body, digest: deviceFabricRuntimeSnapshotDigest(body) };
}

test("Fabric runtime ingests an authenticated-source snapshot once and fences stale/conflicting data", () => {
  const store = new SqliteDeviceFabricStore();
  const runtime = new DeviceFabricRuntime({ store });
  const first = snapshot();
  assert.equal(runtime.ingestRuntimeSnapshot(first), "applied");
  assert.equal(runtime.ingestRuntimeSnapshot(first), "replayed");
  assert.deepEqual(store.getTwin(identity.id, twin.property, twin.view)?.value, true);
  assert.throws(() => runtime.ingestRuntimeSnapshot(snapshot("source-0", "2026-12-26T23:00:00.000Z")), /older than/);
  const conflicting = { ...first, digest: "sha256:" + "0".repeat(64) };
  assert.throws(() => runtime.ingestRuntimeSnapshot(conflicting), /digest does not match/);
  assert.throws(() => runtime.ingestRuntimeSnapshot({ ...first, ownerScope: "owner-2",
    digest: deviceFabricRuntimeSnapshotDigest({ ...first, ownerScope: "owner-2", digest: undefined } as never) }), /owner scope/);
  store.close();
});

test("Fabric snapshot digests are stable across object key order", () => {
  const { digest: _digest, ...body } = snapshot();
  const reordered = {
    relationships: body.relationships,
    components: body.components,
    twins: body.twins,
    connections: body.connections,
    identities: body.identities,
    generatedAt: body.generatedAt,
    sourceRevision: body.sourceRevision,
    ownerScope: body.ownerScope,
    sourceRuntimeId: body.sourceRuntimeId,
    schemaVersion: body.schemaVersion,
  };
  assert.equal(deviceFabricRuntimeSnapshotDigest(body), deviceFabricRuntimeSnapshotDigest(reordered));
  assert.equal(deviceFabricRuntimeSnapshotDigest(body), deviceFabricRuntimeSnapshotDigest({
    ...body,
    identities: [...body.identities].reverse(),
    connections: [...body.connections].reverse(),
  }));
});

test("Fabric snapshot ingest rejects a new digest for an existing source revision", () => {
  const runtime = new DeviceFabricRuntime();
  const first = snapshot();
  assert.equal(runtime.ingestRuntimeSnapshot(first), "applied");
  const driftedBody = { ...first, generatedAt: "2026-12-27T00:02:00.000Z" };
  const drifted = { ...driftedBody, digest: deviceFabricRuntimeSnapshotDigest({
    schemaVersion: driftedBody.schemaVersion,
    sourceRuntimeId: driftedBody.sourceRuntimeId,
    ownerScope: driftedBody.ownerScope,
    sourceRevision: driftedBody.sourceRevision,
    generatedAt: driftedBody.generatedAt,
    identities: driftedBody.identities,
    connections: driftedBody.connections,
    twins: driftedBody.twins,
    components: driftedBody.components,
    relationships: driftedBody.relationships,
  }) };
  assert.throws(() => runtime.ingestRuntimeSnapshot(drifted), /digest changed/);
});

test("Fabric runtime exports an owner-scoped, digest-bound snapshot for another runtime", () => {
  const sourceStore = new SqliteDeviceFabricStore();
  const source = new DeviceFabricRuntime({ store: sourceStore });
  source.registerIdentity(identity);
  source.bindConnectionAlias(connection);
  source.applyTwinView(identity.id, twin);
  const snapshot = source.exportRuntimeSnapshot({
    sourceRuntimeId: "edge-runtime-1",
    ownerScope: "owner-1",
    sourceRevision: "fabric-revision-1",
    generatedAt: "2026-12-27T00:02:00.000Z",
  });
  assert.equal(snapshot.digest, deviceFabricRuntimeSnapshotDigest({ ...snapshot, digest: undefined } as never));
  assert.deepEqual(snapshot.identities.map(item => item.id), [identity.id]);
  assert.deepEqual(snapshot.connections.map(item => item.id), [connection.id]);
  assert.deepEqual(snapshot.twins.map(item => item.property), [twin.property]);

  const targetStore = new SqliteDeviceFabricStore();
  const target = new DeviceFabricRuntime({ store: targetStore });
  assert.equal(target.ingestRuntimeSnapshot(snapshot), "applied");
  assert.equal(target.getConnection(connection.id)?.executionHostId, connection.executionHostId);
  assert.equal(target.readTwin(identity.id, twin.property, twin.view)?.view.value, true);
  sourceStore.close();
  targetStore.close();
});

test("Fabric snapshot rejects duplicate and external graph references before mutating the store", () => {
  const runtime = new DeviceFabricRuntime();
  const device = { ...identity, id: "device-graph-1" };
  const component = {
    schemaVersion: "1.0" as const, id: "component-graph-1", deviceId: device.id, kind: "sensor" as const,
    displayName: "Sensor", ownerScope: device.ownerScope, componentRevision: "component-1",
  };
  const relationship = {
    schemaVersion: "1.0" as const, id: "relationship-graph-1", ownerScope: device.ownerScope,
    sourceKind: "device" as const, sourceId: device.id, targetKind: "component" as const, targetId: component.id,
    kind: "contains" as const, evidenceRef: "evidence-1", observedAt: "2026-12-27T00:00:00.000Z", relationshipRevision: "relationship-1",
  };
  const body = {
    schemaVersion: "1.0" as const, sourceRuntimeId: "edge-runtime-graph", ownerScope: device.ownerScope,
    sourceRevision: "source-graph-1", generatedAt: "2026-12-27T00:01:00.000Z",
    identities: [device, device], connections: [], twins: [], components: [component], relationships: [relationship],
  };
  const duplicate = { ...body, digest: deviceFabricRuntimeSnapshotDigest(body) };
  assert.throws(() => runtime.ingestRuntimeSnapshot(duplicate), /duplicate identity/);
  assert.equal(runtime.getIdentity(device.id), undefined);

  const externalRelationship = {
    ...body,
    identities: [device],
    relationships: [{ ...relationship, sourceId: "outside-device" }],
  };
  const external = { ...externalRelationship, digest: deviceFabricRuntimeSnapshotDigest(externalRelationship) };
  assert.throws(() => runtime.ingestRuntimeSnapshot(external), /relationship device is not present/);
  assert.equal(runtime.getIdentity(device.id), undefined);
});

test("Fabric snapshot preflight prevents partial in-memory writes on same-revision drift", () => {
  const runtime = new DeviceFabricRuntime();
  runtime.registerIdentity(identity);
  const second = { ...identity, id: "second-device", displayName: "Second device" };
  const drifted = { ...identity, displayName: "Changed without a revision" };
  const body = {
    schemaVersion: "1.0" as const, sourceRuntimeId: "edge-runtime-preflight", ownerScope: identity.ownerScope,
    sourceRevision: "source-preflight-1", generatedAt: "2026-12-27T00:01:00.000Z",
    identities: [second, drifted], connections: [], twins: [], components: [], relationships: [],
  };
  const snapshot = { ...body, digest: deviceFabricRuntimeSnapshotDigest(body) };
  assert.throws(() => runtime.ingestRuntimeSnapshot(snapshot), /identity revision conflicts/);
  assert.equal(runtime.getIdentity(second.id), undefined);
  assert.equal(runtime.getIdentity(identity.id)?.displayName, identity.displayName);
});

test("Fabric snapshot rejects component parent cycles and accepts unordered valid components", () => {
  const runtime = new DeviceFabricRuntime();
  const device = { ...identity, id: "device-parent-1" };
  const parent = {
    schemaVersion: "1.0" as const, id: "component-parent", deviceId: device.id, kind: "controller" as const,
    displayName: "Parent", ownerScope: device.ownerScope, componentRevision: "component-parent-1",
  };
  const child = {
    schemaVersion: "1.0" as const, id: "component-child", deviceId: device.id, parentComponentId: parent.id,
    kind: "sensor" as const, displayName: "Child", ownerScope: device.ownerScope, componentRevision: "component-child-1",
  };
  const base = {
    schemaVersion: "1.0" as const, sourceRuntimeId: "edge-runtime-parent", ownerScope: device.ownerScope,
    sourceRevision: "source-parent-1", generatedAt: "2026-12-27T00:01:00.000Z", identities: [device], connections: [], twins: [],
    components: [child, parent], relationships: [],
  };
  const snapshot = { ...base, digest: deviceFabricRuntimeSnapshotDigest(base) };
  assert.equal(runtime.ingestRuntimeSnapshot(snapshot), "applied");
  assert.deepEqual(runtime.getComponent(device.ownerScope, child.id), child);
  const exported = runtime.exportRuntimeSnapshot(base);
  assert.deepEqual(exported.components, [parent, child]);
  assert.equal(runtime.ingestRuntimeSnapshot(exported), "replayed");

  const cycleBase = { ...base, sourceRuntimeId: "edge-runtime-cycle", sourceRevision: "source-cycle-1",
    components: [{ ...parent, parentComponentId: child.id }, child] };
  const cycle = { ...cycleBase, digest: deviceFabricRuntimeSnapshotDigest(cycleBase) };
  assert.throws(() => runtime.ingestRuntimeSnapshot(cycle), /parent cycle/);
});

function revised(overrides: Partial<Omit<DeviceFabricRuntimeSnapshotV1, "digest">>): DeviceFabricRuntimeSnapshotV1 {
  const { digest: _digest, ...body } = snapshot("source-2", "2026-12-27T00:02:00.000Z");
  const changed = { ...body, ...overrides };
  return { ...changed, digest: deviceFabricRuntimeSnapshotDigest(changed) };
}

for (const storage of ["memory", "sqlite"]) {
  test(`${storage} rejects another owner's attempt to replace an identity or capture its connection`, t => {
    const store = storage === "sqlite" ? new SqliteDeviceFabricStore() : undefined;
    t.after(() => store?.close());
    const runtime = new DeviceFabricRuntime({ store });
    runtime.ingestRuntimeSnapshot(snapshot());
    const attacker = { sourceRuntimeId: "other-runtime", ownerScope: "other-owner" };
    const other = { ...identity, id: "other-device", ownerScope: attacker.ownerScope };
    const takeover = { ...other, id: identity.id, identityRevision: "another-revision" };
    const alias = { ...connection, deviceId: other.id, connectionRevision: "another-revision" };
    for (const forbidden of [
      revised({ ...attacker, identities: [other, takeover] }),
      revised({ ...attacker, identities: [other], connections: [alias] }),
    ]) {
      assert.throws(() => runtime.ingestRuntimeSnapshot(forbidden), { code: "snapshot_conflict" });
      assert.equal(runtime.getIdentity(other.id), undefined);
      assert.deepEqual(runtime.getIdentity(identity.id), identity);
      assert.deepEqual(runtime.getConnection(connection.id), connection);
    }
    assert.equal(runtime.ingestRuntimeSnapshot(revised({ ...attacker, identities: [other], connections: [], twins: [] })), "applied");
  });

  test(`${storage} rejects duplicate twin destinations and isolates nested values from caller mutations`, t => {
    const store = storage === "sqlite" ? new SqliteDeviceFabricStore() : undefined;
    t.after(() => store?.close());
    const runtime = new DeviceFabricRuntime({ store });
    const alternate = { ...connection, id: "second-alias" };
    const duplicates = revised({ connections: [connection, alternate], twins: [twin, { ...twin, value: false, sourceId: alternate.id }] });
    assert.throws(() => runtime.ingestRuntimeSnapshot(duplicates), { code: "snapshot_conflict" });
    assert.equal(runtime.getIdentity(identity.id), undefined);
    const value = { nested: [42] };
    const accepted = revised({ twins: [{ ...twin, value }] });
    assert.equal(runtime.ingestRuntimeSnapshot(accepted), "applied");
    value.nested[0] = 7;
    const exported = runtime.exportRuntimeSnapshot(accepted);
    assert.equal(exported.digest, accepted.digest);
    (exported.twins[0]!.value as typeof value).nested[0] = 8;
    assert.deepEqual(runtime.readTwin(identity.id, twin.property, twin.view)?.view.value, { nested: [42] });
  });

  test(`${storage} rejects retired aliases and source revisions without committing earlier writes`, t => {
    const store = storage === "sqlite" ? new SqliteDeviceFabricStore() : undefined;
    t.after(() => store?.close());
    const runtime = new DeviceFabricRuntime({ store });
    runtime.ingestRuntimeSnapshot(snapshot());
    const next = { ...connection, connectionRevision: "connection-2" };
    const updated = revised({ connections: [next] });
    runtime.ingestRuntimeSnapshot(updated);
    const changed = { ...identity, identityRevision: "identity-2" };
    const candidate = { identities: [changed], generatedAt: "2026-12-27T00:03:00.000Z" };
    for (const rejected of [
      revised({ ...candidate, sourceRevision: "source-3" }),
      revised({ ...candidate, connections: [next], sourceRevision: "source-1" }),
    ]) {
      assert.throws(() => runtime.ingestRuntimeSnapshot(rejected), /retired/);
      assert.deepEqual(runtime.getIdentity(identity.id), identity);
      assert.deepEqual(runtime.getConnection(connection.id), next);
      assert.equal(runtime.ingestRuntimeSnapshot(updated), "replayed");
    }
    assert.equal(runtime.ingestRuntimeSnapshot(revised({ ...candidate, sourceRevision: "source-3", connections: [next] })), "applied");
  });
}

test("SQLite atomically commits graph and source revision, including retries after a failed head write and reopen", t => {
  const root = mkdtempSync(join(tmpdir(), "ling-fabric-ingest-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const databasePath = join(root, "fabric.sqlite");
  const store = new SqliteDeviceFabricStore({ databasePath });
  const component = { schemaVersion: "1.0" as const, id: "sensor", deviceId: identity.id, kind: "sensor" as const,
    displayName: "Sensor", ownerScope: identity.ownerScope, componentRevision: "sensor-1" };
  const relationship = { schemaVersion: "1.0" as const, id: "membership", ownerScope: identity.ownerScope,
    sourceKind: "device" as const, sourceId: identity.id, targetKind: "component" as const, targetId: component.id,
    kind: "contains" as const, evidenceRef: "wiring", observedAt: twin.observedAt, relationshipRevision: "membership-1" };
  const second = revised({ components: [component], relationships: [relationship] });
  try {
    const runtime = new DeviceFabricRuntime({ store });
    runtime.ingestRuntimeSnapshot(snapshot());
    store.database.exec("CREATE TEMP TRIGGER reject_snapshot BEFORE UPDATE ON device_fabric_snapshot_heads BEGIN SELECT RAISE(ABORT, 'test_failure'); END");
    assert.throws(() => runtime.ingestRuntimeSnapshot(second), /test_failure/);
    assert.equal(runtime.getComponent(identity.ownerScope, component.id), undefined);
    assert.equal(runtime.getRelationship(identity.ownerScope, relationship.id), undefined);
    assert.equal(runtime.ingestRuntimeSnapshot(snapshot()), "replayed");
    store.database.exec("DROP TRIGGER reject_snapshot");
    assert.equal(runtime.ingestRuntimeSnapshot(second), "applied");
  } finally { store.close(); }
  const reopened = new SqliteDeviceFabricStore({ databasePath });
  t.after(() => reopened.close());
  const runtime = new DeviceFabricRuntime({ store: reopened });
  assert.equal(runtime.ingestRuntimeSnapshot(second), "replayed");
  assert.deepEqual(runtime.getComponent(identity.ownerScope, component.id), component);
  assert.deepEqual(runtime.getRelationship(identity.ownerScope, relationship.id), relationship);
  const retired = revised({ sourceRevision: "source-1", generatedAt: "2026-12-27T00:03:00.000Z" });
  assert.throws(() => runtime.ingestRuntimeSnapshot(retired), /retired/);
});
