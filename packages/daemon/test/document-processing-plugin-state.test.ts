import assert from "node:assert/strict";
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

test("compatibility mode keeps document processing available without a managed record", (t) => {
  const previous = process.env.LING_DOCUMENT_PROCESSING_MODE;
  delete process.env.LING_DOCUMENT_PROCESSING_MODE;
  t.after(() => {
    if (previous === undefined) delete process.env.LING_DOCUMENT_PROCESSING_MODE;
    else process.env.LING_DOCUMENT_PROCESSING_MODE = previous;
  });

  assert.deepEqual(resolveDocumentProcessingPluginAvailability(undefined, "pdf"), { enabled: true });
});
