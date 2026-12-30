import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { EdgeRuntimeProcessBridge, EdgeRuntimeProcessBridgeError } from "../src/edge-runtime-process-bridge.ts";

function request(operationId: string, kind: "execute" | "cancel" = "execute") {
  return {
    schemaVersion: "1.0" as const,
    operationId,
    runtimeId: "edge-1",
    runtimeEpoch: 1,
    leaseId: `lease-${operationId}`,
    bindingId: "binding-1",
    deviceId: "device-1",
    connectionRevision: "connection-1",
    kind,
    idempotencyKey: `idempotency-${operationId}`,
    issuedAt: "2026-12-01T12:00:00.000Z",
  };
}

function bridgeScript(): string {
  return [
    "const readline=require('node:readline');",
    "const rl=readline.createInterface({input:process.stdin});",
    "rl.on('line', line => { const request=JSON.parse(line); process.stdout.write(JSON.stringify({operationId:request.operationId,status:request.kind==='cancel'?'cancelled':'completed',result:{runtimeId:request.runtimeId}})+'\\n'); });",
  ].join("");
}

function invalidCaptureScript(): string {
  return [
    "const readline=require('node:readline');",
    "const rl=readline.createInterface({input:process.stdin});",
    "rl.on('line', line => { const request=JSON.parse(line); process.stdout.write(JSON.stringify({operationId:request.operationId,status:'completed',result:{captureId:request.payload.captureId,protocol:request.payload.protocol,createdAt:'2026-12-01T12:00:00.000Z',frames:[{sequence:0,direction:'tx',capturedAt:'2026-12-01T12:00:00.000Z',bytesBase64:'AQID',digest:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}]}})+'\\n'); });",
  ].join("");
}

test("process bridge exchanges typed JSONL receipts and supports cancellation", async () => {
  const bridge = new EdgeRuntimeProcessBridge({ command: process.execPath, args: ["-e", bridgeScript()], timeoutMs: 5_000 });
  try {
    assert.deepEqual(await bridge.execute(request("operation-1")), {
      status: "completed",
      result: { runtimeId: "edge-1" },
    });
    assert.deepEqual(await bridge.cancel(request("operation-2")), {
      status: "cancelled",
      result: { runtimeId: "edge-1" },
    });
  } finally {
    bridge.close();
  }
});

test("process bridge rejects a capture whose digest does not match its frame bytes", async () => {
  const bridge = new EdgeRuntimeProcessBridge({ command: process.execPath, args: ["-e", invalidCaptureScript()], timeoutMs: 5_000 });
  await assert.rejects(
    () => bridge.capture({ ...request("capture-invalid"), kind: "capture", payload: {
      schemaVersion: "1.0", captureId: "capture-invalid", protocol: "modbus-tcp",
    } }),
    (error: unknown) => error instanceof EdgeRuntimeProcessBridgeError && error.code === "invalid_receipt",
  );
  bridge.close();
});

test("process bridge rejects malformed child receipts", async () => {
  const bridge = new EdgeRuntimeProcessBridge({
    command: process.execPath,
    args: ["-e", "process.stdin.on('data',()=>process.stdout.write('not-json\\n'))"],
    timeoutMs: 5_000,
  });
  await assert.rejects(
    () => bridge.execute(request("operation-invalid")),
    (error: unknown) => error instanceof EdgeRuntimeProcessBridgeError && error.code === "invalid_receipt",
  );
  bridge.close();
});

test("process bridge turns child exit into a process failure", async () => {
  const bridge = new EdgeRuntimeProcessBridge({
    command: process.execPath,
    args: ["-e", "process.stdin.resume(); setTimeout(()=>process.exit(7), 20)"],
    timeoutMs: 5_000,
  });
  await assert.rejects(
    () => bridge.execute(request("operation-exit")),
    (error: unknown) => error instanceof EdgeRuntimeProcessBridgeError && error.code === "process_failed",
  );
  bridge.close();
});

test("process bridge reconnects a fresh child after an uncertain exit", async t => {
  const directory = await mkdtemp(join(tmpdir(), "ling-edge-bridge-reconnect-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const marker = join(directory, "first-child.marker");
  const script = [
    "const fs=require('node:fs');",
    "const readline=require('node:readline');",
    "const first=!fs.existsSync(process.env.LING_EDGE_RECONNECT_MARKER);",
    "const rl=readline.createInterface({input:process.stdin});",
    "rl.on('line', line => { const request=JSON.parse(line); if(first){ fs.writeFileSync(process.env.LING_EDGE_RECONNECT_MARKER,'1'); setTimeout(()=>process.exit(7),20); } else process.stdout.write(JSON.stringify({operationId:request.operationId,status:'completed',result:{reconnected:true}})+'\\n'); });",
  ].join("");
  const bridge = new EdgeRuntimeProcessBridge({
    command: process.execPath,
    args: ["-e", script],
    env: { ...process.env, LING_EDGE_RECONNECT_MARKER: marker },
    timeoutMs: 5_000,
  });
  t.after(() => bridge.close());
  await assert.rejects(() => bridge.execute(request("operation-disconnected")), (error: unknown) =>
    error instanceof EdgeRuntimeProcessBridgeError && error.code === "process_failed");
  bridge.reconnect();
  assert.deepEqual(await bridge.execute(request("operation-reconnected")), {
    status: "completed", result: { reconnected: true },
  });
});

test("same-lease cancellation sends one V1 stop and detaches only the aborted caller", async t => {
  const bridge = new EdgeRuntimeProcessBridge({
    command: process.execPath, args: [fileURLToPath(new URL("./support/edge-operation-worker.ts", import.meta.url))],
    timeoutMs: 5_000,
  });
  t.after(() => bridge.close());
  const input = request("in-flight");
  const lifetime = new AbortController();
  const executing = bridge.execute(input, lifetime.signal);
  await assert.rejects(bridge.execute(input), /already in flight/);
  await assert.rejects(bridge.cancel({ ...input, leaseId: "other" }), /already in flight/);
  const abandoned = new AbortController();
  const cancel = bridge.cancel(input, abandoned.signal);
  const duplicate = bridge.cancel(input, lifetime.signal);
  abandoned.abort();
  await assert.rejects(cancel, /cancelled/);
  const [result, acknowledgement] = await Promise.all([executing, duplicate]);
  assert.deepEqual(result, { status: "cancelled", result: { executions: 1, cancellations: 1 } });
  assert.deepEqual(acknowledgement, result);
  assert.equal(getEventListeners(lifetime.signal, "abort").length, 0);
  const probe = await bridge.execute({ ...request("probe"), kind: "observe" });
  assert.deepEqual(probe.result, { executions: 1, cancellations: 1 });
});

test("closing a process rejects both waiters and an old signal cannot cancel a new child request", async t => {
  const bridge = new EdgeRuntimeProcessBridge({
    command: process.execPath, args: [fileURLToPath(new URL("./support/edge-operation-worker.ts", import.meta.url))],
    timeoutMs: 5_000,
  });
  t.after(() => bridge.close());
  const previous = new AbortController();
  const input = request("reused-after-close");
  const pending = [bridge.execute(input, previous.signal), bridge.cancel(input, previous.signal)];
  bridge.close();
  const next = bridge.execute({ ...input, kind: "observe", leaseId: "next-lease" });
  previous.abort();
  await Promise.all(pending.map(result => assert.rejects(result, /bridge closed/)));
  assert.deepEqual(await next, { status: "completed", result: { executions: 0, cancellations: 0 } });
});
