import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type {
  DeviceRecoveryExecutionRequestV1,
  DeviceRecoveryExecutorBindingV1,
} from "@ling-stack/contracts";
import {
  DeviceRecoveryRuntime,
  DeviceRecoveryRuntimeError,
  InMemoryDeviceRecoveryExecutorRegistry,
  InMemoryDeviceRecoveryStore,
  SqliteDeviceRecoveryStore,
} from "../dist/index.js";

function request(overrides: Partial<DeviceRecoveryExecutionRequestV1> = {}): DeviceRecoveryExecutionRequestV1 {
  return {
    schemaVersion: "1.0",
    recoveryId: "recovery-1",
    taskId: "task-1",
    originalAttemptId: "attempt-1",
    originalActionId: "action-1",
    targetDeviceId: "device-1",
    capabilitySnapshotId: "snapshot-1",
    connectionRevision: "connection-1",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    routeRevision: "route-1",
    plan: {
      schemaVersion: "1.0",
      strategy: "rollback_and_verify",
      verificationCapabilityId: "device.verify",
      baselineObservationIds: ["observation:before"],
      maxAttempts: 2,
      deadlineAt: "2026-11-30T13:00:00.000Z",
      recoveryCapabilityId: "device.rollback",
    },
    requestedAt: "2026-11-30T12:00:00.000Z",
    ...overrides,
  };
}

function binding(overrides: Partial<DeviceRecoveryExecutorBindingV1> = {}) {
  return {
    targetDeviceId: "device-1",
    ownerKind: "daemon" as const,
    ownerId: "daemon-1",
    routeRevision: "route-1",
    connectionRevision: "connection-1",
    ...overrides,
  };
}

test("recovery runtime persists running before execution and requires evidence for verified recovery", async () => {
  let now = "2026-11-30T12:00:01.000Z";
  const runtime = new DeviceRecoveryRuntime({ store: new InMemoryDeviceRecoveryStore(), now: () => now });
  runtime.create(request());
  let runningSeen = false;
  const result = await runtime.execute("recovery-1", {
    binding: binding(),
    async execute(input) {
      runningSeen = runtime.get(input.request.recoveryId).status === "running";
      now = "2026-11-30T12:00:02.000Z";
      return { status: "verified", evidenceRefs: ["evidence:rollback"] };
    },
  });
  assert.equal(runningSeen, true);
  assert.equal(result.status, "verified");
  assert.deepEqual(result.lastReceipt?.evidenceRefs, ["evidence:rollback"]);

  const second = await runtime.execute("recovery-1", {
    binding: binding(),
    async execute() { throw new Error("must not replay terminal recovery"); },
  });
  assert.equal(second.revision, result.revision);
});

test("recovery runtime converts executor interruption to unknown and retry is explicit", async () => {
  let now = "2026-11-30T12:00:01.000Z";
  const runtime = new DeviceRecoveryRuntime({ now: () => now });
  runtime.create(request());
  const unknown = await runtime.execute("recovery-1", { binding: binding(), async execute() { throw new Error("link lost"); } });
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.lastReceipt?.errorCode, "executor_failed");
  const planned = runtime.retryUnknown("recovery-1");
  assert.equal(planned.status, "planned");
  now = "2026-11-30T14:00:00.000Z";
  const expired = await runtime.execute("recovery-1", { binding: binding(), async execute() { throw new Error("must not run after deadline"); } });
  assert.equal(expired.status, "exhausted");
  assert.equal(expired.lastReceipt?.errorCode, "deadline_expired");
});

test("recovery keeps the original nested plan private and checks the source again before retry", async () => {
  const selected = { target: { unit: 1 } };
  const source = request({ plan: { ...request().plan, context: selected } });
  const runtime = new DeviceRecoveryRuntime({
    now: () => source.requestedAt,
    resolveAttempt: () => source,
  });
  const planned = runtime.createFromAttempt(source.originalAttemptId);
  const { recoveryId } = source;
  const outcome = await runtime.execute(recoveryId, { binding: binding(), async execute({ request }) {
    (request.plan.context as typeof selected).target.unit = 2;
    return { status: "unknown" };
  } });
  assert.deepEqual(outcome.request.plan.context, { target: { unit: 1 } });
  (planned.request.plan.context as typeof selected).target.unit = 3;
  selected.target.unit = 4;
  assert.throws(() => runtime.retryUnknown(recoveryId), { code: "conflict" });
  assert.deepEqual(runtime.get(recoveryId), outcome);
  assert.deepEqual(runtime.get(recoveryId).request.plan.context, { target: { unit: 1 } });
});

test("a result on a superseded recovery route stays unknown and retains the evidence", async () => {
  for (const status of ["verified", "failed"] as const) {
    let source = request();
    const runtime = new DeviceRecoveryRuntime({
      now: () => source.requestedAt,
      resolveAttempt: () => source,
    });
    const { recoveryId } = runtime.createFromAttempt(source.originalAttemptId).request;
    await assert.rejects(runtime.execute(recoveryId, {
      binding: binding(),
      async execute() {
        source = { ...source, connectionRevision: "connection-2" };
        return { status, evidenceRefs: ["evidence:previous-route"] };
      },
    }), { code: "conflict" });
    const record = runtime.get(recoveryId);
    assert.equal(record.status, "unknown");
    assert.equal(record.lastReceipt?.status, "unknown");
    assert.equal(record.lastReceipt?.errorCode, "source_changed");
    assert.deepEqual(record.lastReceipt?.evidenceRefs, ["evidence:previous-route"]);
    assert.throws(() => runtime.retryUnknown(recoveryId), { code: "conflict" });
    assert.deepEqual(runtime.get(recoveryId), record);
  }
});

test("recovery runtime rejects an executor bound to another target before persisting a running attempt", async () => {
  const runtime = new DeviceRecoveryRuntime({ now: () => "2026-11-30T12:00:01.000Z" });
  runtime.create(request());
  await assert.rejects(
    () => runtime.execute("recovery-1", {
      binding: binding({ targetDeviceId: "other-device" }),
      async execute() { throw new Error("must not run"); },
    }),
    (error: unknown) => error instanceof DeviceRecoveryRuntimeError && error.code === "executor_binding_mismatch",
  );
  assert.equal(runtime.get("recovery-1").status, "planned");
});

test("recovery executor registry replaces connections and ignores stale disconnects", () => {
  const registry = new InMemoryDeviceRecoveryExecutorRegistry();
  const first = {
    binding: binding(),
    async execute() { return { status: "unknown" as const, errorCode: "link_lost" }; },
  };
  const reconnected = {
    binding: binding({ connectionRevision: "connection-2" }),
    async execute() { return { status: "verified" as const, evidenceRefs: ["evidence:reconnected"] }; },
  };
  registry.register("recovery-1", first);
  assert.equal(registry.get("recovery-1", binding()), first);
  assert.equal(registry.get("recovery-1", binding({ connectionRevision: "connection-2" })), undefined);

  registry.register("recovery-1", reconnected);
  assert.equal(registry.get("recovery-1", binding()), undefined);
  assert.equal(registry.get("recovery-1", reconnected.binding), reconnected);
  assert.equal(registry.unregister("recovery-1", binding()), false);
  assert.equal(registry.get("recovery-1", reconnected.binding), reconnected);
  assert.equal(registry.unregister("recovery-1", reconnected.binding), true);
  assert.equal(registry.get("recovery-1", reconnected.binding), undefined);
});

test("invalid executor outcome is retained as unknown so reconnect can recover", async () => {
  const runtime = new DeviceRecoveryRuntime({ now: () => "2026-11-30T12:00:01.000Z" });
  runtime.create(request());
  await assert.rejects(
    () => runtime.execute("recovery-1", {
      binding: binding(),
      async execute() { return { status: "unexpected" } as never; },
    }),
    (error: unknown) => error instanceof DeviceRecoveryRuntimeError && error.code === "invalid_outcome",
  );
  const record = runtime.get("recovery-1");
  assert.equal(record.status, "unknown");
  assert.equal(record.lastReceipt?.errorCode, "invalid_outcome");
  assert.equal(runtime.retryUnknown("recovery-1").status, "planned");
});

test("sqlite recovery journal reopens unknown state without replaying the executor", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-recovery-runtime-"));
  const databasePath = join(directory, "recovery.sqlite");
  try {
    const firstStore = new SqliteDeviceRecoveryStore({ databasePath });
    const first = new DeviceRecoveryRuntime({ store: firstStore, now: () => "2026-11-30T12:00:01.000Z" });
    first.create(request());
    await first.execute("recovery-1", { binding: binding(), async execute() { throw new Error("interrupted"); } });
    firstStore.close();
    const reopenedStore = new SqliteDeviceRecoveryStore({ databasePath });
    const reopened = new DeviceRecoveryRuntime({ store: reopenedStore, now: () => "2026-11-30T12:00:02.000Z" });
    const recovered = reopened.recoverAfterRestart();
    assert.deepEqual(recovered, []);
    assert.equal(reopened.get("recovery-1").status, "unknown");
    reopenedStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("SQLite restart marks a running recovery unknown once and fences the old executor", async t => {
  const directory = mkdtempSync(join(tmpdir(), "ling-recovery-restart-"));
  const databasePath = join(directory, "recovery.sqlite");
  const firstStore = new SqliteDeviceRecoveryStore({ databasePath });
  const reopened = new SqliteDeviceRecoveryStore({ databasePath });
  t.after(() => {
    reopened.close();
    firstStore.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const first = new DeviceRecoveryRuntime({ store: firstStore, now: () => "2026-11-30T12:00:01.000Z" });
  const { recoveryId } = first.create(request()).request;
  let finish!: () => void;
  const pending = first.execute(recoveryId, {
    binding: binding(),
    async execute() {
      await new Promise<void>(resolve => { finish = resolve; });
      return { status: "verified", evidenceRefs: ["late:result"] };
    },
  });
  const next = new DeviceRecoveryRuntime({ store: reopened, now: () => "2026-11-30T12:00:02.000Z" });
  try {
    assert.equal(next.get(recoveryId).status, "running");
    assert.deepEqual(next.recoverAfterRestart(), [recoveryId]);
    assert.deepEqual(next.recoverAfterRestart(), []);
  } finally {
    finish();
  }
  await assert.rejects(pending, { code: "store_conflict" });
  const interrupted = next.get(recoveryId);
  assert.equal(interrupted.status, "unknown");
  assert.equal(interrupted.lastReceipt?.errorCode, "process_restarted");
  assert.equal(interrupted.attempts, 1);
  assert.equal(next.retryUnknown(recoveryId).status, "planned");
  const result = await next.execute(recoveryId, {
    binding: binding(),
    async execute() { return { status: "unknown" }; },
  });
  assert.equal(result.lastReceipt?.attemptNumber, 2);
  assert.equal(next.retryUnknown(recoveryId).lastReceipt?.errorCode, "max_attempts");
});

test("a recovery deadline aborts a stalled executor and a late receipt cannot replace the durable unknown", async t => {
  const directory = mkdtempSync(join(tmpdir(), "ling-recovery-deadline-"));
  const databasePath = join(directory, "recovery.sqlite");
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const start = Date.parse("2026-11-30T12:59:59.000Z");
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: start });
  const store = new SqliteDeviceRecoveryStore({ databasePath });
  let finish!: (result: { status: "verified"; evidenceRefs: string[] }) => void;
  let signal: AbortSignal | undefined;
  try {
    const runtime = new DeviceRecoveryRuntime({ store });
    runtime.create(request());
    const outcome = runtime.execute("recovery-1", {
      binding: binding(),
      execute(input) {
        signal = input.signal;
        return new Promise(resolve => { finish = resolve; });
      },
    });
    t.mock.timers.tick(999);
    assert.equal(runtime.get("recovery-1").status, "running");
    assert.equal(signal?.aborted, false);
    t.mock.timers.tick(1);
    const result = await outcome;
    assert.equal(signal?.aborted, true);
    assert.equal(result.status, "unknown");
    assert.equal(result.lastReceipt?.errorCode, "deadline_expired");
    finish({ status: "verified", evidenceRefs: ["late:result"] });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(runtime.get("recovery-1"), result);
  } finally {
    store.close();
  }
  const reopened = new SqliteDeviceRecoveryStore({ databasePath });
  try {
    const runtime = new DeviceRecoveryRuntime({ store: reopened });
    assert.equal(runtime.get("recovery-1").status, "unknown");
    let calls = 0;
    await assert.rejects(runtime.execute("recovery-1", {
      binding: binding(), async execute() { calls++; return { status: "unknown" }; },
    }), { code: "conflict" });
    assert.equal(runtime.retryUnknown("recovery-1").status, "exhausted");
    assert.equal(calls, 0);
  } finally {
    reopened.close();
  }
});

test("a result past the deadline cannot verify even if the timer has not fired", async () => {
  let now = "2026-11-30T12:59:59.000Z";
  const runtime = new DeviceRecoveryRuntime({ now: () => now });
  runtime.create(request());
  const result = await runtime.execute("recovery-1", {
    binding: binding(), async execute() {
      now = "2026-11-30T13:00:01.000Z";
      return { status: "verified", evidenceRefs: ["late:verification"] };
    },
  });
  assert.equal(result.status, "unknown");
  assert.equal(result.lastReceipt?.errorCode, "deadline_expired");
});

test("malformed receipt fields cannot strand an attempt in running", async () => {
  for (const outcome of [{ errorCode: "x".repeat(129) }, { evidenceRefs: [" "] }, { evidenceRefs: new Array<string>(1) }]) {
    const runtime = new DeviceRecoveryRuntime({ now: () => "2026-11-30T12:30:00.000Z" });
    runtime.create(request());
    await assert.rejects(runtime.execute("recovery-1", {
      binding: binding(), async execute() { return { status: "failed", ...outcome }; },
    }), { code: "invalid_outcome" });
    const record = runtime.get("recovery-1");
    assert.equal(record.status, "unknown");
    assert.equal(record.lastReceipt?.errorCode, "invalid_outcome");
  }
});
