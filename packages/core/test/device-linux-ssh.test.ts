import assert from "node:assert/strict";
import test from "node:test";
import { LinuxSshCommandTargetExecutor, parseLinuxSshTargetExecutorOptions, type LinuxSshCommandRunner } from "../dist/device-linux-ssh.js";

test("Linux SSH command executor validates connection references and fixed options", () => {
  assert.deepEqual(parseLinuxSshTargetExecutorOptions({ connectionRef: "ssh://operator@linux-box:2222", connectTimeoutSeconds: 4 }), {
    connectionRef: "ssh://operator@linux-box:2222", connectTimeoutSeconds: 4,
  });
  assert.throws(() => parseLinuxSshTargetExecutorOptions({ connectionRef: "ssh://operator:secret@linux-box" }), /without path/);
  assert.throws(() => parseLinuxSshTargetExecutorOptions({ connectionRef: "ssh://linux-box/etc/passwd" }), /without path/);
  assert.throws(() => parseLinuxSshTargetExecutorOptions({ connectionRef: "ssh://linux-box", runner: "ssh" }), /runner is invalid/);
});

test("Linux SSH executor uses fixed argv for discovery, network and reachability", async () => {
  const calls: Array<{ file: string; args: readonly string[] }> = [];
  const outputs: Record<string, string> = {
    hostname: "edge-box\n",
    "uname -m": "aarch64\n",
    "uname -r": "6.1.0\n",
    "uname -o": "GNU/Linux\n",
    "ip -j address show": "[{\"ifname\":\"eth0\",\"operstate\":\"UP\"}]",
    "nc -z -w 2 192.0.2.10 443": "",
  };
  const runner: LinuxSshCommandRunner = async (file, args) => {
    calls.push({ file, args });
    const destinationIndex = args.findIndex(arg => arg.endsWith("@edge-box") || arg === "edge-box");
    const key = args.slice(destinationIndex + 1).join(" ");
    return { stdout: outputs[key] ?? "", stderr: "" };
  };
  const executor = new LinuxSshCommandTargetExecutor({ connectionRef: "ssh://operator@edge-box:2222", runner });
  const description = await executor.describe();
  assert.deepEqual(description, {
    stableId: description.stableId,
    displayName: "edge-box", hostname: "edge-box", architecture: "aarch64", kernelVersion: "6.1.0", osVersion: "GNU/Linux",
  });
  assert.match(description.stableId, /^[a-f0-9]{64}$/u);
  assert.deepEqual(await executor.readNetwork(), { interfaces: [{ ifname: "eth0", operstate: "UP" }] });
  assert.deepEqual(await executor.probeReachability({ host: "192.0.2.10", port: 443, timeoutMs: 1_500 }), { host: "192.0.2.10", port: 443, reachable: true });
  assert.equal(calls.length, 6);
  assert.ok(calls.every(call => call.file === "/usr/bin/ssh"));
  assert.ok(calls.every(call => call.args.includes("StrictHostKeyChecking=yes")));
  assert.ok(calls.every(call => !call.args.some(arg => arg.includes("secret"))));
});

test("Linux SSH transport failure cannot stand in for a remote probe result", async () => {
  const runner: LinuxSshCommandRunner = async () => {
    const error = Object.assign(new Error("ssh failed"), { stderr: "connect to host 192.0.2.10 port 22: Connection timed out", code: 255 });
    throw error;
  };
  const executor = new LinuxSshCommandTargetExecutor({ connectionRef: "ssh://edge-box", runner });
  await assert.rejects(() => executor.probeReachability({ host: "192.0.2.10" }), {
    code: "device_offline", message: "Linux SSH target executor request failed",
  });
});

test("a negative remote nc result is distinct from a missing probe utility", async () => {
  const probe = (code: number, stderr: string) => new LinuxSshCommandTargetExecutor({
    connectionRef: "ssh://edge-box",
    runner: async () => { throw Object.assign(new Error("remote exit"), { code, stderr }); },
  }).probeReachability({ host: "192.0.2.10" });
  const negative = { host: "192.0.2.10", port: 22, reachable: false, reason: "connection_failed" };
  assert.deepEqual(await probe(1, ""), negative);
  assert.deepEqual(await probe(1, "Connection refused"), negative);
  await assert.rejects(() => probe(127, "nc: not found"), { code: "service_unavailable" });
  await assert.rejects(() => probe(1, "nc: invalid option"), { code: "service_unavailable" });
});
