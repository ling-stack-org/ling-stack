import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const project = process.cwd();
const fromCandidate = path => import(pathToFileURL(join(project, path)).href);
const { createSqliteRunStore } = await fromCandidate("packages/core/dist/index.js");
const { runOwnedProcess } = await fromCandidate("apps/desktop/scripts/cua-driver-owned-process.mjs");
const { fileRecord, targetAssets } = await fromCandidate("scripts/release/desktop-release.mjs");
const evidenceRoot = resolve(".codex-artifacts/desktop-release");
const released = JSON.parse(await readFile(join(evidenceRoot, "package-verification.json"), "utf8"));
const mac = process.platform === "darwin" && process.arch === "arm64";
const windows = process.platform === "win32" && process.arch === "x64";
assert.ok(mac || windows);
const target = mac ? "macos-arm64" : "windows-x64";
assert.equal(released.target, target);
assert.equal(released.status, "passed");
assert.equal(released.signingTier, "unsigned_dev");
assert.equal(released.sourceSha, process.env.DESKTOP_SOURCE_SHA);
const name = targetAssets(released, target).find(asset => asset.endsWith(mac ? ".dmg" : ".exe"));
const installer = resolve("apps/desktop/release", name);
const observed = await fileRecord(installer);
const expected = released.archives.find(archive => archive.name === name);
assert.equal(observed.sha256, expected?.sha256);
assert.equal(observed.sizeBytes, expected?.sizeBytes);

const root = await mkdtemp(join(await realpath(process.env.RUNNER_TEMP ?? tmpdir()), "ling-installer-upgrade-"));
const home = join(root, "home");
const workspace = join(root, "workspace");
const userData = join(root, "user-data");
const install = join(root, "install");
const uninstaller = windows ? join(install, "Uninstall Ling Stack.exe") : undefined;
const app = mac ? join(install, "Ling Stack.app") : join(install, "Ling Stack.exe");
const fields = ["artifact_id", "platform", "source_url", "catalog_version", "previous_version"];
const tableColumns = db => new Set(db.prepare("PRAGMA table_info(managed_plugin_packages)").all().map(row => row.name));

try {
  await Promise.all([mkdir(home), mkdir(workspace), mkdir(userData), mkdir(install)]);
  if (mac) {
    const { extractCuaDriverFinalArtifact } = await fromCandidate("apps/desktop/scripts/cua-driver-signing/final-artifact-extractor.mjs");
    const { extractedApplicationPath } = await fromCandidate("scripts/release/desktop-payload.mjs");
    const extraction = await extractCuaDriverFinalArtifact(installer, { platform: "darwin", artifactRole: "outer-dmg" });
    try {
      const source = await extractedApplicationPath(extraction.artifactRoot, target);
      await runOwnedProcess("/usr/bin/ditto", [source, app], { timeout: 120_000 });
    } finally { await extraction.cleanup(); }
    await runOwnedProcess("/usr/bin/codesign", ["--verify", "--deep", "--strict", app], { timeout: 60_000 });
  } else {
    await runOwnedProcess(installer, ["/S", `/D=${install}`], { timeout: 120_000 });
  }

  const lingHome = join(root, "ling-home");
  process.env.LING_STACK_HOME = lingHome;
  const store = createSqliteRunStore(workspace);
  const { databasePath } = store.paths;
  const now = new Date().toISOString();
  const thread = store.createLingThread({ kind: "automation", title: "Synthetic history", objective: "Installed upgrade check" }, now);
  store.close();
  const legacy = new DatabaseSync(databasePath);
  try {
    for (const field of fields) legacy.exec(`ALTER TABLE managed_plugin_packages DROP COLUMN ${field}`);
    const update = legacy.prepare("UPDATE schema_migrations SET name='create_runtime_compaction_recovery_evidence' WHERE version=143").run();
    assert.equal(update.changes, 1);
    assert.ok(fields.every(field => !tableColumns(legacy).has(field)));
  } finally { legacy.close(); }

  const portServer = createServer();
  portServer.listen(0, "127.0.0.1");
  await once(portServer, "listening");
  const { port } = portServer.address();
  await new Promise((resolveClose, reject) => portServer.close(error => error ? reject(error) : resolveClose()));
  const env = {
    ...process.env,
    ...(mac ? { HOME: home } : {}),
    LING_STACK_HOME: lingHome,
    LING_STACK_DEFAULT_WORKSPACE_CWD: workspace,
    LING_STACK_DAEMON_URL: `http://127.0.0.1:${port}`,
  };
  delete env.NODE_OPTIONS;
  delete env.ELECTRON_RUN_AS_NODE;

  const executable = mac ? join(app, "Contents/MacOS/Ling Stack") : app;
  await runOwnedProcess(executable, ["--ling-desktop-smoke-headless", `--user-data-dir=${userData}`],
    { cwd: workspace, env, timeout: 240_000 });
  const startup = (await readFile(join(userData, "desktop-startup.log"), "utf8")).trim().split(/\r?\n/u).map(line => JSON.parse(line));
  assert.ok(startup.some(event => event.event === "app.ready" && event.packaged === true));
  assert.ok(startup.some(event => event.event === "daemon.connected" && event.ownedByDesktop === true));
  assert.ok(startup.some(event => event.event === "main_window.loaded"));
  assert.ok(startup.every(event => !["app.startup_failed", "app.shutdown_failed"].includes(event.event)));

  const upgraded = new DatabaseSync(databasePath, { readOnly: true });
  try {
    assert.ok(fields.every(field => tableColumns(upgraded).has(field)));
    assert.equal(upgraded.prepare("SELECT title FROM ling_threads WHERE id=?").get(thread.id)?.title, thread.title);
    assert.equal(upgraded.prepare("SELECT name FROM schema_migrations WHERE version=143").get()?.name, "create_runtime_compaction_recovery_evidence");
    assert.deepEqual(upgraded.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(upgraded.prepare("PRAGMA quick_check").get()?.quick_check, "ok");
  } finally { upgraded.close(); }
  const report = { target, sourceSha: released.sourceSha, installerSha256: observed.sha256,
    scope: "unsigned-development", fixture: "synthetic-historical-plugin-fields", status: "passed",
    packagedWindow: true, ownedDaemon: true, normalExit: true, restoredFields: fields,
    historyPreserved: true, foreignKeyViolations: 0 };
  await writeFile(join(evidenceRoot, "installed-legacy-upgrade.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report));
} finally {
  if (uninstaller && existsSync(uninstaller)) await runOwnedProcess(uninstaller, ["/S"], { timeout: 120_000 });
  await rm(root, { recursive: true, force: true });
}
