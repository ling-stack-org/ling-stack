import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { DeviceLifecycleManager, SqliteDeviceLifecycleStore } from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";
import { createDeviceFleetPeers } from "../dist/features/device-support/device-fleet-peers.js";
import { launchDeviceSupportDaemon } from "./fixtures/device-support-daemon.ts";

const record = {
  schemaVersion: "1.0" as const,
  deviceId: "fleet-device-1",
  kind: "linux" as const,
  lifecycleState: "active" as const,
  lifecycleRevision: "1",
  ownership: { ownerScope: "user:u1", revision: "owner-1", changedAt: "2026-11-29T12:00:00.000Z", changedBy: "u1" },
  accessGrants: [],
  credential: { credentialId: "credential-1", revision: "credential-1", fingerprint: "fp-1", issuedAt: "2026-11-29T12:00:00.000Z" },
  profile: { profileId: "profile-1", revision: "profile-1", adapterId: "linux.ssh", adapterVersion: "1.0" },
  health: { state: "healthy" as const, observedAt: "2026-11-29T12:00:00.000Z", quality: "good" as const, runtimeVersion: "1.0", adapterVersion: "1.0", compatibilityKey: "linux:1" },
  enrolledAt: "2026-11-29T12:00:00.000Z",
};

test("daemon lifecycle routes enforce owner scope and durable retirement fencing", async t => {
  const store = new SqliteDeviceLifecycleStore();
  const manager = new DeviceLifecycleManager({ store, now: () => "2026-11-29T12:00:01.000Z" });
  const root = await mkdtemp(join(tmpdir(), "ling-lifecycle-routes-"));
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, { deviceLifecycleManager: manager });
  t.after(async () => { await daemon.stop(); store.close(); await rm(root, { recursive: true, force: true }); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const enroll = await fetch(`${base}/device-support/lifecycle/enroll?ownerScope=user%3Au1`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(record),
  });
  assert.equal(enroll.status, 201);
  const list = await fetch(`${base}/device-support/lifecycle?ownerScope=user%3Au1`);
  assert.equal(list.status, 200);
  assert.equal((await list.json() as { devices: unknown[] }).devices.length, 1);
  const fleet = await fetch(`${base}/device-support/lifecycle/fleet?ownerScope=user%3Au1`);
  assert.equal(fleet.status, 200);
  assert.equal((await fleet.json() as { fleet: { totalDevices: number; dispatchableDevices: number } }).fleet.totalDevices, 1);
  const transfer = await fetch(`${base}/device-support/lifecycle/${record.deviceId}/ownership?ownerScope=user%3Au1`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ownerScope: "user:u2", revision: "owner-2", changedAt: "2026-11-29T12:00:02.000Z", changedBy: "u1" }),
  });
  assert.equal(transfer.status, 200);
  const oldScope = await fetch(`${base}/device-support/lifecycle/${record.deviceId}?ownerScope=user%3Au1`);
  assert.equal(oldScope.status, 403);
  const retire = await fetch(`${base}/device-support/lifecycle/${record.deviceId}/retire?ownerScope=user%3Au2`, { method: "POST" });
  assert.equal(retire.status, 200);
  const lateReport = await fetch(`${base}/device-support/lifecycle/${record.deviceId}/health?ownerScope=user%3Au2`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...record.health, state: "offline" }),
  });
  assert.equal(lateReport.status, 409);
  assert.equal((await lateReport.json() as { error: string }).error, "retired");
  const readback = await fetch(`${base}/device-support/lifecycle/${record.deviceId}?ownerScope=user%3Au2`);
  assert.deepEqual(await readback.json(), await retire.json());
  const dispatchable = await fetch(`${base}/device-support/lifecycle/${record.deviceId}/dispatchable?ownerScope=user%3Au2`, { method: "POST" });
  assert.equal(dispatchable.status, 409);
});

const posixOnly = !process.getuid && "owner-only POSIX configuration required";
const ownerScope = record.ownership.ownerScope;
const sourceRuntimeId = "office";
const targetRuntimeId = "workshop";
const expiresAt = "2099-01-01T00:00:00.000Z";

test("two Daemons refresh owner fleet counts across a lost response, retirement and process restarts", {
  skip: posixOnly, timeout: 60_000,
}, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-fleet-sync-"));
  const sourceWorkspace = join(root, "source-workspace");
  const targetWorkspace = join(root, "target-workspace");
  let source: ReturnType<typeof launchDeviceSupportDaemon> | undefined;
  let target: ReturnType<typeof launchDeviceSupportDaemon> | undefined;
  let upstream: string;
  let mode: "direct" | "drop" | "repeat" | "wrong-source" | "oversize" = "direct";
  let lastBody = "";
  let exports = 0;
  const exportPath = "/lifecycle/fleet/export";
  const proxy = createServer(async (req, res) => {
    exports++;
    if (req.method !== "POST" || req.url !== "/device-support" + exportPath) {
      res.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    if (mode === "repeat") { res.end(lastBody); return; }
    if (mode === "oversize") { res.end(" ".repeat(4 * 1024 * 1024 + 1)); return; }
    const response = await fetch(upstream + exportPath, {
      method: "POST", redirect: "error", body: Buffer.concat(chunks), headers: {
        authorization: req.headers.authorization!, "content-type": "application/json",
      },
    });
    lastBody = await response.text();
    if (mode === "drop") { res.destroy(); return; }
    if (mode === "wrong-source") {
      const changed = JSON.parse(lastBody);
      changed.snapshot.sourceRuntimeId = "foreign";
      res.end(JSON.stringify(changed));
      return;
    }
    res.writeHead(response.status, { "content-type": "application/json" }).end(lastBody);
  });
  t.after(async () => {
    proxy.close();
    proxy.closeAllConnections();
    await Promise.all([source?.kill(), target?.kill()]);
    await rm(root, { recursive: true, force: true });
  });
  await Promise.all([mkdir(sourceWorkspace), mkdir(targetWorkspace)]);
  await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
  const address = proxy.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = "http://127.0.0.1:" + address.port + "/device-support";
  const credentialFile = join(root, "peer.key");
  const credential = randomUUID();
  const publisher = join(root, "publisher.json");
  const receiver = join(root, "receiver.json");
  const shared = { ownerScope, credentialFile, expiresAt };
  await writeFile(credentialFile, credential, { mode: 0o600 });
  await writeFile(publisher, JSON.stringify({ runtimeId: sourceRuntimeId, peers: [
    { mode: "publish", runtimeId: targetRuntimeId, ...shared },
  ] }), { mode: 0o600 });
  const saveReceiver = (expiry: string) => writeFile(receiver, JSON.stringify({ runtimeId: targetRuntimeId, peers: [
    { mode: "pull", runtimeId: sourceRuntimeId, ...shared, baseUrl, expiresAt: expiry },
  ] }), { mode: 0o600 });
  await saveReceiver(expiresAt);
  const sourceAdmin = randomUUID();
  const targetAdmin = randomUUID();
  const startSource = () => launchDeviceSupportDaemon(join(root, "source"), sourceWorkspace, sourceAdmin,
    { LING_STACK_DEVICE_FLEET_PEERS_CONFIG: publisher });
  const startTarget = () => launchDeviceSupportDaemon(join(root, "target"), targetWorkspace, targetAdmin,
    { LING_STACK_DEVICE_FLEET_PEERS_CONFIG: receiver });
  source = startSource();
  target = startTarget();
  upstream = await source.endpoint();
  let local = await target.endpoint();
  const call = (base: string, path: string, bearer: string, body?: unknown, scope = ownerScope) => fetch(
    base + "/lifecycle" + path + "?ownerScope=" + encodeURIComponent(scope), {
      headers: { authorization: "Bearer " + bearer, "content-type": "application/json" },
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    });
  const sync = () => call(local, "/fleet/sync", targetAdmin, { sourceRuntimeId });
  const readPeers = async (scope = ownerScope) => {
    const result = await call(local, "/fleet/peers", targetAdmin, undefined, scope);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "no-store");
    return result.json();
  };
  assert.equal((await call(upstream, "/enroll", sourceAdmin, record)).status, 201);
  const otherOwner = "user:u2";
  assert.equal((await call(upstream, "/enroll", sourceAdmin, { ...record, deviceId: "private-other",
    ownership: { ...record.ownership, ownerScope: otherOwner } }, otherOwner)).status, 201);
  const publish = { schemaVersion: "1.0", requestId: randomUUID(), ownerScope, sourceRuntimeId, targetRuntimeId };
  for (const changes of [{ ownerScope: otherOwner }, { targetRuntimeId: "stranger" }, { sourceRuntimeId: "other" },
    { endpoint: "http://127.0.0.1" }]) {
    assert.equal((await call(upstream, "/fleet/export", credential, { ...publish, ...changes })).status, 403);
  }
  assert.equal((await call(upstream, "/fleet/export", sourceAdmin, publish)).status, 403);
  assert.equal((await call(upstream, "/fleet/export", targetAdmin, publish)).status, 401);
  assert.equal((await call(upstream, "", credential)).status, 401);
  assert.equal((await call(upstream, "/" + record.deviceId + "/retire", credential, {})).status, 401);
  assert.equal((await call(local, "/fleet/sync", credential, { sourceRuntimeId })).status, 401);
  assert.equal((await call(local, "/fleet/sync", targetAdmin, { sourceRuntimeId, baseUrl })).status, 400);
  assert.equal((await call(local, "/fleet/sync", targetAdmin, { sourceRuntimeId }, otherOwner)).status, 403);
  assert.equal(exports, 0);
  mode = "drop";
  assert.equal((await sync()).status, 502);
  assert.deepEqual(await readPeers(), { peers: [] });
  mode = "direct";
  const accepted = await sync();
  assert.equal(accepted.status, 200);
  const first = await accepted.json();
  assert.equal(first.snapshot.revision, 2);
  assert.equal(first.snapshot.fleet.totalDevices, 1);
  assert.equal(first.snapshot.fleet.dispatchableDevices, 1);
  assert.doesNotMatch(lastBody, /fleet-device-1|private-other|credential|accessGrants|fingerprint|endpoint/i);
  assert.equal(lastBody.includes(credential), false);
  assert.deepEqual(await readPeers(), { peers: [first] });
  assert.deepEqual(await readPeers(otherOwner), { peers: [] });
  assert.deepEqual(await (await call(local, "", targetAdmin)).json(), { devices: [] });
  assert.equal((await (await call(local, "/fleet", targetAdmin)).json()).fleet.totalDevices, 0);
  for (const fault of ["repeat", "wrong-source", "oversize"] as const) {
    mode = fault;
    const failure = await sync();
    assert.equal(failure.status, 502);
    assert.deepEqual(await failure.json(), { error: "fleet_peer_unavailable" });
    assert.deepEqual(await readPeers(), { peers: [first] });
  }
  await Promise.all([source.kill(), target.kill()]);
  source = startSource();
  target = startTarget();
  upstream = await source.endpoint();
  local = await target.endpoint();
  assert.deepEqual(await readPeers(), { peers: [first] });
  assert.equal((await call(upstream, "/" + record.deviceId + "/retire", sourceAdmin, {})).status, 200);
  mode = "direct";
  const refreshed = await sync();
  assert.equal(refreshed.status, 200);
  const second = await refreshed.json();
  assert.equal(second.snapshot.revision, 4);
  assert.equal(second.snapshot.fleet.dispatchableDevices, 0);
  assert.deepEqual(second.snapshot.fleet.lifecycleStates, [{ key: "retired", count: 1 }]);
  assert.deepEqual(await readPeers(), { peers: [second] });
  await target.kill();
  await saveReceiver("2020-01-01T00:00:00Z");
  target = startTarget();
  local = await target.endpoint();
  assert.deepEqual(await readPeers(), { peers: [] });
  assert.equal((await sync()).status, 403);
});

test("fleet peer setup rejects shared management credentials, duplicate grants and insecure remote transports", {
  skip: posixOnly,
}, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-fleet-config-"));
  const store = new SqliteDeviceLifecycleStore();
  t.after(async () => { store.close(); await rm(root, { recursive: true, force: true }); });
  const manager = new DeviceLifecycleManager({ store });
  const credentialFile = join(root, "peer.key");
  const conf = join(root, "fleet.json");
  const credential = randomUUID();
  await writeFile(credentialFile, credential, { mode: 0o600 });
  const grant = { mode: "pull", runtimeId: sourceRuntimeId, ownerScope, expiresAt, credentialFile,
    baseUrl: "https://fleet.example.test/device-support" };
  const save = (...peers: typeof grant[]) => writeFile(conf, JSON.stringify({ runtimeId: targetRuntimeId, peers }), { mode: 0o600 });
  const load = (token?: string) => createDeviceFleetPeers(conf, token, manager);
  await save(grant);
  assert.throws(() => load(), /authenticated/);
  assert.throws(() => load(credential), /separate/);
  await save(grant, grant);
  assert.throws(() => load("management"), /unique/);
  for (const baseUrl of ["http://example.test/device-support", "https://user@fleet.example.test/device-support",
    "https://example.test/device-support?target=other", "https://example.test/other"]) {
    await save({ ...grant, baseUrl });
    assert.throws(() => load("management"), /endpoint/);
  }
});
