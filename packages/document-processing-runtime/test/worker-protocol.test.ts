import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import test from "node:test";

const packageRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const deadlineAt = (): string => new Date(Date.now() + 30_000).toISOString();

test("PDF worker exposes a scoped document-processing protocol", async (t) => {
  const worker = startWorker("pdf-worker.js");
  t.after(() => worker.close());
  const healthResponse = await worker.request({
    protocol: "ling.document-processing.v1",
    operation: "health",
    capability: "document:pdf:read",
    deadlineAt: deadlineAt(),
  });
  assert.equal(healthResponse.ok, true);
  const health = healthResponse.result;
  assert.equal(health?.protocol, "ling.document-processing.v1");
  assert.equal(health?.pluginId, "official:pdf-documents");
  assert.deepEqual(health?.capabilities, ["document:pdf:read"]);

  const rejected = await worker.request({
    protocol: "ling.document-processing.v1",
    operation: "extract-pdf",
    capability: "document:office:read",
    deadlineAt: deadlineAt(),
    path: "/not-authorized.pdf",
    maxBytes: 1,
    maxChars: 1,
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error?.code, "document_processing_capability_unavailable");

  const missing = await worker.request({
    protocol: "ling.document-processing.v1",
    operation: "extract-pdf",
    capability: "document:pdf:read",
    deadlineAt: deadlineAt(),
    path: "/not-found.pdf",
    maxBytes: 1,
    maxChars: 1,
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.error?.code, "ENOENT");
});

test("Office worker bounds spreadsheet file reads before parsing", async (t) => {
  const root = await mkdtemp(resolve(tmpdir(), "ling-office-bounded-read-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = resolve(root, "oversized.xlsx");
  await writeFile(path, Buffer.from([0, 1]));
  const worker = startWorker("office-worker.js");
  t.after(() => worker.close());
  const workbook = await worker.request({
    protocol: "ling.document-processing.v1",
    operation: "spreadsheet-workbook",
    capability: "document:office:read",
    deadlineAt: deadlineAt(),
    path,
    maxBytes: 1,
  });
  assert.equal(workbook.ok, false);
  assert.equal(workbook.error?.code, "office_document_too_large");
  const window = await worker.request({
    protocol: "ling.document-processing.v1",
    operation: "spreadsheet-window",
    capability: "document:office:read",
    deadlineAt: deadlineAt(),
    path,
    sheetIndex: 0,
    maxBytes: 1,
  });
  assert.equal(window.ok, false);
  assert.equal(window.error?.code, "office_document_too_large");

  const zeroBased = await worker.request({
    protocol: "ling.document-processing.v1",
    operation: "spreadsheet-window",
    capability: "document:office:read",
    deadlineAt: deadlineAt(),
    path: resolve(root, "missing.xlsx"),
    sheetIndex: 0,
    rowStart: 0,
    colStart: 0,
    maxBytes: 1,
  });
  assert.equal(zeroBased.ok, false);
  assert.equal(zeroBased.error?.code, "ENOENT");
});

type WorkerResponse = {
  readonly id: string;
  readonly ok: boolean;
  readonly result?: Record<string, unknown>;
  readonly error?: { readonly code?: string; readonly message?: string };
};

function startWorker(entry: string): { request(payload: Record<string, unknown>): Promise<WorkerResponse>; close(): void } {
  const child = spawn(process.execPath, [resolve(packageRoot, "dist", entry)], { stdio: ["pipe", "pipe", "pipe"] });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const pending = new Map<string, (response: WorkerResponse) => void>();
  lines.on("line", (line) => {
    const response = JSON.parse(line) as WorkerResponse;
    pending.get(response.id)?.(response);
    pending.delete(response.id);
  });
  return {
    request(payload) {
      const id = randomUUID();
      return new Promise((resolveResponse) => {
        pending.set(id, resolveResponse);
        child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      });
    },
    close() {
      lines.close();
      child.kill();
    },
  };
}
