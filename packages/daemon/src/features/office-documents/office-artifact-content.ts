/** Lightweight input validators shared by the Host-side Office coordinator. */
export type OfficeArtifactFormat = "xlsx" | "docx" | "pptx";

export function readRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value as Record<string, unknown>;
}

export function readString(value: unknown, field: string, maxLength: number, allowEmpty = false): string {
  if (typeof value !== "string" || value.length > maxLength || (!allowEmpty && value.length === 0)) {
    throw new Error(`${field} must be a string up to ${maxLength} characters.`);
  }
  return value;
}

export function readArray(value: unknown, field: string, min: number, max: number): readonly unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new Error(`${field} must contain ${min}-${max} items.`);
  return value;
}
