# Joint implementation design of structured questions, native sandbox and Typed Transcript

Status: Included in the master plan; U0, U1-A, U2-P and U2-C Core atomic waiting slices have been verified; full delivery/pause recovery/UI/sandbox and joint acceptance have not been completed. This article does not pass certification as a whole.
Date: 2026-09-07
Implementation baseline: 284f8c3c05f468a256adb4cee64c4455da834a4b
Remote main at import: 44f48cf85e6218b1e07213de588222ef9a7719a8 (verified during import)
Remote main rechecked: 7679003189711eaceb1f57ef39f2c8937f22a215 (user authorization 4 commit integration; no-commit merge retained with WIP, consistent with ls-remote again on 2026-09-07)
Scope: Users requested that "Confirm Ling Sandbox and Codex processing methods" and "Find Codex problem description" should be processed together with the current plan.

The overall entry is still [Typed Transcript Implementation Plan](plans/conversation-codex-style-transcript-implementation-plan.md).
Platform details are managed by [Native Sandbox V1](../platform/plans/platform-native-sandbox-v1-implementation-plan.md);
[local query capability](plans/channel-execution-capability-integration-plan.md) and
the [Context Snapshot Detailed Design (§22)](conversation-typed-transcript-detailed-design.md) have independent implementation responsibilities.
This article only has the details of structured questions and cross-plan seams, and no longer replicates the platform implementation algorithm or renumbers the original G/K acceptance thresholds.

## 1. Sources, existing capabilities and clear differentiation

- There is a design document for the sandbox task, and the source baseline 8b259da0 is the ancestor of the current implementation of HEAD. Just include it in the document.
  No need to merge old task branches, and no need to overwrite the approval/UI WIP of the canonical workspace.
- The latest round of questioning tasks only has in-session plans, which have not been placed or implemented. This article turns it into an executable design.
  Session source task ID is 01a073fe-b7cf-7832-8d2e-4d4a1ad1adcf; scenario round
  01a077d1-3330-71f2-89e8-f9b9875aadc5. The screenshot title is only a location clue and does not grant additional permissions.
- contracts/conversation-continuity already has canonical item, actor, visibility and domain refs;
  New capabilities extend closed sets and shared projections, so questions and answers cannot be stored only in component or runner memory.
- maybeStartNextRunInterventionContinuation of daemon/features/runs/interventions is currently checked first
  isTerminalRunStatus(sourceRun.status), non-final status is returned directly. Required questions cannot be applied directly to this queue.
- RunStatus of core/run-types currently does not have wait-for-input semantics; attempt of runtime-supervisor-types
  There is also no safe yield semantics. This is a control surface project and cannot be completed by adding a pop-up window.
- The existing approval checkpoint, attempt fence, lease, continuation, and context snapshot are all reused.
  Do not establish a second set of authorization stores and do not grant the model the ability to fill in other Agent identities.
- The RuntimeApprovalDialogQueue referenced by another task belongs to the canonical workspace and has not submitted a WIP;
  The current recovery branch still has RuntimeApprovalComposerGate/ApprovalDecisionDialog. Combine the interface with actual
  Wiring, no components that do not exist are imported, and colleagues' approval migrations are not rewritten in this round.

## 2. Unification principles and scope

Three types of facts are strictly separated:

| Facts | The only authority | Does not mean anything |
| --- | --- | --- |
| User choice, addition, or clarification | Persistent questions, answers, and answerers | Not equal to file/network/execution authorization |
| Operation permission and effective permissions | Host approval, grant, current effective policy | Does not mean that the operation has been executed successfully |
| Actual execution and completion | Atomic ExecutionAction, RunEvent, Completion Gate | Not inferred from questions answered or batch number |

Ordinary conversation, private chat, channel root/topic/branch, depth-1 child use the same question renderer, answer window,
To-do lists and status rules. Private chat only allows the current real participant, and no issues related to Agent will occur.
The channel only provides additional source participants, dependencies, and team-level pending responses.

Questions belong to one logical task and one questioner by default. Source run/attempt is the audit identity, continued by run/attempt
It is a separate delivery target, and the attribution is not "migrated" by modifying the original problem source. Answers are not broadcast by default; share decisions explicitly
The dependency graph, same scope and visibility must be verified by the Host, and cannot be automatically merged based on similar text.
The Agent name will not be stacked repeatedly when there is already an avatar; the source, task and waiting reason must be accessible and presented in details/tooltip if necessary.

## 3. UserInputRequest and answer contract

Host generated or validated fields:

| Field Group | Required Information |
| --- | --- |
| Identity | requestId, requestVersion, statusRevision, toolCallId, idempotencyKey |
| Scope | workspaceId, threadId, turnId, sourceItemId, visibility |
| Question source | participantId, workUnitId, workflowStepId, sourceRunId, sourceAttemptId, attempt fence |
| Question content | questionId, prompt, optionId/label, allow free input, whether answer is required, schemaVersion |
| Wait semantics | optional or required; Host-validated dependent work refs |
| Authorization association | Nullable approvalRequestId, operation fingerprint, scope/policy reference; the model must not construct effective authorization by itself |
| Historical association | sourceRefs, acceptedSnapshotId, preparedRequestRef, supersedesRequestId |
| Status | pending/answered/skipped/cancelled/expired/superseded; createdAt/expiresAt/resolvedAt |
| answer | answerId, requestId/version, optionId or text of each question, answeredBy, answeredAt, payloadHash |

The first version supports single selection and free input, without multiple selection, complex forms or file uploads. Number of questions and text length in contracts
A unified upper limit is set, and tools, APIs and UIs share validators; unknown fields, duplicate IDs, unknown options, and required and missing fields are all rejected.
Fixed upper limit for U0 protocol slicing: 1–3 questions per request, 0–4 options per question (free input must be allowed when no options are available);
The ID is 1–128 ASCII letters/numbers/dots/colon/underscore/hyphen with the first character being a letter or number, prompt at most
4,000, option label up to 500, free answer up to 8,000 JS UTF-16 code units. No implicit truncation,
Type conversion or whitespace normalization; reject blank answers and illegal control characters. required Wait for at least one required question.
The model tool only accepts schemaVersion, waitMode, questions; ownership, grant, dependency and approval associations are handled by Host
Fill it in separately and cannot stuff it into tool parameters. The answer interface only accepts requestId, expectedVersion/expectedStatusRevision,
idempotencyKey and explicit option/text answers; self-reported fields such as answerer, status, delivery or approval decision are not accepted.
A pure validator is not an authorization/idempotent/deliver; the Host must still validate access, within the transaction CAS, and in the full request state
Check the original expiration time. Identical submitted retries are performed by the store reading back the first persistent receipt before pending-only verification.
Do not execute the request repeatedly or treat different payloads as idempotent just because the request has been answered.
The problem content cannot be rewritten in place after it is published; revisions create new versions/new records and are explicitly superseded, and old window submissions return conflicts.
The default pre-selection is not submission; the default option cannot be used as the user's answer after timeout. Required questions do not provide an implicit skip.

Commit requires expectedVersion/statusRevision and idempotencyKey. Read back the first result with the same key and payload;
If the same key has different payload or a different answer has been answered by others, 409 will be returned and the original answer will not be overwritten.
The user identity is determined by the authentication context, and body self-report answeredBy is not accepted.

## 4. Persistence, API and reliable delivery

It is recommended to add three types of SQLite records: request, answer, and delivery in the problem area. There are additional records when explicitly sharing the problem.
dependency relationship record. The problem schema is a bounded, versioned aggregate that does not create a new business system for each button.
This is not a UI batch table, nor does it replace conversation_items or the existing approval table.

Required unique constraints/indexes:

- request: scope + sourceAttemptId + toolCallId + idempotencyKey unique;
  threadId/status/createdAt and sourceRunId/sourceAttemptId can be indexed and queried.
- answer: requestId/requestVersion unique; answer idempotent key is checked together with payloadHash.
- delivery: answerId + validated consumer identity unique; pending/nextAttemptAt can be claimed.
- dependency: requestId + logically dependent ref Unique; it is prohibited to cross workspaces or form a waiting loop.
- All foreign key, transaction rollback, database close and reopen, and two connection concurrency tests are included in U1.

When creating an issue, the same synchronization transaction writes the request, canonical request item, and revision/invalidation facts.
When answering, the same sync transaction executes CAS, writes answer, canonical answer item, delivery/outbox, and notifies revision.
Send SSE/wake-up scheduler out-of-transaction. SQL transactions must not be held across models, files, networks, or runner awaits.

API/client semantics: list/get within scope; Host-only create/supersede; authenticated submit/cancel;
Stable paging cursor; 404 does not leak the existence of other scopes; 400 is a format problem; 409 is a version/status conflict;
410 is an expired visible request. The specific route is connected to the existing daemon routing convention, and no new public helper port is added.

There are two states: answer saved and submitted. delivery at least differentiates between pending, claimed, applied, failed,
obsolete, saves claim lease, retryAt, targetRun/attempt and last error. The UI can be displayed after successful submission.
"The answer has been saved, waiting for the task to continue", and it cannot be declared in advance that the Agent has received it.

Delivery adopts retryable sending + receiving side idempotent, and does not guarantee cross-process side effects naturally exactly-once.
The answer/delivery identity is bound to a unique continuation, and the checkpoint is atomically associated with the consumption tag;
After the process crashes, check if there is a successor first, and do not create a second run or replay the completed write/output.
When the side effect result is uncertain, it returns to clear recovery blocking and cannot automatically rerun the entire task.

## 5. Runner suspension, directed recovery and multi-Agent

    Pi/Agent asked a question
        -> Host verifies and persists request + canonical item
        -> optional: continue to work independently
        -> required: Reach the tool safety boundary and save the checkpoint
             -> fence old execution, release lease/process
             -> logic work waiting_for_input
    User Submissions
        -> CAS save answer + delivery
        -> Verify issues, dependencies, cancellation status and current permissions
        -> claim only continuation
        -> new attempt/association run + new freeze input
        -> Atomic execution evidence
        -> Fan-in/TerminalReport is allowed only when required evidence is present

Physical execution and logical work must be layered. It is recommended that Run/Attempt add yielded (safely yielded) results,
Logical WorkUnit/Turn/necessary workflow step shows waiting_for_input. yielded only represents old execution resources
It has ended, not success, failure or user cancellation; its end shall not issue a success report or trigger the automatic continuation of the ordinary terminal goal.
The new execution is explicitly associated with the parent run and answer refs via continuationReason=user_input_answer.
This set of state names and exhaustive consumers must be implemented after contract gate/U0 is locked and U2 is red tested; it cannot be just front-end mapping.
It is necessary to separate the two predicates "resource has ended" and "business has been completed" and audit each terminal handler.

The suspension protocol must ensure that the old execution meets the resume conditions and fencing takes effect before marking yielded/releasing execution rights.
2026-09-09 The user has confirmed that the cancellation will be terminated by best effort; cancellation does not mean safe surrender. Overlapping writes are still prohibited when stop is not acknowledged
and automatic successor; leader exit/pipe closing cannot be used to pretend that any descendant stops. See [Confirmed Boundary](plans/channel-seven-execution-closure-plan.md) for details.
Runners that do not support safe relinquishment return runner_unsupported; a saved checkpoint cannot be faked.
During the waiting period, no SQL transactions are held, no semaphore is occupied, and no repeated questions are asked through scheduled restart of the model.
There are unconfirmed side effects that cannot be wrapped into safe checkpoints.

The optional answer can be saved immediately, but will only enter the context at the Host's explicit safe continuation point. Source work completed/cancelled,
When the request is superseded or the consumer is no longer valid, delivery is marked and new tasks are not automatically started.
If the user still wants to continue, they should explicitly create a new follow-up instead of resurrecting the old attempt.

The waiting propagation of multiple agents is based on the actual dependency refs; if A must answer, only A and the steps that depend on A will be stopped, and independent B will continue.
Fan-in retains "waiting for user input, missing evidence of A", and does not count answer or yielded as completion evidence.
Required questions cannot be bypassed, skip/expiry must return to an explicitly blocked/recoverable state, and do not continue silently.
The target mode adopts the method of waiting for the stop reason to be entered. It does not automatically retry as a failure and does not repeatedly prompt.

## 6. Interface with N03, Sandbox and Host capability

- N03 accepted snapshot represents the accepted canonical input; prepared request represents materialization/config
  actual request after freezing. Later answers do not modify the old snapshot, but continue to create a new snapshot and reference answer/request and the original checkpoint.
  There can only be one prepared result concurrently; restarts cannot resample history to pretend to be the first input.
- The snapshot records the original policy for auditing and is not a permanently valid grant. Re-validate revocation, expiration, scope,
  attempt fence and backend readiness; permissions must not be restored from the old snapshot when the historical grant has been revoked.
- Normal answers only update the specified work context. Issues involving permissions must be bound to the approvalRequestId created by the Host and
  Unchanged operation/scope fingerprint, submit to the existing approval decision handler; avoid repeated inquiries,
  But approve/full_access must not be inferred from the free text "may".
- approval is authoritative; if the answer persistence and approval decisions cannot reuse the same transaction, add an idempotent coordination state, and add the idempotent coordination state to the approval result.
  Before submission, the permission will not take effect and the execution will not be continued. Stale approval returns an understandable stale status.
- The old permission does not apply after the operation's directory, parameters, patches, or network scope are changed. Compile only within authenticated scope
  ExecutionSandboxPolicy, policyHash are calculated by the Host and are not filled in by the model.
- Multiple agents share a restricted executor interface and do not share a variable grant set of directories, networks, or Windows accounts.
- host.local_network_info is still a named Host capability and independent authorization, no shell bypass, no repeated takeover
  Short-term capability of workspace-file viewer. Its return still goes into the existing atomic truth and privacy filtering link.
- Windows primary UAC is the platform initialization process; answering structured questions does not replace the system UAC, nor does it authorize account/ACL changes in this round.
- The secrets filled in by the user shall not enter the general Q&A text. Boot existing secrets channel when credentials are required;
  visibility filters consistently across issue lists, model context, display, copy, fork and results reports.

## 7. Shared UI and information density

Added new shared UserInputRequestRow, UserInputAnswerRow, UserInputDialog, and to-be-answered list controllers;
surface only passes scope/participant chrome and Host callbacks. The component name is implementation suggestion, which does not mean it already exists.

- canonical Add user_input_request/user_input_answer and domain refs, share projector/registry
  Exhaustive processing; cannot be disguised as commandExecution, assistant summary or approval success evidence.
- request is an independent interaction protocol line, answer is the user source, and follows the user's right track; no additional Ling reply is created.
- The problem does not belong to the command/exploration batch; it is a batching boundary and cannot be hidden in the read count.
- Timeline displays the compact waiting status in situ, and click to open a window that can be closed. Close only collapses, not cancels the issue.
  Multiple questions display a scoped entry to be answered, which is selected by the user, without a series of pop-up windows grabbing focus.
- There is only one active mutation owner. Timeline/list can provide positioning entrance; the form only exists in the unified window.
  Do not put another set of Q&A text in the Composer, Inspector, and environment floating windows at the same time.
- The button before saving is disabled/aria-busy, and the draft will be retained if it fails. After the server receives the receipt, it will be converted into answered;
  If the delivery is not completed, it will show that it is waiting for delivery. You can check the reason instead of pretending that it is running.
- Focus, Escape, narrow screen, light/dark, reduced motion, mouse and keyboard all use existing UI primitives.
  Sensitive drafts do not write localStorage; they can be re-entered across refreshes, and persistent drafts are not used to extend the scope of privacy.
- Q&A retains the sub-Agent narration/tool interleaving order according to the real sequence. root display rows windowing,
  Disclosure and locator reuse existing solutions without mounting nested timelines.
- Copy uses the entire turn's public text size and hover/focus display; pending interactive controls/internal delivery errors are not considered
  Agent answers the text. If the final report cites user decisions, it only cites the visible answer source and does not count as execution verification.

## 8. Implementation sequence and module boundaries

Follow contract gate → evidence integration → canonical projection → shared rendering/surface migration → recovery and completion → packaged acceptance. T0–T6 are sandbox internal tasks,
U0–U5 are internal Q&A tasks and do not replace G-00–G-12, §6.3, and K-01–K-07.

| Sequence | Work Packages | Main Modules | Exit Evidence |
| --- | --- | --- | --- |
| 1 | contract gate / U0 + T0/T1 contract lock | contracts, core policy/state, native helper protocol | state consumer list, red test fixture, upstream dependency and license; restore without extending rights |
| 2 | evidence integration / U1 question and answer field storage | core/sqlite, contracts | CAS/unique constraint/rollback/reopen/two connections, canonical publication and outbox red → green |
| 3 | evidence integration/recovery and completion / U2 safe transfer and U3 delivery | daemon/runs, runner-pi, runtime supervisor, N03 | wait without deadlock, lease/fence, only successor, new frozen input, late callback rejection |
| 4 | evidence integration/recovery and completion / T2/T3/T4 platform and tool takeover | daemon/sandbox, native, runner extensions | macOS/Windows build, no host bypass for commands and files; permissions/cancellation/network evidence |
| 5 | canonical projection/shared rendering/surface migration / U4 + T5 shared UI | API client, projection, shared session, settings | Three surface/child same components, only decision-making entrance, real readiness, consistent refresh/copy/privacy |
| 6 | recovery and completion/packaged acceptance / U5 + T6 joint acceptance | Full-layer regression, Desktop/CLI, platform test entrance | Original G/packaged/K + new U/S matrix item by item associated with the same version evidence |

### 8.1 U0 Q&A content protocol slicing (2026-09-07)

- [x] contracts Add user-input.ts and user-input-validation.ts; only add public exports and retain existing WIP.
  Implement bounded radio selection/free input, closed set fields, version and explicit submission, required answer/option/expiration verification, and return values separated from the original input.
  The model cannot provide Host owner, grant, approval, or dependency fields; the validator does not grant permissions and does not initiate execution.
- [x] The initial 20 items failed → passed; another red test of non-enumerated unknown fields was used to reproduce and the whitelist bypass was fixed.
  In the end, 24/24 special projects, 74/74 contracts in full, build:ci/typecheck:ci passed, and there was no skip.
  The two newly compiled modules have line/function coverage of 100% and validation branch of 97.40%; not end-to-end coverage.
- [ ] U1 has not yet been implemented when U0 is verified in this section; see §8.2 for subsequent atomic storage slicing progress. U2 safe yield, U3 directed recovery,
  Acceptance of U4 shared UI, U5 and original U/S/G/K/packaged has not yet been completed. There is currently no new Run/Attempt state.
  This prevents existing terminal handlers from misjudging business success by simply adding enumeration.
- [ ] U0-S running status consumer audit has not been completed. Confirmed that linkage is required:
  TerminalAttemptStatus of runtime-supervisor-types, terminal state recovery of daemon/runtime/supervisor,
  finally/afterRunTerminal of runs/orchestrator, terminal-only queue of runs/interventions,
  commitChannelWorkflowStepFinalization and goal/fan-in/cancel/delete paths for core/run-types.
  The core consumer has formed [detailed design of running life cycle](conversation-user-input-runtime-lifecycle.md) and completed independent read-only reverse review;
  Full state migration and API/UI consumer validation are still pending for full U2. yielded cannot trigger success/automatic continuation logic.

This round of evidence handover: output/user-input-contract-u0-handoff-20260907.md. The slice does not package/launch the App,
Do not reuse old QA packages to declare that new Q&A is available, nor equate pure content verification with cross-agent permissions or recovery verification.

### 8.2 Implementation Boundaries of U1 Atomic Storage Slicing (2026-09-07)

First implement question creation, scope reading, answer receipt, pending delivery record and cancellation. Add question/answer
Two canonical kind, whose payload only saves the domain ID/version, and the text is projected from the corresponding domain snapshot, no double writing is required.
assistant/user message; do not register the Runner question tool or create routes externally before UI wiring.
This slice only handles authenticated single askers; explicit shared dependencies, supersede/skip/expiry schedules,
The connection between delivery claim/ack and Runner still needs to be fully connected later, without a pending row to prove reliable consumption.

Create identity by real Run, source Item/Turn, WorkUnit/current Attempt fence and workflow participant
Check back to confirm, the model is not accepted to fill in ownership. Only active sources are accepted for the first creation. Repeated creations read back the original records.
Different content for the same attempt/toolCall or the same attempt/idempotencyKey is rejected. Read and reply with thread scope.
request/answer/pending record, canonical item and control-plane invalidation must be in one
BEGIN IMMEDIATE Commits within a transaction; any failure of INSERT or COMMIT results in a rollback, including the allocated sequence.
The answer Hash takes the standardized submission content, including the explicit version, idempotent key and answer; different payloads do not cover the first receipt.
Use existing secret detection to reject sensitive text that needs to be rewritten, and do not secretly desensitize the user's original answer to another accepted answer.

The automatic migration at this stage only adds the domain table and does not change the existing history row. Implementation and migration testing only opens temporary workspace;
Does not run the real QA daemon and does not touch the installed client database. The running state is still not yielded to avoid half access to the final state.

#### U1-A current source code result and remaining boundary

- [x] Added independent user-input-store-types, user-input-source, user-input-records, user-input-store,
  user-input-migration; sqlite-run-store and RunStore are only wired and do not push domain transactions into the orchestrator.
- [x] migration 131 Add user_input_requests/user_input_answers/user_input_deliveries three tables.
  request belongs to thread/canonical item, answer belongs to request/canonical item, and delivery belongs to answer;
  These attributions use cascading foreign keys to avoid leaving records to be delivered after deleting the ownership history. source Run/Attempt/consumer WorkUnit
  It is a historical lineage ID. Accepted receipts will not be silently erased due to clearing execution records; future consumption must re-verify that the target is alive and mark obsolete.
- [x] Implemented scoped create/get/submit/cancel/listPending, complete source fence, and transaction canonical
  publication/control-plane invalidation, CAS, equivalent idempotent readback. Answers are sorted by questionId specification;
  Failure of either write or deferred COMMIT rolls back the entire state and sequence. receipt is not marked delivered.
- [x] The source snapshot increases the consistency checksum; the red test proves that changing the participantId would have passed silently, but now it fails closed.
  checksum does not replace authentication or authorization. Reject if the question/answer contains existing secret detection hit content, pretend to accept it without rewriting it.
- [x] New canonical kind with ID/version only. Protocol message projection rejects both kinds; the old operation shows and
  terminal evidence projection does not take over them. The context/summary only indicates that the reference exists and does not guess the user's answer or grant permissions.
- [x] 20/20 SQLite specialization + 1/1 workflow source guard single test; Contracts 75/75; Core 529/529; UI-core 137/137; Web 216/216;
  Daemon related context/summary regression 40/40. Five packages of typecheck: ci pass, related builds pass, no skip.
  New storage module coverage: line 98.31%, branch 86.41%, function 100%; not end-to-end coverage.
  Source guard rejects workspace/participant/Run unmatched and non-running workflow steps to prevent late questions after cancellation.
- [ ] Complete U1 still lacks dependency, supersede/skip/expiry scheduling and receiver ACK; claim/lease/retry/partial obsolete
  Implemented in §8.11. No real workflow child Q&A/recovery evidence yet, U2/U3/U4/U5 will not pass as a result.
- [ ] Before registering a question tool or creating an external route, the question/answer hydration, context and summary within the scope must be connected at the same time.
  Consume and share Q&A renderer. You cannot let a reference-only placeholder enter the real Q&A and then lose the answer after being pushed to the water level by the ordinary summary.

See U1-A Handover (`user-input-store-u1-handoff-20260907.md`) for evidence and orders.
The app has not been repackaged, installed, or launched; the old QA package does not contain this slice. New U/S linkages are still all not_run.

### 8.3 U0-S consumer audit and U2-P Runner pre-fix (2026-09-07)

The [Runtime Lifecycle Detailed Design](conversation-user-input-runtime-lifecycle.md) completes the core consumer inventory,
Cancel /restart/fan-in/goal seam and next full implementation unit; independent read-only review confirms that answer cannot be put directly into normal
queue_followup. State closure migration, Core suspended transactions, typed yield, and full logical consumer testing have not yet been implemented.

The actual Pi SDK + memory SSE test reproduced and fixed three problems: requests were still sent after cancellation before startup, and two Host boundary errors were thrown.
The SDK continues to succeed even after swallowing it. Add the task-boundary module and Adapter minimum wiring, retain the first boundary error,
Recheck the stop signal after requesting the entry and payload hook. No new Run/Attempt states, Q&A tools, or publicly created routes.

Verified as 13/13 life cycle specialization, Runner full volume 51/51; Runner build/typecheck, Daemon typecheck passed.
New module line/function coverage 100%, branch 85%. Both single tool and dual parallel tool cancellations are pending cleanup;
Do not falsely report fire-and-forget abort as a reoccurring early closing issue, nor describe the memory transport as a true model/full HTTP acceptance.
See U2-P Evidence Handover (`user-input-runner-boundary-u2p-handoff-20260907.md`) for details.
Full U2/U3/U4/U5, sandbox and original packaged matrix are still not complete.

N03 prepared request, 7 failures of old Daemon and G-08 batch root windowing are still in the overall plan.
Not replaced by Q&A/Sandbox. Q&A recovery dependency N03; real command forward acceptance dependency available executor;
The batch atom children should be connected to the root window first and then test the intensive scene of Q&A/child.

Modules that can be advanced independently: UI batch, platform native backend, Q&A pure storage. But core/contracts, runner
The common entrances for wiring and context/continuation must be serialized. You cannot write a set of scope/attempt explanations for each of the three lines.
Only split opportunities are described here, no tasks are automatically created, agents are dispatched, or any branches are merged.

### 8.4 U2-C Core Atomic Wait and Consumer Boundary (2026-09-07)

Implemented migration 132 problem checkpoint, atomic physical yield/logical wait, fenced resource release,
Old execution event rejection on write, dedicated tardiness auditing, and turn/state presentation projection of verification checkpoints.
The completion of B in the same Turn cannot cover up the waiting of A; the independent sibling status and lease of workflows are not affected.
The first logical state change of the old runner cancellation has used the original fence.

Core 554/554 (including 25 suspended items), Contracts 75/75, UI-core 137/137, Web 219/219;
Daemon cancels isolation/audit 5/5, approval recovery/supervisor 9/9, relevant build/type check passed in this round.
For details, see [Runtime Life Cycle §7](conversation-user-input-runtime-lifecycle.md#7-u2-c-atomic-wait-for-slices-and-late-write-boundaries-2026-09-07)
and Evidence Handover (`user-input-atomic-wait-u2c-handoff-20260907.md`).

Still no problem tools open or routes created. Core cannot replace Host to prove tool/process stopped;
Typed Runner yield, logical wait for cancellation, restart, unique successor, frozen answer input and U4 real renderer still need to be completed.
Incremental fixes for captured hydration, execution event admission, and summary/terminal callback are provided in the next section;
They don't have an open question facility, and they don't have a Host/Runner safety pause done.
This section does not change the not_run of the U/S linkage matrix below, and does not replace the original G/K/packaged acceptance.

### 8.5 U2 captured fence / two execution entrances isolated (2026-09-07)

Accessed by user-confirmed full link: Host captures hydration identity; Core forces fence event INSERT
and status UPDATE; normal and approval recovery entrance; write the derivation summary only after the completion right is approved; the final state callback of the original identity and
New execution writes admission separately; old finally does not delete the new attempt's ActiveRun.
For complete boundaries and verification, see [Runtime Lifecycle §8](conversation-user-input-runtime-lifecycle.md) and
Handover evidence (`user-input-execution-admission-u2-handoff-20260907.md`).

Normal cancellation, timeout failure, and interrupt redirect must still be able to end/continue; old success/failure/cancel, old
Hydration schema and late rejection must not enter new executions. Only derive artifact/summary after atomic facts are approved,
Completion is not inferred from text claims, batch numbers, or summary file locations. Real suspension of the model with external tools is still handled by U2
The subsequent Host/Runner protocol is responsible for not enabling the question tool in advance because these tests pass.

### 8.6 U2 logic waits for cancellation of slicing (2026-09-07)

When the user cancels the work that has been safely yielded, Core atomically closes the corresponding WorkUnit/Task/step and wait, and retains yielded
Run/Attempt. HTTP/RPC returns logical cancellation results via typed inputWait, not via old execution write or abort
Touch successor. Accepted answers remain, unconsumed outbox becomes obsolete; claimed/applied/error consumer rejects.
There is regression evidence for same-round and different-round sibling isolation, transaction rollback, repeated requests, and SQLite reopen.
For details, see [Runtime Life Cycle §4](conversation-user-input-runtime-lifecycle.md#4-continuation-cancellation-and-resume) and
Cancel slice handover (`user-input-wait-cancellation-u2-handoff-20260907.md`).

Core 594/594, Electron embedded Node special project 54/54, Contracts 75/75, API client 51/51, Web type check passed;
Daemon 1480 pass / 7 fail, which is the same failure set as the front wheel. The app is not repackaged, and no real models or GUIs are run.
U2 pause coordinator, complete executor stop certificate, parent/fan-in/goal/recovery, U1/U3 delivery/only successor,
The U4 UI and the original G/K/U/S/packaged matrix still need to be completed, and this slice is not registered as U-09 linkage pass.

### 8.7 U2 Thread awaiting preservation (2026-09-07)

Fixed the problem of sibling's final state/restart failure covering the entire Thread waiting. Core shared waiting projection will be used without changing the three surface renderers.
There are regressions for same/different Turn, other activity execution, waiting for approval, corrupted checkpoints, nested transactions/commit failures, dual connection contention, and explicit unarchiving.
Core 611/611, Electron embedded Node 75/75, Web 219/219, Daemon 1484 pass / original 7 fail;
See Thread Recovery Handover (`user-input-thread-recovery-u2-handoff-20260907.md`) for detailed evidence and intermediate discovery of archived regressions.
Without running the real model or the packaged GUI, this local stop/start is not recorded as passing the entire U-04/SSE/recovery matrix.

### 8.8 T0 independent native protocol and construction entrance (2026-09-07)

A strict non-executable handshake and fixed toolchain build script for `native/sandbox/` has been established, without copying the OpenAI implementation.
macOS ARM64 Rust 5/5, build script 19/19, release real process handshake 19/19; macOS ARM64/Intel
All release links are completed, and Windows x64 only performs cargo check. 14 dependencies and 28 license texts entered the artifact manifest.
The helper does not perform any model tasks and explicitly reports executionSupported/enforcementReady=false.
This time, the tools were not taken over, the readiness/permissions were not modified, the platform was not initialized, and the app was not updated.
For details, see [Platform Plan §9.1](../platform/plans/platform-native-sandbox-v1-implementation-plan.md#91-t0-protocol-and-native-construction-of-slices-2026-09-07)
Interface with slices (`native-sandbox-t0-handoff-20260907.md`). Complete T0/T1–T6 and U2/U3/U4/U5 are still not complete.

### 8.9 T1-A immutable sandbox strategy compilation (2026-09-07)

Core adds an independent pure policy/path/verification/type module, binds the current execution and accurate calls, and rejects old grants, out-of-bounds directories,
Plan Mode write and read-only commands; single directory/network authorization do not replace each other. Keep the old approval restrictions and disable the verified switch.
Initial 36 items red→green; after completing 4 red tests for real lexical defects, special items 41/41, Core 652/652, and Electron Node 41/41.
Daemon's full 1484 pass / original 7 fail, no new failures; it is not a sandbox/GUI linkage pass.
For details, see [Platform Plan §9.2](../platform/plans/platform-native-sandbox-v1-implementation-plan.md#92-t1-a-immutable-strategy-compilation-2026-09-07)
with this handover (`native-sandbox-t1-policy-handoff-20260907.md`).
Host current authorization/path projection, one-time approved consumption, T2/T3 true execution, T4 full tool takeover and full U/S/G/K/packaged matrix are still not complete.

### 8.10 T2-A Real macOS verification and execution boundary failure (2026-09-07)

Added system Seatbelt command prototype, positive/selected negative smoke 17/17, CI single test 36/36;
Daemon 1520 pass / original 7 fail, no new normal return. There is no access to real approval, recovery execution portal or app.
Independent must-have probes have reappeared: stored workspace hard links can modify external sentinels; detached descendants continue to run after the process group is cancelled.
Therefore this slice is neither a complete filesystem boundary nor a complete OS-stop proof required by U2.
SDK idle, leader exit or process-group signal cannot be used to cancel the mandatory wait and start the successor.

For details, see [Platform Plan §9.3](../platform/plans/platform-native-sandbox-v1-implementation-plan.md#93-t2-a-macos-real-machine-backend-and-failed-boundaries-2026-09-07)
and physical evidence handover (`native-sandbox-t2-macos-handoff-20260907.md`).
T2-B's isolated execution area/controlled writeback and descendant life cycle plan need to be confirmed and verified first; do not weaken the acceptance of this slice without authorization,
Open capabilities, install additional virtualization components, or request system permissions. The original U2/U3, T1-B/T3–T6 and all matrices are still not complete.

### 8.11 U1-B delivery lease and recovery discovery (2026-09-07)

- The version, lease, retry, and stable successorRunId have been added to the existing user_input_deliveries, but no new table has been added.
  Supports scoped get/listDue/claim/retry, expired re-claim, successor verification and obsolete before cancellation; no Run is created and applied is not written.
- Get verification of durable wait, original source/fence, Task/step/parent workflow and canonical answer actor/lineage within the transaction.
  It will not be collected when the obligatory answer has not been safely surrendered or the optional has no continuation point; archived, canceled, final, and replaced consumers will not be revived.
  Old tokens, clock rollbacks, expired leases, error scopes, corrupted records, and existing successors are all handled explicitly.
- State and control-plane invalidation are committed atomically; canceling a valid but not started claim clears the lease and preserves the answer receipt.
  Claimed/applied has a successor and cannot be borrowed from the old source. It can be canceled; the damaged claimed row due to lack of lease/intention cannot be released compatible with it.
- The initial 25 items are all red; the new reverse test reproduces 8 boundary gaps; the parent cancels the scene and there is another red test.
  Final special 51/51, related storage/waiting 140/140, Core full volume 703/703, Electron embedded Node 51/51.
  Among the 1527 Daemon items, 1520 pass / original 7 fail / 0 skip, the failure set is relative to T2-A added=[], removed=[].
  The new module coverage is line 100%, branch 91.27%, and function 96.43%, which does not represent model/GUI/OS acceptance.
- This slice only has received and unreceived status; the complete U3 also needs to be combined with successor Run/Attempt, frozen answer input,
  Current execution permissions are rechecked and applied acknowledgment is submitted simultaneously. Recovery of an existing successor cannot generate a new Run.
  Host coordinator, real security transfer, API/UI/hydration, N03 and all original acceptances are still pending.

For detailed contracts, see [Runtime Life Cycle §4](conversation-user-input-runtime-lifecycle.md#4-continuation-cancellation-and-resume),
See U1-B Handover (`user-input-delivery-u1b-handoff-20260907.md`) for evidence.
This is not a packaged GUI test; there are no real model requests, app restarts, real SQLite modifications, or commits/pushes.


### 8.12 U4-A Q&A Whitelist Reading and Sharing Host Projection (2026-09-07)

- Added request/answer/unavailable DTO of UserInputTranscriptItemV1; only keep the content required to display,
  source lineage and request/delivery revisions. Internal fields such as claim/authority/idempotency do not enter the public return.
- Core can select canonical anchors for each batch of up to 500 Hosts and verify them in the same read-only SQLite snapshot.
  workspace/thread/visibility, source turn, question/answer actor/domain refs/fingerprint and acceptance.
  Damaged/missing content is unavailable, and infrastructure errors will not be swallowed; libraries will not be written, migrations/tables will not be added, and execution will not be started.
- Common details, private chat details, and channel history pages are reused and shared. Host projection returns userInputs.
  The channel only hydrates the current page; non-audit views filter old questions and answers that have been edited to replace source,
  Normal history is not truncated by the last 200 Turn. The answer is not a new normal user message or Agent reply.
- saved is separated from delivery; cancellation and continuation retain answered + obsolete. When U3 does not have receiver ACK yet,
  Successful reception cannot be proven by the bare applied status. Complete U4 renderer, window, mutation/controller and
  snapshot revision/invalidation/privacy revocation is still not implemented, and the three UIs cannot be claimed to be complete.
- Verification: Core 733/733, Q&A related 170/170, Contracts 75/75, API client 52/52,
  New surface/client project 15/15, Web typecheck passed, Electron embedded Node 30/30 (non-GUI).
  Daemon 1534 pass/original 7 fail among 1541 items; relative to U1-B added=[], removed=[].
  For the first time, loopback listen EPERM exists in the entire sandbox, and the logs are kept independently and are not counted as code passing evidence.
- The complete wiring, U1/U2/U3/U4/U5, T2-B and all original matrices are still not completed, and the question tool or submission portal will not be opened in advance.
  See U4-A handover (`user-input-u4a-handoff-20260907.md`) for evidence and remaining boundaries.

### 8.13 U4-B1 client question and answer data merging and read isolation (2026-09-08)

This is the U4-B data link, not the full renderer/window/submit and new package acceptance.

- UI-core only relies on the structure image of public DTO and provides pure `reconcileCanonicalUserInputs`; no new additions are made.
  Contracts are runtime dependencies and do not add tables. General details, private chat details, and channel roots/branches/topics are connected to the same merge rule.
- with real canonical item ID, workspace/thread/turn, request/version, answer ID and actor
  Verify hydration; private chat additionally limits teammate participant. Text without anchor will not be cached;
  Correspondences are not guessed by name, timestamp, individual Run, or model literals.
- The request.statusRevision and answer.delivery.revision of the same identity can be updated independently; immutable
  questions/accepted answer/source cannot be rewritten with revision. The same version conflicts or is damaged. The DTO has no text.
  unavailable, don't pick one. saved, claimed, applied, and obsolete are not substitutes for each other.
- full detail All valid canonical items have been read and their explicit empty hydration can withdraw known records; fields
  Deletions are partial responses and withdrawal cannot be inferred. The channel is judged by the `[from, before)` of the Host's original paging cursor.
  Overwrites cannot guess the range from the filtered visible items, nor can the absence of another page be treated as deleted.
- The anchor has been withdrawn. Only the local unavailable replay tombstone with no text/source is retained and will not be rendered.
  Occupies space and does not write back to Host. Higher status revision, later response, and the maximum revision of other actions are all
  It cannot be restored. The current recovery method is to reselect the surface, establish a new read cycle and re-verify the Host return;
  Not automatically released in normal merge. The content of unloaded pages has not been re-read, and full history and real-time removal of rights is not claimed.
- `conversation-read-epoch` is only used for client concurrency isolation, not the permission version: full refresh is invalid.
  full/page response; the token of scope/reset is not reused, covering A→B→A. Failure does not make the old response valid again.
  Private chat follows the serial read/owner/cancel boundary; the old send callback of topic cannot be reloaded to the new owner.
- The channel cache retains off-page questions and answers for later comparison of status, and visible canonical IDs determine the current display range;
  Cache arrays cannot be used directly as message, copy text, or operation evidence. Each Q&A revision/status
  Enter detail sourceRevision and no longer rely solely on the maximum value of other actions.
- Codex reference fixed SHA `6750f5bd1356fe1553c0fcc9f2632704f3055946`:
  ResolveServerRequest in `app-server/src/thread_state.rs` is sorted in thread listener;
  `tui/src/app/app_server_requests.rs` Clear pending responses by request ID. Drawing on identity/order boundaries,
  It does not equate serverRequest/resolved with Ling receiver ACK, nor does it claim that Codex has Ling's private chat ACL.
- The whitelist only retains the display/source field. Markdown, line breaks, and original option labels are not rewritten; Q&A is not added.
  messages, ExecutionAction, TerminalReport/fan-in evidence. Don't register to ask tool/mutation.
- New request/answer typed timeline rows, depth-1 child hydration, shared Q&A window, copy/keyboard/theme,
  question mutation/receiver ACK/Host pause and the real macOS full matrix are still not complete. new for topic/root
  The hydration controller field is available for consumption by subsequent renderers and cannot be used to claim that the user has seen the Q&A UI.

This data slice does not have new pending product options; N03/T2-B/Relay/SK/AR, etc. are already pending and will not be answered.
Implementation, latest regressions, and non-acceptance boundaries are provided in the U4-B1 handover (`user-input-u4b1-handoff-20260908.md`).

### 8.14 U4-B2-A Typed Q&A history and shared renderer (2026-09-08)

This is an implemented read-only history slice, not the full U4-B2/commit window/actual delivery or packaged acceptance.

- Added independent userInputRequest/userInputAnswer typed rows, input.request/input.answer renderer key,
  Projected by canonical sequence/anchor with B1 public hydration, does not disguise normal messages or ExecutionAction.
- request is separate from delivery revision; answered/applied does not indicate Run/task completion. The question and answer is batch barrier,
  TerminalReport/fan-in completion facts are not provided. An unanchored replay tombstone never renders.
- The detail adapter connects to the questions and answers of three topologies; the child accesses according to the verified run/attempt/participant source.
  No tool action is required to occur first. Only rows with the same anchor that actually enter the visible child are hidden from the root.
- normal/private connects to the same history renderer, Markdown, MessageRow, hover/focus copy.
  Real teammate avatars are used for private chats, and the user avatar is still on the right; the main color of the text, the secondary color of options/status, and separate columns for delivery failures.
  No copy of the text is provided when the content is unavailable; answers do not repeat the full text of the question, nor do they spell internal lineage into the copied content.
- Added 15 new copywriting keys; zh-CN translation, other new keys will clearly fall back to English, and all existing translations and catalog verification will be retained.
- The connection between feed-local position and canonical position of production channel root/topic/branch is still not completed;
  The detail topology single test is not a channel UI pass. You cannot directly append questions and answers to the end or mix two serial numbers.
- Window/mutation/refresh, actual successor/receiver ACK, Host pause/dependent consumer, macOS
  The new package and all original matrices remain within this master plan and will not be downgraded to subsequent optional enhancements.

Verification: UI-core 153/153, Web 257/257; normal/private × light/dark browser 4/4,
Leave one picture for each width of 1440/900, a total of 8 pictures have been checked. Browser uses explicitly synthesized DTO, not real model or SQLite
Q&A case; QA App not updated. See U4-B2-A Handover (`user-input-u4b2a-handoff-20260908.md`) for details.
There are no new pending product options in this slice; the existing N03/T2-B/Relay/SK/AR decisions will not be answered.

### 8.15 U4-B2-B Q&A sorting supplement (2026-09-08, under implementation)

The user has confirmed to complete the Host sequence link. Three sets of coordinates must not be mixed: Thread's canonical sequence,
The event sequence number of Run and the display position of the channel. The source item referenced by the tool is just the anchor point.
It is not the tool occurrence time; you cannot put the entire sub-Agent after the source item and claim that the question and answer has been correctly interspersed.

- Question creation and answer reception are respectively captured in their original synchronous write transactions `runEventPosition`:
  `{ runId, attemptId, afterEventSequence, afterEventId? }`, stored in the respective canonical payload.
  Serial number 0 means that the Run has no events yet and must have no event ID; non-zero must match the real event ID of the same Run.
  This is a fixed event boundary for Host, not a new tool result, and does not add RunEvent or SQLite tables.
- Public hydration returns the bounds verified by source Run/Attempt and event records. Not from updatedAt,
  Action revision, current maximum event sequence number or model text revision historical position. Repeat the commit to read the original boundary.
- Existing anchors that lack bounds retain canonical-only history; disallowing guesswork about their location within the tool/narrative.
  This is not compatible with old execution paths. The readability of the content is combined with the ability to accurately interleave and gather new evidence without changing the actual history.
- Shared projection uses this boundary only under exact Run/Attempt/participant; on the same boundary
  Questions and answers are sorted by the canonical sequence of the Thread to which they belong, and event sequence numbers cannot be compared across Runs.
  Unavailable when boundary conflicts with canonical/source; subsequent output updates must not move Q&A.
- The topic panel treats the parent message as a fixed reference, with topic messages and questions and answers arranged along its own canonical spine.
  The root/branch uses an independent pure adapter to convert the display position; the workflow child must also be verified by the Host.
  Step, Run and parent delegation anchor cannot mount or reuse root channel hydration only by teammate name.
- Regression includes zero events, same sequence number across Runs, subsequent output, answer replay, restart reading, damage boundary,
  Topic switching/missing anchor, and the real order of narration → question → answer → tool.
  This section is an implementation constraint and does not represent channel production wiring, real delivery, or macOS packaged passing.
- When opening a topic in a narrow macOS window (≤900px), a single-column topic is displayed and the open panel cannot be hidden.
  The parent channel is only temporarily hidden but not uninstalled. The original scrolling and drafts are restored after closing the topic; no modal window is added.
- The workflow step's read-only `runUserInputHistory` reads in the same SQLite read snapshot as the narrative.
  Host rechecks the current step/Run/parent source, and then reads the sub-Run's own Thread/Turn;
  The UI also checks workflow.metadata.sourceMessageId, parentThreadId and the full child scope.
  Root channel hydration is not read in place of child history, and ownership is not inferred from participants with the same name.
- The child agent's display availability is separated from execution evidence. Only Q&A can also expand the shared timeline,
  Q&A cannot produce actionIds, completion counts, TerminalReports, or fan-in evidence.
  When exact interleaving is not possible, only the `user_input_order_unavailable` diagnosis without text is displayed, without appending the answer to the guess position.
- Q&A is refreshed independently of narration revision. The current model is physical Run `yielded`, logical Step
  `waiting_for_input`; This type of step continues read-only polling, the UI remains active/waiting, and does not show completion.
  The initial empty history can receive the first problem; if the existing history is withdrawn, the tombstone without text will be retained, and the late snapshot cannot restore the text.
  Each request/answer merges using the shared revision/immutable-binding without adding the entire history revision.
  Polling, complete step refresh and step mutation return packets of the same Run are all merged using the shared read-model;
  The complete list still controls the addition and deletion of members, and the step life cycle is still controlled by the Host return packet. No question and answer revision is needed to infer the running status.
- Use the user/teammate avatar callback for channel questions and answers: Use the verified participant's teammate avatar for questions.
  Answers use the user's avatar and to the right; shared sub-timelines do not reselect Agents based on display name.
- As of this slice: Host fixed boundaries, topic canonical history, workflow child sequential and independent refresh are wired;
  The root/branch adapter is wired with §8.16; the final interleaving, Q&A mutation/receiver ACK, and packaged acceptance within the normal/private chat run are not yet completed.

### 8.16 U4-B2-C root channel/branch Q&A location adaptation (2026-09-08)

- `channelUserInputs` Through AppShell → WorkspaceClientView → ChannelMessageRenderers.
  Standalone `channel-user-input-timeline` is projected before shared snapshot/batching, no new renderer or fact table is added.
- Strictly filter canonical anchors by workspace/channel/thread, committed, and public channel visibility;
  Do not read topic, other branches, private chat or owner-private content, and do not infer ownership from Agents with the same name.
- Canonical messages that are continuous and have no Run event position are arranged according to the sequence of the Thread to which they belong; timestamp/ID
  The sequence cannot override it. Unknown messages, tool, protocol, and child are boundaries and messages are not reordered across these lines.
  Canonical-only Q&A locates through real message neighbors and does not mix canonical sequence and feed display rank.
- Use shared event boundaries to interleave when there are atomic operations/events with Run; when any line with Run lacks attempt/participant
  You cannot skip the line to guess the position. When the boundary, source or sequence cannot be verified, a no-text diagnosis is displayed and no Q&A text is appended.
  The same questions and answers already displayed in the child agent are not repeated at the root level; unmounted workflow child questions and answers only display diagnostics.
- The sorted diagnosis is a recalculated display result, and repeated projections will not be added repeatedly; the old diagnosis can be removed after the new anchor points are in place.
  dense display rank only acts on this projection and does not modify the fact of item/sourceRefs/contextSegmentId.
- snapshot revision is calculated from the final items containing the question. The empty state is also based on the final shared timeline,
  Unique problems cannot be hidden because the old message list is empty; the timeline is only calculated/mounted once for the same entry.
- Validation differentiates between pure projection tests, real Chromium + synthetic Host DTO, real model/SQLite/packaged GUI.
  The first two do not mean that the receiver ACK, SSE Q&A recovery or macOS installation package has been accepted.
- The current public DTO of the general/private chat narrative still lacks a verified attempt lineage; the question source is not allowed to provide guesswork for the narrative.
  The next slice needs to be read from the Host's real Run/Attempt attribute through history and real-time, and then interleaved within the Run of the two sessions.

### 8.17 canonical child input of U4-B2-D delegated Run (2026-10-19, under implementation)

- The root channel user Item is the authorization source of workflow delegation and is not the direct input of Run in workflow-step Thread.
  It is forbidden to write the root Item across Thread as child Turn's `sourceItemId`, nor to relax the user-input source guard.
- Each delegated Run has a real, committed, `actorType=system` within its own workflow-step Thread.
  canonical input Item; this Item has the same scope as child Turn, Run, Attempt, participant, task, and workflow step.
- The child canonical Item links back to the root Item/Turn/Thread, workflow, step and task through `domainRefs`. Cross Thread
  lineage only exists in these references; `sourceTurnId` only allows connecting retry/resume preamble Turns within the same child Thread.
- The direct source of `user_input_request` and `user_input_answer` must be a child canonical Item. The root Item continues as
  workflow/TerminalReport authority, the underlying ownership cannot be changed because the UI embeds the child span in the root channel.
- Host checks channel, workflow, step, task, participant and root source lineage before and after creating child input;
  Any conflict fails closed. Idempotent replay must return the same child Item/Turn and cannot generate duplicate issues or broaden the visibility range.
- Q1 acceptance also proves: necessary questions only suspend the participant; answer successor resumes along the child lineage; other required
  When the participant is not finalized, fan-in, Completion Gate, TerminalReport and root Turn cannot succeed in advance.

## 9. Incremental test matrix and failure handling

The following are complete linkage use cases, currently still not_run. The pure protocol test of U0 only covers part of the input boundary and is not recorded as a linkage pass. One term of the original matrix is not reduced.

| ID | Required path | Failure handling/visible results |
| --- | --- | --- |
| U-01 | normal/private/channel/child Create, locate, answer, and isolate private messages | Reject if scope does not match; do not leak other issues |
| U-02 | Pre-selection, free input, close window, submission failure, double-click, dual window, expired/new version | No default submission; keep draft; only answer, stale 409 |
| U-03 | A must answer while B continues independently; jointly decide explicit dependencies; wait for the ring | No team shutdown; ring rejection; fan-in does not succeed in advance |
| U-04 | Request failed to publish; answer crashed after saving; crashed after claim and before ack | Atomic rollback or persistent reinvestment; no repeated successor/side effects |
| U-05 | canceled/superseded/expired/old attempt/late answer | Do not revive the task, do not change the new attempt final state; clear obsolete |
| U-06 | required safe surrender, lease release, goal waiting; not supported by runner | no pretending success/failure, no automatic retry; understandable blocking |
| U-07 | optional safe point inclusion, N03 freeze, concurrency, restart/fork | Do not change the old prompt; new answer lineage; fork does not copy the answer/authorization |
| U-08 | Ordinary answers do not raise the authority, the authorized operation fingerprint is changed, and the grant is revoked | Answered does not mean approved; re-verify, the existing approval is the only owner |
| U-09 | Privacy, replication, SSE, long lists, batch boundaries, keyboard/focus | No leakage and duplicate Q&A; single root window |
| U-10 | Real two Agent questions and recovery in packaged macOS complete small project | Pre-execution/wait/answer/recovery/final state screenshot + API/SQLite/file evidence |
| S-01 | Workspace allowed at both ends, out-of-bounds/protected metadata/path competition denied | OS denied, external sentinel unchanged |
| S-02 | TCP/UDP/DNS/IPv4/IPv6/sub-process network, single grant | Unauthorized failure, network disconnection next time |
| S-03 | Multiple Agent grant isolation, cancellation/timeout/helper/daemon crash | No cross-task permission merging, no legacy child processes |
| S-04 | helper identity/version, readiness cache, Windows UAC/repair/uninstall | fail closed, cleanup by owned manifest; no naked execution rollback |
| S-05 | All commands and read/search/edit/write/patch/preview entries | Each entry has evidence of actual restrictions, not just testing Bash |
| S-06 | settings/session coverage, CLI, Desktop build and platform handover | Separate configured and effective; macOS/Windows respective acceptance |

The S table is a grouped index for each row of Platform Detailed Plan §10, and its itemized assertions cannot be pruned by the six summary use cases.
packages/contracts/test/user-input.test.ts, packages/core/test/user-input-store.test.mjs have been created.
Other suggested test landing points (not yet established):
daemon/test/user-input-continuation.test.mjs, runner-pi/test/user-input.test.mjs,
web/test/user-input-presentation.test.mjs, web/e2e/user-input.spec.ts.
Platform testing is planned along the native sandbox; Chinese and English paths, non-default workspace and concurrent database connections are included in the fixtures.

Coverage relationship:

    question schema/owner -> [UNIT + DB] U-01/U-02
    pause/checkpoint -> [INTEGRATION + REAL RUNNER] U-03/U-06
    receipt/delivery -> [DB CRASH + INTEGRATION] U-04/U-05/U-07
    approval/policy -> [INTEGRATION + OS] U-08/S-01..S-05
    shared UI -> [BROWSER SIMULATION] U-01/U-02/U-09
    complete project -> [PACKAGED + REAL MODEL + OS] U-10/S-06/Original J-01

After the model tool defines a new question, it can be executed normally without unnecessary questions. If key information is missing, questions will be asked. Ordinary answers will not apply for additional permissions.
Multi-Agent non-cross-answer four types of behavior evaluation. Mock UI passes are no substitute for real Runner/OS/model use cases.

## 10. Performance, Distribution and Out-of-Scope

- The waiting queue is paged by scope/status index, invalidation is incremented by requestId/revision, not for each SSE
  Scan all history. outbox wakes up on expiration index, bounded retries, no 0ms polling.
- The logical count, mounted rows, positioning and interaction p95 of 500/1,000 pending requests need to be measured;
  Performance thresholds along the shared root-window specification are not directly inferred from the old 500-child results that the Q&A has passed.
- Windows helper fixed toolchain/Cargo.lock/upstream SHA/licenses, signatures and artifacts shipped with Desktop/CLI;
  T0 does not promise to directly move the upstream module until it is proven that it can be built.
- No rewriting of Pi, no new universal session system, no new SQLite batch table, no modification of real history for testing.
- Not included in Linux/PTY/domain name whitelist/Browser-CUA-MCP overall OS isolation; system automatic audit has been included by §12,
  But it does not mean that the above OS capabilities will be added or the exit conditions of T2 will be bypassed.
- Automatic semantic merging of questions, multi-select forms, secret inputs, cross-workspace broadcasts, arbitrary active Pi prompt injections are not included.
- No overwriting of colleague approval WIP, no commit/push/PR/merge, no running UAC/system account modifications or retrying rejected Relay starts.

## 11. evaluation context reliability increment (2026-09-07)

The user finally confirmed in the structured question that "the four items are merged, and the enhancement items are placed behind". Processing of failure to add session summary in this batch,
Single long run compression and recovery, memory recall/freshness, unified tool result budget, see
[four detailed designs and implementation tasks](../platform/evaluation-context-reliability-integration.md). Background automatic experience extraction and semantic
The search is based on the latest selection; the previous statements of all six items are not regarded as the current scope. H1–H4 must be completely closed,
You cannot just add switches; the H1-A execution coordination layer has passed local verification, and the complete four items have not yet been completed.
It does not change the status of U/S/G/K/packaged, nor does it replace U2/U3/N03. For details, see Evidence and Boundaries in Detailed Design §7.1.

## 12. Skills and automatic review increment (2026-09-08)

The user requested that the complete design in "Evaluating Ling's Skills and Codex Usage" be processed together. Add skill catalog,
For full text loading, controlled reference reading and automatic approval after automatic review by the system, see
[Skills/Automatic Review Joint Design](../platform/skills-autoreview-evaluation-integration.md). It reuses U/H/N03/T states and evidence,
No new general review teammates will be added, and questions and answers will not be regarded as approval; items that have not been implemented and not accepted will continue to be retained.
The Memory sharing range has been confirmed by the user, the incorrect interception of the authorized workspace/channel has been fixed, and the private chat/cross-scope/outbound boundaries are retained;
Special approval does not equal acceptance of the real model or new package. Model/provider, auto-approval scope and hard rules are still to be confirmed and the real credentials are not changed.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
| --- | --- | --- | --- | --- | --- |
| Integration scope | plan-eng-review; user requirements are processed together | Integrate existing designs, check current code and acceptance dependencies | 1 | DESIGN_INTEGRATED | The architecture, modules, failure paths and performance have been analyzed; a complete item-by-item interactive review has not been performed |
| Independent review | plan-eng-review read-only reverse review | Core wait recovery consumer and U2-P Runner fix | 2 | SCOPED_REVIEWED | No U2-P blocking items; full life cycle not yet implemented, not full CLEARED |

**VERDICT:** Designs are included in the same plan; U0, U1-A, U2-P and U2-C Core are waiting for slices to pass local verification,
Full Q&A and new U/S linkage are not completed and are not marked CLEARED or fully completed.
For the core state consumer and suspension protocol, please see the detailed design of the running life cycle; U2 must synchronously migrate all state consumers and supplement the actual suspension test.
Prove that the Windows helper's fixed dependencies are buildable at T0. The existing large files are only wired, and the new domain logic is put into independent modules.

**UNRESOLVED DECISIONS:**
- T2-B prototyping approved by user on 2026-09-09; execution copy spaced fixture hardlink writes but detached descendant stop still not passing. The final descendant ownership/atomic writeback scheme is undecided, and process_group or replica isolation will not be considered complete stop-proof, see Platform Plan §9.4 for details.
- 2026-09-08 Users have been allowed to continuously complete internal links according to the existing design, clearly including ordinary/private chat attribution, N03/batch, and MCP/SDK result adaptation; the number of files will no longer be confirmed one by one. Previous internal scope pending records are overwritten by this and implementation/testing thresholds remain unchanged.
- Confirmation of the external Relay destination for real model testing is still pending on the user, and the denied operation cannot be bypassed via change credential injection.
