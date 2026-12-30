import assert from "node:assert/strict";
import test from "node:test";
import {
  isDeviceContextPackV1,
  isDeviceContextPlanJournalV1,
  isDeviceContextRuntimeHandoffV1,
  isDeviceGraphProposalV1,
} from "../dist/device-context.js";

const snapshot = {
  snapshotId: "cap-1", deviceId: "dev-1", adapterId: "linux", adapterVersion: "1.0", contractMajor: 1,
  connectionRevision: "conn-1", capabilities: [], observedAt: "2026-11-29T15:00:00.000Z", freshnessUntil: "2026-11-29T15:05:00.000Z",
};
const pack = {
  schemaVersion: "1.0", id: "ctx-1", revision: "r1", goal: "diagnose wifi", provider: "model", targetDeviceIds: ["dev-1"], relationships: [],
  ownerBindings: [{ ownerKind: "mobile", ownerId: "mobile-1", targetDeviceIds: ["dev-1"] }],
  capabilitySnapshots: [snapshot], facts: [{ id: "obs-1", subjectId: "dev-1", value: "offline", source: "ssh", observedAt: "2026-11-29T15:00:00.000Z", freshnessUntil: "2026-11-29T15:05:00.000Z", provenance: ["ssh:1"], redactionClass: "public", untrusted: true }],
  policyRefs: ["policy-1"], safetyRefs: [], evidenceRefs: ["obs-1"], budget: { maxTokens: 1000, maxBytes: 10000, usedTokens: 20, usedBytes: 80 }, builtAt: "2026-11-29T15:00:00.000Z", sourceDigest: "sha256:abc",
} as const;

test("context pack validates bounded provenance and redacted facts", () => {
  assert.equal(isDeviceContextPackV1(pack), true);
  assert.equal(isDeviceContextPackV1({ ...pack, budget: { ...pack.budget, usedTokens: 1001 } }), false);
  assert.equal(isDeviceContextPackV1({ ...pack, facts: [{ ...pack.facts[0], provenance: [] }] }), false);
});

test("typed graph proposal rejects unknown edge endpoints", () => {
  const proposal = { schemaVersion: "1.0", proposalId: "p1", contextPackId: "ctx-1", provider: "model", goal: "diagnose wifi", nodes: [{ id: "n1", kind: "observation", ownerKind: "mobile", ownerId: "mobile-1", targetDeviceId: "dev-1", dependencyNodeIds: [] }], edges: [], planningInputDigest: "sha256:plan", generatedAt: "2026-11-29T15:00:00.000Z", observationIds: ["obs-1"] };
  assert.equal(isDeviceGraphProposalV1(proposal), true);
  assert.equal(isDeviceGraphProposalV1({ ...proposal, edges: [{ schemaVersion: "1.0", fromNodeId: "n1", toNodeId: "missing", predicate: "always" }] }), true);
});

test("context plan validates provider/model revisions and handoff recovery evidence", () => {
  const plan = {
    schemaVersion: "1.0" as const,
    planId: "plan-1",
    contextPackId: "ctx-1",
    provider: "local_playbook" as const,
    revision: "playbook-2",
    modelBinding: { providerId: "openai", providerRevision: "preset-4", modelId: "gpt-device", modelRevision: "model-7" },
    state: "succeeded" as const,
    playbookId: "ha.diagnose",
    inputDigest: "sha256:input",
    evidenceRefs: ["evidence:state"],
    handoff: {
      fromPlanId: "model-plan-1", fromProvider: "model" as const, fromRevision: "source-1",
      toPlanId: "plan-1", toProvider: "local_playbook" as const, toRevision: "playbook-2",
      reason: "provider_error" as const, evidenceRefs: ["evidence:timeout"], handedOffAt: "2026-11-29T15:00:02.000Z",
    },
    recovery: { sourcePlanId: "model-plan-1", state: "recovered" as const, evidenceRefs: ["evidence:readback"], recoveredAt: "2026-11-29T15:00:03.000Z" },
    createdAt: "2026-11-29T15:00:01.000Z",
    updatedAt: "2026-11-29T15:00:03.000Z",
  };
  assert.equal(isDeviceContextPlanJournalV1(plan), true);
  assert.equal(isDeviceContextPlanJournalV1({ ...plan, handoff: { ...plan.handoff, reason: "invalid_result" as const } }), true);
  assert.equal(isDeviceContextPlanJournalV1({ ...plan, modelBinding: { ...plan.modelBinding, modelRevision: "" } }), false);
  assert.equal(isDeviceContextPlanJournalV1({ ...plan, handoff: { ...plan.handoff, reason: "unsafe" } }), false);
});

test("model binding accepts stable conversation and model-turn references", () => {
  const plan = {
    schemaVersion: "1.0" as const,
    planId: "plan-trace-ids",
    contextPackId: "ctx-1",
    provider: "model" as const,
    revision: "model-revision",
    modelBinding: {
      providerId: "openai", providerRevision: "preset-4", modelId: "gpt-device", modelRevision: "model-7",
      conversationId: "conversation-42", modelTurnId: "turn-9", resourceId: "resource-planner-1",
    },
    state: "running" as const,
    inputDigest: "sha256:input",
    evidenceRefs: [],
    createdAt: "2026-11-29T15:00:00.000Z",
    updatedAt: "2026-11-29T15:00:00.000Z",
  };
  assert.equal(isDeviceContextPlanJournalV1(plan), true);
  assert.equal(isDeviceContextPlanJournalV1({ ...plan, modelBinding: { ...plan.modelBinding, conversationId: "" } }), false);
  assert.equal(isDeviceContextPlanJournalV1({ ...plan, modelBinding: { ...plan.modelBinding, modelTurnId: 9 } }), false);
  assert.equal(isDeviceContextPlanJournalV1({ ...plan, modelBinding: { ...plan.modelBinding, resourceId: "" } }), false);
  assert.equal(isDeviceContextPlanJournalV1({ ...plan, modelBinding: { ...plan.modelBinding, extra: "drift" } }), false);
});

test("runtime handoff binds a portable plan to one pack, proposal, and recipient", () => {
  const plan = {
    schemaVersion: "1.0", planId: "plan-1", contextPackId: pack.id, provider: "model", revision: pack.revision,
    state: "succeeded", proposalId: "proposal-1", inputDigest: "model-input", evidenceRefs: ["obs-1"],
    createdAt: "2026-11-29T15:00:01.000Z", updatedAt: "2026-11-29T15:00:02.000Z",
  } as const;
  const proposal = {
    schemaVersion: "1.0", proposalId: "proposal-1", contextPackId: pack.id, provider: pack.provider, goal: pack.goal,
    nodes: [{ id: "n1", kind: "observation", ownerKind: "mobile", ownerId: "mobile-1", targetDeviceId: "dev-1", dependencyNodeIds: [] }],
    edges: [], planningInputDigest: "model-input", generatedAt: "2026-11-29T15:00:02.000Z", observationIds: ["obs-1"],
  } as const;
  const envelope = {
    schemaVersion: "1.0", handoffId: "handoff-1", sourceRuntimeId: "pc-1", targetRuntimeId: "mobile-1",
    createdAt: "2026-11-29T15:00:03.000Z", expiresAt: "2026-11-29T15:01:03.000Z",
    contextPack: pack, plan, proposal, payloadDigest: `sha256:${"a".repeat(64)}`,
  } as const;
  assert.equal(isDeviceContextRuntimeHandoffV1(envelope), true);
  assert.equal(isDeviceContextRuntimeHandoffV1({ ...envelope, targetRuntimeId: "pc-1" }), false);
  assert.equal(isDeviceContextRuntimeHandoffV1({ ...envelope, plan: { ...plan, state: "running" } }), false);
  assert.equal(isDeviceContextRuntimeHandoffV1({ ...envelope, proposal: { ...proposal, proposalId: "other" } }), false);
  assert.equal(isDeviceContextRuntimeHandoffV1({ ...envelope, payloadDigest: "not-a-digest" }), false);
  assert.equal(isDeviceContextRuntimeHandoffV1({ ...envelope, expiresAt: "2026-11-29T14:59:00.000Z" }), false);
  for (const fact of [
    { ...pack.facts[0], untrusted: false },
    { ...pack.facts[0], redactionClass: "sensitive" },
    { ...pack.facts[0], subjectId: "other-device" },
  ]) {
    assert.equal(isDeviceContextRuntimeHandoffV1({ ...envelope, contextPack: { ...pack, facts: [fact] } }), false);
  }
  assert.equal(isDeviceContextRuntimeHandoffV1({ ...envelope, contextPack: { ...pack,
    facts: [{ ...pack.facts[0], redactionClass: "sensitive", value: "[REDACTED]" }] } }), true);
  assert.equal(isDeviceContextRuntimeHandoffV1({ ...envelope, contextPack: { ...pack,
    capabilitySnapshots: [{ ...snapshot, deviceId: "other-device" }] } }), false);
  for (const change of [{ goal: "another goal" }, { observationIds: ["unrelated"] }, { planningInputDigest: "other" }]) {
    assert.equal(isDeviceContextRuntimeHandoffV1({ ...envelope, proposal: { ...proposal, ...change } }), false);
  }
});
