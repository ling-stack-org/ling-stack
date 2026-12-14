import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";
import { LingDaemonClient } from "../../api-client/dist/index.js";
import { workflowGraphFingerprintV1 } from "@ling-stack/contracts";
import { createSqliteWorkflowIsolationStore, type RunStore } from "@ling-stack/core";
import { collectHostReadiness } from "../../../scripts/framework-assurance/host-readiness.mjs";
import { createDaemonServer, type DaemonServer } from "../dist/index.js";
import { WORKFLOW_CANDIDATE_VALIDATORS } from "../dist/features/channels/workflow-candidate-validation.js";
import { planWorkflowIsolatedRound } from "../dist/features/channels/workflow-isolation-planning.js";
import { startLoopbackPiProvider } from "./support/loopback-pi-provider-fixture.mjs";

async function waitFor<T>(read: () => T | undefined, label: string): Promise<T> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const value = read();
    if (value !== undefined) return value;
    await setTimeout(25);
  }
  assert.fail(label);
}

async function fixture(t: TestContext, costBudgetMicros: number) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ling-isolated-provider-budget-")));
  const cwd = join(root, "repo");
  const home = join(root, "home");
  const testKey = "LING_ISOLATED_PROVIDER_BUDGET_TEST_KEY";
  const previous = new Map(["LING_STACK_HOME", testKey].map(key => [key, process.env[key]]));
  let daemon: DaemonServer | undefined;
  let stopProvider: (() => Promise<void>) | undefined;
  t.after(async () => {
    try { await daemon?.stop(); }
    finally {
      try { await stopProvider?.(); }
      finally {
        for (const [key, value] of previous) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
        await rm(root, { recursive: true, force: true });
      }
    }
  });
  process.env.LING_STACK_HOME = home;
  process.env[testKey] = "loopback-fixture-key";
  await mkdir(cwd);
  const git = (...args: string[]) => execFileSync("/usr/bin/git", args, { cwd, env: {
    PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@ling.invalid",
    GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@ling.invalid",
  }, stdio: "pipe" });
  git("init", "--initial-branch=main");
  const fileName = "owned.txt";
  await writeFile(join(cwd, ".gitignore"), "*\n!.gitignore\n!owned.txt\n");
  await writeFile(join(cwd, fileName), "original\n");
  git("add", ".gitignore", fileName);
  git("commit", "-m", "initial");
  const usage = { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25 };
  const provider = await startLoopbackPiProvider((_body: unknown, count: number) => count === 1
    ? { tool: "write", input: { path: fileName, content: "approved\n" }, usage }
    : { text: "Done.", usage });
  stopProvider = provider.close;
  const scope = { providerId: "isolated-budget-fixture", model: "static-tools", api: "openai-completions", baseUrl: provider.baseUrl } as const;
  let initialized: RunStore | undefined;
  daemon = createDaemonServer({
    host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd,
    channels: { autoRoute: false, intentSelector: false, terminalReports: false, teamObserverBus: false },
    harness: {
      toolBroker: { mode: "enforce" },
      delegations: { mode: "enforce", currency: "USD",
        rootBudget: { tokenBudget: 30_000, costBudgetMicros, wallTimeBudgetMs: 60_000 },
        prices: [{ schemaVersion: 1, version: "fixture", currency: "USD", scope,
          inputMicrosPerMillionTokens: 1_000_000, cachedInputMicrosPerMillionTokens: 500_000,
          outputMicrosPerMillionTokens: 2_000_000 }] },
    },
  }, { onStoreInitialized(directory, store) { if (directory === cwd) initialized = store; } });
  await daemon.start();
  const store = initialized;
  assert.ok(store);
  const date = new Date().toISOString();
  const preset = store.createProviderPreset({
    ...scope, kind: "openai-compatible", displayName: "Loopback budget fixture", apiKeyRef: `env:${testKey}`,
    authHeader: true, capabilities: ["chat", "tool_call"], contextWindow: 16_000, maxTokens: 1_000,
    input: ["text"], reasoning: false, enabled: true,
  }, date);
  store.recordProviderCheckResult(preset.id, { ok: true, code: "ready", message: "Loopback fixture", checkedAt: date });
  store.updateApprovalPolicy({ toolDecisions: { write: "ask" } }, date);
  const participantId = "teammate_builtin_engineer";
  store.updateAiTeammate(participantId, { providerPresetId: preset.id, allowedTools: ["write"] }, date);
  const channel = store.createChannel({ name: "Isolated budget", boundPath: cwd, status: "active",
    defaultProviderPresetId: preset.id, allowedTools: ["write"] }, date);
  store.replaceTeammateChannelMemberships(participantId, [{ channelId: channel.id }], date);
  const graph = {
    schemaVersion: 1, id: "isolated-budget", name: "Isolated budget", entryNodeId: "edit",
    nodes: [{ id: "edit", kind: "step", name: "Edit", prompt: "Update the synthetic file.", sideEffectClass: "workspace_write" }],
    edges: [], termination: { success: "all_required_succeeded", onFailedRequiredNode: "block_for_user",
      onApprovalDenied: "block_for_user" },
  } satisfies Parameters<typeof workflowGraphFingerprintV1>[0];
  const workflow = store.createChannelWorkflow({ channelId: channel.id, title: graph.name, objective: "Update the synthetic file.",
    status: "ready", createdBy: "local-user", metadata: { workflowGraph: graph, workflowGraphFingerprint: workflowGraphFingerprintV1(graph) } }, date);
  const step = store.createChannelWorkflowStep({ workflowId: workflow.id, title: "Edit", prompt: "Update the synthetic file.",
    position: 0, toParticipantId: participantId, toParticipantLabel: "Engineer", metadata: { autoStart: true, dependsOnStepIds: [],
      providerPresetId: preset.id, requestedRunnerId: "pi", requiredTools: ["write"], sideEffectClass: "workspace_write",
      parallelPolicy: { autoParallel: false, maxParallelSiblings: 1, resourceKeys: [] } } }, date);
  const roundId = "isolated-provider-budget";
  const worktreeRoot = join(root, "host-worktrees");
  await mkdir(worktreeRoot);
  const planned = await planWorkflowIsolatedRound({ store, workflowId: workflow.id, roundId, worktreeRoot, mode: "apply_to_target",
    validationRequirements: WORKFLOW_CANDIDATE_VALIDATORS.map(({ id, fingerprint }) => ({ id, fingerprint })) });
  const plan = planned.plans[0];
  assert.ok(plan);
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const client = new LingDaemonClient({ baseUrl: `http://127.0.0.1:${address.port}` });
  const started = await client.orchestrateChannelWorkflow(cwd, workflow.id);
  assert.equal(started.status, "started", JSON.stringify(started));
  const runId = await waitFor(() => store.getChannelWorkflowStep(step.id)?.runId, "Workflow Run did not start");
  const pending = (action: string) => store.listApprovalRequests({ status: "pending", limit: 10 }).find(item => item.actionType === action);
  return { cwd, fileName, client, store, provider, runId, roundId, plan, pending };
}

const native = { skip: process.platform !== "darwin", timeout: 60_000 };

test("isolated Host writes settle Provider reservations before approved integration", native, async t => {
  const f = await fixture(t, 40_000);
  const write = await waitFor(() => f.pending("write"), "Missing Host write approval");
  const evidenceBeforeWrite = await f.client.getRunAssuranceEvidence(f.runId, f.cwd);
  assert.equal(evidenceBeforeWrite.budget.charges.length, 1);
  assert.equal(evidenceBeforeWrite.budget.charges[0]?.state, "measured");
  assert.equal(await readFile(join(f.plan.executionRoot, f.fileName), "utf8"), "original\n");
  await f.client.approveApproval(f.cwd, write.id, { decisionKind: "approve_once" });
  const merge = await waitFor(() => f.pending("workflow_merge"), "Missing integration approval");
  assert.equal(await readFile(join(f.cwd, f.fileName), "utf8"), "original\n");
  await f.client.approveApproval(f.cwd, merge.id, { decisionKind: "approve_once" });
  const evidence = await f.client.getRunAssuranceEvidence(f.runId, f.cwd);
  assert.equal(evidence.isolation.apply.status, "applied");
  assert.equal(evidence.execution.effectStatus, "confirmed");
  assert.equal(await readFile(join(f.cwd, f.fileName), "utf8"), "approved\n");
  assert.equal(f.provider.requests.length, 2);
  for (const request of f.provider.requests as Array<{ tools: Array<{ function: { name: string } }> }>) {
    assert.deepEqual(request.tools.map(tool => tool.function.name), ["write"]);
  }
  assert.equal(evidence.budget.status, "within");
  assert.deepEqual(evidence.budget.charges.map(charge => charge.state), ["measured", "measured"]);
  assert.ok(evidence.budget.charges.every(charge => charge.runId === f.runId && charge.attemptId === evidence.execution.attemptId));
  assert.deepEqual(evidence.budget.reservations, []);
  assert.deepEqual([evidence.budget.usage.tokens, evidence.budget.usage.costMicros], [50, 60]);
  assert.equal((await collectHostReadiness({ client: f.client, cwd: f.cwd, runId: f.runId })).status, "ready-for-trial-review");
});

test("isolated workflows stop before a Provider request exceeds the frozen cost cap", native, async t => {
  const f = await fixture(t, 1);
  const run = await waitFor(() => {
    const run = f.store.getRun(f.runId);
    return run?.status === "failed" ? run : undefined;
  }, "The Run did not stop on its Provider budget");
  assert.match(run.errorMessage ?? "", /delegation\.budget_exhausted/u);
  assert.equal(f.provider.requests.length, 0);
  assert.equal(f.pending("write"), undefined);
  assert.equal(createSqliteWorkflowIsolationStore(f.store).getIntegrationRound(f.roundId)?.candidate, undefined);
  assert.equal(await readFile(join(f.cwd, f.fileName), "utf8"), "original\n");
});
