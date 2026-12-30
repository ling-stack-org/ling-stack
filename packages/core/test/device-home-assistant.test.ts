import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import type { DeviceActionRequestV1 } from "@ling-stack/contracts";
import { HomeAssistantAdapter, HomeAssistantAdapterError, type HomeAssistantAdapterOptions } from "../dist/device-home-assistant.js";

const now = "2026-11-28T12:00:00.000Z";

function fixture(options: Partial<Pick<HomeAssistantAdapterOptions, "authorizeRequest" | "token">> & { readonly includeMaintenance?: boolean } = {}) {
  const states = new Map([["light.kitchen", "off"], ["automation.bench", "off"]]);
  const instance = { location_name: "Lab", version: "2026.11.2" };
  const readback = { entityId: "light.kitchen" };
  const requests: Array<{ path: string; method: string; body?: string }> = [];
  const fetcher = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : undefined;
    assert.ok(init?.signal instanceof AbortSignal);
    requests.push({ path: url.pathname, method, body });
    if (url.pathname === "/api/config") return json(instance);
    if (url.pathname === "/api/states") return json([...states].map(([entity_id, state]) => ({ entity_id, state })));
    if (url.pathname === "/api/states/light.kitchen") return json({ entity_id: readback.entityId, state: states.get("light.kitchen") });
    if (url.pathname === "/api/states/automation.bench") return json({ entity_id: "automation.bench", state: states.get("automation.bench") });
    if (url.pathname === "/api/services") return json([
      { domain: "light", services: { turn_on: {}, turn_off: {} } },
      ...(options.includeMaintenance ? [{ domain: "homeassistant", services: { reload_config_entry: {} } }, { domain: "automation", services: { turn_on: {} } }] : []),
    ]);
    if (url.pathname === "/api/services/light/turn_on") {
      states.set("light.kitchen", "on");
      return json([{ entity_id: "light.kitchen", state: "on" }]);
    }
    if (url.pathname === "/api/services/light/turn_off") {
      states.set("light.kitchen", "off");
      return json([{ entity_id: "light.kitchen", state: "off" }]);
    }
    if (url.pathname === "/api/services/homeassistant/reload_config_entry" || url.pathname === "/api/services/automation/turn_on") {
      const entityId = JSON.parse(body ?? "{}").entity_id as string;
      if (url.pathname.endsWith("automation/turn_on")) states.set(entityId, "on");
      return json([]);
    }
    return new Response("missing", { status: 404 });
  };
  const adapter = new HomeAssistantAdapter({
    baseUrl: "https://ha.test/",
    token: "secret-token",
    ...options,
    fetch: fetcher,
    now: () => now,
  });
  return { adapter, requests, instance, states, readback };
}

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
}

test("Home Assistant adapter discovers a profile and catalog capabilities", async () => {
  const { adapter, requests } = fixture();
  const profile = await adapter.discover({ connectionRef: "https://ha.test", ownerId: "workspace-1" });
  assert.equal(profile.device.kind, "home_assistant");
  assert.equal(profile.device.displayName, "Lab");
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  assert.deepEqual(snapshot.capabilities.map(capability => capability.id), [
    "home_assistant.read_state",
    "home_assistant.turn_on",
    "home_assistant.turn_off",
  ]);
  assert.deepEqual(requests.map(request => request.path), ["/api/config", "/api/config", "/api/states", "/api/services"]);
});

test("Home Assistant exposes explicitly catalogued reload and automation maintenance actions", async () => {
  const { adapter, requests } = fixture({ includeMaintenance: true });
  const profile = await adapter.discover({ connectionRef: "https://ha.test", ownerId: "workspace-1" });
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const reload = snapshot.capabilities.find(item => item.id === "home_assistant.reload_integration");
  const automation = snapshot.capabilities.find(item => item.id === "home_assistant.re_enable_automation");
  assert.ok(reload);
  assert.ok(automation);
  const reloadRequest: DeviceActionRequestV1 = {
    actionId: "reload-1", taskId: "maintenance-1", targetDeviceId: profile.device.id,
    capabilityId: reload.id, capabilitySchemaVersion: reload.schemaVersion, capabilitySnapshotId: snapshot.snapshotId,
    normalizedInput: { entityId: "light.kitchen" }, idempotencyKey: "reload-1", expectedVerification: { entityId: "light.kitchen", state: "available" },
  };
  const reloadAction = await adapter.execute({ profile, capability: reload, request: reloadRequest });
  assert.equal(reloadAction.status, "completed");
  assert.equal((await adapter.verify({ profile, capability: reload, request: reloadRequest, action: reloadAction })).status, "verified");
  const automationRequest: DeviceActionRequestV1 = {
    ...reloadRequest, actionId: "automation-1", capabilityId: automation.id, capabilitySnapshotId: snapshot.snapshotId,
    normalizedInput: { entityId: "automation.bench" }, idempotencyKey: "automation-1", expectedVerification: { entityId: "automation.bench", state: "on" },
  };
  const automationAction = await adapter.execute({ profile, capability: automation, request: automationRequest });
  assert.equal(automationAction.status, "completed");
  assert.equal((await adapter.verify({ profile, capability: automation, request: automationRequest, action: automationAction })).status, "verified");
  assert.deepEqual(requests.filter(request => request.method === "POST").map(request => request.path), [
    "/api/services/homeassistant/reload_config_entry", "/api/services/automation/turn_on",
  ]);
});

test("Home Assistant service actions require readback verification", async () => {
  const { adapter, requests } = fixture();
  const profile = await adapter.discover({ connectionRef: "https://ha.test", ownerId: "workspace-1" });
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const capability = snapshot.capabilities.find(item => item.id === "home_assistant.turn_on");
  assert.ok(capability);
  const request: DeviceActionRequestV1 = {
    actionId: "action-1",
    taskId: "task-1",
    targetDeviceId: profile.device.id,
    capabilityId: capability.id,
    capabilitySchemaVersion: capability.schemaVersion,
    capabilitySnapshotId: snapshot.snapshotId,
    normalizedInput: { domain: "light", entityId: "light.kitchen" },
    idempotencyKey: "task-1:action-1",
    expectedVerification: { entityId: "light.kitchen", state: "on" },
  };
  const action = await adapter.execute({ profile, capability, request });
  assert.equal(action.status, "completed");
  const verification = await adapter.verify({ profile, capability, request, action });
  assert.equal(verification.status, "verified");
  assert.deepEqual(requests.slice(-3).map(r => r.path), ["/api/services/light/turn_on", "/api/config", "/api/states/light.kitchen"]);
});

test("Home Assistant does not verify a rejected or uncertain action even when current state matches", async () => {
  const { adapter, requests } = fixture();
  const profile = await adapter.discover({ connectionRef: "https://ha.test", ownerId: "workspace-1" });
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const capability = snapshot.capabilities.find(item => item.id === "home_assistant.turn_on")!;
  const request: DeviceActionRequestV1 = {
    actionId: "non-completed-action",
    taskId: "task-non-completed",
    targetDeviceId: profile.device.id,
    capabilityId: capability.id,
    capabilitySchemaVersion: capability.schemaVersion,
    capabilitySnapshotId: snapshot.snapshotId,
    normalizedInput: { domain: "light", entityId: "light.kitchen" },
    idempotencyKey: "task-non-completed",
    expectedVerification: { entityId: "light.kitchen", state: "on" },
  };
  const before = requests.length;
  for (const status of ["rejected", "uncertain"] as const) {
    const result = await adapter.verify({
      profile,
      capability,
      request,
      action: { actionId: request.actionId, status, startedAt: "2026-12-28T10:00:00.000Z", finishedAt: "2026-12-28T10:00:01.000Z", observationIds: [], ...(status === "rejected" ? { errorCode: "permission_denied" as const } : { errorCode: "unknown_outcome" as const }) },
    });
    assert.equal(result.status, "not_evaluable");
  }
  assert.equal(requests.length, before);
});

test("Home Assistant binds the reviewed endpoint, entity, service state and current instance revision", async () => {
  const { adapter, requests, instance, states, readback } = fixture();
  await assert.rejects(adapter.discover({ connectionRef: "https://another.test", ownerId: "workspace-1" }), { code: "target_changed" });
  assert.equal(requests.length, 0);
  const profile = await adapter.discover({ connectionRef: "https://ha.test/", ownerId: "workspace-1" });
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: "c1" });
  const capability = snapshot.capabilities.find(c => c.id === "home_assistant.turn_on")!;
  const base = {
    taskId: "ha", actionId: "on", targetDeviceId: profile.device.id, capabilityId: capability.id,
    capabilitySchemaVersion: capability.schemaVersion, capabilitySnapshotId: snapshot.snapshotId, idempotencyKey: "on",
    normalizedInput: { domain: "light", entityId: "light.kitchen" },
    expectedVerification: { entityId: "light.kitchen", state: "on" },
  };
  const send = (request: DeviceActionRequestV1) => adapter.execute({ profile, capability, request });
  for (const expectedVerification of [
    { entityId: "light.hall", state: "on" },
    { entityId: "light.kitchen", state: "off" },
    { entityId: "light.kitchen", state: "unavailable" },
  ]) {
    assert.equal((await send({ ...base, expectedVerification })).status, "rejected");
  }
  assert.equal((await send({ ...base, targetDeviceId: "another-controller" })).errorCode, "target_changed");
  instance.location_name = "Replacement";
  await assert.rejects(adapter.getCapabilities({ profile, connectionRevision: "c1" }), { code: "target_changed" });
  assert.equal((await send(base)).errorCode, "target_changed");
  assert.equal(requests.filter(r => r.method === "POST").length, 0);
  instance.location_name = "Lab";
  const action = await send(base);
  assert.equal(action.status, "completed");
  const verify = () => adapter.verify({ profile, capability, request: base, action });
  readback.entityId = "light.hall";
  assert.equal((await verify()).status, "not_evaluable");
  readback.entityId = "light.kitchen";
  states.set("light.kitchen", "unavailable");
  assert.equal((await verify()).status, "not_evaluable");
  states.set("light.kitchen", "off");
  assert.equal((await verify()).status, "failed");
  instance.version = "2026.12.1";
  assert.equal((await verify()).status, "not_evaluable");
  assert.equal(requests.filter(r => r.method === "POST").length, 1);
});

test("Home Assistant adapter refuses URL credentials and unsupported service domains", async () => {
  assert.throws(
    () => new HomeAssistantAdapter({ baseUrl: "https://user:pass@ha.test", token: "token" }),
    /without URL credentials/,
  );
  const { adapter } = fixture();
  const profile = await adapter.discover({ connectionRef: "https://ha.test", ownerId: "workspace-1" });
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: "connection-1" });
  const capability = snapshot.capabilities.find(item => item.id === "home_assistant.turn_on");
  assert.ok(capability);
  const action = await adapter.execute({
    profile,
    capability,
    request: {
      actionId: "action-2",
      taskId: "task-2",
      targetDeviceId: profile.device.id,
      capabilityId: capability.id,
      capabilitySchemaVersion: capability.schemaVersion,
      capabilitySnapshotId: snapshot.snapshotId,
      normalizedInput: { domain: "shell", entityId: "light.kitchen" },
      idempotencyKey: "task-2:action-2",
    },
  });
  assert.equal(action.status, "rejected");
  assert.equal(action.errorCode, "permission_denied");
});

test("a submitted Home Assistant service with a lost or ambiguous HTTP reply has an unknown outcome", async t => {
  let submitted = 0;
  let fault: "disconnect" | "internal_error" | "service_validation" | "denied" = "disconnect";
  const server = createServer((req, res) => {
    if (req.url === "/api/config") { res.end(JSON.stringify({ version: "2026.11.3", location_name: "Test" })); return; }
    if (req.url === "/api/states") { res.end(JSON.stringify([{ entity_id: "switch.bench", state: "off" }])); return; }
    if (req.url === "/api/services") { res.end(JSON.stringify([{ domain: "switch", services: { turn_on: {} } }])); return; }
    assert.equal(req.url, "/api/services/switch/turn_on");
    assert.equal(req.method, "POST");
    req.resume();
    req.on("end", () => {
      submitted++;
      if (fault === "disconnect") res.destroy();
      else { res.writeHead({ denied: 403, service_validation: 400, internal_error: 500 }[fault]); res.end(); }
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const adapter = new HomeAssistantAdapter({ baseUrl, token: "isolated-test-token" });
  const profile = await adapter.discover({ connectionRef: baseUrl, ownerId: "pc" });
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: profile.profileRevision });
  const capability = snapshot.capabilities.find(c => c.id === "home_assistant.turn_on")!;
  for (const mode of ["disconnect", "internal_error", "service_validation", "denied"] as const) {
    fault = mode;
    const action = await adapter.execute({ profile, capability, request: {
      taskId: mode, actionId: mode, targetDeviceId: profile.device.id, capabilityId: capability.id,
      capabilitySchemaVersion: capability.schemaVersion, capabilitySnapshotId: snapshot.snapshotId, idempotencyKey: mode,
      normalizedInput: { domain: "switch", entityId: "switch.bench" },
    } });
    assert.equal(action.status, mode === "denied" ? "rejected" : "uncertain");
    assert.equal(action.errorCode, mode === "denied" ? "permission_denied" : "unknown_outcome");
  }
  assert.equal(submitted, 4);
});

test("executor checks live approval before reading credentials and rechecks after fetching the instance revision", async () => {
  const contexts: string[] = [];
  let permitted = true;
  let revokeDuringMetadata = false;
  const { adapter, requests } = fixture({
    token: ({ actionId }) => {
      contexts.push(actionId);
      if (revokeDuringMetadata) permitted = false;
      return "fixture-credential";
    },
    authorizeRequest: () => { if (!permitted) throw new HomeAssistantAdapterError("permission_denied", "action revoked"); },
  });
  const profile = await adapter.discover({ connectionRef: "https://ha.test", ownerId: "pc" });
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: "c1" });
  const capability = snapshot.capabilities.find(c => c.id === "home_assistant.turn_on")!;
  const request = { taskId: "guarded", actionId: "guarded-action", targetDeviceId: profile.device.id, capabilityId: capability.id,
    capabilitySchemaVersion: capability.schemaVersion, capabilitySnapshotId: snapshot.snapshotId, idempotencyKey: "guarded",
    normalizedInput: { domain: "light", entityId: "light.kitchen" } };
  const initial = requests.length;
  permitted = false;
  assert.equal((await adapter.execute({ profile, capability, request })).errorCode, "permission_denied");
  assert.equal(requests.length, initial);
  assert.equal(contexts.includes(request.actionId), false);
  permitted = true;
  revokeDuringMetadata = true;
  assert.equal((await adapter.execute({ profile, capability, request })).errorCode, "permission_denied");
  assert.deepEqual(requests.slice(initial).map(r => r.path), ["/api/config"]);
  assert.deepEqual(contexts.filter(id => id === request.actionId), [request.actionId]);
});
