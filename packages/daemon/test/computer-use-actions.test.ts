import { CUA_DRIVER_PROVIDER_VERSION } from "@ling-stack/contracts";
import assert from "node:assert/strict";
import test from "node:test";
import type { DesktopCuaDriverLease, ComputerActionEvidence, ComputerObservationSnapshot } from "@ling-stack/contracts";
import type { McpServer } from "@ling-stack/core";
import type { PiRunnerMcpToolCallResult as Result } from "@ling-stack/runner-pi";
import type { McpBrokerOptions } from "../dist/context.js";
import { LockedControlActionDeniedError } from "../dist/features/computer-use/locked-control-registry.js";
import { CuaDriverComputerUseProjectionProducer } from "../dist/features/computer-use/cua-driver-producer.js";
import { ComputerApprovals } from "../dist/features/computer-use/action-owner.js";
import { computerToolSchema } from "../dist/features/computer-use/action-adapter.js";
import { ComputerActionFailure, ComputerSnapshotCache } from "../dist/features/computer-use/snapshot-cache.js";
import { ComputerUseProjectionRegistry } from "../dist/features/computer-use/registry.js";
import { createDefaultMcpBroker } from "../dist/features/mcp/broker.js";
import { CuaDriverClientPool } from "../dist/features/plugins/cua-driver-client-pool.js";
import type { CuaDriverLeaseMcpClient } from "../dist/features/plugins/cua-driver-lease-client.js";
import { CuaDriverLeaseRegistry } from "../dist/features/plugins/cua-driver-lease.js";
import { createCuaDriverGenerationBroker } from "../dist/features/plugins/cua-driver-generation-broker.js";

const cwd = "/tmp/ling-actions";
const stamp = "2026-07-20T00:00:00.000Z";
const lease: DesktopCuaDriverLease = { schemaVersion: 1, providerId: "cua-driver", desktopInstanceId: "desktop",
  desktopInstanceEpoch: 1, bridgeConnectionId: "bridge", generation: 1, daemonAuthorityEpoch: "authority",
  workspaceCwd: cwd, endpoint: "http://127.0.0.1:43123/mcp", providerVersion: CUA_DRIVER_PROVIDER_VERSION, distributionRevision: "ling.1",
  integrationMode: "embedded-stdio", expiresAt: "2026-07-20T00:01:00.000Z",
  lockDigest: "a".repeat(64), providerSealDigest: "b".repeat(64), platform: "darwin", architecture: "arm64" };
const server: McpServer = { id: "mcp_cua_driver", workspaceId: cwd, displayName: "Cua Driver", enabled: true,
  required: false, disabledTools: [], status: { kind: "unknown" }, createdAt: stamp, updatedAt: stamp,
  transport: { type: "stdio", command: "unused", args: [], env: {}, secretEnvRefs: {} } };
const native = { pid: 123, window_id: 456 };
const row = { element_index: 7, role: "AXButton", element_token: "private-token", runtime_id: "runtime", label: "Save" };
const structured = (structuredContent: unknown): Result => ({ content: [], details: { structuredContent } });
const sessionId = "computer_use_run";
const unused = async (): Promise<never> => { throw new Error("unexpected"); };

function fixture(t: test.TestContext) {
  const leases = new CuaDriverLeaseRegistry({ workspaceCwd: cwd, daemonAuthorityEpoch: "authority", now: () => stamp });
  assert.ok(leases.publish(lease).accepted);
  const registry = new ComputerUseProjectionRegistry();
  const start = registry.upsert(cwd, { sessionId, runId: "run", conversationId: "conversation",
    target: { kind: "window", displayName: "App" }, startedAt: stamp, updatedAt: stamp, status: "running" });
  const actions: ComputerActionEvidence[] = [];
  const writes: unknown[] = [];
  const state = {
    active: true, locked: false, revoked: false, reads: 0,
    write: async (): Promise<Result> => structured({}),
    observe: () => ({ ...native, elements: [row] }),
  };
  const pool = new CuaDriverClientPool<CuaDriverLeaseMcpClient>({ factory: { async connect() {
    return { check: unused, checkHealth: unused, listTools: unused, async initialize() {}, async close() {},
      async callTool(_, name, input) {
        if (name === "get_window_state") { state.reads++; return structured(state.observe()); }
        writes.push(input);
        return state.write();
      } };
  } } });
  t.after(async () => { leases.clear(); await pool.closeAll(); });
  const broker = createCuaDriverGenerationBroker({ baseBroker: createDefaultMcpBroker(), bundledEnabled: true,
    workspaceCwd: cwd, leaseRegistry: leases, clientPool: pool,
    lockedControlRegistry: { captureActionFence() {
      return { mode: state.locked ? "locked" : "unlocked", assertCurrent() {
        if (state.revoked) throw new LockedControlActionDeniedError("locked_control_authority_rotated");
      } };
    } },
    actionOwner: {
      assertActive() { if (!state.active) throw new ComputerActionFailure("approval_revoked"); },
      publish(_, e, result) { actions.push(e); registry.publishAction(cwd, sessionId, e, result); },
    } });
  let seq = 0;
  function call(name: string, args: unknown, toolCallId = "id" + ++seq, extra: Partial<McpBrokerOptions> = {}) {
    const options: McpBrokerOptions = { runId: "run", workspaceCwd: cwd, toolCallId,
      secretResolver: { resolve: () => ({ configured: false }), status() { throw new Error("unused"); } },
      lockedControlExecution: { runId: "run", computerUseSessionId: sessionId, defaultApproval: "allow", toolCallId },
      ...extra } as McpBrokerOptions;
    return broker.callTool(server, options, name, args);
  }
  async function observe() {
    const result = await call("get_window_state", native);
    assert.doesNotMatch(JSON.stringify(result), /private-token|window_id|element_token/);
    const { snapshot } = result.details as { snapshot: ComputerObservationSnapshot };
    return { ...native, snapshotId: snapshot.snapshotId, snapshotRevision: snapshot.revision, element_index: snapshot.elementIndexes[0] };
  }
  return { observe, call, writes, actions, leases, state, registry, start };
}

test("run schema exposes only Ling observation references and approval binds exact input", () => {
  const schema = computerToolSchema("click", { type: "object", properties: { element_index: {}, element_token: {} } });
  assert.doesNotMatch(JSON.stringify(schema), /element_token/);
  assert.deepEqual((schema as { required: string[] }).required, ["snapshotId","snapshotRevision"]);
  const approvals = new ComputerApprovals();
  approvals.grant("a", "click", { x: 1 }, "id");
  assert.equal(approvals.take("a", "click", { x: 2 }), undefined);
  approvals.grant("a", "click", { x: 1 }, "id");
  assert.deepEqual(approvals.take("a", "click", { x: 1 }), { approvalId: "id" });
  assert.equal(approvals.take("a", "click", { x: 1 }), undefined);
});

test("bounded snapshots retain runtime identity but never reuse removed indexes or expire into another run", () => {
  let time = 0;
  const cache = new ComputerSnapshotCache(() => time);
  const scope = { session: sessionId, generation: "lease" };
  const remember = (elements: unknown[]) => cache.remember(scope, native, { ...native, elements }).snapshot;
  const first = remember([row]);
  assert.deepEqual(remember([{ ...row, element_index: 12 }]).elementIndexes, first.elementIndexes);
  remember([]);
  assert.notDeepEqual(remember([row]).elementIndexes, first.elementIndexes);
  const many = remember(Array.from({ length: 600 }, (_, element_index) => ({ element_index })));
  assert.equal(many.elementCount, 512);
  assert.equal(many.truncation?.omittedElements, 88);
  assert.equal(many.treeDiff?.truncated, true);
  assert.equal(cache.current({ ...scope, session: "other" }), undefined);
  time += 60_001;
  assert.equal(cache.current(scope), undefined);
  assert.throws(() => remember([row, row]), /provider_error/);
});

test("generation broker refuses stale, mismatched, absent, forged or disabled targets before dispatch", async t => {
  const f = fixture(t);
  const old = await f.observe();
  const current = await f.observe();
  for (const [args, code] of [
    [old, "stale_observation"], [{ ...current, snapshotRevision: 1 }, "stale_observation"],
    [{ ...current, window_id: 100 }, "stale_observation"], [{ ...current, pid: 1 }, "stale_observation"],
    [{ ...current, element_index: 999 }, "element_not_found"], [{ ...current, element_token: "forged" }, "invalid_request"],
    [{ ...current, x: 3, y: 4 }, "invalid_request"], [{ ...native }, "stale_observation"],
  ] as const) {
    assert.equal((await f.call("click", args)).isError, true);
    assert.equal(f.actions.at(-1)?.error?.code, code);
  }
  f.state.observe = () => ({ ...native, elements: [{ ...row, enabled: false }] });
  await f.call("click", await f.observe());
  assert.equal(f.actions.at(-1)?.error?.code, "element_not_found");
  assert.equal(f.writes.length, 0);
});

test("one receipt and one audit per tool call, consumed index, private provider output and ordered terminal replay", async t => {
  const f = fixture(t);
  const input = await f.observe();
  f.state.write = async () => ({ content: [{ type: "text", text: "private-value" }] });
  const result = await f.call("click", input, "click1");
  assert.equal(f.actions[0].verification, "unverified");
  assert.ok(f.actions[0].auditId);
  assert.ok(f.registry.privateActionResult(cwd, sessionId, f.actions[0].auditId));
  assert.equal(f.registry.privateActionResult(cwd, "other", f.actions[0].auditId), undefined);
  assert.deepEqual(await f.call("click", input, "click1"), result);
  assert.equal(f.actions.length, 1);
  assert.deepEqual(f.writes, [{ ...native, element_token: "private-token" }]);
  assert.doesNotMatch(JSON.stringify(result), /private-/);
  const active = f.registry.get(cwd, sessionId)!;
  const terminalAt = new Date(Date.parse(active.updatedAt) + 1).toISOString();
  f.registry.upsert(cwd, { ...active, status: "succeeded", updatedAt: terminalAt, terminalAt });
  f.registry.publishAction(cwd, sessionId, { ...f.actions[0], auditId: "late" });
  const events = f.registry.listEvents(cwd, 1).events;
  assert.deepEqual(events.map(e => [e.seq, e.projection?.status]), [[2,"running"],[3,"succeeded"]]);
  assert.equal(events[1].projection?.lastAction?.auditId, f.actions[0].auditId);
  assert.doesNotMatch(JSON.stringify(events), /private-|element_token|window_id|snapshotId/);
});

test("authorized bounded readback compares stable element values and scroll retires old indices", async t => {
  const f = fixture(t);
  const input = await f.observe();
  f.state.observe = () => ({ ...native, elements: [{ ...row, value: "private-other" }] });
  const result = await f.call("set_value", { ...input, value: "private-desired" }, "set", { assertComputerReadbackAllowed() {} });
  assert.equal(f.actions[0].verification, "value_mismatch");
  assert.deepEqual(f.actions[0].treeDiff?.changed, [input.element_index]);
  assert.equal(f.state.reads, 2);
  assert.doesNotMatch(JSON.stringify(result), /private-/);
  const next = await f.observe();
  await f.call("scroll", { ...next, direction: "down" });
  await f.call("click", next);
  assert.equal(f.actions.at(-1)?.error?.code, "stale_observation");
  assert.equal(f.writes.length, 2);
});

test("concurrent writes cannot reuse a snapshot, rotation during dispatch never publishes success", async t => {
  const f = fixture(t);
  const input = await f.observe();
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  let start!: () => void;
  const started = new Promise<void>(resolve => { start = resolve; });
  f.state.write = async () => { start(); await pending; return structured({ verified: true, effect: "confirmed" }); };
  const first = f.call("click", input);
  await started;
  await assert.rejects(f.call("click", input), /action_in_progress/);
  f.leases.clear();
  finish();
  assert.equal((await first).isError, true);
  assert.deepEqual(f.actions.map(a => a.error?.code), ["cua_desktop_lease_stale"]);
  assert.ok(f.leases.publish({ ...lease, generation: 2 }).accepted);
  await f.call("click", input);
  assert.equal(f.actions[1].error?.code, "stale_observation");
  assert.equal(f.writes.length, 1);
});

test("approval or run revocation before and after transport rejects the action", async t => {
  const f = fixture(t);
  const input = await f.observe();
  f.state.active = false;
  await f.call("click", input);
  assert.equal(f.writes.length, 0);
  f.state.active = true;
  f.state.write = async () => { f.state.active = false; return structured({ verified: true, effect: "confirmed" }); };
  await f.call("click", input);
  assert.deepEqual(f.actions.map(a => a.error?.code), ["approval_revoked","approval_revoked"]);
});

test("locked scope uses explicit native indices and a post-result lock fence", async t => {
  const f = fixture(t);
  f.state.locked = true;
  const input = await f.observe();
  f.state.write = async () => { f.state.revoked = true; return structured({ verified: true, effect: "confirmed" }); };
  await f.call("click", input);
  assert.deepEqual(f.writes, [{ ...native, element_index: row.element_index }]);
  assert.equal(f.actions[0].error?.code, "locked_control_denied");
});

test("only supported readback proves success, and a failed optional read cannot repeat a write", async t => {
  const f = fixture(t);
  f.state.write = async () => structured({ verified: true, effect: "confirmed" });
  await f.call("click", await f.observe());
  assert.equal(f.actions[0].verification, "verified");
  const input = await f.observe();
  f.state.write = async () => structured({ verified: true });
  f.state.observe = () => { throw new Error("private diagnostic"); };
  const result = await f.call("click", input, "readback", { assertComputerReadbackAllowed() {} });
  assert.equal(f.actions[1].verification, "unverified");
  assert.equal(f.actions[1].accepted, true);
  assert.doesNotMatch(JSON.stringify(result), /diagnostic/);
  assert.equal(f.writes.length, 2);
});

test("missing approval and stale MCP authority reject without publishing successful evidence", async t => {
  const f = fixture(t);
  const input = await f.observe();
  await f.call("click", input, "ask", { lockedControlExecution: {
    toolCallId: "ask", runId: "run", computerUseSessionId: sessionId, defaultApproval: "ask",
  } });
  assert.equal(f.actions[0].error?.code, "approval_revoked");
  assert.equal(f.writes.length, 0);
  await f.call("click", input, "rotate", { assertResultCurrent() {
    if (f.writes.length) throw new Error("mcp_result_authority_stale");
  } });
  assert.equal(f.actions[1].error?.code, "authority_rotated");
  assert.equal(f.writes.length, 1);
});

test("provider callbacks cannot change a stopping or terminal session back to running", () => {
  const registry = new ComputerUseProjectionRegistry();
  const producer = new CuaDriverComputerUseProjectionProducer({ registry, cwd, runId: "run",
    conversationId: "conversation", startedAt: stamp, eligibleServerIds: [server.id] });
  const call = { request: { toolCallId: "click" }, definition: { registeredName: "cua_click",
    serverId: server.id, rawName: "click", displayName: "Click", sideEffectLevel: "external" as const,
    defaultApproval: "ask" as const, inputSchema: {} } };
  const running = producer.markProviderCallStarted(call)!;
  registry.upsert(cwd, { ...running, status: "stopping", updatedAt: new Date(Date.parse(running.updatedAt) + 1).toISOString() });
  producer.markProviderCallStarted(call);
  assert.equal(registry.get(cwd, sessionId)?.status, "stopping");
  producer.finish("cancelled");
  producer.markProviderCallStarted(call);
  assert.equal(registry.get(cwd, sessionId)?.status, "cancelled");
});
