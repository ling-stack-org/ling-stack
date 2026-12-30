import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceContextManager,
  deviceCapabilityBindingDigest,
  DeviceContextRunner,
  SqliteDeviceContextStore,
  DurableDeviceTaskGraphManager,
  SqliteDeviceTaskGraphStore,
  HOME_ASSISTANT_OFFLINE_PLAYBOOK_V1,
} from "../dist/index.js";

import type { DeviceFabricTargetSelection } from "../dist/index.js";

const builtAt = "2026-11-30T15:00:00.000Z";
const capability = {
  id: "home_assistant.read_state",
  schemaVersion: "1.0" as const,
  semanticVerb: "read state",
  inputSchema: {},
  outputSchema: {},
  sideEffect: "read_only" as const,
  approvalClass: "allow" as const,
  requiredPermissions: [],
  prerequisites: [],
  timeoutMs: 1_000,
  responseBytesLimit: 4_096,
  idempotency: "request" as const,
  supportedDeviceKinds: ["home_assistant" as const],
  supportedTransports: ["https" as const],
};
const observation = {
  id: "ha-state-runner",
  subjectId: "ha-runner",
  source: "home_assistant.read_state",
  value: { state: "unavailable" },
  observedAt: builtAt,
  receivedAt: builtAt,
  freshnessUntil: "2026-11-30T15:00:30.000Z",
  quality: "good" as const,
  provenance: ["ha:entity"],
  redactionClass: "public" as const,
};

function buildPack(manager: DeviceContextManager) {
  return manager.build({
    id: "context-runner",
    revision: "source-revision",
    goal: "diagnose unavailable entity",
    provider: "model",
    targetDeviceIds: ["ha-runner"],
    ownerBindings: [{ ownerKind: "mobile", ownerId: "phone-1", targetDeviceIds: ["ha-runner"] }],
    capabilitySnapshots: [{
      snapshotId: "ha-capability-runner",
      deviceId: "ha-runner",
      adapterId: "home-assistant",
      adapterVersion: "1.0.0",
      contractMajor: 1,
      connectionRevision: "connection-1",
      capabilities: [capability],
      observedAt: builtAt,
      freshnessUntil: "2026-11-30T15:05:00.000Z",
    }],
    observations: [observation],
    evidenceRefs: ["evidence:initial-state"],
    budget: { maxTokens: 2_000, maxBytes: 20_000 },
    builtAt,
    sourceDigest: "source-digest",
  });
}

function fallbackInput() {
  return {
    definition: HOME_ASSISTANT_OFFLINE_PLAYBOOK_V1,
    targetDeviceId: "ha-runner",
    targetDeviceKind: "home_assistant" as const,
    targetProfileId: "home_assistant",
    capabilitySnapshot: {
      snapshotId: "ha-capability-runner",
      deviceId: "ha-runner",
      adapterId: "home-assistant",
      adapterVersion: "1.0.0",
      contractMajor: 1 as const,
      connectionRevision: "connection-1",
      capabilities: [capability],
      observedAt: builtAt,
      freshnessUntil: "2026-11-30T15:05:00.000Z",
    },
    observations: [observation],
    now: "2026-11-30T15:00:05.000Z",
    modelAvailable: false,
  };
}

test("runner records provider and model revisions for an injected model plan", async () => {
  const manager = new DeviceContextManager();
  const pack = buildPack(manager);
  const proposal = {
    schemaVersion: "1.0" as const,
    proposalId: "model-proposal-runner",
    contextPackId: pack.id,
    provider: "model" as const,
    goal: pack.goal,
    nodes: [{ id: "observe", kind: "observation" as const, ownerKind: "mobile" as const, ownerId: "phone-1", targetDeviceId: "ha-runner", dependencyNodeIds: [] }],
    edges: [],
    planningInputDigest: "source-digest",
    generatedAt: builtAt,
    observationIds: [observation.id],
  };
  let plannerModel: unknown;
  const plan = await new DeviceContextRunner(manager).run({
    pack,
    planId: "model-plan-runner",
    model: {
      providerId: "openai", providerRevision: "preset-rev-4", modelId: "gpt-device", modelRevision: "model-rev-7",
      conversationId: "conversation-runner", modelTurnId: "turn-runner",
    },
    planner: { plan: request => { plannerModel = request.model; return { proposal, evidenceRefs: ["evidence:model-plan"] }; } },
    now: "2026-11-30T15:00:03.000Z",
  });
  assert.equal(plan.state, "succeeded");
  assert.deepEqual(plan.modelBinding, {
    providerId: "openai", providerRevision: "preset-rev-4", modelId: "gpt-device", modelRevision: "model-rev-7",
    conversationId: "conversation-runner", modelTurnId: "turn-runner",
  });
  assert.deepEqual(plannerModel, plan.modelBinding);
  assert.equal(manager.store.readProposal(proposal.proposalId)?.proposalId, proposal.proposalId);
});

test("runner persists an unknown model plan when a proposal is unbound", async () => {
  const manager = new DeviceContextManager();
  const pack = buildPack(manager);
  const proposal = {
    schemaVersion: "1.0" as const,
    proposalId: "model-proposal-unbound",
    contextPackId: pack.id,
    provider: "model" as const,
    goal: pack.goal,
    nodes: [{ id: "observe", kind: "observation" as const, ownerKind: "mobile" as const, ownerId: "phone-1", targetDeviceId: "other-device", dependencyNodeIds: [] }],
    edges: [],
    planningInputDigest: "source-digest",
    generatedAt: builtAt,
    observationIds: [observation.id],
  };
  const plan = await new DeviceContextRunner(manager).run({
    pack,
    planId: "model-plan-unbound",
    model: { providerId: "openai", providerRevision: "preset-rev-4", modelId: "gpt-device", modelRevision: "model-rev-7" },
    planner: { plan: () => ({ proposal }) },
    now: "2026-11-30T15:00:03.000Z",
  });
  assert.equal(plan.state, "unknown");
  assert.deepEqual(plan.recovery?.evidenceRefs, ["context:model-invalid-result"]);
  assert.equal(manager.store.readPlan(plan.planId)?.state, "unknown");
});

test("runner hands off an injected provider failure to a durable local recovery and does not replay after reopen", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-context-runner-"));
  const databasePath = join(directory, "context.sqlite");
  let plannerCalls = 0;
  try {
    const firstStore = new SqliteDeviceContextStore({ databasePath });
    const firstManager = new DeviceContextManager({ store: firstStore });
    const pack = buildPack(firstManager);
    const request = {
      pack,
      planId: "model-plan-failure",
      model: { providerId: "openai", providerRevision: "preset-rev-5", modelId: "gpt-device", modelRevision: "model-rev-8" },
      planner: { plan: () => { plannerCalls += 1; throw new Error("injected provider timeout"); } },
      now: "2026-11-30T15:00:04.000Z",
      fallback: {
        planId: "local-plan-recovery",
        revision: "playbook-rev-3",
        input: fallbackInput(),
        inputDigest: "local-input-digest",
        handoffReason: "provider_error" as const,
        handoffEvidenceRefs: ["evidence:provider-timeout"],
        recovery: { state: "recovered" as const, evidenceRefs: ["evidence:local-readback"] },
      },
    };
    const localPlan = await new DeviceContextRunner(firstManager).run(request);
    assert.equal(plannerCalls, 1);
    assert.equal(localPlan.state, "succeeded");
    assert.equal(localPlan.handoff?.fromPlanId, "model-plan-failure");
    assert.deepEqual(localPlan.handoff?.evidenceRefs, ["evidence:provider-timeout"]);
    assert.deepEqual(localPlan.recovery?.evidenceRefs, ["evidence:local-readback"]);
    assert.deepEqual(localPlan.modelBinding, request.model);
    assert.equal(firstStore.readPlan("model-plan-failure")?.state, "unknown");
    firstStore.close();

    const secondStore = new SqliteDeviceContextStore({ databasePath });
    const secondManager = new DeviceContextManager({ store: secondStore });
    const reopened = await new DeviceContextRunner(secondManager).run({
      ...request,
      planner: { plan: () => { throw new Error("must not replay model after recovery"); } },
    });
    assert.equal(reopened.planId, "local-plan-recovery");
    assert.equal(reopened.recovery?.state, "recovered");
    secondStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("promoting a reviewed model proposal requires current selected targets and persists one graph", async t => {
  const directory = mkdtempSync(join(tmpdir(), "ling-context-graph-"));
  const contextPath = join(directory, "context.sqlite");
  const graphPath = join(directory, "graphs.sqlite");
  let contextStore = new SqliteDeviceContextStore({ databasePath: contextPath });
  let graphStore = new SqliteDeviceTaskGraphStore({ databasePath: graphPath });
  t.after(() => { contextStore.close(); graphStore.close(); rmSync(directory, { recursive: true, force: true }); });
  let manager = new DeviceContextManager({ store: contextStore });
  const pack = buildPack(manager);
  const owner = { ownerKind: "mobile" as const, ownerId: "phone-1" };
  const proposal = {
    schemaVersion: "1.0" as const, proposalId: "read-entity", contextPackId: pack.id, provider: pack.provider, goal: pack.goal,
    nodes: [
      { id: "wait", kind: "wait" as const, ...owner, dependencyNodeIds: [] },
      { id: "read", kind: "observation" as const, ...owner, targetDeviceId: "ha-runner", capabilityId: capability.id, dependencyNodeIds: ["wait"] },
    ],
    edges: [], planningInputDigest: pack.sourceDigest, generatedAt: builtAt, observationIds: [observation.id],
  };
  const plan = await new DeviceContextRunner(manager).run({
    pack, planId: "model-plan", model: { providerId: "p", providerRevision: "1", modelId: "m", modelRevision: "1" },
    planner: { plan: () => ({ proposal }) }, now: builtAt,
  });
  assert.equal(plan.state, "succeeded");
  contextStore.close();
  contextStore = new SqliteDeviceContextStore({ databasePath: contextPath });
  manager = new DeviceContextManager({ store: contextStore });
  const graphs = new DurableDeviceTaskGraphManager({ store: graphStore });
  const selection = { ...owner, deviceId: "ha-runner", capabilityId: capability.id, connectionId: "local-ha" };
  const binding = {
    deviceId: selection.deviceId, ownerScope: "home", identityRevision: "i1", lifecycleRevision: "l1",
    connectionId: selection.connectionId, connectionRevision: "connection-1", capabilitySnapshotId: "ha-capability-runner",
    capabilityDigest: deviceCapabilityBindingDigest(pack.capabilitySnapshots[0]!, capability),
    profileRevision: "p1", authorizationRevision: "grant-1",
  };
  const request = {
    proposal, requestingPrincipal: "operator", contextRevision: pack.revision, contextSourceDigest: pack.sourceDigest,
    coordinatingHostKind: "daemon" as const, coordinatingHostId: "station", targets: new Map([["read", selection]]),
  };
  const resolver = { resolve(principal: string, target: DeviceFabricTargetSelection) {
    return principal === "operator" && target.connectionId === "local-ha" ? binding : undefined;
  } };
  assert.throws(() => manager.createTaskGraph({ ...request, targets: new Map() }, graphs, resolver), { code: "invalid_proposal" });
  assert.throws(() => manager.createTaskGraph({ ...request, requestingPrincipal: "stranger" }, graphs, resolver), { code: "invalid_proposal" });
  assert.throws(() => manager.createTaskGraph({ ...request, contextRevision: "prior" }, graphs, resolver), { code: "invalid_pack" });
  assert.throws(() => manager.createTaskGraph({ ...request, proposal: { ...proposal, goal: "change settings" } }, graphs, resolver), { code: "invalid_proposal" });
  assert.throws(() => manager.createTaskGraph(request, graphs, { resolve: () => ({ ...binding, capabilitySnapshotId: "newer" }) }), { code: "invalid_proposal" });
  const changedDigest = deviceCapabilityBindingDigest(pack.capabilitySnapshots[0]!, { ...capability, requiredPermissions: ["read.different"] });
  assert.throws(() => manager.createTaskGraph(request, graphs, { resolve: () => ({ ...binding, capabilityDigest: changedDigest }) }), { code: "invalid_proposal" });
  assert.throws(() => manager.createTaskGraph(request, graphs, { resolve: () => ({ ...binding, connectionId: "other" }) }), { code: "invalid_proposal" });
  assert.equal(graphStore.get(proposal.proposalId), undefined);
  const graph = manager.createTaskGraph(request, graphs, resolver);
  assert.equal(graph.graph.id, plan.proposalId);
  assert.deepEqual(graph.graph.edges, [{ schemaVersion: "1.0", fromNodeId: "wait", toNodeId: "read", predicate: "verified" }]);
  assert.equal(graph.nodes[0]?.targetBinding, undefined);
  assert.equal(graph.nodes[1]?.status, "planned");
  assert.throws(() => manager.createTaskGraph(request, graphs, resolver), { code: "revision_conflict" });
  graphStore.close();
  graphStore = new SqliteDeviceTaskGraphStore({ databasePath: graphPath });
  assert.deepEqual(graphStore.get(proposal.proposalId)?.nodes[1]?.targetBinding, binding);
});

test("concurrent identical model plans share one call and reject a conflicting binding before or after completion", async () => {
  const manager = new DeviceContextManager();
  const pack = buildPack(manager);
  const runner = new DeviceContextRunner(manager);
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const request = {
    pack, planId: "shared-plan", now: builtAt,
    model: {
      providerId: "provider", providerRevision: "r1", modelId: "model", modelRevision: "m1",
      conversationId: "conversation-shared", modelTurnId: "turn-1",
    },
    planner: { async plan() {
      calls++;
      await gate;
      return { proposal: {
        schemaVersion: "1.0" as const, proposalId: "shared-proposal", contextPackId: pack.id, provider: pack.provider, goal: pack.goal,
        nodes: [{ id: "observe", kind: "observation" as const, ownerKind: "mobile" as const, ownerId: "phone-1", targetDeviceId: "ha-runner", dependencyNodeIds: [] }],
        edges: [], planningInputDigest: pack.sourceDigest, generatedAt: builtAt, observationIds: [observation.id],
      } };
    } },
  };
  const first = runner.run(request);
  const second = runner.run(request);
  const otherModel = { ...request, model: { ...request.model, modelId: "another-model", modelTurnId: "turn-2" } };
  await assert.rejects(runner.run(otherModel), { code: "plan_conflict" });
  assert.equal(manager.store.readPlan(request.planId)?.state, "running");
  assert.equal(calls, 1);
  release();
  const [left, right] = await Promise.all([first, second]);
  assert.equal(left.state, "succeeded");
  assert.deepEqual(left, right);
  await assert.rejects(runner.run(otherModel), { code: "plan_conflict" });
  await assert.rejects(runner.run({ ...request, pack: { ...pack, sourceDigest: "another-context" } }), { code: "plan_conflict" });
  assert.equal(calls, 1);
});

test("a model cannot publish changed pack contents or cite observations outside its pack", async () => {
  const manager = new DeviceContextManager();
  const pack = buildPack(manager);
  const runner = new DeviceContextRunner(manager);
  const proposal = {
    schemaVersion: "1.0" as const, proposalId: "evidence-graph", contextPackId: pack.id, provider: pack.provider, goal: pack.goal,
    nodes: [{ id: "observe", kind: "observation" as const, ownerKind: "mobile" as const, ownerId: "phone-1", targetDeviceId: "ha-runner", dependencyNodeIds: [] }],
    edges: [], planningInputDigest: pack.sourceDigest, generatedAt: builtAt, observationIds: ["unbound-observation"],
  };
  const request = {
    pack, planId: "unknown-observation", now: builtAt,
    model: { providerId: "provider", providerRevision: "r1", modelId: "model", modelRevision: "m1" },
    planner: { plan: () => ({ proposal }) },
  };
  const invalid = await runner.run(request);
  assert.equal(invalid.state, "unknown");
  assert.deepEqual(invalid.recovery?.evidenceRefs, ["context:model-invalid-result"]);
  const stale = await runner.run({
    ...request, planId: "changed-context", planner: { plan() {
      manager.store.writePack({ ...pack, facts: [] });
      return { proposal: { ...proposal, observationIds: [] } };
    } },
  });
  assert.equal(stale.state, "unknown");
  assert.deepEqual(stale.recovery?.evidenceRefs, ["context:pack-changed"]);
  assert.equal(manager.store.readProposal(proposal.proposalId), undefined);
});

test("legacy running model journals recover without assigning a current provider or retrying", async () => {
  const manager = new DeviceContextManager();
  const pack = buildPack(manager);
  manager.recordPlan({
    schemaVersion: "1.0", planId: "legacy", contextPackId: pack.id, provider: "model",
    revision: pack.revision, state: "running", inputDigest: pack.sourceDigest,
    evidenceRefs: [], createdAt: builtAt, updatedAt: builtAt,
  });
  let calls = 0;
  const recovered = await new DeviceContextRunner(manager).run({
    pack, planId: "legacy", now: builtAt,
    model: { providerId: "provider", providerRevision: "r1", modelId: "model", modelRevision: "m1" },
    planner: { plan() { calls++; throw new Error("unexpected model replay"); } },
  });
  assert.equal(recovered.state, "unknown");
  assert.equal(recovered.modelBinding, undefined);
  assert.equal(calls, 0);
});

test("independent SQLite runners observe a live provider call and fence a late result after expiry", async t => {
  const dir = mkdtempSync(join(tmpdir(), "ling-context-claim-"));
  const databasePath = join(dir, "context.sqlite");
  const stores = [new SqliteDeviceContextStore({ databasePath }), new SqliteDeviceContextStore({ databasePath })];
  t.after(() => { for (const store of stores) store.close(); rmSync(dir, { recursive: true, force: true }); });
  let tick = 0;
  const managers = stores.map(store => new DeviceContextManager({ store }));
  const first = new DeviceContextRunner(managers[0]!, () => tick);
  const peer = new DeviceContextRunner(managers[1]!, () => tick);
  const pack = buildPack(managers[0]!);
  let calls = 0;
  let pending: ServerResponse | undefined;
  const provider = createServer((_req, res) => {
    calls++;
    if (pending) res.end("OK");
    else pending = res;
  });
  await new Promise<void>(done => provider.listen(0, "127.0.0.1", done));
  t.after(() => new Promise<void>(done => provider.close(() => done())));
  const address = provider.address();
  assert.ok(address && typeof address !== "string");
  for (const planId of ["active", "peer-expired", "owner-expired"]) {
    const expire = planId !== "active";
    const proposal = {
      schemaVersion: "1.0" as const, proposalId: planId, provider: pack.provider, contextPackId: pack.id, goal: pack.goal,
      nodes: [{ id: "observe", kind: "observation" as const, ownerKind: "mobile" as const, ownerId: "phone-1", targetDeviceId: "ha-runner", dependencyNodeIds: [] }],
      edges: [], planningInputDigest: pack.sourceDigest, generatedAt: builtAt, observationIds: [observation.id],
    };
    const request = { pack, planId, model: { providerId: "p", providerRevision: "1", modelId: "m", modelRevision: "1" },
      now: builtAt, planner: { async plan() { await (await fetch(`http://127.0.0.1:${address.port}`)).text(); return { proposal }; } } };
    const received = once(provider, "request");
    const active = first.run(request);
    await received;
    try {
      assert.equal((await peer.run(request)).state, "running");
      assert.equal(stores[1]!.readPlan(planId)?.state, "running");
      await assert.rejects(peer.run({ ...request, recovery: { state: "unknown", evidenceRefs: ["different"] } }), { code: "plan_conflict" });
      if (expire) {
        tick += 300_000;
        if (planId === "peer-expired") assert.equal((await peer.run(request)).state, "unknown");
      }
    } finally {
      assert.ok(pending);
      pending.end("OK");
      pending = undefined;
      await active;
    }
    assert.equal((await peer.run(request)).state, expire ? "unknown" : "succeeded");
    assert.equal(Boolean(stores[1]!.readProposal(planId)), !expire);
  }
  assert.equal(calls, 3);
});
