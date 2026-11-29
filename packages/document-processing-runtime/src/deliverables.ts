import { randomUUID } from "node:crypto";
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import ExcelJS from "exceljs";
import PptxGenJSModule from "pptxgenjs";
import { MAX_OFFICE_FILE_BYTES } from "./limits.js";
import { readBoundedFile } from "./runtime-operations.js";

export interface BuiltDocumentDeliverable {
  readonly kind: "deck" | "doc" | "workbook";
  readonly fileName: string;
  readonly bytes: Buffer;
}

interface PptxSlide { addText(text: unknown, options: Record<string, unknown>): void; addNotes(notes: string): void; }
interface PptxPresentation { title: string; addSlide(): PptxSlide; write(options: { outputType: "nodebuffer"; compression: boolean }): Promise<Uint8Array | ArrayBuffer>; }
const PptxGenJS = PptxGenJSModule as unknown as new () => PptxPresentation;

export async function buildDeliverable(spec: unknown): Promise<BuiltDocumentDeliverable> {
  const value = spec as Record<string, any>;
  if (value.kind === "deck") return buildDeck(value);
  if (value.kind === "doc") return buildDoc(value);
  if (value.kind === "workbook") return buildWorkbook(value);
  throw new Error("deliverable_kind_unsupported");
}

async function buildDeck(spec: Record<string, any>): Promise<BuiltDocumentDeliverable> {
  const pptx = new PptxGenJS();
  pptx.title = spec.title;
  for (const slide of spec.slides) {
    const page = pptx.addSlide();
    if (slide.layout === "title") {
      page.addText(slide.title ?? spec.title, { x: 0.5, y: 2, w: "90%", fontSize: 32, bold: true });
      if (slide.body) page.addText(slide.body, { x: 0.5, y: 3.2, w: "90%", fontSize: 16 });
    } else if (slide.layout === "two_column") {
      page.addText(slide.title ?? "", { x: 0.5, y: 0.3, w: "90%", fontSize: 24, bold: true });
      const bullets = slide.bullets ?? [], half = Math.ceil(bullets.length / 2);
      page.addText(bullets.slice(0, half).map((text: string) => ({ text, options: { bullet: true } })), { x: 0.5, y: 1.2, w: "45%", fontSize: 14 });
      page.addText(bullets.slice(half).map((text: string) => ({ text, options: { bullet: true } })), { x: 5.2, y: 1.2, w: "45%", fontSize: 14 });
    } else {
      page.addText(slide.title ?? "", { x: 0.5, y: 0.3, w: "90%", fontSize: 24, bold: true });
      if (slide.bullets?.length) page.addText(slide.bullets.map((text: string) => ({ text, options: { bullet: true } })), { x: 0.5, y: 1.2, w: "90%", fontSize: 14 });
      if (slide.body) page.addText(slide.body, { x: 0.5, y: 4.5, w: "90%", fontSize: 12 });
    }
    if (slide.notes) page.addNotes(slide.notes);
  }
  return { kind: "deck", fileName: safeFileName(spec.title, "pptx"), bytes: toBuffer(await pptx.write({ outputType: "nodebuffer", compression: true })) };
}

async function buildDoc(spec: Record<string, any>): Promise<BuiltDocumentDeliverable> {
  const children: (Paragraph | Table)[] = [];
  for (const block of spec.blocks) {
    if (block.type === "heading") {
      const level = block.level === 1 ? HeadingLevel.HEADING_1 : block.level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
      children.push(new Paragraph({ text: block.text, heading: level }));
    } else if (block.type === "paragraph") children.push(new Paragraph({ children: [new TextRun(block.text)] }));
    else if (block.type === "bullets") for (const item of block.items) children.push(new Paragraph({ text: item, bullet: { level: 0 } }));
    else {
      const header = new TableRow({ children: block.header.map((cell: string) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: cell, bold: true })] })] })) });
      const rows = block.rows.map((row: string[]) => new TableRow({ children: row.map((cell) => new TableCell({ children: [new Paragraph({ text: cell })] })) }));
      children.push(new Table({ rows: [header, ...rows] }));
    }
  }
  const document = new Document({ creator: "Ling Stack", title: spec.title, sections: [{ children }] });
  return { kind: "doc", fileName: safeFileName(spec.title, "docx"), bytes: Buffer.from(await Packer.toBuffer(document)) };
}

async function buildWorkbook(spec: Record<string, any>): Promise<BuiltDocumentDeliverable> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Ling Stack";
  for (const sheetSpec of spec.sheets) {
    const sheet = workbook.addWorksheet(String(sheetSpec.name).slice(0, 31));
    for (const row of sheetSpec.rows) sheet.addRow([...row]);
  }
  return { kind: "workbook", fileName: safeFileName(spec.title, "xlsx"), bytes: Buffer.from(await workbook.xlsx.writeBuffer()) };
}

export interface SpreadsheetExtraction { readonly workbook: { readonly schemaVersion: 1; readonly sheets: readonly { readonly index: number; readonly name: string; readonly rowCount: number; readonly colCount: number }[] }; readonly sizeBytes: number; }
export interface SpreadsheetWindow { readonly schemaVersion: 1; readonly sheetIndex: number; readonly sheetName: string; readonly rowStart: number; readonly rowEnd: number; readonly colStart: number; readonly colEnd: number; readonly rowCount: number; readonly colCount: number; readonly cells: readonly (readonly { readonly v: string | number | boolean | null; readonly f?: string }[])[]; }

export async function extractSpreadsheetWorkbook(path: string, maxBytes = MAX_OFFICE_FILE_BYTES): Promise<SpreadsheetExtraction> {
  const bytes = await readBoundedFile(path, Math.min(maxBytes, MAX_OFFICE_FILE_BYTES));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const sheets: { index: number; name: string; rowCount: number; colCount: number }[] = [];
  let budget = 2_000_000;
  workbook.eachSheet((sheet: any, index: number) => {
    const colCount = Math.max(sheet.columnCount, 1);
    const rowCount = Math.min(sheet.rowCount, budget > 0 ? Math.floor(budget / colCount) : 0);
    budget -= rowCount * colCount;
    sheets.push({ index: index - 1, name: sheet.name, rowCount, colCount: sheet.columnCount });
  });
  return { workbook: { schemaVersion: 1, sheets }, sizeBytes: bytes.byteLength };
}

export async function extractSpreadsheetSheetWindow(
  path: string,
  sheetIndex: number,
  requested: { rowStart?: number; rowEnd?: number; colStart?: number; colEnd?: number },
  maxBytes = MAX_OFFICE_FILE_BYTES,
): Promise<SpreadsheetWindow> {
  const bytes = await readBoundedFile(path, Math.min(maxBytes, MAX_OFFICE_FILE_BYTES));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const sheet = workbook.worksheets[sheetIndex];
  if (!sheet) throw new Error(`Unknown worksheet index: ${sheetIndex}`);
  const rowCount = sheet.rowCount, colCount = sheet.columnCount;
  const rowStart = clamp(requested.rowStart ?? 0, 0, rowCount), rowEnd = clamp(requested.rowEnd ?? Math.min(rowStart + 100, rowCount), rowStart, rowCount);
  const colStart = clamp(requested.colStart ?? 0, 0, colCount), colEnd = clamp(requested.colEnd ?? Math.min(colStart + 50, colCount), colStart, colCount);
  const cells: { v: string | number | boolean | null; f?: string }[][] = [];
  for (let rowIndex = rowStart; rowIndex < rowEnd; rowIndex += 1) {
    const row: { v: string | number | boolean | null; f?: string }[] = [], sheetRow = sheet.getRow(rowIndex + 1);
    for (let colIndex = colStart; colIndex < colEnd; colIndex += 1) {
      const cell = sheetRow.getCell(colIndex + 1), value = cell.value;
      let normalized: string | number | boolean | null = null;
      if (value !== null && value !== undefined) {
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") normalized = value;
        else if (value instanceof Date) normalized = value.toISOString();
        else if (typeof value === "object" && "result" in value && (value as any).result !== undefined) normalized = normalizeCell((value as any).result);
        else if (typeof value === "object" && "text" in value && typeof (value as any).text === "string") normalized = (value as any).text;
        else normalized = cell.text ?? null;
      }
      const formula = typeof cell.formula === "string" && cell.formula.length > 0 ? cell.formula : undefined;
      row.push(formula ? { v: normalized, f: formula } : { v: normalized });
    }
    cells.push(row);
  }
  return { schemaVersion: 1, sheetIndex, sheetName: sheet.name, rowStart, rowEnd, colStart, colEnd, rowCount, colCount, cells };
}

function normalizeCell(value: unknown): string | number | boolean | null { return value === null || value === undefined ? null : typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? value : String(value); }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, Number.isFinite(value) ? Math.trunc(value) : min)); }
function safeFileName(title: string, extension: string): string { return `${String(title).replace(/[^A-Za-z0-9._\-\u4e00-\u9fff]+/gu, "_").slice(0, 80) || "deliverable"}-${randomUUID().slice(0, 8)}.${extension}`; }
function toBuffer(value: Uint8Array | ArrayBuffer): Buffer { return value instanceof Uint8Array ? Buffer.from(value) : Buffer.from(new Uint8Array(value)); }
