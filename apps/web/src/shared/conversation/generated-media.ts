import type { ConversationGeneratedMedia, RunArtifact } from "../../types.js";

export function displayableGeneratedMediaArtifacts(
  item: Pick<ConversationGeneratedMedia, "operation" | "artifacts">,
): readonly RunArtifact[] {
  const expectedType = item.operation === "video_generate" ? "video" : "image";
  return item.artifacts.filter((artifact) => artifact.type === expectedType);
}

export function replyMediaExports(message: {
  readonly linkedRunId?: string;
  readonly videoArtifacts?: readonly RunArtifact[];
  readonly audioArtifacts?: readonly RunArtifact[];
}): readonly RunArtifact[] {
  if (!message.linkedRunId) return [];
  return [
    ...(message.audioArtifacts ?? []).filter(item => item.type === "audio" && item.runId === message.linkedRunId),
    ...(message.videoArtifacts ?? []).filter(item => item.type === "video" && item.runId === message.linkedRunId),
  ];
}
