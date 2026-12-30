import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { DeviceFabricRuntime } from "../dist/device-fabric-runtime.js";
import { DeviceFabricStoreError, SqliteDeviceFabricStore } from "../dist/storage/sqlite/device-fabric-store.js";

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

test("fabric runtime reopens durable identities, aliases, twins, and redirects", t => {
  const root = mkdtempSync(join(tmpdir(), "ling-device-fabric-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const databasePath = join(root, "fabric.sqlite");
  const firstStore = new SqliteDeviceFabricStore({ databasePath });
  const first = new DeviceFabricRuntime({ store: firstStore, now: () => "2026-11-29T15:01:00.000Z" });
  first.registerIdentity(identity);
  first.bindConnectionAlias(alias);
  first.applyTwinView(identity.id, twin);
  first.registerIdentity({ ...identity, id: "device-alias", displayName: "Alias" });
  first.mergeIdentity("device-alias", identity.id, { evidenceRef: "evidence:identity", authority: "operator", revision: "merge-1" });
  firstStore.close();

  const reopenedStore = new SqliteDeviceFabricStore({ databasePath });
  const reopened = new DeviceFabricRuntime({ store: reopenedStore, now: () => "2026-11-29T15:01:00.000Z" });
  assert.equal(reopened.getIdentity(identity.id)?.displayName, identity.displayName);
  assert.equal(reopened.getConnection(alias.id)?.endpointRef, alias.endpointRef);
  assert.deepEqual(reopened.readTwin(identity.id, twin.property, twin.view), { view: twin, freshness: "fresh" });
  assert.equal(reopened.resolveDeviceId("device-alias"), identity.id);
  reopened.splitIdentity("device-alias", identity.id, { evidenceRef: "evidence:split", authority: "operator", revision: "split-1" });
  assert.equal(reopened.resolveDeviceId("device-alias"), "device-alias");
  reopenedStore.close();
});

test("durable fabric storage fences identity, alias, twin, and redirect conflicts", () => {
  const store = new SqliteDeviceFabricStore();
  store.saveIdentity(identity);
  assert.throws(() => store.saveIdentity({ ...identity, identityRevision: "identity-5" }), (error: unknown) =>
    error instanceof DeviceFabricStoreError && error.code === "revision_conflict");
  store.saveConnection(alias);
  assert.throws(() => store.saveConnection({ ...alias, connectionRevision: "connection-8" }), (error: unknown) =>
    error instanceof DeviceFabricStoreError && error.code === "revision_conflict");
  store.saveTwin(identity.id, twin);
  assert.throws(() => store.saveTwin(identity.id, { ...twin, observedAt: "2026-11-29T14:59:00.000Z" }), (error: unknown) =>
    error instanceof DeviceFabricStoreError && error.code === "revision_conflict");
  store.saveRedirect("device-alias", identity.id);
  assert.throws(() => store.saveRedirect("device-alias", "another-device"), (error: unknown) =>
    error instanceof DeviceFabricStoreError && error.code === "redirect_conflict");
  store.close();
});
