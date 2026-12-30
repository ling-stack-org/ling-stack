import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { createSocket } from "node:dgram";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type {
  DeveloperDeviceExecutorLeaseV1,
  DeveloperDeviceSessionV1,
  DeveloperJobRecordV1,
  HardwareProtocolCaptureV1,
  HardwareProtocolUdpReplayV1,
} from "@ling-stack/contracts";
import { DEVELOPER_ANDROID_ADB_EXECUTABLE, DeveloperDeviceSessionManager, SqliteDeveloperDeviceSessionStore,
  encodeModbusTcpRequest, parseModbusTcpFrame } from "@ling-stack/core";
import { ModbusTcpRuntime } from "../dist/features/device-support/modbus-tcp-runtime.js";
import { createDaemonServer, createDeveloperSessionNativeExecutors, type DeveloperSessionNativeTools } from "../dist/index.js";

const owner = { ownerId: "mobile-1", workspaceId: "workspace-1" };
const target = {
  deviceId: "head-unit-1",
  kind: "head_unit" as const,
  connectionRevision: "connection-1",
  profileRevision: "profile-1",
  authorizationRevision: "authorization-1",
  transports: ["adb"] as const,
};

function readExecutorMessage(child: ChildProcess, expectedType: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.removeListener("message", onMessage);
      reject(new Error(`Timed out waiting for executor message: ${expectedType}`));
    }, 2_000);
    const onMessage = (message: unknown): void => {
      if (!message || typeof message !== "object" || Array.isArray(message)
        || (message as { type?: unknown }).type !== expectedType) return;
      clearTimeout(timeout);
      child.removeListener("message", onMessage);
      resolve(message as Record<string, unknown>);
    };
    child.once("error", error => {
      clearTimeout(timeout);
      child.removeListener("message", onMessage);
      reject(error);
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      child.removeListener("message", onMessage);
      reject(new Error(`Executor exited before ${expectedType}: ${code ?? signal}`));
    });
    child.on("message", onMessage);
  });
}

async function stopExecutor(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  const exited = new Promise<void>(resolve => child.once("exit", () => resolve()));
  child.kill();
  await Promise.race([exited, new Promise<void>(resolve => setTimeout(resolve, 2_000))]);
}

function spawnExecutor(nonce: string): ChildProcess {
  return spawn(process.execPath, ["-e", [
    "const nonce = process.env.LING_TEST_EXECUTOR_NONCE;",
    "process.send?.({ type: 'ready', nonce });",
    "process.on('message', message => { if (message?.type === 'prove') process.send?.({ type: 'proof', nonce }); });",
    "setInterval(() => {}, 1_000);",
  ].join(" ")], {
    env: { ...process.env, LING_TEST_EXECUTOR_NONCE: nonce },
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
}

test("daemon developer-session routes persist the typed job lifecycle and enforce owner scope", async t => {
  const manager = new DeveloperDeviceSessionManager();
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, { developerDeviceSessionManager: manager });
  t.after(async () => { await daemon.stop(); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/device-support/developer-sessions`;
  const scope = new URLSearchParams(owner);

  const created = await fetch(`${base}?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      sessionId: "session-1", ...owner, mode: "developer", target,
      effectiveCapabilities: ["adb:install"], tools: [], now: "2026-11-30T00:00:00.000Z",
    }),
  });
  assert.equal(created.status, 201);
  assert.equal((await created.json() as { session: { state: string } }).session.state, "created");

  const authorized = await fetch(`${base}/session-1/authorize?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ now: "2026-11-30T00:00:01.000Z" }),
  });
  assert.equal(authorized.status, 200);

  const started = await fetch(`${base}/session-1/jobs?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: "job-1", kind: "install", now: "2026-11-30T00:00:02.000Z" }),
  });
  assert.equal(started.status, 201);
  assert.equal((await started.json() as { job: { targetDeviceId: string } }).job.targetDeviceId, target.deviceId);

  const completed = await fetch(`${base}/jobs/job-1?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "complete", state: "succeeded", outputRefs: ["artifact:log-1"], now: "2026-11-30T00:00:03.000Z" }),
  });
  assert.equal(completed.status, 200);
  assert.equal((await completed.json() as { job: { state: string } }).job.state, "succeeded");

  const list = await fetch(`${base}?${scope}`);
  assert.equal(list.status, 200);
  assert.equal((await list.json() as { sessions: Array<{ sessionId: string; jobs: Array<{ state: string }> }> }).sessions[0]?.jobs[0]?.state, "succeeded");

  const foreign = await fetch(`${base}/session-1?ownerId=other&workspaceId=${owner.workspaceId}`);
  assert.equal(foreign.status, 403);
});

test("daemon developer-session routes dispatch only owner-scoped native executors", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-developer-native-route-"));
  t.after(async () => { await rm(root, { recursive: true, force: true }); });
  const artifactPath = join(root, "app.apk");
  await writeFile(artifactPath, "apk-fixture");
  const manager = new DeveloperDeviceSessionManager();
  let dispatched = false;
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, {
    developerDeviceSessionManager: manager,
    developerSessionNativeTools: {
      iosSimulator: { authorizeProject: async () => false, approveArtifact: async () => false },
    },
    developerSessionNativeExecutors: {
      androidAdb: async (selectedManager, project) => {
        dispatched = true;
        assert.equal(project.sessionId, "native-session");
        assert.equal(project.ownerId, owner.ownerId);
        assert.equal(project.workspaceId, owner.workspaceId);
        assert.equal(project.artifactPath, artifactPath);
        return selectedManager.get(project.sessionId);
      },
    },
  });
  t.after(async () => { await daemon.stop(); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/device-support/developer-sessions`;
  const scope = new URLSearchParams(owner);
  const sessionTarget = { ...target, kind: "android" as const };
  const created = await fetch(`${base}?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId: "native-session", ...owner, mode: "developer", target: sessionTarget,
      effectiveCapabilities: ["android-adb:install"], now: "2026-11-30T00:00:00.000Z" }),
  });
  assert.equal(created.status, 201);
  const authorized = await fetch(`${base}/native-session/authorize?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ now: "2026-11-30T00:00:01.000Z" }),
  });
  assert.equal(authorized.status, 200);
  const response = await fetch(`${base}/native-session/native/android-adb?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ artifactPath, packageIdentity: "org.example.app", launchActivity: ".MainActivity",
      target: sessionTarget, expiresAt: "2026-12-01T00:00:00.000Z", expectedTestValue: "42" }),
  });
  assert.equal(response.status, 200);
  assert.equal(dispatched, true);
  const disabled = await fetch(`${base}/native-session/native/ios-simulator?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}),
  });
  assert.equal(disabled.status, 503, "An explicit executor registry must keep omitted platforms unavailable");

  const foreign = await fetch(`${base}/native-session/native/android-adb?ownerId=other&workspaceId=${owner.workspaceId}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ artifactPath, packageIdentity: "org.example.app", launchActivity: ".MainActivity",
      target: sessionTarget, expiresAt: "2026-12-01T00:00:00.000Z", expectedTestValue: "42" }),
  });
  assert.equal(foreign.status, 403);
});

test("native tools stay unavailable without both trusted decisions for the selected platform", () => {
  assert.equal(createDeveloperSessionNativeExecutors(), undefined);
  assert.equal(createDeveloperSessionNativeExecutors({
    androidAdb: { authorizeProject: async () => true },
    iosSimulator: { approveArtifact: async () => true },
  } as unknown as DeveloperSessionNativeTools), undefined);
});

test("Daemon checks the host project grant and concrete APK approval before the scoped ADB workflow", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-native-adb-"));
  const artifactPath = join(root, "approved.apk");
  const apk = "approved-apk-fixture";
  await writeFile(artifactPath, apk);
  const digest = createHash("sha256").update(apk).digest("hex");
  const sessionId = "android-session";
  const android = { ...target, kind: "android", deviceId: "emulator-5554" } as const;
  const manager = new DeveloperDeviceSessionManager();
  const now = new Date().toISOString();
  manager.open({ sessionId, ...owner, target: android, mode: "developer", now,
    effectiveCapabilities: ["install", "launch", "test", "logs"].map(stage => "android-adb:" + stage),
    tools: [{ kind: "adb", toolId: "adb", toolVersion: "37.0.1", executableRef: DEVELOPER_ANDROID_ADB_EXECUTABLE,
      targetDeviceId: android.deviceId, status: "available" }],
  });
  manager.authorize(sessionId, now);
  const project = { sessionId, ...owner, target: android, artifactPath, packageIdentity: "org.example.test",
    launchActivity: ".MainActivity", expiresAt: new Date(Date.now() + 60_000).toISOString(), expectedTestValue: "42" };
  let approved = false;
  let nonce: string | undefined;
  const decisions: string[] = [];
  const commands: string[] = [];
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root, authToken: "test-native" }, {
    developerDeviceSessionManager: manager,
    developerSessionNativeTools: {
      androidAdb: {
        authorizeProject: async selection => {
          if (selection.packageIdentity === "org.example.unavailable") throw new Error("sensitive host diagnostic");
          return selection.artifactPath === artifactPath;
        },
        approveArtifact: async (selection, artifact) => {
          assert.deepEqual(selection, project);
          decisions.push(artifact.contentSha256);
          return approved;
        },
        tool: async args => {
          assert.deepEqual(args.slice(0, 2), ["-s", android.deviceId]);
          commands.push(args[2]!);
          if (args[2] === "version") return "Android Debug Bridge version 1.0.41\nVersion 37.0.1\n";
          if (args[2] === "get-state") return "device";
          if (args[2] === "install") return "Success";
          if (args[2] === "pull") { await writeFile(args[4]!, apk); return ""; }
          if (args[3] === "pm") return "package:/data/app/base.apk";
          if (args[3] === "am") {
            if (args.includes("--es")) nonce = args.at(-1);
            return "Status: ok";
          }
          if (args[2] === "logcat") return "I/Ling: LING_TEST_RESULT " + nonce + " 42\n";
          throw new Error("Unexpected command");
        },
      },
    },
  });
  t.after(async () => { await daemon.stop(); await rm(root, { recursive: true, force: true }); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/device-support/developer-sessions/${sessionId}/native/`;
  const send = (changes = {}, action = "android-adb") => fetch(base + action + "?" + new URLSearchParams(owner), {
    method: "POST", headers: { authorization: "Bearer test-native", "content-type": "application/json" },
    body: JSON.stringify({ ...project, ...changes }),
  });
  assert.equal((await send({}, "ios-simulator")).status, 503);
  const unavailable = await send({ packageIdentity: "org.example.unavailable" });
  assert.equal(unavailable.status, 500);
  assert.doesNotMatch(await unavailable.text(), /sensitive host diagnostic/u);
  assert.equal((await send({ artifactPath: join(root, "unauthorized.apk") })).status, 403);
  assert.equal((await send({ expiresAt: "2000-01-01" })).status, 403);
  assert.deepEqual(decisions, []);
  assert.equal((await send({ approved: true, approveArtifact: true })).status, 403);
  assert.deepEqual(decisions, [digest]);
  assert.deepEqual(commands, []);
  assert.equal(manager.get(sessionId).jobs.length, 0);
  approved = true;
  const response = await send();
  assert.equal(response.status, 200, await response.text());
  assert.deepEqual(decisions, [digest, digest]);
  assert.equal(commands.filter(command => command === "install").length, 1);
  const { jobs } = manager.get(sessionId);
  assert.deepEqual(jobs.map(job => job.kind), ["install", "launch", "test", "logs"]);
  assert.ok(jobs.every(job => job.state === "succeeded" && job.artifact?.contentSha256 === digest));
  assert.ok(jobs[0]!.outputRefs.includes("installed-sha256:" + digest));
});

test("a Simulator host can allow only the pinned build and decline the resulting bundle before simctl", async t => {
  const projectDirectory = await mkdtemp(join(tmpdir(), "ling-native-ios-"));
  t.after(() => rm(projectDirectory, { recursive: true, force: true }));
  const source = "import SwiftUI";
  await writeFile(join(projectDirectory, "App.swift"), source);
  const simulator = { ...target, kind: "other", transports: ["local_process"],
    deviceId: "00000000-0000-4000-A000-000000000001" } as const;
  const project = { ...owner, target: simulator, sessionId: "ios-session", projectDirectory,
    packageIdentity: "org.example.test", sourceSha256: createHash("sha256").update(source).digest("hex"),
    expectedTestValue: "42", expiresAt: new Date(Date.now() + 60_000).toISOString() };
  const manager = new DeveloperDeviceSessionManager();
  const now = new Date().toISOString();
  manager.open({ ...project, mode: "developer", now,
    effectiveCapabilities: ["build", "install", "launch", "test", "logs"].map(stage => "ios-simulator:" + stage),
    tools: (["compiler", "test_runner"] as const).map(kind => ({
      kind, toolId: kind, toolVersion: "27.2-ABC", targetDeviceId: simulator.deviceId, executableRef: "/usr/bin/xcrun", status: "available",
    })),
  });
  manager.authorize(project.sessionId, now);
  const events: string[] = [];
  const registry = createDeveloperSessionNativeExecutors({ iosSimulator: {
    authorizeProject: async selected => selected.sourceSha256 === project.sourceSha256,
    approveArtifact: async (selected, artifact) => {
      assert.deepEqual(selected, project);
      assert.match(artifact.contentSha256, /^[a-f0-9]{64}$/u);
      events.push("declined");
      return false;
    },
    tool: async (args, cwd) => {
      events.push(args[2] ?? args[0]!);
      if (args[0] === "xcodebuild") return "Xcode 27.2\nBuild version ABC\n";
      if (args[2] === "--show-sdk-version") return "27.2";
      if (args[2] === "swiftc") { await writeFile(join(cwd, "LingProject.app", "LingProject"), "binary"); return ""; }
      throw new Error("Unexpected Simulator dispatch");
    },
  } });
  assert.ok(registry?.iosSimulator);
  await assert.rejects(registry.iosSimulator(manager, { ...project, sourceSha256: "0".repeat(64) }), { code: "authorization_expired" });
  assert.deepEqual(events, []);
  await assert.rejects(registry.iosSimulator(manager, project), { code: "authorization_expired" });
  assert.deepEqual(events, ["xcodebuild", "--show-sdk-version", "swiftc", "declined"]);
  assert.deepEqual(manager.get(project.sessionId).jobs.map(job => job.kind), ["build"]);
});

test("authorized developer UDP reads retain session-bound captures through Daemon restart", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-developer-udp-"));
  const previous = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = root;
  const config = { host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root, authToken: "udp-fixture-token" };
  const peer = createSocket("udp4");
  const packets: Buffer[] = [];
  let daemon = createDaemonServer(config);
  t.after(async () => {
    await daemon.stop();
    await new Promise<void>(resolve => peer.close(resolve));
    if (previous === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = previous;
    await rm(root, { recursive: true, force: true });
  });
  async function start() {
    await daemon.start();
    const address = daemon.server.address();
    assert.ok(address && typeof address === "object");
    return `http://127.0.0.1:${address.port}/device-support`;
  }
  const headers = { authorization: "Bearer " + config.authToken, "content-type": "application/json" };
  async function request<T = unknown>(path: string, status: number, body?: unknown, method = body === undefined ? "GET" : "POST") {
    const response = await fetch(origin + path, { method, headers, body: JSON.stringify(body) });
    const data = await response.json();
    assert.equal(response.status, status, path + " " + JSON.stringify(data));
    return data as T;
  }
  peer.on("message", (packet, remote) => {
    packets.push(packet);
    const reply = packet[0] === 0x81
      ? [0x81, 0x0a, 0, 0x13, 1, 0, 0x30, 7, 0x0c, 0x0c, 2, 0, 0, 0x0c, 0x19, 0x55, 0x3e, 0x44, 0x3f]
      : [0x61, 69, 0, 1, 0xaa, 0xff, 0x32];
    peer.send(Uint8Array.from(reply), remote.port, remote.address);
  });
  await new Promise<void>(resolve => peer.bind(0, "127.0.0.1", resolve));
  let origin = await start();
  const profile = { schemaVersion: "1.0", host: "127.0.0.1", port: peer.address().port, family: "udp4",
    profileRevision: "profile-1", connectionRevision: "connection-1", requestTimeoutMs: 1000 };
  const catalog = "/hardware-udp/targets";
  const sessions = "/developer-sessions";
  const scope = "?" + new URLSearchParams(owner);
  const now = new Date().toISOString();
  const coap = { messageId: 1, tokenHex: "aa", method: "get", path: "/temperature" };
  const bacnet = { invokeId: 7, objectType: 8, objectInstance: 12, propertyId: 85 };
  const path = (session: string, device: string) => `${sessions}/${session}/workbench/hardware-udp/targets/${device}/`;
  async function open(sessionId: string, deviceId: string, capability: string, pin = {}, mode = "developer") {
    await request(sessions + scope, 201, {
      ...owner, sessionId, mode, now, effectiveCapabilities: [capability],
      target: { ...target, deviceId, kind: "hardware", transports: ["udp"], ...pin },
    });
    await request(`${sessions}/${sessionId}/authorize${scope}`, 200, { now });
    return path(sessionId, deviceId);
  }
  await request(catalog, 201, { targetId: "thermometer", protocol: "coap", profile });
  await request(catalog, 201, { targetId: "controller", protocol: "bacnet-ip", profile });
  const read = "protocol.coap.get";
  const coapBase = await open("temperature", "thermometer", read);
  const bacnetBase = await open("property", "controller", "protocol.bacnet.read_property");
  const operation = "coap-request" + scope;
  assert.equal((await fetch(origin + coapBase + operation, { method: "POST" })).status, 401);
  await request(coapBase + "coap-request?" + new URLSearchParams({ ...owner, ownerId: "other" }), 403, coap);
  await request(coapBase + "coap-request?" + new URLSearchParams({ ...owner, workspaceId: "other" }), 403, coap);
  await request(path("temperature", "controller") + operation, 409, coap);
  await request(coapBase + "bacnet-read-property" + scope, 400, bacnet);
  await request(await open("transport", "thermometer", read, { transports: ["tcp"] }) + operation, 403, coap);
  await request(await open("mode", "thermometer", read, {}, "standard") + operation, 403, coap);
  await request(await open("wrong-protocol", "thermometer", "protocol.bacnet.read_property") + operation, 403, coap);
  await request(await open("profile", "thermometer", read, { profileRevision: "old" }) + operation, 409, coap);
  for (const method of ["put", "post", "delete"]) await request(coapBase + operation, 403, { ...coap, method });
  await request(coapBase + operation, 403, { ...coap, payloadBase64: "AQ==" });
  await request(coapBase + "targets" + scope, 404, { targetId: "extra", protocol: "coap", profile });
  assert.equal(packets.length, 0);

  type Exchange = { capture: HardwareProtocolCaptureV1; match: { status: string } };
  const property = await request<Exchange>(bacnetBase + "bacnet-read-property" + scope, 200, bacnet);
  const temperature = await request<Exchange>(coapBase + operation, 200, coap);
  assert.equal(property.match.status, "read_property");
  assert.equal(temperature.match.status, "response");
  assert.equal(packets.length, 2);
  assert.equal(packets[1]![1], 1);
  await daemon.stop();
  daemon = createDaemonServer(config);
  origin = await start();

  const peerSession = await open("same-device", "thermometer", read);
  for (const [base, result] of [[coapBase, temperature], [bacnetBase, property]] as const) {
    const capture = "captures/" + result.capture.captureId;
    const recorded = await request<{ capture: HardwareProtocolCaptureV1 }>(base + capture + scope, 200);
    assert.deepEqual(recorded.capture, result.capture);
    const replay = await request<{ analysis: HardwareProtocolUdpReplayV1 }>(base + capture + "/replay" + scope, 200, {});
    assert.equal(replay.analysis.status, "decoded");
    assert.deepEqual(replay.analysis.match, result.match);
    await request(peerSession + capture + scope, 404);
    await request(peerSession + capture + "/replay" + scope, 404, {});
  }
  await request(sessions + "/property/revoke" + scope, 200, { now });
  await request(bacnetBase + "bacnet-read-property" + scope, 409, bacnet);
  await request(bacnetBase + "captures/" + property.capture.captureId + scope, 409);
  const replace = { targetId: "thermometer", protocol: "coap", expectedConnectionRevision: profile.connectionRevision };
  await request(catalog + "/thermometer", 409, { ...replace, profile: { ...profile, port: 1 } }, "PUT");
  await request(catalog + "/thermometer", 200, { ...replace, profile: { ...profile, connectionRevision: "connection-2" } }, "PUT");
  await request(coapBase + operation, 409, coap);
  await request(coapBase + "captures/" + temperature.capture.captureId + "/replay" + scope, 409, {});
  assert.equal(packets.length, 2);
});

test("daemon developer-session routes reject malformed and duplicate state", async t => {
  const manager = new DeveloperDeviceSessionManager();
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, { developerDeviceSessionManager: manager });
  t.after(async () => { await daemon.stop(); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/device-support/developer-sessions`;
  const scope = new URLSearchParams(owner);
  const invalid = await fetch(`${base}?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: "bad", ...owner }),
  });
  assert.equal(invalid.status, 400);

  const input = {
    sessionId: "session-duplicate", ...owner, mode: "standard", target,
    effectiveCapabilities: ["adb:logs"], now: "2026-11-30T00:00:00.000Z",
  };
  assert.equal((await fetch(`${base}?${scope}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })).status, 201);
  assert.equal((await fetch(`${base}?${scope}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })).status, 409);

  assert.equal((await fetch(`${base}/session-duplicate/authorize?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ now: "2026-11-30T00:00:01.000Z" }),
  })).status, 200);
  assert.equal((await fetch(`${base}/session-duplicate/jobs?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId: "invalid-error-code-job", kind: "test", now: "2026-11-30T00:00:02.000Z" }),
  })).status, 201);
  const invalidErrorCode = await fetch(`${base}/jobs/invalid-error-code-job?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "complete", state: "failed", errorCode: "not-a-developer-error", now: "2026-11-30T00:00:03.000Z" }),
  });
  assert.equal(invalidErrorCode.status, 400);
});

test("daemon startup recovery marks persisted developer work as unknown", async t => {
  const store = new SqliteDeveloperDeviceSessionStore();
  const first = createDaemonServer({ host: "127.0.0.1", port: 0 }, { developerDeviceSessionStore: store });
  await first.start();
  const firstAddress = first.server.address();
  assert.ok(firstAddress && typeof firstAddress === "object");
  const base = `http://127.0.0.1:${firstAddress.port}/device-support/developer-sessions`;
  const scope = new URLSearchParams(owner);
  const input = {
    sessionId: "restart-session", ...owner, mode: "developer", target,
    effectiveCapabilities: ["adb:install"], now: "2026-11-30T00:00:00.000Z",
  };
  assert.equal((await fetch(`${base}?${scope}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })).status, 201);
  assert.equal((await fetch(`${base}/restart-session/authorize?${scope}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ now: "2026-11-30T00:00:01.000Z" }) })).status, 200);
  assert.equal((await fetch(`${base}/restart-session/jobs?${scope}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId: "restart-job", kind: "install", now: "2026-11-30T00:00:02.000Z" }) })).status, 201);
  await first.stop();

  const second = createDaemonServer({ host: "127.0.0.1", port: 0 }, { developerDeviceSessionStore: store });
  t.after(async () => { await second.stop(); store.close(); });
  await second.start();
  const secondAddress = second.server.address();
  assert.ok(secondAddress && typeof secondAddress === "object");
  const recovered = await fetch(`http://127.0.0.1:${secondAddress.port}/device-support/developer-sessions/restart-session?${scope}`);
  assert.equal(recovered.status, 200);
  const session = (await recovered.json() as { session: { state: string; jobs: Array<{ state: string; errorCode?: string }> } }).session;
  assert.equal(session.state, "reconnecting");
  assert.equal(session.jobs[0]?.state, "unknown");
  assert.equal(session.jobs[0]?.errorCode, "unknown_outcome");
});

test("daemon reconnect fails closed when no supervised executor lease exists", async t => {
  const manager = new DeveloperDeviceSessionManager();
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, { developerDeviceSessionManager: manager });
  t.after(async () => { await daemon.stop(); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/device-support/developer-sessions`;
  const scope = new URLSearchParams(owner);
  const now = "2026-11-30T00:00:00.000Z";
  const input = { sessionId: "reconnect-unavailable-session", ...owner, mode: "developer", target,
    effectiveCapabilities: ["adb:install"], now };
  assert.equal((await fetch(`${base}?${scope}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })).status, 201);
  assert.equal((await fetch(`${base}/reconnect-unavailable-session/authorize?${scope}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ now }) })).status, 200);
  assert.equal((await fetch(`${base}/reconnect-unavailable-session/jobs?${scope}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId: "reconnect-unavailable-job", kind: "install", now }) })).status, 201);
  assert.equal((await fetch(`${base}/jobs/reconnect-unavailable-job?${scope}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "complete", state: "unknown", errorCode: "connection_lost", now }) })).status, 200);
  const reconnect = await fetch(`${base}/jobs/reconnect-unavailable-job?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      action: "reconnect", target, now,
      // A lease supplied by the caller is untrusted input and must not authorize recovery.
      lease: {
        schemaVersion: "1.0", leaseId: "forged-lease", sessionId: "reconnect-unavailable-session",
        jobId: "reconnect-unavailable-job", executorId: "forged", processNonce: "forged-nonce",
        targetDeviceId: target.deviceId, connectionRevision: target.connectionRevision,
        issuedAt: new Date(Date.now() - 1_000).toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    }),
  });
  assert.equal(reconnect.status, 503);
  assert.equal((await reconnect.json() as { error: string }).error, "executor_unavailable");
  assert.equal(manager.get("reconnect-unavailable-session").jobs[0]?.state, "unknown");
});

test("daemon reconnect reuses one live supervised executor lease across restart and rejects an exited process", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-developer-executor-lease-"));
  const store = new SqliteDeveloperDeviceSessionStore({ databasePath: join(root, "developer-sessions.sqlite") });
  const sessionId = "executor-lease-session";
  const jobId = "executor-lease-job";
  const nonce = `nonce-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const child = spawnExecutor(nonce);
  let daemon: ReturnType<typeof createDaemonServer> | undefined;
  let proofNonce: string | undefined;
  let leaseCalls = 0;
  const cleanup = async (): Promise<void> => {
    if (daemon) await daemon.stop();
    await stopExecutor(child);
    store.close();
    await rm(root, { recursive: true, force: true });
  };
  t.after(cleanup);

  const ready = await readExecutorMessage(child, "ready");
  assert.equal(ready.nonce, nonce);
  const executorPid = child.pid;
  child.send({ type: "prove" });
  const proof = await readExecutorMessage(child, "proof");
  proofNonce = typeof proof.nonce === "string" ? proof.nonce : undefined;
  assert.equal(proofNonce, nonce);

  const now = new Date().toISOString();
  daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, { developerDeviceSessionStore: store });
  await daemon.start();
  const firstAddress = daemon.server.address();
  assert.ok(firstAddress && typeof firstAddress === "object");
  const firstBase = `http://127.0.0.1:${firstAddress.port}/device-support/developer-sessions`;
  const scope = new URLSearchParams(owner);
  const headers = { "content-type": "application/json" };
  const post = async (base: string, path: string, body: unknown): Promise<Response> => fetch(`${base}${path}?${scope}`, {
    method: "POST", headers, body: JSON.stringify(body),
  });
  const input = { sessionId, ...owner, mode: "developer", target,
    effectiveCapabilities: ["build", "test"], now };
  assert.equal((await post(firstBase, "", input)).status, 201);
  assert.equal((await post(firstBase, `/${sessionId}/authorize`, { now })).status, 200);
  assert.equal((await post(firstBase, `/${sessionId}/jobs`, { jobId, kind: "build", now })).status, 201);
  assert.equal((await post(firstBase, `/jobs/${jobId}`, { action: "complete", state: "unknown", errorCode: "connection_lost", now })).status, 200);
  await daemon.stop();
  daemon = undefined;

  const executorId = `node:${child.pid ?? "unknown"}`;
  const lease = (job: DeveloperJobRecordV1, session: DeveloperDeviceSessionV1): DeveloperDeviceExecutorLeaseV1 | undefined => {
    leaseCalls += 1;
    if (job.jobId !== jobId || job.sessionId !== sessionId || job.targetDeviceId !== target.deviceId
      || session.sessionId !== sessionId || session.target.deviceId !== target.deviceId
      || session.target.connectionRevision !== target.connectionRevision
      || child.exitCode !== null || !child.connected || proofNonce !== nonce) return undefined;
    return {
      schemaVersion: "1.0", leaseId: "live-lease", sessionId, jobId, executorId,
      processNonce: nonce, targetDeviceId: target.deviceId, connectionRevision: target.connectionRevision,
      issuedAt: new Date(Date.now() - 1_000).toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
  };

  daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, {
    developerDeviceSessionStore: store,
    developerExecutorLease: lease,
  });
  await daemon.start();
  const secondAddress = daemon.server.address();
  assert.ok(secondAddress && typeof secondAddress === "object");
  const secondBase = `http://127.0.0.1:${secondAddress.port}/device-support/developer-sessions`;
  const reconnect = await post(secondBase, `/jobs/${jobId}`, { action: "reconnect", target, now: new Date().toISOString() });
  assert.equal(reconnect.status, 200);
  const reconnected = await reconnect.json() as { job: { state: string; reconnectRevision: number } };
  assert.equal(reconnected.job.state, "running");
  assert.equal(reconnected.job.reconnectRevision, 1);
  const listed = await fetch(`${secondBase}/${sessionId}?${scope}`);
  const listedSession = await listed.json() as { session: { jobs: Array<Record<string, unknown>> } };
  assert.equal(listedSession.session.jobs.length, 1);
  assert.equal(listedSession.session.jobs[0]?.state, "running");
  assert.equal(listedSession.session.jobs[0]?.reconnectRevision, 1);
  assert.doesNotMatch(JSON.stringify(listedSession), /processNonce|leaseId/u);
  assert.equal(child.pid, executorPid);
  assert.ok(leaseCalls >= 1);

  const duplicateReconnect = await post(secondBase, `/jobs/${jobId}`, { action: "reconnect", target, now: new Date().toISOString() });
  assert.equal(duplicateReconnect.status, 409);
  assert.equal(child.pid, executorPid);

  await stopExecutor(child);
  const uncertain = await post(secondBase, `/jobs/${jobId}`, { action: "complete", state: "unknown", errorCode: "connection_lost", now: new Date().toISOString() });
  assert.equal(uncertain.status, 200);
  const exitedReconnect = await post(secondBase, `/jobs/${jobId}`, { action: "reconnect", target, now: new Date().toISOString() });
  assert.equal(exitedReconnect.status, 503);
  const exitedSession = await (await fetch(`${secondBase}/${sessionId}?${scope}`)).json() as { session: { jobs: Array<{ state: string }> } };
  assert.equal(exitedSession.session.jobs[0]?.state, "unknown");
});


test("developer-session protocol workbench stays pinned to the authorized owner target", async t => {
  const manager = new DeveloperDeviceSessionManager();
  const profile = {
    schemaVersion: "1.0" as const, host: "192.0.2.10", port: 502, unitId: 1,
    profileRevision: "profile-1", connectionRevision: "connection-1",
  };
  const runtime = new ModbusTcpRuntime({
    transportFactory: (_profile, onFrame) => ({
      async connect() {},
      async exchange(request: Parameters<NonNullable<import("../dist/features/device-support/modbus-tcp-runtime.js").ModbusTcpRuntimeTransportV1>["exchange"]>[0]) {
        const requestBytes = encodeModbusTcpRequest(request);
        const requestFrame = parseModbusTcpFrame(requestBytes);
        assert.equal(requestFrame.status, "frame");
        onFrame({ direction: "request", bytes: requestBytes, frame: requestFrame.frame });
        const responseBytes = encodeModbusTcpRequest({ transactionId: request.transactionId, unitId: request.unitId, functionCode: request.functionCode, data: request.functionCode === 6 ? request.data ?? new Uint8Array() : new Uint8Array([2, 0x12, 0x34]) });
        const responseFrame = parseModbusTcpFrame(responseBytes);
        assert.equal(responseFrame.status, "frame");
        onFrame({ direction: "response", bytes: responseBytes, frame: responseFrame.frame });
        return responseFrame.frame;
      },
      close() {},
    }),
  });
  runtime.registerTarget({ targetId: "head-unit-1", profile });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, { developerDeviceSessionManager: manager, modbusTcpRuntime: runtime });
  t.after(async () => { await daemon.stop(); runtime.close(); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/device-support/developer-sessions`;
  const scope = new URLSearchParams(owner);
  const sessionTarget = { ...target, deviceId: "head-unit-1", transports: ["adb"] as const };
  const create = await fetch(`${base}?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId: "workbench-session", ...owner, mode: "developer", target: sessionTarget, effectiveCapabilities: ["protocol:modbus_tcp"], now: "2026-11-30T00:00:00.000Z" }),
  });
  assert.equal(create.status, 201);
  assert.equal((await fetch(`${base}/workbench-session/authorize?${scope}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ now: "2026-11-30T00:00:01.000Z" }) })).status, 200);

  const read = await fetch(`${base}/workbench-session/workbench/modbus-tcp/targets/head-unit-1/register-operation?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "read_holding_registers", transactionId: 1, address: 0, quantity: 1 }),
  });
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json() as { values: number[] }).values, [0x1234]);

  const prepared = await fetch(`${base}/workbench-session/workbench/modbus-tcp/targets/head-unit-1/write-review?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "write_single_register", transactionId: 4, address: 0, value: 0x1234 }),
  });
  assert.equal(prepared.status, 202);
  const review = (await prepared.json() as { review: { reviewId: string; actionDigest: string; status: string } }).review;
  assert.equal(review.status, "pending");
  const confirmed = await fetch(`${base}/workbench-session/workbench/modbus-tcp/targets/head-unit-1/write-review/${review.reviewId}/confirm?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ actionDigest: review.actionDigest }),
  });
  assert.equal(confirmed.status, 200);
  assert.equal((await confirmed.json() as { review: { status: string } }).review.status, "verified");

  const wrongTarget = await fetch(`${base}/workbench-session/workbench/modbus-tcp/targets/other/register-operation?${scope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "read_holding_registers", transactionId: 2, address: 0, quantity: 1 }),
  });
  assert.equal(wrongTarget.status, 409);

  const foreign = await fetch(`${base}/workbench-session/workbench/modbus-tcp/targets/head-unit-1/register-operation?ownerId=other&workspaceId=${owner.workspaceId}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "read_holding_registers", transactionId: 3, address: 0, quantity: 1 }),
  });
  assert.equal(foreign.status, 403);
});
