import { realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative as relativePath, resolve as resolvePath } from "node:path";
import { OFFICE_PROCESSING_PLUGIN_ID } from "@ling-stack/contracts";
import { extractOfficeText } from "../../../document-processing/runtime-client.js";
import type { LingInputExtractor, LingMaterializationRequest, LingMaterializationResult } from "../registry.js";

const SUPPORTED_OFFICE_EXTENSIONS = new Set([".docx", ".xlsx", ".pptx"]);

export const officeExtractorV1: LingInputExtractor = {
  id: "office_text_v1",
  version: "1",
  supportedSourceKinds: ["attachment"],
  supportedContentKinds: ["office_text"],
  supports(input) {
    return input.sourceKind === "attachment" && input.attachment?.kind === "office";
  },
  async materialize(input) {
    return materializeOfficeAttachment(input);
  },
};

async function materializeOfficeAttachment(input: LingMaterializationRequest): Promise<LingMaterializationResult> {
  const attachment = input.attachment;
  if (!attachment) {
    return {
      status: "blocked",
      contentKind: "office_text",
      errorCode: "missing_attachment",
      errorMessage: "Attachment record is missing.",
    };
  }
  if (attachment.kind !== "office") {
    return {
      status: "unsupported",
      contentKind: "office_text",
      errorCode: "unsupported_attachment_kind",
      errorMessage: `${attachment.kind} attachment is not an Office attachment.`,
    };
  }
  if (input.documentProcessingAvailability && !input.documentProcessingAvailability.enabled) {
    return {
      status: "blocked",
      contentKind: "office_text",
      byteCount: attachment.sizeBytes,
      errorCode: input.documentProcessingAvailability.errorCode ?? "document_processing_plugin_not_installed",
      errorMessage: input.documentProcessingAvailability.errorMessage ?? "Office document processing is unavailable.",
    };
  }
  const extension = officeExtension(attachment.fileName);
  if (!SUPPORTED_OFFICE_EXTENSIONS.has(extension)) {
    return {
      status: "unsupported",
      contentKind: "office_text",
      byteCount: attachment.sizeBytes,
      errorCode: "unsupported_office_format",
      errorMessage: `${extension || "unknown"} Office attachments are not supported by office_text_v1.`,
    };
  }
  if (!input.attachmentsDir) {
    return {
      status: "blocked",
      contentKind: "office_text",
      errorCode: "missing_attachments_dir",
      errorMessage: "Attachment storage directory is not available.",
    };
  }
  if (attachment.sizeBytes > input.maxBytes) {
    return {
      status: "blocked",
      contentKind: "office_text",
      byteCount: attachment.sizeBytes,
      errorCode: "too_large",
      errorMessage: `Office attachment is too large for text materialization (${attachment.sizeBytes} bytes).`,
    };
  }
  const absolutePath = await resolveAttachmentPath(input.attachmentsDir, attachment.path);
  if (!absolutePath) {
    return {
      status: "blocked",
      contentKind: "office_text",
      byteCount: attachment.sizeBytes,
      errorCode: "missing_file",
      errorMessage: "Attachment file is missing on disk.",
    };
  }
  try {
    const fileStat = await stat(absolutePath);
    if (!fileStat.isFile() || fileStat.size > input.maxBytes) {
      return {
        status: "blocked",
        contentKind: "office_text",
        byteCount: fileStat.size,
        errorCode: "too_large",
        errorMessage: `Office attachment is too large for text materialization (${fileStat.size} bytes).`,
      };
    }
    const result = await extractOfficeText(absolutePath, input.maxBytes, input.maxChars);
    const extractedText = result.text;
    const warningMessages = result.warnings.slice(0, 3);
    if (!extractedText) {
      return {
        status: "unsupported",
        contentKind: "office_text",
        byteCount: fileStat.size,
        structuredSummary: {
          format: extension.slice(1),
          warnings: warningMessages,
          ...documentProcessingRuntimeMetadata(input.documentProcessingAvailability),
        },
        errorCode: "no_text_extracted",
        errorMessage: `No ${extension.slice(1).toUpperCase()} text was extracted.`,
      };
    }
    const contentText = extractedText;
    const truncated = result.truncated;
    return {
      status: "available",
      contentKind: "office_text",
      contentText,
      structuredSummary: {
        format: extension.slice(1),
        warnings: warningMessages,
        ...documentProcessingRuntimeMetadata(input.documentProcessingAvailability),
      },
      byteCount: fileStat.size,
      tokenEstimate: estimateTokens(contentText),
      truncated,
      errorMessage: truncated ? `Extracted ${extension.slice(1).toUpperCase()} text was truncated.` : undefined,
    };
  } catch (error) {
    const errorCode = error && typeof error === "object" && "code" in error && isDocumentProcessingRuntimeError(error.code)
      ? "document_processing_plugin_unavailable" : "parser_failed";
    return {
      status: "blocked",
      contentKind: "office_text",
      byteCount: attachment.sizeBytes,
      errorCode,
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }
}

function officeExtension(fileName: string): string {
  return extname(fileName).toLowerCase();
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
    ? { pluginId: OFFICE_PROCESSING_PLUGIN_ID, runtimeMode: "plugin" }
    : {};
}

function isDocumentProcessingRuntimeError(value: unknown): boolean {
  return value === "document_processing_plugin_not_installed"
    || (typeof value === "string" && value.startsWith("document_processing_runtime_"));
}
