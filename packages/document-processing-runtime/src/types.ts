export interface DocumentTextResult {
  readonly format: "pdf" | "docx" | "xlsx" | "pptx";
  readonly text: string;
  readonly total?: number;
  readonly metadata?: Record<string, string | number | boolean | null>;
  readonly warnings: readonly string[];
  readonly truncated: boolean;
}
