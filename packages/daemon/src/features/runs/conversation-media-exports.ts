import { lstatSync, realpathSync, type BigIntStats } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { ConversationNarrationAccumulator, type RunArtifact, type RunEventEnvelope, type RunSession, type RunStore, type WorkUnitKind } from "@ling-stack/core";
import { isPathInsideRoot } from "../../shared/path.js";
import { isRecord } from "../../shared/validation.js";
import { deriveExecutionActionCommandEvidence, executionActionStatusFromCommandEvidence } from "./execution-action-command-evidence.js";
import { isConversationMediaGenerationEligible } from "../media/conversation-tool-handler.js";
import { normalizeWorkspaceRoot, type RunStoreRegistry } from "../../runtime/store-registry.js";
import { publishMedia, resolveMediaTarget } from "./video-artifacts.js";

// Bound filesystem probes per command and retained copies per reply.
const MAX_PATHS = 32;
const MAX_EXPORTS = 8;

interface ExportCall {
  readonly start: Extract<RunEventEnvelope, { type: "tool_start" }>;
  readonly cwd: string;
  readonly before: Map<string, BigIntStats | undefined>;
  readonly inspected: number;
}

function* mediaPaths(text: string): Generator<string> {
  if (!/\.(?:mp4|wav|mp3|ogg|webm)/iu.test(text)) return;
  // Consume whole Markdown links so neither display labels nor URL parameters
  // can accidentally match another file. Angle brackets allow spaces.
  const localText = text.replace(/\b[a-z]+:\/\/[^\s"'`<>()\[\]]+/giu, " ");
  const source = localText.replace(/\[[^[\]\r\n]*\]\(([^()\r\n]+)\)/gu, (_, destination: string) => {
    const path = destination.trim().replace(/^<(.+)>$/u, "$1");
    return /\.(?:mp4|wav|mp3|ogg|webm)$/iu.test(path) ? ` <${path}> ` : " ";
  });
  // An export path printed on its own line may contain unquoted spaces.
  for (const line of source.split(/[\r\n]+/u)) {
    const path = line.trim();
    if (path.length <= 4096 && /\.(?:mp4|wav|mp3|ogg|webm)$/iu.test(path) && /\s/u.test(path)
      && /^(?:[a-z]:[/\\]|\/|[^\s"'`<>]+\/)/iu.test(path)) yield path;
  }
  const pattern = /"([^"\r\n]+\.(?:mp4|wav|mp3|ogg|webm))"|'([^'\r\n]+\.(?:mp4|wav|mp3|ogg|webm))'|`([^`\r\n]+\.(?:mp4|wav|mp3|ogg|webm))`|<([^<>\r\n]+\.(?:mp4|wav|mp3|ogg|webm))>|(?:^|[\s("'`<=*，。：、（])([^\s"'`<>()\[\]|;,=*，。：、（）]+\.(?:mp4|wav|mp3|ogg|webm))(?=$|[\s"'`>)\],;|*，。：！？、（）]|[.?!](?:\s|$))/giu;
  for (const match of source.matchAll(pattern)) {
    const path = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5];
    if (path) yield path;
  }
}

function workspacePath(root: string, physicalRoot: string, cwd: string, raw: string): string | undefined {
  if (raw.length > 4096 || raw.includes("\0") || !/\.(?:mp4|wav|mp3|ogg|webm)$/iu.test(raw)
    || /^(?:[a-z]+:\/\/|~\/|[/\\]{2})/iu.test(raw) || raw.split(/[/\\]/u).includes("..")) return;
  const path = resolve(cwd, raw);
  const base = isPathInsideRoot(root, path) ? root : physicalRoot;
  if (!isPathInsideRoot(base, path)) return;
  const local = relative(base, path);
  if (!local || local.split(sep).some(segment => [".git", ".ling-stack"].includes(segment.toLowerCase()))) return;
  return local;
}

// Never follow a symlink when comparing a tool's inputs and outputs. A missing
// parent is normal when the command creates its output directory.
function revision(root: string, local: string): BigIntStats | undefined | null {
  let path = root;
  const parts = local.split(sep);
  for (const [index, part] of parts.entries()) {
    path = join(path, part);
    let stat;
    try {
      stat = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    } catch (error) {
      if (isRecord(error) && typeof error.code === "string") return null;
      throw error;
    }
    if (!stat) return undefined;
    if (index === parts.length - 1) return stat.isFile() && stat.nlink === 1n ? stat : null;
    if (!stat.isDirectory()) return null;
  }
  return null;
}

export function trackConversationMedia(run: RunSession, workUnitKind: WorkUnitKind,
  createdByActor: string | undefined, registry: RunStoreRegistry, workspaceCwd: string) {
  if (run.workflowStepId || !isConversationMediaGenerationEligible({ createdByActor, workUnitKind })) return;
  return new ConversationMediaExports(run, () => registry.isTrustedWorkspaceRoot(workspaceCwd));
}

/** One live execution attempt. Historical reads only see durable artifacts. */
class ConversationMediaExports {
  private readonly calls = new Map<string, ExportCall>();
  private readonly outputs = new Map<string, { revision: BigIntStats; seq: number }>();
  private readonly narration = new ConversationNarrationAccumulator();
  private readonly root: string;
  private physicalRoot?: string | null;

  constructor(private readonly run: RunSession, private readonly trusted: () => boolean) {
    this.root = resolve(run.cwd);
  }

  get hasOutputs(): boolean { return this.outputs.size > 0; }

  private candidate(cwd: string, path: string): string | undefined {
    if (!/\.(?:mp4|wav|mp3|ogg|webm)$/iu.test(path)) return;
    // Resolve the trusted execution root once, only for tools that mention a media file.
    if (this.physicalRoot === undefined) {
      try {
        this.physicalRoot = this.trusted() ? normalizeWorkspaceRoot(this.root) : null;
      } catch (error) {
        // A failed registry lookup disables media capture for this attempt.
        if (!isRecord(error) || typeof error.code !== "string") throw error;
        this.physicalRoot = null;
        console.warn("conversation_media_workspace_unavailable", error.code);
      }
    }
    if (this.physicalRoot) return workspacePath(this.root, this.physicalRoot, cwd, path);
  }

  observe(event: RunEventEnvelope): void {
    if (event.runId !== this.run.id) return;
    if (this.outputs.size) this.narration.append(event);
    if (event.type !== "tool_start" && event.type !== "tool_end") return;
    const { toolCallId, toolName, parentToolCallId } = event.data;
    if (!toolCallId || parentToolCallId || !["bash", "write", "edit"].includes(toolName)) return;
    if (event.type === "tool_start") {
      const args = event.data.args;
      if (!isRecord(args) || (typeof args.cwd === "string" && args.cwd.includes("\0"))) return;
      const cwd = typeof args.cwd === "string" ? resolve(this.root, args.cwd) : this.root;
      const paths = toolName === "bash" && typeof args.command === "string"
        ? mediaPaths(args.command.replace(/^[^\s]*sh\s+-[a-z]*c\s+(['"])(.*)\1$/su, "$2"))
        : typeof args.path === "string" ? [args.path] : [];
      const before = new Map<string, BigIntStats | undefined>();
      let inspected = 0;
      for (const path of paths) {
        if (++inspected > MAX_PATHS) break;
        const local = this.candidate(cwd, path);
        if (!local || before.has(local)) continue;
        const stat = revision(this.root, local);
        if (stat !== null) before.set(local, stat);
      }
      if (toolName === "bash" || before.size) this.calls.set(toolCallId, { start: event, cwd, before, inspected });
      return;
    }

    const call = this.calls.get(toolCallId);
    this.calls.delete(toolCallId);
    if (!call || call.start.data.toolName !== toolName || event.data.isError !== false || call.start.seq >= event.seq) return;
    if (toolName === "bash") {
      const command = deriveExecutionActionCommandEvidence({ events: [call.start, event], toolCallId });
      if (!command || executionActionStatusFromCommandEvidence(command) !== "succeeded") return;
      const result = event.data.result;
      if (isRecord(result) && typeof result.exitCode === "number" && result.exitCode !== 0) return;
      // A script may report its output only on stdout. A printed path alone
      // never identifies an existing input as a newly created file.
      let inspected = call.inspected;
      for (const chunk of command.outputTail) {
        if (chunk.stream !== "stdout") continue;
        for (const path of mediaPaths(chunk.text)) {
          if (++inspected > MAX_PATHS) break;
          const local = this.candidate(call.cwd, path);
          if (!local || call.before.has(local)) continue;
          const stat = revision(this.root, local);
          if (stat && Number(stat.birthtimeMs) >= Date.parse(call.start.ts) && Number(stat.birthtimeMs) <= Date.parse(event.ts)) {
            call.before.set(local, undefined);
          }
        }
      }
    }
    for (const [local, before] of call.before) {
      const after = revision(this.root, local);
      if (!after || (before && before.ino === after.ino && before.dev === after.dev
        && before.mtimeNs === after.mtimeNs && before.size === after.size)) continue;
      if (this.outputs.size < MAX_PATHS || this.outputs.has(local)) this.outputs.set(local, { revision: after, seq: event.seq });
    }
  }

  async publish(store: RunStore, signal: AbortSignal, notify: (artifact: RunArtifact) => void): Promise<void> {
    if (!this.physicalRoot) return;
    const mentioned = new Map<string, BigIntStats>();
    for (const segment of this.narration.snapshot().narrationSegments) {
      for (const raw of mediaPaths(segment.content)) {
        let path = raw;
        if (raw.includes("%")) {
          try { path = decodeURIComponent(raw); }
          catch (error) { if (!(error instanceof URIError)) throw error; }
        }
        const local = workspacePath(this.root, this.physicalRoot, this.root, path);
        if (!local) continue;
        const output = this.outputs.get(local);
        if (output && output.seq < segment.startEventSequence) mentioned.set(local, output.revision);
        if (mentioned.size >= MAX_EXPORTS) break;
      }
      if (mentioned.size >= MAX_EXPORTS) break;
    }
    for (const [local, expected] of mentioned) {
      if (signal.aborted) break;
      try {
        if (store.getRun(this.run.id)?.status !== "succeeded" || realpathSync(this.root) !== this.physicalRoot) return;
        const target = resolveMediaTarget(this.physicalRoot, local);
        if (target.contentPath !== join(this.physicalRoot, local)) continue;
        const { artifact, created } = await publishMedia(store, this.run.id, target, basename(local), signal, expected);
        if (created) notify(artifact);
      } catch (error) {
        // The reply has committed. A stale export or unavailable storage must
        // leave the text and the other playable results intact.
        if (!signal.aborted) console.warn("conversation_media_unavailable", isRecord(error) ? error.code : undefined);
      }
    }
  }
}
