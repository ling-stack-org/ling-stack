import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assessHostReadiness, collectHostReadiness, parseHostReadinessEvidence, renderHostReadinessMarkdown } from "./host-readiness.mjs";
import { runCli } from "./index.mjs";
import { parseJson } from "./manifest.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const fixturePath = fileURLToPath(new URL("../../fixtures/framework-assurance/execution-evidence/host-ready-shape.json", import.meta.url));
const ready = parseJson(await readFile(fixturePath), "Host readiness fixture");
const clone = <T>(value: T): T => structuredClone(value);
const code = (expected: string) => (error: unknown): boolean => (error as { code?: string })?.code === expected;

async function temporary(t: test.TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "ling-host-readiness-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test("complete Host evidence requires all eight readiness domains and preserves recovery lineage", () => {
  const parsed = parseHostReadinessEvidence(ready);
  assert.equal(parsed.lifecycle.oldAttemptCount, 1);
  assert.equal(parsed.lifecycle.currentAttemptId, parsed.execution.attemptId);
  const report = assessHostReadiness(parsed);
  assert.equal(report.status, "ready-for-trial-review");
  assert.equal(report.executionAuthorized, false);
  assert.deepEqual(report.blockers, []);
  assert.equal(report.domains.lifecycle.reusable, true);
  assert.equal(report.domains.budget.status, "within");
  assert.equal(report.domains.isolation.applyStatus, "applied");
  assert.equal(report.domains.admission.toolBrokerMode, "enforce");
  assert.ok(report.limitations.includes("no_evaluation_grade"));
  assert.doesNotMatch(JSON.stringify(report), /fence-host-ready|claimToken|sealedPayload/u);
  assert.match(renderHostReadinessMarkdown(report), /read-only Host projection gate/u);
});

test("readiness rejects a base live response without lifecycle, budget and admission evidence", () => {
  const base = clone(ready) as Record<string, unknown>;
  for (const key of ["lifecycle", "completion", "budget", "isolation", "admission", "recovery", "policy", "evaluation"]) delete base[key];
  assert.throws(() => parseHostReadinessEvidence(base), code("host_readiness_evidence_incomplete"));
});

test("readiness requires an explicit read-only authority marker and rejects authority escalation", () => {
  const missing = clone(ready) as { executionAuthorized?: boolean };
  delete missing.executionAuthorized;
  assert.throws(() => parseHostReadinessEvidence(missing), code("host_readiness_evidence_incomplete"));

  const escalated = clone(ready) as { executionAuthorized: boolean };
  escalated.executionAuthorized = true;
  assert.throws(() => parseHostReadinessEvidence(escalated), code("invalid_manifest"));
});

test("readiness fail-closes an incomplete or duplicate recovery chain", () => {
  for (const mutate of [
    (candidate: { recovery: { status: string; continuation: unknown } }) => {
      candidate.recovery.status = "blocked";
      candidate.recovery.continuation = null;
    },
    (candidate: { recovery: { duplicateDispatch: { status: string } } }) => {
      candidate.recovery.duplicateDispatch.status = "detected";
    },
    (candidate: { recovery: { source: { localExecution: string } } }) => {
      candidate.recovery.source.localExecution = "draining";
    },
    (candidate: { recovery: { continuation: { origin: string } } }) => {
      candidate.recovery.continuation.origin = "approval_resume";
    },
    (candidate: { recovery: { continuation: { state: string } } }) => {
      candidate.recovery.continuation.state = "prepared";
    },
  ]) {
    const candidate = clone(ready) as typeof ready;
    mutate(candidate);
    const report = assessHostReadiness(candidate);
    assert.equal(report.status, "blocked");
    assert.ok(report.blockers.some(blocker => blocker.startsWith("host_readiness.recovery")));
  }
});

test("readiness fail-closes policy drift, missing snapshots and unavailable current policy", () => {
  const cases = [
    (candidate: typeof ready) => {
      candidate.policy.status = "drifted";
      candidate.policy.current.fingerprint = "a".repeat(64);
    },
    (candidate: typeof ready) => {
      candidate.policy.status = "missing";
      candidate.policy.stored.present = false;
      candidate.policy.stored.fingerprint = null;
    },
    (candidate: typeof ready) => {
      candidate.policy.status = "unavailable";
      candidate.policy.current.available = false;
      candidate.policy.current.fingerprint = null;
    },
  ];
  for (const mutate of cases) {
    const candidate = clone(ready) as typeof ready;
    mutate(candidate);
    const report = assessHostReadiness(candidate);
    assert.equal(report.status, "blocked");
    assert.ok(report.blockers.some(blocker => blocker.startsWith("host_readiness.policy")));
  }
});

test("readiness fail-closes evaluation charge, budget and uniqueness mismatches", () => {
  const cases = [
    (candidate: typeof ready) => {
      candidate.evaluation.grades[0].chargeMatch = "missing";
      candidate.evaluation.grades[0].chargeId = null;
      candidate.evaluation.charges = [];
    },
    (candidate: typeof ready) => {
      candidate.evaluation.budget.present = false;
      candidate.evaluation.budget.tokenBudget = null;
      candidate.evaluation.budget.costBudgetMicros = null;
    },
    (candidate: typeof ready) => {
      candidate.evaluation.grades[0].chargeMatch = "mismatch";
      candidate.evaluation.grades[0].chargeId = null;
    },
    (candidate: typeof ready) => {
      candidate.evaluation.grades[0].chargeMatch = "non_unique";
      candidate.evaluation.grades[0].chargeId = null;
    },
    (candidate: typeof ready) => {
      candidate.evaluation.grades[0].evaluationId = "evaluation-foreign-001";
    },
    (candidate: typeof ready) => {
      candidate.evaluation.grades[0].chargeId = null;
    },
  ];
  for (const mutate of cases) {
    const candidate = clone(ready) as typeof ready;
    mutate(candidate);
    const report = assessHostReadiness(candidate);
    assert.equal(report.status, "blocked");
    assert.ok(report.blockers.some(blocker => blocker.startsWith("host_readiness.evaluation")));
  }
});

test("readiness rejects cross-domain Attempt identity drift before assessing status", () => {
  const drift = clone(ready) as { execution: { attemptId: string } };
  drift.execution.attemptId = "attempt-foreign-001";
  assert.throws(() => assessHostReadiness(drift), code("host_readiness_lineage_mismatch"));
});

test("readiness rejects current Attempt status drift before assessing status", () => {
  const drift = clone(ready) as { execution: { attemptStatus: string } };
  drift.execution.attemptStatus = "failed";
  assert.throws(() => assessHostReadiness(drift), code("host_readiness_lineage_mismatch"));
});

test("unknown budget and unconfirmed cancellation remain blocked without execution authority", () => {
  const unknown = clone(ready) as {
    budget: { status: string; usage: { tokenStatus: string; costStatus: string }; blockers: string[] };
    admission: { status: string; blockers: string[] };
  };
  unknown.budget.status = "unknown";
  unknown.budget.usage.tokenStatus = "unknown";
  unknown.budget.usage.costStatus = "unknown";
  unknown.budget.blockers = ["delegation.usage_unknown"];
  unknown.admission.status = "blocked";
  unknown.admission.blockers = ["workflow_admission.delegation_budget_not_within"];
  const unknownReport = assessHostReadiness(unknown);
  assert.equal(unknownReport.status, "blocked");
  assert.equal(unknownReport.executionAuthorized, false);
  assert.ok(unknownReport.blockers.includes("host_readiness.budget_not_within"));

  const cancelled = clone(ready) as {
    execution: { runStatus: string; workUnitStatus: string; attemptStatus: string; effectStatus: string };
    lifecycle: { status: string; attempts: Array<{ isCurrent: boolean; status: string }>; stop: { effects: string; reusable: boolean } };
    admission: { status: string; blockers: string[] };
  };
  cancelled.execution.runStatus = "cancelled";
  cancelled.execution.workUnitStatus = "cancelled";
  cancelled.execution.attemptStatus = "cancelled";
  cancelled.execution.effectStatus = "unknown";
  cancelled.lifecycle.status = "cancelling";
  const currentCancelledAttempt = cancelled.lifecycle.attempts.find(attempt => attempt.isCurrent);
  if (!currentCancelledAttempt) throw new Error("fixture current Attempt missing");
  currentCancelledAttempt.status = "cancelled";
  cancelled.lifecycle.stop.effects = "unknown";
  cancelled.lifecycle.stop.reusable = false;
  cancelled.admission.status = "blocked";
  cancelled.admission.blockers = ["workflow_admission.execution_effects_unconfirmed"];
  const cancelledReport = assessHostReadiness(cancelled);
  assert.equal(cancelledReport.status, "blocked");
  assert.ok(cancelledReport.blockers.includes("host_readiness.effects_unconfirmed"));
  assert.ok(cancelledReport.blockers.includes("host_readiness.lifecycle_not_drained"));
});

test("readiness blocks budget dimensions that disagree with an otherwise usable aggregate", () => {
  for (const [dimension, status] of [["tokenStatus", "unknown"], ["costStatus", "over"]] as const) {
    const candidate = clone(ready) as {
      budget: { usage: { tokenStatus: string; costStatus: string } };
    };
    candidate.budget.usage[dimension] = status;
    const report = assessHostReadiness(candidate);
    assert.equal(report.status, "blocked");
    assert.ok(report.blockers.includes("host_readiness.budget_dimensions_not_consistent"));
  }
});

test("client collection rejects evidence captured for a different Run", async () => {
  const foreign = clone(ready) as {
    execution: { runId: string };
    budget: { roots: Array<{ runId: string }> };
  };
  foreign.execution.runId = "run-foreign-001";
  foreign.budget.roots[0].runId = "run-foreign-001";
  await assert.rejects(collectHostReadiness({
    cwd: "/workspace/host-readiness",
    runId: "run-host-ready-001",
    client: { getRunAssuranceEvidence: async () => foreign },
  }), code("host_readiness_lineage_mismatch"));
});

test("readiness blocks a missing or incomplete isolation round", () => {
  const missing = clone(ready) as { isolation: { round: null } };
  missing.isolation.round = null;
  const missingReport = assessHostReadiness(missing);
  assert.equal(missingReport.status, "blocked");
  assert.ok(missingReport.blockers.includes("host_readiness.isolation_round_not_applied"));

  for (const phase of ["awaiting_approval", "applying"] as const) {
    const incomplete = clone(ready) as { isolation: { round: { phase: string; lastConfirmedPhase: string } } };
    incomplete.isolation.round.phase = phase;
    const incompleteReport = assessHostReadiness(incomplete);
    assert.equal(incompleteReport.status, "blocked");
    assert.ok(incompleteReport.blockers.includes("host_readiness.isolation_round_not_applied"));
  }
});

test("readiness blocks an absent isolation safety plan", () => {
  const candidate = clone(ready) as { isolation: { safetyPlan: { present: boolean } } };
  candidate.isolation.safetyPlan.present = false;
  const report = assessHostReadiness(candidate);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.includes("host_readiness.isolated_profile_invalid"));
});

test("readiness rejects isolation safety plans that permit session-policy networking", () => {
  const candidate = clone(ready) as { isolation: { safetyPlan: { networkAccess: false | "session_policy" } } };
  candidate.isolation.safetyPlan.networkAccess = "session_policy";
  const report = assessHostReadiness(candidate);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.includes("host_readiness.isolated_profile_invalid"));
});

test("readiness accepts a retained binding only after the matching round is applied", () => {
  const terminal = clone(ready) as {
    isolation: {
      binding: { status: string; matchesCurrentFence: boolean };
      round: { lastConfirmedPhase: string };
      apply: { intentPresent: boolean };
    };
    admission: { binding: { status: string; matchesCurrentFence: boolean } };
  };
  terminal.isolation.binding.status = "stale";
  terminal.admission.binding.status = "stale";
  const report = assessHostReadiness(terminal);
  assert.equal(report.status, "ready-for-trial-review");
  assert.equal(report.domains.isolation.bindingStatus, "stale");
  assert.equal(report.executionAuthorized, false);

  const pending = clone(terminal);
  pending.isolation.round.lastConfirmedPhase = "applying";
  const missingIntent = clone(terminal);
  missingIntent.isolation.apply.intentPresent = false;
  const mismatched = clone(terminal);
  mismatched.isolation.binding.matchesCurrentFence = false;
  mismatched.admission.binding.matchesCurrentFence = false;
  for (const unusable of [pending, missingIntent, mismatched]) {
    const blocked = assessHostReadiness(unusable);
    assert.equal(blocked.status, "blocked");
    assert.ok(blocked.blockers.includes("host_readiness.execution_binding_invalid"));
    assert.ok(blocked.blockers.includes("host_readiness.admission_binding_invalid"));
  }
});

test("readiness requires a confirmed isolation apply operation", () => {
  for (const mutate of [
    (candidate: { isolation: { apply: { status: string } } }) => { candidate.isolation.apply.status = "failed"; },
    (candidate: { isolation: { apply: { intentPresent: boolean } } }) => { candidate.isolation.apply.intentPresent = false; },
  ]) {
    const candidate = clone(ready) as { isolation: { apply: { status: string; intentPresent: boolean } } };
    mutate(candidate);
    const report = assessHostReadiness(candidate);
    assert.equal(report.status, "blocked");
    assert.ok(report.blockers.includes("host_readiness.isolation_apply_not_confirmed"));
  }
});

test("readiness rejects missing Admission safety binding facts", () => {
  for (const mutate of [
    (candidate: { admission: { profile: string | null } }) => { candidate.admission.profile = null; },
    (candidate: { admission: { safetyPlan: { digest: string | null } } }) => { candidate.admission.safetyPlan.digest = null; },
  ]) {
    const candidate = clone(ready) as { admission: { profile: string | null; safetyPlan: { digest: string | null } } };
    mutate(candidate);
    assert.throws(() => assessHostReadiness(candidate), code("host_readiness_admission_mismatch"));
  }
});

test("readiness checks every lifecycle Attempt instead of trusting the aggregate stop flag", () => {
  const candidate = clone(ready) as {
    lifecycle: { attempts: Array<{ status: string }>; stop: { allAttemptsTerminal: boolean } };
  };
  candidate.lifecycle.attempts[0].status = "started";
  candidate.lifecycle.stop.allAttemptsTerminal = true;
  const report = assessHostReadiness(candidate);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.includes("host_readiness.attempts_not_terminal"));
});

test("readiness rejects completion and budget roots mixed with another Run", () => {
  const completion = clone(ready) as {
    completion: { status: string; rootRunIds: string[] };
  };
  completion.completion.status = "satisfied";
  completion.completion.rootRunIds = ["run-host-ready-001", "run-foreign-001"];
  assert.throws(() => assessHostReadiness(completion), code("host_readiness_lineage_mismatch"));

  const budget = clone(ready) as {
    budget: { roots: Array<{ runId: string }> };
  };
  const foreignRoot = clone(budget.budget.roots[0]);
  foreignRoot.runId = "run-foreign-001";
  budget.budget.roots.push(foreignRoot);
  assert.throws(() => assessHostReadiness(budget), code("host_readiness_lineage_mismatch"));
});

test("readiness accepts a child Run whose evaluation and budget are rooted at its ancestor", () => {
  const candidate = clone(ready) as {
    execution: { runId: string };
    budget: { roots: Array<{ runId: string }>; charges: Array<{ runId: string }> };
    evaluation: {
      evaluation: { runId: string; rootRunId: string };
      charges: Array<{ runId: string }>;
      budget: { rootRunId: string };
    };
  };
  const childRunId = "child-host-ready-001", rootRunId = "root-host-ready-001";
  candidate.execution.runId = childRunId;
  candidate.budget.roots[0].runId = rootRunId;
  candidate.budget.charges[0].runId = childRunId;
  candidate.evaluation.evaluation.runId = childRunId;
  candidate.evaluation.evaluation.rootRunId = rootRunId;
  candidate.evaluation.charges[0].runId = childRunId;
  candidate.evaluation.budget.rootRunId = rootRunId;
  const report = assessHostReadiness(candidate);
  assert.equal(report.status, "ready-for-trial-review");
  assert.deepEqual(report.blockers, []);
});

test("readiness validates required completion steps and summary counts", () => {
  const candidate = clone(ready) as {
    completion: {
      status: string;
      rootRunIds: string[];
      stepCount: number;
      requiredStepCount: number;
      completedStepCount: number;
      steps: Array<{ stepId: string; required: boolean; state: string; childRunId: string | null; attemptId: string | null;
        reservationState: string | null; completionStatus: string; resultArtifacts: unknown[] }>;
    };
  };
  candidate.completion.status = "satisfied";
  candidate.completion.rootRunIds = ["run-host-ready-001"];
  candidate.completion.stepCount = 1;
  candidate.completion.requiredStepCount = 1;
  candidate.completion.completedStepCount = 1;
  candidate.completion.steps = [{ stepId: "required-step-001", required: true, state: "succeeded", childRunId: "child-001",
    attemptId: "attempt-child-001", reservationState: "settled", completionStatus: "pending", resultArtifacts: [] }];
  const incomplete = assessHostReadiness(candidate);
  assert.equal(incomplete.status, "blocked");
  assert.ok(incomplete.blockers.includes("host_readiness.completion_steps_incomplete"));

  candidate.completion.steps[0].completionStatus = "verified";
  candidate.completion.completedStepCount = 0;
  const inconsistent = assessHostReadiness(candidate);
  assert.equal(inconsistent.status, "blocked");
  assert.ok(inconsistent.blockers.includes("host_readiness.completion_steps_incomplete"));
});

test("readiness blocks budget issue records even when the aggregate is within", () => {
  const candidate = clone(ready) as { budget: { issues: string[] } };
  candidate.budget.issues = ["delegation.accounting_invalid"];
  const report = assessHostReadiness(candidate);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.includes("host_readiness.budget_issues_present"));
});

test("readiness rejects not-applicable budgets that retain accounting facts", () => {
  const candidate = clone(ready) as {
    budget: {
      status: string;
      roots: Array<unknown>;
      usage: { tokenStatus: string; costStatus: string; tokens: number | null; costMicros: number | null;
        tokenLimit: number | null; costLimitMicros: number | null };
    };
  };
  candidate.budget.status = "not_applicable";
  candidate.budget.usage.tokenStatus = "not_applicable";
  candidate.budget.usage.costStatus = "not_applicable";
  candidate.budget.usage.tokens = null;
  candidate.budget.usage.costMicros = null;
  candidate.budget.usage.tokenLimit = null;
  candidate.budget.usage.costLimitMicros = null;
  const report = assessHostReadiness(candidate);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.includes("host_readiness.budget_not_applicable_has_facts"));
});

test("readiness blocks an admission safety plan that is absent or invalid", () => {
  for (const dimension of ["present", "valid"] as const) {
    const candidate = clone(ready) as {
      admission: { safetyPlan: { present: boolean; valid: boolean } };
    };
    candidate.admission.safetyPlan[dimension] = false;
    const report = assessHostReadiness(candidate);
    assert.equal(report.status, "blocked");
    assert.ok(report.blockers.includes("host_readiness.admission_safety_plan_invalid"));
  }
});

test("client collection performs one read-only evidence call and never changes authorization", async () => {
  const calls: Array<{ runId: string; cwd: string }> = [];
  const report = await collectHostReadiness({
    cwd: "/workspace/host-readiness",
    runId: "run-host-ready-001",
    client: {
      getRunAssuranceEvidence: async (runId: string, cwd: string) => {
        calls.push({ runId, cwd });
        return clone(ready);
      },
    },
  });
  assert.deepEqual(calls, [{ runId: "run-host-ready-001", cwd: "/workspace/host-readiness" }]);
  assert.equal(report.status, "ready-for-trial-review");
  assert.equal(report.executionAuthorized, false);
});

test("host-readiness CLI publishes a review-only JSON and Markdown report", async t => {
  const output = await temporary(t);
  const result = await runCli(["host-readiness", "--input", fixturePath, "--output", output], { repoRoot });
  assert.equal(result.exitCode, 0);
  const summary = JSON.parse(result.text) as { files: { result: string; markdown: string } };
  const report = JSON.parse(await readFile(summary.files.result, "utf8")) as { status: string; executionAuthorized: boolean };
  assert.equal(report.status, "ready-for-trial-review");
  assert.equal(report.executionAuthorized, false);
  assert.match(await readFile(summary.files.markdown, "utf8"), /Execution authorized: `false`/u);
});
