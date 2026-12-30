import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DeviceFabricRemoteProjection, SqliteDeviceFabricStore, deviceFabricRuntimeSnapshotDigest } from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";

const identity = { schemaVersion: "1.0" as const, id: "linux-edge-ingest", kind: "linux" as const, ownerScope: "owner-1",
  displayName: "Edge ingest", lifecycleRevision: "life-1", identityRevision: "id-1" };
const connection = { schemaVersion: "1.0" as const, id: "ssh-edge-ingest", deviceId: identity.id, adapterId: "linux-ssh",
  transport: "ssh" as const, endpointRef: "endpoint://hidden", executionHostId: "edge-1", authorizationScope: "scope-1",
  connectionRevision: "conn-1", status: "available" as const, observedAt: "2026-12-27T00:00:00.000Z" };
function snapshot(sourceRuntimeId = "edge-1") {
  const body = { schemaVersion: "1.0" as const, sourceRuntimeId, ownerScope: "owner-1", sourceRevision: "r1",
    generatedAt: "2026-12-27T00:01:00.000Z", identities: [identity], connections: [connection], twins: [], components: [], relationships: [] };
  return { ...body, digest: deviceFabricRuntimeSnapshotDigest(body) };
}

test("Daemon accepts an owner-bound Fabric snapshot only through the injected source credential", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-fabric-ingest-"));
  const fabricStore = new SqliteDeviceFabricStore({ databasePath: join(root, "fabric.sqlite") });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, {
    deviceFabricStore: fabricStore,
    deviceFabricIngestAuthorizer: (source, owner, authorization) => source === "edge-1" && owner === "owner-1" && authorization === "Bearer edge-secret",
  });
  t.after(async () => { await daemon.stop(); fabricStore.close(); await rm(root, { recursive: true, force: true }); });
  await daemon.start();
  const address = daemon.server.address(); assert.ok(address && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}/device-support/fabric`;
  const body = JSON.stringify(snapshot());
  const post = (token: string, value = body) => fetch(url + "/ingest?ownerScope=owner-1", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: value });
  assert.equal((await post("wrong")).status, 403);
  const wrongSource = JSON.stringify(snapshot("other-runtime"));
  assert.equal((await post("edge-secret", wrongSource)).status, 403);
  const accepted = await post("edge-secret");
  assert.equal(accepted.status, 200, await accepted.text());
  assert.equal((await post("edge-secret")).status, 200);
  const listed = await fetch(url + "?ownerScope=owner-1");
  assert.equal(listed.status, 200);
  assert.ok((await listed.text()).includes(identity.id));
});
