import { open } from "node:fs/promises";
import { extname } from "node:path";
import { OfficeParser } from "officeparser";
import { officeParserConfig, validateOfficeBytes } from "./office-artifact-content.js";
import { MAX_EXTRACTED_TEXT, MAX_OFFICE_FILE_BYTES } from "./limits.js";
import type { DocumentTextResult } from "./types.js";
export type { DocumentTextResult } from "./types.js";

export async function extractOfficeText(path: string, maxBytes: number, maxChars: number): Promise<DocumentTextResult> {
  const format = officeFormat(path);
  const bytes = await readBoundedFile(path, Math.min(maxBytes, MAX_OFFICE_FILE_BYTES));
  return extractOfficeBytes(bytes, format, maxChars);
}

async function extractOfficeBytes(bytes: Buffer, format: "docx" | "xlsx" | "pptx", maxChars: number): Promise<DocumentTextResult> {
  const charLimit = boundedPositiveInteger(maxChars, "maxChars_invalid", MAX_EXTRACTED_TEXT);
  await validateOfficeBytes(bytes, format);
  const ast = await OfficeParser.parseOffice(bytes, { ...officeParserConfig(), fileType: format });
  const raw = (await ast.to("text")).value;
  const text = normalizeText(raw);
  return {
    format,
    text: text.slice(0, charLimit),
    metadata: sanitizeMetadata(ast.metadata),
    warnings: (ast.warnings ?? []).slice(0, 20).map((warning) => String(warning).slice(0, 512)),
    truncated: text.length > charLimit,
  };
}

export async function validateOfficePath(path: string, maxBytes: number): Promise<{ readonly format: "docx" | "xlsx" | "pptx"; readonly sizeBytes: number; readonly warnings: readonly string[] }> {
  const format = officeFormat(path);
  const bytes = await readBoundedFile(path, Math.min(maxBytes, MAX_OFFICE_FILE_BYTES));
  const result = await extractOfficeBytes(bytes, format, MAX_EXTRACTED_TEXT);
  return { format, sizeBytes: bytes.byteLength, warnings: result.warnings };
}

export async function readBoundedFile(
  path: string,
  maxBytes: number,
  tooLargeCode = "office_document_too_large",
): Promise<Buffer> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error("document_file_limit_invalid");
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxBytes) throw new Error(tooLargeCode);
    const bytes = Buffer.allocUnsafe(info.size);
    let offset = 0;
    while (offset < bytes.byteLength) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.byteLength - offset, offset);
      if (bytesRead === 0) throw new Error("document_file_changed");
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (after.size !== info.size) throw new Error("document_file_changed");
    return bytes;
  } finally {
    await handle.close();
  }
}

function officeFormat(path: string): "docx" | "xlsx" | "pptx" {
  const format = extname(path).slice(1).toLowerCase();
  if (format === "docx" || format === "xlsx" || format === "pptx") return format;
  throw new Error("office_document_format_unsupported");
}

function boundedPositiveInteger(value: number, code: string, maximum: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(code);
  return Math.min(value, maximum);
}

function normalizeText(value: string): string {
  return value.replace(/\u0000/gu, "").replace(/\r\n?/gu, "\n").replace(/[ \t]+\n/gu, "\n").replace(/\n{3,}/gu, "\n\n").trim();
}

function sanitizeMetadata(value: unknown): Record<string, string | number | boolean | null> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, string | number | boolean | null> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 50)) {
    if (typeof item === "string") result[key] = item.slice(0, 1_000);
    else if (typeof item === "number" || typeof item === "boolean" || item === null) result[key] = item;
    else if (item instanceof Date) result[key] = item.toISOString();
  }
  return result;
}

