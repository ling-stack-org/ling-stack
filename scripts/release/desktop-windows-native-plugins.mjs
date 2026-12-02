import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

assert.equal(process.platform, 'win32');
assert.equal(process.arch, 'x64');
const repo = process.cwd();
const qa = join(repo, 'qa-evidence');
const root = await mkdtemp(join(tmpdir(), 'ling-published-plugin-'));
const cwd = join(root, 'workspace');
const dist = join(root, 'archives');
const key = generateKeyPairSync('ed25519');
const require = createRequire(join(repo, 'packages/daemon/package.json'));
const JSZip = require('jszip');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const nativeEnv = Object.fromEntries(['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE']
  .filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]]));
const CHROME_ORIGIN = 'chrome-extension://mbmlnnfhebclljonhedpjghbhibfapei/';
const CHROME_PROTOCOL = 'ling.chrome.native.v1';
const chromeId = 'official:chrome-browser';
const officeId = 'official:office-documents';
const cuaId = 'official:cua-driver';
const report = { plugins: {}, runtime: {} };
const plugins = [];
const executablePaths = new Map();
await Promise.all([mkdir(cwd), mkdir(dist)]);
process.env.LING_STACK_HOME = join(root, 'home');
process.env.LING_PLUGIN_ARTIFACT_PUBLIC_KEY = key.publicKey.export({ format: 'pem', type: 'spki' });
process.env.LING_PLUGIN_CATALOG_FILE = join(root, 'catalog.json');
process.env.LING_PLUGIN_ARTIFACT_DIR = dist;

for (const name of ['chrome', 'office', 'cua']) {
  const dir = join(qa, 'releases', name);
  const file = (await readdir(dir)).find(n => n.endsWith('win32-x64.ling-plugin.zip'));
  const metadata = JSON.parse(await readFile(join(dir, file + '.json'), 'utf8'));
  const source = join(dir, file);
  const bytes = await readFile(source);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), metadata.sha256);
  assert.equal(bytes.length, metadata.sizeBytes);
  const archive = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const manifest = JSON.parse(await archive.file('.ling-plugin/plugin.json').async('string'));
  const runtime = Object.keys(archive.files).find(path => /\/(ling-browser-host|ling-office-driver|ling-cua-driver)\.exe$/u.test(path));
  assert.ok(runtime);
  executablePaths.set(manifest.id, runtime);
  await copyFile(source, join(dist, file));
  const { displayName, description, trustSummary, version, contributions, healthChecks } = manifest;
  const artifact = { ...metadata, url: 'https://github.com/ling-stack-org/ling-stack/releases/download/local-dev/' + file,
    signature: 'ed25519:' + sign(null, bytes, key.privateKey).toString('base64') };
  plugins.push({ pluginId: manifest.id, displayName, description, trustSummary, latestStableVersion: version,
    manifest: { contributions, healthChecks, defaultApprovals: manifest.defaultApprovals ?? [], requiredSecrets: [] }, artifacts: [artifact] });
}
await writeFile(process.env.LING_PLUGIN_CATALOG_FILE, JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(),
  source: { repository: 'ling-stack-org/ling-stack', releaseTag: 'local-dev' }, plugins }));

const { createDaemonServer, ChromeBrowserSessionController, createChromeBrowserNativeBroker } = await import(pathToFileURL(join(repo, 'packages/daemon/dist/index.js')).href);
const { createSqliteRunStore } = await import(pathToFileURL(join(repo, 'packages/core/dist/index.js')).href);
const daemon = createDaemonServer({ host: '127.0.0.1', port: 0, defaultWorkspaceCwd: cwd });
await daemon.start();
const query = '?cwd=' + encodeURIComponent(cwd);
const base = 'http://127.0.0.1:' + daemon.server.address().port;
const store = createSqliteRunStore(cwd);
const installedExecutables = new Map();
try {
  for (const { pluginId, artifacts } of plugins) {
    const response = await fetch(base + '/plugins/' + encodeURIComponent(pluginId) + '/install-remote' + query, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: artifacts[0].version, channel: artifacts[0].channel }),
    });
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify({ pluginId, error: result.error, message: result.message }));
    assert.equal(result.package.status, 'installed');
    assert.equal(result.package.packageHash, artifacts[0].sha256);
    const saved = store.getManagedPluginPackage(pluginId);
    assert.equal(saved?.cacheRef, result.package.cacheRef);
    installedExecutables.set(pluginId, join(store.paths.pluginCacheDir, saved.cacheRef, executablePaths.get(pluginId)));
    report.plugins[pluginId] = { install: response.status, version: result.package.version, releaseHashMatched: true };
  }

  const results = await Promise.allSettled([checkChrome(), checkOffice(), checkCua()]);
  const runtimeIds = [chromeId, officeId, cuaId];
  for (const [index, result] of results.entries()) {
    if (result.status === 'fulfilled') report.runtime[runtimeIds[index]] = result.value;
    else report.runtime[runtimeIds[index]] = { error: result.reason.message };
  }
  if (results.some(result => result.status === 'rejected')) process.exitCode = 1;
} catch (error) {
  report.failure = error.message;
  throw error;
} finally {
  await writeFile(join(qa, 'windows-native-result.json'), JSON.stringify(report, null, 2));
  store.close();
  await daemon.stop();
}
console.log(JSON.stringify(report, null, 2));

async function checkChrome() {
  const existing = store.getManagedPlugin(chromeId);
  assert.ok(existing);
  store.updateManagedPlugin(chromeId, { enabled: true }, new Date().toISOString());
  const controller = new ChromeBrowserSessionController({ workspaceCwd: cwd, allowedExtensionIds: [CHROME_ORIGIN.split('/')[2]],
    getStore: () => store, commandTimeoutMs: 2000 });
  const descriptorPath = join(root, 'browser-host', 'runtime-v1.json');
  const hostPath = installedExecutables.get(chromeId);
  const broker = createChromeBrowserNativeBroker({ controller, workspaceCwd: cwd, descriptorPath, hostPath });
  await broker.start();
  const child = spawn(hostPath, [CHROME_ORIGIN], { stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...nativeEnv, LING_BROWSER_HOST_RUNTIME_DESCRIPTOR: descriptorPath } });
  const stopped = once(child, 'exit');
  const reader = readFrames(child.stdout);
  try {
    child.stdin.write(frame({ protocol: CHROME_PROTOCOL, type: 'hello', extensionVersion: '0.1.1', browserVersion: 'Chrome/150', paused: false }));
    const handshake = (await before(reader.next())).value;
    assert.equal(handshake?.type, 'ready', JSON.stringify(handshake));
    const call = controller.execute(cwd, 'chrome_tabs', {});
    const request = (await before(reader.next())).value;
    assert.equal(request?.method, 'chrome_tabs');
    child.stdin.write(frame({ protocol: request.protocol, type: 'result', id: request.id, ok: true, result: [{ id: 7, title: 'Local test tab' }] }));
    const [tab] = await call;
    assert.equal(tab.title, 'Local test tab');
    return { realNativeHost: true, handshake: handshake.type, chromeTabs: 'passed', extensionSide: 'fixture' };
  } finally {
    await broker.close();
    controller.close();
    child.stdin.end();
    child.kill();
    await before(stopped);
  }
}

async function checkOffice() {
  const recoveryRoot = join(root, 'office-recovery');
  await mkdir(recoveryRoot);
  const request = { protocol: 'ling.office.driver.v1', id: 'status', method: 'driver_status', params: {},
    deadlineAt: new Date(Date.now() + 5000).toISOString(), idempotencyKey: 'local-test-status' };
  const execution = spawnSync(installedExecutables.get(officeId), [], { input: frame(request), timeout: 12000,
    env: { ...nativeEnv, LING_OFFICE_PARENT_PID: String(process.pid), LING_OFFICE_RECOVERY_ROOT: recoveryRoot } });
  if (execution.error) throw execution.error;
  assert.equal(execution.status, 0, execution.stderr?.toString());
  const response = JSON.parse(execution.stdout.subarray(4).toString());
  assert.equal(response.ok, true, JSON.stringify(response));
  return { realNativeHelper: true, tool: request.method, officeState: response.result.state };
}

async function checkCua() {
  const transport = new StdioClientTransport({ command: installedExecutables.get(cuaId), args: ['mcp'], cwd,
    env: { ...nativeEnv }, stderr: 'ignore' });
  const client = new Client({ name: 'ling-plugin-test', version: '1.0.0' });
  try {
    await before(client.connect(transport));
    const { tools } = await before(client.listTools());
    assert.ok(tools.some(tool => tool.name === 'health_report'));
    const checked = await before(client.callTool({ name: 'health_report', arguments: {} }));
    assert.notEqual(checked.isError, true);
    return { realProvider: true, toolsListed: tools.length, healthReport: 'passed' };
  } finally { await client.close(); }
}

function frame(value) {
  const body = Buffer.from(JSON.stringify(value));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length);
  return Buffer.concat([header, body]);
}

async function* readFrames(stream) {
  let buffer = Buffer.alloc(0);
  for await (const chunk of stream) {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE(0)) {
      const size = buffer.readUInt32LE(0);
      yield JSON.parse(buffer.subarray(4, 4 + size).toString());
      buffer = buffer.subarray(4 + size);
    }
  }
}

async function before(promise) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Native probe timed out')), 12000); })]); }
  finally { clearTimeout(timer); }
}
