import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DeviceContextManager, DeviceContextManagerError } from "../dist/device-context.js";
import { SqliteDeviceContextStore } from "../dist/storage/sqlite/device-context-store.js";
import { HOME_ASSISTANT_OFFLINE_PLAYBOOK_V1 } from "../dist/device-playbooks.js";
import { deviceGraphFingerprint } from "../dist/device-graph-fingerprint.js";

const input = {
  id: "ctx-1", revision: "r1", goal: "diagnose wifi", provider: "model", targetDeviceIds: ["dev-1"], ownerBindings: [{ ownerKind: "mobile" as const, ownerId: "mobile-1", targetDeviceIds: ["dev-1"] }], capabilitySnapshots: [{ snapshotId: "cap-1", deviceId: "dev-1", adapterId: "linux", adapterVersion: "1.0", contractMajor: 1, connectionRevision: "conn-1", capabilities: [], observedAt: "2026-11-29T15:00:00.000Z", freshnessUntil: "2026-11-29T15:05:00.000Z" }], observations: [{ id: "obs-1", subjectId: "dev-1", value: "offline", source: "ssh", observedAt: "2026-11-29T15:00:00.000Z", receivedAt: "2026-11-29T15:00:01.000Z", freshnessUntil: "2026-11-29T15:05:00.000Z", quality: "good", provenance: ["ssh:1"], redactionClass: "public" }], budget: { maxTokens: 1000, maxBytes: 10000 }, builtAt: "2026-11-29T15:00:00.000Z", sourceDigest: "sha256:abc",
} as const;

test("context manager bounds targets, redacts sensitive facts, and rebuilds provider", () => {
  const manager = new DeviceContextManager();
  const pack = manager.build(input);
  assert.equal(pack.facts[0]?.untrusted, true);
  assert.equal(manager.rebuild(pack, "local_playbook", "r2").provider, "local_playbook");
  assert.equal(manager.fallback(pack, false, "linux-network-repair"), "local_playbook");
});

test("context manager rejects exhausted budgets and missing fallback", () => {
  const manager = new DeviceContextManager();
  assert.throws(() => manager.build({ ...input, budget: { maxTokens: 1, maxBytes: 1 } }), (error) => error instanceof DeviceContextManagerError && error.code === "budget_exceeded");
  assert.throws(() => manager.fallback(manager.build(input), false), (error) => error instanceof DeviceContextManagerError && error.code === "invalid_input");
});

test("context manager rejects proposals with dependencies outside the graph", () => {
  const manager = new DeviceContextManager();
  const pack = manager.build(input);
  const proposal = { schemaVersion: "1.0" as const, proposalId: "p1", contextPackId: pack.id, provider: pack.provider, goal: pack.goal, nodes: [{ id: "n1", kind: "observation" as const, ownerKind: "mobile" as const, ownerId: "mobile-1", targetDeviceId: "dev-1", dependencyNodeIds: ["missing"] }], edges: [], planningInputDigest: "sha256:plan", generatedAt: "2026-11-29T15:00:00.000Z", observationIds: ["obs-1"] };
  assert.throws(() => manager.acceptProposal(proposal, pack), (error) => error instanceof DeviceContextManagerError && error.code === "invalid_proposal");
});

test("context manager rejects proposals outside target, capability, or owner bindings", () => {
  const manager = new DeviceContextManager();
  const pack = manager.build({
    ...input,
    capabilitySnapshots: [{ ...input.capabilitySnapshots[0], capabilities: [{
      id: "device.read", schemaVersion: "1.0", semanticVerb: "read", inputSchema: {}, outputSchema: {},
      sideEffect: "read_only", approvalClass: "allow", requiredPermissions: [], prerequisites: [], timeoutMs: 1000,
      responseBytesLimit: 4096, idempotency: "request", supportedDeviceKinds: ["linux"], supportedTransports: ["ssh"],
    }] }],
  });
  const proposal = {
    schemaVersion: "1.0" as const, proposalId: "p-boundary", contextPackId: pack.id, provider: pack.provider, goal: pack.goal,
    nodes: [{ id: "n1", kind: "observation" as const, ownerKind: "mobile" as const, ownerId: "mobile-1", targetDeviceId: "dev-1", capabilityId: "device.read", dependencyNodeIds: [] }],
    edges: [], planningInputDigest: "sha256:plan", generatedAt: "2026-11-29T15:00:00.000Z", observationIds: ["obs-1"],
  };
  assert.doesNotThrow(() => manager.acceptProposal(proposal, pack));
  assert.throws(() => manager.acceptProposal({ ...proposal, nodes: [{ ...proposal.nodes[0], targetDeviceId: "other" }] }, pack), (error) => error instanceof DeviceContextManagerError && error.code === "invalid_proposal");
  assert.throws(() => manager.acceptProposal({ ...proposal, nodes: [{ ...proposal.nodes[0], capabilityId: "device.write" }] }, pack), (error) => error instanceof DeviceContextManagerError && error.code === "invalid_proposal");
  assert.throws(() => manager.acceptProposal({ ...proposal, nodes: [{ ...proposal.nodes[0], ownerId: "other-owner" }] }, pack), (error) => error instanceof DeviceContextManagerError && error.code === "invalid_proposal");
});

test("context manager records and reopens a deterministic local playbook journal", () => {
  const root = mkdtempSync(join(tmpdir(), "ling-device-context-plan-"));
  const databasePath = join(root, "context.sqlite");
  const capability = {
    id: "home_assistant.read_state", schemaVersion: "1.0", semanticVerb: "read state", inputSchema: {}, outputSchema: {},
    sideEffect: "read_only" as const, approvalClass: "allow" as const, requiredPermissions: [], prerequisites: [],
    timeoutMs: 1000, responseBytesLimit: 4096, idempotency: "request" as const,
    supportedDeviceKinds: ["home_assistant" as const], supportedTransports: ["https" as const],
  };
  const observation = {
    id: "ha-state-1", subjectId: "ha-1", source: "home_assistant.read_state", value: { state: "unavailable" },
    observedAt: "2026-11-29T15:00:00.000Z", receivedAt: "2026-11-29T15:00:01.000Z", freshnessUntil: "2026-11-29T15:00:30.000Z",
    quality: "good" as const, provenance: ["ha:entity"], redactionClass: "public" as const,
  };
  const localInput = {
    ...input, id: "ctx-local-1", provider: "local_playbook" as const, targetDeviceIds: ["ha-1"],
    ownerBindings: [{ ownerKind: "mobile" as const, ownerId: "mobile-1", targetDeviceIds: ["ha-1"] }],
    capabilitySnapshots: [{ ...input.capabilitySnapshots[0], snapshotId: "ha-cap-1", deviceId: "ha-1", adapterId: "home-assistant", capabilities: [capability] }],
    observations: [observation],
  };
  try {
    const firstStore = new SqliteDeviceContextStore({ databasePath });
    const first = new DeviceContextManager({ store: firstStore });
    const pack = first.build(localInput);
    const plan = first.runLocalPlaybook(pack, "plan-local-1", {
      definition: HOME_ASSISTANT_OFFLINE_PLAYBOOK_V1,
      targetDeviceId: "ha-1", targetDeviceKind: "home_assistant", targetProfileId: "home_assistant",
      capabilitySnapshot: localInput.capabilitySnapshots[0], observations: [observation],
      now: "2026-11-29T15:00:02.000Z", modelAvailable: false,
    }, "sha256:local-input", "2026-11-29T15:00:02.000Z");
    assert.equal(plan.state, "succeeded");
    assert.equal(plan.report?.source, "local");
    firstStore.close();
    const secondStore = new SqliteDeviceContextStore({ databasePath });
    assert.equal(new DeviceContextManager({ store: secondStore }).getPlan("plan-local-1").state, "succeeded");
    secondStore.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("runtime handoff imports a persisted plan and proposal once without replaying the planner", () => {
  const root = mkdtempSync(join(tmpdir(), "ling-device-context-handoff-"));
  const sourcePath = join(root, "source.sqlite");
  const targetPath = join(root, "target.sqlite");
  try {
    const sourceStore = new SqliteDeviceContextStore({ databasePath: sourcePath });
    const source = new DeviceContextManager({ store: sourceStore });
    const pack = source.build(input);
    const proposal = {
      schemaVersion: "1.0" as const, proposalId: "proposal-handoff", contextPackId: pack.id,
      provider: pack.provider, goal: pack.goal,
      nodes: [{ id: "observe", kind: "observation" as const, ownerKind: "mobile" as const, ownerId: "mobile-1", targetDeviceId: "dev-1", dependencyNodeIds: [] }],
      edges: [], planningInputDigest: "model-input", generatedAt: "2026-11-29T15:00:02.000Z", observationIds: ["obs-1"],
    };
    source.acceptProposal(proposal, pack);
    const plan = source.recordPlan({
      schemaVersion: "1.0", planId: "plan-handoff", contextPackId: pack.id, provider: pack.provider,
      revision: pack.revision, state: "succeeded", proposalId: proposal.proposalId, inputDigest: "model-input",
      evidenceRefs: ["obs-1"], createdAt: "2026-11-29T15:00:01.000Z", updatedAt: "2026-11-29T15:00:02.000Z",
    });
    const handoff = source.exportRuntimeHandoff({
      handoffId: "handoff-1", sourceRuntimeId: "pc-1", targetRuntimeId: "mobile-1", planId: plan.planId,
      createdAt: "2026-11-29T15:00:03.000Z", expiresAt: "2026-11-29T15:01:03.000Z",
    });
    assert.match(handoff.payloadDigest, /^sha256:[0-9a-f]{64}$/u);
    sourceStore.close();

    const targetStore = new SqliteDeviceContextStore({ databasePath: targetPath });
    const target = new DeviceContextManager({ store: targetStore });
    const now = "2026-11-29T15:00:04.000Z";
    const { payloadDigest: _, ...unsigned } = handoff;
    const invalidGraph = { ...unsigned, proposal: { ...proposal, nodes: [{ ...proposal.nodes[0], ownerId: "another-owner" }] } };
    for (const manager of [target, new DeviceContextManager()]) {
      assert.throws(() => manager.importRuntimeHandoff({
        ...invalidGraph, payloadDigest: `sha256:${deviceGraphFingerprint(invalidGraph)}`,
      }, "mobile-1", now), /owners/);
      assert.equal(manager.store.readPack(pack.id), undefined);
      assert.equal(manager.store.readProposal(proposal.proposalId), undefined);
      assert.equal(manager.store.readPlan(plan.planId), undefined);
    }
    targetStore.database.exec(`CREATE TRIGGER interrupt_import BEFORE INSERT ON device_context_plans
      BEGIN SELECT RAISE(ABORT, 'interrupted journal'); END`);
    assert.throws(() => target.importRuntimeHandoff(handoff, "mobile-1", now), /interrupted journal/);
    assert.equal(targetStore.readPack(pack.id), undefined);
    assert.equal(targetStore.readProposal(proposal.proposalId), undefined);
    assert.equal(targetStore.readPlan(plan.planId), undefined);
    targetStore.database.exec("DROP TRIGGER interrupt_import");
    assert.deepEqual(target.importRuntimeHandoff(handoff, "mobile-1", now), plan);
    assert.deepEqual(target.importRuntimeHandoff(handoff, "mobile-1", now), plan);
    assert.deepEqual(targetStore.readProposal(proposal.proposalId), proposal);
    assert.deepEqual(targetStore.readPack(pack.id), pack);
    assert.throws(() => target.importRuntimeHandoff({ ...handoff, payloadDigest: `sha256:${"0".repeat(64)}` }, "mobile-1", now), /digest/);
    assert.throws(() => target.importRuntimeHandoff(handoff, "wrong-runtime", now), /expired|another runtime/);
    assert.throws(() => target.importRuntimeHandoff(handoff, "mobile-1", "2026-11-29T15:00:02.000Z"), /expired/);
    assert.throws(() => target.importRuntimeHandoff(handoff, "mobile-1", "2026-11-29T15:01:03.000Z"), /expired/);
    assert.throws(() => target.importRuntimeHandoff(handoff, "mobile-1", "2026-11-29T15:02:00.000Z"), /expired/);
    const conflicting = { ...unsigned, contextPack: { ...unsigned.contextPack, revision: "other-revision" }, plan: { ...unsigned.plan, revision: "other-revision" } };
    assert.throws(() => target.importRuntimeHandoff({ ...conflicting, payloadDigest: `sha256:${deviceGraphFingerprint(conflicting)}` }, "mobile-1", now), /conflicts/);
    targetStore.close();

    const reopened = new SqliteDeviceContextStore({ databasePath: targetPath });
    const restarted = new DeviceContextManager({ store: reopened });
    assert.deepEqual(restarted.importRuntimeHandoff(handoff, "mobile-1", now), plan);
    const reused = { ...unsigned, plan: { ...plan, inputDigest: "different-input" } };
    assert.throws(() => restarted.importRuntimeHandoff({
      ...reused, payloadDigest: `sha256:${deviceGraphFingerprint(reused)}`,
    }, "mobile-1", now), /invalid|conflicts/);
    assert.deepEqual(reopened.readPlan(reused.plan.planId), plan);
    assert.deepEqual(reopened.readPlan(plan.planId), plan);
    assert.deepEqual(reopened.readProposal(proposal.proposalId), proposal);
    reopened.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
