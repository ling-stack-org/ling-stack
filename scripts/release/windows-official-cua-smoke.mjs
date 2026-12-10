import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  runOwnedWindowsProcess, spawnOwnedWindowsProcess,
} from "../../apps/desktop/scripts/cua-driver-package-atomic-publish.mjs";

const pluginId = "official:cua-driver";
const smokeRunner = fileURLToPath(new URL("../../apps/desktop/tests/run-windows-provider-smoke.mjs", import.meta.url));
const interactiveDesktopProbe = `
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class LingInputDesktop {
  [DllImport("wtsapi32.dll")]
  static extern bool WTSQuerySessionInformation(IntPtr server, int sessionId, int infoClass, out IntPtr buffer, out int bytes);
  [DllImport("wtsapi32.dll")]
  static extern void WTSFreeMemory(IntPtr buffer);
  [DllImport("user32.dll")]
  static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern bool GetUserObjectInformation(IntPtr handle, int index, StringBuilder name, int capacity, out int size);
  [DllImport("user32.dll")]
  static extern bool CloseDesktop(IntPtr desktop);
  public static bool Active(int sessionId) {
    IntPtr buffer;
    int bytes;
    if (!WTSQuerySessionInformation(IntPtr.Zero, sessionId, 8, out buffer, out bytes)) return false;
    try { return bytes >= sizeof(int) && Marshal.ReadInt32(buffer) == 0; }
    finally { WTSFreeMemory(buffer); }
  }
  public static string Name() {
    IntPtr desktop = OpenInputDesktop(0, false, 1);
    if (desktop == IntPtr.Zero) return null;
    try {
      StringBuilder name = new StringBuilder(128);
      int size;
      return GetUserObjectInformation(desktop, 2, name, name.Capacity * sizeof(char), out size) ? name.ToString() : null;
    } finally { CloseDesktop(desktop); }
  }
}
'@
$sessionId = [Diagnostics.Process]::GetCurrentProcess().SessionId
$groups = & (Join-Path $env:SystemRoot 'System32\\whoami.exe') /groups | Out-String
$integritySid = [regex]::Match($groups, 'S-1-16-[0-9]+').Value
@{ userInteractive = [Environment]::UserInteractive; sessionId = $sessionId;
   sessionActive = [LingInputDesktop]::Active($sessionId); inputDesktop = [LingInputDesktop]::Name();
   integritySid = $integritySid } |
  ConvertTo-Json -Compress
`;

export async function smokeWindowsOfficialCua({ executable, userData, workspace, env, powershell, evidencePath }) {
  let report;
  try {
    const session = JSON.parse(powershell(interactiveDesktopProbe, {}, 30_000));
    if (session.userInteractive !== true || !Number.isInteger(session.sessionId) || session.sessionId <= 0
      || session.sessionActive !== true || session.inputDesktop !== "Default") {
      report = { status: "blocked", reason: "unlocked_interactive_desktop_unavailable", session };
      return report;
    }
    report = { status: "failed", session };
    await mkdir(workspace, { recursive: true });
    const installed = await seedOfficialCua({ executable, userData, workspace, env, powershell });
    report.installed = installed;
    const smoke = await runOwnedWindowsProcess(process.execPath, [smokeRunner, "--official-cache"], {
      cwd: workspace,
      env: { ...env, LING_DESKTOP_SMOKE_EXECUTABLE: executable },
      timeout: 240_000,
      maxBuffer: 4 * 1024 * 1024,
      encoding: "utf8",
    });
    if (!smoke.stdout.includes("Windows packaged official-cache unsigned_dev provider lease/child/readiness and A-B capture lifecycle passed")) {
      throw new Error("Installed Cua Driver smoke did not emit its success marker");
    }
    const prefix = "LING_WINDOWS_OFFICIAL_CUA_PROOF=";
    const proofs = smoke.stdout.split(/\r?\n/u).filter(line => line.startsWith(prefix));
    const proof = proofs.length === 1 ? JSON.parse(proofs[0].slice(prefix.length)) : undefined;
    if (proof?.pluginVersion !== installed.version) throw new Error("Windows smoke selected a different Cua Driver package");
    report = { ...report, status: "passed", proof, smoke };
    return report;
  } catch (error) {
    report = { ...report, status: "failed", error: error.message, stdout: error.stdout, stderr: error.stderr };
    console.error("Windows official Cua Driver capture failed:", error.message);
    return report;
  } finally {
    await writeFile(evidencePath, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  }
}

async function seedOfficialCua({ executable, userData, workspace, env, powershell }) {
  const child = await spawnOwnedWindowsProcess(executable, [`--user-data-dir=${userData}`], {
    cwd: workspace, env, standardUser: true, stdio: "ignore",
  });
  let result;
  const finished = new Promise(resolve => {
    child.once("error", error => { result = { error }; resolve(result); });
    child.once("close", (code, signal) => { result = { code, signal }; resolve(result); });
  });
  try {
    const logPath = join(userData, "desktop-startup.log");
    const deadline = Date.now() + 120_000;
    let startup;
    while (Date.now() < deadline && !result) {
      const log = await readFile(logPath, "utf8").catch(error => {
        if (error.code === "ENOENT") return "";
        throw error;
      });
      startup = log.slice(0, log.lastIndexOf("\n") + 1).split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
      if (startup.some(event => event.event === "main_window.loaded")) break;
      if (startup.some(event => event.event === "app.startup_failed")) break;
      await delay(100);
    }
    if (result || !startup?.some(event => event.event === "main_window.loaded")
      || !startup.some(event => event.event === "app.ready" && event.packaged === true)
      || !startup.some(event => event.event === "daemon.connected" && event.ownedByDesktop === true)) {
      throw new Error("Installed Desktop did not open its own daemon and window for Cua Driver installation", { cause: result?.error });
    }
    const { DEFAULT_PLUGIN_CATALOG_URL } = await import("../../packages/daemon/dist/features/plugins/remote-catalog.js");
    const catalog = await pluginRequest("/plugins/catalog", { workspace, env });
    const entry = catalog.catalog?.plugins?.find(plugin => plugin.pluginId === pluginId);
    const artifact = entry?.artifacts.find(item => item.channel === "stable" && item.version === entry.latestStableVersion
      && item.platform === "win32" && item.arch === "x64");
    if (catalog.signatureVerified !== true || catalog.catalogUrl !== DEFAULT_PLUGIN_CATALOG_URL
      || !artifact?.runtimeChecksumSignature) throw new Error("Desktop did not verify the official Windows Cua Driver catalog entry");
    const { package: installed } = await pluginRequest(`/plugins/${encodeURIComponent(pluginId)}/install-remote`, {
      workspace, env, body: { version: artifact.version, channel: "stable" },
    });
    if (installed?.pluginId !== pluginId || installed.sourceKind !== "official-remote" || installed.status !== "installed"
      || installed.version !== artifact.version || installed.previousVersion !== undefined || installed.artifactId !== artifact.artifactId
      || installed.packageHash !== artifact.sha256 || installed.catalogVersion !== catalog.catalog.generatedAt) {
      throw new Error("Installed Cua Driver does not match the verified catalog artifact in the fresh profile");
    }
    powershell(`
$ErrorActionPreference = 'Stop'
$children = @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $env:LING_SEED_OWNER_PID" |
  Where-Object { $_.ExecutablePath -eq $env:LING_SEED_EXECUTABLE })
if ($children.Count -ne 1) { throw 'Installed Desktop process ownership could not be established' }
$desktop = Get-Process -Id $children[0].ProcessId
if (-not $desktop.CloseMainWindow()) { throw 'Installed Desktop window could not be closed' }
`, { LING_SEED_OWNER_PID: String(child.pid), LING_SEED_EXECUTABLE: executable }, 30_000);
    const exit = await Promise.race([finished, delay(30_000, null, { ref: false })]);
    if (exit?.code !== 0) throw new Error("Installed Desktop did not exit normally after Cua Driver installation", { cause: exit?.error });
    return { ...installed, catalogUrl: catalog.catalogUrl, signatureVerified: true };
  } finally {
    if (!result) {
      child.kill("SIGKILL");
      if (!await Promise.race([finished, delay(5_000, null, { ref: false })])) {
        throw new Error("Could not stop the installed Desktop seed process");
      }
    }
  }
}

async function pluginRequest(path, { workspace, env, body }) {
  const url = new URL(path, env.LING_STACK_DAEMON_URL);
  url.searchParams.set("cwd", workspace);
  const response = await fetch(url, {
    ...(body ? { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
    redirect: "error", signal: AbortSignal.timeout(120_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Installed Desktop plugin request failed (${response.status}): ${text}`);
  return JSON.parse(text);
}
