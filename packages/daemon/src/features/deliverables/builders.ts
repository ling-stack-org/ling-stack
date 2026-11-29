import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DeckSpec, DeliverableKind, DeliverableSpec, DocSpec, WorkbookSpec } from "@ling-stack/contracts";
import { buildDeliverable as buildDocumentDeliverable } from "../document-processing/runtime-client.js";

export interface BuiltDeliverable {
  readonly kind: DeliverableKind;
  readonly fileName: string;
  readonly absolutePath: string;
  readonly sizeBytes: number;
}

export async function buildDeckV1(spec: DeckSpec, outputDir: string): Promise<BuiltDeliverable> { return build(spec, outputDir, "deck"); }
export async function buildDocV1(spec: DocSpec, outputDir: string): Promise<BuiltDeliverable> { return build(spec, outputDir, "doc"); }
export async function buildWorkbookV1(spec: WorkbookSpec, outputDir: string): Promise<BuiltDeliverable> { return build(spec, outputDir, "workbook"); }
export async function buildDeliverable(spec: DeliverableSpec, outputDir: string): Promise<BuiltDeliverable> { return build(spec, outputDir, spec.kind); }

async function build(spec: unknown, outputDir: string, kind: DeliverableKind): Promise<BuiltDeliverable> {
  const built = await buildDocumentDeliverable(spec);
  if (built.kind !== kind) throw new Error("deliverable_kind_mismatch");
  const absolutePath = join(outputDir, built.fileName);
  await mkdir(outputDir, { recursive: true });
  await writeFile(absolutePath, built.bytes, { flag: "wx" });
  return { kind: built.kind, fileName: built.fileName, absolutePath, sizeBytes: built.bytes.byteLength };
}
