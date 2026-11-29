import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const bundledDaemonUrl = new URL("../dist/daemon/cli.mjs", import.meta.url);

test("packaged daemon leaves document processing libraries to the optional runtime", async () => {
  const bundle = await readFile(bundledDaemonUrl, "utf8");
  for (const dependency of ["pdf-parse", "officeparser", "docx", "exceljs", "pptxgenjs", "xlsx-populate"]) {
    const escapedDependency = dependency.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    assert.doesNotMatch(bundle, new RegExp(`(?:require\\(|from\\s+)[\"']${escapedDependency}[\"']`, "u"),
      `${dependency} must stay outside the packaged daemon bundle`);
  }
  assert.match(bundle, /ling\.document-processing\.v1/u);
  assert.match(bundle, /official:pdf-documents/u);
  assert.match(bundle, /official:office-processing/u);
  assert.match(bundle, /official:office-documents/u);
});
