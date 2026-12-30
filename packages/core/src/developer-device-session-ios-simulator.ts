import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

import type {
  DeveloperArtifactPinV1, DeveloperDeviceSessionV1, DeveloperJobRecordV1, DeveloperTargetPinV1,
} from "@ling-stack/contracts";
import type { DeveloperDeviceSessionManager } from "./developer-device-session.js";

type Stage = "build" | "install" | "launch" | "test" | "logs";
type Tool = (args: readonly string[], directory: string) => Promise<string>;
type Code = NonNullable<DeveloperJobRecordV1["errorCode"]>;

/** Host selection for one App.swift project and an already booted iOS simulator. */
export interface DeveloperIosSimulatorProject {
  readonly sessionId: string;
  readonly ownerId: string;
  readonly workspaceId: string;
  readonly projectDirectory: string;
  readonly sourceSha256: string;
  readonly packageIdentity: string;
  readonly target: DeveloperTargetPinV1;
  readonly expiresAt: string;
  readonly expectedTestValue: string;
}

export class DeveloperIosSimulatorError extends Error {
  constructor(readonly code: Code | "test_failed" | "build_failed", message: string) {
    super(message);
    this.name = "DeveloperIosSimulatorError";
  }
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const now = () => new Date().toISOString();
const stages: readonly Stage[] = ["build", "install", "launch", "test", "logs"];
const executable = "/usr/bin/xcrun";

// No shell, inherited SIMCTL_CHILD_ variables, project scripts or caller-selected tools.
const xcrun: Tool = (args, directory) => new Promise((resolve, reject) => {
  execFile(executable, args, {
    cwd: directory, encoding: "utf8", timeout: args[0] === "--sdk" ? 120_000 : 30_000,
    maxBuffer: 1024 * 1024,
    env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME, DEVELOPER_DIR: "/Applications/Xcode.app/Contents/Developer" },
  }, (error, stdout, stderr) => {
    if (!error) return resolve(stdout);
    if (args[1] === "appinfo" && error.code === 3 && stderr.includes("No application record found for that bundle identifier")) {
      return resolve("absent");
    }
    const code = error.code === "ENOENT" ? "tool_unavailable" : args[0] === "--sdk" ? "build_failed" : "unknown_outcome";
    reject(new DeveloperIosSimulatorError(code, "The native simulator command did not complete successfully"));
  });
});

function mismatch(): never {
  throw new DeveloperIosSimulatorError("artifact_mismatch", "The source, package or application digest does not match the approved project");
}

function requireRegularFile(path: string, maxBytes: number): Buffer {
  const file = lstatSync(path);
  if (!file.isFile() || file.size > maxBytes) mismatch();
  return readFileSync(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW });
}

function bundleDigest(path: string): string {
  if (!lstatSync(path).isDirectory() || !isDeepStrictEqual(readdirSync(path).sort(), ["Info.plist", "LingProject"])) mismatch();
  const manifest = requireRegularFile(join(path, "Info.plist"), 16_384);
  const executable = requireRegularFile(join(path, "LingProject"), 128 * 1024 * 1024);
  return sha256(sha256(manifest) + sha256(executable));
}

function requireSelection(selection: DeveloperIosSimulatorProject): void {
  const { target, projectDirectory, packageIdentity, expectedTestValue } = selection;
  if (target.kind !== "other" || !isDeepStrictEqual(target.transports, ["local_process"])
    || !/^[0-9A-F]{8}-(?:[0-9A-F]{4}-){3}[0-9A-F]{12}$/u.test(target.deviceId)) {
    throw new DeveloperIosSimulatorError("target_changed", "A specific iOS simulator UDID is required");
  }
  if (!isAbsolute(projectDirectory) || !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*){2,}$/iu.test(packageIdentity)
    || packageIdentity.length > 200 || /^com\.apple\./iu.test(packageIdentity)
    || !/^[a-z0-9_-]{1,64}$/iu.test(expectedTestValue)) mismatch();
}

function requireAuthorization(manager: DeveloperDeviceSessionManager, selection: DeveloperIosSimulatorProject, version?: string): DeveloperDeviceSessionV1 {
  const { ownerId, workspaceId, sessionId, target, expiresAt } = selection;
  const session = manager.get(sessionId, { refresh: true });
  if (session.ownerId !== ownerId || session.workspaceId !== workspaceId || session.mode !== "developer" || !["authorized", "running"].includes(session.state)
    || !(Date.parse(expiresAt) > Date.now()) || stages.some(stage => !session.effectiveCapabilities.includes(`ios-simulator:${stage}`))) {
    throw new DeveloperIosSimulatorError("authorization_expired", "The selected developer session is not authorized for this workflow");
  }
  if (!isDeepStrictEqual(session.target, target)) throw new DeveloperIosSimulatorError("target_changed", "The simulator binding changed");
  for (const kind of ["compiler", "test_runner"]) {
    if (!session.tools.some(tool => tool.kind === kind && tool.status === "available" && tool.executableRef === executable
      && tool.targetDeviceId === target.deviceId && (!version || tool.toolVersion === version))) {
      throw new DeveloperIosSimulatorError("tool_unavailable", "The selected Xcode tool is not available for this simulator");
    }
  }
  return session;
}

async function job<T>(
  manager: DeveloperDeviceSessionManager, sessionId: string, stage: Stage, artifact: DeveloperArtifactPinV1 | undefined,
  run: (refs: string[]) => Promise<T>, last = false,
): Promise<T> {
  const jobId = randomUUID();
  manager.startJob(sessionId, jobId, stage, now(), artifact);
  const refs: string[] = [];
  let result: T;
  try {
    result = await run(refs);
  } catch (error) {
    const code = error instanceof DeveloperIosSimulatorError ? error.code : "unknown_outcome";
    const missingReadback = stage === "install" && refs.includes("install:accepted") && code !== "artifact_mismatch";
    const state = code === "unknown_outcome" || missingReadback ? "unknown" : "failed";
    const errorCode = code === "test_failed" || code === "build_failed" ? undefined : code;
    manager.completeJob(jobId, state, now(), refs, errorCode);
    throw error;
  }
  manager.completeJob(jobId, "succeeded", now(), refs, undefined, { continueSession: !last });
  return result;
}

/**
 * Single-source Swift apps implement --ling-test <nonce>, print one
 * LING_TEST_RESULT <nonce> <value> line and exit. All other output stays opaque.
 * The host prompts for the concrete artifact after build and before installation.
 */
export async function runDeveloperIosSimulatorProject(
  manager: DeveloperDeviceSessionManager,
  selection: DeveloperIosSimulatorProject,
  approveArtifact: (selection: DeveloperIosSimulatorProject, artifact: DeveloperArtifactPinV1) => Promise<boolean>,
  tool: Tool = xcrun,
): Promise<DeveloperDeviceSessionV1> {
  const project = structuredClone(selection);
  requireSelection(project);
  const session = requireAuthorization(manager, project);
  if (session.state !== "authorized" || session.jobs.some(job => ["running", "queued", "unknown"].includes(job.state))) {
    throw new DeveloperIosSimulatorError("unknown_outcome", "Reconcile unfinished work before starting a project");
  }
  const { sessionId, target: { deviceId }, packageIdentity, sourceSha256 } = project;
  const directory = mkdtempSync(join(tmpdir(), "ling-ios-project-"));
  const bundle = join(directory, "LingProject.app");
  let version: string | undefined;
  const check = () => requireAuthorization(manager, project, version);
  const command = (...args: string[]) => {
    check();
    return tool(args, directory);
  };

  try {
    const artifact = await job(manager, sessionId, "build", undefined, async refs => {
      const source = requireRegularFile(join(project.projectDirectory, "App.swift"), 1024 * 1024);
      if (sha256(source) !== sourceSha256) mismatch();
      const xcode = /^Xcode ([\d.]+)\s+Build version ([A-Za-z0-9]+)$/u.exec((await command("xcodebuild", "-version")).trim());
      if (!xcode) throw new DeveloperIosSimulatorError("tool_unavailable", "Unable to verify Xcode version");
      version = xcode[1] + "-" + xcode[2];
      const sdk = (await command("--sdk", "iphonesimulator", "--show-sdk-version")).trim();
      if (!/^[\d.]+$/u.test(sdk)) throw new DeveloperIosSimulatorError("tool_unavailable", "Unable to verify simulator SDK");
      const target = process.arch === "arm64" ? "arm64-apple-ios17.0-simulator" : "x86_64-apple-ios17.0-simulator";
      refs.push("source-sha256:" + sourceSha256, "xcode:" + version, "sdk:iphonesimulator" + sdk, "target:" + target);
      mkdirSync(bundle);
      writeFileSync(join(directory, "App.swift"), source);
      writeFileSync(join(bundle, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${packageIdentity}</string>
<key>CFBundleExecutable</key><string>LingProject</string>
<key>CFBundleName</key><string>LingProject</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>LSRequiresIPhoneOS</key><true/>
<key>UILaunchScreen</key><dict/>
</dict></plist>`);
      await command("--sdk", "iphonesimulator", "swiftc", "-parse-as-library", "-target", target,
        "-module-name", "LingProject", "-o", join(bundle, "LingProject"), join(directory, "App.swift"));
      const contentSha256 = bundleDigest(bundle);
      refs.push("bundle-sha256:" + contentSha256);
      return Object.freeze({ artifactId: randomUUID(), packageIdentity, contentSha256, createdAt: now() });
    });

    check();
    if (await approveArtifact(structuredClone(project), artifact) !== true) {
      throw new DeveloperIosSimulatorError("authorization_expired", "The simulator installation was not approved");
    }
    check();
    const verifyInstalled = async () => {
      const installed = (await command("simctl", "get_app_container", deviceId, packageIdentity, "app")).trim();
      const applicationRoot = join(sep, "Devices", deviceId, "data", "Containers", "Bundle", "Application") + sep;
      if (!isAbsolute(installed) || !installed.includes(applicationRoot)
        || bundleDigest(installed) !== artifact.contentSha256) mismatch();
    };

    await job(manager, sessionId, "install", artifact, async refs => {
      const devices = JSON.parse(await command("simctl", "list", "devices", deviceId, "--json")).devices;
      const ready = Object.entries(devices).some(([runtime, devices]) => runtime.startsWith("com.apple.CoreSimulator.SimRuntime.iOS-")
        && Array.isArray(devices) && devices.some(device => device.udid === deviceId && device.isAvailable && device.state === "Booted"));
      if (!ready) throw new DeveloperIosSimulatorError("target_changed", "The selected iOS simulator is unavailable");
      if (await command("simctl", "appinfo", deviceId, packageIdentity) !== "absent" || bundleDigest(bundle) !== artifact.contentSha256) mismatch();
      await command("simctl", "install", deviceId, bundle);
      refs.push("install:accepted");
      await verifyInstalled();
      refs.push("installed-sha256:" + artifact.contentSha256);
    });

    await job(manager, sessionId, "launch", artifact, async refs => {
      await verifyInstalled();
      const launch = (await command("simctl", "launch", deviceId, packageIdentity)).trim();
      const prefix = packageIdentity + ": ";
      if (!launch.startsWith(prefix) || !/^[1-9]\d*$/u.test(launch.slice(prefix.length))) {
        throw new DeveloperIosSimulatorError("unknown_outcome", "No process ID was returned for the selected application");
      }
      refs.push("launch-pid:" + launch.slice(prefix.length));
    });

    const test = (last: boolean) => job(manager, sessionId, "test", artifact, async refs => {
      await verifyInstalled();
      const nonce = randomUUID();
      const output = await job(manager, sessionId, "logs", artifact, async logRefs => {
        const text = await command("simctl", "launch", "--console", "--terminate-running-process", deviceId, packageIdentity, "--ling-test", nonce);
        logRefs.push("console-sha256:" + sha256(text), "bytes:" + Buffer.byteLength(text));
        return text;
      });
      refs.push("runtime:completed", "console-sha256:" + sha256(output));
      const lines = output.split(/\r?\n/u).filter(line => line.startsWith("LING_TEST_RESULT "));
      if (lines.length !== 1 || lines[0] !== `LING_TEST_RESULT ${nonce} ${project.expectedTestValue}`) {
        refs.push("verification:failed");
        throw new DeveloperIosSimulatorError("test_failed", "The application did not return the expected test result");
      }
      refs.push("verification:passed");
    }, last);
    await test(false);
    check();
    await test(true);
    return manager.get(sessionId);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
