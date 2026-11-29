import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  resolveDocumentProcessingPluginAvailability,
} from "../dist/features/document-processing/plugin-state.js";

const pluginId = "official:office-processing";

function withPluginMode(t: TestContext): void {
  const previous = process.env.LING_DOCUMENT_PROCESSING_MODE;
  process.env.LING_DOCUMENT_PROCESSING_MODE = "plugin";
  t.after(() => {
    if (previous === undefined) delete process.env.LING_DOCUMENT_PROCESSING_MODE;
    else process.env.LING_DOCUMENT_PROCESSING_MODE = previous;
  });
}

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
    runtimeChecksumSignature: "ed25519:fixture",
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
  assert.deepEqual(resolveDocumentProcessingPluginAvailability(store, "office"), { enabled: true });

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
