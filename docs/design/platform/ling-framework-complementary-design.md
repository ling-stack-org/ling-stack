# Ling framework enhances overall design

Status: F1/F2 merged in PR #653 (`47afcc47`); F3-A/F4-01, F3-B admission evidence, F3-02 preflight, and the Host readiness review gate are on main through PR #690 (`edb820f0`); current main includes the PR #691 documentation refresh (`878e422a`); exact Run/evaluation association merged in PR #684 (`9af7ad54`); F5-01/02/03 read-only contract/observation/admission layers are on the integration baseline; ordinary materialized-graph rerun submission and Goal supervision are implemented with source delivery tracked in PR #714; F3-B real trial, advanced workflow profiles and installed/live acceptance remain open
Owner: Ling framework maintainers; evaluation and SDK implementation owners
Last verified: 2026-11-17
Document type: explanation / scope contract
Canonical replacement: none; complements existing runtime, evaluation, and SDK contracts
Code and test anchors: see section 10 and the implementation record; live evidence is read-only and not assessed, with no real task, Provider, or GUI acceptance

Supporting documents: [Detailed Design](ling-framework-complementary-detailed-design.md), [Implementation Plan](plans/ling-framework-complementary-implementation-plan.md).

## 1. Conclusion and objectives

The core of this round of enhancements is not to recreate the multi-agent scheduler, but to enable Ling to answer three questions:

1. Is the same task really done better before and after the framework is modified? Can the basis for judgment be reviewed?
2. After externally provided packages leave the monorepo, can they still be installed, imported, pass type checking, and maintain the agreed behavior?
3. When a task fails, can the cause be located from the existing read-only diagnosis and clear boundaries be reserved for safe re-runs in the future?

The first batch to implement fixed task sets, offline calibration, result reporting, and independent SDK production testing of real packaged products. Subsequent access to the actual execution evidence of ordinary Run and existing diagnostic interfaces. Node-level reruns continue to provide access facts through the contract and Host read-only observation. The submission, subsequent scheduling and result reuse of ordinary materialized graphs are also wired by R1/R2; advanced profile and real Provider acceptance have separate access control.

The "enhancements" here are based on the engineering division of Ling's current code and in-progress plans, and are not a functional ranking of all open source frameworks. There is no new external benchmarking or performance data, and there is no commitment to efficiency improvement ratios.

### Implementation boundary of this round

- F1/F2 have been merged into the mainline, and the merge commit is `47afcc47b9063cd7a402a81cf1088caa695f3638`; previously, the Linux hosting evidence covered offline tools and frozen calibration data, and four packages of real tarballs for out-of-repository consumption. The fixture evidence adaptation and read-only diagnostic report of F3-A/F4-01 are already available on the mainline, but they still do not represent the actual run or node rerun acceptance.
- After review and repair, 64 tests of the new tool and 125 related CI/historical scan contracts passed a total of 189/189; 261 tests of the existing three packages and type checks have local pass records. The candidate `0a4f5327` Linux hosting job has also verified tool 64/64, nine control calibration, out-of-repository SDK 19/19 and NodeNext/Bundler type positive and negative examples; the Windows installer contract has also been passed, but it does not mean that the Windows SDK consumption has been passed. Approved to complete 106 accurate historical false positive fingerprints, local same-scope full history scan with zero hits, scan contract passed 22/22, no rules or scope relaxed. The full CI of the old candidate has ended with failure: Common checks with Daemon shard 3 failed, Daemon shard 0 canceled, 1/2 with helper smoke succeeded. Local repair does not overwrite the remote results and cannot claim that the access control is all green.
- The hosted CI of PR #653 has been passed before merging, and the merge result is subject to `47afcc47`; this access control evidence only covers F1/F2 and does not expand to real Runner, GUI, F3-B or F5 acceptance.
- F3-B admission evidence prefix merged into `5990095f06d9a03c95ceb307e57f529afd462dcb` via PR #676: Daemon read-only projections Run/WorkUnit/Attempt, fence, stop, artifact, delegation budget, isolated binding, branch result, candidate, approval, and apply; API client associates projections with frozen task inputs. All 35 escrow checks of the final candidates were successful, and 84 related regression and zero model preflight submissions were actually merged and passed; for details, see [Admission Audit Increment](../../testing/f3b-admission-audit-2026-11-10.md).
- Run/evaluation exact read-only association and collector→F4 adaptation have been implemented in PR #684 and merged into `main@9af7ad54`; merged framework-assurance 98/98, Daemon assurance related regressions 182/182, API client 7/7, and build and type checking passed, final 30 successes for managed gatekeeping. Ordinary artifacts lack independent Attempt/fence ownership, retain `attemptBinding: unavailable`, and do not grant real execution permissions. For the current eight access reviews, please see [2026-11-12 Combined Baseline Audit](../../testing/f3b-admission-audit-2026-11-12.md).
- F5-02 adds a Daemon Host read-only observer in the isolation branch: single SQLite snapshot rechecks Run/WorkUnit/Attempt, Workflow/DAG, artifact and dependency closures, stop/lease/fence/effect and current policy, and calls F5-01 pure evaluator only when the facts are complete; F5-03 adds a read-only admission plan endpoint on this basis. The R1/R2 commit layer of the current delivery branch redoes observations within a Host writer transaction, creates a successor workflow, invalidates only the target and downstream, and reuses successful artifacts; R3 adds Goal acceptance evidence and bounded supervision. The local HTTP/Pi/Host/SQLite/script Provider regression of ordinary materialized graphs passes; template compilation, participant/intent authority, delegated/safety/isolation profiles continue to fail closed, and the real Provider/cross-platform acceptance has not yet been completed.
- F3-02 review-only preflight and Host readiness review gate were merged into `main@edb820f0` in PR #690; the current delivery branch has been merged into `origin/main@27a9ccb23`. Host readiness returns 20/20, framework-assurance full set 127/127, `typecheck:ci-tests` and format check passed. It only reviews the captured five-domain evidence projection, always maintains `executionAuthorized:false`, and does not replace the real Provider, production daemon, cross-platform packaged, or paid pilot acceptance. For the current eight access reviews, see [Host readiness closing audit](../../testing/f3b-admission-audit-2026-11-12.md).
- The limited-time additional diagnosis of failed shards did not complete any round, and a native private state isolation flaw was discovered; this flaw has been fixed in this branch and verified by the real macOS native boundary regression 22/22 and the related Kimi/relay regression 65/65. The original timeout and remote complete CI failure are still recorded separately, and are not closed with separate lane success or document completion.
- Do not modify multi-agent concurrency, worktree merge, approval, Run/Attempt lifecycle and SQLite schema.
- Does not run real models, does not start, stop, or restart services for other sessions.
- The new implementation uses independent workspaces and independent running data directories; different workspaces may still compete for CPU, memory, disk and Provider quotas.

## 2. Check the baseline

| Object | This confirmation | How to use |
| --- | --- | --- |
| Mainline source code | Current `origin/main@878e422a` | PR #690 Function merge submission is `edb820f0`, PR #691 Synchronize design and access documents; historical batches still retain their respective snapshots |
| Mainline reference during review | `d7227c83af77daf237e85845961cb54511d681f8`, new architecture document synchronization | The evaluation, SDK, and diagnostics source codes involved in this article have not changed between the two snapshots |
| Original document workspace | `codex/retry-report-supersession`, HEAD `8b259da0ff4302b97c69f9ef65e221fd108e0ee0` | Only the original WIP is retained, not implemented here |
| Current implementation workspace | `codex/f3b-readiness-evidence`, based on `origin/main@878e422a` | Independent worktree; synchronize current access records after reviewing Host readiness and evaluation association |
| Verify submission in advance | `0a4f5327073058f45d14b5c21940a1811d9fb6b1`, mainline has been integrated `9f0b72d028f1` | 2026-11-03 Verify the same submitted hosting job and product; PR has not been created, and the complete CI has not yet passed |
| Concurrent implementation session | When starting the verification, `Evaluate whether the Super-agent design fits Ling` is advancing P1/P2 | This is an observation snapshot, not real-time progress; re-verify before formal access |
| F1 verification level | Pure function and CLI process regression, actual offline calibration | Three tasks and nine controls; candidate code is not executed and does not constitute real tasks or GUI acceptance |
| F2 verification level | macOS arm64 local record and Linux x64 hosting candidate, real tarball consumption of Node `22.22.1`, TypeScript `7.0.2`; retain previous Node `24.22.1` local record | Each report is saved independently, using mock transport at runtime; Windows SDK, real daemon/Runner or browser are not accepted |

The workspace has six architecture document modifications owned by the original task. These modifications will not be covered this time, only entries will be added to the design index.

## 3. Existing abilities and abilities to be supplemented

| Field | Already have a foundation | New to this plan | No false positives |
| --- | --- | --- | --- |
| Deterministic evaluation | Core rule grader, frozen artifact, persistent evaluation queue and recovery | Fixed task metadata, positive and negative calibration, task evidence adaptation, comparable reports | Not "building an evaluation system from scratch" |
| Reliability benchmark | Local SQLite/scheduler synthetic benchmark | Verification and comparison of correctness of task results | Does not replace the existing stress benchmark and does not modify its threshold |
| Multi-agent execution | Another session to achieve safe concurrency, isolated execution, result convergence and recovery | Supplement task-level quality evidence for its output | No additional scheduling, worktree or merging engine |
| SDK | Public exports and in-repository testing of contracts, plugin-sdk, api-client | Real tarball, external consumption, dependency closure and support matrix | Package importability is not equal to the real Runner or permission execution has been accepted |
| Business compatibility | Existing canonical write, historical read, migration and exit contracts | Verify relevant public behaviors in the consumer | No redo migration, public API governance or version switching |
| Diagnostics | `GET /work-units/:id/harness` and client methods | Reuse interface to generate read-only diagnostic summaries, correlation reports | Diagnostic reads cannot trigger recovery, retry or authorization |
| Replay | There is already a constrained continuation / daemon recovery | Preconditions and prohibitions for future node replay | Do not treat continuation as any node replay |

In the SDK baseline, flow entries such as `streamConversation` return the original `Response`; the HTTP error behavior of different entries is not completely consistent. This plan first verifies and marks the boundary, and does not describe it as having unified decoding, reconnection, and cancellation protocols.

## 4. Overall structure

```text
              [Versioned task set / suite / task / trusted verification rules]
                      |                      |
                      v                      v
              [Offline preflight and positive/negative calibration]      [Normal Run execution]
                      |                      |
                      |              [Host collects execution evidence]
                      |                      |
                      |              [Trusted verification + sealed artifact]
                      |                      |
                      |              [Existing evaluation queue]
                      |                      |
                      +----------+-----------+
                                 |
                                 v
                        [Reviewable results and comparison report]
                                 ^
                                 |
 [Four real tarballs] -> [Out-of-repository SDK consumer]     [Existing read-only evaluation diagnostics]
                                 |                      |
                                 +--------report reference-------+

 Multi-agent scheduling / worktrees / merge / approval / Run and Attempt / database
                   remain owned by the existing modules and the other session
```

"Evidence" means the sources, inputs, results, and summaries recorded by the Host or trusted verification process, not the model's own claim to have "passed the test." Reports reference immutable artifacts and do not copy user private input or raw logs into public reports.

## 5. Module Responsibilities

### 5.1 Task set and offline verification

Task sets freeze source code, task descriptions, verification rules, tool chains, and resource boundaries. Pre-checking only parses and verifies files; calibration uses known-correct, known-error and lack-of-evidence samples to check whether the rules can differentiate the results.

The first round of three tasks has been fixed to the above implementation baseline: T01 locates the prefix semantics of existing array contains (`source_analysis`); T02 explicitly injects cancellation of canonical JSON object key sorting; T03 explicitly injects diagnostics schema changes with client missing cwd. The latter two are not mainline historical flaws.

F1 only verifies these tasks' metadata, injected patch applicability, and synthetic control decisions. It does not apply patches, run remediation tasks, or claim that real tests have passed based on fields in the control JSON; trusted validation of candidate code still belongs to F3.

### 5.2 Perform evidence adaptation

Get the Run/Attempt association and input and output snapshots from the normal task execution chain, and use the trusted verification executor to generate machine-decidable JSON results, which are then handed over to the existing deterministic evaluation. The adapter does not dispatch ordinary tasks, does not select a Provider, and does not implement retries on its own.

Candidate code and its tests may contain untrusted code. Real verification must use existing and accepted isolation execution capabilities; when there is no suitable execution profile, the record is blocked and does not fall back to executing arbitrary commands directly on the host.

### 5.3 Results and comparison report

The reports record task execution status, objective results, reasons for stopping, completeness of evidence, time taken, known usage and unknown usage. The end of the process does not automatically equal correctness; missing costs are not written as zero.

The comparison must fix the same task, the same input, and the same trust rules. Models or concurrency strategies are explicitly listed when variables are being compared, remaining differences cause reporting to be marked as non-comparable. Synthetic data, offline replay, and real execution evidence are presented separately.

### 5.4 SDK independent consumption verification

Build and package `plugin-sdk`, `api-client`, `contracts`, and `localization` in dependency closures. Install these real tarballs in a temporary project outside the repository, perform runtime and type testing through a public exit, and disable workspace links, source code imports, or temporary fake package contents.

The first round only forms evidence of actual testing, and does not automatically promise compatibility with CJS, all TypeScript/Node versions, browser runs, or across historical daemon versions. npm package version, plug-in interface version, DTO schema and database version are different dimensions.

This round actually found that the default packaging ignore rule missed the declaration file, and the minimum `files` allowlist has been added to the four packages: including `dist`, contracts also retains the public continuity JSON. The re-serial build, real packaging and offline installation outside the repository passed; no changes were made to the public API semantics or lock files.

### 5.5 Read-only diagnostic consumption

Use existing client `getWorkUnitHarnessDiagnostics(cwd, workUnitId, query)` directly, consuming only projection fields that are allowed to be exposed. Uninitialized workspaces remain denied reads, do not create stores for reporting, or trigger run recovery.

### 5.6 Node-level rerun contract

At this stage, the contract, Host read-only observation and admission plan wiring have been implemented: confirm that the old execution is stopped, freeze the input and graph version, verify the affected dependencies and the current policy, and generate a deterministic Host-owned plan when the facts are complete; the ordinary graph submission layer of R1/R2 will create subsequent steps and hand it over to the existing Host to generate a new identity and approval, retaining historical evidence. The plan does not write Store, does not create Run/Attempt/fence/approval, does not call Provider, and the source snapshot, current policy and idempotency key must be verified again before submission. You cannot directly replay commands based on the fence status in a diagnostic page.

## 6. Requirements and acceptance direction

| Number | Must meet | Main acceptance stage |
| --- | --- | --- |
| R01 | Does not cover the original workspace WIP, and does not access other session databases, ports and logs | Full stage |
| R02 | Tasks, rules, source code, products and toolchains have unambiguous versions and summaries | F1 / F3 |
| R03 | Use independent trustworthy rules to judge results, both correct and incorrect calibrations can be reproduced | F1 |
| R04 | Do not accept bad Runs, sibling Runs, old Attempts, or changed snapshots as current evidence | F3 |
| R05 | Task status, objective results, completeness of evidence and unknown amounts are recorded separately | F1 / F3 |
| R06 | Offline mode zero Provider call, no task code execution, no user initialization Store | F1 |
| R07 | The SDK is consumed from the real package outside the repository, and both public and private imports have positive and negative tests | F2 |
| R08 | Only form evidence for the environments in the test matrix, and untested areas do not pretend to be support commitments | F2 |
| R09 | Diagnose side effects without recovery, dispatch, approval, or sensitive data breach | F4 |
| R10 | Rerun does not reuse the old approval or execution identity, and does not automatically replay unknown side effects | F5 contract, observation and ordinary diagram submission; advanced profile/real Provider additional acceptance |

For detailed acceptance use cases and field contracts, see [Detailed Design](ling-framework-complementary-detailed-design.md).

## 7. Division of labor with concurrent implementation

| Responsible Party | Scope of Ownership | Relationships with the Program |
| --- | --- | --- |
| Concurrent implementation session | admission, capability classification, isolation worktree, result convergence, merge application, cancellation and recovery | Consume merged and accepted interfaces without modifying their in-transit files |
| This plan F1 | New task fixtures, offline calibration and reporting scripts | You can do it first and do not rely on real multi-agent writing code |
| This plan F2 | Out-of-repository consumer, package export and statement verification | Can be paralleled with F1; public package repairs are scoped separately |
| This plan F3/F4 | Implement evidence adaptation and diagnostic consumption | After the corresponding basic capabilities pass acceptance, narrow-range access |
| Co-maintainers | contracts, root scripts, CI routes, design indexes | Modified by only one integration lead at a time |

The plan files for the other session are named `docs/design/platform/plans/ling-multi-agent-safe-concurrency-implementation-plan.md` and `docs/design/platform/ling-multi-agent-safe-concurrency-detailed-design.md`. Their existence in another workspace does not mean that they have entered this branch; when they are officially connected, they will be compared with the merged version to avoid creating invalid links in this branch.

Different worktrees still share Git references and system resources. Quarantine cannot be interpreted as "completely zero impact." Code stages should also isolate `LING_STACK_HOME`, workspace cwd, local state, ports, and temporary artifacts, and limit parallelism for heavy builds.

## 8. Installment and trade-offs

| Stage | Delivery | Whether to enable real execution by default |
| --- | --- | --- |
| F0 | These three documents and entrance | No |
| F1 | Fixed tasks, zero model pre-checking, forward and reverse calibration, offline reporting | No |
| F2 | Independent SDK consumer and test matrix of real tarball | No; can run trusted test tools and does not start daemon |
| F3-A | Run evidence adapted fixture and interface regression | No |
| F3-B | Comparison between admission evidence pre-preparation and ordinary Run real pilot, and then increasing concurrency according to capabilities | Evidence projection has been achieved; real execution still must pass security, isolation, budget and resource pre-inspection |
| F4 | Read-only summary and report association of existing diagnostics | Read only existing run data |
| F5 | Node rerun contract, Host observation and ordinary graph submission | The ordinary materialized graph has been connected to the existing Host arrangement; additional access control is set up for advanced profile and real Provider acceptance |

Choose to reuse existing graders and queues, sacrificing the freedom of "a new universal evaluation platform" in exchange for consistent evidence, recovery and storage contracts. Choose to do CLI / JSON / Markdown reporting first, and do not create a new dashboard, long-term results service or database yet.

It is not acceptable to use "synthetic benchmark already", "model answer completed" or "mock Runner test passed" in place of real task quality or real execution acceptance. When the real task is slow, the cost is unknown, or there is a lack of credible verification, it is allowed to clearly record that it is not evaluable without lowering the judgment standard.

## 9. Risks and Downgrades

- Basic interface changes: freeze report input; redo adapter verification, do not follow in-transit branches and repeatedly change the public protocol.
- Private data intermixing: Public reports retain only the summary and artifact identifiers that are allowed to be made public; raw evidence of execution remains in an isolated environment.
- Out-of-control payment: The real pilot is authorized separately; it includes the total budget of sub-agents, tool cycles and graders. Unknown usage will stop further distribution.
- Task set distortion: retain task sources, injected patches, and positive and negative controls; adjust tasks to upgrade versions without overwriting old results.
- The package product is missing: fix the packaging configuration of the producer and rebuild it; it is forbidden to copy the source code in the consumer and forge the pass.
- Insufficient isolation capabilities: F3-B pauses, F1/F2 continues; does not bypass Host permissions or verify candidate code in the original workspace.
- New feature rollback: deactivate new scripts and adaptation portals, retain archived artifacts; no database migration will be performed in the first batch.

## 10. Code and test anchors

The following paths have been checked in the independent implementation workspace; the existing source code is subject to the baseline in Section 2, and the new tools, packaging configurations and CI wiring are changes in this branch. Submission and PR status are subject to actual Git/hosting records, and will be reconfirmed when subsequent access or baseline changes are made.

| Facts | Code / Test Anchors |
| --- | --- |
| Rules and canonical JSON summary | `packages/core/src/harness/evaluation-rule-grader.ts`, `evaluation-json.ts`, `evaluations.ts` |
| Artifact verification and persistence evaluation | `packages/daemon/src/features/harness/evaluations/rule-grader.ts`, `scheduler.ts` |
| Evaluation recovery and source constraints | `packages/daemon/test/run-evaluation-scheduler.test.mjs`, `run-evaluation-storage-projection.test.mjs`, `run-evaluation-task-worker-composition.test.mjs` |
| Manual payment grader pilot | `packages/daemon/src/features/harness/evaluations/qa-model-pilot-runner.ts`, `packages/daemon/test/run-evaluation-qa-pilot-runner.test.mjs` |
| Synthetic reliability benchmark | `scripts/harness-reliability-benchmark.mjs`, `scripts/harness-reliability-corpus.mjs` |
| Actual source code and dist fingerprint mode | `scripts/native-execution-engines/snapshot.mjs` |
| Diagnostic contracts and read-only processing | `packages/contracts/src/harness-diagnostics.ts`, `packages/daemon/src/runtime/harness-diagnostics.ts`, `packages/daemon/test/harness-diagnostics-api.test.mjs` |
| Client diagnostic entrance | `packages/api-client/src/endpoints/runtime.ts` |
| Constrained recovery | `packages/daemon/src/features/harness/continuations/daemon-recovery-coordinator.ts` |
| SDK runtime and packaging boundaries | The exports and dependencies of `packages/plugin-sdk/src/manifest.ts`, `registry.ts`, the four packages `package.json` and this `files` allowlist |
| API client existing errors and traffic behavior | `packages/api-client/src/transport.ts`, `endpoints/conversations.ts`, `endpoints/channels.ts`, `execution-engines.ts` |
| SDK regression | `packages/plugin-sdk/test/package-manifest.test.mjs`, `registry.test.mjs`, `packages/api-client/test/client.test.ts`, `transport-origin.regression-1.test.ts` |
| Run directory isolation | `packages/core/src/runtime-paths.ts` |
| macOS native boundary | `packages/daemon/src/runtime/sandbox/native-process-launch.ts`, `packages/daemon/test/native-process-boundary.test.mjs`; local verification covers workspace/private-state, Kimi metadata, relay and process recycling |
| This round of offline implementation and regression | `scripts/framework-assurance/manifest.mjs`, `preflight.mjs`, `grader.mjs`, `evidence.mjs`, __DOC_TOK EN_5828__, `output.mjs`, `index.mjs`, `offline.test.mjs`, `cli.test.mjs` |
| F3-A fixture evidence adaptation | `scripts/framework-assurance/execution-evidence.mjs`, `execution-evidence.test.mjs`, `fixtures/framework-assurance/execution-evidence/` |
| F3-B admission evidence projection | `packages/contracts/src/framework-assurance.ts`, `packages/daemon/src/features/runs/assurance-evidence.ts`, `packages/api-client/src/endpoints/runs.ts`, `scripts/framework-assurance/execution-evidence.mjs` |
| F3-B Controlled Regression | `packages/daemon/test/assurance-evidence-api.test.mjs`, `assurance-evidence-isolation.test.mjs`, `assurance-evidence-budget.test.ts`, `packages/api-client/test/harness-diagnostics.test.mjs` |
| F4-01 Read-only diagnostic report | `scripts/framework-assurance/diagnostics.mjs`, `diagnostics.test.mjs`; combine existing `LingDaemonClient.getWorkUnitHarnessDiagnostics` with `readHarnessDiagnosticsReportFromClient` |
| This round of real package consumption and return | `scripts/framework-assurance/sdk-consumer.mjs`, `sdk-consumer.test.mjs`, `fixtures/framework-assurance/sdk-consumer/` |
| Freeze calibration input | `fixtures/framework-assurance/suites/framework-v6.json` and cases/controls references; historical v3/v4/v5 results are not overwritten |

Existing business compatible designs are owned by mainline documents such as `docs/design/platform/business-data-api-compatibility.md`, `business-data-api-compatibility-cutover.md`, `business-compatibility-boundary-hardening.md`. This program does not replace their migration and exit gates.

## 11. Reading order

1. This article identifies scope, established base, and cross-session division of labor.
2. [Detailed Design](ling-framework-complementary-detailed-design.md) Define data, evidence, error handling and acceptance matrix.
3. [Implementation plan](plans/ling-framework-complementary-implementation-plan.md) determines the work package, dependencies, submission sequence and stopping conditions.

Related existing designs: [Ling Framework](ling-framework.md), [Multi-Agent App Detailed Design](../agents/multi-agent-app-detailed-design.md), [State Machines And Recovery](state-machine-recovery.md), [Internal Registry And Plugin SDK](internal-registry-plugin-sdk.md).
