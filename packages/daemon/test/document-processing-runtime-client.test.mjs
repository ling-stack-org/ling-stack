import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("document processing client uses the installed plugin process and preserves the runtime boundary", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ling-document-runtime-client-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const executable = join(root, "runtime.mjs");
  await writeFile(executable, `import { createInterface } from "node:readline";
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  const request = JSON.parse(line);
  const result = request.operation === "health"
    ? { protocol: "ling.document-processing.v1", pluginId: "official:office-processing", version: "0.1.0", status: "ready", capabilities: ["document:office:read", "document:office:write"], checkedAt: new Date().toISOString(), pid: process.pid, leakedSecret: process.env.LING_DESKTOP_BRIDGE_TOKEN !== undefined }
    : request.operation === "build-deliverable"
      ? { kind: "doc", fileName: "plugin.docx", bytesBase64: Buffer.from("plugin-deliverable").toString("base64") }
      : { toolName: request.toolName, requestedPath: request.input.path, format: "docx", overwrite: false, bytesBase64: Buffer.from("plugin-bytes").toString("base64"), resultDetails: { format: "docx", blockCount: 1 } };
  process.stdout.write(JSON.stringify({ protocol: "ling.document-processing.v1", id: request.id, ok: true, result }) + "\\n");
}`);
  await chmod(executable, 0o755);
  const previousMode = process.env.LING_DOCUMENT_PROCESSING_MODE;
  const previousRuntime = process.env.LING_DOCUMENT_PROCESSING_RUNTIME;
  const previousBridgeToken = process.env.LING_DESKTOP_BRIDGE_TOKEN;
  process.env.LING_DOCUMENT_PROCESSING_MODE = "test";
  process.env.LING_DOCUMENT_PROCESSING_RUNTIME = executable;
  Reflect.set(process.env, "LING_DESKTOP_BRIDGE_TOKEN", "fixture");
  t.after(async () => {
    const { closeDocumentProcessingRuntimes } = await import("../dist/features/document-processing/runtime-client.js");
    closeDocumentProcessingRuntimes();
    if (previousMode === undefined) delete process.env.LING_DOCUMENT_PROCESSING_MODE;
    else process.env.LING_DOCUMENT_PROCESSING_MODE = previousMode;
    if (previousRuntime === undefined) delete process.env.LING_DOCUMENT_PROCESSING_RUNTIME;
    else process.env.LING_DOCUMENT_PROCESSING_RUNTIME = previousRuntime;
    if (previousBridgeToken === undefined) Reflect.deleteProperty(process.env, "LING_DESKTOP_BRIDGE_TOKEN");
    else Reflect.set(process.env, "LING_DESKTOP_BRIDGE_TOKEN", previousBridgeToken);
  });
  const client = await import("../dist/features/document-processing/runtime-client.js");
  const health = await client.checkDocumentProcessingRuntime(client.OFFICE_DOCUMENTS_RUNTIME_PLUGIN_ID);
  assert.equal(health.status, "ready");
  assert.equal(health.leakedSecret, false);
  client.closeDocumentProcessingRuntime(client.OFFICE_DOCUMENTS_RUNTIME_PLUGIN_ID);
  const restarted = await client.checkDocumentProcessingRuntime(client.OFFICE_DOCUMENTS_RUNTIME_PLUGIN_ID);
  assert.notEqual(restarted.pid, health.pid);
  const result = await client.prepareOfficeArtifact("office_create_document", { path: "brief.docx", blocks: [{ type: "paragraph", text: "plugin" }] });
  assert.equal(result.bytes.toString(), "plugin-bytes");
  assert.deepEqual(result.resultDetails, { format: "docx", blockCount: 1 });
  const deliverable = await client.buildDeliverable({ kind: "doc", title: "Plugin" });
  assert.equal(deliverable.fileName, "plugin.docx");
  assert.equal(deliverable.bytes.toString(), "plugin-deliverable");
});

test("packaged plugin mode rejects an unverified runtime override", async (t) => {
  const previousMode = process.env.LING_DOCUMENT_PROCESSING_MODE;
  const previousRuntime = process.env.LING_DOCUMENT_PROCESSING_RUNTIME;
  process.env.LING_DOCUMENT_PROCESSING_MODE = "plugin";
  process.env.LING_DOCUMENT_PROCESSING_RUNTIME = "/tmp/unverified-document-runtime.mjs";
  const client = await import("../dist/features/document-processing/runtime-client.js");
  t.after(() => {
    client.closeDocumentProcessingRuntimes();
    if (previousMode === undefined) delete process.env.LING_DOCUMENT_PROCESSING_MODE;
    else process.env.LING_DOCUMENT_PROCESSING_MODE = previousMode;
    if (previousRuntime === undefined) delete process.env.LING_DOCUMENT_PROCESSING_RUNTIME;
    else process.env.LING_DOCUMENT_PROCESSING_RUNTIME = previousRuntime;
  });
  await assert.rejects(
    client.checkDocumentProcessingRuntime(client.OFFICE_DOCUMENTS_RUNTIME_PLUGIN_ID),
    (error) => {
      assert.match(error.message, /not installed or is unavailable/u);
      assert.equal(error.code, "document_processing_plugin_incompatible");
      return true;
    },
  );
});

test("document processing client classifies a missing development runtime as a dependency failure", async (t) => {
  const previousMode = process.env.LING_DOCUMENT_PROCESSING_MODE;
  const previousRuntime = process.env.LING_DOCUMENT_PROCESSING_RUNTIME;
  process.env.LING_DOCUMENT_PROCESSING_MODE = "test";
  process.env.LING_DOCUMENT_PROCESSING_RUNTIME = "/tmp/missing-document-runtime.mjs";
  const client = await import("../dist/features/document-processing/runtime-client.js");
  t.after(() => {
    client.closeDocumentProcessingRuntimes();
    if (previousMode === undefined) delete process.env.LING_DOCUMENT_PROCESSING_MODE;
    else process.env.LING_DOCUMENT_PROCESSING_MODE = previousMode;
    if (previousRuntime === undefined) delete process.env.LING_DOCUMENT_PROCESSING_RUNTIME;
    else process.env.LING_DOCUMENT_PROCESSING_RUNTIME = previousRuntime;
  });
  await assert.rejects(
    client.checkDocumentProcessingRuntime(client.OFFICE_DOCUMENTS_RUNTIME_PLUGIN_ID),
    (error) => error.code === "document_processing_plugin_dependency_missing",
  );
});
