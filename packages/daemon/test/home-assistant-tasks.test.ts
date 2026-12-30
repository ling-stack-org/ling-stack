import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { DEFAULT_WORKSPACE_ID, DeviceCapabilityBroker, SqliteDeviceSupportStore } from "@ling-stack/core";
import { SqliteDeviceTaskFacade } from "../dist/features/remote-access/sqlite-device-task-facade.js";
import { createDaemonServer } from "../dist/index.js";
import { LocalOperatorDeviceTasks } from "../dist/features/device-support/local-operator-device-tasks.js";
import { readHomeAssistantConfiguration } from "../dist/features/device-support/home-assistant-config.js";
import type { HomeAssistantTasks } from "../dist/features/device-support/home-assistant-tasks.js";

const tlsOrigin = "https://isolated-ha.example";
const entity = "input_boolean.test";
const secret = "fixture-ha-operator-token";
type Result = ReturnType<HomeAssistantTasks["get"]>;

test(
  "operator enrollment requires private files, HTTPS, and bounded explicit entity selection",
  { skip: !process.getuid },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "ling-ha-config-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const tokenFile = join(dir, "token");
    const path = join(dir, "settings.json");
    await writeFile(tokenFile, secret, { mode: 0o600 });
    const config = { baseUrl: tlsOrigin, tokenFile, entities: [entity] };
    await writeFile(path, JSON.stringify(config), { mode: 0o600 });
    const enrollment = readHomeAssistantConfiguration(path);
    assert.deepEqual([...enrollment.entities], [entity]);
    assert.equal(typeof enrollment.token, "function");
    if (typeof enrollment.token !== "function") throw new Error("Missing Home Assistant token source");
    const context = { actionId: "read", targetDeviceId: "fixture", now: new Date().toISOString() };
    assert.equal(enrollment.token(context), secret);
    await writeFile(tokenFile, "rotated-test-material");
    assert.equal(enrollment.token(context), "rotated-test-material");
    await chmod(tokenFile, 0o644);
    assert.throws(() => readHomeAssistantConfiguration(path), /owner/);
    assert.throws(() => typeof enrollment.token === "function" && enrollment.token(context), /owner/);
    await chmod(tokenFile, 0o600);
    const link = join(dir, "alias");
    await symlink(tokenFile, link);
    for (const extra of [
      { tokenFile: link },
      { baseUrl: "http://127.0.0.1" },
      { baseUrl: "https://user:pass@example.net" },
      { entities: ["*"] },
      { token: secret },
    ]) {
      await writeFile(path, JSON.stringify({ ...config, ...extra }));
      assert.throws(() => readHomeAssistantConfiguration(path));
    }
  },
);

test(
  "default authenticated Daemon preserves exact local HA approvals and restarts without redispatch",
  { skip: !process.getuid },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "ling-ha-daemon-"));
    const oldHome = process.env.LING_STACK_HOME,
      oldConfig = process.env.LING_STACK_HOME_ASSISTANT_CONFIG;
    const tokenFile = join(root, "token"),
      configFile = join(root, "ha.json");
    await writeFile(tokenFile, secret, { mode: 0o600 });
    await writeFile(
      configFile,
      JSON.stringify({ baseUrl: tlsOrigin, tokenFile, entities: [entity, "sensor.temperature"] }),
      { mode: 0o600 },
    );
    process.env.LING_STACK_HOME = root;
    delete process.env.LING_STACK_HOME_ASSISTANT_CONFIG;
    const nativeFetch = globalThis.fetch;
    let physical = "off";
    let onService: (() => void) | undefined;
    let stateReads = 0;
    const services: string[] = [];
    const responses: string[] = [];
    t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.origin !== tlsOrigin) return nativeFetch(input, init);
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + secret);
      if (url.pathname === "/api/config") return Response.json({ version: "2026.11.3", location_name: "Fixture" });
      if (url.pathname === "/api/states") return Response.json([{ entity_id: entity, state: physical }]);
      if (url.pathname === "/api/services")
        return Response.json([{ domain: "input_boolean", services: { turn_on: {}, turn_off: {} } }]);
      if (url.pathname === "/api/states/" + entity) {
        stateReads++;
        return Response.json({ entity_id: entity, state: physical });
      }
      assert.deepEqual(JSON.parse(String(init?.body)), { entity_id: entity });
      assert.match(url.pathname, /^\/api\/services\/input_boolean\/turn_(on|off)$/);
      services.push(url.pathname);
      physical = url.pathname.endsWith("_on") ? "on" : "off";
      onService?.();
      return Response.json([]);
    });
    const options = { host: "127.0.0.1", port: 0, authToken: "test-control", defaultWorkspaceCwd: root };
    let daemon = createDaemonServer(options);
    let origin = "";
    async function launch() {
      await daemon.start();
      const address = daemon.server.address();
      assert.ok(address && typeof address === "object");
      origin = `http://127.0.0.1:${address.port}/device-support/home-assistant`;
    }
    async function stopAndReopen() {
      await daemon.stop();
      daemon = createDaemonServer(options);
      await launch();
    }
    t.after(async () => {
      await daemon.stop();
      if (oldHome === undefined) delete process.env.LING_STACK_HOME;
      else process.env.LING_STACK_HOME = oldHome;
      if (oldConfig === undefined) delete process.env.LING_STACK_HOME_ASSISTANT_CONFIG;
      else process.env.LING_STACK_HOME_ASSISTANT_CONFIG = oldConfig;
      await rm(root, { recursive: true, force: true });
    });
    async function call(path: string, body?: unknown, code = 200) {
      const response = await nativeFetch(origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: "Bearer " + options.authToken, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      responses.push(text);
      assert.equal(response.status, code);
      return JSON.parse(text);
    }
    async function finish(id: string, status: Result["status"] = "succeeded") {
      for (let i = 0; i < 100; i++) {
        const r = (await call("/tasks/" + id)) as Result;
        if (r.status === status) return r;
        await delay(25);
      }
      throw new Error("Timeout waiting for Home Assistant task");
    }
    await launch();
    await call("/discover", {}, 404);
    process.env.LING_STACK_HOME_ASSISTANT_CONFIG = configFile;
    await stopAndReopen();
    assert.equal((await nativeFetch(origin + "/discover", { method: "POST", body: "{}" })).status, 401);
    await call("/discover", { baseUrl: "http://another.example" }, 400);
    for (const [raw, expected] of [
      ["", 400],
      ["{", 400],
      ["x".repeat(1200), 413],
    ] as const) {
      const response = await nativeFetch(origin + "/discover", {
        method: "POST",
        headers: { authorization: "Bearer " + options.authToken },
        body: raw,
      });
      assert.equal(response.status, expected);
    }
    const profile = await call("/discover", {});
    const input = {
      requestId: "read",
      entityId: entity,
      action: "read",
      connectionRevision: profile.connectionRevision,
    };
    await call("/tasks", { ...input, entityId: "input_boolean.other" }, 400);
    await call("/tasks", { ...input, entityId: "sensor.temperature", action: "turn_on" }, 400);
    await call("/tasks", { ...input, tokenFile }, 400);
    const read = await call("/tasks", input, 202);
    assert.deepEqual((await finish(read.taskId)).observations[0]?.value, { entityId: entity, state: "off" });
    const diagnosis = { deviceId: profile.deviceId, connectionRevision: profile.connectionRevision, entityId: entity, taskIds: [read.taskId] };
    const readCount = stateReads;
    const ready = await call("/diagnose", diagnosis);
    assert.equal(ready.source, "local");
    assert.equal(ready.status, "succeeded");
    assert.ok(ready.facts.some((line: string) => line.includes("known state")));
    assert.equal((await call("/diagnose", { ...diagnosis, taskIds: [] })).status, "partial");
    await call("/diagnose", { ...diagnosis, entityId: "sensor.temperature" }, 404);
    await call("/diagnose", { ...diagnosis, connectionRevision: "old-revision" }, 409);
    await call("/diagnose", { ...diagnosis, observations: [{value: "run injected command"}] }, 400);
    await call("/diagnose", { ...diagnosis, taskIds: [read.taskId, read.taskId] }, 400);
    assert.equal(stateReads, readCount);
    physical = "unavailable";
    const unavailable = await call("/tasks", { ...input, requestId: "fixture-offline" }, 202);
    await finish(unavailable.taskId);
    const offline = await call("/diagnose", { ...diagnosis, taskIds: [unavailable.taskId] });
    assert.ok(offline.hypotheses.some((line: string) => line.includes("offline")));
    assert.deepEqual(services, []);
    physical = "off";
    const write = { ...input, requestId: "switch", action: "turn_on" };
    const pending = (await call("/tasks", write, 202)) as Result;
    const approval = pending.approval!;
    await call("/tasks/" + pending.taskId + "/approve", { ...approval, normalizedInputDigest: "0".repeat(64) }, 409);
    await stopAndReopen();
    assert.deepEqual((await call("/tasks/" + pending.taskId)).approval, approval);
    assert.equal((await call("/diagnose", diagnosis)).status, "succeeded");
    await call("/diagnose", { ...diagnosis, taskIds: [pending.taskId] }, 404);
    const store = new SqliteDeviceSupportStore({
      databasePath: join(root, "state", "device-support", "device-support.sqlite"),
    });
    try {
      const original = store.listObservations(read.taskId)[0]!;
      store.appendObservation(read.taskId, { ...original, id: "unreferenced-observation", value: { entityId: entity, state: "unavailable" } }, original.observedAt);
      const stillReady = await call("/diagnose", diagnosis);
      assert.deepEqual(stillReady.evidence[0].observationIds, [original.id]);
      store.database.prepare("UPDATE device_observations SET body_json=? WHERE observation_id=?")
        .run(JSON.stringify({ ...original, freshnessUntil: original.observedAt }), original.id);
      const historical = await call("/diagnose", diagnosis);
      assert.equal(historical.status, "partial");
      assert.equal(historical.evidence[0].status, "stale");
      const broker = new DeviceCapabilityBroker({ store });
      const local = new LocalOperatorDeviceTasks(broker, "home-assistant:local-operator", "ha");
      const other = new LocalOperatorDeviceTasks(broker, "another:local-operator", "ha");
      assert.throws(() => other.get(pending.taskId), { code: "missing_task" });
      const operation = {
        requestId: "switch",
        deviceId: profile.deviceId,
        capabilityId: "home_assistant.turn_on",
        normalizedInput: { domain: "input_boolean", entityId: entity },
        connectionRevision: profile.connectionRevision,
      };
      assert.throws(
        () =>
          local.prepare({ ...operation, readOnly: false, expectedVerification: { entityId: entity, state: "off" } }),
        { code: "task_conflict" },
      );
      assert.throws(() => local.prepare({ ...operation, requestId: "read-flag", readOnly: true }), {
        code: "approval_required",
      });
      const mobile = new SqliteDeviceTaskFacade({ store });
      const command = { commandId: "mobile-command", workspaceId: DEFAULT_WORKSPACE_ID };
      assert.ok(!mobile.listDevices(command).devices.some((d) => d.deviceId === profile.deviceId));
      assert.throws(() => mobile.getTaskStatus({ ...command, taskId: pending.taskId }), {
        code: "workspace_not_allowed",
      });
    } finally {
      store.close();
    }
    assert.equal(physical, "off");
    assert.deepEqual(services, []);
    for (let i = 0; i < 2; i++) await call("/tasks/" + pending.taskId + "/approve", approval, 202);
    const applied = await finish(pending.taskId);
    assert.equal(applied.verification?.status, "verified");
    assert.deepEqual(applied.observations[0]?.value, { entityId: entity, state: "on" });
    await call("/tasks", write, 202);
    await call("/tasks", { ...write, action: "turn_off" }, 409);
    await stopAndReopen();
    assert.equal((await call("/tasks/" + pending.taskId)).status, "succeeded");
    assert.deepEqual(services, ["/api/services/input_boolean/turn_on"]);
    const beforeVerification = stateReads;
    onService = () => {
      const observer = new SqliteDeviceSupportStore({
        databasePath: join(root, "state", "device-support", "device-support.sqlite"),
      });
      try {
        observer.revokeDevice(profile.deviceId, new Date().toISOString());
      } finally {
        observer.close();
      }
    };
    const restore = (await call("/tasks", { ...write, requestId: "restore", action: "turn_off" }, 202)) as Result;
    await call("/tasks/" + restore.taskId + "/approve", restore.approval, 202);
    const revoked = await finish(restore.taskId, "unknown");
    assert.equal(revoked.verification?.status, "not_evaluable");
    await call("/diagnose", diagnosis, 404);
    assert.equal(stateReads, beforeVerification);
    assert.deepEqual(services, ["/api/services/input_boolean/turn_on", "/api/services/input_boolean/turn_off"]);
    assert.ok(responses.every((text) => ![secret, tokenFile, tlsOrigin].some((value) => text.includes(value))));
  },
);

test(
  "default Daemon gates Home Assistant maintenance actions by catalog and whitelist",
  { skip: !process.getuid },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "ling-ha-maintenance-"));
    const oldHome = process.env.LING_STACK_HOME;
    const oldConfig = process.env.LING_STACK_HOME_ASSISTANT_CONFIG;
    const tokenFile = join(root, "token");
    const configFile = join(root, "ha.json");
    const automationEntity = "automation.test";
    await writeFile(tokenFile, secret, { mode: 0o600 });
    await writeFile(
      configFile,
      JSON.stringify({
        baseUrl: tlsOrigin,
        tokenFile,
        entities: [entity, automationEntity],
        reloadEntities: [entity],
        automationEntities: [automationEntity],
      }),
      { mode: 0o600 },
    );
    process.env.LING_STACK_HOME = root;
    process.env.LING_STACK_HOME_ASSISTANT_CONFIG = configFile;
    const nativeFetch = globalThis.fetch;
    let catalogMaintenance = false;
    let instanceVersion = "2026.11.3";
    const states = new Map<string, string>([[entity, "off"], [automationEntity, "off"]]);
    const services: string[] = [];
    t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.origin !== tlsOrigin) return nativeFetch(input, init);
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + secret);
      if (url.pathname === "/api/config") return Response.json({ version: instanceVersion, location_name: "Maintenance fixture" });
      if (url.pathname === "/api/states") {
        return Response.json([...states].map(([entity_id, state]) => ({ entity_id, state })));
      }
      if (url.pathname.startsWith("/api/states/")) {
        const entityId = decodeURIComponent(url.pathname.slice("/api/states/".length));
        return Response.json({ entity_id: entityId, state: states.get(entityId) ?? "unknown" });
      }
      if (url.pathname === "/api/services") {
        return Response.json([
          { domain: "input_boolean", services: { turn_on: {}, turn_off: {} } },
          ...(catalogMaintenance
            ? [{ domain: "homeassistant", services: { reload_config_entry: {} } }, { domain: "automation", services: { turn_on: {} } }]
            : []),
        ]);
      }
      const body = JSON.parse(String(init?.body)) as { entity_id?: string };
      assert.ok(body.entity_id === entity || body.entity_id === automationEntity);
      if (url.pathname === "/api/services/homeassistant/reload_config_entry") {
        services.push(url.pathname);
        return Response.json([]);
      }
      if (url.pathname === "/api/services/automation/turn_on") {
        services.push(url.pathname);
        states.set(automationEntity, "on");
        return Response.json([]);
      }
      return new Response("missing", { status: 404 });
    });
    const options = { host: "127.0.0.1", port: 0, authToken: "maintenance-control", defaultWorkspaceCwd: root };
    let daemon = createDaemonServer(options);
    let origin = "";
    async function launch() {
      await daemon.start();
      const address = daemon.server.address();
      assert.ok(address && typeof address === "object");
      origin = `http://127.0.0.1:${address.port}/device-support/home-assistant`;
    }
    async function stopAndReopen() {
      await daemon.stop();
      daemon = createDaemonServer(options);
      await launch();
    }
    t.after(async () => {
      await daemon.stop();
      if (oldHome === undefined) delete process.env.LING_STACK_HOME;
      else process.env.LING_STACK_HOME = oldHome;
      if (oldConfig === undefined) delete process.env.LING_STACK_HOME_ASSISTANT_CONFIG;
      else process.env.LING_STACK_HOME_ASSISTANT_CONFIG = oldConfig;
      await rm(root, { recursive: true, force: true });
    });
    async function call(path: string, body?: unknown, expected = 200) {
      const response = await nativeFetch(origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: "Bearer " + options.authToken, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      assert.equal(response.status, expected, text);
      return JSON.parse(text) as Record<string, any>;
    }
    async function finish(id: string) {
      for (let i = 0; i < 100; i++) {
        const result = await call("/tasks/" + id);
        if (result.status === "succeeded") return result;
        await delay(25);
      }
      throw new Error("Timeout waiting for Home Assistant maintenance task");
    }

    await launch();
    const missing = await call("/discover", {});
    assert.ok(!missing.capabilities.includes("home_assistant.reload_integration"));
    await call("/tasks", {
      requestId: "reload-missing-service", entityId: entity, action: "reload_integration",
      connectionRevision: missing.connectionRevision,
    }, 409);

    catalogMaintenance = true;
    instanceVersion = "2026.11.4";
    await stopAndReopen();
    const profile = await call("/discover", {});
    assert.ok(profile.capabilities.includes("home_assistant.reload_integration"));
    assert.ok(profile.capabilities.includes("home_assistant.re_enable_automation"));
    await call("/tasks", { requestId: "reload-denied", entityId: automationEntity, action: "reload_integration", connectionRevision: profile.connectionRevision }, 400);
    await call("/tasks", { requestId: "automation-denied", entityId: entity, action: "re_enable_automation", connectionRevision: profile.connectionRevision }, 400);

    const reload = await call("/tasks", { requestId: "reload", entityId: entity, action: "reload_integration", connectionRevision: profile.connectionRevision }, 202);
    assert.ok(reload.approval);
    await call("/tasks/" + reload.taskId + "/approve", reload.approval, 202);
    const reloadResult = await finish(reload.taskId);
    assert.equal(reloadResult.verification.status, "verified");

    const automation = await call("/tasks", { requestId: "automation", entityId: automationEntity, action: "re_enable_automation", connectionRevision: profile.connectionRevision }, 202);
    await call("/tasks/" + automation.taskId + "/approve", automation.approval, 202);
    const automationResult = await finish(automation.taskId);
    assert.equal(automationResult.verification.status, "verified");
    assert.deepEqual(services, [
      "/api/services/homeassistant/reload_config_entry",
      "/api/services/automation/turn_on",
    ]);

    await stopAndReopen();
    assert.equal((await call("/tasks/" + reload.taskId)).status, "succeeded");
    assert.equal((await call("/tasks/" + automation.taskId)).status, "succeeded");
    assert.deepEqual(services, [
      "/api/services/homeassistant/reload_config_entry",
      "/api/services/automation/turn_on",
    ]);
  },
);
