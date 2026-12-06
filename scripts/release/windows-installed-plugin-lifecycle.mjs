import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const [executable, reportPath] = process.argv.slice(2);
const report = {
  status: "failed",
  sourceSha: process.env.DESKTOP_SOURCE_SHA,
  scope: "Installed Windows Desktop, canonical plugin catalog, and fresh user profile",
  office: "Native helper status and process; workbook operations are outside this probe",
  chrome: "Native Host registration; browser extension operations are outside this probe",
  cua: "Provider process and Desktop lease; window capture has a separate probe",
  rollbackTransport: "Process-local DNS denial for the canonical catalog and GitHub Release downloads",
  launches: [],
};
const office = "official:office-documents", chrome = "official:chrome-browser", cua = "official:cua-driver";
const extensionId = "mbmlnnfhebclljonhedpjghbhibfapei";
const plugins = [
  { id: office, releases: ["v0.1.0", "v0.1.1"], executable: "runtime/office-driver/win32-x64/ling-office-driver.exe" },
  { id: chrome, releases: ["v0.1.1", "v0.1.2"], executable: "runtime/ling-browser-host.exe" },
  { id: cua, releases: ["v0.2.2", "v0.2.3"], executable: "runtime/providers/cua-driver/0.8.3-ling.1/win32-x64/payload/ling-cua-driver.exe" },
];
const windowsKeys = ["Google\\Chrome", "Chromium"].map(browser =>
  `HKCU:\\Software\\${browser}\\NativeMessagingHosts\\com.lingstack.browser`);
const originalEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  !/^(?:LING_|(?:HTTPS?|ALL|NO)_PROXY$|NODE_OPTIONS$|ELECTRON_RUN_AS_NODE$)/iu.test(name)));
let temporary, ownManifest;

try {
  assert.ok(process.platform === "win32" && process.arch === "x64" && process.env.GITHUB_ACTIONS === "true"
    && process.env.RUNNER_ENVIRONMENT === "github-hosted" && process.env.RUNNER_TEMP,
  "Use a fresh GitHub-hosted Windows x64 runner");
  assert.ok(executable && reportPath && [executable, reportPath].every(isAbsolute),
    "Supply absolute paths to the installed executable and the evidence file");
  assert.equal(basename(executable), "Ling Stack.exe");
  assert.ok((await lstat(join(dirname(executable), "Uninstall Ling Stack.exe"))).isFile(), "Use the NSIS-installed app");
  assert.deepEqual(readHostRegistration(), [], "Chrome Native Messaging registration already exists on this runner");
  const sourceImport = path => import(pathToFileURL(join(repo, path)).href);
  const { spawnOwnedWindowsProcess } = await sourceImport("apps/desktop/scripts/cua-driver-package-atomic-publish.mjs");
  const { readVerifiedOfficialPluginRuntime } = await sourceImport("packages/core/dist/official-plugin-runtime.js");
  const { DEFAULT_PLUGIN_CATALOG_URL } = await sourceImport("packages/daemon/dist/features/plugins/remote-catalog.js");
  const { CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY, validateCuaDriverPackageAuthority } =
    await sourceImport("apps/desktop/shared/cua-driver-package-authority-contract.mjs");
  const { extractFile } = createRequire(join(repo, "apps/desktop/package.json"))("@electron/asar");
  const metadata = JSON.parse(extractFile(join(dirname(executable), "resources", "app.asar"), "package.json"));
  const authority = validateCuaDriverPackageAuthority(metadata[CUA_DRIVER_PACKAGE_AUTHORITY_METADATA_KEY]);
  assert.equal(metadata.lingPluginResourceMode, "on-demand");
  assert.equal(authority.providerSource, "official-cache");
  assert.equal(authority.platform, "win32");
  assert.equal(authority.signingTier, "unsigned_dev");
  report.desktopVersion = metadata.version;
  report.desktopExecutable = await realpath(executable);
  const pins = JSON.parse(await readFile(new URL("./windows-installed-plugin-lifecycle-pins.json", import.meta.url), "utf8"));
  temporary = await realpath(await mkdtemp(join(process.env.RUNNER_TEMP, "ling-plugin-lifecycle-")));
  const lingHome = join(temporary, "ling-home");
  const userData = join(temporary, "user-data");
  const workspace = join(temporary, "workspace");
  const localAppData = join(temporary, "local-app-data");
  ownManifest = join(localAppData, "Ling Stack", "browser-host", "com.lingstack.browser.json");
  await Promise.all([workspace, userData, localAppData].map(path => mkdir(path)));
  const log = join(userData, "desktop-startup.log");
  let catalog;
  const byPhase = plugins.map(plugin => plugin.releases.map(tag => reviewedPin(pins, plugin.id, tag)));
  const artifacts = new Map();

  await launch("first download", {}, async ask => {
    catalog = await ask("/plugins/catalog");
    verifyCatalog(catalog, DEFAULT_PLUGIN_CATALOG_URL, byPhase, artifacts);
    report.catalog = { url: catalog.catalogUrl, signatureVerified: true, generatedAt: catalog.catalog.generatedAt };
    const phase = { versions: [] };
    report.launches.at(-1).checks = phase;
    for (const plugin of plugins) {
      const artifact = getArtifact(plugin, 0);
      const record = await install(ask, artifact);
      assert.equal(record.previousVersion, undefined, `${plugin.id} cache was not fresh`);
      phase.versions.push({ id: plugin.id, version: record.version, sha256: record.packageHash });
    }
    await ask(route(office, "enable"), "POST");
    await ask(route(chrome, "enable"), "POST");
  });

  await launch("restart and update", {}, async (ask, ownerPid) => {
    const current = await verifyRuntime(ask, ownerPid, 0);
    const updates = [];
    report.launches.at(-1).checks = { current, updates };
    for (const plugin of plugins) {
      const initial = getArtifact(plugin, 0), latest = getArtifact(plugin, 1);
      const update = await ask(route(plugin.id, "check-update"), "POST");
      assert.equal(update.signatureVerified, true);
      assert.equal(update.catalogUrl, DEFAULT_PLUGIN_CATALOG_URL);
      assert.equal(update.currentVersion, initial.version);
      assert.equal(update.latestVersion, latest.version);
      assert.equal(update.artifact.sha256, latest.sha256);
      assert.equal(update.updateAvailable, true);
      const record = await install(ask, latest);
      assert.equal(record.previousVersion, initial.version, `${plugin.id} lost its rollback version`);
      updates.push({ id: plugin.id, version: record.version, previousVersion: record.previousVersion, sha256: record.packageHash });
    }
  });

  const deniedLookups = join(temporary, "denied-lookups.jsonl");
  const preload = join(temporary, "deny-plugin-downloads.cjs");
  await writeFile(preload, offlinePreloadSource(), { flag: "wx" });
  await writeFile(deniedLookups, "", { flag: "wx" });
  // Plugin downloads pin their own undici Dispatcher and ignore environment proxies.
  const offline = { NODE_OPTIONS: `--require="${preload.replaceAll("\\", "/")}"`, LING_TEST_CATALOG_DENIED_LOOKUPS: deniedLookups };
  const readDenied = async () => (await readFile(deniedLookups, "utf8")).split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
  await launch("updated restart and rollback with catalog blocked", offline, async (ask, ownerPid) => {
    const before = (await readDenied()).length;
    const denied = await ask("/plugins/catalog", "GET", undefined, true);
    assert.equal(denied.ok, false, "Canonical catalog was still reachable");
    const deniedCatalogLookups = (await readDenied()).slice(before);
    const daemonPid = report.launches.at(-1).startup.find(event => event.event === "daemon.spawned")?.pid;
    assert.ok(deniedCatalogLookups.some(entry => entry.pid === daemonPid && entry.host === new URL(DEFAULT_PLUGIN_CATALOG_URL).hostname),
      "The packaged daemon did not encounter the process-local catalog DNS denial");
    const current = await verifyRuntime(ask, ownerPid, 1);
    const rollbacks = [];
    report.launches.at(-1).checks = { current, catalogBlockedStatus: denied.status, deniedCatalogLookups, rollbacks };
    const baseline = (await readDenied()).length;
    for (const plugin of plugins) {
      const { package: record } = await ask(route(plugin.id, "rollback"), "POST");
      const initial = getArtifact(plugin, 0);
      assertPackage(record, initial);
      rollbacks.push({ id: plugin.id, version: record.version, sha256: record.packageHash });
    }
    assert.deepEqual((await readDenied()).slice(baseline), [],
      "Rollback attempted a catalog or Release download");
  });
  await launch("restart using rolled back cache with catalog blocked", offline, async (ask, ownerPid) => {
    report.launches.at(-1).checks = { current: await verifyRuntime(ask, ownerPid, 0) };
  });
  report.status = "passed";

  function getArtifact(plugin, index) {
    return artifacts.get(`${plugin.id}/${plugin.releases[index].slice(1)}`);
  }

  async function install(ask, artifact) {
    const { package: record } = await ask(route(artifact.pluginId, "install-remote"), "POST",
      { version: artifact.version, channel: "stable" });
    assertPackage(record, artifact);
    assert.equal(record.catalogVersion, catalog.catalog.generatedAt);
    return record;
  }

  async function verifyRuntime(ask, ownerPid, phase) {
    const observations = {};
    for (const plugin of plugins) {
      const artifact = getArtifact(plugin, phase);
      const { plugin: view } = await ask(route(plugin.id));
      assertPackage(view.package, artifact);
      const runtime = await readVerifiedOfficialPluginRuntime({
        pluginId: plugin.id, lingVersion: metadata.version, executable: plugin.executable, platform: "win32", arch: "x64",
        cacheDir: join(lingHome, "plugins", "cache"),
      });
      assert.equal(runtime?.version, artifact.version);
      observations[plugin.id] = {
        version: runtime.version, artifactSha256: artifact.sha256, executable: runtime.executablePath,
        executableSha256: runtime.runtimeChecksums[plugin.executable],
      };
      if (plugin.id === office) {
        const { health } = await ask(route(office, "check"), "POST");
        assert.equal(health.details.helperVersion, artifact.version);
        assert.equal(health.details.platform, "win32");
        assert.ok(["office_missing", "application_not_running", "ready", "limited"].includes(health.details.officeState));
        observations[office].helper = health.details;
        observations[office].process = ownedProcess(ownerPid, runtime.executablePath);
      } else if (plugin.id === chrome) {
        const entries = readHostRegistration();
        assert.equal(entries.length, windowsKeys.length);
        assert.ok(entries.every(entry => samePath(entry.manifest, ownManifest)));
        const manifest = JSON.parse(await readFile(ownManifest, "utf8"));
        assert.equal(manifest.name, "com.lingstack.browser");
        assert.equal(manifest.type, "stdio");
        assert.ok(samePath(manifest.path, runtime.executablePath));
        assert.ok(manifest.allowed_origins.includes(`chrome-extension://${extensionId}/`));
        observations[chrome].registration = { entries, manifestPath: manifest.path };
      } else {
        const activation = await ask(route(cua, "enable"), "POST");
        assert.equal(activation.health?.status, "ready");
        const details = activation.health.details;
        assert.equal(details.providerState, "ready");
        assert.equal(details.platform, "win32");
        assert.equal(details.providerSealDigest, runtime.runtimeChecksums[plugin.executable.replace(/[^/]+$/u, "provider-seal.json")]);
        assert.equal(details.integrityCoverage, "standard");
        assert.equal(details.providerCatalogDigest, undefined);
        assert.ok(activation.tools.some(tool => tool.rawName === "list_windows"));
        observations[cua].lease = details;
        observations[cua].process = ownedProcess(ownerPid, runtime.executablePath);
      }
    }
    return observations;
  }

  async function launch(name, extraEnv, execute) {
    const portReservation = createServer();
    const daemonUrl = await bind(portReservation);
    await new Promise((done, fail) => portReservation.close(error => error ? fail(error) : done()));
    const env = { ...originalEnv, ...extraEnv, LOCALAPPDATA: localAppData, LING_STACK_HOME: lingHome,
      LING_STACK_DEFAULT_WORKSPACE_CWD: workspace, LING_STACK_DAEMON_URL: daemonUrl };
    const offset = (await startupLog(log)).length;
    const child = await spawnOwnedWindowsProcess(executable, [`--user-data-dir=${userData}`], { cwd: workspace, env, stdio: "ignore" });
    let result;
    const closed = new Promise(done => {
      child.once("error", error => { result = { error }; done(result); });
      child.once("close", (code, signal) => { result = { code, signal }; done(result); });
    });
    const launchReport = { name, desktopJobOwnerPid: child.pid, daemonUrl };
    report.launches.push(launchReport);
    try {
      const deadline = Date.now() + 210_000;
      while (!result && Date.now() < deadline) {
        const events = await startupLog(log, offset);
        launchReport.startup = events;
        if (events.some(event => event.event === "app.startup_failed")) throw new Error(`${name}: Desktop startup failed`);
        if (events.some(event => event.event === "main_window.loaded")) break;
        await delay(150);
      }
      assert.ok(!result && launchReport.startup?.some(event => event.event === "main_window.loaded")
        && launchReport.startup.some(event => event.event === "app.ready" && event.packaged === true)
        && launchReport.startup.some(event => event.event === "daemon.connected" && event.ownedByDesktop === true),
      `${name}: installed Desktop or its daemon was not ready`);
      await execute(async (path, method = "GET", body, allowFailure = false) => {
        const url = new URL(path, daemonUrl);
        url.searchParams.set("cwd", workspace);
        const response = await fetch(url, { method, ...(body ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
          redirect: "error", signal: AbortSignal.timeout(150_000) });
        const value = await response.text();
        if (allowFailure) return { status: response.status, ok: response.ok };
        assert.ok(response.ok, `${path} returned ${response.status}: ${value}`);
        return JSON.parse(value);
      }, child.pid);
      powershell(`
$instance = @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $env:LING_FIXTURE_OWNER" |
  Where-Object { $_.ExecutablePath -eq $env:LING_FIXTURE_EXE })
if ($instance.Count -ne 1) { throw 'Expected one fixture Desktop child' }
if (-not (Get-Process -Id $instance[0].ProcessId).CloseMainWindow()) { throw 'Could not close the owned Desktop window' }
`, { LING_FIXTURE_OWNER: String(child.pid), LING_FIXTURE_EXE: executable });
      const exit = await Promise.race([closed, delay(30_000, null, { ref: false })]);
      assert.equal(exit?.code, 0, `${name}: installed Desktop did not exit normally`);
      launchReport.normalExit = true;
    } finally {
      if (!result) {
        child.kill("SIGKILL");
        assert.ok(await Promise.race([closed, delay(5_000, null, { ref: false })]), "Owned Desktop job did not stop");
      }
    }
  }
} catch (error) {
  report.error = error.stack;
  process.exitCode = 1;
} finally {
  if (temporary) {
    try {
      powershell(`
$keys = $env:LING_FIXTURE_KEYS | ConvertFrom-Json
foreach ($key in $keys) {
  $entry = Get-Item -LiteralPath $key -ErrorAction SilentlyContinue
  if ($entry -and $entry.GetValue('') -eq $env:LING_FIXTURE_MANIFEST) { Remove-Item -LiteralPath $key }
}
`, { LING_FIXTURE_KEYS: JSON.stringify(windowsKeys), LING_FIXTURE_MANIFEST: ownManifest });
      await rm(temporary, { recursive: true, force: true, maxRetries: 5 });
    } catch (error) {
      report.status = "failed";
      report.cleanupError = error.stack;
      process.exitCode = 1;
    }
  }
  if (reportPath && isAbsolute(reportPath)) await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  if (report.error) console.error(report.error);
  console.log(`Windows installed plugin lifecycle: ${report.status}`);
}

function route(id, action) { return `/plugins/${encodeURIComponent(id)}${action ? "/" + action : ""}`; }

function reviewedPin(pins, id, tag) {
  const pin = pins[id]?.find(entry => entry.tag === tag);
  assert.match(pin?.sourceSha ?? "", /^[a-f0-9]{40}$/u);
  assert.match(pin?.sha256?.["win32-x64"] ?? "", /^[a-f0-9]{64}$/u);
  return { id, version: tag.slice(1), sha256: pin.sha256["win32-x64"] };
}

function verifyCatalog(result, url, byPhase, artifacts) {
  assert.equal(result.signatureVerified, true);
  assert.equal(result.catalogUrl, url);
  for (const versions of byPhase) {
    const entry = result.catalog.plugins.find(plugin => plugin.pluginId === versions[0].id);
    assert.equal(entry?.latestStableVersion, versions[1].version);
    for (const pin of versions) {
      const artifact = entry.artifacts.find(item => item.platform === "win32" && item.arch === "x64"
        && item.channel === "stable" && item.version === pin.version);
      assert.equal(artifact?.sha256, pin.sha256, `${pin.id}/${pin.version} is absent or differs from reviewed bytes`);
      assert.match(artifact.signature, /^ed25519:/u);
      assert.match(artifact.runtimeChecksumSignature, /^ed25519:/u);
      artifacts.set(`${pin.id}/${pin.version}`, artifact);
    }
  }
}

function assertPackage(record, artifact) {
  assert.equal(record?.pluginId, artifact.pluginId);
  assert.equal(record.status, "installed");
  assert.equal(record.sourceKind, "official-remote");
  assert.equal(record.version, artifact.version);
  assert.equal(record.packageHash, artifact.sha256);
  assert.equal(record.artifactId, artifact.artifactId);
  assert.equal(record.platform, artifact.platform);
  assert.equal(record.arch, artifact.arch);
}

async function bind(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

async function startupLog(path, offset) {
  const log = await readFile(path, "utf8").catch(error => { if (error.code === "ENOENT") return ""; throw error; });
  if (offset === undefined) return log;
  const segment = log.slice(offset);
  return segment.slice(0, segment.lastIndexOf("\n") + 1).split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
}

function samePath(left, right) { return resolve(left).toLowerCase() === resolve(right).toLowerCase(); }

function powershell(script, env) {
  return execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference = 'Stop'\n" + script], {
    env: { ...originalEnv, ...env }, timeout: 30_000, encoding: "utf8", maxBuffer: 1024 * 1024,
  }).trim();
}

function readHostRegistration() {
  const state = powershell(`
$keys = $env:LING_FIXTURE_KEYS | ConvertFrom-Json
$entries = @(foreach ($key in $keys) {
  $entry = Get-Item -LiteralPath $key -ErrorAction SilentlyContinue
  if ($entry) { @{ key = $key; manifest = $entry.GetValue('') } }
})
ConvertTo-Json -Compress -Depth 3 @{ entries = $entries }
`, { LING_FIXTURE_KEYS: JSON.stringify(windowsKeys) });
  return JSON.parse(state).entries;
}

function ownedProcess(ownerPid, executable) {
  const state = powershell(`
$processes = @(Get-CimInstance Win32_Process)
$descendants = @([int]$env:LING_FIXTURE_OWNER)
for ($i = 0; $i -lt 10; $i++) {
  $children = @($processes | Where-Object { $_.ParentProcessId -in $descendants -and $_.ProcessId -notin $descendants })
  if ($children.Count -eq 0) { break }
  $descendants += $children.ProcessId
}
$matched = @($processes | Where-Object { $_.ProcessId -in $descendants -and $_.ExecutablePath -eq $env:LING_FIXTURE_EXE })
if ($matched.Count -ne 1) { throw 'Expected one owned plugin process at the signed cache path' }
ConvertTo-Json -Compress @{ pid = $matched[0].ProcessId; path = $matched[0].ExecutablePath }
`, { LING_FIXTURE_OWNER: String(ownerPid), LING_FIXTURE_EXE: executable });
  return JSON.parse(state);
}

function offlinePreloadSource() { return `
if (process.env.ELECTRON_RUN_AS_NODE === '1' && process.env.LING_TEST_CATALOG_DENIED_LOOKUPS) {
  const dns = require('node:dns/promises');
  const { appendFileSync } = require('node:fs');
  const { syncBuiltinESMExports } = require('node:module');
  const lookup = dns.lookup;
  const denied = new Set(['raw.githubusercontent.com', 'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
  dns.lookup = async function (hostname, options) {
    const host = String(hostname).toLowerCase();
    if (!denied.has(host)) return lookup(hostname, options);
    appendFileSync(process.env.LING_TEST_CATALOG_DENIED_LOOKUPS, JSON.stringify({ pid: process.pid, host }) + '\\n');
    throw Object.assign(new Error('Plugin catalog and download DNS unavailable in the test process'), { code: 'EAI_AGAIN' });
  };
  syncBuiltinESMExports();
}
`; }
