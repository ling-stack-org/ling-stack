import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { SqliteDeviceSupportStore } from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";
import type { LocalPcTasks } from "../dist/features/device-support/local-pc-tasks.js";

type Discovery = Awaited<ReturnType<LocalPcTasks["discover"]>>;
type Task = ReturnType<LocalPcTasks["get"]>;

async function openOperator(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "ling-macos-operator-"));
  const savedHome = process.env.LING_STACK_HOME;
  const configs = ["LING_STACK_MACOS_PC_CONFIG", "LING_STACK_LINUX_PC_CONFIG", "LING_STACK_WINDOWS_PC_CONFIG_JSON"];
  const savedConfigs = configs.map(key => [key, process.env[key]] as const);
  process.env.LING_STACK_HOME = root;
  for (const key of configs) delete process.env[key];
  const options = { host: "127.0.0.1", port: 0, authToken: "fixture-local-control", defaultWorkspaceCwd: root };
  let daemon: ReturnType<typeof createDaemonServer> | undefined;
  let origin = "";
  t.after(async () => {
    await daemon?.stop();
    if (savedHome === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = savedHome;
    for (const [key, value] of savedConfigs) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  });
  async function start() {
    await daemon?.stop();
    daemon = createDaemonServer(options);
    await daemon.start();
    const address = daemon.server.address();
    assert.ok(address && typeof address === "object");
    origin = `http://127.0.0.1:${address.port}/device-support/`;
  }
  async function call(path: string, status: number, body?: unknown, token = options.authToken, route = "macos-pc") {
    const response = await fetch(origin + route + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const wire = await response.text();
    assert.equal(response.status, status, wire);
    assert.ok(!wire.includes(root));
    return JSON.parse(wire);
  }
  return { root, start, call };
}

test("macOS operator routes enforce Daemon control authentication and require enrollment", async (t) => {
  const { start, call } = await openOperator(t);
  await start();
  for (const route of ["macos-pc", "linux-pc", "windows-pc"]) {
    await call("/discover", 401, {}, "wrong-token", route);
    assert.equal((await call("/discover", 404, {}, undefined, route)).error, "not_configured");
  }
});

test("local PC approvals survive rediscovery and restart and stop at config and revocation boundaries",
  { skip: process.platform !== "darwin" }, async (t) => {
    const { root, start, call } = await openOperator(t);
    const log = join(root, "bench.jsonl");
    await writeFile(log, JSON.stringify({ state: "ready", token: "omitted-marker" }) + "\n");
    const label = "org.ling.test.uninstalled";
    const config = { restartServiceNames: [label], logSources: { bench: { path: log, fields: ["state"] } } };
    const configPath = join(root, "operator.json");
    await writeFile(configPath, JSON.stringify(config), { mode: 0o600 });
    process.env.LING_STACK_MACOS_PC_CONFIG = configPath;
    await start();
    const profile: Discovery = await call("/discover", 200, {});
    assert.deepEqual(profile.softwareProducts, ["macos"]);
    for (const route of ["linux-pc", "windows-pc"]) {
      assert.equal((await call("/discover", 404, {}, undefined, route)).error, "not_configured");
    }
    assert.ok(profile.capabilities.includes("pc.repair.restart_service"));
    const target = { deviceId: profile.deviceId, connectionRevision: profile.connectionRevision };
    const repair = { ...target, requestId: "repair", capabilityId: "pc.repair.restart_service", input: { serviceName: label } };
    await call("/tasks", 400, { ...repair, input: { serviceName: "other" } });
    await call("/tasks", 400, { ...repair, input: { serviceName: { toString: null } } });
    const read = { ...target, requestId: "read", capabilityId: "pc.observe.logs", input: { source: "bench" } };
    await call("/tasks", 400, { ...read, input: { source: log } });
    const queued: Task = await call("/tasks", 202, read);
    let observed = queued;
    for (let i = 0; i < 120 && observed.observations.length === 0; i++) {
      await delay(25);
      observed = await call("/tasks/" + queued.taskId, 200);
    }
    assert.deepEqual(observed.observations[0]?.value, { source: "bench", entries: [{ state: "ready" }] });
    assert.ok(!JSON.stringify(observed).includes("omitted-marker"));
    const pending: Task = await call("/tasks", 202, repair);
    assert.ok(pending.approval);
    const path = "/tasks/" + pending.taskId;
    await call(path + "/approve", 409, { ...pending.approval, normalizedInputDigest: "0".repeat(64) });
    await start();
    const rediscovered = await Promise.all([call("/discover", 200, {}), call("/discover", 200, {})]);
    assert.ok(rediscovered.every(result => result.snapshotId === pending.approval!.capabilitySnapshotId));
    assert.deepEqual((await call(path, 200)).approval, pending.approval);
    await writeFile(configPath, JSON.stringify({ logSources: config.logSources }));
    await start();
    await call(path, 404);
    const diagnostic: Discovery = await call("/discover", 200, {});
    assert.ok(!diagnostic.capabilities.includes("pc.repair.restart_service"));
    await call("/tasks", 400, repair);
    const store = new SqliteDeviceSupportStore({ databasePath: join(root, "state", "device-support", "device-support.sqlite") });
    try {
      store.revokeDevice(profile.deviceId, new Date().toISOString());
    } finally {
      store.close();
    }
    assert.equal((await call("/discover", 409, {})).error, "device_revoked");
    await call("/tasks", 409, { ...read, requestId: "after-revoke" });
  });
