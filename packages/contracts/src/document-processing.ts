export const DOCUMENT_PROCESSING_PROTOCOL = "ling.document-processing.v1" as const;

export const PDF_DOCUMENTS_PLUGIN_ID = "official:pdf-documents" as const;
/** Optional file parsing and generation runtime; distinct from the Office desktop driver plugin. */
export const OFFICE_PROCESSING_PLUGIN_ID = "official:office-processing" as const;
/** @deprecated Use OFFICE_PROCESSING_PLUGIN_ID. */
export const OFFICE_DOCUMENTS_PROCESSING_PLUGIN_ID = OFFICE_PROCESSING_PLUGIN_ID;

export const documentProcessingCapabilities = [
  "document:pdf:read",
  "document:pdf:render",
  "document:pdf:ocr",
  "document:office:read",
  "document:office:write",
  "document:office:excel-live",
] as const;

/** Capabilities currently implemented by the shipped parsing/generation workers. */
export const documentProcessingRuntimeCapabilities = [
  "document:pdf:read",
  "document:office:read",
  "document:office:write",
] as const;

export type DocumentProcessingCapability = (typeof documentProcessingCapabilities)[number];
export type DocumentProcessingFormat = "pdf" | "docx" | "xlsx" | "pptx";
export type DocumentProcessingOperation = "extract_text" | "render" | "ocr" | "create" | "edit";
export type DocumentProcessingRuntimeState =
  | "not_installed"
  | "dependency_missing"
  | "incompatible"
  | "ready"
  | "failed";

export interface DocumentProcessingRequest {
  readonly protocol: typeof DOCUMENT_PROCESSING_PROTOCOL;
  readonly id: string;
  readonly operation: DocumentProcessingOperation;
  readonly format: DocumentProcessingFormat;
  readonly inputPath: string;
  readonly maxBytes: number;
  readonly maxChars?: number;
  readonly capability: DocumentProcessingCapability;
  readonly deadlineAt: string;
}

export interface DocumentProcessingResponse {
  readonly protocol: typeof DOCUMENT_PROCESSING_PROTOCOL;
  readonly id: string;
  readonly ok: boolean;
  readonly result?: {
    readonly contentText?: string;
    readonly structuredSummary?: Record<string, unknown>;
    readonly byteCount?: number;
    readonly truncated?: boolean;
    readonly artifactPath?: string;
  };
  readonly error?: {
    readonly code: string;
    readonly message: string;
  };
}

export interface DocumentProcessingHealth {
  readonly protocol: typeof DOCUMENT_PROCESSING_PROTOCOL;
  readonly pluginId: typeof PDF_DOCUMENTS_PLUGIN_ID | typeof OFFICE_PROCESSING_PLUGIN_ID;
  readonly version: string;
  readonly state: DocumentProcessingRuntimeState;
  readonly capabilities: readonly DocumentProcessingCapability[];
  readonly checkedAt: string;
  readonly errorCode?: string;
}
