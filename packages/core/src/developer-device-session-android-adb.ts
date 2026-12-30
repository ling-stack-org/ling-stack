import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants, existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import { isDeepStrictEqual } from "node:util";

import type {
  DeveloperArtifactPinV1,
  DeveloperDeviceSessionV1,
  DeveloperTargetPinV1,
} from "@ling-stack/contracts";
import type { DeveloperDeviceSessionManager } from "./developer-device-session.js";

type Stage = "install" | "launch" | "test" | "logs";
type Tool = (args: readonly string[], directory: string) => Promise<string>;
type Code = NonNullable<DeveloperDeviceSessionV1["jobs"][number]["errorCode"]>;

/** An already-built APK pinned to one authorized Android target. */
export interface DeveloperAndroidAdbProject {
  readonly sessionId: string;
  readonly ownerId: string;
  readonly workspaceId: string;
  readonly artifactPath: string;
  readonly packageIdentity: string;
  readonly launchActivity: string;
  readonly target: DeveloperTargetPinV1;
  readonly expiresAt: string;
  readonly expectedTestValue: string;
}

export class DeveloperAndroidAdbError extends Error {
  constructor(readonly code: Code | "test_failed", message: string) {
    super(message);
    this.name = "DeveloperAndroidAdbError";
  }
}

export const DEVELOPER_ANDROID_ADB_EXECUTABLE = ["/opt/homebrew/bin/adb", "/usr/local/bin/adb", "/usr/bin/adb"]
  .find(candidate => existsSync(candidate)) ?? "/opt/homebrew/bin/adb";
const MAX_APK_BYTES = 512 * 1024 * 1024;
const now = () => new Date().toISOString();
const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const stages: readonly Stage[] = ["install", "launch", "test", "logs"];

const adb: Tool = (args, directory) => new Promise((resolve, reject) => {
  execFile(DEVELOPER_ANDROID_ADB_EXECUTABLE, args, {
    cwd: directory,
    encoding: "utf8",
    timeout: args.includes("logcat") ? 30_000 : 60_000,
    maxBuffer: 2 * 1024 * 1024,
    env: { PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin", HOME: process.env.HOME },
  }, (error, stdout, stderr) => {
    if (!error) return resolve(stdout);
    const code = error.code === "ENOENT" ? "tool_unavailable" : "unknown_outcome";
    reject(new DeveloperAndroidAdbError(code, stderr.trim().slice(0, 512) || "The Android ADB command did not complete successfully"));
  });
});

function mismatch(): never {
  throw new DeveloperAndroidAdbError("artifact_mismatch", "The APK or package identity does not match the approved artifact");
}

function requireRegularFile(path: string): Buffer {
  const file = lstatSync(path);
  if (!file.isFile() || file.size <= 0 || file.size > MAX_APK_BYTES) mismatch();
  return readFileSync(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW });
}

function requireSelection(selection: DeveloperAndroidAdbProject): void {
  const { target, artifactPath, packageIdentity, launchActivity, expectedTestValue } = selection;
  if (target.kind !== "android" || !target.transports.includes("adb") || target.transports.length !== 1
    || !/^[A-Za-z0-9._:-]{1,128}$/u.test(target.deviceId)) {
    throw new DeveloperAndroidAdbError("target_changed", "A specific Android ADB serial is required");
  }
  if (!isAbsolute(artifactPath) || !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]+){2,}$/iu.test(packageIdentity)
    || packageIdentity.length > 200 || /^android\./iu.test(packageIdentity)
    || !/^(?:[a-z][a-z0-9_]*(?:\.[A-Za-z0-9_$][A-Za-z0-9_$]*)*|\.[A-Za-z0-9_$][A-Za-z0-9_$.]*)$/u.test(launchActivity)
    || !/^[a-z0-9_-]{1,64}$/iu.test(expectedTestValue)) mismatch();
}

function requireAuthorization(manager: DeveloperDeviceSessionManager, selection: DeveloperAndroidAdbProject): DeveloperDeviceSessionV1 {
  const { ownerId, workspaceId, sessionId, target, expiresAt } = selection;
  const session = manager.get(sessionId, { refresh: true });
  if (session.ownerId !== ownerId || session.workspaceId !== workspaceId || session.mode !== "developer"
    || !["authorized", "running"].includes(session.state) || !(Date.parse(expiresAt) > Date.now())
    || stages.some(stage => !session.effectiveCapabilities.includes(`android-adb:${stage}`))) {
    throw new DeveloperAndroidAdbError("authorization_expired", "The selected Android session is not authorized for this workflow");
  }
  if (!isDeepStrictEqual(session.target, target)) {
    throw new DeveloperAndroidAdbError("target_changed", "The Android ADB binding changed");
  }
  if (!session.tools.some(tool => tool.kind === "adb" && tool.status === "available"
    && tool.executableRef === DEVELOPER_ANDROID_ADB_EXECUTABLE && tool.targetDeviceId === target.deviceId)) {
    throw new DeveloperAndroidAdbError("tool_unavailable", "The selected Android ADB tool is not available for this target");
  }
  return session;
}

async function job<T>(
  manager: DeveloperDeviceSessionManager,
  sessionId: string,
  stage: Stage,
  artifact: DeveloperArtifactPinV1,
  run: (refs: string[]) => Promise<T>,
): Promise<T> {
  const jobId = randomUUID();
  manager.startJob(sessionId, jobId, stage, now(), artifact);
  const refs: string[] = [];
  try {
    const result = await run(refs);
    manager.completeJob(jobId, "succeeded", now(), refs, undefined, { continueSession: true });
    return result;
  } catch (error) {
    const code = error instanceof DeveloperAndroidAdbError ? error.code : "unknown_outcome";
    const state = code === "unknown_outcome" || (stage === "install" && refs.includes("install:accepted")) ? "unknown" : "failed";
    const errorCode = code === "test_failed" ? undefined : code;
    manager.completeJob(jobId, state, now(), refs, errorCode);
    throw error;
  }
}

function packageComponent(packageIdentity: string, launchActivity: string): string {
  return `${packageIdentity}/${launchActivity}`;
}

/**
 * Installs and verifies one approved APK through the system ADB binary.
 * Device output is treated as untrusted text and only the exact test marker
 * is accepted as a successful verification.
 */
export async function runDeveloperAndroidAdbProject(
  manager: DeveloperDeviceSessionManager,
  selection: DeveloperAndroidAdbProject,
  approveArtifact: (selection: DeveloperAndroidAdbProject, artifact: DeveloperArtifactPinV1) => Promise<boolean>,
  tool: Tool = adb,
): Promise<DeveloperDeviceSessionV1> {
  const project = structuredClone(selection);
  requireSelection(project);
  const session = requireAuthorization(manager, project);
  if (session.state !== "authorized" || session.jobs.some(job => ["running", "queued", "unknown"].includes(job.state))) {
    throw new DeveloperAndroidAdbError("unknown_outcome", "Reconcile unfinished Android work before starting a project");
  }
  const apk = requireRegularFile(project.artifactPath);
  const artifact: DeveloperArtifactPinV1 = Object.freeze({
    artifactId: randomUUID(), contentSha256: sha256(apk), packageIdentity: project.packageIdentity, createdAt: now(),
  });
  const approvedDirectory = mkdtempSync(join(tmpdir(), "ling-adb-apk-approved-"));
  const approvedApkPath = join(approvedDirectory, "approved.apk");
  try {
    // Freeze the exact bytes that were approved. The caller-provided path can
    // be replaced while approval is pending, so it must never be handed to ADB.
    writeFileSync(approvedApkPath, apk, { flag: "wx", mode: 0o600 });
    if (await approveArtifact(structuredClone(project), artifact) !== true) {
      throw new DeveloperAndroidAdbError("authorization_expired", "The Android APK installation was not approved");
    }
    const check = () => requireAuthorization(manager, project);
    const command = async (args: readonly string[], onReturned?: () => void): Promise<string> => {
      check();
      const output = await tool(args, process.cwd());
      onReturned?.();
      check();
      return output;
    };
    const serial = project.target.deviceId;
    const packagePath = packageComponent(project.packageIdentity, project.launchActivity);

    const verifyInstalledArtifact = async (refs: string[]): Promise<void> => {
      const locations = (await command(["-s", serial, "shell", "pm", "path", project.packageIdentity]))
        .split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
      if (locations.length !== 1 || !locations[0]!.startsWith("package:/") || /[\s"']/u.test(locations[0]!)) mismatch();
      const remotePath = locations[0]!.slice("package:".length);
      const readbackDirectory = mkdtempSync(join(tmpdir(), "ling-adb-apk-readback-"));
      const readbackPath = join(readbackDirectory, "base.apk");
      try {
        await command(["-s", serial, "pull", remotePath, readbackPath]);
        if (sha256(requireRegularFile(readbackPath)) !== artifact.contentSha256) mismatch();
        refs.push("installed-sha256:" + artifact.contentSha256);
      } finally {
        rmSync(readbackDirectory, { recursive: true, force: true });
      }
    };

    await job(manager, project.sessionId, "install", artifact, async refs => {
      const version = await command(["-s", serial, "version"]);
      if (!/^Android Debug Bridge version\s+\S+/mu.test(version)) {
        throw new DeveloperAndroidAdbError("tool_unavailable", "The selected ADB tool did not report a valid version");
      }
      refs.push("adb-version-sha256:" + sha256(version));
      if ((await command(["-s", serial, "get-state"])).trim() !== "device") {
        throw new DeveloperAndroidAdbError("target_changed", "The selected Android target is not ready");
      }
      await command(["-s", serial, "install", "-r", "-d", approvedApkPath], () => refs.push("install:accepted"));
      await verifyInstalledArtifact(refs);
    });

    await job(manager, project.sessionId, "launch", artifact, async refs => {
      const output = await command(["-s", serial, "shell", "am", "start", "-W", "-n", packagePath]);
      if (!/Status:\s+ok\b/u.test(output)) throw new DeveloperAndroidAdbError("unknown_outcome", "Android did not confirm the launch");
      refs.push("launch-package:" + project.packageIdentity);
    });

    await job(manager, project.sessionId, "test", artifact, async refs => {
      const nonce = randomUUID();
      await command(["-s", serial, "shell", "am", "force-stop", project.packageIdentity]);
      await command(["-s", serial, "shell", "am", "start", "-W", "-n", packagePath, "--es", "ling_test", nonce]);
      refs.push("runtime:started");
      const output = await job(manager, project.sessionId, "logs", artifact, async logRefs => {
        const text = await command(["-s", serial, "logcat", "-d", "-t", "300", "-v", "brief"]);
        logRefs.push("logcat-sha256:" + sha256(text), "bytes:" + Buffer.byteLength(text));
        return text;
      });
      refs.push("logcat-sha256:" + sha256(output));
      const marker = `LING_TEST_RESULT ${nonce} ${project.expectedTestValue}`;
      const lines = output.split(/\r?\n/u).filter(line => line.trim().endsWith(marker));
      if (lines.length !== 1) {
        refs.push("verification:failed");
        throw new DeveloperAndroidAdbError("test_failed", "The Android application did not return the expected test result");
      }
      refs.push("verification:passed");
    });
    return manager.get(project.sessionId);
  } finally {
    rmSync(approvedDirectory, { recursive: true, force: true });
  }
}
