import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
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
        await withWorker(zip, "runtime/ling-document-processing.mjs", async (request, runtimeRoot) => {
          const health = (await request({
            operation: "health",
            capability: pluginId === "official:pdf-documents" ? "document:pdf:read" : "document:office:read",
          })).result;
          assert.equal(health.pluginId, pluginId);
          assert.deepEqual(health.capabilities, pluginId === "official:pdf-documents"
            ? ["document:pdf:read"]
            : ["document:office:read", "document:office:write"]);

          if (pluginId === "official:pdf-documents") {
            const pdfPath = join(runtimeRoot, "fixture.pdf");
            await writeFile(pdfPath, createPdfFixture());
            const extracted = await request({
              operation: "extract-pdf", capability: "document:pdf:read", path: pdfPath,
              maxBytes: 1024 * 1024, maxChars: 1000,
            });
            assert.equal(extracted.ok, true, JSON.stringify(extracted));
            assert.equal(extracted.result.format, "pdf");
            assert.match(extracted.result.text, /Ling PDF fixture/u);
            assert.equal(extracted.result.total, 1);
          } else {
            const deliverables = new Map();
            for (const spec of [
              { kind: "doc", title: "Office document fixture", blocks: [{ type: "paragraph", text: "Ling Office fixture" }] },
              { kind: "deck", title: "Office deck fixture", slides: [{ layout: "title", title: "Ling deck fixture", body: "Runtime archive" }] },
              { kind: "workbook", title: "Office workbook fixture", sheets: [{ name: "Summary", rows: [["Ling workbook fixture", 42], ["Second row", true]] }] },
            ]) {
              const built = await request({ operation: "build-deliverable", capability: "document:office:write", spec });
              assert.equal(built.ok, true, JSON.stringify(built));
              assert.equal(built.result.kind, spec.kind === "doc" ? "doc" : spec.kind);
              const path = join(runtimeRoot, `fixture.${spec.kind === "doc" ? "docx" : spec.kind === "deck" ? "pptx" : "xlsx"}`);
              await writeFile(path, Buffer.from(built.result.bytesBase64, "base64"));
              deliverables.set(spec.kind, path);
            }

            for (const [kind, path] of deliverables) {
              const extracted = await request({
                operation: "extract-office", capability: "document:office:read", path,
                maxBytes: 50 * 1024 * 1024, maxChars: 1000,
              });
              assert.equal(extracted.ok, true, JSON.stringify(extracted));
              assert.equal(extracted.result.format, kind === "doc" ? "docx" : kind === "deck" ? "pptx" : "xlsx");
              assert.match(extracted.result.text, /Ling (Office|deck|workbook) fixture/u);

              const validated = await request({
                operation: "validate-office", capability: "document:office:read", path,
                maxBytes: 50 * 1024 * 1024,
              });
              assert.equal(validated.ok, true, JSON.stringify(validated));
              assert.equal(validated.result.format, kind === "doc" ? "docx" : kind === "deck" ? "pptx" : "xlsx");
              assert.ok(validated.result.sizeBytes > 0);
            }

            const workbook = await request({
              operation: "spreadsheet-workbook", capability: "document:office:read",
              path: deliverables.get("workbook"), maxBytes: 50 * 1024 * 1024,
            });
            assert.equal(workbook.ok, true, JSON.stringify(workbook));
            assert.deepEqual(workbook.result.workbook.sheets[0], { index: 0, name: "Summary", rowCount: 2, colCount: 2 });

            const window = await request({
              operation: "spreadsheet-window", capability: "document:office:read",
              path: deliverables.get("workbook"), sheetIndex: 0, rowEnd: 2, colEnd: 2,
              maxBytes: 50 * 1024 * 1024,
            });
            assert.equal(window.ok, true, JSON.stringify(window));
            assert.deepEqual(window.result.cells, [[{ v: "Ling workbook fixture" }, { v: 42 }], [{ v: "Second row" }, { v: true }]]);

            const prepared = await request({
              operation: "prepare-office", capability: "document:office:write", toolName: "office_create_document",
              input: { path: "prepared.docx", blocks: [{ type: "paragraph", text: "Prepared Office fixture" }] },
            });
            assert.equal(prepared.ok, true, JSON.stringify(prepared));
            assert.equal(prepared.result.format, "docx");
            assert.equal(prepared.result.resultDetails.blockCount, 1);
            assert.ok(Buffer.from(prepared.result.bytesBase64, "base64").byteLength > 0);
          }
        });
      }
      if (pluginId === "official:office-processing") {
        assert.equal(paths.some((path) => path.endsWith("pdf.worker.mjs")), false);
        assert.equal(paths.some((path) => path.endsWith(".node")), false);
        assert.equal(worker.includes("pdf-parse"), false);
      }
    }
  }
});

async function withWorker(zip, workerPath, callback) {
  const root = await mkdtemp(join(tmpdir(), "ling-document-plugin-runtime-"));
  for (const [name, entry] of Object.entries(zip.files)) {
    const target = join(root, name);
    if (entry.dir) await mkdir(target, { recursive: true });
    else {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await entry.async("nodebuffer"));
    }
  }
  const executable = join(root, workerPath);
  const child = spawn(process.execPath, [executable], { stdio: ["pipe", "pipe", "pipe"] });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const pending = new Map();
  let nextId = 0;
  const request = (payload) => {
    const id = `request-${++nextId}`;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      child.stdin.write(`${JSON.stringify({
        protocol: "ling.document-processing.v1", id, deadlineAt: new Date(Date.now() + 30_000).toISOString(), ...payload,
      })}\n`);
    });
  };
  lines.on("line", (line) => {
    const response = JSON.parse(line);
    const waiter = pending.get(response.id);
    if (!waiter) return;
    pending.delete(response.id);
    waiter.resolve(response);
  });
  const onError = (error) => {
    for (const waiter of pending.values()) waiter.reject(error);
    pending.clear();
  };
  child.once("error", onError);
  try {
    return await callback(request, root);
  } finally {
    onError(new Error("worker closed"));
    lines.close();
    child.kill();
    await rm(root, { recursive: true, force: true });
  }
}

function createPdfFixture() {
  const content = "BT\n/F1 24 Tf\n100 700 Td\n(Ling PDF fixture) Tj\nET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}
