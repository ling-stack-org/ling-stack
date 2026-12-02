import { randomUUID } from "node:crypto";
import { access } from "node:fs/promises";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface, type Interface } from "node:readline";
import { readVerifiedOfficialPluginRuntime } from "@ling-stack/core/official-plugin-runtime";
import {
  DOCUMENT_PROCESSING_PROTOCOL,
  LING_PRODUCT_VERSION,
  OFFICE_PROCESSING_PLUGIN_ID,
  PDF_DOCUMENTS_PLUGIN_ID,
  type DocumentProcessingCapability,
} from "@ling-stack/contracts";
import type {
  OfficeArtifactByteSnapshot,
  OfficeArtifactResultDetails,
  OfficeLocalArtifactToolName,
  PreparedOfficeArtifact,
} from "@ling-stack/document-processing-runtime";

export const PDF_DOCUMENTS_RUNTIME_PLUGIN_ID = PDF_DOCUMENTS_PLUGIN_ID;
export const OFFICE_PROCESSING_RUNTIME_PLUGIN_ID = OFFICE_PROCESSING_PLUGIN_ID;
/** @deprecated Use OFFICE_PROCESSING_RUNTIME_PLUGIN_ID. */
export const OFFICE_DOCUMENTS_RUNTIME_PLUGIN_ID = OFFICE_PROCESSING_RUNTIME_PLUGIN_ID;
export const MAX_EXTRACTED_TEXT = 100_000;
export const MAX_OFFICE_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_PREVIEW_HTML = 256 * 1024;
export const SUPPORTED_EXTENSIONS = new Set([".xlsx", ".docx", ".pptx"]);

export interface DocumentTextResult {
  readonly format: "pdf" | "docx" | "xlsx" | "pptx";
  readonly text: string;
  readonly total?: number;
  readonly metadata?: Record<string, string | number | boolean | null>;
  readonly warnings: readonly string[];
  readonly truncated: boolean;
}

export interface PreparedDocumentArtifact {
  readonly toolName: OfficeLocalArtifactToolName;
  readonly requestedPath: string;
  readonly format: "xlsx" | "docx" | "pptx";
  readonly overwrite: boolean;
  readonly bytes: Buffer;
  readonly resultDetails: OfficeArtifactResultDetails;
}

export interface DocumentProcessingRuntimeHealth {
  readonly protocol: typeof DOCUMENT_PROCESSING_PROTOCOL;
  readonly pluginId: typeof PDF_DOCUMENTS_RUNTIME_PLUGIN_ID | typeof OFFICE_PROCESSING_RUNTIME_PLUGIN_ID;
  readonly version: string;
  readonly status: "ready";
  readonly capabilities: readonly DocumentProcessingCapability[];
  readonly checkedAt: string;
}

export type DocumentProcessingRuntimeErrorCode =
  | "document_processing_plugin_not_installed"
  | "document_processing_plugin_dependency_missing"
  | "document_processing_plugin_incompatible"
  | "document_processing_plugin_failed";

export class DocumentProcessingRuntimeUnavailableError extends Error {
  readonly code: DocumentProcessingRuntimeErrorCode;

  constructor(
    readonly pluginId: string,
    code: DocumentProcessingRuntimeErrorCode = "document_processing_plugin_not_installed",
    cause?: unknown,
  ) {
    super(`Document processing plugin ${pluginId} is not installed or is unavailable.`);
    this.name = "DocumentProcessingRuntimeUnavailableError";
    this.code = code;
    if (cause !== undefined) this.cause = cause;
  }
}

type RuntimeModule = {
  readonly extractPdfText: (path: string, maxBytes: number, maxChars: number) => Promise<DocumentTextResult>;
  readonly extractOfficeText: (path: string, maxBytes: number, maxChars: number) => Promise<DocumentTextResult>;
  readonly validateOfficePath: (path: string, maxBytes: number) => Promise<{ readonly format: "docx" | "xlsx" | "pptx"; readonly sizeBytes: number; readonly warnings: readonly string[] }>;
  readonly prepareOfficeArtifact: (toolName: OfficeLocalArtifactToolName, input: unknown, snapshot?: OfficeArtifactByteSnapshot, signal?: AbortSignal) => Promise<PreparedOfficeArtifact>;
  readonly buildDeliverable: (spec: unknown) => Promise<{ readonly kind: "deck" | "doc" | "workbook"; readonly fileName: string; readonly bytes: Uint8Array }>;
  readonly extractSpreadsheetWorkbook: (path: string, maxBytes: number) => Promise<unknown>;
  readonly extractSpreadsheetSheetWindow: (path: string, sheetIndex: number, requested: Record<string, unknown>, maxBytes: number) => Promise<unknown>;
};

type WireResponse =
  | { readonly protocol: typeof DOCUMENT_PROCESSING_PROTOCOL; readonly id: string; readonly ok: true; readonly result: unknown }
  | { readonly protocol: typeof DOCUMENT_PROCESSING_PROTOCOL; readonly id: string; readonly ok: false; readonly error?: { readonly message?: string; readonly code?: string } };

const runtimeSpecifier = ["@ling-stack", "document-processing-runtime"].join("/");
let compatibilityRuntime: Promise<RuntimeModule | undefined> | undefined;
let compatibilityRuntimeValue: RuntimeModule | undefined;
const processes = new Map<string, PluginProcess>();
const processCreations = new Map<string, Promise<PluginProcess>>();
const processGenerations = new Map<string, number>();
const RUNTIME_REQUEST_TIMEOUT_MS = 120_000;
const MAX_RUNTIME_FRAME_BYTES = 80 * 1024 * 1024;
const CHILD_ENV_KEYS = [
  "PATH", "SystemRoot", "WINDIR", "PATHEXT", "COMSPEC",
  "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "LC_CTYPE", "TZ",
] as const;

export async function extractPdfText(path: string, maxBytes: number, maxChars: number): Promise<DocumentTextResult> {
  return invoke(PDF_DOCUMENTS_RUNTIME_PLUGIN_ID, "extract-pdf", { path, maxBytes, maxChars }, (runtime) => runtime.extractPdfText(path, maxBytes, maxChars));
}

export async function checkDocumentProcessingRuntime(
  pluginId: typeof PDF_DOCUMENTS_RUNTIME_PLUGIN_ID | typeof OFFICE_PROCESSING_RUNTIME_PLUGIN_ID,
): Promise<DocumentProcessingRuntimeHealth> {
  const result = await invoke(pluginId, "health", {}, async () => ({
    protocol: DOCUMENT_PROCESSING_PROTOCOL,
    pluginId,
    version: "compatibility",
    status: "ready" as const,
    capabilities: pluginCapabilities(pluginId),
    checkedAt: new Date().toISOString(),
  }));
  if (!result || result.protocol !== DOCUMENT_PROCESSING_PROTOCOL || result.pluginId !== pluginId
    || typeof result.version !== "string" || result.status !== "ready" || !Array.isArray(result.capabilities)
    || !sameCapabilities(result.capabilities, pluginCapabilities(pluginId))) {
    throw new Error("document_processing_runtime_incompatible");
  }
  return result as DocumentProcessingRuntimeHealth;
}

export async function extractOfficeText(path: string, maxBytes: number, maxChars: number): Promise<DocumentTextResult> {
  return invoke(OFFICE_PROCESSING_RUNTIME_PLUGIN_ID, "extract-office", { path, maxBytes, maxChars }, (runtime) => runtime.extractOfficeText(path, maxBytes, maxChars));
}

export async function validateOfficePath(path: string, maxBytes: number): Promise<{ readonly format: "docx" | "xlsx" | "pptx"; readonly sizeBytes: number; readonly warnings: readonly string[] }> {
  return invoke(OFFICE_PROCESSING_RUNTIME_PLUGIN_ID, "validate-office", { path, maxBytes }, (runtime) => runtime.validateOfficePath(path, maxBytes));
}

export async function prepareOfficeArtifact(
  toolName: OfficeLocalArtifactToolName,
  input: unknown,
  snapshot?: OfficeArtifactByteSnapshot,
  signal?: AbortSignal,
): Promise<PreparedDocumentArtifact> {
  const ownedInput = structuredClone(input);
  if (snapshot && !(snapshot.bytes instanceof Uint8Array)) throw new Error("office_preparation_snapshot_required");
  const ownedSnapshot = snapshot ? { format: snapshot.format, bytes: Buffer.from(snapshot.bytes) } : undefined;
  if (compatibilityRuntimeValue && process.env.LING_DOCUMENT_PROCESSING_MODE !== "plugin") {
    return compatibilityRuntimeValue.prepareOfficeArtifact(toolName, ownedInput, ownedSnapshot, signal);
  }
  const payload = {
    toolName,
    input: ownedInput,
    ...(ownedSnapshot ? { snapshot: { format: ownedSnapshot.format, bytesBase64: ownedSnapshot.bytes.toString("base64") } } : {}),
  };
  const result = await invoke(OFFICE_PROCESSING_RUNTIME_PLUGIN_ID, "prepare-office", payload,
    (runtime) => runtime.prepareOfficeArtifact(toolName, ownedInput, ownedSnapshot, signal), signal);
  return result as PreparedDocumentArtifact;
}

export async function buildDeliverable(spec: unknown): Promise<{ readonly kind: "deck" | "doc" | "workbook"; readonly fileName: string; readonly bytes: Buffer }> {
  const result = await invoke(OFFICE_PROCESSING_RUNTIME_PLUGIN_ID, "build-deliverable", { spec }, (runtime) => runtime.buildDeliverable(spec));
  return { ...result, bytes: Buffer.from(result.bytes) };
}

export async function extractSpreadsheetWorkbook(path: string): Promise<unknown> {
  return invoke(OFFICE_PROCESSING_RUNTIME_PLUGIN_ID, "spreadsheet-workbook", { path, maxBytes: MAX_OFFICE_FILE_BYTES },
    (runtime) => runtime.extractSpreadsheetWorkbook(path, MAX_OFFICE_FILE_BYTES));
}

export async function extractSpreadsheetSheetWindow(path: string, sheetIndex: number, requested: Record<string, unknown>): Promise<unknown> {
  return invoke(OFFICE_PROCESSING_RUNTIME_PLUGIN_ID, "spreadsheet-window", { path, sheetIndex, maxBytes: MAX_OFFICE_FILE_BYTES, ...requested },
    (runtime) => runtime.extractSpreadsheetSheetWindow(path, sheetIndex, requested, MAX_OFFICE_FILE_BYTES));
}

export function closeDocumentProcessingRuntimes(): void {
  for (const pluginId of [PDF_DOCUMENTS_RUNTIME_PLUGIN_ID, OFFICE_PROCESSING_RUNTIME_PLUGIN_ID]) {
    closeDocumentProcessingRuntime(pluginId);
  }
  processes.clear();
  processCreations.clear();
}

export function closeDocumentProcessingRuntime(
  pluginId: typeof PDF_DOCUMENTS_RUNTIME_PLUGIN_ID | typeof OFFICE_PROCESSING_RUNTIME_PLUGIN_ID,
): void {
  processGenerations.set(pluginId, (processGenerations.get(pluginId) ?? 0) + 1);
  processes.get(pluginId)?.stop();
  processes.delete(pluginId);
  processCreations.delete(pluginId);
}

async function invoke<T>(
  pluginId: typeof PDF_DOCUMENTS_RUNTIME_PLUGIN_ID | typeof OFFICE_PROCESSING_RUNTIME_PLUGIN_ID,
  operation: string,
  payload: Record<string, unknown>,
  compatibility: (runtime: RuntimeModule) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const runtime = await loadCompatibilityRuntime();
  if (runtime) return compatibility(runtime);
  const process = await getPluginProcess(pluginId);
  const result = await process.request({ operation, ...payload }, pluginCapability(pluginId, operation), signal);
  if (operation === "prepare-office" || operation === "build-deliverable") {
    const record = result as Record<string, unknown>;
    return { ...record, bytes: decodeRuntimeBytes(record.bytesBase64) } as T;
  }
  return result as T;
}

async function loadCompatibilityRuntime(): Promise<RuntimeModule | undefined> {
  if (process.env.LING_DOCUMENT_PROCESSING_MODE === "plugin"
    || process.env.LING_DOCUMENT_PROCESSING_RUNTIME !== undefined) return undefined;
  compatibilityRuntime ??= import(runtimeSpecifier).then((module) => {
    compatibilityRuntimeValue = module as unknown as RuntimeModule;
    return compatibilityRuntimeValue;
  }).catch(() => undefined);
  return compatibilityRuntime;
}

async function getPluginProcess(pluginId: typeof PDF_DOCUMENTS_RUNTIME_PLUGIN_ID | typeof OFFICE_PROCESSING_RUNTIME_PLUGIN_ID): Promise<PluginProcess> {
  const existing = processes.get(pluginId);
  if (existing) return existing;
  const pending = processCreations.get(pluginId);
  if (pending) return pending;
  const generation = processGenerations.get(pluginId) ?? 0;
  const creation = resolveRuntimeExecutable(pluginId).then((runtime) => {
    const process = new PluginProcess(pluginId, runtime.executablePath, runtime.version);
    if (generation !== (processGenerations.get(pluginId) ?? 0)) {
      process.stop();
      throw new Error("document_processing_runtime_closed");
    }
    processes.set(pluginId, process);
    return process;
  }).finally(() => {
    if (processCreations.get(pluginId) === creation) processCreations.delete(pluginId);
  });
  processCreations.set(pluginId, creation);
  return creation;
}

async function resolveRuntimeExecutable(
  pluginId: typeof PDF_DOCUMENTS_RUNTIME_PLUGIN_ID | typeof OFFICE_PROCESSING_RUNTIME_PLUGIN_ID,
): Promise<{ readonly executablePath: string; readonly version: string }> {
  const configured = process.env.LING_DOCUMENT_PROCESSING_RUNTIME;
  if (configured) {
    if (process.env.LING_DOCUMENT_PROCESSING_MODE !== "test"
      && process.env.LING_DOCUMENT_PROCESSING_MODE !== "development") {
      throw new DocumentProcessingRuntimeUnavailableError(pluginId,
        "document_processing_plugin_incompatible",
        new Error("Unverified document processing runtime overrides are limited to development and test modes."));
    }
    try {
      await access(configured);
    } catch (error) {
      throw new DocumentProcessingRuntimeUnavailableError(pluginId,
        "document_processing_plugin_dependency_missing", error);
    }
    return { executablePath: configured, version: "0.1.0" };
  }
  let runtime;
  try {
    runtime = await readVerifiedOfficialPluginRuntime({
      pluginId,
      lingVersion: LING_PRODUCT_VERSION,
      executable: "runtime/ling-document-processing.mjs",
    });
  } catch (error) {
    throw new DocumentProcessingRuntimeUnavailableError(
      pluginId,
      classifyRuntimeResolutionError(error),
      error,
    );
  }
  if (!runtime) throw new DocumentProcessingRuntimeUnavailableError(pluginId);
  return runtime;
}

function classifyRuntimeResolutionError(error: unknown): DocumentProcessingRuntimeErrorCode {
  const message = error instanceof Error ? error.message : String(error);
  if (/(?:receipt|cache identity|does not match|incompatible|platform|architecture|Ling release)/iu.test(message)) {
    return "document_processing_plugin_incompatible";
  }
  if (/(?:checksum|signature|metadata|inventory|integrity|tamper|changed|invalid official plugin runtime)/iu.test(message)) {
    return "document_processing_plugin_failed";
  }
  if (/(?:ENOENT|not found|no such file|regular directory|directory)/iu.test(message)) {
    return "document_processing_plugin_dependency_missing";
  }
  return "document_processing_plugin_failed";
}

class PluginProcess {
  private readonly pluginId: string;
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly lines: Interface;
  private readonly pending = new Map<string, {
    resolve: (value: unknown) => void;
    reject: (reason: unknown) => void;
    timer: NodeJS.Timeout;
    cleanup?: () => void;
  }>();
  private closed = false;

  constructor(pluginId: string, executablePath: string, version: string) {
    this.pluginId = pluginId;
    const nodeWorker = executablePath.endsWith(".mjs");
    const command = nodeWorker ? process.execPath : executablePath;
    const args = nodeWorker ? [executablePath] : [];
    const env: NodeJS.ProcessEnv = {};
    for (const key of CHILD_ENV_KEYS) {
      const value = process.env[key];
      if (value !== undefined) env[key] = value;
    }
    this.child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], env: {
      ...env,
      ...(nodeWorker && process.versions.electron ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
      LING_DOCUMENT_PROCESSING_PLUGIN: "1",
      LING_DOCUMENT_PROCESSING_PLUGIN_ID: pluginId,
      LING_DOCUMENT_PROCESSING_PLUGIN_VERSION: version,
    } });
    this.lines = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    this.lines.on("line", (line) => this.handleLine(line));
    this.child.on("error", (error) => this.invalidate(error));
    this.child.on("exit", (code, signal) => this.invalidate(new Error(`document_processing_runtime_exit:${code ?? signal ?? "unknown"}`)));
    this.child.stderr.resume();
  }

  request(payload: Record<string, unknown>, capability: DocumentProcessingCapability, signal?: AbortSignal): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error("document_processing_runtime_closed"));
    const id = randomUUID();
    const deadlineAt = new Date(Date.now() + RUNTIME_REQUEST_TIMEOUT_MS).toISOString();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.invalidate(Object.assign(new Error("document_processing_runtime_timeout"), { code: "document_processing_runtime_timeout" }));
      }, RUNTIME_REQUEST_TIMEOUT_MS);
      timer.unref();
      const removePending = (reason: unknown) => {
        const pending = this.pending.get(id);
        if (!pending) return;
        this.pending.delete(id);
        clearTimeout(pending.timer);
        pending.cleanup?.();
        pending.reject(reason);
      };
      const abort = () => removePending(signal?.reason ?? new Error("document_processing_runtime_aborted"));
      this.pending.set(id, { resolve, reject, timer, cleanup: signal ? () => signal.removeEventListener("abort", abort) : undefined });
      if (signal?.aborted) { abort(); return; }
      signal?.addEventListener("abort", abort, { once: true });
      try {
        const wire = `${JSON.stringify({
          protocol: DOCUMENT_PROCESSING_PROTOCOL,
          id,
          capability,
          deadlineAt,
          ...payload,
        })}\n`;
        if (Buffer.byteLength(wire, "utf8") > MAX_RUNTIME_FRAME_BYTES) {
          throw new Error("document_processing_request_too_large");
        }
        this.child.stdin.write(wire);
      } catch (error) {
        removePending(error);
      }
    });
  }

  stop(): void {
    if (this.closed) return;
    this.closed = true;
    if (processes.get(this.pluginId) === this) processes.delete(this.pluginId);
    this.lines.close();
    this.fail(new Error("document_processing_runtime_stopped"));
    terminateChild(this.child);
  }

  private handleLine(line: string): void {
    if (Buffer.byteLength(line, "utf8") > MAX_RUNTIME_FRAME_BYTES) {
      this.invalidate(new Error("document_processing_response_too_large"));
      return;
    }
    let response: WireResponse;
    try { response = JSON.parse(line) as WireResponse; }
    catch { return; }
    if (response.protocol !== DOCUMENT_PROCESSING_PROTOCOL || typeof response.id !== "string") {
      this.invalidate(new Error("document_processing_runtime_protocol_invalid"));
      return;
    }
    const pending = this.pending.get(response.id);
    if (!pending) return;
    this.pending.delete(response.id);
    clearTimeout(pending.timer);
    pending.cleanup?.();
    if (response.ok) pending.resolve(response.result);
    else pending.reject(Object.assign(new Error(response.error?.message ?? "document_processing_runtime_failed"), { code: response.error?.code }));
  }

  private fail(error: unknown): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.cleanup?.();
      pending.reject(error);
    }
    this.pending.clear();
  }

  private invalidate(error: unknown): void {
    if (this.closed) return;
    this.closed = true;
    if (processes.get(this.pluginId) === this) processes.delete(this.pluginId);
    this.fail(error);
    this.lines.close();
    terminateChild(this.child);
  }
}

function terminateChild(child: ChildProcessWithoutNullStreams): void {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  const escalation = setTimeout(() => {
    if (child.exitCode === null) child.kill("SIGKILL");
  }, 1_000);
  escalation.unref();
}

function isValidBase64(value: string): boolean {
  return value.length > 0 && value.length % 4 === 0 && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value);
}

function decodeRuntimeBytes(value: unknown): Buffer {
  if (typeof value !== "string"
    || Buffer.byteLength(value, "utf8") > Math.ceil(MAX_OFFICE_FILE_BYTES / 3) * 4 + 4
    || !isValidBase64(value)) {
    throw new Error("document_processing_response_invalid");
  }
  const bytes = Buffer.from(value, "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_OFFICE_FILE_BYTES) {
    throw new Error("document_processing_response_invalid");
  }
  return bytes;
}

function pluginCapability(
  pluginId: typeof PDF_DOCUMENTS_RUNTIME_PLUGIN_ID | typeof OFFICE_PROCESSING_RUNTIME_PLUGIN_ID,
  operation: string,
): DocumentProcessingCapability {
  if (pluginId === PDF_DOCUMENTS_RUNTIME_PLUGIN_ID) return "document:pdf:read";
  return operation === "prepare-office" || operation === "build-deliverable" ? "document:office:write" : "document:office:read";
}

function pluginCapabilities(
  pluginId: typeof PDF_DOCUMENTS_RUNTIME_PLUGIN_ID | typeof OFFICE_PROCESSING_RUNTIME_PLUGIN_ID,
): readonly DocumentProcessingCapability[] {
  return pluginId === PDF_DOCUMENTS_RUNTIME_PLUGIN_ID
    ? ["document:pdf:read"]
    : ["document:office:read", "document:office:write"];
}

function sameCapabilities(value: unknown[], expected: readonly DocumentProcessingCapability[]): boolean {
  return value.length === expected.length
    && new Set(value).size === value.length
    && value.every((capability): capability is DocumentProcessingCapability =>
      typeof capability === "string" && expected.includes(capability as DocumentProcessingCapability))
    && expected.every((capability) => value.includes(capability));
}
