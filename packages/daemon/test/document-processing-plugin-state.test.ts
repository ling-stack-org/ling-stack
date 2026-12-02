import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { OFFICE_PROCESSING_PLUGIN_ID, PDF_DOCUMENTS_PLUGIN_ID } from "@ling-stack/contracts";
import { OFFICIAL_PLUGIN_RUNTIME_SIGNATURE_CONTEXT } from "@ling-stack/core/official-plugin-runtime";
import {
  resolveDocumentProcessingPluginAvailability,
} from "../dist/features/document-processing/plugin-state.js";
import { closeDocumentProcessingRuntimes } from "../dist/features/document-processing/runtime-client.js";
import { officeExtractorV1 } from "../dist/features/channels/materialization/extractors/office.js";
import { pdfExtractorV1 } from "../dist/features/channels/materialization/extractors/pdf.js";

const pluginId = OFFICE_PROCESSING_PLUGIN_ID;

function withPluginMode(t: TestContext): void {
  const previous = process.env.LING_DOCUMENT_PROCESSING_MODE;
  process.env.LING_DOCUMENT_PROCESSING_MODE = "plugin";
  t.after(() => {
    if (previous === undefined) delete process.env.LING_DOCUMENT_PROCESSING_MODE;
    else process.env.LING_DOCUMENT_PROCESSING_MODE = previous;
  });
}

test("document processing availability reads package and health from the owning store", (t) => {
  withPluginMode(t);
  const store = {
    enabledPluginId: pluginId,
    getManagedPlugin(id: string) {
      return id === this.enabledPluginId ? { enabled: true } as never : undefined;
    },
    getManagedPluginPackage(id: string) {
      return id === this.enabledPluginId ? { status: "installed" } as never : undefined;
    },
    getManagedPluginHealthSnapshot(id: string) {
      return id === this.enabledPluginId ? { status: "ready" } as never : undefined;
    },
  };

  assert.deepEqual(resolveDocumentProcessingPluginAvailability(store, "office"), {
    enabled: true,
    pluginId,
    runtimeMode: "plugin",
  });
});

test("document processing availability rejects an installed plugin with failed health", (t) => {
  withPluginMode(t);
  const availability = resolveDocumentProcessingPluginAvailability({
    getManagedPlugin: id => id === pluginId ? { enabled: true } as never : undefined,
    getManagedPluginPackage: id => id === pluginId ? { status: "installed" } as never : undefined,
    getManagedPluginHealthSnapshot: id => id === pluginId ? {
      status: "failed",
      details: { errorCode: "document_processing_runtime_incompatible" },
      message: "Runtime protocol is incompatible.",
    } as never : undefined,
  }, "office");

  assert.deepEqual(availability, {
    enabled: false,
    errorCode: "document_processing_plugin_incompatible",
    errorMessage: "Runtime protocol is incompatible.",
  });
});

test("document processing availability rejects an uninstalled package", (t) => {
  withPluginMode(t);
  const availability = resolveDocumentProcessingPluginAvailability({
    getManagedPlugin: id => id === pluginId ? { enabled: true } as never : undefined,
    getManagedPluginPackage: id => id === pluginId ? { status: "uninstalled" } as never : undefined,
  }, "office");

  assert.equal(availability.enabled, false);
  assert.equal(availability.errorCode, "document_processing_plugin_not_installed");
});

test("document processing availability rejects an expired health snapshot", (t) => {
  withPluginMode(t);
  const availability = resolveDocumentProcessingPluginAvailability({
    getManagedPlugin: id => id === pluginId ? { enabled: true } as never : undefined,
    getManagedPluginPackage: id => id === pluginId ? { status: "installed" } as never : undefined,
    getManagedPluginHealthSnapshot: id => id === pluginId ? {
      status: "expired",
      message: "The last runtime check expired.",
    } as never : undefined,
  }, "office");

  assert.equal(availability.enabled, false);
  assert.equal(availability.errorCode, "document_processing_plugin_failed");
  assert.equal(availability.errorMessage, "The last runtime check expired.");
});

test("document processing availability fails closed until plugin health is verified", (t) => {
  withPluginMode(t);
  const availability = resolveDocumentProcessingPluginAvailability({
    getManagedPlugin: id => id === pluginId ? { enabled: true } as never : undefined,
    getManagedPluginPackage: id => id === pluginId ? { status: "installed" } as never : undefined,
    getManagedPluginHealthSnapshot: id => id === pluginId ? undefined : undefined,
  }, "office");

  assert.equal(availability.enabled, false);
  assert.equal(availability.errorCode, "document_processing_plugin_health_unknown");
});

test("document processing availability rejects a workspace projection after the host selection changes", async (t) => {
  withPluginMode(t);
  const root = await mkdtemp(join(tmpdir(), "ling-document-plugin-selection-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const previousHome = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = join(root, "config");
  t.after(() => {
    if (previousHome === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = previousHome;
  });

  const packageHash = "a".repeat(64);
  const cacheRef = `host/official-remote/official-office-processing/1.0.0/${process.platform}/${process.arch}/aaaaaaaaaaaa`;
  const pointerRoot = join(root, "config", "plugins", "cache", "host", "current");
  await mkdir(pointerRoot, { recursive: true });
  const pointerPath = join(pointerRoot, "official-office-processing.json");
  const pointer = {
    pluginId,
    version: "1.0.0",
    cacheRef,
    packageHash,
    artifactId: "official-office-processing-1.0.0",
    platform: process.platform,
    arch: process.arch,
    runtimeChecksumSignature: signedRuntimeChecksumReceipt(),
  };
  await writeFile(pointerPath, JSON.stringify(pointer));
  const packageRecord = {
    pluginId,
    status: "installed",
    version: "1.0.0",
    cacheRef,
    packageHash,
    artifactId: pointer.artifactId,
    platform: process.platform,
    arch: process.arch,
  };
  const health = {
    status: "ready",
    details: { pluginId, version: "1.0.0" },
  };
  const store = {
    getManagedPlugin: (id: string) => id === pluginId ? { enabled: true } as never : undefined,
    getManagedPluginPackage: (id: string) => id === pluginId ? packageRecord as never : undefined,
    getManagedPluginHealthSnapshot: (id: string) => id === pluginId ? health as never : undefined,
  };
  assert.deepEqual(resolveDocumentProcessingPluginAvailability(store, "office"), {
    enabled: true,
    pluginId,
    runtimeMode: "plugin",
  });

  await writeFile(pointerPath, JSON.stringify({ ...pointer, version: "1.1.0", cacheRef: cacheRef.replace("1.0.0", "1.1.0") }));
  const availability = resolveDocumentProcessingPluginAvailability(store, "office");
  assert.equal(availability.enabled, false);
  assert.equal(availability.errorCode, "document_processing_plugin_health_unknown");
});

test("compatibility mode keeps document processing available without a managed record", (t) => {
  const previous = process.env.LING_DOCUMENT_PROCESSING_MODE;
  delete process.env.LING_DOCUMENT_PROCESSING_MODE;
  t.after(() => {
    if (previous === undefined) delete process.env.LING_DOCUMENT_PROCESSING_MODE;
    else process.env.LING_DOCUMENT_PROCESSING_MODE = previous;
  });

  assert.deepEqual(resolveDocumentProcessingPluginAvailability(undefined, "pdf"), { enabled: true });
});

test("plugin mode materialization blocks document extraction when availability is unavailable", (t) => {
  withPluginMode(t);
  const result = pdfExtractorV1.materialize({
    workspaceId: "workspace-test",
    channelId: "channel-test",
    sourceKind: "attachment",
    sourceId: "attachment-pdf",
    sourceFingerprint: "fingerprint-pdf",
    requestedBy: "user_action",
    now: "2026-01-01T00:00:00.000Z",
    maxBytes: 1024 * 1024,
    maxChars: 1_000,
    attachment: {
      id: "attachment-pdf",
      workspaceId: "workspace-test",
      channelId: "channel-test",
      kind: "pdf",
      fileName: "brief.pdf",
      path: "brief.pdf",
      contentType: "application/pdf",
      sizeBytes: 7,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    documentProcessingAvailability: {
      enabled: false,
      errorCode: "document_processing_plugin_not_installed",
      errorMessage: "PDF document processing package is not installed for this workspace.",
    },
  });

  return result.then((materialized) => {
    assert.equal(materialized.status, "blocked");
    assert.equal(materialized.errorCode, "document_processing_plugin_not_installed");
  });
});

test("plugin mode materialization reports the selected runtime for PDF and Office", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ling-document-plugin-materialization-"));
  t.after(async () => {
    closeDocumentProcessingRuntimes();
    await rm(root, { recursive: true, force: true });
  });
  const previousMode = process.env.LING_DOCUMENT_PROCESSING_MODE;
  const previousRuntime = process.env.LING_DOCUMENT_PROCESSING_RUNTIME;
  const previousHome = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = join(root, "config");
  process.env.LING_DOCUMENT_PROCESSING_MODE = "plugin";
  const runtime = join(root, "runtime.mjs");
  await writeFile(runtime, `import { createInterface } from "node:readline";
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  const request = JSON.parse(line);
  const result = request.operation === "extract-pdf"
    ? { format: "pdf", text: "plugin PDF text", total: 1, warnings: [], truncated: false }
    : { format: "docx", text: "plugin Office text", warnings: [], truncated: false };
  process.stdout.write(JSON.stringify({ protocol: "ling.document-processing.v1", id: request.id, ok: true, result }) + "\\n");
}`);
  const { chmod } = await import("node:fs/promises");
  await chmod(runtime, 0o755);
  t.after(() => {
    if (previousMode === undefined) delete process.env.LING_DOCUMENT_PROCESSING_MODE;
    else process.env.LING_DOCUMENT_PROCESSING_MODE = previousMode;
    if (previousRuntime === undefined) delete process.env.LING_DOCUMENT_PROCESSING_RUNTIME;
    else process.env.LING_DOCUMENT_PROCESSING_RUNTIME = previousRuntime;
    if (previousHome === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = previousHome;
  });

  const attachmentsDir = join(root, "attachments");
  await mkdir(attachmentsDir, { recursive: true });
  await writeFile(join(attachmentsDir, "brief.pdf"), "%PDF-1.4");
  await writeFile(join(attachmentsDir, "brief.docx"), "fixture");
  for (const item of [
    { kind: "pdf" as const, pluginId: PDF_DOCUMENTS_PLUGIN_ID, extractor: pdfExtractorV1, fileName: "brief.pdf", contentText: "plugin PDF text" },
    { kind: "office" as const, pluginId: OFFICE_PROCESSING_PLUGIN_ID, extractor: officeExtractorV1, fileName: "brief.docx", contentText: "plugin Office text" },
  ]) {
    process.env.LING_DOCUMENT_PROCESSING_MODE = "plugin";
    const availability = await readyAvailability(item.pluginId);
    assert.deepEqual(availability, { enabled: true, pluginId: item.pluginId, runtimeMode: "plugin" });
    process.env.LING_DOCUMENT_PROCESSING_MODE = "test";
    process.env.LING_DOCUMENT_PROCESSING_RUNTIME = runtime;
    const materialized = await item.extractor.materialize({
      workspaceId: "workspace-test",
      channelId: "channel-test",
      sourceKind: "attachment",
      sourceId: `attachment-${item.kind}`,
      sourceFingerprint: `fingerprint-${item.kind}`,
      requestedBy: "user_action",
      now: "2026-01-01T00:00:00.000Z",
      maxBytes: 1024 * 1024,
      maxChars: 1_000,
      attachmentsDir,
      attachment: {
        id: `attachment-${item.kind}`,
        workspaceId: "workspace-test",
        channelId: "channel-test",
        kind: item.kind,
        fileName: item.fileName,
        path: item.fileName,
        contentType: item.kind === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        sizeBytes: 7,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      documentProcessingAvailability: availability,
    });
    assert.equal(materialized.status, "available", JSON.stringify(materialized));
    assert.equal(materialized.contentText, item.contentText);
    assert.equal(materialized.structuredSummary?.pluginId, item.pluginId);
    assert.equal(materialized.structuredSummary?.runtimeMode, "plugin");
  }
});

function signedRuntimeChecksumReceipt(): string {
  const { privateKey } = generateKeyPairSync("ed25519");
  const checksums = Buffer.from(JSON.stringify({ algorithm: "sha256", files: {} }));
  return `ed25519:${sign(null, Buffer.concat([
    Buffer.from(OFFICIAL_PLUGIN_RUNTIME_SIGNATURE_CONTEXT),
    checksums,
  ]), privateKey).toString("base64")}`;
}

async function readyAvailability(selectedPluginId: string) {
  const packageHash = "b".repeat(64);
  const version = "1.0.0";
  const cacheRef = `host/official-remote/${selectedPluginId.replace(":", "-")}/${version}/${process.platform}/${process.arch}/${packageHash.slice(0, 12)}`;
  const currentRoot = join(process.env.LING_STACK_HOME!, "plugins", "cache", "host", "current");
  const pointer = {
    pluginId: selectedPluginId,
    version,
    cacheRef,
    packageHash,
    artifactId: `${selectedPluginId}-${version}`,
    platform: process.platform,
    arch: process.arch,
    runtimeChecksumSignature: signedRuntimeChecksumReceipt(),
  };
  await mkdir(currentRoot, { recursive: true });
  await writeFile(join(currentRoot, `${selectedPluginId.replace(":", "-")}.json`), JSON.stringify(pointer));
  return resolveDocumentProcessingPluginAvailability({
    getManagedPlugin: id => id === selectedPluginId ? { enabled: true } as never : undefined,
    getManagedPluginPackage: id => id === selectedPluginId ? {
      pluginId: selectedPluginId,
      status: "installed",
      version,
      cacheRef,
      packageHash,
      artifactId: pointer.artifactId,
      platform: process.platform,
      arch: process.arch,
    } as never : undefined,
    getManagedPluginHealthSnapshot: id => id === selectedPluginId ? {
      status: "ready",
      details: { pluginId: selectedPluginId, version },
    } as never : undefined,
  }, selectedPluginId === PDF_DOCUMENTS_PLUGIN_ID ? "pdf" : "office");
}
