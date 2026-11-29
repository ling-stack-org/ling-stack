import {
  OFFICE_PROCESSING_PLUGIN_ID,
  PDF_DOCUMENTS_PLUGIN_ID,
  documentProcessingRuntimeCapabilities,
} from "@ling-stack/contracts";
import type { ManagedPluginDescriptor } from "@ling-stack/core";

export function createPdfDocumentsDescriptor(): ManagedPluginDescriptor {
  return {
    id: PDF_DOCUMENTS_PLUGIN_ID,
    displayName: "PDF Documents",
    version: "0.1.0",
    sourceKind: "built-in",
    description: "Optional PDF text extraction runtime for attachments and previews.",
    trustSummary: "PDF parsing runs in a separately installed, signed local runtime.",
    contributions: [{
      kind: "runner",
      id: "document-processing:pdf-documents",
      label: "PDF processing runtime",
      capabilities: documentProcessingRuntimeCapabilities.filter((capability) => capability === "document:pdf:read"),
      sideEffectLevel: "read",
      defaultApproval: "allow",
    }],
    healthChecks: [{ id: "document-processing-runtime", label: "PDF processing runtime", kind: "binary" }],
    defaultEnabled: false,
  };
}

export function createOfficeProcessingDescriptor(): ManagedPluginDescriptor {
  return {
    id: OFFICE_PROCESSING_PLUGIN_ID,
    displayName: "Office Processing",
    version: "0.1.0",
    sourceKind: "built-in",
    description: "Optional Office parsing, editing, and document generation runtime.",
    trustSummary: "Office file processing runs in a separately installed, signed local runtime.",
    contributions: [{
      kind: "runner",
      id: "document-processing:office-processing",
      label: "Office processing runtime",
      capabilities: documentProcessingRuntimeCapabilities.filter((capability) => capability.startsWith("document:office:")),
      sideEffectLevel: "write",
      defaultApproval: "ask",
    }],
    healthChecks: [{ id: "document-processing-runtime", label: "Office processing runtime", kind: "binary" }],
    defaultEnabled: false,
  };
}
