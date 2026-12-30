import assert from "node:assert/strict";
import test from "node:test";

import type { DeviceActionRequestV1, DeviceProfileV1, JsonValue } from "@ling-stack/contracts";
import { PcAdapter, PcTargetExecutorError, type PcTargetExecutor } from "../dist/device-pc.js";

const now = "2026-11-28T12:00:00.000Z";

function fixture() {
  const calls: string[] = [];
  let serviceState = "running";
  const executor: PcTargetExecutor = {
    async describe() {
      calls.push("describe");
      return { stableId: "pc-lab-1", displayName: "Lab PC", hostname: "lab-pc", platform: "linux", architecture: "x64", osVersion: "Ubuntu 24.04" };
    },
    async readInventory() {
      calls.push("inventory");
      return { hostname: "lab-pc", platform: "linux", memoryBytes: 16_000_000 };
    },
    async readProcessService(input) {
      calls.push(`service:${input.serviceName ?? "all"}`);
      return { serviceName: input.serviceName ?? "all", state: input.serviceName ? serviceState : "running" };
    },
    async readNetwork() {
      calls.push("network");
      return { interfaces: [{ name: "eth0", state: "up", addresses: ["192.0.2.10"] }] };
    },
    async readLogs(input) {
      calls.push(`logs:${input.source}:${input.tail ?? "default"}`);
      return { source: input.source, lines: ["network ok"] };
    },
    async readSoftwareVersion(input) {
      calls.push(`software:${input.productId}`);
      return { productId: input.productId, version: "1.2.3" };
    },
    async restartService(input) {
      calls.push(`restart:${input.serviceName}`);
      serviceState = "running";
    },
  };
  const adapter = new PcAdapter({ executor, allowedServiceNames: ["ling-device-executor", "demo-service"], now: () => now });
  return { adapter, calls, executor, setServiceState: (value: string) => { serviceState = value; } };
}

function request(profile: DeviceProfileV1, input: JsonValue, capabilityId = "pc.observe.inventory", expectedVerification?: JsonValue): DeviceActionRequestV1 {
  return {
    actionId: "action-1",
    taskId: "task-1",
    targetDeviceId: profile.device.id,
    capabilityId,
    capabilitySchemaVersion: "1.0",
    capabilitySnapshotId: "snapshot-1",
    normalizedInput: input,
    idempotencyKey: "task-1:action-1",
    expectedVerification,
  };
}

test("PC adapter discovers a stable profile and typed capabilities", async () => {
  const { adapter, calls } = fixture();
  const profile = await adapter.discover({ connectionRef: "local://lab-pc", ownerId: "pc-owner" });
  assert.equal(profile.device.kind, "pc");
  assert.match(profile.device.id, /^pc:[0-9a-f]{24}$/u);
  assert.deepEqual(profile.transports, ["local_process"]);
  assert.equal(adapter.manifest.requiredRuntime, "pc");
  assert.deepEqual(adapter.manifest.capabilities.map(capability => capability.id), [
    "pc.observe.inventory",
    "pc.observe.process_service",
    "pc.observe.network",
    "pc.observe.logs",
    "pc.observe.software_version",
    "pc.repair.restart_service",
  ]);
  assert.deepEqual(calls, ["describe"]);
});

test("PC adapter exposes bounded read-only observations through the target executor", async () => {
  const { adapter, calls } = fixture();
  const profile = await adapter.discover({ connectionRef: "ssh://lab-pc", ownerId: "pc-owner" });
  const capabilities = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const byId = (id: string) => capabilities.capabilities.find(capability => capability.id === id)!;
  const actions = await Promise.all([
    adapter.execute({ profile, capability: byId("pc.observe.inventory"), request: request(profile, {}) }),
    adapter.execute({ profile, capability: byId("pc.observe.process_service"), request: request(profile, { serviceName: "demo-service" }, "pc.observe.process_service") }),
    adapter.execute({ profile, capability: byId("pc.observe.network"), request: request(profile, {}, "pc.observe.network") }),
    adapter.execute({ profile, capability: byId("pc.observe.logs"), request: request(profile, { source: "system", tail: 20 }, "pc.observe.logs") }),
    adapter.execute({ profile, capability: byId("pc.observe.software_version"), request: request(profile, { productId: "ling" }, "pc.observe.software_version") }),
  ]);
  assert.ok(actions.every(action => action.status === "completed"));
  assert.ok(actions.every(action => action.observationIds.length === 1));
  assert.deepEqual(calls.filter(call => call !== "describe"), ["inventory", "service:demo-service", "network", "logs:system:20", "software:ling"]);
});

test("PC restart action is allowlisted, approved by the caller, and read back", async () => {
  const { adapter, calls, setServiceState } = fixture();
  setServiceState("stopped");
  const profile = await adapter.discover({ connectionRef: "winrm://lab-pc", ownerId: "pc-owner" });
  const capabilities = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const capability = capabilities.capabilities.find(item => item.id === "pc.repair.restart_service")!;
  const actionRequest = request(profile, { serviceName: "demo-service" }, capability.id, { serviceName: "demo-service", state: "running" });
  const action = await adapter.execute({ profile, capability, request: actionRequest });
  assert.equal(action.status, "completed");
  const verification = await adapter.verify({ profile, capability, request: actionRequest, action });
  assert.equal(verification.status, "verified");
  assert.deepEqual(calls, ["describe", "describe", "restart:demo-service", "describe", "service:demo-service"]);
});

test("PC adapter rejects arbitrary service actions and missing verification", async () => {
  const { adapter, calls } = fixture();
  const profile = await adapter.discover({ connectionRef: "local://lab-pc", ownerId: "pc-owner" });
  const capabilities = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const capability = capabilities.capabilities.find(item => item.id === "pc.repair.restart_service")!;
  const denied = await adapter.execute({ profile, capability, request: request(profile, { serviceName: "sshd" }, capability.id, { serviceName: "sshd", state: "running" }) });
  assert.equal(denied.status, "rejected");
  assert.equal(denied.errorCode, "permission_denied");
  const missing = await adapter.execute({ profile, capability, request: request(profile, { serviceName: "demo-service" }, capability.id) });
  assert.equal(missing.status, "rejected");
  assert.equal(missing.errorCode, "invalid_request");
  assert.deepEqual(calls, ["describe"]);
});

test("PC adapter classifies executor errors without exposing secret text", async () => {
  const { adapter } = fixture();
  const failing: PcTargetExecutor = {
    ...fixture().executor,
    async readNetwork() {
      throw new PcTargetExecutorError("permission_denied", "token=super-secret should never be returned");
    },
  };
  const failingAdapter = new PcAdapter({ executor: failing, now: () => now });
  const profile = await failingAdapter.discover({ connectionRef: "local://lab-pc", ownerId: "pc-owner" });
  const capabilities = await failingAdapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const action = await failingAdapter.execute({
    profile,
    capability: capabilities.capabilities.find(item => item.id === "pc.observe.network")!,
    request: request(profile, {}, "pc.observe.network"),
  });
  assert.equal(action.status, "rejected");
  assert.equal(action.errorCode, "permission_denied");
  assert.equal(action.redactedDetails?.includes("super-secret"), false);
  assert.equal(action.redactedDetails?.includes("token="), false);
}
);

test("PC adapter rejects unsupported connection references before contacting the target", async () => {
  const { adapter } = fixture();
  await assert.rejects(
    () => adapter.discover({ connectionRef: "https://lab-pc", ownerId: "pc-owner" }),
    /connection reference/,
  );
});

test("PC restart is bound to the discovered host and reports a lost response as uncertain", async () => {
  const { adapter, executor, calls } = fixture();
  const profile = await adapter.discover({ connectionRef: "local://lab-pc", ownerId: "pc-owner" });
  const capability = adapter.manifest.capabilities.find(item => item.id === "pc.repair.restart_service")!;
  const req = request(profile, { serviceName: "demo-service" }, capability.id, { serviceName: "demo-service", state: "running" });
  const describe = executor.describe;
  executor.describe = async () => ({ ...await describe(), stableId: "replacement" });
  const changed = await adapter.execute({ profile, capability, request: req });
  assert.equal(changed.errorCode, "target_changed");
  assert.equal(calls.some(call => call.startsWith("restart")), false);
  executor.describe = describe;
  executor.restartService = async () => { throw new PcTargetExecutorError("timeout", "private restart details"); };
  const uncertain = await adapter.execute({ profile, capability, request: req });
  assert.equal(uncertain.status, "uncertain");
  assert.equal(uncertain.errorCode, "unknown_outcome");
  assert.doesNotMatch(uncertain.redactedDetails!, /private/);
  executor.restartService = async () => { throw new PcTargetExecutorError("permission_denied"); };
  assert.equal((await adapter.execute({ profile, capability, request: req })).status, "rejected");
});

test("PC verification requires the intended service, current target and same completed action", async () => {
  const { adapter, executor, calls } = fixture();
  const profile = await adapter.discover({ connectionRef: "local://lab-pc", ownerId: "pc-owner" });
  const capability = adapter.manifest.capabilities.find(item => item.id === "pc.repair.restart_service")!;
  const req = request(profile, { serviceName: "demo-service" }, capability.id, { serviceName: "demo-service", state: "running" });
  const action = await adapter.execute({ profile, capability, request: req });
  const verify = () => adapter.verify({ profile, capability, request: req, action });
  for (const state of ["unknown", "unavailable"]) {
    executor.readProcessService = async () => ({ serviceName: "demo-service", state });
    assert.equal((await verify()).status, "not_evaluable");
  }
  executor.readProcessService = async () => ({ serviceName: "unrelated", state: "running" });
  assert.equal((await verify()).status, "not_evaluable");
  executor.readProcessService = async () => ({ serviceName: "demo-service", state: "stopped" });
  assert.equal((await verify()).status, "failed");
  const describe = executor.describe;
  executor.describe = async () => ({ ...await describe(), osVersion: "changed" });
  assert.equal((await verify()).status, "not_evaluable");
  const count = calls.length;
  assert.equal((await adapter.verify({ profile, capability, request: req, action: { ...action, actionId: "other" } })).status, "not_evaluable");
  assert.equal(calls.length, count);
});

test("PC cancellation fences a late host description and bounds a non-cooperative restart", async () => {
  const { adapter, executor, calls } = fixture();
  const profile = await adapter.discover({ connectionRef: "local://lab-pc", ownerId: "pc-owner" });
  const capability = adapter.manifest.capabilities.find(item => item.id === "pc.repair.restart_service")!;
  const req = request(profile, { serviceName: "demo-service" }, capability.id, { serviceName: "demo-service", state: "running" });
  const describe = executor.describe.bind(executor);
  const oldHost = await describe();
  let finish!: (value: typeof oldHost) => void;
  executor.describe = () => new Promise(resolve => { finish = resolve; });
  const preflight = new AbortController();
  const waiting = adapter.execute({ profile, capability, request: req, signal: preflight.signal });
  preflight.abort();
  assert.equal((await waiting).status, "rejected");
  finish(oldHost);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.some(call => call.startsWith("restart:")), false);
  executor.describe = describe;
  let reportStart!: () => void;
  const started = new Promise<void>(resolve => { reportStart = resolve; });
  const signals: AbortSignal[] = [];
  executor.restartService = async ({ signal }) => {
    signals.push(signal!);
    reportStart();
    return new Promise(() => {});
  };
  const caller = new AbortController();
  const action = adapter.execute({ profile, capability, request: req, signal: caller.signal });
  await started;
  caller.abort();
  assert.equal((await action).status, "uncertain");
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, true);
});


test("address-only PCs may supply diagnostics but cannot restart a service", async () => {
  const { adapter, executor, calls } = fixture();
  const describe = executor.describe;
  executor.describe = async () => ({ ...await describe(), stableId: undefined });
  const profile = await adapter.discover({ connectionRef: "ssh://lab-pc", ownerId: "pc-owner" });
  const byId = (id: string) => adapter.manifest.capabilities.find(item => item.id === id)!;
  const inventory = await adapter.execute({ profile, capability: byId("pc.observe.inventory"), request: request(profile, {}) });
  assert.equal(inventory.status, "completed");
  const capability = byId("pc.repair.restart_service");
  const req = request(profile, { serviceName: "demo-service" }, capability.id, { serviceName: "demo-service", state: "running" });
  assert.equal((await adapter.execute({ profile, capability, request: req })).errorCode, "target_changed");
  assert.equal(calls.some(call => call.startsWith("restart:")), false);
});
