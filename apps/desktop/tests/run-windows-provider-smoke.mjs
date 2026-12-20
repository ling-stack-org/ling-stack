import electronPath from "electron";
import { extractFile } from "@electron/asar";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertWindowsBundledRuntimeProof,
  parseExactWindowsProviderTarget,
  parseWindowsBundledProviderActivation,
  parseWindowsBundledProviderRuntimeProof,
  parseWindowsProviderHealthReport,
} from "./windows-provider-smoke-support.mjs";
import { spawnOwnedWindowsProcess } from "../scripts/cua-driver-package-atomic-publish.mjs";
import { cuaDriverArtifactLayoutFor } from "../shared/cua-driver-artifact-layout.mjs";
import { CUA_DRIVER_PACKAGE_REVISION } from "../scripts/cua-driver-package-staging-contract.mjs";
import { cuaDriverCatalogExecutablePath, cuaDriverCatalogProviderVersion } from "../shared/cua-driver-catalog-source-seal.mjs";
import {
  CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY,
  validateCuaDriverPackageAuthority,
} from "../shared/cua-driver-package-authority-contract.mjs";

const TARGET_CLOSE_REQUEST_MARKER = "Ling Stack Desktop Windows provider current target close requested";
const DESKTOP_REVISION_A_LIVE_MARKER = "Ling Stack Desktop Windows provider descriptor A live";
const DESKTOP_REVISION_B_LIVE_MARKER = "Ling Stack Desktop Windows provider descriptor B live";
const OLD_TARGET_ISOLATED_MARKER = "Ling Stack Desktop Windows provider old target close isolated";
const RESTART_REQUESTED_MARKER = "Ling Stack Desktop Windows provider restart requested";
const DESCRIPTOR_REPLAY_LIVE_MARKER = "Ling Stack Desktop Windows provider descriptor replay live";
const BUNDLED_RUNTIME_READY_MARKER = "Ling Stack Desktop Windows bundled provider runtime ready";
const STALLED_RUNTIME_RUNNING_MARKER = "Ling Stack Desktop Windows provider stalled runtime still running";
const SUCCESS_MARKER = "Ling Stack Desktop Windows provider capture lifecycle passed";
const desktopRoot = dirname(dirname(fileURLToPath(import.meta.url)));

if (process.platform !== "win32") {
  console.log(
    "SKIP: Windows provider Computer Use smoke requires an unlocked interactive win32 desktop; " +
    "the direct electronSourceId smoke is separate evidence.",
  );
} else {
  try {
    await runWindowsProviderSmoke();
  } catch (error) {
    console.error(
      "Windows provider Computer Use smoke failed:",
      error instanceof Error ? error.message : String(error),
    );
    process.exitCode = 1;
  }
}

async function runWindowsProviderSmoke() {
  const targetAUserDataDirectory = await mkdtemp(join(tmpdir(), "ling-windows-provider-target-a-"));
  const targetBUserDataDirectory = await mkdtemp(join(tmpdir(), "ling-windows-provider-target-b-"));
  const desktopUserDataDirectory = await realpath(await mkdtemp(join(tmpdir(), "ling-windows-provider-desktop-")));
  let targetA;
  let targetB;
  let desktop;
  let smokeFailed = false;
  try {
    const packagedExecutable = process.env.LING_DESKTOP_SMOKE_EXECUTABLE?.trim();
    if (!packagedExecutable) {
      throw new Error("windows_provider_smoke_packaged_desktop_required");
    }
    const resourcesPath = join(dirname(packagedExecutable), "resources");
    const officialRuntime = process.argv.includes("--official-cache")
      ? await resolveOfficialCacheProvider(resourcesPath)
      : undefined;
    const providerCommand = officialRuntime?.executablePath ?? await resolveProviderCommand();
    const expectedProviderPath = officialRuntime?.executablePath ?? join(
      resourcesPath, "providers", "cua-driver", CUA_DRIVER_PACKAGE_REVISION,
      cuaDriverArtifactLayoutFor("win32-x64").packagedExecutableRelativePath,
    );
    if (
      normalizeWindowsPath(providerCommand) !==
      normalizeWindowsPath(expectedProviderPath)
    ) {
      throw new Error("windows_provider_smoke_expected_provider_not_packaged");
    }
    const health = await readProviderHealth(providerCommand, officialRuntime?.providerVersion);
    process.stdout.write(`Windows provider health passed (${health.driverVersion})\n`);

    targetA = await startTarget("A", targetAUserDataDirectory);
    const targetAPid = await waitForTargetPid(targetA, "A");
    targetB = await startTarget("B", targetBUserDataDirectory);
    const targetBPid = await waitForTargetPid(targetB, "B");
    const [targetAIdentity, targetBIdentity] = await Promise.all([
      waitForExactProviderTarget(providerCommand, targetAPid, 15_000),
      waitForExactProviderTarget(providerCommand, targetBPid, 15_000),
    ]);
    assertIndependentProviderTargets(targetAIdentity, targetBIdentity);
    const daemonPort = await availablePort();
    const workspaceCwd = officialRuntime ? join(desktopUserDataDirectory, "workspace") : dirname(dirname(desktopRoot));
    const desktopEnvironment = { ...process.env };
    delete desktopEnvironment.LING_CUA_DRIVER_COMMAND;
    delete desktopEnvironment.LING_CUA_DRIVER_SMOKE_EXPECTED_COMMAND;
    const startDesktop = async (descriptor, restartPhase = false) => {
      const phase = restartPhase ? "restart" : "initial";
      const commandDirectory = join(desktopUserDataDirectory, "windows-provider-smoke", phase);
      await mkdir(commandDirectory, { recursive: true });
      const observed = observeChild(await spawnOwnedWindowsProcess(
        packagedExecutable,
        [
          "--ling-desktop-smoke-headless",
          "--ling-desktop-windows-provider-capture-smoke",
          restartPhase ? "--ling-desktop-windows-provider-capture-restart-phase"
            : "--ling-desktop-windows-provider-capture-restart-smoke",
          `--user-data-dir=${desktopUserDataDirectory}`,
        ],
        {
          cwd: desktopRoot,
          env: {
            ...desktopEnvironment,
            LING_DESKTOP_WINDOWS_PROVIDER_DESCRIPTOR: JSON.stringify(descriptor),
            LING_STACK_DAEMON_URL: `http://127.0.0.1:${daemonPort}`,
            LING_STACK_DEFAULT_WORKSPACE_CWD: workspaceCwd,
          },
          standardUser: true,
          stdio: ["ignore", "pipe", "pipe"],
        },
      ));
      observed.commandDirectory = commandDirectory;
      return observed;
    };
    desktop = await startDesktop(targetAIdentity);
    const firstBundledActivation = await waitForBundledProviderActivation({
      daemonPort,
      workspaceCwd,
      desktop,
      timeoutMs: 45_000,
      officialRuntime,
    });
    await sendDesktopCommand(desktop, { type: "provider_activated" });
    const firstRuntimeProof = assertWindowsBundledRuntimeProof({
      activation: firstBundledActivation,
      proof: await waitForBundledRuntimeProof(desktop, 45_000, officialRuntime),
      target: targetAIdentity,
      expectedExecutablePath: expectedProviderPath,
      officialRuntime,
    });

    await waitForMarker(desktop, DESKTOP_REVISION_A_LIVE_MARKER, 30_000);
    await sendDesktopCommand(desktop, {
      type: "replace_descriptor",
      descriptor: targetBIdentity,
    });
    await waitForMarker(desktop, DESKTOP_REVISION_B_LIVE_MARKER, 30_000);
    await requestTargetClose(targetA, "A");
    await sendDesktopCommand(desktop, { type: "old_target_closed" });
    await waitForMarker(desktop, OLD_TARGET_ISOLATED_MARKER, 30_000);
    await sendDesktopCommand(desktop, { type: "restart_desktop" });
    await waitForMarker(desktop, RESTART_REQUESTED_MARKER, 30_000);
    const firstDesktop = desktop;
    const firstResult = await waitForExit(firstDesktop, positiveInteger(process.env.LING_DESKTOP_SMOKE_TIMEOUT_MS, 45_000));
    const firstOutput = `${firstDesktop.stdout}\n${firstDesktop.stderr}`;
    if (firstResult.exitCode !== 0) {
      throw new Error(`desktop_restart_exit:${firstResult.exitCode ?? firstResult.signal ?? "unknown"}\n${firstOutput}`);
    }
    await waitForWindowsProcessExit(firstRuntimeProof.providerProcessId, 5_000);
    desktop = await startDesktop({ ...targetBIdentity, revision: 2 }, true);
    const restartedBundledActivation = await waitForBundledProviderActivation({
      daemonPort,
      workspaceCwd,
      desktop,
      timeoutMs: 45_000,
      officialRuntime,
    });
    await sendDesktopCommand(desktop, { type: "provider_activated" });
    const restartedRuntimeProof = assertWindowsBundledRuntimeProof({
      activation: restartedBundledActivation,
      proof: await waitForBundledRuntimeProof(desktop, 45_000, officialRuntime),
      target: targetBIdentity,
      expectedExecutablePath: expectedProviderPath,
      officialRuntime,
    });
    if (
      restartedBundledActivation.desktopInstanceId ===
      firstBundledActivation.desktopInstanceId
    ) {
      throw new Error("windows_provider_smoke_bundled_runtime_not_rotated");
    }
    if (
      restartedRuntimeProof.providerProcessId === firstRuntimeProof.providerProcessId
      || restartedRuntimeProof.providerChildInstanceNonceSha256 ===
        firstRuntimeProof.providerChildInstanceNonceSha256
    ) {
      throw new Error("windows_provider_smoke_bundled_child_not_rotated");
    }
    await waitForMarker(desktop, DESCRIPTOR_REPLAY_LIVE_MARKER, 30_000);
    await waitForMarker(desktop, TARGET_CLOSE_REQUEST_MARKER, 30_000);
    await requestTargetClose(targetB, "B");
    await waitForMarker(desktop, STALLED_RUNTIME_RUNNING_MARKER, 30_000);
    const result = await waitForExit(desktop, positiveInteger(process.env.LING_DESKTOP_SMOKE_TIMEOUT_MS, 45_000));
    const output = `${firstOutput}\n${desktop.stdout}\n${desktop.stderr}`;
    if (result.exitCode !== 0) {
      throw new Error(`desktop_exit:${result.exitCode ?? result.signal ?? "unknown"}\n${output}`);
    }
    if (!output.includes(SUCCESS_MARKER)) {
      throw new Error(`desktop_success_marker_missing\n${output}`);
    }
    if (officialRuntime) {
      console.log(`LING_WINDOWS_OFFICIAL_CUA_PROOF=${JSON.stringify({
        pluginVersion: officialRuntime.version,
        firstRuntimeProof,
        restartedRuntimeProof,
      })}`);
    }
    const providerSource = officialRuntime ? "official-cache unsigned_dev" : "bundled";
    process.stdout.write(
      `Desktop Windows packaged ${providerSource} provider lease/child/readiness and A-B capture lifecycle passed (${firstBundledActivation.toolCount}/${restartedBundledActivation.toolCount} tools)\n`,
    );
  } catch (error) {
    smokeFailed = true;
    if (desktop) {
      const startup = await readDesktopStartupLog(desktop);
      const providerDiagnostics = startup.split(/\r?\n/u)
        .filter((line) => /"event":"(?:desktop_runtime\.cua_driver_|app\.(?:startup|shutdown)_failed|computer_use\.)/u.test(line))
        .slice(-45);
      if (providerDiagnostics.length > 0) console.error(providerDiagnostics.join("\n"));
      if (desktop.stdout) console.error(desktop.stdout.slice(-8_000));
      if (desktop.stderr) console.error(desktop.stderr.slice(-8_000));
    }
    throw error;
  } finally {
    try {
      if (desktop) await terminateObservedChild(desktop);
      if (targetA) await terminateObservedChild(targetA, true);
      if (targetB) await terminateObservedChild(targetB, true);
      await Promise.all([targetAUserDataDirectory, targetBUserDataDirectory, desktopUserDataDirectory].map(directory =>
        rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 }),
      ));
    } catch (error) {
      if (!smokeFailed) throw error;
      console.error("Windows provider smoke cleanup failed:", error);
    }
  }
}

async function waitForBundledRuntimeProof(desktop, timeoutMs, officialRuntime) {
  const deadline = Date.now() + timeoutMs;
  let lastFailure = "runtime_proof_not_emitted";
  while (Date.now() < deadline) {
    if (desktop.result) {
      throw new Error(
        `windows_provider_smoke_desktop_exited_before_runtime_proof:${desktop.result.exitCode ?? desktop.result.signal ?? "unknown"}\n${await readDesktopStartupLog(desktop)}\n${desktop.stdout}\n${desktop.stderr}`,
      );
    }
    if (desktop.stdout.includes(BUNDLED_RUNTIME_READY_MARKER)) {
      try {
        return parseWindowsBundledProviderRuntimeProof(desktop.stdout, officialRuntime);
      } catch (error) {
        lastFailure = error instanceof Error ? error.message : String(error);
      }
    }
    await delay(20);
  }
  throw new Error(
    `windows_provider_smoke_runtime_proof_timeout:${lastFailure}\n${desktop.stdout}\n${desktop.stderr}`,
  );
}

async function waitForWindowsProcessExit(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (windowsProcessExists(pid)) {
    if (Date.now() >= deadline) {
      throw new Error(`windows_provider_smoke_old_child_still_running:${pid}`);
    }
    await delay(20);
  }
}

function windowsProcessExists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== "ESRCH";
  }
}

async function waitForBundledProviderActivation({
  daemonPort,
  workspaceCwd,
  desktop,
  timeoutMs,
  officialRuntime,
}) {
  const url = new URL(
    `/plugins/${encodeURIComponent("official:cua-driver")}/enable`,
    `http://127.0.0.1:${daemonPort}`,
  );
  url.searchParams.set("cwd", workspaceCwd);
  const deadline = Date.now() + timeoutMs;
  let lastFailure = "daemon_not_ready";
  while (Date.now() < deadline) {
    if (desktop.result) {
      throw new Error(
        `windows_provider_smoke_desktop_exited_before_bundled_activation:${desktop.result.exitCode ?? desktop.result.signal ?? "unknown"}\n${await readDesktopStartupLog(desktop)}\n${desktop.stdout}\n${desktop.stderr}`,
      );
    }
    try {
      const response = await fetch(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      });
      const bodyText = await response.text();
      let body;
      try {
        body = JSON.parse(bodyText);
      } catch {
        throw new Error("windows_bundled_provider_activation_json_invalid");
      }
      if (response.ok) {
        try {
          return parseWindowsBundledProviderActivation(body, officialRuntime);
        } catch (error) {
          if (error instanceof Error && error.message === "windows_bundled_provider_activation_not_ready") {
            lastFailure = `${response.status}:${error.message}:${bodyText}`;
            await delay(100);
            continue;
          }
          throw error;
        }
      }
      lastFailure = `${response.status}:${body?.error ?? "unknown"}`;
      if (
        response.status !== 409 ||
        ![
          "cua_desktop_lease_unavailable",
          "cua_driver_activation_stale",
        ].includes(body?.error)
      ) {
        throw new Error(
          `windows_bundled_provider_activation_failed:${lastFailure}:${bodyText}`,
        );
      }
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith("windows_bundled_provider_activation_")
      ) {
        throw error;
      }
      lastFailure = error instanceof Error ? error.message : String(error);
    }
    await delay(100);
  }
  throw new Error(
    `windows_bundled_provider_activation_timeout:${lastFailure}\n${desktop.stdout}\n${desktop.stderr}`,
  );
}

async function readDesktopStartupLog(desktop) {
  const userDataArgument = desktop.child.spawnargs.find((argument) => argument.startsWith("--user-data-dir="));
  if (!userDataArgument) return "desktop_startup_log_unavailable";
  const userData = userDataArgument.slice("--user-data-dir=".length);
  return await readFile(join(userData, "desktop-startup.log"), "utf8").catch((error) =>
    error?.code === "ENOENT" ? "desktop_startup_log_missing" : `desktop_startup_log_read_failed:${error.message}`,
  );
}

async function readProviderHealth(command, expectedProviderVersion) {
  const result = await runFiniteProcess(command, ["call", "health_report"], 10_000);
  if (result.exitCode !== 0) {
    throw new Error(`windows_provider_smoke_health_failed:${result.exitCode ?? result.signal ?? "unknown"}\n${result.stderr}`);
  }
  return parseWindowsProviderHealthReport(result.stdout, expectedProviderVersion);
}

async function startTarget(label, userDataDirectory) {
  const observed = observeChild(await spawnOwnedWindowsProcess(electronPath, [
    join(desktopRoot, "tests", "windows-provider-target"),
    `--user-data-dir=${userDataDirectory}`,
    `--ling-windows-provider-target-label=${label}`,
  ], {
    cwd: desktopRoot,
    env: process.env,
    standardUser: true,
    stdio: ["ignore", "pipe", "pipe"],
  }));
  observed.closeRequestPath = join(userDataDirectory, "windows-provider-smoke-close");
  return observed;
}

async function waitForTargetPid(target, label) {
  if (!target.child.pid) {
    throw new Error(`windows_provider_smoke_target_${label.toLowerCase()}_pid_missing`);
  }
  await waitForMarker(target, `Ling Windows provider smoke target ${label} ready`, 15_000);
  const match = target.stdout.match(new RegExp(`Ling Windows provider smoke target ${label} ready pid=(\\d+)`, "u"));
  const providerTargetPid = Number(match?.[1]);
  if (!Number.isSafeInteger(providerTargetPid) || providerTargetPid <= 0) {
    throw new Error(`windows_provider_smoke_target_${label.toLowerCase()}_pid_marker_missing`);
  }
  return providerTargetPid;
}

function assertIndependentProviderTargets(targetA, targetB) {
  if (
    targetA.processId === targetB.processId
    || targetA.nativeWindowId === targetB.nativeWindowId
  ) {
    throw new Error("windows_provider_smoke_targets_not_independent");
  }
}

async function resolveProviderCommand() {
  const { resolveCuaDriverCommand } = await import(
    "../../../packages/daemon/dist/features/plugins/presets.js"
  );
  const expectedCommand =
    process.env.LING_CUA_DRIVER_SMOKE_EXPECTED_COMMAND?.trim();
  const explicitCommand =
    expectedCommand || process.env.LING_CUA_DRIVER_COMMAND?.trim();
  const resolution = resolveCuaDriverCommand(explicitCommand ? { command: explicitCommand } : {});
  if (!resolution.ok || !resolution.command) {
    throw new Error("windows_provider_smoke_cua_driver_not_found");
  }
  return resolution.command;
}

async function resolveOfficialCacheProvider(resourcesPath) {
  if (!process.env.LING_STACK_HOME?.trim()) {
    throw new Error("windows_provider_smoke_official_cache_requires_isolated_ling_home");
  }
  const metadata = JSON.parse(extractFile(join(resourcesPath, "app.asar"), "package.json").toString("utf8"));
  const authority = validateCuaDriverPackageAuthority(metadata[CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY]);
  if (!authority.providerExpected || authority.providerSource !== "official-cache"
    || authority.platform !== "win32" || authority.signingTier !== "unsigned_dev"
    || typeof metadata.version !== "string") {
    throw new Error("windows_provider_smoke_expected_official_unsigned_package");
  }
  const { readVerifiedOfficialPluginRuntime } = await import("@ling-stack/core/official-plugin-runtime");
  const layout = cuaDriverArtifactLayoutFor("win32-x64");
  const runtime = await readVerifiedOfficialPluginRuntime({
    pluginId: "official:cua-driver",
    lingVersion: metadata.version,
    platform: "win32",
    arch: "x64",
    executable: version => cuaDriverCatalogExecutablePath(version, layout.packagedExecutableRelativePath),
  });
  if (!runtime) throw new Error("windows_provider_smoke_verified_official_cache_missing");
  const providerVersion = cuaDriverCatalogProviderVersion(runtime.version);
  const providerRoot = `runtime/providers/cua-driver/${providerVersion}-ling.1`;
  const executable = cuaDriverCatalogExecutablePath(runtime.version, layout.packagedExecutableRelativePath);
  return {
    providerVersion,
    executablePath: runtime.executablePath,
    executableSha256: runtime.runtimeChecksums[executable],
    lockDigest: runtime.runtimeChecksums[`${providerRoot}/provider-lock.json`],
    sealDigest: runtime.runtimeChecksums[`${providerRoot}/${layout.providerSealRelativePath}`],
    version: runtime.version,
  };
}

async function waitForExactProviderTarget(command, targetPid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const result = await runFiniteProcess(
      command,
      ["call", "list_windows", JSON.stringify({ pid: targetPid })],
      10_000,
    );
    if (result.exitCode !== 0) {
      throw new Error(`windows_provider_smoke_list_windows_failed:${result.exitCode ?? result.signal ?? "unknown"}`);
    }
    try {
      return parseExactWindowsProviderTarget(result.stdout, targetPid);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "windows_provider_smoke_target_not_found") {
        throw error;
      }
      if (Date.now() >= deadline) {
        throw error;
      }
      await delay(100);
    }
  }
}

async function requestTargetClose(target, label) {
  if (target.child.exitCode !== null || target.child.signalCode !== null) {
    throw new Error(`windows_provider_smoke_target_${label.toLowerCase()}_closed_early`);
  }
  await writeFile(target.closeRequestPath, "", { flag: "wx" });
  await waitForMarker(
    target,
    `Ling Windows provider smoke target ${label} close accepted`,
    5_000,
  );
  const result = await waitForExit(target, 5_000);
  if (result.exitCode !== 0) {
    throw new Error(`windows_provider_smoke_target_${label.toLowerCase()}_close_failed:${result.exitCode ?? result.signal ?? "unknown"}`);
  }
  if (!target.stdout.includes(`Ling Windows provider smoke target ${label} closed`)) {
    throw new Error(`windows_provider_smoke_target_${label.toLowerCase()}_close_ack_missing`);
  }
}

async function sendDesktopCommand(desktop, command) {
  const path = join(desktop.commandDirectory, `${command.type}.json`);
  const pending = `${path}.tmp`;
  await writeFile(pending, `${JSON.stringify(command)}\n`, { flag: "wx" });
  await rename(pending, path);
}

function observeChild(child) {
  const observed = {
    child,
    stdout: "",
    stderr: "",
    result: undefined,
  };
  child.stdout?.setEncoding("utf8");
  child.stderr?.setEncoding("utf8");
  child.stdout?.on("data", (chunk) => {
    observed.stdout = boundedAppend(observed.stdout, chunk);
  });
  child.stderr?.on("data", (chunk) => {
    observed.stderr = boundedAppend(observed.stderr, chunk);
  });
  child.once("close", (exitCode, signal) => {
    observed.result = { exitCode, signal };
  });
  return observed;
}

async function waitForMarker(observed, marker, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (!observed.stdout.includes(marker)) {
    if (observed.result) {
      throw new Error(
        `process_exited_before_marker:${marker}:${observed.result.exitCode ?? observed.result.signal ?? "unknown"}\n` +
        `${observed.stdout}\n${observed.stderr}`,
      );
    }
    if (Date.now() >= deadline) {
      throw new Error(`process_marker_timeout:${marker}\n${observed.stdout}\n${observed.stderr}`);
    }
    await delay(20);
  }
}

async function waitForExit(observed, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (!observed.result) {
    if (Date.now() >= deadline) {
      throw new Error(`process_exit_timeout\n${observed.stdout}\n${observed.stderr}`);
    }
    await delay(20);
  }
  return observed.result;
}

async function terminateObservedChild(observed, requestGracefulClose = false) {
  if (observed.result) {
    return;
  }
  if (requestGracefulClose && observed.closeRequestPath) {
    try {
      await writeFile(observed.closeRequestPath, "", { flag: "a" });
      await waitForExit(observed, 1_000);
      return;
    } catch {
      // Fall through to the native Job Object owner.
    }
  }
  let killError;
  try {
    observed.child.kill("SIGKILL");
  } catch (error) {
    killError = error;
  }
  try {
    await waitForExit(observed, 5_000);
  } catch (error) {
    throw new AggregateError(
      [error, ...(killError ? [killError] : [])],
      `windows_provider_smoke_cleanup_failed:${observed.child.pid ?? "unknown"}\n${observed.stdout}\n${observed.stderr}`,
    );
  }
}

async function runFiniteProcess(executable, args, timeoutMs) {
  const observed = observeChild(await spawnOwnedWindowsProcess(executable, args, {
    cwd: desktopRoot,
    env: {
      ...process.env,
      CUA_DRIVER_RS_TELEMETRY_ENABLED: "false",
    },
    standardUser: true,
    stdio: ["ignore", "pipe", "pipe"],
  }));
  try {
    const result = await waitForExit(observed, timeoutMs);
    return { ...result, stdout: observed.stdout, stderr: observed.stderr };
  } catch (error) {
    let cleanupError;
    try {
      observed.child.kill("SIGKILL");
      await waitForExit(observed, 5_000);
    } catch (failure) {
      cleanupError = failure;
    }
    if (cleanupError) {
      throw new AggregateError([error, cleanupError], "windows_provider_smoke_finite_process_cleanup_failed");
    }
    throw error;
  }
}

async function availablePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : undefined;
      server.close((error) => {
        if (error) {
          reject(error);
        } else if (!port) {
          reject(new Error("windows_provider_smoke_port_unavailable"));
        } else {
          resolvePort(port);
        }
      });
    });
  });
}

function boundedAppend(current, chunk) {
  const next = `${current}${String(chunk)}`;
  return next.length <= 100_000 ? next : next.slice(-100_000);
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizeWindowsPath(value) {
  return resolve(value).replaceAll("\\", "/").toLowerCase();
}

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}
