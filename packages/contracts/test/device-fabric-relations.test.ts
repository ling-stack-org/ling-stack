import assert from "node:assert/strict";
import test from "node:test";
import { isDeviceFabricComponentV1, isDeviceFabricRelationshipV1 } from "../dist/index.js";

test("component capability references are unique and a component cannot parent itself", () => {
  const channel = {
    schemaVersion: "1.0", kind: "sensor", id: "input", deviceId: "board", ownerScope: "bench",
    displayName: "Input channel", componentRevision: "1", capabilityRefs: ["read"],
  };
  assert.ok(isDeviceFabricComponentV1(channel));
  assert.equal(isDeviceFabricComponentV1({ ...channel, parentComponentId: "input" }), false);
  assert.equal(isDeviceFabricComponentV1({ ...channel, capabilityRefs: ["read", "read"] }), false);
});

test("relationship evidence covers a typed pair of endpoints and an ordered interval", () => {
  const relation = {
    schemaVersion: "1.0", id: "input-on-board", kind: "contains", ownerScope: "bench",
    sourceKind: "device", sourceId: "input", targetKind: "component", targetId: "input",
    observedAt: "2026-12-01T00:00:00Z", validUntil: "2026-12-01T12:00:00Z",
    evidenceRef: "observation-1", relationshipRevision: "1",
  };
  assert.ok(isDeviceFabricRelationshipV1(relation));
  for (const changes of [
    { sourceKind: "connection" }, { sourceKind: "component" }, { validUntil: "2026-11-01T00:00:00Z" },
    { evidenceRef: undefined }, { endpointRef: "private" },
  ]) assert.equal(isDeviceFabricRelationshipV1({ ...relation, ...changes }), false);
});
