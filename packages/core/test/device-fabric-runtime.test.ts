import assert from "node:assert/strict";
import test from "node:test";

import { DeviceFabricRuntime } from "../dist/device-fabric-runtime.js";

const identity = {
  schemaVersion: "1.0" as const,
  id: "device-linux-1",
  kind: "linux" as const,
  ownerScope: "workspace-1",
  displayName: "Linux edge board",
  lifecycleRevision: "lifecycle-3",
  identityRevision: "identity-4",
};

const alias = {
  schemaVersion: "1.0" as const,
  id: "connection-ssh-1",
  deviceId: identity.id,
  adapterId: "linux-ssh",
  transport: "ssh" as const,
  endpointRef: "endpoint://linux-edge-1",
  executionHostId: "host-mobile-1",
  authorizationScope: "device:linux-edge-1:diagnose",
  connectionRevision: "connection-7",
  status: "available" as const,
  observedAt: "2026-11-29T15:00:00.000Z",
};

const twin = {
  schemaVersion: "1.0" as const,
  property: "network.wifi.connected",
  view: "reported" as const,
  value: true,
  sourceId: alias.id,
  observedAt: "2026-11-29T15:00:00.000Z",
  receivedAt: "2026-11-29T15:00:01.000Z",
  freshnessUntil: "2026-11-29T15:05:00.000Z",
  quality: "good" as const,
  revision: "twin-9",
  provenance: ["linux-network-adapter", "ssh-command-42"],
};

test("fabric runtime resolves stable identity separately from a connection alias and twin source", () => {
  const runtime = new DeviceFabricRuntime();
  runtime.registerIdentity(identity);
  runtime.bindConnectionAlias(alias);
  runtime.applyTwinView(identity.id, twin);
  assert.equal(runtime.getIdentity(identity.id)?.id, identity.id);
  assert.equal(runtime.getConnection(alias.id)?.endpointRef, alias.endpointRef);
  assert.deepEqual(runtime.readTwin(identity.id, twin.property, twin.view, "2026-11-29T15:01:00.000Z"), { view: twin, freshness: "fresh" });
  assert.equal(runtime.readTwin(identity.id, twin.property, twin.view, "2026-11-29T15:06:00.000Z")?.freshness, "stale");
});

test("fabric runtime rejects cross-device sources and older observations", () => {
  const runtime = new DeviceFabricRuntime();
  runtime.registerIdentity(identity);
  runtime.registerIdentity({ ...identity, id: "device-other", displayName: "Other" });
  runtime.bindConnectionAlias(alias);
  runtime.bindConnectionAlias({ ...alias, id: "connection-other", deviceId: "device-other" });
  runtime.applyTwinView(identity.id, twin);
  assert.throws(() => runtime.applyTwinView(identity.id, { ...twin, sourceId: "connection-other", revision: "twin-10" }), { code: "twin_conflict" });
  assert.throws(() => runtime.applyTwinView(identity.id, { ...twin, observedAt: "2026-11-29T14:59:00.000Z", revision: "twin-old" }), { code: "twin_conflict" });
});

test("fabric runtime merges and splits identities only with evidence", () => {
  const runtime = new DeviceFabricRuntime();
  runtime.registerIdentity(identity);
  runtime.registerIdentity({ ...identity, id: "device-alias", displayName: "Alias" });
  assert.throws(() => runtime.mergeIdentity(identity.id, "device-alias", { evidenceRef: "", authority: "operator", revision: "1" }), { code: "evidence_required" });
  runtime.mergeIdentity("device-alias", identity.id, { evidenceRef: "evidence:identity", authority: "operator", revision: "merge-1" });
  assert.equal(runtime.resolveDeviceId("device-alias"), identity.id);
  runtime.splitIdentity("device-alias", identity.id, { evidenceRef: "evidence:split", authority: "operator", revision: "split-1" });
  assert.equal(runtime.resolveDeviceId("device-alias"), "device-alias");
});
