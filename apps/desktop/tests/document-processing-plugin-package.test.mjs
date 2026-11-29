import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dirname } from "node:path";
import { promisify } from "node:util";
import test from "node:test";

const run = promisify(execFile);
const require = createRequire(new URL("../../../packages/daemon/package.json", import.meta.url));
const JSZip = require("jszip");

test("document processing package builder emits a validated PDF and Office runtime archive", async (t) => {
  const output = await mkdtemp(join(tmpdir(), "ling-document-plugin-artifacts-"));
  const nativeOverride = await mkdtemp(join(tmpdir(), "ling-document-plugin-canvas-"));
  await mkdir(join(nativeOverride, "package"), { recursive: true });
  await writeFile(join(nativeOverride, "package", "package.json"), JSON.stringify({
    name: "@napi-rs/canvas-win32-x64-msvc",
    version: "1.1.0",
    main: "skia.win32-x64-msvc.node",
  }));
  await writeFile(join(nativeOverride, "package", "skia.win32-x64-msvc.node"), Buffer.from([0, 1, 2, 3]));
  t.after(() => rm(output, { recursive: true, force: true }));
  t.after(() => rm(nativeOverride, { recursive: true, force: true }));
  await run(process.execPath, ["scripts/plugins/package-document-processing.mjs", "--output", output], {
    cwd: new URL("../../../", import.meta.url),
    env: { ...process.env, LING_DOCUMENT_PROCESSING_CANVAS_NATIVE_DIR: nativeOverride },
  });
  for (const [platform, arch, nativePath] of [
    ["darwin", "arm64", "canvas-darwin-arm64/skia.darwin-arm64.node"],
    ["win32", "x64", "canvas-win32-x64-msvc/skia.win32-x64-msvc.node"],
  ]) {
    for (const pluginId of ["official:pdf-documents", "official:office-processing"]) {
      const name = pluginId.replace(":", "-");
      const zip = await JSZip.loadAsync(await readFile(join(output, `${name}-0.1.0-${platform}-${arch}.ling-plugin.zip`)));
      const manifest = JSON.parse(await zip.file(".ling-plugin/plugin.json").async("string"));
      assert.equal(manifest.id, pluginId);
      assert.equal(manifest.sourceKind, "official-remote");
      assert.equal(manifest.manifestVersion, 2);
      assert.equal(manifest.platform, platform);
      assert.equal(manifest.arch, arch);
      assert.ok(zip.file("runtime/ling-document-processing.mjs"));
      const paths = Object.keys(zip.files);
      const worker = await zip.file("runtime/ling-document-processing.mjs").async("string");
      if (pluginId === "official:pdf-documents") {
        assert.ok(zip.file("runtime/pdf.worker.mjs"));
        assert.ok(paths.some((path) => path.endsWith(nativePath)));
        assert.equal(paths.filter((path) => path.endsWith(".node")).length, 1);
        for (const dependency of ["officeparser", "exceljs", "pptxgenjs", "xlsx-populate", "docx", "@xmldom/xmldom"]) {
          assert.equal(paths.some((path) => path.toLowerCase().includes(dependency)), false,
            `${dependency} must stay outside the PDF plugin archive`);
          assert.equal(worker.includes(dependency), false,
            `${dependency} must stay outside the PDF worker bundle`);
        }
      }
      if (platform === "darwin") {
        const health = await runWorker(zip, "runtime/ling-document-processing.mjs");
        assert.equal(health.pluginId, pluginId);
        assert.deepEqual(health.capabilities, pluginId === "official:pdf-documents"
          ? ["document:pdf:read"]
          : ["document:office:read", "document:office:write"]);
      }
      if (pluginId === "official:office-processing") {
        assert.equal(paths.some((path) => path.endsWith("pdf.worker.mjs")), false);
        assert.equal(paths.some((path) => path.endsWith(".node")), false);
        assert.equal(worker.includes("pdf-parse"), false);
      }
    }
  }
});

async function runWorker(zip, workerPath) {
  const root = await mkdtemp(join(tmpdir(), "ling-document-plugin-health-"));
  for (const [name, entry] of Object.entries(zip.files)) {
    const target = join(root, name);
    if (entry.dir) await mkdir(target, { recursive: true });
    else {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await entry.async("nodebuffer"));
    }
  }
  const executable = join(root, workerPath);
  const child = (await import("node:child_process")).spawn(process.execPath, [executable], { stdio: ["pipe", "pipe", "pipe"] });
  const output = new Promise((resolve, reject) => {
    child.stdout.once("data", (chunk) => resolve(JSON.parse(String(chunk))));
    child.once("error", reject);
  });
  child.stdin.end(`${JSON.stringify({ protocol: "ling.document-processing.v1", id: "health", operation: "health", capability: "document:pdf:read", deadlineAt: new Date(Date.now() + 30_000).toISOString() })}\n`);
  const response = await output;
  child.kill();
  await rm(root, { recursive: true, force: true });
  return response.result;
}
