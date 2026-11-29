import { existsSync } from "node:fs";
import { open } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PDFParse } from "pdf-parse";
import { MAX_EXTRACTED_TEXT } from "./limits.js";
import type { DocumentTextResult } from "./types.js";

configurePdfWorker();

export const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024;

export async function extractPdfText(path: string, maxBytes: number, maxChars: number): Promise<DocumentTextResult> {
  const byteLimit = boundedPositiveInteger(maxBytes, "document_file_limit_invalid", MAX_PDF_FILE_BYTES);
  const charLimit = boundedPositiveInteger(maxChars, "maxChars_invalid", MAX_EXTRACTED_TEXT);
  const bytes = await readBoundedFile(path, byteLimit);
  const parser = new PDFParse({ data: bytes });
  const parsed = await parser.getText().finally(async () => {
    await parser.destroy().catch(() => undefined);
  });
  const text = normalizeText(parsed.text ?? "");
  return {
    format: "pdf",
    text: text.slice(0, charLimit),
    total: parsed.total,
    warnings: [],
    truncated: text.length > charLimit,
  };
}

function boundedPositiveInteger(value: number, code: string, maximum: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(code);
  return Math.min(value, maximum);
}

async function readBoundedFile(path: string, maxBytes: number): Promise<Buffer> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error("document_file_limit_invalid");
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxBytes) throw new Error("document_file_too_large");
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

function normalizeText(value: string): string {
  return value.replace(/\u0000/gu, "").replace(/\r\n?/gu, "\n").replace(/[ \t]+\n/gu, "\n").replace(/\n{3,}/gu, "\n\n").trim();
}

function configurePdfWorker(): void {
  const bundledWorker = new URL("./pdf.worker.mjs", import.meta.url);
  if (existsSync(fileURLToPath(bundledWorker))) {
    PDFParse.setWorker(bundledWorker.href);
    return;
  }
  const entry = createRequire(import.meta.url).resolve("pdf-parse");
  const worker = createRequire(entry).resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
  PDFParse.setWorker(pathToFileURL(worker).href);
}
