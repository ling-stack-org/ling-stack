import assert from "node:assert/strict";
import test from "node:test";

import type { DeviceActionRequestV1, JsonValue } from "@ling-stack/contracts";
import {
  LinuxSshAdapter,
  LinuxSshTargetExecutorError,
  type LinuxSshTargetExecutor,
} from "../dist/device-linux.js";

const now = "2026-11-29T12:00:00.000Z";

function request(normalizedInput: JsonValue, capabilityId: string): DeviceActionRequestV1 {
  return {
    actionId: "action-1",
    taskId: "task-1",
    targetDeviceId: "linux:target",
    capabilityId,
    capabilitySchemaVersion: "1.0",
    capabilitySnapshotId: "snapshot-1",
    normalizedInput,
    idempotencyKey: "task-1:action-1",
  };
}

function fixture() {
  const calls: string[] = [];
  const executor: LinuxSshTargetExecutor = {
    async describe() {
      calls.push("describe");
      return {
        stableId: "linaro-p-1",
        displayName: "Linaro P",
        hostname: "linaro-p",
        architecture: "aarch64",
        osVersion: "Debian 12",
        kernelVersion: "6.1",
      };
    },
    async readNetwork() {
      calls.push("network");
      return { interfaces: [{ name: "wlan0", state: "up", addresses: ["192.0.2.20"] }] };
    },
    async probeReachability(input) {
      calls.push(`probe:${input.host}:${input.port ?? "default"}:${input.timeoutMs ?? "default"}`);
      return { host: input.host, port: input.port ?? 22, reachable: true, latencyMs: 4 };
    },
  };
  const adapter = new LinuxSshAdapter({ executor, now: () => now });
  return { adapter, calls, executor };
}

test("Linux SSH adapter discovers a stable target and typed network capabilities", async () => {
  const { adapter, calls } = fixture();
  const profile = await adapter.discover({ connectionRef: "ssh://linaro-p", ownerId: "phone-owner" });
  assert.equal(profile.device.kind, "linux");
  assert.match(profile.device.id, /^linux:[0-9a-f]{24}$/u);
  assert.deepEqual(profile.transports, ["ssh"]);
  assert.equal(adapter.manifest.requiredRuntime, "pc");
  assert.deepEqual(adapter.manifest.capabilities.map(capability => capability.id), [
    "linux.observe.network",
    "linux.observe.reachability",
  ]);
  assert.deepEqual(calls, ["describe"]);
});

test("Linux SSH adapter exposes bounded network observations without shell input", async () => {
  const { adapter, calls } = fixture();
  const profile = await adapter.discover({ connectionRef: "ssh://linaro-p", ownerId: "pc-owner" });
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const network = snapshot.capabilities.find(capability => capability.id === "linux.observe.network")!;
  const reachability = snapshot.capabilities.find(capability => capability.id === "linux.observe.reachability")!;

  const networkAction = await adapter.execute({ profile, capability: network, request: request({}, network.id) });
  const probeAction = await adapter.execute({
    profile,
    capability: reachability,
    request: request({ host: "192.0.2.1", port: 443, timeoutMs: 1_000 }, reachability.id),
  });
  assert.equal(networkAction.status, "completed");
  assert.equal(probeAction.status, "completed");
  assert.equal(networkAction.observationIds.length, 1);
  assert.equal(probeAction.observationIds.length, 1);
  assert.deepEqual(calls, ["describe", "network", "probe:192.0.2.1:443:1000"]);
});

test("Linux SSH adapter rejects unsupported connection and malformed probe input", async () => {
  const { adapter } = fixture();
  await assert.rejects(
    () => adapter.discover({ connectionRef: "local://linaro-p", ownerId: "pc-owner" }),
    /connection reference/,
  );
  const profile = await adapter.discover({ connectionRef: "ssh://linaro-p", ownerId: "pc-owner" });
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const capability = snapshot.capabilities.find(item => item.id === "linux.observe.reachability")!;
  const extraField = await adapter.execute({
    profile,
    capability,
    request: request({ host: "192.0.2.1", command: "cat /etc/shadow" }, capability.id),
  });
  const badPort = await adapter.execute({
    profile,
    capability,
    request: request({ host: "192.0.2.1", port: 65_536 }, capability.id),
  });
  const badHost = await adapter.execute({
    profile,
    capability,
    request: request({ host: "192.0.2.1; cat /etc/shadow" }, capability.id),
  });
  assert.equal(extraField.status, "rejected");
  assert.equal(extraField.errorCode, "invalid_request");
  assert.equal(badPort.status, "rejected");
  assert.equal(badPort.errorCode, "invalid_request");
  assert.equal(badHost.status, "rejected");
  assert.equal(badHost.errorCode, "invalid_request");
});

test("Linux SSH adapter redacts executor errors", async () => {
  const { adapter: base } = fixture();
  const failing: LinuxSshTargetExecutor = {
    ...fixture().executor,
    async readNetwork() {
      throw new LinuxSshTargetExecutorError("permission_denied", "password=super-secret");
    },
  };
  const adapter = new LinuxSshAdapter({ executor: failing, now: () => now });
  const profile = await adapter.discover({ connectionRef: "ssh://linaro-p", ownerId: "pc-owner" });
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const capability = snapshot.capabilities.find(item => item.id === "linux.observe.network")!;
  const action = await adapter.execute({ profile, capability, request: request({}, capability.id) });
  assert.equal(action.status, "rejected");
  assert.equal(action.errorCode, "permission_denied");
  assert.equal(action.redactedDetails?.includes("super-secret"), false);
  assert.equal(action.redactedDetails?.includes("password="), false);
  assert.equal(base.manifest.adapterId, "linux-ssh-network");
});
