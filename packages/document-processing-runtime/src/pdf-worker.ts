import { extractPdfText } from "./pdf-operations.js";
import { runDocumentWorker } from "./worker-loop.js";

await runDocumentWorker(async (request) => {
  if (request.operation !== "extract-pdf") throw new Error("document_processing_operation_unsupported");
  return extractPdfText(readString(request, "path"), readNumber(request, "maxBytes"), readNumber(request, "maxChars"));
}, {
  pluginId: "official:pdf-documents",
  version: "0.1.0",
  capabilities: ["document:pdf:read"],
});

function readNumber(request: Record<string, unknown>, key: string): number {
  const value = request[key];
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw new Error(`${key}_invalid`);
  return value as number;
}
function readString(request: Record<string, unknown>, key: string): string {
  const value = request[key];
  if (typeof value !== "string" || value.length === 0) throw new Error(`${key}_invalid`);
  return value;
}
