import { createInterface } from "node:readline";
import { DOCUMENT_PROCESSING_PROTOCOL } from "./protocol.js";

const MAX_REQUEST_FRAME_BYTES = 80 * 1024 * 1024;
const MAX_DEADLINE_MS = 120_000;

export interface WorkerRequest {
  readonly id?: unknown;
  readonly operation?: unknown;
  readonly [key: string]: unknown;
}

export interface DocumentWorkerHealth {
  readonly pluginId?: string;
  readonly version?: string;
  readonly capabilities: readonly string[];
}

export async function runDocumentWorker(
  dispatch: (request: Record<string, unknown>) => Promise<unknown>,
  health: DocumentWorkerHealth,
): Promise<void> {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of input) {
    if (!line.trim()) continue;
    let request: WorkerRequest = {};
    try {
      if (Buffer.byteLength(line, "utf8") > MAX_REQUEST_FRAME_BYTES) {
        throw new Error("document_processing_request_too_large");
      }
      request = JSON.parse(line) as WorkerRequest;
      validateRequest(request, health);
      const result = request.operation === "health"
        ? buildHealth(health)
        : await dispatch(request as Record<string, unknown>);
      writeResponse({ protocol: DOCUMENT_PROCESSING_PROTOCOL, id: request.id, ok: true, result: encode(result) });
    } catch (error) {
      writeResponse({
        protocol: DOCUMENT_PROCESSING_PROTOCOL,
        id: request?.id,
        ok: false,
        error: {
          code: errorCode(error),
          message: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }
}

function errorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error
    && typeof (error as { code?: unknown }).code === "string"
    && (error as { code: string }).code.length > 0) {
    return (error as { code: string }).code;
  }
  if (error instanceof Error && error.name !== "Error" && error.name.length > 0) return error.name;
  if (error instanceof Error && /^[A-Za-z][A-Za-z0-9_.-]{0,127}$/u.test(error.message)) return error.message;
  return "DocumentProcessingError";
}

function writeResponse(response: Record<string, unknown>): void {
  const wire = `${JSON.stringify(response)}\n`;
  if (Buffer.byteLength(wire, "utf8") > MAX_REQUEST_FRAME_BYTES) {
    const fallback = `${JSON.stringify({
      protocol: DOCUMENT_PROCESSING_PROTOCOL,
      id: response.id,
      ok: false,
      error: { code: "document_processing_response_too_large", message: "Document processing response exceeds the frame limit." },
    })}\n`;
    process.stdout.write(fallback);
    return;
  }
  process.stdout.write(wire);
}

function validateRequest(request: WorkerRequest, health: DocumentWorkerHealth): void {
  if (request.protocol !== DOCUMENT_PROCESSING_PROTOCOL || typeof request.id !== "string" || request.id.length === 0) {
    throw new Error("document_processing_request_invalid");
  }
  if (typeof request.deadlineAt !== "string" || !Number.isFinite(Date.parse(request.deadlineAt))
    || Date.parse(request.deadlineAt) <= Date.now()) {
    throw new Error("document_processing_deadline_expired");
  }
  if (Date.parse(request.deadlineAt) - Date.now() > MAX_DEADLINE_MS) {
    throw new Error("document_processing_deadline_too_far");
  }
  if (typeof request.operation !== "string" || typeof request.capability !== "string") {
    throw new Error("document_processing_request_invalid");
  }
  if (request.operation !== "health" && !health.capabilities.includes(request.capability)) {
    throw new Error("document_processing_capability_unavailable");
  }
  const required = requiredCapability(request.operation);
  if (required !== undefined && request.capability !== required) {
    throw new Error("document_processing_capability_mismatch");
  }
}

function requiredCapability(operation: string): string | undefined {
  if (operation === "extract-pdf") return "document:pdf:read";
  if (operation === "extract-office" || operation === "validate-office"
    || operation === "spreadsheet-workbook" || operation === "spreadsheet-window") return "document:office:read";
  if (operation === "prepare-office" || operation === "build-deliverable") return "document:office:write";
  return undefined;
}

function buildHealth(input: DocumentWorkerHealth): Record<string, unknown> {
  return {
    protocol: DOCUMENT_PROCESSING_PROTOCOL,
    status: "ready",
    ...(input.pluginId ? { pluginId: input.pluginId } : {}),
    ...(input.version ? { version: input.version } : {}),
    capabilities: input.capabilities,
    checkedAt: new Date().toISOString(),
  };
}

function encode(value: unknown): unknown {
  if (value && typeof value === "object" && "bytes" in value && (value as { bytes?: unknown }).bytes instanceof Uint8Array) {
    const record = value as Record<string, unknown>;
    const bytes = Buffer.from(record.bytes as Uint8Array);
    if (bytes.byteLength > 50 * 1024 * 1024) throw new Error("document_processing_response_too_large");
    return { ...record, bytesBase64: bytes.toString("base64"), bytes: undefined };
  }
  return value;
}
