# Ling framework enhancement implementation plan

Status: F1/F2 merged in PR #653 (`47afcc47`); F3-A/F4-01, F3-B admission evidence, F3-02 review-only preflight, and Host readiness entered main at `edb820f0` (PR #690), with `main@5dc138493` including the later CI merge; F5-01 contract preflight, F5-02 Host observation and F5-03 admission planning are on the integration baseline; ordinary-graph F5 execution is implemented on `codex/automations-p2-completion` and tracked in [PR #732](https://github.com/ling-stack-org/ling-stack/pull/732); F3-B real trial remains blocked and installed/live acceptance remains separate
Owner: Ling framework maintainers; one integration owner per implementation batch
Last verified: 2026-11-17
Document type: implementation plan / acceptance checklist
Canonical replacement: none; retain while material work remains unfinished
Code and test anchors: sections 7 and 9; live evidence is read-only, Host readiness is review-only, and no real task or GUI acceptance is claimed

Design basis: [Overall design](../ling-framework-complementary-design.md), [Detailed design](../ling-framework-complementary-detailed-design.md).

## 1. Deliver conclusion

According to "Offline evaluation and reporting + SDK independent consumption", implement it first, and then proceed to actual execution and diagnosis. Don't wait for another session to complete all future functions, and don't preemptively change the safe concurrency, isolated execution, merge, and recovery files it is holding.

After the user confirmed the start, F1/F2 has been implemented in the independent workspace and merged into the mainline, and the merge commit is `47afcc47b9063cd7a402a81cf1088caa695f3638`. F3-A/F4-01, F3-B admission proof prefix, F3-02, and Host readiness have entered `main@edb820f0`, containing merged increments of #676, #685, #684, #688, #689, and #690; the current delivery branch has been integrated into `origin/main@27a9ccb23`, containing subsequent mainline updates. By default, paid model requests are not generated, production daemons are not started, shared databases are not modified, and real F3-B pilots are not opened. See Section 9 for actual evidence.

| Milestone | Content | Current Status | Entry Conditions |
| --- | --- | --- | --- |
| F0 | Three design and implementation documents | Written; document inspection passed | No code execution dependencies |
| F1 | Fixed calibration tasks, pre-check, forward and reverse calibration, offline reporting | Implemented; 47 offline/CLI tests and actual calibration passed | Does not constitute acceptance of real code tasks |
| F2 | Real package audit, out-of-repository consumer, support matrix | Implemented; 17 boundary tests and the repaired real four-pack consumption passed | macOS arm64 local and Linux x64 hosting have 19 groups of runtimes and two type grids respectively; Windows SDK has not been verified |
| F3-A | Run evidence adaptation and fixture regression | Fixture adaptation and read-only Host source adaptation have been implemented; it still does not mean that the real evaluation has been passed | F1 format is stable and the source interface can be verified |
| F3-B | Pre-positioning of access evidence, normal run real pilot and subsequent concurrent comparison | Pre-positioning of access evidence has been achieved; real pilot is still BLOCKED | Corresponding security/isolation/recovery acceptance, trustworthy verification, pilot budget |
| F4 | Read-only consumption of existing evaluation diagnostics | F4-01 Paginated reports have been implemented; the producer has not been changed | F1 reports are stable and existing diagnostic contracts are available |
| F5 | Node rerun contract, observation and submission | F5-01/02/03 retains read-only frontend; R1/R2 has implemented atomic submission of ordinary materialized graphs, subsequent workflow, downstream failure, successful product reuse and existing Host scheduling; the target branch is further connected to durable intent/approval/target, capacity admission, one-time dispatch, exact-fence stop, Pi recovery and unknown-outcome are retained, and the local script Provider link and two-process restart return pass | Code delivery of `codex/automations-p2-completion` is documented by PR #732; real Provider/Runner stop confirmation, A17/A18, platform and release acceptance are completed separately, template compilation, participant/intent authority, delegated/safety/isolation profiles fail closed |

## 2. Isolation and division of labor before starting work

### 2.1 Implementation Baseline

This batch has been verified and fetched `origin/main`, a dedicated managed worktree was created from `d7227c83af77daf237e85845961cb54511d681f8`, and the old HEAD of the original directory was not used. Only three documents and indexes are optionally brought in; the original six WIPs remain in the original directory. The following steps still apply to subsequent batches, and the startup snapshot is not regarded as the permanent mainline.

1. Recheck merge status with mainline code. The two commits in the overall design are snapshots of this review and are not automatic and effective baselines for future construction.
2. First check the existing attached worktree and reuse a clean implementation workspace that is suitable and conflict-free; if there is no suitable workspace, create a dedicated worktree / `codex/ling-framework-assurance` branch.
3. Based on the verified merged `main`, not based on this older `codex/retry-report-supersession`, nor based on the in-transit branch of another session.
4. Selectively bring the three documents and index entries into the implementation baseline. Do not copy the current directory as a whole, and do not bring in WIP that is not related to this task.
5. Save file status, key lock file summary and tool chain information when starting work. It is retained when modifications by others are detected. Changes that cannot be separated are isolated first and are not reset, cleaned or overwritten.

There are six original modifications in this document workspace: `docs/architecture.md`, `contracts-api-client.md`, `desktop-shell.md`, `internal-registry-plugin-sdk.md`, `platform-architecture.md`, `web-modularization.md`, and the last five are located in `docs/design/`. They are not included in the first batch of writing in this plan.

### 2.2 Run resource list

| Resources | Implementation Constraints | Verification Methods |
| --- | --- | --- |
| Source code and dist | Only use the implementation workspace to record build input and actual products | Pre- and post-build summaries and product audits |
| User state root | Set up isolation `LING_STACK_HOME` for tests that need to be run | Verify the actual runtime path, don't just set a variable and assume isolation |
| workspace cwd | Points to the temporary/dedicated workspace owned by the tool | Confirm that `.ling-stack`, SQLite, artifacts, and logs have not fallen into the original workspace |
| Services and ports | F1/F2 does not start daemon; use independent ports later | Verify occupancy before starting, do not stop/restart other session processes |
| Git | Do not prune worktree, do not delete shared references, do not operate other people's branches | Accurate file diff and branch identity |
| System resources | The initial heavy-duty build parallelism is 1; lightweight pure function tests can be parallelized | Confirm whether another session is in heavy-duty building before running to avoid full resources |
| Provider | The first batch of zero calls; subsequent only explicit budget pilots | Request ledger and unknown usage stop rules |
| Temporary directory | Tool creation, identification ownership, limited to this output | Verify realpath before cleaning; do not clean public cache and other workspaces |

Different worktrees still share CPU, memory, disk, and Git references, and absolutely zero impact cannot be promised. The above list is to reduce interference at the code and operating data layers; this time it does not detect all existing listening ports or prove that the entire machine is completely isolated.

### 2.3 Documentation Responsibilities

| Implementation role | Writable range | Cannot be changed easily |
| --- | --- | --- |
| Evaluation implementer | `scripts/framework-assurance/`'s manifest, preflight, evidence, report and corresponding tests; `fixtures/framework-assurance/`'s suites/cases/controls | Ordinary scheduling, approval, storage migration, Provider selection |
| SDK implementer | `sdk-consumer.mjs` and corresponding tests, `fixtures/framework-assurance/sdk-consumer/` | Install dependencies to the root, modify API semantics, and unify manifest types |
| Integration Lead | New CLI `index.mjs`, root script/CI routing, shared fixture index, triplicate designs and design index | Large undefined public contract changes |
| Concurrent implementation session | Safe concurrency, worktree execution/merging/application, cancellation and recovery | This plan does not take over its in-transit files |

Allows evaluation to run in parallel with two independent write sets of the SDK. If you need to modify the public package configuration or interface, first reduce the write set and hand it over to one person in charge. Do not allow two implementers to edit the shared entry or lock file at the same time.

In this batch, the integration leader additionally modified the `files` allowlist of four packages of `package.json` to fix the missing declarations found in real packaging; no modifications were made to the export/API semantics, dependencies or lock files. The root command, independent assurance CI lane and strict summary gate have been connected, and the original Draft/full-ci selection rules remain unchanged.

## 3. F1 Work Package

### F1-01 Fixed tasks and formats

- **Input**: Core grader, task source and detailed design section 3 verified.
- **Changes**: `manifest.mjs`, corresponding tests, suites/cases/controls fixture.
- **Implementation**: Implement the specific commit, task description, trustworthy rules, positive and negative and missing evidence samples of T01/T02/T03. The read-only source code is analyzed as `source_analysis`, and the real regression refers to the actual source; the defect is injected while the patch and instructions are saved.
- **Constraints**: Do not change the existing closed rule case, do not execute the code in the fixture, and do not use placeholder summaries to pretend to be frozen tasks. If any slot is not implemented, it must be marked as undelivered. The submission of only the schema cannot be called the task set completion.
- **Acceptance**: A01 to A04; there are negative examples for error schema, duplicate ID, overrun, error summary, out of bounds and link escape.
- **Dependencies**: The implementation baseline and catalog responsibilities have been confirmed and do not rely on real concurrent execution.

### F1-02 Offline pre-check and forward and reverse calibration

- **Input**: F1-01, existing Core pure function grader from the same baseline; currently narrow-loaded via native TS, no full Core build required.
- **Change**: `preflight.mjs`, corresponding test; access to `index.mjs` by the integration manager.
- **Implementation**: read-only preflight, fixed positive and negative control, lack of evidence processing and stable exit code. Parse the same byte that passes the digest check to prevent re-reading from mixing in changes.
- **Constraints**: No Provider, normal Run, user Store, real task command. Reuse grader without duplicating assertion implementation.
- **Acceptance**: A03 to A05; correct control passed, incorrect control failed, or lack of evidence failed; zero distribution was confirmed through side effect boundary testing.
- **Dependencies**: F1-01 format is stable. The three slots can be calibrated one by one, but the milestones require all coverage.

### F1-03 Observation files and comparison reports

- **Input**: Detailed design section 6, F1-02 calibration results and fixed report sample.
- **Change**: `evidence.mjs`'s private format, `report.mjs`, corresponding test; JSON/Markdown output is generated in the temporary directory.
- **Implementation**: Separate execution status and objective judgment, distinguish evidence types, calculate explicit denominator, comparability, known cost subtotal and unknown items.
- **Constraints**: Do not add a database, do not establish a background service, and do not count the number of calibrations into the actual task success rate. The results of two sets of incomparable results can only be juxtaposed, and no efficiency improvement conclusion is output.
- **Acceptance**: A06; zero denominator, failed/not started, not supported, unknown currency/amount, repeated invocation, different rules/platforms and other boundaries; JSON and Markdown results are consistent and desensitized.
- **Dependencies**: F1-01; can be developed in parallel with the second half of F1-02, and integration acceptance is after F1-02.**F1 completion definition**: All three specific tasks are frozen, the offline forward and reverse calibration is passed, the report can be reviewed, and there is test evidence for the side effects of zero model and zero user running status. Documents or data structures alone are not complete.

The "task" here specifically refers to the calibration task: T01 source code analysis, T02/T03 clear fault injection. F1 does not execute the candidate code after injection; code behavior acceptance such as failure before real repair/pass after repair is still included in F3 and cannot be replaced by correct control JSON.

## 4. F2 Work Package

### F2-01 Producer audit and installation outside the repository

- **Input**: Four packages of actual manifests and exports, actual dependency closures, independent build directories and fixed toolchains.
- **Changes**: The build/archive/isolation part of `sdk-consumer.mjs`, corresponding tests, and consumer basic template.
- **Implementation**: The same baseline build, real `pnpm pack`, audit the exports, declarations, JS, JSON and dependencies in the tarball; install the local tarball once outside the repository, prohibit life cycle scripts and network fallback.
- **Constraint**: localization is part of the current closure, not just three entry packages. Patching archive content or linking source code in the consumer is prohibited. When producer problems are discovered, minimal package configuration fixes are submitted, without API reconstruction.
- **Acceptance**: A07/A08; all parsing falls in the consumer temporary directory; the digests before and after the lock file are the same; there is evidence of failure in archiving missing files/missing dependencies.
- **Dependencies**: Does not depend on F1, nor on another session's concurrent implementation; requires independent construction of resources.

### F2-02 Public Consumption Test and Matrix

- **Input**: The real product of F2-01; existing manifest, registry, transport and each inlet contract.
- **Changes**: consumer runtime and type testing, NodeNext / Bundler configuration, result matrix part of `sdk-consumer.mjs`.
- **Implementation**: Public import and deep import counterexamples, type required items positive and negative examples, two sets of manifest verification boundaries, registry, HTTP/cause/abort/no-retry, token routing and original traffic entry test.
- **Constraints**: The web decoder cannot be used as api-client public function, and there is no promise of automatic reconnection or unification of HTTP errors. Fake Runner only proves the interface under test and cannot replace the execution/resumption of the real Runner.
- **Acceptance**: A09 to A11; each box records the actual tool chain, platform and tarball SHA. Untested platforms are clearly untested. Consumer and in-repository tests are reported separately.
- **Dependency**: F2-01; when reusing the F1 report format, it is concatenated by the integration leader and does not block its independent JSON result output.**F2 Complete Definition**: At least one actually running ESM NodeNext grid passes, the Bundler type grid is recorded separately, and the dependency closures and positive and negative behaviors of each package can be reviewed. Cross-platform support is only declared for the actual passed formats, and Windows/Linux acceptance is not fictitious.

## 5. F3 / F4 follow-up work package

### F3-01 Execute evidence adaptation, the fixture range is completed

- **Input**: F1 frozen format, mainline merged Run/Attempt/WorkUnit and archived interfaces.
- **Change**: Added `execution-evidence.mjs` and fixture tests to this project; additional single owner and narrow scope differences for necessary internal read interfaces.
- **Implementation**: Establish a correlation from a normal source Run to a trusted validation result to an existing evaluation. Not responsible for general task dispatch or Provider.
- **Acceptance**: A12; Brother Run, old Attempt, snapshot changes, missing artifacts, error byte summary, claim loss, report retry and do not rerun the task.
- **Stop condition**: When the interface only exists in another session WIP, or the private table needs to be directly changed/migrated to access, stop the real wiring, retain the fixture and propose specific interface differences.
- **Results of this batch**: `execution-evidence.mjs` provides independent trusted binding, lineage/snapshot/artifact/claim checksum `fixture_replay` observation adaptation; `execution-evidence.test.mjs` covers A12 with two JSON fixtures. The real Run/Host archiving interface is still not connected.

### F3-02 Single task serial real experiment collection

- **Input**: F3-01, normal execution entry, trusted validator, and access list.
- **Implementation**: First do T01 read-only tasks, and then only do T02/T03 for write tasks that have isolation acceptance; real tasks, verification and grader record calls and costs respectively. Currently delivered first: `trial-preflight`: It only accepts T01 manifests submitted by trusted bindings, checks suite/task/source/input summary, freezes Provider/model, amount/currency, Provider request, token, tool loop, subagent, grader, in-transit reservation and unknown status stop rules, and checks `LING_STACK_HOME` outside checkout, workspace, output directory, loopback Ports and CPU/memory/disk margins.
- **Acceptance**: A13/A14; the complete chain is not replaced by a synthetic log. Contains one failure/missing evidence and one processing evidence of cancellation of unconfirmed stop, without artificially forcing all tasks to pass.
- **Restrictions**: Do not enter daily paid CI by default. Do not run the model until the budget, provider, and request limit are clear. `trial-preflight` only returns `blocked` / `ready-for-review`, always `executionAuthorized=false`, and does not start Provider, model, daemon, Store or real task; resources and ports must still be rechecked before they are actually started.**F3-02 Pre-delivery status (2026-11-12)**: `scripts/framework-assurance/trial-preflight.mjs`, `fixtures/framework-assurance/trials/t01-review.json` and `trial-preflight.test.ts` are implemented. Tests cover freeze digest drift, trusted manifest paths and byte bindings, symlinks, non-empty directories, directory root symlink escapes, error `LING_STACK_HOME`, port conflicts, insufficient resources, resource roots in checkout, implicit providers and execution authorization fields; new tests `9/9`, full set of assurance (including new TypeScript Test) `107/107`, `tsc -p scripts/ci/tsconfig.test.json --noEmit` passed. This state only closes the offline front notch for F3-02 and does not close A13/A14 or F3-B real pilot access.

### F3-B-01 Host readiness review gate

- **Input**: Captured `FrameworkAssuranceEvidenceResponse`, does not accept task input, claim token, resume handle, artifact body, or evaluation grade.
- **Implementation**: Added `host-readiness.mjs` and `host-readiness` CLI. The parser enforces the five fields of lifecycle, completion, budget, isolation and admission; the evaluator checks lifecycle Attempt one by one (old recovery Attempt allows `lost`), current Attempt/runtime/fence/generation, consistency of request Run and projection Run, root Run ownership of all completion/budget root, drain/settle/reusable, terminal claim, effect confirmation, complete and confirmed Isolation round of `applied`, isolation profile/binding, existence and validity of independent admission safety plan, Tool Broker `enforce` and budget blocker. The two budget dimensions of aggregate and token/cost are inconsistent, unknown usage, unconfirmed cancellation, or non-current fence are all fail-closed.
- **Output**: Only generate JSON/Markdown review report of `ready-for-trial-review` or `blocked`; `executionAuthorized` is always `false`. `collectHostReadiness()` only does one client read and does not trigger recovery, cancellation, retry, Store initialization or dispatch.
- **Acceptance**: Synthetic Host shape overwrites the old Attempt. The current Attempt is successful after the old Attempt is lost, five fields are missing, lineage drifts, budget dimensions are inconsistent, request Run is inconsistent, missing or not applied isolation round, non-final Attempt, mixed root Run, invalid admission safety plan, cancel unconfirmed and CLI output; before and after merging, closing regression `20/20`, framework-assurance full set `127/127`, `corepack pnpm typecheck:ci-tests` and format checks passed.
- **Evidence Boundaries**: PR #690 has been merged into `main@edb820f0`; fixtures are still synthetic inputs to the parser and review gate, not real providers, models, production daemons, cross-platform packaged, or paid pilot acceptance; F3-B continues to remain `BLOCKED`.

### F3-03 Concurrent comparison and acceptance of writing results

- **Input**: F3-02, the merged and accepted evidence of the corresponding ability from another session.
- **Implementation**: First read-only/product-type tasks, and then add isolated write tasks according to permissions. Fixed comparison input, recording task correctness, time consumption, cost and conflict/cancellation status respectively.
- **Acceptance**: A15; Writing tasks must verify true isolated worktree, result capture, deterministic convergence, approval application, as well as restart, cancellation, conflict and authorization failure.
- **Limitations**: You cannot run concurrent code just because the P1 component test passes; you are not required to wait for the completion of unrelated templates/UI/complete map routes.

### F4-01 Consumption of read-only reports that have been diagnosed

- **Input**: F1 reports, existing diagnostic endpoints and clients, no dependencies on F5.
- **Change**: This plan only reads the adaptation script and corresponding tests. In the first round, the diagnostic producer will not be changed, and no UI or endpoint will be created.
- **Implementation**: Correctly handle cold workspaces, missing run/lineage, paging and time stamps, and associate reports with the same identity.
- **Acceptance**: A16; Reading cannot create Store, trigger supervisor / reconcile / retry / dispatch; no sensitive fields are leaked.
- **Results of this batch**: `diagnostics.mjs` is combined with the real `LingDaemonClient.getWorkUnitHarnessDiagnostics` by `readHarnessDiagnosticsReportFromClient`, and then consumed page by page and retains the page level `observedAt`, cursor and checkpoint, outputs the workspace hash and associates the F3 observation of the same Run/WorkUnit; the cold workspace and broken link status are converted to desensitized reporting status. The underlying callbacks are retained as pure test boundaries; no daemons, stores, API endpoints, or UI have been changed.

### F5-01 A17 node rerun contract pre-check

- **Input**: Frozen `NodeRerunIntentV1` and Host-read `NodeRerunObservedSourceV1`; both describe only existing immutable identity, digest, and state facts.
- **Implementation**: Strictly reject unknown fields, non-SHA-256 digests, duplicate dependencies, and accessor input in `packages/contracts/src/node-rerun.ts`; `evaluateNodeRerunAdmission()` fail-closed checks whether the source Run/Attempt is ended, whether the stop is confirmed, whether the lease/fence/effect is closed, whether external side effects are replayable, whether the dependency closure is complete, whether the policy has drifted, and whether the permissions are valid.
- **Authorization boundary**: The legal result is only `eligible_for_host_admission`, which is not equal to the execution permission; the fixed `executionAuthorized: false` is returned, and the next step must be verified by the Host and generate a new execution identity, fence and approval.
- **Regression**: `packages/contracts/test/node-rerun.test.ts` covers legal prefixes, active execution, unknown/non-idempotent effects, missing dependencies, identity drift, unknown fields, invalid digests and accessor not executing; `typecheck:ci` and `test:ci` of Contracts have been included in TypeScript tests.
- **Restrictions**: No API, UI, database columns, Run/Attempt status, approval actions, Store writing, Provider/model calls or real Daemon wiring are added; execution is accessed by the R1/R2 submission layer mentioned later, and the contract evaluation itself is still not authorized for execution.

### F5-02 Host-backed node rerun observation

- **Input**: persisted `RunStore`, current `ActiveRunRegistry`, frozen `NodeRerunIntentV1`, and observation time; caller-supplemented Run, Attempt, artifact, or policy facts are not accepted.
- **Implementation**: `packages/daemon/src/features/runs/node-rerun-observation.ts` Verify lineage along Run/WorkUnit/Attempt/WorkflowStep/Workflow within a SQLite `readSnapshot()`; recalculate complete graph/node digest, check graph is consistent with materialization step/DAG; verify source and upstream artifact owner, SHA-256, dependency closure, stop evidence, lease, semaphore, terminal fence audit, Host effect blocker, and current policy.
- **Authorization Boundary**: Fail-closed when the source snapshot and intent pins are not completely consistent, the fact is missing, or the parsing fails, and the contract evaluator is not called; `evaluateNodeRerunAdmission()` is called only for legal observation. Regardless of the result, `executionAuthorized=false`, the observer does not create or update Run, Attempt, lease, fence, approval, artifact, call Provider or trigger recovery/dispatch.
- **Regressions**: Five TypeScript regressions for `packages/daemon/test/node-rerun-observation.test.ts` covering full SQLite observations and zero writes, missing Run/Attempt, graph/materialized dependency drift, source/dependency artifact missing or no summary, current policy drift; Daemon production type checking, test type checking and build passed.
- **Limitations**: F5-02 itself does not create API/UI caller, Host new Attempt/fence/approval or actual execution; F5-03 read-only admission endpoint still does not write to Store, does not create target objects, and does not start Provider. The execution of ordinary materialized graphs is accessed by R1/R2 described later; advanced profile and real external Provider/platform acceptance are not yet open.

### F5-03 Host admission plan wiring

- **Input**: `POST /runs/:runId/node-rerun/admission?cwd=...` Accepts strict `NodeRerunIntentV1`; the Store must have been initialized by the Host, the entry does not create the Store for the cold workspace or trigger recovery.
- **Implementation**: `packages/daemon/src/features/runs/node-rerun-admission.ts` verifies that the URL Run is consistent with the intent source, calls the F5-02 observer, and generates a deterministic `NodeRerunHostAdmissionPlanV1` on `eligible_for_host_admission`. Plan binding `intentId`, idempotent key, source snapshot digest and current policy fingerprint; target WorkUnit, Run, Attempt, fence are all marked as Host-owned mint, approval is marked as fresh current policy, graph mutation is none, and Provider dispatch is disabled.
- **Impotence and life cycle**: The same intent, source snapshot and current policy return the same plan; changes in idempotent keys will produce different plans, and source snapshot or policy drift will fail-closed. The plan carries `revalidateBeforeWrite: true`, and actual submission in the future must verify these preconditions again within the same Host write transaction.
- **Authorization Boundary**: The response only returns admission and plan, `executionAuthorized` is always `false`; this batch does not create Run/WorkUnit/Attempt, fence, approval or artifact, does not modify DAG, does not call Provider, and does not trigger downstream invalidation, cancellation or restart.
- **Regression**: Contracts covers deterministic plans, idempotent key changes, and blocked admission; Daemon covers plan zero writes, source snapshot drift, HTTP repeated submissions, and route parser; API client covers encoded Run scope and POST body.
- **LIMITATION**: Host admission plan does not enforce submission of credentials. The actual submission of ordinary materialized graphs is consumed by R1/R2 and re-verified; the remote CI, real provider and cross-platform acceptance are recorded separately.

### R1/R2 perform wiring

`POST /runs/:id/node-rerun/submit?cwd=...` receives `{intent,planFingerprint}`, in a
Redo the F5 observation within the Host writer transaction to check the reviewed plan, final and quiescent source workflow,
Complete dependencies with product pin, stop/lease/fence/effect and current permissions. The transaction only creates one successor
Workflow and step mapping; the specified node and downstream are requeued, and the remaining successful results remain immutable artifacts.
The original workflow permanently exits scheduling, repeated requests return the same submission, and change requests and source drift are rejected.

Ordinary workflow orchestrator creates new Run/WorkUnit/Attempt, current policy approval and fence;
TaskSupervisor persists the recovery of subsequent schedules and reviews reuse evidence before execution. unknown/unresolved effects, and
Any external effects that have occurred on the affected node will block replay. Template compilation, required participant/intent authority,
Delegated requirement, execution plan and safety/isolation profile currently fail closed.
Local regression includes atomic A→B→C/independent D, duplication/drift/side effects, SQLite reopen and real HTTP/Pi/Host
The script provider runs. See [Agent Execution Capabilities](../../agents/agent-execution-capabilities.md#selective-rerun) for the complete contract.

### F3-B Admission Checklist

The Host readiness review gate only turns captured projected five-domain integrity and cross-domain consistency into repeatable checks; it does not upgrade synthetic fixtures or local reports to real Host/Provider acceptance. The following real pilot projects still need to obtain evidence one by one.

- [x] The corresponding source code has entered the verified implementation baseline, not just in WIP or unmerged PR.
- [ ] Host permissions and capabilities classification, admission and execution generation constraints have acceptance evidence.
- [ ] The real isolated execution profile required for the candidate code/test has been accepted; it cannot be executed in any shell on the host.
- [ ] Evidence identity, artifact archiving and restoration for normal runs and evaluations have been returned via fixtures.
- [ ] Confirm that stop, cancel, restart, and authorization invalidation are applicable to this execution type.
- [ ] Concurrent write tasks additionally apply acceptance through isolation worktree, result merging, conflicts and approval.
- [ ] Provider, total amount/currency, all sub-calls and tool loops, grader, in-transit reservation and over-limit stop are clear.
- [ ] This time the data directory, port, and output location are isolated from another session, and there is room for key resources.

If any of the items is not satisfied, only the affected real execution phase is blocked, and F1/F2 can continue. F5-01/F5-02/F5-03 currently only provides contract, Host read-only observation, and non-writeable admission plan prerequisites. These prerequisites themselves are not authorized for execution; for ordinary graph submission capabilities and their limitations, see R1/R2.

The read-only access audit on 2026-11-09 is based on the old mainline snapshot, and the conclusion is `F3-B BLOCKED`; the incremental audit on 2026-11-10 confirms that the access evidence pre-positioning has been implemented; the merged baseline review on 2026-11-12 confirms that #690 has entered `main@edb820f0`, and the current mainline is `main@878e422a`, Host readiness review gate is in place but the real pilot is still `F3-B BLOCKED`. For complete evidence and the sequence of eight verifications and unblockings, see [2026-11-12 Merged Baseline Audit](../../../testing/f3b-admission-audit-2026-11-12.md). For historical records, see [2026-11-10 Access Audit Increment](../../../testing/f3b-admission-audit-2026-11-10.md) and [2026-11-09 Access Audit](../../../testing/f3b-admission-audit-2026-11-09.md).

## 6. PR and integration sequence

The following is a recommended minimum reviewable batch and does not imply that a PR has been created. Create, merge, and publish still record status separately.

| Batch | Contents | Must come | Do not mix |
| --- | --- | --- | --- |
| contract gate | three documents and index | document check, boundary description | re-modification of the original six WIPs |
| evidence integration | F1-01 Fixed tasks/parsing | True source or explicit injection, path and summary negative examples | Real model execution |
| canonical projection | F1-02 offline calibration | Positive/negative and missing-evidence results; proof of zero side effects | New grader or scheduling engine |
| shared rendering | F1-03 report | Comparability, denominator, unknown items, and redaction tests | Database or dashboard |
| S1 | F2-01 real packaging and isolation | Archive/dependency audit, out-of-repository parsing, and lock digest | Public API unification |
| S2 | F2-02 consumption matrix | Type/runtime positive and negative examples, plus per-cell artifact summaries | Claim of real Runner acceptance |
| B1 | F3-A evidence adaptation (fixture scope completed) | source/snapshot/restore/idempotent counterexample | concurrent implementation session in-flight fix |
| B2 | F3-B real pilot | access, calling ledger, real evidence chain | default paid CI |
| O1 | F4 read-only diagnosis (F4-01 complete) | cold workspace, permissions, zero execution side effects | node rerun |
| R1 | F5-02 Host read-only observation | Single snapshot lineage, graph/artifact/dependency and current policy review, missing fact fail-closed | New Attempt/fence, approval, Provider execution |

```text
F0 -> implementation baseline -> evidence integration -> canonical projection -> shared rendering -----> B1 -> B2
                     \-> shared rendering draft       ^
       implementation baseline -> S1 -> S2             |
       Merge/acceptance of capabilities from concurrent sessions --------+
                        shared rendering -> O1

F5-01/02/03 -> R1/R2: local implementation of ordinary materialized-graph submission/successor/recovery; advanced profiles and external acceptance retain independent gates
```

The two parallel implementers submit clear file lists and test results, and the integration leader checks the final actual consumed commits/fixtures/tarballs, rather than summarizing "all passes" based on just one pass each. Shared CLI, CI and documentation integrated by a single person.

## 7. Verification commands and evidence levels

### 7.1 Documentation check

The following command is run in the root directory of the repository without calling the model or building the application:

```bash
node scripts/check-markdown-links.mjs
node scripts/check-public-repo-safety.mjs
git diff --check
```

Also check for whitespace, code fences, and local links in newly added untracked files; `git diff --check` cannot alone prove that the content of a new file is qualified. The original six WIPs were checked with the before and after summaries. This plan is only checked and not rewritten.

### 7.2 Inspection and use of new tools

The following entry already exists and is run in the root directory of the independent implementation checkout:

```bash
node --test scripts/framework-assurance/*.test.mjs scripts/framework-assurance/*.test.ts
corepack pnpm typecheck:ci-tests
node scripts/framework-assurance/index.mjs preflight
node scripts/framework-assurance/index.mjs host-readiness --input fixtures/framework-assurance/execution-evidence/host-ready-shape.json
corepack pnpm assurance:offline
corepack pnpm assurance:sdk
```

`preflight` and `host-readiness` are read-only; `host-readiness` only generates review report and cannot grant execution permission; `assurance:offline` is `calibrate`, output `calibrate.json`, `observations.json`, `report.json`, `report.md` to the new external temporary directory. `assurance:sdk` Build/package the trusted producer, run consumption tests outside the fixed repository, and do not start the daemon. All commands default to zero model calls.

The command stdout is JSON, including the local outputDir and file location for easy local opening; these private absolute paths do not write public report content. Use the observed file path returned by the CLI when rereading or comparing:

```bash
node scripts/framework-assurance/index.mjs report --input /outside/observations.json
node scripts/framework-assurance/index.mjs report --input /outside/a.json --compare /outside/b.json --variable model
```

Example `/outside/` is the output location holder, not the actual generation location. Each command can specify `--output` outside of checkout; the directory is prohibited from falling into the running data or dependency root. Existing files with different content will not be overwritten. The exit code `0/1/2` indicates command success, calibration/consumption acceptance failure, and input/environment error; fail or incomparable in the report does not mean command failure.

### 7.3 Existing SDK return entry

The following is the existing script interface of the mainline; see Section 9 for the running record. It cannot be inferred that the command has been passed just based on the existence of the command:

```bash
node scripts/ci/run-packages.mjs --task=build:ci --packages='["@ling-stack/plugin-sdk","@ling-stack/contracts","@ling-stack/api-client"]' --closure=true
node scripts/ci/run-packages.mjs --task=typecheck:ci --packages='["@ling-stack/plugin-sdk","@ling-stack/contracts","@ling-stack/api-client"]'
node scripts/ci/run-packages.mjs --task=test:ci --packages='["@ling-stack/plugin-sdk","@ling-stack/contracts","@ling-stack/api-client"]'
```

`test:ci` does not build itself; it must consume the dist of the same baseline as the first step. The build closure of the first three packages includes localization. They are in-barrel regressions, not alternative evidence of out-of-barrel tarball consumers.

### 7.4 Existing regression after access

When evidence adaptation involves Core/Daemon, prepare the same baseline build according to its actual script, and then run related tests in a minimized manner. Verified entrances include:

```bash
corepack pnpm --filter @ling-stack/core build
corepack pnpm --filter @ling-stack/daemon build
corepack pnpm --filter @ling-stack/daemon exec node --test --test-concurrency=1 test/run-evaluation-scheduler.test.mjs test/run-evaluation-storage-projection.test.mjs test/run-evaluation-task-worker-composition.test.mjs test/harness-diagnostics-api.test.mjs
```

First check the script and test isolation conditions of the target baseline and narrow the set by affected modules if necessary. Don't mechanically perform all application tests while only editing documents or changing report formats.

### 7.5 CI gradual access

This branch has been connected to `framework-assurance` in `.github/workflows/ci.yml`; the current PR #653's `framework-assurance`, SDK consumer, complete Core/Daemon, platform contract and quality summary have all been passed in CI run 42401958832. See Section 9 for operation and product positioning.

- The complete non-document file is run in Ubuntu / Node `22.22.1` / pnpm `10.0.0`; Draft preview and pure document scope continue to be deferred or excluded according to existing rules, without pretending to be complete verification.
- Complete history of installing locked dependencies after checkout, running new tool regression, offline `calibrate` and real `sdk-consumer`, without using secrets or Provider.
- Consumers serially rebuild the four packs and real packs by themselves and install them offline outside the repository, without downloading/reusing `ci-dist`; if there is a lack of preset tool chain, it will be directly reported as blocked, and there will be no temporary upgrade or network fallback.
- The output is limited to the directory owned by this task under `RUNNER_TEMP`; upload JSON/Markdown reports and direct command logs, artifact `ci-framework-assurance` is retained for 7 days, and consumer/toolchain/archive tree is not uploaded.
- `quality` explicitly requires `ASSURANCE=success`; failures, cancellations, empty results, and unexpected skips are rejected, and the associated contract has been verified locally. First managed Linux assurance/SDK pass passed; standalone Windows installer results do not expand into Windows SDK consumption claims.
- The existing reliability baseline thresholds, paid regressions, or business execution entrances will not be changed; F3-B is still a separately authorized manual pilot.

## 8. Risks and stopping conditions

| Discovery | Immediate Action | Continuable Range |
| --- | --- | --- |
| Need to overwrite another session file or shared DB | Stop the change, list minimum interface requirements, redefine the owner | Offline fixture/consumer |
| The original WIP or root lock was accidentally changed | Locate the changes in this task, only restore the mistaken changes that can be separated from this task, and do not overwrite the new changes of others | Unaffected documents and investigations |
| Product source does not match | Void the production result and rebuild from fixed source code | Pure format test |
| Real operation lacks isolation/trust rules | Record blocked, not on host fallback | F1/F2 and F3 fixtures |
| The cost is unknown, the budget exceeds the limit, or the stop cannot be confirmed | Stop distribution, record requests in progress, and do not automatically retry | Report of archived results |
| Diagnostic reading triggers execution or leaks fields | Deactivate the new consumption entrance and repair it according to the original contract | Report without diagnosis |
| Only mock/single platform evidence | Keep the corresponding tags and do not expand the capability statement | The corresponding scope will continue to be supplemented and accepted |

Just disable the new entry when rolling back the first batch of scripts, and there is no need to roll back the migration; keep the archived artifacts for review. If there is a plan that must be migrated in the future, data protection, recovery and owner review will be done separately and cannot be automatically approved by this plan.

## 9. Delivery records and completion determination

Each batch of implementations updates the affected parts of the three documents in the same task, recording at least the following statuses, and merging them without a "complete" sentence:

| Status | Evidence Required |
| --- | --- |
| Code implemented | Exact commit / file scope, remaining items |
| Test passed | Actual commands, baseline, input/product summary, results |
| Operation accepted | Level, platform, permissions and budget boundaries of fixture / live |
| PR created | Actual PR and review status |
| Merged | Merged commit, not replaced by approval or CI pass |
| Enabled/Released | Actual environment and version; if not released, it is clearly not released |

F1/F2, F3-A fixture adaptation, F4-01 read-only report, F3-B admission evidence prefix, and F5-01/F5-02/F5-03 prefix are layered deliveries; they are not equivalent to F3-B real execution or F5 real execution completed. F5 contracts, observations, and admission plans themselves cannot be listed as "support node reruns"; the normal graph execution boundaries and acceptance of R1/R2 are recorded separately.

### Implementation record of this batch (2026-11-02)

The following table shows the local implementation baseline before review; the verification and pending items after review and repair are shown in the "Review and Closing Progress" at the end of the article, which does not serve as the final acceptance before submission.

| Project | Confirmed results |
| --- | --- |
| Scope | New assurance script, freeze fixture, root command, four-package allowlist, zero-model CI/rollup contract and related documentation; no public API semantics, concurrent scheduling/merging/approval/DB changes |
| Baseline | `d7227c83af77daf237e85845961cb54511d681f8`, independent branch `codex/ling-framework-assurance`; commit/PR status recorded separately |
| Actual F1 toolchain | macOS/arm64; currently rechecking Node `22.22.1`, pnpm `10.0.0`; previously Node `24.22.1` was historical local record |
| Actual F2 toolchain | Current same platform/Node/pnpm; npm `11.12.0`, TypeScript `7.0.2`, `@types/node 26.6.5`, `undici-types 8.9.0`; native compiler `@typescript/typescript-darwin-arm64 7.0.2`; historical npm is `11.12.1` |
| Dependency Presets | `pnpm install --offline --ignore-scripts --frozen-lockfile` Only for SDK closures and root tools, 11 packages reuse native offline cache |
| Tool regression before review | `node --test scripts/framework-assurance/*.test.mjs`, 60/60 passed, no skip; F1/CLI 47 items, SDK boundary 13 items; a total of 185/185 passed with related CI/history scan contracts; the results after the following review and repair are recorded separately |
| F1 actual calibration | `calibrate` successful; 3 task / 9 controls, pass/fail/invalid_evidence 3 each; 9 judgments all meet expectations |
| F1 report | requested=9, assessed=6, passed=3; this is the control decision distribution, not the real task success rate; live requested/passed=0 |
| Isolation evidence | CLI regression blocks network, task process and SQLite; user Store/normal Run/Provider are all zero, no test runtime home is created |
| SDK real consumption | `node scripts/framework-assurance/index.mjs sdk-consumer` returns `passed: true` / exit 0; four packages re-serial build, four real packs, one offline offline installation passed |
| SDK runtime | ESM 19/19 group passed; public import/JSON, deep import counterexample, two types of manifest, registry, HTTP/cause/abort/no-retry, token and each flow entry and independent management client |
| SDK types | NodeNext and Bundler each have strict/noEmit/do not skip declaration checks, positive examples, missing `resumeCapabilities` negative examples and parsing audit passed; each parsed 317 files, no source code/workspace fallback |
| SDK existing regression | Section 7.3 All three package typechecks passed; contracts 123/123, plugin-sdk 8/8, api-client 130/130, a total of 261 items; newly built dist using smoke |
| SDK isolation | Self-built consumers are deleted after verification of ownership; desensitized logs, archives and reports are kept outside the repository; the root lock summary remains unchanged. Trusted tool constraints do not equal OS sandbox |
| Document and scope check | The historical local check covered 544 Markdown links and public security scans of 6663 repository files; at that time, the incremental blank check of the workspace passed, but the subsequent complete submission scope check found that the T03 patch blank context and the blank line at the end of the SDK consumer file cannot be claimed based on this. The final blank access control cannot be claimed to have passed; for repair and re-inspection, see the review closing progress |
| Original workspace protection | The SHA-256 before and after the six original WIPs are consistent; the root lock of the workspace implemented is the summary listed in the table below, and it does not overlap with the different lock versions of the original branch |
| CI routing | Accessed `framework-assurance` and `ASSURANCE` Strict summary; Hosted Ubuntu/Node 22 The result is to be confirmed by PR running, local pass does not replace the hosted CI |
| Additional model review | No external model document review has been initiated in this round; documents are synchronized with source code, products and actual local test evidence, and do not claim to have external review conclusions |
| PR / merge / release | PR is subject to actual hosting records; not merged, not released, and no business services started or restarted |

The first real four-package build of smoke passed, but the localization package audit failed: `export_file_missing`, missing `dist/index.d.ts`. The fix is only to declare `files: ["dist"]` in the manifest of four packages, and contracts also include public continuity JSON; no source code is copied to the consumer or the archive is tampered with. Both the first failure report and the final pass report are retained.

Previously, the F1/F2 output directory identifiers of Node 24 were `ling-framework-assurance-ysMTLG` and `ling-framework-assurance-sXd4hC/sdk-consumer-3GdzpW` respectively. Current Node 22 retests are retained in `ling-f1f2-qa.JUc2ot`, with four calibration/report files for `offline` and detailed reports, command logs and archives for `sdk/sdk-consumer-LoUiwi`. The first failure directory ID is `ling-framework-sdk-artifacts-iyPmnt/sdk-consumer-WHMU7n`. These are local temporary evidence locators, not repository paths or long-term hosting commitments; private absolute paths are not written to public reports.

| Input/product of this round | SHA-256 |
| --- | --- |
| Root `pnpm-lock.yaml`, unchanged | `47a8c14c88f8bd07be1f210d5b8e1e56794ddeba7eb5f2a137935a06e1d6191c` |
| F2 actual producer input snapshot | `e73fc817699f46c3a0b7f810383caa3a8ca11effab788847438e3a39e8f860b6` |
| F2 consumer fixture | `056561c7269b980707c1395dfdaac3423307d7e2510f55357dc1d1d72f70ec2a` |
| localization `0.0.0` tarball | `3a8d6ff658c0813e68edfda1ab93c284ef59ddb4bdf0964d7a87a2dc0a47137d` |
| contracts `0.0.0` tarball | `124d6808d105943ce7936b608e972226323ca61b748c15a0de96ee02699e0dab` |
| plugin-sdk `0.0.0` tarball | `32482ba02a7d3c51e9961a9009ca0e17c89cdeb0b182e9fc18de02ab6d28f7fc` |
| api-client `0.0.0` tarball | `51eee9dec881b57329954e4abc48351435441e7b6ad7551f69723a67aa9da47c` |
| F1 `report.json` | `c835a0128768468630a5899b4f002efe09aa122d7e8316f5868cb617a1542c9d` |
| `sdk-consumer.json` saved by F2 CLI | `0049fe586ec0c2d24b8119dd26c4ab262b81bf510d756b8c86e5d5b786b52222` |

HEAD only implements the baseline; the above producer input snapshot contains the uncommitted input that actually participated in the build this time. The report items in the summary table retain the original Node 24 records, and the Node 22 retest reports are saved independently, without reports from different times overwriting each other. macOS does not extend to Windows/Linux, CJS, other Node versions, browsers or real daemon/Runner acceptance; passing F1 control does not prove that the real repair task of T02/T03 has been performed.

### Inspection before the end of this batch

- [x] Three documents have been written, and the design index has been added to the entry.
- [x] Distinguish between existing capabilities, new plans, and future rerun contracts.
- [x] Explicitly own the scope of concurrent sessions and do not modify their in-flight code or plans.
- [x] Positive and negative example verification of F1 task/reference/rule calibration/report/CLI passed.
- [x] F2 passed the real pack, out-of-repository runtime/type check and declaration matrix.
- [x] F3-A fixture evidence adaptation covers lineage, snapshot, artifact, claim, effect and idempotent counterexamples.
- [x] F4-01 Read-only diagnostic reports cover paging, cold workspaces, broken links, timestamps, sensitive fields and zero execution side effects.
- [ ] The final local link, public repository security and complete submission scope blank checks are re-passed before submission; historical checks do not replace final acceptance.
- [x] The original six WIPs in this batch are consistent with the implementation workspace lock documents.
- [x] There are no real tasks, model calls, releases, services, or shared database operations in this batch.

Before entering F3-B, you must still complete the real host evidence source, trusted isolation, budget and recovery access; the real task and paid pilot cannot be automatically started just because F1/F2, F3-A or F4-01 is passed.

### Review the closing progress (2026-11-02)

- Fixed and rechecked: Missing TypeScript first parsing into `toolchain_missing` / `blocked` / exit `2`; task and observation commits, task currency rejects array implicit conversion. The new/extended regression first got three expected failures, and after the repair, all three of the original commands passed. 61/61 total assurance tools under Node `22.22.1` (F1/CLI 47, SDK boundary 14), along with 186/186 related CI/history scan contracts, no skips or cancellations; root lock summary remains unchanged.
- It has been approved by the maintainer and fixed. Interrupt cleanup: the previous real CLI coordination controlled `git` reappeared twice in a row `SIGINT` / `SIGTERM`, with subprocesses and directory residues, and a lack of final report. The repair is limited to the acceptance of CLI, SDK consumer, related regressions and documents; the entry propagation is canceled this time, the own POSIX process group is stopped and waits for shutdown, subsequent commands are not started, lock verification, ownership cleanup and failure reporting are completed, and then exit with `130` / `143`. Module import does not add global signal monitoring and does not change Core/Daemon or other workspaces.
- Interrupted red-green verification: After normalizing the real path of the macOS temporary fixture, the same native command first received three expected failures of pre-cancellation, `SIGINT`, `SIGTERM`, and 3/3 passed after repair. Full tool and associated CI/history scan contract is 189/189 (F1/CLI 47, SDK boundary 17, CI/history 125), no skips or cancellations; true executable regression verifies descendant heartbeat stops, own directory deletion, root lock unchanged, failure report and exit code. The POSIX fixture is explicitly skipped on Windows and is not extended for Windows acceptance.
- The repaired real SDK consumption has been re-run: four serial fresh builds under Node `22.22.1`, four real packs, offline installation outside the repository, ESM runtime 19/19, and NodeNext/Bundler positive and negative examples and parsing audit passed; the two types of formats each parsed 317 files, and the negative examples are all expected required field errors. The producer input snapshot, consumer fixture and root lock maintain the aforementioned summary, and the own consumer has been cleaned up. The detailed report is located at local evidence ID `ling-f1f2-qa.JUc2ot/sdk-revalidated/sdk-consumer-BlfDLS` and reports SHA-256 as `46e2aeb105bca56fdc04a350f557aedca5422658e3283d9c1eac09dce7bc77da`; this is a macOS local consumer acceptance, not a managed Linux or real daemon/Runner acceptance.
- A full commit scope check found two additional required CI whitespace failures. Fixed and deleted the redundant EOF empty lines of SDK consumer and the unnecessary blank context of T03 patch, without changing the additions and deletions injected in the two places. The versions of T03/task and suite are incremented to `2`, and the default index is changed to `framework-v2.json`, which relies on SHA-256 for synchronous updates; the product version remains `0.2.1`. Historical v1 results are retained, v2 calibration, correlation regression, and integration candidate acceptance have not yet been performed, and format fixes are not substituted for behavioral verification.
- The repaired static check passed: the reference summaries of 26 artifacts were consistent; the difference between the T03 patch and the original content was strictly limited to removing the blank context and adjusting the hunk range, and the SDK consumer was strictly only missing one EOF line break; the complete submission range `git diff --check 3cab8088d5bde474e990148f9c93d6c8ee422e9c` passed, and the new index was also checked for byte-level blanks. v2 suite SHA-256 is `7cc9b5d5ca907ded99bf9896cf09388ca1c77844eeb605c2fb55913c0f583899`; these are static checks, not v2 runtime acceptance.
- The two dependency mappings and assurance file selection mappings of the shared pre-gate have been authorized and applied by the maintainer; the runner, allowlist, serial mode and test standards have not been changed. The first re-run has eliminated the missing mapping, but the local lane failed due to missing prerequisites for building products/tools and cannot be recorded as access control. Subsequently, the frozen installation, the declared 17-package CI diagram construction, the Desktop main compilation, and the three plug-in metadata staging were all successful, but the complete Desktop packaging was not performed.
- The diagnosis after completing the preconditions maintains the original file order and the original time limit: 64 Node files were completed 3 times out of 10 plans, all of which were 2429 passed, 0 failed, and 78 skipped; the remaining 7 times were truncated by the total time limit, and 12 whole files were skipped and were not counted as resources/packaging acceptance. Among the 10 times originally planned by the browser, the first time it was invalid because the name of the diagnostic isolation directory did not match the existing assertion; after correcting the directory name, 1 time was completed completely in the original window, 123/123 passed without skipping, and the remaining 8 times were truncated. The diagnostic process has been completed and checked for cleanup; these results do not replace formal pre-gate determinations.
- The official pre-gate has been re-run according to the original command: the native summary of 64 Node files is 2429 passed, 0 failed, 78 skipped, 0 canceled, and the browser passed 123/123 completely; the 12 skipped whole files are still not counted as resources/packaging acceptance. The overall judgment is `requires-remote (3 uncleared)`, which is not a green access control; the non-blocking warning of the newly added fixture directory and a time-dependent assertion are still retained, and the standards are not adjusted or new retries are added.
- Linux dependency-policy/framework-assurance and Windows installer-contracts still lack real platform evidence. The maintainer has expressly authorized normal pushes of standalone verification branches to public repositories and running existing full Linux/macOS CI with standalone Windows installer-contracts to obtain real evidence of the same candidate commit; this does not authorize merges, releases, deployments, paid resources, or real model invocations. Remote results must be verified with actual jobs, logs, and products, without clearing remote tasks using local macOS, virtual run addresses, or arbitrary labels. v2 calibration, full correlation regression and integration candidate SDK acceptance for consumption remain to be performed in established steps post-gating.
- This access control selection was based on `origin/main@9f0b72d028f1` at that time, and the tested candidates were only integrated into `3cab8088d5bd`. Subsequently, the mainline `9f0b72d028f1` has been merged normally, and the merge submission is `2ce605a89aab`; the complete snapshots before and after the merge are only different in `pnpm-lock.yaml`, and the original modifications to be submitted are completely retained. The new lock summary is `56fd59b33ab2fc4ab8615ad7e050c839ed14fc621096ee9c754572b7212d3d78`, and the new lock frozen installation and full commit range blank check passed; the new candidate's behavioral revalidation has not yet been run. The document in this section and the lock file changed later than the access control, and the original receipt is not used as fresh evidence for the new candidate.
- Relevant regressions before early push actually found that the old task lock summary was inconsistent with the integrated lock: 154 passed / 2 failed, no skip or cancellation; the isolation diagnosis of the same eight-file command was completed 10/10, and both failures were reproduced. A file-by-file check confirmed that the four source code pins were exactly the same as the new mainline, with only the lock summary changing. Fix not relaxing the verification: refreeze three tasks to `9f0b72d028f1` and new locks, increment the T01/T02 task version to `2`, T03 to `3`, and the suite to `3`; test using the existing `DEFAULT_SUITE` Avoid duplication of hard coding. The rules, profile, injection content and product version remain unchanged; the regression and calibration results are verified separately after the repair.
- This round is still in the candidate preparation stage of review and verification, and no PR has been created, merged, or released; pushing in advance is only used to obtain platform evidence and does not equal final delivery. Previous local acceptances are retained as historical evidence and cannot be passed off as a review of final acceptances after restoration.

### Advance push and platform evidence (2026-11-03)

The following results update the aforementioned historical pending acceptance status and do not overwrite the old report. `codex/ling-framework-assurance` has been pushed normally as authorized by the maintainer, and the tested submission pushed for the first time is `0a4f5327073058f45d14b5c21940a1811d9fb6b1`; the product version is still `0.2.1`, and no PR has been created, merged, or released. Both existing workflows run this submission, and no new paid resources or real model tasks are added.

| Examination | Actual Evidence | Results and Boundaries |
| --- | --- | --- |
| Linux assurance | [CI job 125386311185](https://github.com/ling-stack-org/ling-stack/actions/runs/41477220526/job/125386311185) | success; tool 64/64, no failures, skips or cancellations; v3 nine controls all meet expectations, pass/fail/invalid_evidence three items each |
| Linux SDK consumption | Artifact `ci-framework-assurance` of the same job, ID `13158061597`, report `sdk/sdk-consumer-gL9aTc/sdk-consumer-report.json` | Four packages of fresh serial build, real pack, offline installation outside the repository passed; ESM 19/19, NodeNext/Bundler positive and negative examples and each 317 file parsing audit passed |
| Linux dependency strategy | [CI job 125386311294](https://github.com/ling-stack-org/ling-stack/actions/runs/41477220526/job/125386311294) | success; four batches of tests 3+21+2+24, total 50/50; license check covers 1252 dependency versions |
| Windows Installer | [run 41477222513](https://github.com/ling-stack-org/ling-stack/actions/runs/41477222513) / job `125385880795` | completed/success; native NSIS 6/6, no failures, skips, or cancellations; does not constitute Windows SDK or GUI acceptance |
| Push candidate local pre-gate in advance | 2026-11-02T16:15:00.087Z generated, tested tree `22ae9bb45cee06a40f385cd23f21292a1c891f8f` | All 64 Node files exit 0: 2507 tests, 2429 passed, 78 skipped, 0 failed/cancelled; browser 123 passed. Skip items are not counted as resources/packaging acceptance; reserved `requires-remote (3 uncleared)`, remote clearance is not registered |
| Full CI | [run 41477220526](https://github.com/ling-stack-org/ling-stack/actions/runs/41477220526) | Completed/failure; Common checks with [Daemon shard 3](https://github.com/ling-stack-org/ling-stack/actions/runs/41477220526/job/125387958512) failed, Daemon shard 0 was canceled, 1/2 succeeded, macOS helper smoke succeeded. Not Full Green or Final Acceptance |

The actual toolchain of Linux SDK is Linux x64, Node `22.22.1`, npm `10.9.4`, pnpm `10.0.0`, TypeScript `7.0.2`, `@types/node 26.6.5`, `undici-types 8.9.0` and native `@typescript/typescript-linux-x64 7.0.2`. The SHA-256 before and after the 251 producer inputs are `2b7f362bebfe7a860e54e976b260fedabf77d41892dcd6b6895abeb9002a839a`, the consumer fixture is `056561c7269b980707c1395dfdaac3423307d7e2510f55357dc1d1d72f70ec2a`, and the root lock before and after are `56fd59b33ab2fc4ab8615ad7e050c839ed14fc621096ee9c754572b7212d3d78`. The report verifies that there is no source code/workspace fallback, and the own consumer has been cleaned up; the runtime is still a mock transport, which is not equal to the real daemon/Runner, network, permissions or GUI acceptance.

Managed offline calibration uses suite `3`, and the suite byte summary is `e27693c5e5e89e07845fc759dffcd5c85483fd672dda6c5066bcd5d28064013b`; Provider calls, ordinary Run distribution, and user Store initialization are all zero, `taskCodeExecuted=false`. The relevant regression before the early push has passed 189/189 after fixing the lock pin, and the previous 154/2 failure cannot be deleted or re-recorded as a success.

The failure of Common checks has been located in the entire history of Gitleaks: 131 `generic-api-key` hits were generated in 1438 commits and 383387440 bytes, and the deduplication was 106 accurate fingerprints, all from `1047b00500ec478c5bf4594f25a97e73b8dd34a3` already in the main line of integration. Review the SHA-256 records of the source code/Node header files one by one; the five hit files are exactly the same as the Git blobs that have been submitted for review, and the files/rules/line numbers of the old `.gitleaksignore` also all correspond. The root cause is that the commit number changed after squashing, and the original commit-scoped fingerprint did not cover the new commit, which is not the introduction of credentials this time. The local Gitleaks `8.30.1` read-only scan reproduces the same hit, but does not claim to be equivalent to the remote container version.

The maintainer approved and completed these 106 accurate historical fingerprints on 2026-11-03; the original list of 257 records and the original file byte prefixes are completely retained, and old entries will not be deleted, wide paths or rule exclusions will not be added. The scan configuration, CI, scanner and its tests are unchanged. Retested with the same `--full-history --diff-merges=first-parent 0a4f5327073058f45d14b5c21940a1811d9fb6b1` range, local Gitleaks `8.30.1` exited 0, still covering 1438 commits and 383387440 bytes, reporting zero hits; scan contract test passed 22/22 with no failures, skips or cancellations. The original failure report is retained; this is local evidence of accurate list repair, and does not change the pass of the old remote Common job, nor does it replace the repaired remote verification.

The precise list completion has been submitted individually as `7ff94e88`, and the four document synchronization has been submitted as `48022dc3` and pushed. The native boundary fix and its regression will be added after this; the aforementioned receipt still retains its real input and is not automatically rebind to fresh pass. The remote access control, scheduled review, document audit, final freeze verification and PR of the fix candidate still need to be completed; F3/F4/F5, merge, release and deployment are not started.

### Failure diagnosis and new blocking (2026-11-03)

- All 150 files of the original Daemon shard 3 were completed, 149 passed and 1 failed. Failed in the history-budget scenario of `protected-host-staging.test.mjs`: the internal child process exceeded the existing 90-second upper limit, and it was not confirmed which iteration it stopped at. The relevant static input is the same as the integrated baseline, which is not enough to prove that the dynamic fault has already existed. The mainline history consulted found two passing samples with the same name, but not the same timeout; this is not evidence of a complete failure distribution or root cause.
- Original file collection, additional diagnosis with unchanged order and concurrency of each worker, 10 rounds planned, total limit of 600000ms shared, retry turned off, independent HOME/TMP/state and no model credentials. Finally, 0/10 rounds were completed: only the first round was started, 89/150 files were completed, and the file status was 87 passed, 2 failed, and 61 canceled; the native summary of the complete files was 1367 tests, 1359 passed, 6 failed, and 2 skipped. The target history-budget file has not yet been executed, and the remaining nine rounds have not been started; truncation is not counted as a complete failure rate or pass rate, and the budget is not reset for reruns.
- 6 new failures focus on private state isolation. The macOS native permission boundary flaw confirmed by an independent minimal synthetic probe has been fixed in this branch; the fix uses a canonical workspace literal to match the fixed private state component, and does not change other allow/deny, CI thresholds or upstream call contracts. The real macOS native boundary returns to 22/22, and the related Kimi/relay returns to 65/65. Passed; no real user data has been read, and Linux/Windows and remote complete CI still need to be re-run.
- Another session's [PR #643](https://github.com/ling-stack-org/ling-stack/pull/643) is handling the original history-budget scenario. The checked snapshot has not yet been merged, and its new candidate Daemon verification has not been completed; this branch has not copied, cherry-picked, or merged the modification, and the passing records of other candidates have not been used as acceptance of this branch.

The historical final status of the complete CI has been confirmed by querying near `2026-11-02T17:31:25Z`, and the run's `updatedAt` is `2026-11-02T17:24:28Z`; the cancellation reason of Daemon shard 0 has not yet been confirmed. The new candidate after native boundary repair has not yet obtained the remote complete CI result, and has not passed through the gate to continue the release step.

### Native boundary fix (2026-11-08)

- Modify `packages/daemon/src/runtime/sandbox/native-process-launch.ts`: The private workspace status deny rule uses the SBPL literal bound of the canonical workspace, and keeps the private directory component matching as a fixed rule to avoid dynamic paths from participating in secondary regular serialization. Other workspace, operation, home, external grant, network, metadata and process life cycle rules maintain the original contract.
- Added `packages/daemon/test/native-process-boundary.test.mjs` regression, covering special character workspace paths, legal public read/write, nested private directories and symlink aliases. The old implementation first failed with this regression as expected, and the fix passed in real macOS 22/22.
- Related Kimi installation/execution and model relay regression total 65/65 passed; Daemon `build:ci` passed, existing Rust compiler warning retained. This proof only covers current macOS and is not a replacement for Linux/Windows or remote full CI.
- After incorporating the latest `main@8435a43e`, the mainline lock summary is updated from `56fd59b33ab2fc4ab8615ad7e050c839ed14fc621096ee9c754572b7212d3d78` of historical v3 to `167eb55b8ed43c0b58a363005b867069d1ddcd659b36408d95ddbb227338b543`; to keep the source pin consistent with the working tree, a new default v4 calibration kit `framework-v4.json` is added, and the T01/T02/T03 version is `3/3/4`. The historical v3 suite byte digest `e27693c5e5e89e07845fc759dffcd5c85483fd672dda6c5066bcd5d28064013b` is retained as historical input, the v4 digest is `cd22fb7efda7585107a39b4bda195bcaf058be1a37e6e9416afd1da9bc8fab04`. The merged CI policy, workflow, and assurance are back to 162/162 passing; this is local fresh validation and does not replace the current PR's hosted CI.

### PR #653 Closure record before merger (2026-11-08)

| Project | Confirmed results |
| --- | --- |
| Code submission | F1/F2 implementation commit `3c7b905be010fa0da37780da6e5288dbff760cd1`, branch `codex/ling-framework-assurance`; this document synchronization continues to be attached to the same PR |
| PR | [#653](https://github.com/ling-stack-org/ling-stack/pull/653), created and hosted implementation and document synchronization; not merged, not published, not deployed |
| Hosted CI | [run 42401958832](https://github.com/ling-stack-org/ling-stack/actions/runs/42401958832) completed/success; assurance, SDK consumer, dependency policy, build, type checking, four Core shards, four Daemon shards, Linux restricted-command, macOS helper/Seatbelt, quality and timing telemetry all passed |
| Time-related rerun | Core shard 2 failed for the first time due to the `artifact_retention_deadline_in_past` of the main line `run-compaction-suspension.test.mjs`; the [rerun job](https://github.com/ling-stack-org/ling-stack/actions/runs/42401958832/job/128498297153) of the same run passed on 33/33. The test file and retention store have not been modified by this branch, and no irrelevant fixes have been mixed into the PR |
| Local related verification | After merging the latest mainline, assurance, CI policy, workflow and related regressions 162/162 passed; F1/F2 tools and macOS revalidation of real SDK consumer, Linux hosted consumer and complete current PR access control all have independent evidence |
| Run boundary | No real model, provider, normal run or paid task is run; service is not started/restarted, shared database or another session worktree is not modified |

Pre-merger F1/F2 delivery conditions have been met: code, offline calibration, real SDK consumer outside the repository, zero-model CI access control, documentation and PR are all evidenced. PR #653 was subsequently merged with `47afcc47`; this section retains the pre-merge evidence and does not overwrite the current batch of F3-A/F4-01 below.

### Latest mainline lock update and v5 freeze (2026-11-09)

- After merging `origin/main@c156901c6c0bb97570ba56f39ec0f731872f56d9`, the two failures of the original v4 preflight were positioned as `pnpm-lock.yaml` byte digest mismatch; the source code file digest of T01/T02/T03 is still consistent with the frozen source. No validation has been relaxed, no rules, profiles, patches, or control inputs have been modified.
- The current summary of the dependency lock is `49c509936672cbe4ce9118a4bf3907c4b32eea1babfc6dd74dec295c526f4d10`. The three task sources are updated to this complete submission, the task version is incremented to `4/4/5`, and the package is incremented to `5`; the v4 file is retained as historical input, and the default package is changed to `framework-v5.json`. The v5 suite byte digest is `69129d529f41cdad17e9da1a706c4a1f7d3f00b7c4d8b59d11268faaf329a303`.
- After v5 is fixed, a total of `179/179` passed for framework-assurance, CI policy, workflow, platform lane and SDK boundary-related regressions; both direct execution of `preflight` and `calibrate` were successful. The output directory is still outside the checkout, and the user Store has not been initialized, normal Runs dispatched, Providers called, or real models/paid tasks run.

### PR-dependent freeze lock summary bounds (2026-11-10)

A dependency update PR failed in assurance's `verifySource` because the candidate `pnpm-lock.yaml` was no longer equal to the fixture lock digest. The verification now retains the strict correspondence between `pnpm-lock.yaml` and `source.lockSha256` in the frozen commit, and only performs byte pin on the source code files of candidate checkouts; candidate locks are recorded and verified by dependency-policy and SDK consumer, and legal lock updates will no longer be damaged as frozen artifacts. This boundary does not relax integrity checks on tasks, rules, profiles, source pins, or frozen sources.
### Current branch lock update and v6 freeze (2026-11-11)

- After the CLI added a new workspace dependency on `@ling-stack/contracts`, the lock byte digest of the old v5 was rejected by design; no validation was relaxed, and no task rules, profiles, injected patches, or control inputs were changed.
- Keep v5 as historical input, add default v6: T01/T02/T03 task version is `5/5/6`, source frozen to current mainline `4f2474d29b814a50ab44b56baabbb9f33f1e7d4b`, lock summary is `0d4fa92e297e8820140bb7c23d1b689d6d75038e74b858ac9c2851584909b0af`, suite summary is `9a59dc5089b7503360d445ca3b940a759ddede825e2c348878ce77e568939818`.
- Local direct execution of v6 `preflight` and `calibrate` are both successful; the output directory is outside the checkout, and the user Store has not been initialized, ordinary Run has been dispatched, Provider has been called, or real models/paid tasks have not been run.

### F3-A/F4-01 current batch (2026-11-09)

| Project | Confirmed results |
| --- | --- |
| Implement workspace | `codex/ling-f3-f4-readonly`, based on merged `origin/main@47afcc47b9063cd7a402a81cf1088caa695f3638`; another session worktree unmodified |
| F3-A code | `scripts/framework-assurance/execution-evidence.mjs`; independent trusted binding, Run/WorkUnit/Attempt/fence lineage, snapshot, artifact digest, terminal claim and effect verification; output preserved `fixture_replay` / `not_assessed` |
| F3-A fixture | `fixtures/framework-assurance/execution-evidence/valid.json`, `trusted-binding.json` |
| F3-A regression | `execution-evidence.test.mjs` covers brother Run, old Attempt, snapshot changes, artifact missing/error/redundant, claim missing, unknown side effects, duplicate adaptation; all corresponding tests passed |
| F4-01 Code | `scripts/framework-assurance/diagnostics.mjs`; Read page by page through the existing `getWorkUnitHarnessDiagnostics` callback, retain the cursor/page-level time/checkpoint, and associate it with the same Run/WorkUnit observation |
| F4-01 Regression | `diagnostics.test.mjs` covers paging, cold workspaces, run_unlinked/run_missing/lineage_mismatch, duplicate pages, stalled cursor, bad lineage, sensitive fields, and zero Store/retry/dispatch paths |
| This batch of tests | `node --test scripts/framework-assurance/execution-evidence.test.mjs scripts/framework-assurance/diagnostics.test.mjs`: 30/30 passed |
| Full set of assurance | `node --test scripts/framework-assurance/*.test.mjs`: 94/94 passed; `preflight` and `calibrate` succeeded; when `tar` is missing locally, temporarily reuse the existing read-only node_modules and then rerun, the link has been cleared |
| Run Boundary | No real Run, Provider, Model, paid task, daemon, or Store started; no F3-B/F5, daemon, SQLite, API endpoint, UI, or another session worktree modified |
| Not completed at the time (recorded on 2026-11-09) | F3-B real serial/concurrent execution evidence, F5 node rerun implementation has not yet been started; this batch does not create rerun API or production execution wiring |

### F4-01 Client combination closing (2026-11-10)

| Project | Confirmed results |
| --- | --- |
| Combination Entry | `readHarnessDiagnosticsReportFromClient` Connect `LingDaemonClient.getWorkUnitHarnessDiagnostics` to the existing read-only paging report adapter |
| Real client regression | `packages/api-client/test/harness-diagnostics.test.mjs` uses real `LingDaemonClient`, verify GET, cwd/WorkUnit scope, paging parameters, no body and does not carry Computer Use token |
| Production scope | Daemon, Store, diagnostic endpoint, database, UI or execution entry have not been changed; no real Run, Provider, model or paid task has been started |

### F3-B access evidence pre-increment (2026-11-10)

| Project | Confirmed results |
| --- | --- |
| Implementation Baseline | PR #676 Merged into `5990095f`, candidate `90bca175`'s managed gatekeeping, review, and post-merge controlled regression passed; PR #685 Merged into `origin/main@df5c03df`, zero delegation step time root budget and read-only projection of Provider charge |
| Daemon read-only entry | `GET /runs/:id/assurance-evidence`; only reads the initialized Store, does not create the Store, does not trigger recovery, and does not dispatch Run |
| Evidence content | Run/WorkUnit/Attempt/fence, snapshot/artifact digest, lifecycle stop, delegation completion, budget reservation/charge, isolated binding, integration round, effect/receipt, branch result, candidate, approval, apply and fail-closed admission |
| Access ownership access control | Run, WorkUnit, and current Attempt only accept succeeded/failed/cancelled and the current claim is terminal_retained; the lost claim is fixed expired, and the completion of aggregation stop cannot replace the current execution ownership |
| Root Run Budget Applicability | When there is no subagent, the existing root budget and Provider charge are still projected, and pending/unknown/over/missing and the original issue are retained; not_applicable is returned only when the subtasks, root budget, root charge, and read issues do not exist. Node 22 budget regression 17/17, six-file evidence regression 96/96; 11 failures were confirmed to be reproduced before repair, including the root reservation of the real SQLite/Host writer→HTTP. Limit modifications to read-only projections, no changes to billing, scheduling, or databases |
| Client access | `collectLiveExecutionEvidence()` reads the projection through `LingDaemonClient` and is associated with the frozen task input; the result is `live_execution` / `not_assessed`, and does not automatically determine pass |
| Candidate result attribution | The candidate branch summary exactly matches the results of all participants by quantity, retaining the number of repetitions, not relying on the order, and not modifying the input; missing, redundant, unsealed or empty sets are blocked |
| Related regressions | PR #676 Merged baseline framework-assurance full set 98/98, Daemon evidence/API/isolation/budget/admission/parsing regression 84/84; follow-up branch Node 22 root budget matrix 17/17, six-file evidence regression 96/96, with real SQLite Host writer→HTTP root reservation, pending/unknown/over/missing and ordinary empty Run `not_applicable`; 11 failures were confirmed before repair; API client full set 139/139; Contracts/API client/Daemon build and type check passed |
| Conflict recovery fixture | The manual Host callback holds the existing post-commit owner claim during the approval and consumption period. The original callback is successful and the owner evidence is verified before settlement; the TypeScript regression of the forced background scan reappears first `tool.stale_attempt`. After correction, the original seven conflict recovery regressions passed a total of 8/8, and the platform registration/CI contract passed 29/29 |
| Isolation delivery synchronization | SDK/Host delivery fixture first waits for the existing isolation lifecycle drain, and then waits for the background to generate merge approval; retains the original timeout and all approvals, products, single apply and reopen read-only assertions. Delivery end-to-end and lifecycle regression 13/13 by |
| Lock screen time bounds | HTTP regression unlocked within partial heartbeat intervals using controlled monotonic clocks and native MockTimers, waiting for real gate/runner boundaries; maintaining 80ms hard budget, 60ms lock screen and 50ms runner. Node 22's lock screen and supervision return 10/10, the temporary counterexample determination that incorrectly counts the lock screen time fails, CI platform/workflow contract 22/22 |
| Running boundary | Only temporary SQLite/Git/HTTP fixtures are run; no real providers, models, production daemons or paid tasks are started, and ordinary workflow write concurrency is not enabled |
| Currently unfinished | Real Provider/evaluation acceptance, production daemon restart and permission revocation, packaged/cross-platform and independent resource budget; Run/evaluation read-only association, see also subsequent increments, F3-B real pilot remains BLOCKED |

### F4 Host observation association (2026-11-11)

| Project | Confirmed results |
| --- | --- |
| Implementation branch | PR #684, `codex/ling-evaluation-association`; Integrated actual mainline merge commit `5990095f` for #676 |
| Explicit adaptation | `adaptLiveExecutionEvidenceForDiagnostics()` Verifies the consistency of the collector's Host source and observation, outputs F4 strictly three-field input, reserved `not_assessed` |
| Behavioral Regression | New TypeScript regression covering the combination of real collector to F4 reporting, four execution identities, time, status, environment, artifact, limit, field allowlist and object isolation; compared to existing execution/diagnostics regression total 56/56 passed |
| Types and CI | Daemon `typecheck:ci` passed; new regression registration Linux lane, platform and workflow contract 38/38 passed |
| Evidence boundary | Only in-memory client response is used; shared Store is not read, real Run, Provider, model or paid task is not initiated; full evaluation association and F3-B real experiment collection are not completed |

### Run/evaluation read-only association (2026-11-11)

| Project | Confirmed results |
| --- | --- |
| Implementation branch | PR #684, `codex/ling-evaluation-association`; has been merged into the actual mainline `9af7ad54`, leaving the complete independent increment |
| Core projection | Specify evaluation ID, 16-field frozen identity/key, candidate and optional grade pins; independently verify six original inputs, three sets of Host snapshots, Run/root, archive artifact owner/bytes and grade summary, re-read first and last to reject drift |
| Host combination | Only the initialized Store is checked, all reads are in the synchronous read-only snapshot; the cold workspace is not initialized, and submitted observations cannot replace independent Host reads |
| Daemon/API wiring | `POST /runs/:id/assurance-evaluation-association?cwd=...` receives the complete request and six copies of Base64 frozen input; `LingDaemonClient.projectRunAssuranceEvaluationAssociation()` reuses the same read-only projection, and the consistency of URL Run ID and request lineage is verified by Daemon |
| Behavioral evidence | Added association, SQLite composition and F4 wiring TypeScript regression total 85/85; covers no writes, writes rejected in snapshots, cold store, read drift, grade four verdicts, summary scoping, Run status contract, sensitive fields and failure not to publish partial results |
| Integration verification | Post-merger Node 22 Daemon assurance related regression 182/182, API client 7/7, offline assurance 98/98; Contracts/API client/Daemon build and Daemon source code/test type check passed; managed access control finally 30 successes |
| Permission boundaries | Fixed `not_assessed` / `enforcementAuthorized:false`; Attempt/artifact ownership is always unavailable, and caller mapping or grade pass will not be regarded as actual acceptance execution |
| Still to be completed | Real Producer/billing, Attempt product ownership, packaged/cross-platform and controlled pilot acceptance will continue to be retained independently; F3-B is still BLOCKED |

### F3-02 Pilot pre-inspection (2026-11-12)

| Project | Confirmed results |
| --- | --- |
| Code | `scripts/framework-assurance/trial-preflight.mjs` adds strict trial manifest parsing, frozen T01 input verification, external resource and port pre-check, capacity check and desensitized JSON/Markdown report; `index.mjs` adds `trial-preflight` subcommand |
| Freeze input | `fixtures/framework-assurance/trials/t01-review.json` Fixed suite/task/source, seven groups of input summaries, review-only Provider/model identification, amount/currency, Provider request/token/tool loop/subagent/grader/in-transit reservation upper limit and fail-closed stop rule |
| Resource boundaries | Only accept absolute resource roots outside checkout; reject symbolic links and file conflicts step by step, existing directories must be empty, and the three types of directories cannot overlap; `LING_STACK_HOME` must be consistent with the planned path; daemon/UI can only be different loopback ports |
| Margin check | Read `availableParallelism`, free memory, free disk and load-1; missing resource root, failed measurement, port occupation or lower than the minimum value are all `blocked` |
| Authorization boundary | `ready-for-review` is still fixed `executionAuthorized=false`, Provider/model/Run/Store/daemon/task call count is zero; the port probe is released immediately after binding and must be checked again before execution |
| Regression | `node --test scripts/framework-assurance/*.test.mjs scripts/framework-assurance/*.test.ts`: 107/107; new boundary test 9/9; `corepack pnpm exec tsc -p scripts/ci/tsconfig.test.json --noEmit` passed; CI assurance lane incorporated into TypeScript test discovery |
| Still to be completed | Real Host lifecycle, Provider/evaluation/expense ledger, restart/cancellation/authorization revocation, cross-platform packaged and A13/A14 pilot acceptance are still not completed; F3-B continues BLOCKED |

### F3-B Host readiness review gate (2026-11-12, PR #690 has been merged)

| Project | Confirmed results |
| --- | --- |
| Merge results | PR #690, candidate head `23af3c4a`, actual merge commit `edb820f0`; entered `main` |
| Code | `scripts/framework-assurance/host-readiness.mjs` provides five-domain parsing, cross-domain lineage verification, fail-closed review assessment, one-time read-only client collection and desensitized JSON/Markdown; `index.mjs` adds `host-readiness` subcommand |
| fixture | `fixtures/framework-assurance/execution-evidence/host-ready-shape.json` shows old Attempt loss, current Attempt success, isolation apply, budget charge and admission projection; only used for synthesis parser/review gate acceptance |
| Return | `host-readiness.test.ts`: 20/20; Full set `node --test scripts/framework-assurance/*.test.mjs scripts/framework-assurance/*.test.ts`: 127/127; `corepack pnpm typecheck:ci-tests` and `git diff --check` Passed |
| Authorization boundaries | `ready-for-trial-review` and `blocked` are both fixed `executionAuthorized=false`; no provider, model, paid task, production daemon, store, or shared database started |
| Unfinished | Real Host/Provider/evaluation/expense ledger, restart/cancel/privilege revocation, cross-platform packaged and A13/A14 still lack real experimental results, F3-B remains BLOCKED |

### Current mainline controlled review (2026-11-12, `main@878e422a`)

| Project | Confirmed results |
| --- | --- |
| Baseline | The current worktree is `codex/f3b-readiness-evidence`, and the review starting point is consistent with `origin/main@878e422a`; no other worktrees or shared running data have been modified |
| framework-assurance | `node --test scripts/framework-assurance/*.test.mjs scripts/framework-assurance/*.test.ts`: `127/127`, no failure, cancellation or skip |
| Daemon controlled suite | evaluation association, host evidence, budget, isolation, serial/parallel delivery, cancellation and permission boundary directed suite: `204/204` |
| Construction and Type | `corepack pnpm --filter @ling-stack/daemon build` passed; `corepack pnpm typecheck:ci-tests` passed |
| Design judgment | Host readiness and evaluation association remain independent: the former reviews the five-domain Host admission projection, and the latter reviews the Run/artifact/grade association of the specified evaluation; both are read-only, `not_assessed`, and do not grant execution rights |
| Running Boundaries | Only temporary SQLite/Git/HTTP fixtures used; no real providers, models, production daemons, paid tasks, or normal workspace write concurrency started |
| Current Conclusion | The controlled access front-end capability can continue to be maintained; the real Host life cycle, real Provider/evaluation/expense ledger, cross-platform packaged and independent resource acceptance required by A13/A14 are still missing, and F3-B maintains `BLOCKED` |
