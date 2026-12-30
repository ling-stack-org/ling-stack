import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  encodeModbusTcpRequest,
  ModbusTcpTransportError,
  parseModbusTcpFrame,
} from "@ling-stack/core";
import {
  ModbusTcpRuntime,
  ModbusTcpRuntimeError,
  ModbusTcpRuntimeExecutionError,
  type ModbusTcpRuntimeTransportV1,
} from "../dist/features/device-support/modbus-tcp-runtime.js";
import { createDaemonServer } from "../dist/index.js";
import { createSqliteRunStore, registerResolvedWorkspace, SqliteModbusTcpCaptureStore, SqliteModbusTcpTargetCatalog } from "../../core/dist/index.js";
import { createSqliteWorkspaceFixture } from "./test-support/sqlite-workspace-fixture.ts";

const profile = {
  schemaVersion: "1.0" as const,
  host: "192.0.2.10",
  port: 502,
  unitId: 7,
  profileRevision: "profile-1",
  connectionRevision: "connection-1",
};

function fakeTransport(
  onFrame: (input: { readonly direction: "request" | "response"; readonly bytes: Uint8Array; readonly frame: import("@ling-stack/core").ModbusTcpFrameV1 }) => void,
  fail = false,
  responseData: (request: import("@ling-stack/core").ModbusTcpRequestIdentityV1 & { readonly data?: Uint8Array }) => Uint8Array = () => new Uint8Array([0, 1, 0, 1]),
): ModbusTcpRuntimeTransportV1 {
  return {
    async connect() {},
    async exchange(request) {
      const requestBytes = encodeModbusTcpRequest(request);
      const requestFrame = parseModbusTcpFrame(requestBytes);
      assert.equal(requestFrame.status, "frame");
      onFrame({ direction: "request", bytes: requestBytes, frame: requestFrame.frame });
      if (fail) throw new ModbusTcpTransportError("request_timeout", "fixture timeout");
      const responseBytes = encodeModbusTcpRequest({
        transactionId: request.transactionId,
        unitId: request.unitId,
        functionCode: request.functionCode,
        data: responseData(request),
      });
      const responseFrame = parseModbusTcpFrame(responseBytes);
      assert.equal(responseFrame.status, "frame");
      onFrame({ direction: "response", bytes: responseBytes, frame: responseFrame.frame });
      return responseFrame.frame;
    },
    close() {},
  };
}

test("Modbus TCP runtime binds a target, captures a typed exchange, and replays it offline", async () => {
  const runtime = new ModbusTcpRuntime({
    transportFactory: (_profile, onFrame) => fakeTransport(onFrame, false, (request) => request.functionCode === 3
      ? new Uint8Array([4, 0x12, 0x34, 0xab, 0xcd])
      : new Uint8Array([0, 1, 0, 1])),
  });
  runtime.registerTarget({ targetId: "bench", profile });
  assert.deepEqual(runtime.listTargets(), [{ targetId: "bench", profile }]);
  const result = await runtime.diagnose("bench", { transactionId: 12, functionCode: 3, data: new Uint8Array([0, 0, 0, 2]) });
  assert.equal(result.capture.records.length, 2);
  assert.deepEqual(runtime.replayCapture(result.capture.captureId).pairs.map((pair) => pair.request.sequence), [1]);
  assert.deepEqual(runtime.getCapture(result.capture.captureId), result.capture);
});

test("Modbus TCP runtime preserves a request capture and exposes its capture id on an uncertain transport result", async () => {
  const runtime = new ModbusTcpRuntime({ transportFactory: (_profile, onFrame) => fakeTransport(onFrame, true) });
  runtime.registerTarget({ targetId: "bench", profile });
  await assert.rejects(
    runtime.diagnose("bench", { transactionId: 13, functionCode: 6, data: new Uint8Array([0, 1, 0, 1]) }),
    (error: unknown) => error instanceof ModbusTcpRuntimeExecutionError
      && error.transportCode === "request_timeout"
      && runtime.getCapture(error.captureId)?.records.length === 1,
  );
});

test("Modbus TCP runtime rejects unknown targets and invalid requests before opening a transport", async () => {
  let created = 0;
  const runtime = new ModbusTcpRuntime({ transportFactory: () => { created += 1; return fakeTransport(() => {}); } });
  await assert.rejects(runtime.diagnose("missing", { transactionId: 1, functionCode: 3 }), { code: "target_not_found" });
  runtime.registerTarget({ targetId: "bench", profile });
  await assert.rejects(runtime.diagnose("bench", { transactionId: 1, functionCode: 0 }), { code: "invalid_request" });
  assert.equal(created, 0);
});

test("Modbus TCP runtime validates typed register reads and writes against captured responses", async () => {
  const runtime = new ModbusTcpRuntime({
    transportFactory: (_profile, onFrame) => fakeTransport(onFrame, false, (request) => {
      if (request.functionCode === 3 || request.functionCode === 4) {
        return request.data?.[3] === 1 ? new Uint8Array([2, 0x12, 0x34]) : new Uint8Array([4, 0x12, 0x34, 0xab, 0xcd]);
      }
      if (request.functionCode === 6) return request.data ?? new Uint8Array();
      return (request.data ?? new Uint8Array()).slice(0, 4);
    }),
  });
  runtime.registerTarget({ targetId: "bench", profile });
  const read = await runtime.registerOperation("bench", { kind: "read_holding_registers", transactionId: 31, address: 10, quantity: 2 });
  assert.deepEqual(read.values, [0x1234, 0xabcd]);
  const single = await runtime.registerOperation("bench", { kind: "write_single_register", transactionId: 32, address: 4, value: 0x1234 });
  assert.equal(single.verified, true);
  assert.deepEqual(single.values, [0x1234]);
  assert.equal(single.capture.records.length, 4);
  const multiple = await runtime.registerOperation("bench", { kind: "write_multiple_registers", transactionId: 33, address: 8, values: [0x1234, 0xabcd] });
  assert.equal(multiple.verified, true);
});

test("Modbus TCP runtime rehydrates durable targets and fences replacement and revoke", async (t) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ling-modbus-runtime-catalog-"));
  const databasePath = join(root, "targets.sqlite");
  const firstCatalog = new SqliteModbusTcpTargetCatalog({ databasePath });
  const transportFactory = (_profile: typeof profile, onFrame: Parameters<typeof fakeTransport>[0]) => fakeTransport(onFrame, false, (request) =>
    request.functionCode === 3 ? new Uint8Array([4, 0x12, 0x34, 0xab, 0xcd]) : new Uint8Array([0, 1, 0, 1]));
  const first = new ModbusTcpRuntime({ targetCatalog: firstCatalog, transportFactory });
  first.registerTarget({ targetId: "bench", profile });
  first.close();
  firstCatalog.close();

  const reopenedCatalog = new SqliteModbusTcpTargetCatalog({ databasePath });
  const reopened = new ModbusTcpRuntime({ targetCatalog: reopenedCatalog, transportFactory });
  t.after(async () => {
    reopened.close();
    reopenedCatalog.close();
    await rm(root, { recursive: true, force: true });
  });
  assert.deepEqual(reopened.listTargets(), [{ targetId: "bench", profile }]);
  const diagnosed = await reopened.diagnose("bench", { transactionId: 41, functionCode: 3, data: new Uint8Array([0, 0, 0, 2]) });
  assert.equal(diagnosed.response.pdu.functionCode, 3);
  assert.throws(
    () => reopened.replaceTarget("bench", { ...profile, connectionRevision: "connection-2" }, "stale"),
    (error: unknown) => error instanceof ModbusTcpRuntimeError && error.code === "target_revision_conflict",
  );
  reopened.replaceTarget("bench", { ...profile, connectionRevision: "connection-2" }, "connection-1");
  reopened.revokeTarget("bench", "connection-2");
  assert.deepEqual(reopened.listTargets(), []);
  await assert.rejects(reopened.diagnose("bench", { transactionId: 42, functionCode: 3 }), { code: "target_not_found" });
});

test("Modbus TCP captures survive runtime restart and remain replayable offline", async (t) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ling-modbus-capture-store-"));
  const targetPath = join(root, "targets.sqlite");
  const capturePath = join(root, "captures.sqlite");
  const targetCatalog = new SqliteModbusTcpTargetCatalog({ databasePath: targetPath });
  const captureStore = new SqliteModbusTcpCaptureStore({ databasePath: capturePath });
  const transportFactory = (_profile: typeof profile, onFrame: Parameters<typeof fakeTransport>[0]) => fakeTransport(onFrame, false, () => new Uint8Array([0, 1, 0, 1]));
  const first = new ModbusTcpRuntime({ targetCatalog, captureStore, transportFactory });
  first.registerTarget({ targetId: "bench", profile });
  const result = await first.diagnose("bench", { transactionId: 51, functionCode: 3, data: new Uint8Array([0, 0, 0, 1]) });
  const captureId = result.capture.captureId;
  first.close();
  targetCatalog.close();
  captureStore.close();

  const reopenedCatalog = new SqliteModbusTcpTargetCatalog({ databasePath: targetPath });
  const reopenedStore = new SqliteModbusTcpCaptureStore({ databasePath: capturePath });
  const reopened = new ModbusTcpRuntime({ targetCatalog: reopenedCatalog, captureStore: reopenedStore, transportFactory });
  t.after(async () => {
    reopened.close();
    reopenedCatalog.close();
    reopenedStore.close();
    await rm(root, { recursive: true, force: true });
  });
  assert.deepEqual(reopened.getCapture(captureId), result.capture);
  assert.equal(reopened.replayCapture(captureId).pairs.length, 1);
});

test("daemon exposes authenticated Modbus TCP target, diagnosis, capture, and replay routes", async (t) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ling-modbus-runtime-route-"));
  const cwd = await createSqliteWorkspaceFixture(join(root, "workspace"));
  await mkdir(cwd, { recursive: true });
  registerResolvedWorkspace(cwd);
  const store = createSqliteRunStore(cwd);
  const targetCatalog = new SqliteModbusTcpTargetCatalog({ databasePath: join(root, "targets.sqlite") });
  const runtime = new ModbusTcpRuntime({
    targetCatalog,
    transportFactory: (_profile, onFrame) => fakeTransport(onFrame, false, (request) => {
      if (request.functionCode === 3 || request.functionCode === 4) {
        return request.data?.[3] === 1 ? new Uint8Array([2, 0x12, 0x34]) : new Uint8Array([4, 0x12, 0x34, 0xab, 0xcd]);
      }
      if (request.functionCode === 6) return request.data!;
      return new Uint8Array([0, 1, 0, 1]);
    }),
  });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd }, { storeFactory: () => store, modbusTcpRuntime: runtime });
  t.after(async () => {
    await daemon.stop();
    targetCatalog.close();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const profileInput = { targetId: "bench", profile };
  const registered = await fetch(`${base}/device-support/modbus-tcp/targets`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(profileInput),
  });
  assert.equal(registered.status, 201);
  assert.deepEqual((await registered.json() as { target: typeof profileInput }).target, profileInput);
  const diagnosed = await fetch(`${base}/device-support/modbus-tcp/targets/bench/diagnose`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ transactionId: 21, functionCode: 3, dataHex: "00000002" }),
  });
  assert.equal(diagnosed.status, 200);
  const result = await diagnosed.json() as { capture: { captureId: string; records: unknown[] } };
  assert.equal(result.capture.records.length, 2);
  const directDiagnosticWrite = await fetch(`${base}/device-support/modbus-tcp/targets/bench/diagnose`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ transactionId: 21, functionCode: 6, dataHex: "00041234" }),
  });
  assert.equal(directDiagnosticWrite.status, 409);
  const typed = await fetch(`${base}/device-support/modbus-tcp/targets/bench/register-operation`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "read_holding_registers", transactionId: 22, address: 10, quantity: 2 }),
  });
  assert.equal(typed.status, 200);
  assert.deepEqual((await typed.json() as { values: number[] }).values, [0x1234, 0xabcd]);
  const directWrite = await fetch(`${base}/device-support/modbus-tcp/targets/bench/register-operation`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "write_single_register", transactionId: 23, address: 4, value: 0x1234 }),
  });
  assert.equal(directWrite.status, 409);
  const prepared = await fetch(`${base}/device-support/modbus-tcp/targets/bench/write-review`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "write_single_register", transactionId: 24, address: 4, value: 0x1234 }),
  });
  assert.equal(prepared.status, 202);
  const preparedBody = await prepared.json() as { review: { reviewId: string; actionDigest: string; status: string } };
  assert.equal(preparedBody.review.status, "pending");
  const confirmed = await fetch(`${base}/device-support/modbus-tcp/targets/bench/write-review/${preparedBody.review.reviewId}/confirm`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ actionDigest: preparedBody.review.actionDigest }),
  });
  assert.equal(confirmed.status, 200);
  assert.equal((await confirmed.json() as { review: { status: string; result?: { verified: boolean } } }).review.status, "verified");
  const replaced = await fetch(`${base}/device-support/modbus-tcp/targets/bench`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ targetId: "bench", profile: { ...profile, connectionRevision: "connection-2" }, expectedConnectionRevision: "connection-1" }),
  });
  assert.equal(replaced.status, 200);
  const revoked = await fetch(`${base}/device-support/modbus-tcp/targets/bench`, {
    method: "DELETE", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedConnectionRevision: "connection-2" }),
  });
  assert.equal(revoked.status, 200);
  const capture = await fetch(`${base}/device-support/modbus-tcp/captures/${result.capture.captureId}`);
  assert.equal(capture.status, 200);
  const replay = await fetch(`${base}/device-support/modbus-tcp/captures/${result.capture.captureId}/replay`, { method: "POST" });
  assert.equal(replay.status, 200);
  assert.equal((await replay.json() as { pairs: unknown[] }).pairs.length, 1);
});

test("typed writes distinguish the echoed command from measured state", async () => {
  const runtime = new ModbusTcpRuntime({ transportFactory: (_profile, onFrame) =>
    fakeTransport(onFrame, false, request => request.functionCode === 6 ? request.data! : new Uint8Array([2, 0, 9])) });
  runtime.registerTarget({ targetId: "bench", profile });
  const result = await runtime.registerOperation("bench", { kind: "write_single_register", transactionId: 65_535, address: 12, value: 7 });
  assert.equal(result.verified, false);
  assert.deepEqual(result.values, [9]);
  assert.equal(result.capture.records.length, 4);
  assert.equal(runtime.replayCapture(result.capture.captureId).pairs.length, 2);
});

test("Modbus TCP write review persists the exact digest and confirms once with FC03 readback", async (t) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ling-modbus-write-review-"));
  const databasePath = join(root, "targets.sqlite");
  const firstCatalog = new SqliteModbusTcpTargetCatalog({ databasePath });
  let frames = 0;
  const transportFactory = (_profile: typeof profile, onFrame: Parameters<typeof fakeTransport>[0]) => fakeTransport(onFrame, false, request => {
    frames += 1;
    if (request.functionCode === 6) return request.data!;
    return new Uint8Array([2, 0x12, 0x34]);
  });
  const runtime = new ModbusTcpRuntime({ targetCatalog: firstCatalog, transportFactory });
  runtime.registerTarget({ targetId: "bench", profile });
  const operation = { kind: "write_single_register" as const, transactionId: 70, address: 4, value: 0x1234 };
  assert.throws(() => runtime.prepareWriteReview("bench", { ...operation, unitId: 8 }), { code: "invalid_request" });
  assert.equal(frames, 0);
  const review = runtime.prepareWriteReview("bench", operation);
  assert.equal(review.status, "pending");
  assert.equal(frames, 0);
  await assert.rejects(runtime.confirmWriteReview(review.reviewId, "0".repeat(64)), { code: "write_review_conflict" });
  runtime.close();
  firstCatalog.close();
  const reopenedCatalog = new SqliteModbusTcpTargetCatalog({ databasePath });
  const reopened = new ModbusTcpRuntime({ targetCatalog: reopenedCatalog, transportFactory });
  t.after(async () => {
    reopened.close();
    reopenedCatalog.close();
    await rm(root, { recursive: true, force: true });
  });
  assert.equal(reopened.getWriteReview(review.reviewId).status, "pending");
  const confirmed = await reopened.confirmWriteReview(review.reviewId, review.actionDigest);
  assert.equal(confirmed.status, "verified");
  assert.equal(confirmed.result?.verified, true);
  assert.equal(frames, 2);
  const replay = await reopened.confirmWriteReview(review.reviewId, review.actionDigest);
  assert.equal(replay.status, "verified");
  assert.equal(frames, 2);
});

test("a Modbus write review expiring at confirmation cannot open a transport or send a frame", async t => {
  let now = "2026-12-26T10:00:00.000Z";
  let transports = 0;
  const runtime = new ModbusTcpRuntime({ now: () => now, transportFactory: (_profile, onFrame) => {
    transports++;
    return fakeTransport(onFrame);
  } });
  t.after(() => runtime.close());
  runtime.registerTarget({ targetId: "bench", profile });
  const operation = { kind: "write_single_register" as const, transactionId: 71, address: 4, value: 0x1234 };
  const direct = runtime.prepareWriteReview("bench", operation, 1_000);
  const readFirst = runtime.prepareWriteReview("bench", operation, 1_000);
  now = direct.expiresAt;
  await assert.rejects(runtime.confirmWriteReview(direct.reviewId, direct.actionDigest), { code: "write_review_expired" });
  assert.equal(runtime.getWriteReview(direct.reviewId).status, "expired");
  assert.equal(runtime.getWriteReview(readFirst.reviewId).status, "expired");
  assert.equal((await runtime.confirmWriteReview(readFirst.reviewId, readFirst.actionDigest)).status, "expired");
  assert.equal(transports, 0);
});

test("Modbus TCP write review preserves an unknown transport outcome without retrying", async () => {
  let frames = 0;
  const runtime = new ModbusTcpRuntime({ transportFactory: (_profile, onFrame) => fakeTransport(input => {
    frames += 1;
    onFrame(input);
  }, true) });
  runtime.registerTarget({ targetId: "bench", profile });
  const review = runtime.prepareWriteReview("bench", { kind: "write_single_register", transactionId: 71, address: 4, value: 0x1234 });
  const confirmed = await runtime.confirmWriteReview(review.reviewId, review.actionDigest);
  assert.equal(confirmed.status, "unknown");
  assert.equal(confirmed.error?.captureId?.startsWith("capture_"), true);
  assert.equal(frames, 1);
  const replay = await runtime.confirmWriteReview(review.reviewId, review.actionDigest);
  assert.equal(replay.status, "unknown");
  assert.equal(frames, 1);
});

test("target changes between a write and readback preserve its capture and block new I/O", async () => {
  const functions: number[] = [];
  const runtime = new ModbusTcpRuntime({ transportFactory: (_profile, onFrame) =>
    fakeTransport(onFrame, false, request => {
      functions.push(request.functionCode);
      runtime.revokeTarget("bench", profile.connectionRevision);
      return request.data!;
    }) });
  runtime.registerTarget({ targetId: "bench", profile });
  await assert.rejects(runtime.diagnose("bench", { transactionId: 1, functionCode: 3, unitId: 8 }), { code: "invalid_request" });
  await assert.rejects(runtime.registerOperation("bench", { kind: "write_single_register", transactionId: 4, address: 1, value: 7, unitId: 8 }), { code: "invalid_request" });
  await assert.rejects(runtime.registerOperation("bench", { kind: "write_single_register", transactionId: 4, address: 1, value: 7 }),
    (error: unknown) => error instanceof ModbusTcpRuntimeExecutionError && runtime.getCapture(error.captureId)?.records.length === 2);
  assert.deepEqual(functions, [6]);
});
