import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";

import { DeveloperDeviceSessionManager } from "../dist/developer-device-session.js";
import {
  type DeveloperIosSimulatorProject, runDeveloperIosSimulatorProject,
} from "../dist/developer-device-session-ios-simulator.js";
import { SqliteDeveloperDeviceSessionStore } from "../dist/storage/sqlite/developer-device-session-store.js";

const target = {
  deviceId: "00000000-0000-4000-A000-000000000001", kind: "other", transports: ["local_process"],
  connectionRevision: "conn-1", authorizationRevision: "auth-1", profileRevision: "profile-1",
} as const;
const packageIdentity = "org.example.test-app";
const source = "import SwiftUI";
const now = () => new Date().toISOString();

function fixture(t: TestContext, mode: "standard" | "developer" = "developer") {
  const projectDirectory = mkdtempSync(join(tmpdir(), "ling-test-project-"));
  t.after(() => rmSync(projectDirectory, { recursive: true, force: true }));
  writeFileSync(join(projectDirectory, "App.swift"), source);
  const persistence = new SqliteDeveloperDeviceSessionStore();
  t.after(() => persistence.close());
  const manager = new DeveloperDeviceSessionManager({ persistence });
  const selection: DeveloperIosSimulatorProject = {
    ownerId: "owner", workspaceId: "workspace", sessionId: "session", target, packageIdentity,
    projectDirectory, sourceSha256: createHash("sha256").update(source).digest("hex"),
    expiresAt: new Date(Date.now() + 60_000).toISOString(), expectedTestValue: "42",
  };
  manager.open({
    ...selection, mode, now: now(),
    tools: (["compiler", "test_runner"] as const).map(kind => ({
      kind, toolId: kind, toolVersion: "27.2-ABC", targetDeviceId: target.deviceId, executableRef: "/usr/bin/xcrun", status: "available",
    })),
    effectiveCapabilities: ["build", "install", "launch", "logs", "test"].map(stage => "ios-simulator:" + stage),
  });
  manager.authorize(selection.sessionId, now());

  const calls: string[][] = [];
  const installed = join(projectDirectory, "Devices", target.deviceId, "data", "Containers", "Bundle", "Application", "id", "LingProject.app");
  const tool = async (args: readonly string[], directory: string) => {
    calls.push([...args]);
    if (args[0] === "xcodebuild") return "Xcode 27.2\nBuild version ABC\n";
    if (args[2] === "--show-sdk-version") return "27.2";
    if (args[2] === "swiftc") {
      assert.equal(readFileSync(join(directory, "App.swift"), "utf8"), source);
      writeFileSync(join(directory, "LingProject.app", "LingProject"), "compiled binary");
      return "";
    }
    assert.equal(args[0], "simctl");
    assert.ok(args.includes(target.deviceId));
    if (args[1] === "list") {
      return JSON.stringify({ devices: { "com.apple.CoreSimulator.SimRuntime.iOS-27-2": [
        { udid: target.deviceId, state: "Booted", isAvailable: true },
      ] } });
    }
    if (args[1] === "install") {
      mkdirSync(dirname(installed), { recursive: true });
      cpSync(args[3]!, installed, { recursive: true });
      return "";
    }
    assert.ok(args.includes(packageIdentity));
    if (args[1] === "appinfo") return "absent";
    if (args[1] === "get_app_container") return installed;
    assert.equal(args[1], "launch");
    if (!args.includes("--console")) return packageIdentity + ": 512\n";
    return "untrusted device output\nLING_TEST_RESULT " + args.at(-1) + " 42\n";
  };
  return { selection, manager, persistence, calls, installed, tool };
}

test("simulator project pins the approved artifact across launch and two independently verified tests", async t => {
  const { manager, selection, persistence, calls, tool } = fixture(t);
  let approved: string | undefined;
  const result = await runDeveloperIosSimulatorProject(manager, selection, async (project, artifact) => {
    assert.deepEqual(project, selection);
    assert.equal(artifact.packageIdentity, packageIdentity);
    assert.match(artifact.contentSha256, /^[0-9a-f]{64}$/u);
    assert.ok(!calls.some(call => call.includes("simctl")));
    approved = artifact.contentSha256;
    return true;
  }, tool);
  assert.equal(result.state, "completed");
  assert.deepEqual(result.jobs.map(job => job.kind), ["build", "install", "launch", "test", "logs", "test", "logs"]);
  assert.ok(result.jobs.every(job => job.state === "succeeded"));
  assert.ok(result.jobs.slice(1).every(job => job.artifact?.contentSha256 === approved));
  assert.ok(result.jobs[1]?.outputRefs.includes("installed-sha256:" + approved));
  const tests = calls.filter(call => call.includes("--ling-test"));
  assert.equal(tests.length, 2);
  assert.notEqual(tests[0]?.at(-1), tests[1]?.at(-1));
  assert.notDeepEqual(result.jobs[4]?.outputRefs, result.jobs[6]?.outputRefs);
  assert.ok(!JSON.stringify(result).includes("untrusted device output"));
  assert.ok(!existsSync(calls.find(call => call[1] === "install")![3]!));
  assert.deepEqual(persistence.get(selection.sessionId), result);
});

test("simulator rejects wrong scope, non-specific targets, expired authorization, unsafe package names and source drift", async t => {
  const { manager, selection, calls, tool } = fixture(t);
  const run = (override: Partial<DeveloperIosSimulatorProject>) =>
    runDeveloperIosSimulatorProject(manager, { ...selection, ...override }, async () => true, tool);
  await assert.rejects(run({ ownerId: "other" }), { code: "authorization_expired" });
  await assert.rejects(run({ workspaceId: "other" }), { code: "authorization_expired" });
  await assert.rejects(run({ target: { ...target, deviceId: "booted" } }), { code: "target_changed" });
  await assert.rejects(run({ target: { ...target, connectionRevision: "changed" } }), { code: "target_changed" });
  await assert.rejects(run({ expiresAt: "2000-01-01" }), { code: "authorization_expired" });
  await assert.rejects(run({ packageIdentity: "org.example.app</string>" }), { code: "artifact_mismatch" });
  await assert.rejects(run({ sourceSha256: "0".repeat(64) }), { code: "artifact_mismatch" });
  assert.deepEqual(calls, []);
  const standard = fixture(t, "standard");
  await assert.rejects(runDeveloperIosSimulatorProject(standard.manager, standard.selection, async () => true, standard.tool),
    { code: "authorization_expired" });
  assert.deepEqual(standard.calls, []);
});

test("approval denial and durable revocation during approval both prevent simulator dispatch", async t => {
  for (const revoke of [false, true]) {
    const { manager, selection, calls, persistence, tool } = fixture(t);
    await assert.rejects(runDeveloperIosSimulatorProject(manager, selection, async () => {
      if (revoke) new DeveloperDeviceSessionManager({ persistence }).revoke(selection.sessionId, now());
      return revoke;
    }, tool), { code: "authorization_expired" });
    assert.ok(!calls.some(call => call.includes("simctl")));
    if (revoke) assert.equal(manager.get(selection.sessionId).state, "revoked");
  }
});

test("refuses an existing app and verifies the bundle before install and after deployment", async t => {
  for (const change of ["existing", "before", "after"]) {
    const { manager, selection, installed, calls, tool } = fixture(t);
    await assert.rejects(runDeveloperIosSimulatorProject(manager, selection, async () => true, async (args, directory) => {
      const result = await tool(args, directory);
      if (args[1] === "appinfo" && change === "existing") return "previous installation";
      if (args[1] === "appinfo" && change === "before") writeFileSync(join(directory, "LingProject.app", "Info.plist"), "tampered");
      if (args[1] === "install" && change === "after") writeFileSync(join(installed, "LingProject"), "tampered");
      return result;
    }), { code: "artifact_mismatch" });
    assert.equal(calls.some(call => call[1] === "install"), change === "after");
    assert.ok(!calls.some(call => call[1] === "launch"));
  }
});

test("a forged or ambiguous test marker fails verification after a successful native command", async t => {
  const { manager, selection, calls, tool } = fixture(t);
  await assert.rejects(runDeveloperIosSimulatorProject(manager, selection, async () => true, async (args, directory) => {
    const result = await tool(args, directory);
    return args.includes("--ling-test") ? result + "LING_TEST_RESULT previous 42\n" : result;
  }), { code: "test_failed" });
  assert.equal(calls.filter(call => call.includes("--ling-test")).length, 1);
  const job = manager.get(selection.sessionId).jobs.find(job => job.kind === "test");
  assert.equal(job?.state, "failed");
  assert.ok(job?.outputRefs.includes("runtime:completed"));
  assert.ok(job?.outputRefs.includes("verification:failed"));
});

test("losing the native tool after dispatch records an unknown outcome and blocks a new run", async t => {
  const { manager, selection, calls, tool } = fixture(t);
  const run = () => runDeveloperIosSimulatorProject(manager, selection, async () => true, async (args, directory) => {
    const result = await tool(args, directory);
    if (args[1] === "install") throw new Error("tool disconnected");
    return result;
  });
  await assert.rejects(run(), /tool disconnected/u);
  const job = manager.get(selection.sessionId).jobs.at(-1);
  assert.equal(job?.state, "unknown");
  assert.equal(job?.errorCode, "unknown_outcome");
  manager.authorize(selection.sessionId, now());
  await assert.rejects(run(), { code: "unknown_outcome" });
  assert.equal(calls.filter(call => call[1] === "install").length, 1);
});

test("revocation after installation prevents readback and preserves an unknown device outcome", async t => {
  const { manager, selection, persistence, calls, tool } = fixture(t);
  await assert.rejects(runDeveloperIosSimulatorProject(manager, selection, async () => true, async (args, directory) => {
    const result = await tool(args, directory);
    if (args[1] === "install") new DeveloperDeviceSessionManager({ persistence }).revoke(selection.sessionId, now());
    return result;
  }), { code: "authorization_expired" });
  const session = persistence.get(selection.sessionId);
  assert.equal(session?.state, "revoked");
  assert.equal(session?.jobs.at(-1)?.state, "unknown");
  assert.deepEqual(session?.jobs.at(-1)?.outputRefs, ["install:accepted"]);
  assert.equal(calls.at(-1)?.[1], "install");
});
