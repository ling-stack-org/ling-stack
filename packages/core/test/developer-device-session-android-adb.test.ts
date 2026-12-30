import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";

import { DeveloperDeviceSessionManager } from "../dist/developer-device-session.js";
import {
  DEVELOPER_ANDROID_ADB_EXECUTABLE,
  runDeveloperAndroidAdbProject,
  type DeveloperAndroidAdbProject,
} from "../dist/developer-device-session-android-adb.js";
import { SqliteDeveloperDeviceSessionStore } from "../dist/storage/sqlite/developer-device-session-store.js";

const apkBytes = Buffer.from("signed-apk-fixture", "utf8");
const target = {
  deviceId: "emulator-5554", kind: "android", transports: ["adb"], connectionRevision: "conn-1",
  profileRevision: "profile-1", authorizationRevision: "auth-1",
} as const;
const now = () => new Date().toISOString();

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "ling-android-adb-session-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const artifactPath = join(root, "app.apk");
  writeFileSync(artifactPath, apkBytes);
  const persistence = new SqliteDeveloperDeviceSessionStore();
  t.after(() => persistence.close());
  const manager = new DeveloperDeviceSessionManager({ persistence });
  const selection: DeveloperAndroidAdbProject = {
    sessionId: "android-session", ownerId: "owner", workspaceId: "workspace", artifactPath,
    packageIdentity: "org.example.android.test", launchActivity: ".MainActivity", target,
    expiresAt: new Date(Date.now() + 60_000).toISOString(), expectedTestValue: "42",
  };
  manager.open({
    ...selection,
    mode: "developer",
    now: now(),
    effectiveCapabilities: ["install", "launch", "test", "logs"].map(stage => `android-adb:${stage}`),
    tools: [{
      kind: "adb", toolId: "adb", toolVersion: "37.0.1", executableRef: DEVELOPER_ANDROID_ADB_EXECUTABLE,
      targetDeviceId: target.deviceId, status: "available",
    }],
  });
  manager.authorize(selection.sessionId, now());

  let nonce: string | undefined;
  const installedPath = join(root, "installed.apk");
  const calls: string[][] = [];
  const tool = async (args: readonly string[], _directory: string): Promise<string> => {
    calls.push([...args]);
    if (args[0] !== "-s" || args[1] !== target.deviceId) throw new Error("unscoped adb invocation");
    if (args[2] === "version") return "Android Debug Bridge version 1.0.41\nVersion 37.0.1\n";
    if (args[2] === "get-state") return "device\n";
    if (args[2] === "install") return "Success\n";
    if (args[2] === "pull") {
      writeFileSync(args[4]!, apkBytes);
      return "1 file pulled\n";
    }
    if (args[2] === "shell" && args[3] === "pm" && args[4] === "path") return "package:/data/app/base.apk\n";
    if (args[2] === "shell" && args[3] === "am" && args[4] === "start") {
      const markerIndex = args.indexOf("--es");
      nonce = markerIndex >= 0 ? args[markerIndex + 2] : nonce;
      return "Starting: Intent\nStatus: ok\n";
    }
    if (args[2] === "shell" && args[3] === "am" && args[4] === "force-stop") return "";
    if (args[2] === "logcat") return `I/Ling: LING_TEST_RESULT ${nonce} 42\n`;
    throw new Error(`unexpected adb command ${args.join(" ")}`);
  };
  return { manager, persistence, selection, calls, installedPath, artifactPath, tool };
}

test("Android ADB executor pins the APK digest, target serial, launch and exact log marker", async t => {
  const { manager, selection, calls, artifactPath, tool } = fixture(t);
  const approved: string[] = [];
  const result = await runDeveloperAndroidAdbProject(manager, selection, async (_project, artifact) => {
    approved.push(artifact.contentSha256);
    assert.equal(artifact.contentSha256, createHash("sha256").update(apkBytes).digest("hex"));
    return true;
  }, tool);
  assert.equal(result.state, "authorized");
  assert.deepEqual(result.jobs.map(job => job.kind), ["install", "launch", "test", "logs"]);
  assert.ok(result.jobs.every(job => job.state === "succeeded"));
  assert.equal(approved.length, 1);
  assert.ok(calls.some(call => call.includes("install")));
  assert.ok(calls.some(call => call.includes("pull")));
  assert.ok(calls.every(call => call[0] === "-s" && call[1] === target.deviceId));
  assert.ok(!JSON.stringify(result).includes("signed-apk-fixture"));
  assert.equal(readFileSync(artifactPath).toString(), apkBytes.toString());
});

test("Android ADB executor records an unknown install after the device accepted the package but readback failed", async t => {
  const { manager, selection, tool } = fixture(t);
  const failingTool = async (args: readonly string[], directory: string): Promise<string> => {
    if (args[2] === "pull") throw new Error("device disconnected during readback");
    return tool(args, directory);
  };
  await assert.rejects(
    runDeveloperAndroidAdbProject(manager, selection, async () => true, failingTool),
    /device disconnected during readback/u,
  );
  const install = manager.get(selection.sessionId).jobs.find(job => job.kind === "install");
  assert.equal(install?.state, "unknown");
  assert.equal(install?.errorCode, "unknown_outcome");
  assert.ok(install?.outputRefs.includes("install:accepted"));
  await assert.rejects(
    runDeveloperAndroidAdbProject(manager, selection, async () => true, tool),
    { code: "unknown_outcome" },
  );
});

test("Android ADB executor installs the approved byte snapshot and removes it after completion", async t => {
  const { manager, selection, artifactPath, tool: baseTool } = fixture(t);
  const original = readFileSync(artifactPath);
  let approvedPath: string | undefined;
  let installedBytes: Buffer | undefined;
  const tool = async (args: readonly string[], directory: string): Promise<string> => {
    if (args[2] === "install") {
      approvedPath = args[5];
      installedBytes = readFileSync(approvedPath!);
    }
    if (args[2] === "pull") {
      writeFileSync(args[4]!, installedBytes!);
      return "1 file pulled\n";
    }
    return baseTool(args, directory);
  };
  await runDeveloperAndroidAdbProject(manager, selection, async () => {
    writeFileSync(artifactPath, Buffer.from("replaced-after-review", "utf8"));
    return true;
  }, tool);
  assert.deepEqual(installedBytes, original);
  assert.match(approvedPath ?? "", /ling-adb-apk-approved-[^/]+\/approved\.apk$/u);
  assert.equal(existsSync(approvedPath!), false);
});

test("Android ADB executor rechecks authorization after install and records an uncertain outcome", async t => {
  const { manager, selection, calls, tool: baseTool } = fixture(t);
  const tool = async (args: readonly string[], directory: string): Promise<string> => {
    const output = await baseTool(args, directory);
    if (args[2] === "install") manager.revoke(selection.sessionId, now());
    return output;
  };
  await assert.rejects(
    runDeveloperAndroidAdbProject(manager, selection, async () => true, tool),
    { code: "authorization_expired" },
  );
  const install = manager.get(selection.sessionId).jobs.find(job => job.kind === "install");
  assert.equal(install?.state, "unknown");
  assert.ok(install?.outputRefs.includes("install:accepted"));
  assert.equal(calls.some(call => call[2] === "shell"), false);
});

test("Android ADB executor rejects owner, target and authorization drift before invoking adb", async t => {
  const { manager, selection, calls, tool } = fixture(t);
  const run = (override: Partial<DeveloperAndroidAdbProject>) =>
    runDeveloperAndroidAdbProject(manager, { ...selection, ...override }, async () => true, tool);
  await assert.rejects(run({ ownerId: "other" }), { code: "authorization_expired" });
  await assert.rejects(run({ target: { ...target, connectionRevision: "changed" } }), { code: "target_changed" });
  await assert.rejects(run({ target: { ...target, deviceId: "all" } }), { code: "target_changed" });
  assert.deepEqual(calls, []);
});
