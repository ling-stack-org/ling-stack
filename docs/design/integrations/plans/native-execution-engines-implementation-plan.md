# The execution engine adapts to the latest mainline and old entrance retirement plan

Date: 2026-10-19. Status: **T0–T6 source code has been implemented, and native regression attribution has been collected; T7 official release acceptance has not been completed**. The user has authorized the implementation of the document, changed the code according to the plan, and completed the new functions and the return of the original functions.

Implementation tracking is at the end of the article; all acceptance items without new evidence remain outstanding.

Goal: retain the existing native engine implementation and connect operation control to the latest mainline; this time we also plan to retire and migrate the old endpoint entrance. Once completed, the native engine adheres to the same set of startup ownership, supervision, cancellation, stop evidence, and guidance continuation conventions as Pi.

## 1. Baseline, existing assets and decisions

| Project | This round of confirmation |
|---|---|
| Branch | `gansx/execution-engine-integration` |
| HEAD, origin/main, real-time remote main | `708931accf7bc7de4d67abf2939500e1369969a2` |
| Initial workspace | 472 uncommitted change files at the start of review; original temporary content continues to be protected |
| Difference tracked SHA-256 | `321b446ae999cc28e5ca7e7715193614296d60da48d0536835d15abf74e1f60c` |
| Adaptation basis | Session attachment `execution-engine-compatibility-review.md` and this round of source code verification |
| Decision on new products in this round | The user chooses "Plan to retire this time and migrate to native mode" |

2026-10-19 Query the remote main in real time again, which is still consistent with the above baseline. There is currently no need to rebase again to align submissions. The remote end still needs to be queried before subsequent implementation; if the main line is updated, the modules involved in the new differences will be reviewed first, and then the plan will be adjusted. There is no need to cover the new main line with the entire old file.

**Assets that continue to be reused:** profile/revision/auth generation, isolation authentication directory, Keychain and secret worker, installation/connection detection, owned execution of Codex stdio and Kimi/OpenClaw ACP, native submission/approval/output/Host operation journal, Desktop IPC, Web management and workspace policy interface. They have been implemented and partially verified and do not yet represent full production availability.**Execution targets of this round of adaptation:** Pi, Codex, Kimi, OpenClaw. Claude's configuration/connection detection can be retained; the current run target does not implement Claude execution, and this capability will not be expanded in this adaptation, and the interface must be clearly stated.

## 2. Recommended structure and core conventions

Adopt the approach of "retaining the protocol execution implementation and reusing the main line control module". Only patching two sets of shunts separately will easily continue to drift; rewriting the 3,572-line orchestrator as a whole will expand the scope of Pi's return. This solution first extracts the indeed shared operating logic, and then lets the two paths call it.

```mermaid
flowchart TD
    A[Request and workspace policy] --> B[Unified execution selection]
    B -->|legacy endpoint request| X[Show an explicit migration notice; make no legacy network call]
    B -->|Pi or valid native binding| C[Mainline ownership checks and idempotent preparation]
    C --> D[Persist Run / WorkUnit / Attempt / Thread associations]
    D --> E[Shared heartbeat, timeout, and cancellation supervision]
    E --> P[Execute Pi]
    E --> N[Execute the existing native target]
    P --> F[Confirm execution drain and side-effect completion]
    N --> F
    F -->|evidence complete| G[Release owned resources and handle continuation]
    F -->|result unknown| H[Retain blocking and recovery evidence]
```

Agreements that must be maintained:

1. `executionBinding` is the explicit choice for native execution; the same runnerId does not authorize native execution for old remote requests. Old requests missing necessary bindings return stable migration errors and do not switch modes implicitly.
2. Configurable, installed, authenticated, connected, and approved to execute respectively represent different facts. If the profile is saved or connected successfully, the engine cannot be directly set to production executable.
3. If the native request fails, it will not fall back to Pi, nor will it fall back to the old endpoint. Existing Pi requests that do not explicitly specify an external engine retain their existing interpretation.
4. workflow ready must complete durable task/lease/authority CAS; `onRunReady` Notification only. Verify capture owner and attempt fence again before execution.
5. Repeat the request to obtain the existing result first. You must not change the shared thread to failed, clear the activeRunId, or release other requested resources.
6. Run terminal, process exit, local callback draining, external side effects completion are independent facts. Only after meeting the main line stopping evidence and resource conditions are you allowed to continue running.
7. native `onEvent` is currently receiving events that have been dropped into the journal. It only forwards and updates projections, and does not append the same event repeatedly.
8. Native permissions, approval, log masking, authentication directory isolation, and executable file digest verification will continue to take effect; migration will not increase permissions.

### 2.1 Module responsibilities and modification locations

The following newly added files are named as recommended placement points, and are organized according to existing dependencies during implementation; avoid adding a new packaging layer that only forwards parameters.

| Module | Interface and responsibilities | Main focus |
|---|---|---|
| Execution Selection | Input request, workspace policy, and trusted availability facts; output Pi or native immutable execution selection, or explicit rejection reason. Management page reads same-origin availability projection | It is recommended to add `runtime/execution-target-selection.ts`; adjust `runners.ts`, `runner-settings.ts`, `index.ts` |
| Workflow admission and preparation | Reuse capture owner, ready CAS, pre-execution review and existing concurrency preparation; centrally handle failure cleanup without Run | Existing `workflow-step-start-admission.ts`, `concurrency.ts`, `threads.ts` |
| Operation supervision | Maintain heartbeat, lease renewal, idle/hard clock, approval waiting pause and cancellation intention based on the current attempt; do not forge completion evidence by yourself | It is recommended to add `runtime/run-execution-supervision.ts` to extract common logic from the main line |
| attempt completion | Track local execution/callback emptying, submit original completion observations to Core, wait for persistent evidence, release resources by precise fence, and notify successors | It is recommended to add `runtime/run-attempt-completion.ts`; extend existing Core completion and native journal verification |
| Protocol Adapter | Continues to be responsible for native processes, protocols, authentication, approval, submission and output normalization, reporting activities and approval waiting to the shared execution logic | `features/execution-engines/run-target-dispatcher.ts`, Codex/Kimi/OpenClaw owned execution |
| Continue | Keep lineage and binding, re-verify profile/permissions/availability, create successor along existing FIFO | `run-intervention-continuation-request.ts`, `interventions.ts` |

Interfaces should receive an explicit run/attempt context, hiding timers, resource tables, and callback draining details. The real change of Seam is to place it between Pi and the native protocol execution, and does not leave the control logic that both callers must comply with in the Adapter.

## 3. Retirement of old endpoint portals and data migration

### 3.1 Retired objects and retained objects

| Object | Solution |
|---|---|
| Old `runners.codexAppServer.baseUrl`, `runners.openclawAcp.endpoint` and their enabled/readiness activation chains | Retired as execution entries; new code no longer uses them to register to run Adapters, do readiness fetch, or perform tasks |
| Old configuration analysis | Retain reading and diagnosis capabilities during the migration period, prompting `legacy_runner_migration_required`; do not trigger network operations because the file still contains old fields |
| Only external execution requests with old runnerId | Explicitly reject and prompt to select native profile; do not infer account, profile, model or authorization |
| Historical Run / Event / Artifact / Approval / runner audit | Keep readable, display the source according to the original record, do not rewrite to native, do not replay historical tasks |
| Native OpenClaw's gatewayUrl / agentId / token or password | It is a required configuration for the current native connection and is retained; it cannot be deleted as an old private endpoint |
| native Codex `app-server --listen stdio://`, Kimi/OpenClaw ACP | is a protocol execution method that continues to be used and is reserved |
| `runtime/external-agent` and other potentially shared codes | Check the references first; only remove the old entry-specific implementation, not the entire directory name |

Native configuration is not automatically guessed from the old endpoint: Codex requires native executable, independent authentication and nativeModelId; OpenClaw requires real gateway/agent configuration; old service credentials cannot be used directly as model API keys. Only native profile references that already exist and have valid verification can be safely reused, and the key will not be written to the migration report.

### 3.2 Workspace policy migration

It is recommended to incrementally introduce **v2 semantics** into the existing `WorkspaceRuntimeSettings`, continue to use `allowedRunnerIds` as the allowed range, and add optional typed `defaultExecutionBinding`. No more building another parallel allowlist.

- v1's external runner permissions only represent legacy mode permissions and cannot automatically grant native permissions. The migration preview shows the original allowed items and default items; the user reconfirms and saves v2 in the engine policy interface before forming native authorization.
- Pi semantics from v1 remain; the default policy still only allows Pi. Explicit `[]` still means all prohibited and cannot be normalized to the default allowed.
- The old external default is marked "requires migration" before reselecting and is not silently changed to Pi. The new native default must contain profileId, revision and necessary model information, it cannot just save the runnerId.
- Explicit run binding takes precedence; companion/workflow existing selections and workspace defaults are resolved in their respective authoritative order, without defaults overriding explicit requests.
- After the native profile is updated, deleted, or the certification generation is changed, the old default binding and old acceptance evidence become invalid, and the interface prompts for reselection/verification and does not automatically point to the new version.
- Policy migration preserves continued use of `expectedUpdatedAt`, atomic file publishing, and the current single-daemon write convention. Generate preview first and not automatically rewrite when loading settings.

### 3.3 Switching sequence

1. Inventory old configuration sources and old Run/leases that are still active; retain original state and recovery evidence for active executions.
2. The existing stop/terminate process is completed while the old version still manages its tasks correctly; tasks with unknown external consequences remain blocked and cannot be directly marked as terminated for migration.
3. Save a recoverable configuration snapshot; SQLite uses a consistent backup mechanism and cannot just copy the active database master file and leave out the WAL.
4. After switching to the new version, calling the old and new endpoints is prohibited and the migration list is displayed; the user creates or confirms the native profile, and then explicitly saves the workspace policy and default binding.
5. Migrated active configurations keep old entries disabled and historical values saved in controlled backup/migration records; old configurations are not reactivated on failure.

If there are no old configurations or old active tasks at that time, record "No migration objects" and do not generate additional empty migrations or change user settings.

## 4. Implement tasks and dependencies

Each stage results in changes that can be reviewed individually. Execute red/green one by one according to the public interface, and then perform regression; T1 advances vertically with each function, and only verifies the implementation shape of the test without batch accumulation.

| Task | Dependencies | Work content | Completion conditions |
|---|---|---|---|
| T0 contract and implementation baseline | None | Implemented native running contract, old portal retirement/migration agreement, platform/scenario matrix and task plan; fixed current complete workspace snapshot | Document description status and authority, do not write successful connection as executable; retain existing 472 file work |
| T1 failure scenario regression | T0 | Convert the 5 reviewed control plane recurrences into formal behavioral tests; make up for the old entrance with zero network calls, policy migration and profile failure scenarios | Testing can expose problems for the old implementation; do not use "existence of defects" as a passing assertion |
| T2 execution selection and retirement | T1 | Access native description and trusted acceptance projection; add Kimi; old endpoint permanently exits new task execution; access strategy v2 and typed default binding | The default production combination can interpret all engines; old configuration does not trigger fetch; explicitly blocked when there is no acceptance or authorization |
| T3 starts ownership and idempotence | T1, T2 | Capture/submit/review workflow owner; reuse concurrent preparation; idempotent repetition returns the existing Run first; clean up by accurate ownership | The target call of the expired owner is 0; the legal Step is atomically associated with the Run; repeated requests do not change the thread and lease |
| T4 shared operation supervision | T3 | Extract mainline supervision logic for use by Pi/native; access native meaningful activity and approval wait; supplement detransmission and pause semantics | periodic heartbeat and lease renewal; correct stop of idle/hard expiration; approval wait without wasting execution budget |
| T5 native completion evidence | T3, T4 | Integrate native submission, process/callback emptying and side effect inventory into Core's independent completion verification; modify the finally cleanup sequence | settle/release resources only when the evidence is complete; unknown cannot be continued; the original completion fact can still be verified after restarting the database |
| T6 continuation and product entry | T2, T5 | Save and re-verify binding; receive FIFO guidance; check request creation entry and transmission; unify the status and prompts of the management page/policy page/run page | You can continue as agreed after normal end, failure, and cancellation; clear prompts for profile drift; use the same availability fact for setup and run |
| T7 Overall Acceptance and Delivery Evidence | T0–T6 | Targeted and affected mainline regressions, web/desktop builds, real engines, and target platform acceptance | Each declared capability has a corresponding source snapshot, configuration, platform, and results; unaccepted portfolios remain closed |

### T0 document placement point

During implementation, first create or update these documents in the repository. The design changes and this implementation plan have been implemented in the repository:

- `docs/design/integrations/native-execution-engines.md`: binding, permissions, access, supervision, stop evidence, continuation and capability status contracts.
- `docs/design/integrations/plans/native-execution-engines-implementation-plan.md`: The tasks, dependencies, acceptance and current completion status of this plan.
- Update `runner-adapters.md`, legacy adapter implementation plan, and `implementation-status.md`: The old remote entry token is retired, the historical description is retained, and no longer contradicts the current implementation contract.

### Trusted availability access to T2

The existing `assessRunnerAcceptance` already has identity and host/release checks, but has not yet been connected to the production selection call chain. To reuse it and supplement trusted evidence read/write sources, you cannot just set `status=enabled`.

- The identity continues to be bound to the runtime/SDK/Adapter version, executable digest, platform/architecture, profile/revision/fingerprint, workspace, policy and workflow surface.
- Profile saving, login completion and connection detection only provide the corresponding host facts and do not replace actual running/packaging and other release acceptance.
- When evidence is missing, expired, revoked or identity drifts, select the interface to return the specific blocked reason; check again before running to avoid configuration changes after UI viewing.
- Acceptance tools require a separate, controlled candidate execution path to generate real evidence and cannot add `skipAcceptance` via a normal request or rely on workspace boolean self-attestation. The production path always checks trusted storage.
- Currently the trusted store and `verifyAndPublish` primitives are implemented; the repository's isolation Codex candidate tool is already able to generate fixed scenario reports, but there is no full truth-checked trusted release call yet. T7 must still access a full release/host check of accurate identity and post-release production execution verification; candidate logs or successful connections cannot be considered complete.
- Old activation tests retain behavioral assertions of "old boolean configuration cannot enable private protocols" and "do not probe old endpoints"; change obsolete "native not implemented" copywriting assertions to true migration/availability states.

### Controlled Codex candidate for T7

This round first delivers the independent temporary area candidate path of `scripts/native-execution-engines/verify-codex.mjs`.
Its Interface only accepts strictly verified test configuration files and new private output directories; the key is specified by the configuration
Environment variable reading does not accept arbitrary check results, scripts, production certification directories or release switches. Use the previously confirmed
CLI, real owned execution, SQLite restart recovery and approval/cancellation, Seam performs vertical behavioral verification.

The tool freezes the source code, related build products, executable summary and candidate profile/model/workspace by itself, and executes
Fixed connection, dialogue, binding recovery, cancellation and precise temporary command approval/denial scenarios, saving the original desensitization
journal, file results and child process final state. Configuration or identity drift, failure, and incomplete cleanup will not result in a pass.
Workspace out-of-bounds, file changes, target packages and other surfaces that are not actually covered must be clear `not_run`;
Connection probe's `configured_unverified` cannot be upgraded to authentication passed.

This increment only generates candidate reports, always `productionCertification=false`, `published=false`,
Do not call `verifyAndPublish`, do not change existing production access or user real configuration. When any required checks are missing
The exit code is 2, and the scenario or cleanup failure is 1; it can only be implemented separately after a complete fixed check and resources are available.
identity-bound trusted release and post-release acceptance of production requests. Candidate tool delivery does not constitute completion of T7.

Fixed production HTTP normal conversation admission denial candidate check under isolation embedded boot: on the same private temporary root
Store explicit v2 workspace authorization and native binding within, query availability via HTTP and submit the conversation,
Check for explicit rejections, persistent inputs, and zero-native task submissions in the absence of trusted acceptance. Close using existing startup dependencies
Browser broker, uses a credential parser that does not access the system keychain and explicitly logs its degraded status;
The full default launch is still not accepted. This check does not inject target, installation probes, or accepted evidence.
No model request is sent, and no new layer of duplicate Store callback packaging is added.
Result only as `candidateObservations.productionRejection`; full production/resource access vs.
Successful acceptance of release/host still retains `not_run`. The production target currently uses `openai`
modelProvider, already owned by `cliproxyapi` Candidate success cannot be inferred as success of the production configuration.
Standalone rejection receipt for native Codex 0.158.0 obtained: availability interface return
`native_execution_verification_missing`, public SSE returns explicit error text; canonical
The input and prepared request are related consistently, Thread is failed, Turn is still open, and has not been created.
Run/WorkUnit/Attempt/native submission. Temporary service stop, listener shutdown and root directory
Removals are checked; only version detection is run, no real certifications are read or model requests are sent.

### Key implementation constraints for T3/T4

- `captureWorkflowStartOwner` is captured during the preparation period; `commitWorkflowStartReady` must be successful before releasing ready; `assertWorkflowRunAdmission` is immediately adjacent to the execution capability call to avoid intermediate await to expire the access.
- Run/WorkUnit/Attempt, canonical Thread/Turn and the current concurrency/lease model are still used, and no session system is added. Check whether native shunting skips the necessary preparations for ordinary dialogue persistent input and the current main line, and does not impose Pi provider preflight on native.
- The existing Run corresponding to the idempotent key must be identified first; preparation failure cleanup cannot overwrite another requested thread, subsequent owner or attempt.
- The native target reports meaningful progress and approval wait through typed observer; the current owned execution already has an approval-wait callback that can be reused. The heartbeat itself cannot reset idle.
- The heartbeat uses the current attempt fence to renew the lease; the hard clock uses the mainline monotonic clock and pause rules. The cancellation/timeout reason is passed to the owned process through ActiveRun stop intent, and late success cannot override the cancellation.

### Key implementation constraints for T5

This round of new source code verification confirmation: `HostAttemptCompletionRecord.effectCoverage` only accepts `pi_no_tools_v1` / `pi_tracked_tools_v1`. Therefore, you cannot just add a fencingToken, nor can you return true to the existing boolean verifier to pretend that native is Pi without tools.

The existing Core completion mechanism needs to be incrementally extended:

1. Add clear native completion observation type/version, persistently associate the original run, workUnit, attempt, runtime, fencingToken, native submission and execution selection; Core reviews the journal by itself.
2. The local execution master lifetime, process and protocol lifecycle, output/approval callbacks, and Host executor must all be closed and drained before drained can be declared.
3. Native submissions, approval responses, and Host action/operations must have complete inventory and final results; operations that are still pending, unknown, stop_unconfirmed are not settled.
4. Codex/Kimi's native process exit cannot alone prove that all side effects have been completed; OpenClaw's native ACP process exit in particular cannot prove that the remote agent has stopped. There must be applicable remote terminal status confirmation, otherwise it remains unknown.
5. Integrate new completion evidence into stop-evidence and resource release veto; no longer unconditionally release lease/semaphore first in native finally.
6. Clarify the order: close the callback entry → drain execution and writing → end the main lifetime → wait for the Core to complete the persistent verification → clean up according to the current fence → terminal subsequent callback. Avoid loops where afterRunTerminal waits for completion, and completion waits for it to return.
7. The data structure upgrade only performs incremental migration and is compatible with old Pi records; old native history records remain unverified if they do not have original certificates, and "verified" is not added through migration.

### Entrance coverage for T6

| Entrance/scene | Adaptation requirements |
|---|---|
| Normal conversation | Create a complete binding from a supported selection entry and pass it through api-client / daemon; Run and Thread/Turn have the same ownership |
| Queuing guidance / interrupt redirect | Inherit source binding and lineage; start the next run after the barrier passes; explicitly block permission or profile changes, and do not secretly change accounts/models |
| workflow | Start, cancel, retry and subsequent takeovers comply with the latest owner/CAS; the engine will not be declared available for workflow before passing the scene acceptance |
| Other creation portals such as companions, channels, automations, etc. | Verify binding and authoritative sources one by one; existing Pi behavior returns. Unconnected native scenarios are clearly blocked, and the support scope is automatically expanded without successful registration |
| Engine Settings / Workspace Strategy | Continue to use the current setting portal to display migration, connection and executable status; only allow the selection of default items with corresponding capabilities, and do not add a second set of setting portals |

## 5. Acceptance Matrix

| Acceptance Group | Behavior that must be demonstrated | Existing test basis/proposed scope |
|---|---|---|
| Default production combination | Do not inject enabled registry; 3 natives have correct descriptions, reject if profile/acceptance/workspace authorization is missing; enter the specified target when valid trusted input | `run-execution-binding`, `runner-acceptance`, `runner-settings-availability` |
| Retiring the old entrance | Any combination of enabled/endpoint/readiness cannot trigger the old fetch/run; the new native does not use the old service; the old request will get a migration prompt | `external-runner-activation`, supplementary migration of HTTP routing behavior |
| Policy migration | v1 external authorization does not automatically upgrade; empty allowlist prohibits all; old default needs to be migrated; v2 CAS conflicts retain user selection | core/contracts + `runner-settings-availability` + Web workspace policy |
| workflow ownership | The target call of the invalid/cancel/takeover owner is 0; the effective ready is correctly associated; the old callback cannot release the lease of the new owner | `workflow-retry-ownership`, `workflow-start-lifecycle`, Core start ownership |
| Idempotence and threads | The same request is only started once; the original Run, thread.activeRunId, status and resources remain unchanged; concurrent repetition is also established | Supplement deterministic concurrency testing in binding tests and real SQLite fixtures |
| Supervision | Heartbeat renewal, event/heartbeat clock separation, idle/hard, approval waiting pause/resumption, cancellation of late result protection | `runtime-supervisor` and extraction module behavior test, use controlled clock to avoid actual waiting for dozens of minutes |
| Native completion evidence | No side effects/tracked operations can prove completion; unknown remote results, incomplete approvals and late writes cannot be settled; reopening the database can be independently reviewed | Core completion/native journal + Codex/Kimi/OpenClaw owned execution |
| Guiding continuation | The production continuation function is actually called, and only one successor is generated after normal/failure/cancellation; binding/revision/model/lineage is correct | `interventions` corresponds to the test, binding integration test; cannot just assert the request for reconstruction |
| Pi mainline return | Normal dialogue, approval/user input pause, workflow, restart recovery, thread and Host effect protection maintain original semantics | Affected existing Core/daemon full test group |
| Products & Resources | Saving, detection, migration, default selection, deletion/invalidation, queuing guidance and stopping are operable on the real UI; error status does not pretend to be successful | Existing Web/IPC testing + real browser/Electron interaction, screenshots, console inspection |
| Actual platforms and engines | Each declared supported engine × platform/architecture × workflow surface has real results | Independently records source code/configuration/executable summary, account authentication facts, run/cancel/restore and packaging evidence |

Implementation build and test sequence:

1. Compile the affected contracts/core/daemon/api-client/Web/Desktop in dependency order; run the directed regression of the corresponding task first.
2. Run full test suite of affected packages and Pi mainline regression after control surface changes have stabilized; do not repeat expensive checks for no changes in lieu of missing scenarios.
3. Generate a complete web bundle and then run the Desktop packaged resource test to eliminate the previous round of missing `apps/web/dist/index.html` precondition problem.
4. Do actual UI and native engine candidate acceptance; verify current host and Windows/macOS target combinations respectively. Combinations for which platform resources are unavailable remain unaccepted and PASS is not forged.
5. If formal signature/release, real account or external service operation is required, it shall be carried out according to the actual authorization scope at the time of implementation; these actions will not be triggered in this plan.

The results of the last round of orientation were that 552 out of 557 items passed, 4 old entry contracts failed, and 1 web product prerequisite was missing. This result belongs to the original snapshot and cannot be used as evidence of passing the repair in the future. Post-implementation verification must be re-run and the results documented at the end of the paper and in the independent verification documentation.

## 6. Segmentation, rollback and completion definition

It is recommended to form reviewable changes in batches in the order of T0 → T1 → T2 → T3 → T4 → T5 → T6 → T7; tests are submitted with corresponding fixes. The expected failure of T1 can be confirmed in the isolation copy first, without releasing the red light test to the mainline separately. Intermediate states that still rely on interpretation of old data cannot be published as available.

Before implementation, save the current complete workspace, covering staged, unstaged and untracked source code, and verify the manifest/hash; creating a clean worktree will not take away the existing 472 file implementation and cannot be mistaken for migration. Do not clean up old branches or worktrees, do not move `native/engine-supervisor/target/`, etc. before generating products.

| Risk/Change | Fallback Methods and Boundaries |
|---|---|
| Supervised extraction introduces Pi regression | Corresponding code batches can be withdrawn independently; the native execution closed state is retained, and the original semantics of Pi are restored first |
| Native profile or verification mismatch | Disable this combination, keep configuration/logs and re-verify, do not switch back to the old endpoint, do not replace the account |
| JSON Policy v2 | Preserve pre-migration snapshots and previews; avoid old programs from misunderstanding new native authorizations, and fall back to configurations that have been verified for compatibility and where the old portal has been disabled |
| SQLite completes incremental upgrade of evidence | Prioritize forward repair or close native admission; you cannot directly downgrade the active database or delete new columns/records. Use consistent backup when recovery is needed, and process new data after backup separately |
| The results of running or external side effects are unknown | Retain blocking and precise ownership, do not automatically retry, and do not release resources in advance; code rollback cannot undo external operations that have occurred |
| Retire the old portal | The old portal is not restored by default; even if the application version is rolled back, the old enabled/endpoint activation configuration will not be automatically restored |

Finished in two layers:

- **Source code adaptation completed:** 5 reviewed functional defects have positive regressions, the old entrance is retired and the migration agreement is consistent, there are no unexplained failures in related builds/tests, there is no behavioral regression on Pi, and the native combination that is not accepted is clearly closed.
- **The corresponding engine is officially available:** On the basis of the above, the target platform and actual scenarios have been accepted through real operation, cancellation, approval, product, recovery and applicable packaging, and traceable and credible evidence has been written. A certain engine or platform is passed and other combinations are not pushed.

## 7. Main source code verification entrance

- [Default daemon combination](../../../../packages/daemon/src/index.ts#L490) and [Old remote registration](../../../../packages/daemon/src/runtime/external-runners.ts#L65).
- [Native run offload](../../../../packages/daemon/src/features/runs/native-run-dispatcher.ts#L123) and [Native protocol target](../../../../packages/daemon/src/features/execution-engines/run-target-dispatcher.ts#L46).
- [Workflow Startup Access](../../../../packages/daemon/src/features/runs/workflow-step-start-admission.ts#L7) and [Mainline Operation Supervision](../../../../packages/daemon/src/features/runs/orchestrator.ts#L1857).
- [Trusted Execution Acceptance Determination](../../../../packages/daemon/src/runtime/runner-acceptance.ts#L22) and [Existing Workspace Policy Preservation](../../../../packages/daemon/src/runtime/runner-settings.ts#L133).
- [Current Pi Completion Evidence Type](../../../../packages/core/src/host-attempt-completion-types.ts#L4), [Core Completion Evidence Verification](../../../../packages/core/src/storage/sqlite/host-attempt-completion-store.ts#L30) and [Stop Evidence Projection](../../../../packages/daemon/src/runtime/work-unit-stop-evidence.ts#L6).
- [Guidance continuation barrier](../../../../packages/daemon/src/runtime/continuation-source-barrier.ts#L6) and [Resume request reconstruction](../../../../packages/daemon/src/features/runs/run-intervention-continuation-request.ts#L76).

## 8. Implementation progress

- [x] T0: Baseline snapshot, design changes and implementation plan implemented.
- [x] T1: Failure behavior is first red and then green, covering attribution, idempotence, supervision, completion evidence, retirement and migration.
- [x] T2: Native catalog, trusted acceptance admission, old endpoint execution/detection retirement, and policy v2.
- [x] T3: workflow owner/ready CAS, precise failure cleanup, native and normal Pi idempotent replay.
- [x] T4: Pi/native shared monotonic clock supervision, activity/heartbeat separation, approval suspension and cancellation.
- [x] T5: Natively complete inventory, journal independent review, 175 incremental migration, emptying and resource veto.
- [x] T6: Source code implementation of binding/permission/lineage inheritance, normal dialogue and editing, FIFO, setting migration and availability projection; the complete acceptance of the real UI belongs to T7.
- [ ] T7: Overall acceptance and completion of audits on a demand-by-demand basis.

The final incremental discovery and fix was the problem of random IDs leading to FIFO reverse order and missing historical replies when joining the queue in the same millisecond; the list, claim and historical boundaries were unified sorted by `created_at, rowid`, and no new database migration was added. Latest additions return 246/246 passes, including native/normal Pi conversations, binding and authorization revocation, approvals, and channel/private chat FIFOs. Complete Web 572/572, Pi runner 407/407, contracts/api-client 197/197, Desktop IPC/resource fixture 35/35 passed; these are evidence within the scope and do not mean that the entire repository and the real platform have been accepted.

Subsequent supplementary checks: CLI build and 83/83 test, 6,781-key directory check/compile in 55 languages and 15/15 test, post-translation Web build, public scanner 11/11 test, 5,396 file public check and related daemon 113/113 regression all passed. The 2,968 new translations in 53 directories are from the repository's machine translation scripts, and the original translations are retained; this does not mean manual review on a language-by-language basis.

The full Core `test:ci` from the previous snapshot passed 3,594/3,594 (with nested tests, zero failures/cancellations/skips). In the end, the four daemon shards achieved the complete TAP final state, with 6,489 passes, 15 failures, 2 cancellations, and 7 skips; this is not a full pass. 17 non-passes are attributed: 11 are also reproduced on immutable main, plus 2 old exact RGB assertions and 4 time-sensitive tests. Image assertions take an RGB tolerance of 1 by independent reference, alpha remains the same on a value-by-value basis, and no corrupted image, orientation, or safety assertions are removed. In the final nine-file recheck, 295 passed, 0 failed, and 5 were canceled; these 5 items are all in the Kimi terminal file. The complete file then passed 28/28 with the original assertion/original deadline after other test workers stopped. The original failure result will be retained, and overlapping reruns will not be counted as one full green; see the acceptance record for complete attribution. The daemon log that was interrupted earlier only records the historical part.

The new moderation notification and reserved local environment approval adaptation of the real Codex 0.158.0 have been completed, and related regressions are 217/217. In the end, the actual dialogue on the source code, database reopening and binding recovery, cancellation, and a precise temporary command approval were all passed. This result is macOS arm64 candidate execution evidence and does not automatically form production certification, nor does it prove true fileChange or other engines/platforms.

Two subsequent real fileChange retests of separate temporary workspaces produced no tool events, file approvals, or target files, despite the turn/submission being completed. The assistant response can be classified as tool unavailable/unexecutable, but does not corroborate the CLI's tool exposure. This aspect of the model continues to be unverified; no shell, root extensions, or networks are approved, the two temporary profiles and all child processes have been cleaned up, and the production code has not been modified to pass.

After continued review, existing failures in 11 main lines have been implemented and fixed: the test uses real start/stop and store ownership; the startup recovery logic adapts to the order of "obtain custody and fencing first, then resume Run". Only evaluation runs that completely match the startup lost chain and atomic final state auditing can be retained. Executions that are being canceled or have incomplete evidence will not be restarted. The final four files 115/115, the restart complete file 41/41, and the other four complete files 26/26 all exit0, with a total of 182 regressions passed; the previous full failure record will not be rewritten, nor will the latest complete Core/daemon be declared to be fully green.

Read-only diagnostics confirm that the directory for Codex 0.158.0 is missing gpt-6.1-sol metadata. Then only the private candidate input is changed to gpt-6-sol whose directory has declared apply_patch capability. Under the same provider, the same prompt/approval rule, and the same readOnly/network=false boundary, the only real turn completes accurate temporary file approval, writing, and persistent final state, exit0. Production certification remains false and does not roll out to other models or platforms.

Claude Agent SDK and sharp/libvips have been replaced and removed from declarations/lockfile; current license checks pass, no exemptions are added. Claude uses an isolated promptless exposed CLI probe, which still only indicates configured_unverified. Images use own Rust helper with actual decoding, orientation, ICC→sRGB and safe output, preserving bytes/pixels/processing cutoffs and cancellation; 18 active Rust dependencies use audited MIT/BSD3. Repository Rust debug/release received 17 passes each; CMS/4:2:0 value difference and platform boundary writing [dependency substitution record](../native-execution-engines-license-review.md).

The final Chrome temporary workspace has verified migration confirmation save, native blocking/ready, send/reply and post-undo blocking; the distributor only receives the correct binding once, and no additional calls are added after the revocation. The captured console warning/error is empty, and there is no outer overflow in the 1920×958 setting and input interface. This is UI evidence of a production daemon/SQLite with a simulated dispatcher, and does not represent real model execution in the browser or Electron acceptance. After adding the dependency source check, the image helper has been successfully rebuilt; the permission, public security and documentation checks have passed.

Native desktop patch check: The current Main, preload and Web builds all exit0; the complete Main remains unstarted because it registers the user browser component and does not have a ready-made skip switch. The first two times the quarantine harness did not get a window, a record of the failure is retained; it cannot be attributed to a product or environmental defect. Then only the external harness top-level waiting for ready is changed to callback scheduling, and a 1440×920 real window and isolated daemon can be obtained in a single startup, and the production source code and construction remain unchanged.

This Electron candidate has actually saved the IPC through the engine list/configuration, confirmed the migration and persisted it, disabled sending after filling in the content; and the blocking prompt disappeared after the simulated availability was turned on. The migration screenshot is still in the saving transition state, and the final drop-in has been verified, but the visual state after stable saving has not been accepted. There are still zero dispatcher calls, send/reply and revoke not yet verified. Playwright hides the checkbox timeout causing driver kernel reset, and then observes EPIPE, which is classified as a harness/driver pipeline life cycle issue, and the complete trigger chain is not isolated; there is also development of CSP warning and interrupted page-error collection, and the console cannot be claimed to be all zeros. Native input then explicitly returns Mac locked/human input detected, requires user to manually unlock, and related interaction has stopped. Not automatically unlocking, changing security settings or restarting the app to bypass restrictions. See the acceptance record for detailed evidence, attribution and cleanup.

Subsequent rerun of two complete packages on frozen v3 source/build: Core 3,602/3,602 passed, exit0, zero failures/cancellations/skips; daemon total of 6,515 items, 6,508 passed, zero failures/cancellations, 7 skips, exit0. 6 Windows native supervisions and 1 conditional fixture-child skip remained explicitly unverified. 692 source code items and 4,384 build items were matched item by item; no assertions, cutoffs, or filter tests were changed. The log portion of the Core that was originally interrupted remains intact; the new background runner saves the actual final state and exit code. The 38 A12 directories retained in the original test were first saved and verified, and then cleaned according to the precise path.

Subsequent delivery of [Controlled Codex Candidate Tool](../../../../scripts/native-execution-engines/README.md): strict configuration, direct native binary digests, source/real dist freeze, per-event certified configuration review, canned scenarios, and precise private directory cleanup. 11 tool/protocol behavioral tests and 145 CI public tests passed. The first real run misjudged the legal "native interrupt after rejection" as a failure; the original record was retained, the supplementary regression was first red and then green, and only the candidate validator was corrected, and the production execution was not changed. For the second time, on macOS arm64, Codex 0.158.0, and gpt-6-sol, the process was verified through connection, precise dialogue, library reopening, cancellation, command approval/rejection, and single file native modification; process/callback emptying, temporary area deletion, and user configuration/authentication unchanged. Report exit2, incomplete, productionCertification/published are all false. Full release, production/resource access, cross-workspace and signed package checks are not replaced by narrow scenarios.

For verification records, see [Acceptance Record](native-execution-engines-validation.md). T7 still has to collect Electron's remaining interactions and full Main, other real engines, full trust check orchestration/release and post-release production requests, target platform signature packaging, and multilingual human quality evidence. The two packages of complete automatic regression have obtained passing results, and the real fileChange has passed evidence of the current macOS/specified model candidate; it does not mean that the entire repository, cross-platform or official release acceptance has been completed. Native production portfolios lacking credible evidence continue to be blocked. There is no submission, push, modification of user configuration or migration of user database, and the original temporary patch/index entries remain unchanged. Unchecked options shall not be presumed completed; simulation testing does not replace real engine and platform acceptance.

### PR #564 Closing Review

The above pre-submission snapshots and acceptance results retain their original ownership. The user then authorized the submission and merge of PR #564; the code has been pushed to an independent branch, and the merge is still subject to the CI and review results of the final submission.

The remote review found that request-level tool limitations and systemPrompt/appendSystemPrompt were not fully projected to the native branch. Closure adaptation follows [Request Options Convention](../native-execution-engines.md#request-option-projection): Kimi caps request tools as native configuration and hosting policies and incorporates recovery identities; subsets of tools that Codex/OpenClaw cannot guarantee are explicitly rejected before probing and launching. Codex uses native system/developer fields; explicit system fields not supported by ACP are explicitly rejected. Ordinary ACP conversations retain typed preferences for tone/language, conveyed through independent, clearly marked user-level content, and continue to be inherited without impersonating the system level or writing back previously accepted input. This fix does not extend Gateway capabilities or modify user configuration. The complete regression results and source snapshot are separately recorded in the acceptance record and `pr-delivery/`, T7 is still not closed.
