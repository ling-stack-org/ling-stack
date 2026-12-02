import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire, registerHooks } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

assert.equal(process.platform, 'win32');
assert.equal(process.arch, 'x64');
assert.ok(process.versions.electron);
const repo = process.cwd();
const artifactRoot = join(repo, 'qa-evidence', 'workers');
const reportPath = join(repo, 'qa-evidence', 'windows-document-workers-result.json');
const root = await mkdtemp(join(tmpdir(), 'ling-official-workers-'));
const cwd = join(root, 'workspace');
await mkdir(cwd);
const require = createRequire(join(repo, 'packages/daemon/package.json'));
const JSZip = require('jszip');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
const officialRuntimeUrl = pathToFileURL(join(repo, 'packages/core/dist/official-plugin-runtime.js')).href;
registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (url !== officialRuntimeUrl) return loaded;
    const productionKey = /export const OFFICIAL_PLUGIN_ARTIFACT_PUBLIC_KEY = \x60[^\x60]+\x60/u;
    const source = loaded.source.toString();
    assert.match(source, productionKey);
    return { ...loaded, source: source.replace(productionKey, () => 'export const OFFICIAL_PLUGIN_ARTIFACT_PUBLIC_KEY = ' + JSON.stringify(publicPem)) };
  },
});
process.env.LING_STACK_HOME = join(root, 'home');
process.env.LING_DOCUMENT_PROCESSING_MODE = 'plugin';
process.env.LING_PLUGIN_ARTIFACT_PUBLIC_KEY = publicPem;
process.env.LING_PLUGIN_ARTIFACT_DIR = artifactRoot;
process.env.LING_PLUGIN_CATALOG_FILE = join(root, 'catalog.json');
const pluginSpecs = [
  { name: 'pdf-documents', version: '0.1.0', runtime: true },
  { name: 'office-processing', version: '0.1.0', runtime: true },
];
const signBytes = bytes => 'ed25519:' + sign(null, bytes, privateKey).toString('base64');
const catalog = { schemaVersion: 1, generatedAt: new Date().toISOString(), source: { repository: 'ling-stack-org/ling-stack', releaseTag: 'local-dev' }, plugins: [] };
for (const spec of pluginSpecs) {
  const path = join(artifactRoot, 'official-' + spec.name + '-' + spec.version + '-win32-x64.ling-plugin.zip');
  const bytes = await readFile(path);
  const archive = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const manifest = JSON.parse(await archive.file('.ling-plugin/plugin.json').async('string'));
  const metadata = JSON.parse(await readFile(path + '.json', 'utf8'));
  const checksums = await archive.file('.ling-plugin/checksums.json').async('nodebuffer');
  const { contributions, displayName, description, trustSummary, healthChecks } = manifest;
  const artifact = { ...metadata, channel: 'dev', signature: signBytes(bytes) };
  if (spec.runtime) artifact.runtimeChecksumSignature = signBytes(Buffer.concat([Buffer.from('ling-plugin-runtime-checksums/v1\0'), checksums]));
  catalog.plugins.push({ pluginId: manifest.id, displayName, description, trustSummary, latestStableVersion: manifest.version,
    manifest: { contributions, healthChecks, requiredSecrets: [], defaultApprovals: manifest.defaultApprovals ?? [] }, artifacts: [artifact] });
}
await writeFile(process.env.LING_PLUGIN_CATALOG_FILE, JSON.stringify(catalog));

const { createDaemonServer } = await import(pathToFileURL(join(repo, 'packages/daemon/dist/index.js')).href);
const client = await import(pathToFileURL(join(repo, 'packages/daemon/dist/features/document-processing/runtime-client.js')).href);
const daemon = createDaemonServer({ host: '127.0.0.1', port: 0, defaultWorkspaceCwd: cwd });
await daemon.start();
const base = 'http://127.0.0.1:' + daemon.server.address().port;
const query = '?cwd=' + encodeURIComponent(cwd);
const report = { platform: 'win32-x64', electron: process.versions.electron, plugins: {}, files: {} };
const request = async (route, body) => {
  const response = await fetch(base + route + query, body === undefined ? undefined : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const json = await response.json();
  return { status: response.status, json };
};

try {
  const listing = await request('/plugins/catalog');
  assert.equal(listing.status, 200);
  assert.equal(listing.json.catalog.plugins.length, pluginSpecs.length);
  for (const spec of pluginSpecs) {
    const id = 'official:' + spec.name;
    const route = '/plugins/' + encodeURIComponent(id);
    const entry = report.plugins[id] = {};
    const installed = await request(route + '/install-remote', { channel: 'dev', version: spec.version });
    entry.install = installed.status;
    entry.packageStatus = installed.json.package?.status;
    entry.error = installed.json.error;
    assert.equal(installed.status, 200, JSON.stringify({ id, installed }));
    assert.equal(installed.json.package.status, 'installed');
    assert.equal(installed.json.package.packageHash, catalog.plugins.find(p => p.pluginId === id).artifacts[0].sha256);
    entry.cacheRef = installed.json.package.cacheRef;
    if (spec.runtime) {
      const enabled = await request(route + '/enable', {});
      const check = await request(route + '/check', {});
      assert.equal(enabled.status, 200, JSON.stringify({ id, enabled }));
      assert.equal(check.status, 200, JSON.stringify({ id, check }));
      assert.equal(check.json.health.status, 'ready');
      entry.health = check.json.health.status;
    }
  }
  const pdfPath = join(cwd, 'sample.pdf');
  await writeFile(pdfPath, pdfFixture('Ling PDF plugin smoke'));
  const pdf = await client.extractPdfText(pdfPath, 1048576, 1000);
  assert.match(pdf.text, /Ling PDF plugin smoke/u);
  report.files.pdf = { bytes: pdf.sizeBytes, extractedText: pdf.text.trim() };
  for (const [format, toolName, options, expected] of [
    ['docx', 'office_create_document', { blocks: [{ type: 'paragraph', text: 'Ling DOCX plugin smoke' }] }, /Ling DOCX plugin smoke/u],
    ['xlsx', 'office_create_workbook', { sheets: [{ name: 'Summary', rows: [['Ling XLSX plugin smoke', 42]] }] }, /Ling XLSX plugin smoke/u],
    ['pptx', 'office_create_presentation', { title: 'Ling PPTX plugin smoke', slides: [{ title: 'Ling PPTX plugin smoke', bullets: ['Verified'] }] }, /Ling PPTX plugin smoke/u],
  ]) {
    const fileName = 'sample.' + format;
    const path = join(cwd, fileName);
    const artifact = await client.prepareOfficeArtifact(toolName, { path: fileName, ...options });
    await writeFile(path, artifact.bytes);
    const validation = await client.validateOfficePath(path, 1048576);
    assert.equal(validation.format, format);
    const readback = await client.extractOfficeText(path, 1048576, 1000);
    assert.match(readback.text, expected);
    report.files[format] = { bytes: artifact.bytes.length, validated: true, contentMatched: true };
  }
} catch (error) {
  report.failure = error.message;
  throw error;
} finally {
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  client.closeDocumentProcessingRuntimes();
  await daemon.stop();
}
console.log(JSON.stringify(report, null, 2));

function pdfFixture(text) {
  const content = 'BT /F1 24 Tf 100 700 Td (' + text + ') Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10, '0'));
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  const xref = pdf.length;
  return pdf + 'xref\n0 6\n0000000000 65535 f \n' + offsets.map(offset => offset + ' 00000 n \n').join('')
    + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
}
