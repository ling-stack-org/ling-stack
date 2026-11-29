import { extractSpreadsheetSheetWindow as invokeSheetWindow, extractSpreadsheetWorkbook as invokeWorkbook } from "../document-processing/runtime-client.js";

export interface SpreadsheetExtraction {
  readonly workbook: unknown;
  readonly sizeBytes: number;
}

export async function extractSpreadsheetWorkbook(path: string): Promise<SpreadsheetExtraction> {
  return invokeWorkbook(path) as Promise<SpreadsheetExtraction>;
}

export async function extractSpreadsheetSheetWindow(
  path: string,
  sheetIndex: number,
  requested: { rowStart?: number; rowEnd?: number; colStart?: number; colEnd?: number },
): Promise<unknown> {
  return invokeSheetWindow(path, sheetIndex, requested);
}
