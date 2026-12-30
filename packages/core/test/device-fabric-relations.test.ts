import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type {
  DeviceFabricComponentV1,
  DeviceFabricRelationshipV1,
  DeviceGraphConnectionAliasV1,
  DeviceGraphIdentityV1,
} from "@ling-stack/contracts";
import { DeviceFabricRuntime, DeviceFabricRuntimeError } from "../dist/device-fabric-runtime.js";
import { SqliteDeviceFabricStore } from "../dist/storage/sqlite/device-fabric-store.js";

const identity: DeviceGraphIdentityV1 = {
  schemaVersion: "1.0", id: "board", kind: "linux", ownerScope: "bench", displayName: "Bench board",
  identityRevision: "board-r1", lifecycleRevision: "lifecycle-r1",
};
const component: DeviceFabricComponentV1 = {
  schemaVersion: "1.0", id: "thermocouple", deviceId: identity.id, kind: "sensor",
  ownerScope: identity.ownerScope, displayName: "Thermocouple", componentRevision: "sensor-r1",
  capabilityRefs: ["temperature.read"],
};
const alias: DeviceGraphConnectionAliasV1 = {
  schemaVersion: "1.0", id: "serial", deviceId: identity.id, adapterId: "board-adapter",
  transport: "ssh", endpointRef: "endpoint:board", executionHostId: "station", authorizationScope: "bench:read",
  connectionRevision: "port-r1", status: "available", observedAt: "2026-11-28T12:00:00Z",
};
const relationship: DeviceFabricRelationshipV1 = {
  schemaVersion: "1.0", id: "installed-sensor", ownerScope: identity.ownerScope,
  kind: "contains", sourceKind: "device", sourceId: identity.id, targetKind: "component", targetId: component.id,
  connectionId: alias.id, observedAt: alias.observedAt, evidenceRef: "inspection:wiring", relationshipRevision: "wiring-r1",
};
const failsWith = (code: DeviceFabricRuntimeError["code"]) => (error: unknown) =>
  error instanceof DeviceFabricRuntimeError && error.code === code;

for (const storage of ["memory", "sqlite"] as const) {
  test(`${storage} Fabric validates scoped endpoints, containment and observation connections`, t => {
    const store = storage === "sqlite" ? new SqliteDeviceFabricStore() : undefined;
    t.after(() => store?.close());
    const fabric = new DeviceFabricRuntime({ store });
    const adjacent = { ...identity, id: "second-board" };
    const external = { ...identity, id: "remote", ownerScope: "other-bench" };
    for (const device of [identity, adjacent, external]) fabric.registerIdentity(device);
    for (const device of [identity, adjacent, external]) {
      fabric.bindConnectionAlias({ ...alias, id: device === identity ? alias.id : device.id, deviceId: device.id });
    }
    const parent = { ...component, id: "controller", kind: "controller" as const };
    fabric.registerComponent(parent);
    fabric.registerComponent({ ...component, parentComponentId: parent.id });
    fabric.registerComponent({ ...component, deviceId: external.id, ownerScope: external.ownerScope });
    assert.equal(fabric.getComponent(external.ownerScope, component.id)?.deviceId, external.id);
    assert.equal(fabric.getComponent("unrelated", component.id), undefined);
    assert.equal(fabric.listComponents(identity.ownerScope).length, 2);
    assert.throws(() => fabric.registerComponent({ ...component, deviceId: external.id }), failsWith("scope_mismatch"));
    assert.throws(() => fabric.registerComponent({ ...component, id: "other-child", deviceId: adjacent.id, parentComponentId: parent.id }), failsWith("component_conflict"));
    assert.throws(() => fabric.registerComponent({ ...component, id: "root", parentComponentId: "root" }), failsWith("invalid_component"));
    assert.throws(() => fabric.registerComponent({ ...component, componentRevision: "move" }, component.componentRevision), failsWith("component_conflict"));
    assert.deepEqual(fabric.recordRelationship(relationship), relationship);
    fabric.recordRelationship({ ...relationship, id: "nested-sensor", sourceKind: "component", sourceId: parent.id });
    assert.throws(() => fabric.recordRelationship({ ...relationship, id: "invalid", sourceId: adjacent.id }), failsWith("relationship_conflict"));
    assert.throws(() => fabric.recordRelationship({ ...relationship, id: "invalid", targetId: "unknown" }), failsWith("component_not_found"));
    assert.throws(() => fabric.recordRelationship({ ...relationship, id: "invalid", sourceId: external.id }), failsWith("scope_mismatch"));
    assert.throws(() => fabric.recordRelationship({ ...relationship, id: "invalid", connectionId: adjacent.id }), failsWith("relationship_conflict"));
    assert.throws(() => fabric.recordRelationship({ ...relationship, id: "invalid", connectionId: external.id }), failsWith("scope_mismatch"));
    assert.equal(fabric.listRelationships(identity.ownerScope).length, 2);
    assert.deepEqual(fabric.listRelationships(external.ownerScope), []);
    assert.equal(fabric.getRelationship(external.ownerScope, relationship.id), undefined);
  });
}

test("Fabric revision history survives reopen, fences stale writers and retains original endpoints after merge", t => {
  const directory = mkdtempSync(join(tmpdir(), "ling-fabric-history-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = join(directory, "fabric.sqlite");
  const firstStore = new SqliteDeviceFabricStore({ databasePath });
  const first = new DeviceFabricRuntime({ store: firstStore });
  try {
    first.registerIdentity(identity);
    first.bindConnectionAlias(alias);
    first.registerComponent(component);
    first.recordRelationship(relationship);
    first.registerIdentity({ ...identity, id: "canonical-board" });
    first.mergeIdentity(identity.id, "canonical-board", { authority: "operator", revision: "merge-2", evidenceRef: "inspection:serial" });
  } finally {
    firstStore.close();
  }

  const secondStore = new SqliteDeviceFabricStore({ databasePath });
  const concurrentStore = new SqliteDeviceFabricStore({ databasePath });
  t.after(() => { concurrentStore.close(); secondStore.close(); });
  const writer = new DeviceFabricRuntime({ store: secondStore });
  const replay = new DeviceFabricRuntime({ store: concurrentStore });
  assert.equal(writer.getIdentity(identity.id)?.id, "canonical-board");
  assert.deepEqual(writer.getRelationship(identity.ownerScope, relationship.id), relationship);
  const revisedComponent = { ...component, displayName: "Upper thermocouple", componentRevision: "sensor-r2" };
  writer.registerComponent(revisedComponent, component.componentRevision);
  replay.registerComponent(revisedComponent, component.componentRevision);
  assert.throws(() => replay.registerComponent({ ...revisedComponent, displayName: "Collision" }, component.componentRevision), failsWith("component_conflict"));
  assert.throws(() => replay.registerComponent({ ...revisedComponent, componentRevision: "sensor-r3" }, component.componentRevision), failsWith("component_conflict"));
  assert.throws(() => replay.registerComponent(component, revisedComponent.componentRevision), failsWith("component_conflict"));
  assert.deepEqual(replay.getComponent(identity.ownerScope, component.id, component.componentRevision), component);
  assert.deepEqual(replay.listComponents(identity.ownerScope), [revisedComponent]);

  const revisedRelationship = { ...relationship, relationshipRevision: "wiring-r2", observedAt: "2026-11-28T14:00:00Z" };
  writer.recordRelationship(revisedRelationship, relationship.relationshipRevision);
  replay.recordRelationship(revisedRelationship, relationship.relationshipRevision);
  assert.throws(() => replay.recordRelationship({ ...revisedRelationship, relationshipRevision: "wiring-r3" }, relationship.relationshipRevision), failsWith("relationship_conflict"));
  assert.throws(() => replay.recordRelationship({ ...relationship, relationshipRevision: "older-observation" }, revisedRelationship.relationshipRevision), failsWith("relationship_conflict"));
  assert.deepEqual(replay.listRelationships(identity.ownerScope), [revisedRelationship]);
  assert.deepEqual(replay.getRelationship(identity.ownerScope, relationship.id, relationship.relationshipRevision), relationship);
  const mergedRevision = writer.getTopologyRevision(identity.id);
  assert.ok(mergedRevision);
  writer.splitIdentity(identity.id, "canonical-board", { authority: "operator", revision: "split-3", evidenceRef: "inspection:split" });
  assert.ok(writer.getTopologyRevision(identity.id)! > mergedRevision);
  assert.deepEqual(writer.listIdentityChanges(identity.ownerScope, identity.id).map(change => [
    change.operation, change.sourceDeviceId, change.targetDeviceId, change.evidence?.revision,
  ]), [["merge", identity.id, "canonical-board", "merge-2"], ["split", identity.id, "canonical-board", "split-3"]]);
  assert.throws(() => writer.listIdentityChanges("unrelated", identity.id), failsWith("scope_mismatch"));
  assert.equal(replay.getRelationship(identity.ownerScope, relationship.id)?.sourceId, identity.id);
});

test("a Fabric database created before relation storage can register components for its existing identities", t => {
  const directory = mkdtempSync(join(tmpdir(), "ling-fabric-upgrade-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = join(directory, "fabric.sqlite");
  const database = new DatabaseSync(databasePath);
  database.exec(`
    CREATE TABLE device_fabric_identities (
      device_id TEXT PRIMARY KEY NOT NULL, owner_scope TEXT NOT NULL, identity_revision TEXT NOT NULL, record_json TEXT NOT NULL
    )
  `);
  database.prepare("INSERT INTO device_fabric_identities VALUES (?, ?, ?, ?)").run(
    identity.id, identity.ownerScope, identity.identityRevision, JSON.stringify(identity),
  );
  database.close();
  const store = new SqliteDeviceFabricStore({ databasePath });
  t.after(() => store.close());
  const fabric = new DeviceFabricRuntime({ store });
  assert.deepEqual(fabric.getIdentity(identity.id), identity);
  assert.deepEqual(fabric.listComponents(identity.ownerScope), []);
  fabric.registerComponent(component);
  assert.deepEqual(fabric.getComponent(identity.ownerScope, component.id), component);
});

test("component capability references are isolated from mutations of input and read snapshots", () => {
  const fabric = new DeviceFabricRuntime();
  fabric.registerIdentity(identity);
  const capabilities = ["temperature.read"];
  const saved = fabric.registerComponent({ ...component, capabilityRefs: capabilities });
  capabilities.push("action:external");
  (saved.capabilityRefs as string[]).push("action:returned");
  (fabric.listComponents(identity.ownerScope)[0].capabilityRefs as string[]).push("action:listed");
  assert.deepEqual(fabric.getComponent(identity.ownerScope, component.id)?.capabilityRefs, ["temperature.read"]);
});

for (const storage of ["memory", "sqlite"] as const) {
  test(`${storage} requires a fresh revision to reopen a revoked alias or move its endpoint`, t => {
    const store = storage === "sqlite" ? new SqliteDeviceFabricStore() : undefined;
    t.after(() => store?.close());
    const fabric = new DeviceFabricRuntime({ store });
    fabric.registerIdentity(identity);
    fabric.bindConnectionAlias(alias);
    fabric.bindConnectionAlias({ ...alias, status: "revoked" });
    assert.throws(() => fabric.bindConnectionAlias(alias), failsWith("connection_conflict"));
    const next = { ...alias, endpointRef: "endpoint:replacement", connectionRevision: "port-r2" };
    assert.throws(() => fabric.bindConnectionAlias(next), failsWith("connection_conflict"));
    assert.deepEqual(fabric.bindConnectionAlias(next, alias.connectionRevision), next);
    assert.deepEqual(fabric.bindConnectionAlias(next, alias.connectionRevision), next);
    assert.throws(() => fabric.bindConnectionAlias(alias, next.connectionRevision));
    assert.equal(fabric.getConnection(alias.id)?.connectionRevision, "port-r2");

    const revised = { ...identity, identityRevision: "board-r2" };
    assert.deepEqual(fabric.registerIdentity(revised, identity.identityRevision), revised);
    assert.throws(() => fabric.registerIdentity(identity, revised.identityRevision));
    assert.throws(() => fabric.registerIdentity({ ...revised, ownerScope: "another-owner" }, revised.identityRevision));
  });
}
