import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createCompositeSecretResolver, createSqliteRunStore, DeviceContextManager, HOME_ASSISTANT_OFFLINE_PLAYBOOK_V1, SqliteDeviceContextStore } from "@ling-stack/core";
import type { DeviceContextPlanJournalV1, DeviceGraphProposalV1 } from "@ling-stack/contracts";
import { startLoopbackPiProvider } from "./support/loopback-pi-provider-fixture.mjs";
import { createDaemonServer } from "../dist/index.js";

const builtAt = "2026-11-29T15:00:00.000Z";

const input = {
  id: "context-route-1",
  revision: "source-1",
  goal: "diagnose wifi",
  provider: "model" as const,
  targetDeviceIds: ["device-1"],
  ownerBindings: [{ ownerKind: "mobile" as const, ownerId: "mobile-1", targetDeviceIds: ["device-1"] }],
  relationships: [],
  capabilitySnapshots: [{
    snapshotId: "capability-1",
    deviceId: "device-1",
    adapterId: "linux-ssh",
    adapterVersion: "1.0.0",
    contractMajor: 1,
    connectionRevision: "connection-1",
    capabilities: [],
    observedAt: builtAt,
    freshnessUntil: "2026-11-29T15:05:00.000Z",
  }],
  observations: [
    {
      id: "observation-public",
      subjectId: "device-1",
      value: "wifi association failed",
      source: "linux-network",
      observedAt: builtAt,
      receivedAt: builtAt,
      freshnessUntil: "2026-11-29T15:05:00.000Z",
      quality: "good" as const,
      provenance: ["ssh:journalctl"],
      redactionClass: "public" as const,
    },
    {
      id: "observation-secret",
      subjectId: "device-1",
      value: { password: "must-not-enter-model-context" },
      source: "linux-network",
      observedAt: builtAt,
      receivedAt: builtAt,
      freshnessUntil: "2026-11-29T15:05:00.000Z",
      quality: "good" as const,
      provenance: ["ssh:network-manager"],
      redactionClass: "secret_adjacent" as const,
    },
  ],
  policyRefs: ["policy:device-support"],
  safetyRefs: ["safety:developer-session"],
  evidenceRefs: ["evidence:network-check"],
  budget: { maxTokens: 2_000, maxBytes: 20_000 },
  builtAt,
  sourceDigest: "sha256:context-source",
};

function proposal(packId: string, provider: "model" | "local_playbook" = "model") {
  return {
    schemaVersion: "1.0" as const,
    proposalId: "proposal-route-1",
    contextPackId: packId,
    provider,
    goal: input.goal,
    nodes: [{
      id: "node-observe",
      kind: "observation" as const,
      ownerKind: "mobile" as const,
      ownerId: "mobile-1",
      targetDeviceId: "device-1",
      dependencyNodeIds: [],
    }],
    edges: [],
    planningInputDigest: "sha256:planning-input",
    generatedAt: builtAt,
    observationIds: ["observation-public", "observation-secret"],
  };
}

test("daemon context routes persist, rebuild, fallback, and accept scoped graph proposals", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-context-route-"));
  const store = new SqliteDeviceContextStore({ databasePath: join(root, "context.sqlite") });
  const manager = new DeviceContextManager({ store });
  const daemon = createDaemonServer(
    { host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root },
    { deviceContextManager: manager },
  );
  t.after(async () => {
    await daemon.stop();
    store.close();
    await rm(root, { recursive: true, force: true });
  });

  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;

  const created = await fetch(`${base}/device-support/context`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  assert.equal(created.status, 201);
  const createdBody = await created.json() as { pack: { id: string; provider: string; facts: Array<{ id: string; value: unknown; untrusted: boolean }> } };
  assert.equal(createdBody.pack.id, input.id);
  assert.equal(createdBody.pack.provider, "model");
  assert.equal(createdBody.pack.facts.find(fact => fact.id === "observation-secret")?.value, "[REDACTED]");
  assert.equal(createdBody.pack.facts.every(fact => fact.untrusted), true);

  const read = await fetch(`${base}/device-support/context/${encodeURIComponent(input.id)}`);
  assert.equal(read.status, 200);
  assert.equal((await read.json() as { pack: { sourceDigest: string } }).pack.sourceDigest, input.sourceDigest);

  const rebuilt = await fetch(`${base}/device-support/context/${input.id}/rebuild`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider: "local_playbook", revision: "playbook-rev-2" }),
  });
  assert.equal(rebuilt.status, 200);
  const rebuiltPack = (await rebuilt.json() as { pack: { provider: string; revision: string } }).pack;
  assert.equal(rebuiltPack.provider, "local_playbook");
  assert.equal(rebuiltPack.revision, "playbook-rev-2");

  const fallback = await fetch(`${base}/device-support/context/${input.id}/fallback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ modelAvailable: false, localPlaybookId: "linux-network-repair" }),
  });
  assert.equal(fallback.status, 200);
  assert.deepEqual(await fallback.json(), { provider: "local_playbook" });

  const accepted = await fetch(`${base}/device-support/context/${input.id}/proposal`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(proposal(input.id, "local_playbook")),
  });
  assert.equal(accepted.status, 201);
  assert.equal(store.readProposal("proposal-route-1")?.contextPackId, input.id);

  const rejected = await fetch(`${base}/device-support/context/${input.id}/proposal`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...proposal(input.id, "local_playbook"),
      proposalId: "proposal-route-invalid",
      nodes: [{ ...proposal(input.id, "local_playbook").nodes[0], dependencyNodeIds: ["missing-node"] }],
    }),
  });
  assert.equal(rejected.status, 409);
});

test("daemon context routes fail closed for budget, fallback, and malformed input", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-context-route-errors-"));
  const store = new SqliteDeviceContextStore({ databasePath: join(root, "context.sqlite") });
  const manager = new DeviceContextManager({ store });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, { deviceContextManager: manager });
  t.after(async () => {
    await daemon.stop();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;

  const budget = await fetch(`${base}/device-support/context`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...input, id: "context-route-budget", budget: { maxTokens: 1, maxBytes: 1 } }),
  });
  assert.equal(budget.status, 413);

  const fallback = await fetch(`${base}/device-support/context`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...input, id: "context-route-fallback", budget: { maxTokens: 2_000, maxBytes: 20_000 } }),
  });
  assert.equal(fallback.status, 201);
  const noPlaybook = await fetch(`${base}/device-support/context/context-route-fallback/fallback`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ modelAvailable: false }),
  });
  assert.equal(noPlaybook.status, 400);

  const malformed = await fetch(`${base}/device-support/context`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "missing-contract" }),
  });
  assert.equal(malformed.status, 400);
});

test("daemon context routes export and import a redacted runtime handoff across SQLite owners", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-context-handoff-"));
  const sourceStore = new SqliteDeviceContextStore({ databasePath: join(root, "source.sqlite") });
  const targetStore = new SqliteDeviceContextStore({ databasePath: join(root, "target.sqlite") });
  const sourceManager = new DeviceContextManager({ store: sourceStore });
  const targetManager = new DeviceContextManager({ store: targetStore });
  const sourceCwd = join(root, "source-workspace");
  const targetCwd = join(root, "target-workspace");
  const source = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: sourceCwd }, { deviceContextManager: sourceManager });
  const target = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: targetCwd }, { deviceContextManager: targetManager });
  t.after(async () => {
    await source.stop();
    await target.stop();
    sourceStore.close();
    targetStore.close();
    await rm(root, { recursive: true, force: true });
  });
  await source.start();
  await target.start();
  const sourceAddress = source.server.address();
  const targetAddress = target.server.address();
  assert.ok(sourceAddress && typeof sourceAddress === "object");
  assert.ok(targetAddress && typeof targetAddress === "object");
  const sourceBase = `http://127.0.0.1:${sourceAddress.port}`;
  const targetBase = `http://127.0.0.1:${targetAddress.port}`;
  assert.equal((await fetch(`${sourceBase}/device-support/context`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  })).status, 201);
  sourceManager.recordPlan({
    schemaVersion: "1.0", planId: "handoff-plan", contextPackId: input.id, provider: "model", revision: input.revision,
    state: "succeeded", inputDigest: input.sourceDigest, evidenceRefs: ["evidence:network-check"],
    createdAt: builtAt, updatedAt: builtAt,
  });
  const exported = await fetch(`${sourceBase}/device-support/context/plans/handoff-plan/handoff`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ handoffId: "handoff-1", sourceRuntimeId: "pc-1", targetRuntimeId: "mobile-1", createdAt: builtAt, expiresAt: "2026-11-29T15:10:00.000Z" }),
  });
  assert.equal(exported.status, 201);
  const handoff = (await exported.json() as { handoff: { targetRuntimeId: string; payloadDigest: string } }).handoff;
  assert.equal(handoff.targetRuntimeId, "mobile-1");
  assert.match(handoff.payloadDigest, /^sha256:[0-9a-f]{64}$/u);
  const imported = await fetch(`${targetBase}/device-support/context/handoff/import`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ handoff, runtimeId: "mobile-1", now: "2026-11-29T15:01:00.000Z" }),
  });
  assert.equal(imported.status, 200);
  assert.equal((await imported.json() as { plan: { planId: string; state: string } }).plan.planId, "handoff-plan");
  assert.equal(targetStore.readPlan("handoff-plan")?.state, "succeeded");
  const wrongRuntime = await fetch(`${targetBase}/device-support/context/handoff/import`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ handoff, runtimeId: "edge-1", now: "2026-11-29T15:01:00.000Z" }),
  });
  assert.equal(wrongRuntime.status, 400);
});

test("daemon context route runs and persists a local playbook journal", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-context-playbook-route-"));
  const store = new SqliteDeviceContextStore({ databasePath: join(root, "context.sqlite") });
  const manager = new DeviceContextManager({ store });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, { deviceContextManager: manager });
  t.after(async () => {
    await daemon.stop();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const capability = {
    id: "home_assistant.read_state", schemaVersion: "1.0", semanticVerb: "read state", inputSchema: {}, outputSchema: {},
    sideEffect: "read_only", approvalClass: "allow", requiredPermissions: [], prerequisites: [], timeoutMs: 1000,
    responseBytesLimit: 4096, idempotency: "request", supportedDeviceKinds: ["home_assistant"], supportedTransports: ["https"],
  } as const;
  const observation = {
    id: "route-ha-state", subjectId: "ha-route-1", source: "home_assistant.read_state", value: { state: "unavailable" },
    observedAt: builtAt, receivedAt: builtAt, freshnessUntil: "2026-11-29T15:00:30.000Z", quality: "good", provenance: ["ha:entity"], redactionClass: "public",
  } as const;
  const localInput = {
    ...input, id: "context-route-local", provider: "local_playbook" as const, targetDeviceIds: ["ha-route-1"],
    ownerBindings: [{ ownerKind: "mobile" as const, ownerId: "mobile-1", targetDeviceIds: ["ha-route-1"] }],
    capabilitySnapshots: [{ ...input.capabilitySnapshots[0], snapshotId: "ha-route-cap", deviceId: "ha-route-1", capabilities: [capability] }],
    observations: [observation],
  };
  const created = await fetch(`${base}/device-support/context`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(localInput) });
  assert.equal(created.status, 201);
  const run = await fetch(`${base}/device-support/context/${localInput.id}/local-playbook`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ planId: "route-plan-1", inputDigest: "sha256:route-input", input: {
      definition: HOME_ASSISTANT_OFFLINE_PLAYBOOK_V1, targetDeviceId: "ha-route-1", targetDeviceKind: "home_assistant", targetProfileId: "home_assistant",
      capabilitySnapshot: localInput.capabilitySnapshots[0], observations: [observation], now: "2026-11-29T15:00:02.000Z", modelAvailable: false,
    } }),
  });
  assert.equal(run.status, 201);
  assert.equal((await run.json() as { plan: { state: string; report?: { source: string } } }).plan.report?.source, "local");
  const read = await fetch(`${base}/device-support/context/plans/route-plan-1`);
  assert.equal(read.status, 200);
  assert.equal((await read.json() as { plan: { state: string } }).plan.state, "succeeded");
});

test("model-plan uses the configured Pi provider with a redacted pack, persists a reviewable proposal, and recovers without replay", async t => {
  const cwd = await mkdtemp(join(tmpdir(), "ling-device-model-plan-"));
  await writeFile(join(cwd, "AGENTS.md"), "private-workspace-instruction");
  const databasePath = join(cwd, "device-context.sqlite");
  const draft = { nodes: proposal(input.id).nodes, edges: [], observationIds: ["observation-public"] };
  let output = JSON.stringify(draft);
  const upstream = await startLoopbackPiProvider(() => ({ text: output }));
  let contextStore = new SqliteDeviceContextStore({ databasePath });
  let runStore = createSqliteRunStore(cwd);
  const now = new Date().toISOString();
  const preset = runStore.createProviderPreset({
    kind: "openai-compatible", displayName: "Device planning fixture", providerId: "fixture-device", model: "static-tools",
    api: "openai-completions", baseUrl: upstream.baseUrl, apiKeyRef: "env:LING_TEST_LOOPBACK_KEY",
    capabilities: ["chat"], reasoning: false, enabled: true,
  }, now);
  runStore.recordProviderCheckResult(preset.id, { ok: true, code: "ready", message: "Fixture ready", checkedAt: now });
  const start = () => createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd }, {
    deviceContextStore: contextStore, storeFactory: () => runStore,
    secretResolver: createCompositeSecretResolver({ env: { LING_TEST_LOOPBACK_KEY: "local-only-fixture-secret" } }),
  });
  let daemon = start();
  t.after(async () => { await daemon.stop(); contextStore.close(); await upstream.close(); await rm(cwd, { recursive: true, force: true }); });
  const base = () => {
    const address = daemon.server.address();
    assert.ok(address && typeof address === "object");
    return `http://127.0.0.1:${address.port}/device-support/context`;
  };
  const post = (path: string, body: unknown) => fetch(base() + path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  await daemon.start();
  assert.equal((await post("", input)).status, 201);
  const path = `/${input.id}/model-plan`;
  const body = {
    planId: "device-plan", providerPresetId: preset.id,
    conversationId: "conversation-device-plan", modelTurnId: "turn-device-plan", resourceId: "resource-device-plan",
  };
  assert.equal((await post(path, { ...body, tools: ["bash"] })).status, 400);
  assert.equal((await post(path, { ...body, provider: { baseUrl: "https://example.invalid" } })).status, 400);
  assert.equal(upstream.requests.length, 0);
  const response = await post(path, body);
  assert.equal(response.status, 200);
  const { plan } = await response.json() as { plan: DeviceContextPlanJournalV1 };
  assert.equal(plan.state, "succeeded", JSON.stringify(plan));
  assert.equal(plan.modelBinding?.providerId, "fixture-device");
  assert.equal(plan.modelBinding?.modelId, "static-tools");
  assert.equal(plan.modelBinding?.providerRevision, `preset:${preset.id}:${runStore.getProviderConfigurationSnapshot(preset.id)!.configRevision}`);
  assert.equal(plan.modelBinding?.conversationId, "conversation-device-plan");
  assert.equal(plan.modelBinding?.modelTurnId, "turn-device-plan");
  assert.equal(plan.modelBinding?.resourceId, "resource-device-plan");
  assert.ok(plan.proposalId);
  const review = await fetch(`${base()}/${input.id}/proposals/${plan.proposalId}`);
  assert.equal(review.status, 200);
  assert.deepEqual((await review.json() as { proposal: DeviceGraphProposalV1 }).proposal, contextStore.readProposal(plan.proposalId));
  assert.equal(contextStore.readProposal(plan.proposalId)?.planningInputDigest, input.sourceDigest);
  assert.equal((await fetch(`${base()}/another-pack/proposals/${plan.proposalId}`)).status, 404);
  assert.equal(upstream.requests.length, 1);
  const wire = upstream.requests[0] as { messages: unknown[]; tools?: unknown[] };
  assert.deepEqual(wire.tools ?? [], []);
  assert.match(JSON.stringify(wire.messages), /\[REDACTED\]/);
  assert.match(JSON.stringify(wire.messages), /wifi association failed/);
  for (const privateText of [cwd, "private-workspace-instruction", "must-not-enter-model-context", "local-only-fixture-secret", upstream.baseUrl]) {
    assert.ok(!JSON.stringify(wire.messages).includes(privateText));
    assert.ok(!JSON.stringify(plan).includes(privateText));
  }
  output = JSON.stringify({ ...draft, approved: true });
  const invalid = await post(path, { ...body, planId: "invalid-plan" });
  assert.equal(invalid.status, 200);
  const invalidPlan = (await invalid.json() as { plan: DeviceContextPlanJournalV1 }).plan;
  assert.equal(invalidPlan.state, "unknown");
  assert.deepEqual(invalidPlan.recovery?.evidenceRefs, ["context:model-invalid-result"]);
  assert.equal(invalidPlan.proposalId, undefined);

  const { proposalId: _proposalId, ...running } = plan;
  contextStore.writePlan({ ...running, planId: "orphan-plan", state: "running" });
  await daemon.stop();
  contextStore.close();
  contextStore = new SqliteDeviceContextStore({ databasePath });
  runStore = createSqliteRunStore(cwd);
  daemon = start();
  await daemon.start();
  assert.deepEqual((await (await post(path, body)).json() as { plan: DeviceContextPlanJournalV1 }).plan, plan);
  const orphan = (await (await post(path, { ...body, planId: "orphan-plan" })).json() as { plan: DeviceContextPlanJournalV1 }).plan;
  assert.equal(orphan.state, "unknown");
  assert.equal(orphan.recovery?.sourcePlanId, "orphan-plan");
  assert.equal(upstream.requests.length, 2);
});
