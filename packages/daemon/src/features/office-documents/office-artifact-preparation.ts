import type { OfficeArtifactByteSnapshot, OfficeArtifactResultDetails, OfficeLocalArtifactToolName } from "@ling-stack/document-processing-runtime";
import { prepareOfficeArtifact as invokeDocumentProcessing } from "../document-processing/runtime-client.js";

export type { OfficeArtifactByteSnapshot, OfficeArtifactResultDetails, OfficeLocalArtifactToolName };

export interface PreparedOfficeArtifact {
  readonly toolName: OfficeLocalArtifactToolName;
  readonly requestedPath: string;
  readonly format: "xlsx" | "docx" | "pptx";
  readonly overwrite: boolean;
  readonly bytes: Buffer;
  readonly resultDetails: OfficeArtifactResultDetails;
}

export async function prepareOfficeArtifact(
  toolName: OfficeLocalArtifactToolName,
  input: unknown,
  snapshot?: OfficeArtifactByteSnapshot,
  signal?: AbortSignal,
): Promise<PreparedOfficeArtifact> {
  return invokeDocumentProcessing(toolName, input, snapshot, signal);
}
