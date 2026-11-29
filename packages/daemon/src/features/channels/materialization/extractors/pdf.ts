import { PDF_DOCUMENTS_PLUGIN_ID } from "@ling-stack/contracts";
import { realpath } from "node:fs/promises";
import { isAbsolute, relative as relativePath, resolve as resolvePath } from "node:path";
import { extractPdfText } from "../../../document-processing/runtime-client.js";
import type { LingInputExtractor, LingMaterializationRequest, LingMaterializationResult } from "../registry.js";

export const pdfExtractorV1: LingInputExtractor = {
  id: "pdf_text_v1",
  version: "1",
  supportedSourceKinds: ["attachment"],
  supportedContentKinds: ["pdf_text"],
  supports(input) {
    return input.sourceKind === "attachment" && input.attachment?.kind === "pdf";
  },
  async materialize(input) {
    return materializePdfAttachment(input);
  },
};

async function materializePdfAttachment(input: LingMaterializationRequest): Promise<LingMaterializationResult> {
  const attachment = input.attachment;
  if (!attachment) {
    return {
      status: "blocked",
      contentKind: "pdf_text",
      errorCode: "missing_attachment",
      errorMessage: "Attachment record is missing.",
    };
  }
  if (attachment.kind !== "pdf") {
    return {
      status: "unsupported",
      contentKind: "pdf_text",
      errorCode: "unsupported_attachment_kind",
      errorMessage: `${attachment.kind} attachment is not a PDF attachment.`,
    };
  }
  if (input.documentProcessingAvailability && !input.documentProcessingAvailability.enabled) {
    return {
      status: "blocked",
      contentKind: "pdf_text",
      byteCount: attachment.sizeBytes,
      errorCode: input.documentProcessingAvailability.errorCode ?? "document_processing_plugin_not_installed",
      errorMessage: input.documentProcessingAvailability.errorMessage ?? "PDF document processing is unavailable.",
    };
  }
  if (!input.attachmentsDir) {
    return {
      status: "blocked",
      contentKind: "pdf_text",
      errorCode: "missing_attachments_dir",
      errorMessage: "Attachment storage directory is not available.",
    };
  }
  if (attachment.sizeBytes > input.maxBytes) {
    return {
      status: "blocked",
      contentKind: "pdf_text",
      byteCount: attachment.sizeBytes,
      errorCode: "too_large",
      errorMessage: `PDF attachment is too large for text materialization (${attachment.sizeBytes} bytes).`,
    };
  }
  const absolutePath = await resolveAttachmentPath(input.attachmentsDir, attachment.path);
  if (!absolutePath) {
    return {
      status: "blocked",
      contentKind: "pdf_text",
      byteCount: attachment.sizeBytes,
      errorCode: "missing_file",
      errorMessage: "Attachment file is missing on disk.",
    };
  }
  try {
    const parsed = await extractPdfText(absolutePath, input.maxBytes, input.maxChars);
    const extractedText = parsed.text;
    if (!extractedText) {
      return {
        status: "unsupported",
        contentKind: "pdf_text",
        byteCount: attachment.sizeBytes,
        structuredSummary: {
          pageCount: parsed.total,
          ...documentProcessingRuntimeMetadata(input.documentProcessingAvailability),
        },
        errorCode: "no_text_extracted",
        errorMessage: "No embedded PDF text was extracted.",
      };
    }
    const contentText = extractedText;
    const truncated = parsed.truncated;
    return {
      status: "available",
      contentKind: "pdf_text",
      contentText,
      structuredSummary: {
        pageCount: parsed.total,
        ...documentProcessingRuntimeMetadata(input.documentProcessingAvailability),
      },
      byteCount: attachment.sizeBytes,
      tokenEstimate: estimateTokens(contentText),
      truncated,
      errorMessage: truncated ? "Extracted PDF text was truncated." : undefined,
    };
  } catch (error) {
    const errorCode = error && typeof error === "object" && "code" in error && isDocumentProcessingRuntimeError(error.code)
      ? "document_processing_plugin_unavailable" : "parser_failed";
    return {
      status: "blocked",
      contentKind: "pdf_text",
      byteCount: attachment.sizeBytes,
      errorCode,
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }
}

async function resolveAttachmentPath(attachmentsDir: string, attachmentPath: string): Promise<string | undefined> {
  const absolutePath = isAbsolute(attachmentPath)
    ? resolvePath(attachmentPath)
    : resolvePath(attachmentsDir, attachmentPath);
  if (!isPathInsideRoot(attachmentsDir, absolutePath)) {
    return undefined;
  }
  try {
    const [realRoot, realFile] = await Promise.all([realpath(attachmentsDir), realpath(absolutePath)]);
    return isPathInsideRoot(realRoot, realFile) ? realFile : undefined;
  } catch {
    return undefined;
  }
}

function isPathInsideRoot(root: string, candidate: string): boolean {
  const relation = relativePath(resolvePath(root), resolvePath(candidate));
  return relation === "" || (!relation.startsWith("..") && !isAbsolute(relation));
}

function estimateTokens(value: string): number {
  return Math.ceil(value.length / 4);
}

function documentProcessingRuntimeMetadata(availability?: LingMaterializationRequest["documentProcessingAvailability"]): Record<string, string> {
  if (availability?.runtimeMode === "plugin" && availability.pluginId) {
    return { pluginId: availability.pluginId, runtimeMode: "plugin" };
  }
  return process.env.LING_DOCUMENT_PROCESSING_MODE === "plugin"
    ? { pluginId: PDF_DOCUMENTS_PLUGIN_ID, runtimeMode: "plugin" }
    : {};
}

function isDocumentProcessingRuntimeError(value: unknown): boolean {
  return value === "document_processing_plugin_not_installed"
    || (typeof value === "string" && value.startsWith("document_processing_runtime_"));
}
