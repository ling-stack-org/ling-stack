import { extractOfficeText, validateOfficePath } from "./runtime-operations.js";
import { extractPdfText } from "./pdf-operations.js";
import { prepareOfficeArtifact, type OfficeArtifactByteSnapshot, type OfficeLocalArtifactToolName } from "./office-artifact-preparation.js";
import { buildDeliverable, extractSpreadsheetSheetWindow, extractSpreadsheetWorkbook } from "./deliverables.js";
import { runDocumentWorker } from "./worker-loop.js";

await runDocumentWorker(dispatch, {
  pluginId: process.env.LING_DOCUMENT_PROCESSING_PLUGIN_ID,
  version: process.env.LING_DOCUMENT_PROCESSING_PLUGIN_VERSION,
  capabilities: [
    "document:pdf:read",
    "document:office:read",
    "document:office:write",
  ],
});

async function dispatch(request: Record<string, unknown>): Promise<unknown> {
  switch (request.operation) {
    case "extract-pdf":
      return extractPdfText(readPath(request), readNumber(request, "maxBytes"), readNumber(request, "maxChars"));
    case "extract-office":
      return extractOfficeText(readPath(request), readNumber(request, "maxBytes"), readNumber(request, "maxChars"));
    case "validate-office":
      return validateOfficePath(readPath(request), readNumber(request, "maxBytes"));
    case "prepare-office": {
      const snapshotRecord = request.snapshot && typeof request.snapshot === "object" ? request.snapshot as Record<string, unknown> : undefined;
      const snapshot = snapshotRecord
        ? { format: readString(snapshotRecord, "format"), bytes: Buffer.from(readString(snapshotRecord, "bytesBase64"), "base64") }
        : undefined;
      return prepareOfficeArtifact(readString(request, "toolName") as OfficeLocalArtifactToolName, request.input, snapshot as OfficeArtifactByteSnapshot | undefined);
    }
    case "build-deliverable":
      return buildDeliverable(request.spec);
    case "spreadsheet-workbook":
      return extractSpreadsheetWorkbook(readPath(request), readNumber(request, "maxBytes"));
    case "spreadsheet-window":
      return extractSpreadsheetSheetWindow(readPath(request), readNonNegativeNumber(request, "sheetIndex"), {
        rowStart: optionalNumber(request, "rowStart"), rowEnd: optionalNumber(request, "rowEnd"),
        colStart: optionalNumber(request, "colStart"), colEnd: optionalNumber(request, "colEnd"),
      }, readNumber(request, "maxBytes"));
    default:
      throw new Error("document_processing_operation_unsupported");
  }
}

function readPath(request: Record<string, unknown>): string { return readString(request, "path"); }
function readNumber(request: Record<string, unknown>, key: string): number {
  const value = request[key];
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw new Error(`${key}_invalid`);
  return value as number;
}
function readNonNegativeNumber(request: Record<string, unknown>, key: string): number {
  const value = request[key];
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error(`${key}_invalid`);
  return value as number;
}
function optionalNumber(request: Record<string, unknown>, key: string): number | undefined {
  const value = request[key];
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error(`${key}_invalid`);
  return value as number;
}
function readString(request: Record<string, unknown>, key: string): string {
  const value = request[key];
  if (typeof value !== "string" || value.length === 0) throw new Error(`${key}_invalid`);
  return value;
}
