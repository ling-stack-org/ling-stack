import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { DeviceCapabilityBroker, SqliteDeviceSupportStore, type LinuxSshCommandRunner } from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";
import { LinuxSshTasks } from "../dist/features/device-support/linux-ssh-tasks.js";

type Discovery = Awaited<ReturnType<LinuxSshTasks["discover"]>>;
type Task = ReturnType<LinuxSshTasks["get"]>;

const target = { host: "192.0.2.20", port: 443 };
const privateMode = { mode: 0o600 };
const posix = { skip: !process.getuid };

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "ling-linux-ssh-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "config.json");
  const config = {
    connectionRef: "ssh://observer@linux-fixture:2222", identityFile: join(root, "identity"),
    knownHostsFile: join(root, "known_hosts"), probeTargets: [target],
  };
  await writeFile(config.identityFile, "private-key-marker", privateMode);
  await writeFile(config.knownHostsFile, "host-key-marker", privateMode);
  await writeFile(path, JSON.stringify(config), privateMode);
  return { root, path, config };
}

test("Linux SSH enrollment requires owner-only files and explicit bounded destinations", posix, async t => {
  const { path, config } = await fixture(t);
  const store = new SqliteDeviceSupportStore({ databasePath: ":memory:" });
  t.after(() => store.close());
  const broker = new DeviceCapabilityBroker({ store });
  const open = () => new LinuxSshTasks(path, broker);
  for (const file of [path, config.knownHostsFile, config.identityFile]) {
    await chmod(file, 0o644);
    assert.throws(open, /only to their owner/);
    await chmod(file, 0o600);
  }
  for (const override of [
    { connectionRef: "ssh://observer:secret@linux-fixture" }, { connectionRef: "ssh://linux-fixture" },
    { identityFile: undefined }, { knownHostsFile: undefined }, { runner: "shell" },
    { probeTargets: [{ host: "host.example", port: 53 }] }, { probeTargets: [{ ...target, port: 0 }] },
  ]) {
    await writeFile(path, JSON.stringify({ ...config, ...override }));
    assert.throws(open, TypeError);
  }
});

test("Daemon Linux SSH tasks limit probes, persist filtered results and recheck the live enrollment", posix, async t => {
  const { root, path, config } = await fixture(t);
  const saved = { home: process.env.LING_STACK_HOME, config: process.env.LING_STACK_LINUX_SSH_CONFIG };
  process.env.LING_STACK_HOME = root;
  delete process.env.LING_STACK_LINUX_SSH_CONFIG;
  const options = { host: "127.0.0.1", port: 0, authToken: "fixture-control", defaultWorkspaceCwd: root };
  let daemon: ReturnType<typeof createDaemonServer> | undefined;
  let origin = "";
  let hostname = "fixture-linux";
  let sshDenied = false;
  let revokeDuringRead = false;
  const commands: string[] = [];
  const outputs: Record<string, string> = {
    "uname -m": "arm64", "uname -r": "6.1", "uname -o": "GNU/Linux",
    "ip -j address show": JSON.stringify([{ ifname: "wlan0", operstate: "UP", address: "private-mac-marker",
      addr_info: [{ local: "192.0.2.1", alias: "private-alias-marker" }], password: "private-password-marker" }]),
    "nc -z -w 1 192.0.2.20 443": "",
  };
  const runner: LinuxSshCommandRunner = async (file, args) => {
    assert.equal(file, "/usr/bin/ssh");
    for (const expected of ["StrictHostKeyChecking=yes", "IdentitiesOnly=yes", "IdentityAgent=none", "BatchMode=yes",
      "GlobalKnownHostsFile=/dev/null", "UserKnownHostsFile=" + config.knownHostsFile, config.identityFile, "2222"]) {
      assert.ok(args.includes(expected));
    }
    const index = args.indexOf("observer@linux-fixture");
    assert.notEqual(index, -1);
    const command = args.slice(index + 1).join(" ");
    commands.push(command);
    if (sshDenied) throw Object.assign(new Error("private-ssh-marker"), { code: 255, stderr: "Permission denied private-ssh-marker" });
    if (revokeDuringRead && command === "ip -j address show") {
      const store = new SqliteDeviceSupportStore({ databasePath: join(root, "state", "device-support", "device-support.sqlite") });
      try { store.revokeDevice(profile.deviceId, new Date().toISOString()); } finally { store.close(); }
    }
    if (command === "hostname") return { stdout: hostname, stderr: "" };
    assert.ok(Object.hasOwn(outputs, command));
    return { stdout: outputs[command]!, stderr: "" };
  };
  t.after(async () => {
    await daemon?.stop();
    if (saved.home === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = saved.home;
    if (saved.config === undefined) delete process.env.LING_STACK_LINUX_SSH_CONFIG;
    else process.env.LING_STACK_LINUX_SSH_CONFIG = saved.config;
  });
  async function start() {
    await daemon?.stop();
    daemon = createDaemonServer(options, { linuxSshCommandRunner: runner });
    await daemon.start();
    const address = daemon.server.address();
    assert.ok(address && typeof address === "object");
    origin = "http://127.0.0.1:" + address.port + "/device-support/linux-ssh";
  }
  async function call(route: string, status: number, data?: unknown, token = options.authToken) {
    const response = await fetch(origin + route, {
      method: data === undefined ? "GET" : "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      ...(data !== undefined && { body: JSON.stringify(data) }),
    });
    const wire = await response.text();
    assert.equal(response.status, status, wire);
    assert.ok(!wire.includes(root));
    assert.doesNotMatch(wire, /private-\w+-marker|observer@|host-key-marker/u);
    return JSON.parse(wire);
  }
  async function run(body: unknown) {
    let result: Task = await call("/tasks", 202, body);
    for (let i = 0; i < 160 && !result.receipt; i++) {
      await delay(25);
      result = await call("/tasks/" + result.taskId, 200);
    }
    assert.ok(result.receipt);
    return result;
  }
  await start();
  await call("/discover", 401, {}, "other-token");
  assert.equal((await call("/discover", 404, {})).error, "not_configured");
  process.env.LING_STACK_LINUX_SSH_CONFIG = path;
  await start();
  await call("/discover", 400, { connectionRef: config.connectionRef });
  await call("/discover", 401, {}, "other-token");
  assert.equal(commands.length, 0);
  const profile: Discovery = await call("/discover", 200, {});
  assert.deepEqual(profile.capabilities, ["linux.observe.network", "linux.observe.reachability"]);
  assert.deepEqual(profile.probeTargets, [target]);
  const network = { deviceId: profile.deviceId, connectionRevision: profile.connectionRevision,
    requestId: "read", capabilityId: "linux.observe.network", input: {} };
  const probe = { ...network, requestId: "probe", capabilityId: "linux.observe.reachability", input: target };
  await call("/tasks", 400, { ...network, command: "hostname" });
  await call("/tasks", 400, { ...network, input: { command: "hostname" } });
  await call("/tasks", 400, { ...probe, input: { ...target, port: 22 } });
  await call("/tasks", 400, { ...probe, input: { ...target, host: "192.0.2.21" } });
  await call("/tasks", 400, { ...probe, input: { ...target, timeoutMs: 10_000 } });
  await call("/tasks", 409, { ...network, connectionRevision: "linux:" + "0".repeat(24) });
  await call("/tasks", 409, { ...network, deviceId: "linux:" + "0".repeat(24) });
  const read = await run(network);
  assert.equal(read.status, "succeeded");
  assert.deepEqual(read.observations[0]?.value, { interfaces: [{ name: "wlan0", state: "UP", addresses: ["192.0.2.1"] }] });
  assert.deepEqual(read.receipt?.observationIds, [read.observations[0]?.id]);
  const reachability = await run(probe);
  assert.deepEqual(reachability.observations[0]?.value, { ...target, reachable: true });
  await start();
  assert.deepEqual((await run(probe)).observations, reachability.observations);
  assert.equal(commands.filter(c => c.startsWith("nc ")).length, 1);
  await call("/tasks", 409, { ...network, requestId: "probe" });
  sshDenied = true;
  assert.equal((await call("/discover", 502, {})).error, "authentication_required");
  assert.equal((await run({ ...network, requestId: "denied" })).receipt?.errorCode, "authentication_required");
  sshDenied = false;
  hostname = "replaced-device";
  assert.equal((await run({ ...network, requestId: "replaced" })).receipt?.errorCode, "target_changed");
  hostname = profile.label;
  await writeFile(config.knownHostsFile, "rotated-host-key");
  assert.equal((await run({ ...network, requestId: "rotated" })).receipt?.errorCode, "permission_denied");
  assert.equal(commands.filter(c => c.startsWith("ip ")).length, 1);
  await writeFile(path, JSON.stringify({ ...config, probeTargets: [] }));
  await start();
  await call("/tasks/" + read.taskId, 404);
  const next: Discovery = await call("/discover", 200, {});
  assert.deepEqual(next.capabilities, ["linux.observe.network"]);
  assert.notEqual(next.connectionRevision, profile.connectionRevision);
  await call("/tasks", 409, { ...network, requestId: "old" });
  await call("/tasks", 400, { ...probe, connectionRevision: next.connectionRevision });
  revokeDuringRead = true;
  const revoked = await run({ ...network, requestId: "revoked", connectionRevision: next.connectionRevision });
  assert.equal(revoked.receipt?.errorCode, "permission_denied");
  assert.deepEqual(revoked.observations, []);
  assert.equal((await call("/discover", 409, {})).error, "device_revoked");
});
