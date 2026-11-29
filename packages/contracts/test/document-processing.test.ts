import assert from "node:assert/strict";
import test from "node:test";
import {
  DOCUMENT_PROCESSING_PROTOCOL,
  OFFICE_PROCESSING_PLUGIN_ID,
  OFFICE_DOCUMENTS_PROCESSING_PLUGIN_ID,
  PDF_DOCUMENTS_PLUGIN_ID,
  documentProcessingCapabilities,
  documentProcessingRuntimeCapabilities,
} from "../dist/document-processing.js";

test("document processing contract keeps the PDF and Office plugin identities stable", () => {
  assert.equal(DOCUMENT_PROCESSING_PROTOCOL, "ling.document-processing.v1");
  assert.equal(PDF_DOCUMENTS_PLUGIN_ID, "official:pdf-documents");
  assert.equal(OFFICE_PROCESSING_PLUGIN_ID, "official:office-processing");
  assert.equal(OFFICE_DOCUMENTS_PROCESSING_PLUGIN_ID, OFFICE_PROCESSING_PLUGIN_ID);
  assert.deepEqual(documentProcessingCapabilities, [
    "document:pdf:read",
    "document:pdf:render",
    "document:pdf:ocr",
    "document:office:read",
    "document:office:write",
    "document:office:excel-live",
  ]);
  assert.deepEqual(documentProcessingRuntimeCapabilities, [
    "document:pdf:read",
    "document:office:read",
    "document:office:write",
  ]);
});
