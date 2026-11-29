# Structured Questioning: Consumer Design for Running Waits, Yields, and Resumes

Status: Existing U0-S/U2/U3 slices and three-surface source input capture have been verified; 2026-10-03 internal question/Host admission/drain/Core veto/pause coordinator increment see §9. The complete production of U2/U3 and the real client has not yet been completed, and our bank will not replace the acceptance.
Date: 2026-09-07
Baseline: 284f8c3c05f468a256adb4cee64c4455da834a4b + current recovery branch WIP.

This article refines [Joint Design §5](conversation-user-input-and-sandbox-integration.md#5-runner-suspension-directed-recovery-and-multi-agent),
Does not replace the original G/packaged/K/U/S matrix of [Master Plan](plans/conversation-codex-style-transcript-implementation-plan.md).
U2-P did not add state at that time; subsequently U2-C has added `yielded` / `waiting_for_input` and atomic pause storage, see §7.
The question tool, public creation of routes, and complete Runner/Host suspension and recovery are still not connected, and partial testing cannot be regarded as complete capability delivery.

## 1. Two endings, two independent entrances

| Level | Required questions after safe transfer | End time/execution pointer | Follow-up processing |
| --- | --- | --- | --- |
| Run / Attempt | `yielded`, the old execution cannot rewrite the business status | There is endedAt; the old fence is invalid | Usage accounting, physical resource cleanup, waiting for audit |
| WorkUnit / Turn / Ask a question step | `waiting_for_input`, logical work not completed | None completedAt/endedAt; no active execution pointer | Directed recovery by request/answer/checkpoint |
| Thread / Workflow | Aggregate from real child work, do not cover the waiting of a certain child over the entire team | The pointers of other active runs cannot be cleared | Independent branches continue; dependent branches wait |
| Bind Task | Explicit input waiting instead of success, failure or ordinary retry | Do not write the completion time | Continue and cancel together with the original WorkUnit |
| Goal | Still active, stop reason is waiting for input | This usage is counted once | No automatic retry/continuation; recheck the conditions after the answer is continued |

The state closure must cover core/contracts, Task/Thread/Workflow aggregation and API/UI together.
`isRunExecutionClosed` contains yielded; the business final state predicate is still only succeeded/failed/cancelled.
Do not globally search and replace existing terminal predicates, and do not stuff waiting_for_input into the step terminal collection.
Run's yielded is displayed as execution has yielded; the logic layer displays waiting for user input and cannot be changed to green for success or red for failure.

The existing `transitionWorkUnitAttemptTerminal` will write WorkUnit endedAt and the final state audit at the same time.
It cannot be used as is for input waiting. The new realm suspends transactions and only reuses its fence/CAS/transaction capabilities.
The physical shutdown of an Attempt uses different events than the logical end of a WorkUnit; the yield cannot be recorded with `work_unit_succeeded`.

## 2. Atomic boundary of mandatory pause

    Close the new request/tool entry for this attempt
      -> Persistence required request + waiting for intent
      -> Exit tool callback, not inside the tool, await the entire session idle
      -> Stop the current SDK execution and wait for all started tools and Host executor to be cleaned up
      -> Host proves safe stop + verify current fence
      -> The same transaction commits checkpoint / Run+Attempt yielded / logical wait / resource release / invalidation
      -> Scheduling work without dependencies; successfully ending without calling the business

Checkpoint belongs to the problem area, including request/version, original source fence, logical WorkUnit/Turn/step,
Accepted input reference, last recoverable atomic evidence reference, stop reason, and Host stop evidence.
The historical source of `source_json` is not changed when storing, and the memory Promise, SDK session object or complete secret text is not flushed to disk.
Use dedicated domain storage modules and synchronous transaction wiring; don't stuff database SQL into Runners or large orchestrators.

Sequence requirements:

1. Must-answer tools are sequential control tools and are not parallel to side-effect tools. Each attempt can only have one valid must-reply waiting slot;
   Subsequent tools of the same batch must pass through the closed entrance. Parallel tools that have entered execution must still be cleaned up one by one.
2. The user may have answered during quiescing. The receipt/outbox can be saved, but the successor cannot be claimed until the old execution is safely stopped.
3. When the cancellation/replacement obtains CAS before the suspended submission, the suspended transaction fails, and canceled can not be changed back to waiting.
4. Only the same fence can be submitted to yielded; normal event/heartbeat/action/terminal callbacks cannot continue writing after submission.
   Release lease/semaphore using the full old fence; resources cannot be released for new executions borrowing identities from the latest activeAttemptId.
5. When the cleanup is not confirmed, the child process has not exited, or the side effects are uncertain, the security checkpoint cannot be recorded and replayed after releasing execution rights.
   Returns an explicit resume blocking and leaves it in a verifiable state; the timeout itself is not proof that the process has stopped.
6. Do not await within a SQL transaction. Waiting for users does not occupy semaphore, model calls, or repeated polling questions.

## 3. Verified consumers and specific changes responsibilities

The following is a core list of audits by actual call chain. During implementation, it is also necessary to run exhaustive checks and regressions on the newly added types;
"Required wiring" in the table does not mean that it has been migrated.

| Consumer | Baseline/Risk during Audit | Must Wire |
| --- | --- | --- |
| core `state-machines.ts`, `run-types.ts`, `runtime-supervisor-types.ts`; contracts `shared/runtime/turns/threads/workflows` | Run/Attempt only has the old final state; running results and logical working states are decentralized definitions | Add independent shutdown/wait transfer, event, continuationReason; must not only expand enumeration |
| core `storage/sqlite/runtime-work-unit-store.ts` | terminal transition will end the entire WorkUnit; fence/audit closed set only recognizes four types of Attempt final states | new suspended transactions, closed fence, dedicated audit; prevent old events and secondary shutdown |
| core `storage/sqlite/runtime-attempt-fence-migration.ts` | active partial index only contains created/started/waiting_for_approval/cancelling | yielded remains inactive; if an intermediate active state is added, the index and replacement SQL must be synchronized; the old migration will not be changed and the history will be rewritten |
| core `storage/sqlite/run-session-store.ts` → `ling-turn-store.ts` → `run-mappers.ts` | Run update will recalculate Turn; mapper will directly return the non-running status | Read durable wait basis, explicit mapping; keep waiting, no active run/completion time, not overwritten by old Run |
| daemon `features/runs/orchestrator.ts` / `runtime/active-runs.ts` | Normal return success; catch only approval suspend special case; finally connected to terminal callback | typed yield result/stop intent to be processed separately; physical cleanup, business closure diversion |
| daemon `runtime/supervisor.ts`, `runtime/work-units.ts`; core `runtime-recovery-coordinator.ts` | startup/timeout only exempts legal approval wait | input checkpoint independent recovery; waiting does not depend on heartbeat/hard timeout to judge stale, do not pretend to be approval |
| daemon `features/runs/interventions.ts`, `run-intervention-continuation-request.ts` | Queue request source Run three final states; builder does not retain workflowStepId, usually creates a new Turn | The answer uses an independent coordinator; retains the original logical identity, CAS switching step.runId, and cannot directly apply queue_followup |
| daemon `channels/workflow-step-finalizer.ts`, `channels/orchestrator.ts`, `channel-reply-continuation.ts` | After relaxing terminal guard, delegated may fallthrough successfully; legacy may fall into onRunFailed; reply may be written ready | yielded exits explicitly before success/failure branch; does not generate completion packet, ready reply or failure policy result |
| daemon `channels/workflow-reconciliation.ts`, `workflows.ts` | Only restore old states such as running/approval; retry only accepts answer recovery and restart compensation for blocked | waiting, and does not start with blocked/retry |
| daemon `channel-turn-dispatch-executor.ts`, `server/router.ts` callbacks | Trigger the next round of workflow scheduling only after succeeded | Wake up the independent branch after giving up and releasing resources; still block fan-in according to the dependency graph |
| daemon `workflow-fanin.ts`, `workflow-completion-gate.ts`, TerminalReport | The current correct requirement for the atomic final state of the required participant evidence | Keep the safety threshold; waiting/yielded/answer does not complete evidence; does not read the batch number |
| daemon `features/runs/threads.ts`, `interventions.ts` goal path | Usage accounting is after the three final state guard; non-queue_followup continuations are excluded and the chain is reset | Physical shutdown accounting is separated from successful automatic continuation; answer continuation retains the chain, pending input prevents front-running |
| daemon `features/runs/cancellation.ts`, `thread-hard-delete-route.ts`, `thread-routes.ts`, runtime routes | Cancellation is mainly for active Runs; deletion of old Run/Turn sets is considered active | Cancel logical waiting and pending delivery; old Runs that have been given away are not changed canceled, and successors cannot be canceled by mistake; direct deletion is prohibited while waiting to resume work |
| API client/runtime schemas, UI-core projection, web run-status and three surfaces | There is no Q&A wait for existing type/status display; user-input item has not yet been hydrated | hydrate within scope, explicit waiting/yielded display, same shared renderer; no tool registration/route creation before completion |

The existing Run/WorkUnit/Attempt status is listed as TEXT; this does not mean that any new status is safe to write.
SQL partial index, active replacement, fence permission, terminal audit, and closed set of recovery query must be verified.
The question table's own CHECK and domain version are still retained; no purposeless historical data migration or compatibility backfilling is performed.

## 4. Continuation, Cancellation and Resume

The answer continues to retain the original WorkUnit/Turn/participant/workflowStep and creates a new Run/Attempt.
Relevant to `parentRunId`, `continuationReason=user_input_answer`, answer/delivery/checkpoint refs.
`onRunReady` atomically replaces the current Run of the original step; the final callback still goes through the same workflow finalizer.
The second question generates a new waiting cycle, and the entire work cannot be completed just because the first delivery has been applied.

Delivery's claim lease, target run/attempt, accepted/prepared snapshot, and idempotent consumption tags must be recoverable.
After the crash, first check the existing successor, and you cannot generate a new one; the source identity of the original problem remains unchanged.
The answer goes into the new frozen input, without modifying the old prompt, old accepted snapshot, or old model request.
N03 and Q&A internal links are authorized for continuous implementation; external Relay, strong isolation, and auto-approval scope are not covered by this authorization.

### 4.0 Atomic Freezing of U3 Answer Input (2026-09-08)

When receiving required answers for the first time, assign successorRunId, freeze input seed, and
Update claim and write invalidation. Subsequent lease expiration uses the same seed; the record is missing, damaged, unknown version or
Reject if it does not match the canonical question/answer, do not recollect the history, and do not regenerate another successor.

- seed use=`user_input_continuation_seed`, ID=`user_input_continuation_seed:<deliveryId>`.
  Reuse conversation_context_snapshots, source_item_id column is NULL; real source is in typed envelope and sourceRefs,
  Do not mix with normal user-message accepted getter, do not add new tables or history backfill.
- seed saves the workspace/thread/turn/participant/workflowStep/taskBinding/fence and structure of the original source
  question/accepted answer, original checkpoint and fingerprint, and source/question/answer atomic Item
  sequence/revision/fingerprint. Save the context assignment ID/revision/segment/createdAt of the original Turn,
  Verify the original persistence assignment when reading, not infer from batch or latest topic.
- Reading and serialization on save are done in the query_only window. The getter first verifies the thread scope, then decodes and compares the persistence facts;
  Verify that frozen segments are used instead of new effective assignments. Normal, private chat, and channels follow the same rules.
- seed does not save the claim token, model credentials, permissionConfirmation, or authorization of the parent execution; does not receive the caller answer body.
  The Markdown/code wrapping in the answer remains intact. The getter deep freezes the copy and does not mix mutable status/lease into the input.
- seed only proves that the input has been frozen, but does not prove that the Runner received it, does not create a Run/Attempt, and does not set applied.
  Subsequent preparation requests, unique successor atomic bindings, current fence and receiver ACK must still be established; queue_followup cannot be borrowed
  Or a normal new message entry to create another Turn. The public question portal remains closed until full consumer and verification is resumed.

Acceptance: three surfaces, workflow/Task ownership, two connection CAS, restart/reclaim, transaction submission failure rollback, source/version/fingerprint damage,
After cancellation, the read-only seed, status and lease are retained and not leaked. The real model and packaged GUI are still accepted separately.

Final verification (2026-09-09): New seed special project 27/27, Q&A related 174/174, Core total 824/824;
The total number of Daemons is 1675/1682, and the original 7 failure sets have not increased or decreased; Core/Daemon construction and Web type checks passed.
The special coverage of new storage modules is 97.06% for line, 94.19% for branch, and 100% for function.
Verified corruption source/timestamp returns typed invalid_record, infrastructure error retains original error; normal input error is not verified
or naked applied when recovering evidence. See U3 seed handover (`user-input-continuation-seed-u3-handoff-20260909.md`) for details.

### 4.1 U3 preparation: composable Run creation transaction (2026-09-09)

The internal `SqliteRunSessionStore.createRunWithinTransaction` has been added, and the normal `createRun` also reuses it.
This primitive only creates Run, original Turn link/projection and selected skill usage audit, but does not create Attempt,
The answer is not consumed, delivery applied is not written, and it does not indicate that the Runner has received input. The public RunStore interface does not add a naked continuation access point.

- Ordinary entries have BEGIN/COMMIT; joined entries require the caller to already have a transaction, which will not be submitted if successful and rolled back by the caller if failed.
  The caller's outer transaction cannot be rolled back due to misuse of ordinary entries. The only successor coordinator can be combined in the same transaction
  Seed/prepared refs, current fence, Attempt, Task/step pointers, and Run must still implement these field checks independently.
- The selected skill creates a transaction using record move. Previously this record was written after a Run COMMIT, which would leave a half-commit on failure.
  Run/Turn/selection are now submitted together; when the database has ROLLBACKed itself, the original exception is retained and will not be overwritten by the secondary rollback.
- The input scalar identity is captured only once; the desensitization and serialization of the three snapshots are completed in the query_only window.
  Prevent serialization callbacks from re-writing SQL. This window is an internal serialization guard, not a security sandbox for arbitrary JavaScript.
- Thread metadata is still cacheable, and ordinary cache statements ABORT do not overturn generated authoritative facts.
  If a cache error triggers the entire transaction ROLLBACK at the same time, subsequent writes must be stopped and self-committed orphan selections cannot be created.
- Use SQLite's native BEGIN transaction determination and do not rely on `DatabaseSync.isTransaction` provided by newer Node.
  Do not raise the currently declared runtime scope. If it detects that a new transaction is started unexpectedly, it will only roll back the empty transaction it opened and refuse to create it;
  A nested BEGIN rejection in an existing transaction will not commit or change the caller's data, and other errors are not considered valid transactions.

Still not complete: actual continuation preparation, only successor Run/Attempt realm binding,
receiver ACK/recovery, U2 Host stop and U4 commit entry, and real macOS mockup/GUI.
The new basic ability does not release the duplicate guard at the normal entrance, nor does it replace the complete Q&A recovery of the original mission.
For validation and scope, see the Atomic Run creation handoff (`user-input-run-creation-transaction-u3-handoff-20260909.md`).

### 4.2 U3 Runner receiving boundary (2026-09-09, Runner slice verified)

`prepareTaskInput` Prepare only, no Run/Attempt receive callback. Actual `runTask` after the SDK session is initialized and the freeze input is verified.
Optional Host `onPreparedInputAccepted` is called before `session.prompt`, providing only schemaVersion, boundary,
Immutable receipt of runId, attemptId, taskId, preparedInputFingerprint.
boundary fixed to `pi-session-ready`: Not a provider HTTP receive, not a model output, not a tool fact, or not a task success.

- When configuring the receive callback, you must provide both a valid freeze input and the exact Run/Attempt ID. If it is missing, it will be rejected and cannot be skipped silently.
- `runTask` is only reported once each time; `session.prompt` is not called before the callback returns successfully, and failure is directly propagated and SDK cleanup is performed.
  Restarting the same physical execution still requires the Host to receive idempotently by Run/Attempt/freeze reference, and cannot rely solely on Runner memory deduplication.
- The callback supports asynchronous submission and cancellation signals; after canceling the wait, late resolve/reject does not start the model, nor must it form an unhandled rejection.
  Canceling a Promise does not prove that the Host's work has stopped: the Host must review the full fence, current state, and snapshot refs in its own atomic commit.
- The entry captures the frozen baseline of the receipt; after the callback, the session/task is verified against the baseline again. Existing first-time model context/validation before sending is retained.
  The success of the callback only proves that it has been received previously. Subsequent context changes or model failures must still fail truthfully and cannot be rolled back or faked.
- Receipt does not contain answer text, prompt words, credentials, claim tokens or permissions, and does not enter the general model narrative/Run event.
  The Host coordinator associates it with a unique successor binding, a complete fence, and persistent prepared refs before it can be transactionally ACK/applied.
- An external adapter cannot be considered to support this callback just because it accepts the same options type. Subsequent coordinators can only select verified
  The Runner of the receiver protocol; the adapter that ignores the callback must reject it before dispatch, and cannot wait until execution to find out that there is no ACK.

This step is limited to Runner interface, small receiving module, adapter wiring and regression. There is no Daemon receiving consumer or durable receipt yet,
Can't open Q&A tool/routing, can't write real database; not full U3 or real model/GUI acceptance.
The total number of Runner is 148/148, and the Electron embedded Node specialization is 37/37; the new module coverage is line 93.62%, branch 95.65%, and function 100%.
For complete evidence and Daemon recheck, see Runner Receive Handover (`user-input-runner-receiver-u3-handoff-20260909.md`).

### 4.3 U3 Host atomic admission and ACK (2026-09-09, storage/SDK receiving slices have been verified, and the scheduling entry has not been connected)

Module layering: Core typed DTO / deterministic read-only record verification / preparation and admission transactions / ACK transactions;
The Daemon receiving callback only delivers the captured binding/fence and Runner receipt, and does not own the SQL.
Reuse `conversation_context_snapshots` to save request/execution/binding/receipt four special uses,
Determine the unique ID based on deliveryId, source_item_id is NULL; no new table is added, and normal-only accepted input is not reused.

- The parent reference of the preparation request is the frozen seed, and the parent reference of the execution is the only request. Two-stage first-writer-wins,
  Verify the current claim owner/token/revision/expiry, original wait and quiescence, and then freeze the non-secret DTO in query_only.
  Execution fixes task/provider/runner and model-input fingerprint; Daemon receiver verifies specific SDK DTO, and current permissions are still re-verified by the startup coordination layer.
- admission same BEGIN IMMEDIATE verifies claim, seed/prepared refs and original logical owner, creates unique Run/Attempt,
  The original WorkUnit/Task/step changes from waiting to claimed, replaces the current Run pointer, wait changes to resuming, and writes binding/invalidation.
  Run role explicitly resume, continuationReason is user_input_answer. The original Run/Attempt remains yielded, and the original Turn remains unchanged.
- Admission does not obtain actual execution resources, does not start Runner, and does not write applied; physical startup still requires verification of the current policy, semaphore/lease, and executor.
  After there is a binding, no successor will be created due to the expiration of the delivery lease; the read-only original binding will be restored, and the replacement execution rights cannot be renewed.
- ACK requires that the binding/frozen-input fingerprint matches the Runner receipt and that the bound new complete fence is currently valid.
  Run/Attempt/WorkUnit and bound Task/step have entered the running state. Only write persistent receipt, applied, resumed and projection in the same transaction.
  Scheduling lease expiration after admission does not replace fence execution, nor can an already-executed reception result be replayed at will.
- Accurate ACK replay only returns the old receipt without changing the status; the first ACK will be rejected if it encounters old fence, cancellation, archiving, replacement, different receipt, half-commitment or damage.
  The audit getter can read the original receipt after subsequent execution, and cannot require that historical receipts always belong to the latest Attempt.
- Transcript only accepts applied when the complete receipt lineage exists, and bare applied continues to be unavailable; reading must not open new nested transactions.

The end of this section does not mean that U2/U4/product startup wiring has been completed. The public question entrance remains closed until the Host coordinator and all executors stop and resume acceptance.

The receiving implementation is `features/runs/user-input-continuation-receiver.ts`: only for verified Pi adapter, new queued Run /
created Attempt / claimed WorkUnit wiring; the callback submits Host ACK first, and then allows the SDK to enter the model request.
The storage replay of the same receipt is an audit readback. The receiver must reject the second model request when encountering the replay.
40 Core projects and 8 real SDK/temporary SQLite/simulated transport jointly passed; not a real model or App acceptance.
Covers stored tasks, workflow steps, dual connection admission/ACK, COMMIT rollback, parent reference corruption, cancellation and sibling approval.
See `output/user-input-host-admission-u3-handoff-20260909.md` for the complete results and scheduling boundaries that have not yet been accessed.

Cancel waiting is a logical work operation: pending request cancels, unconsumed delivery obsolete, and closes its logical owner;
Keep the receipt when the answer has been saved and do not forge it as the user did not answer. If the successor has been started, cancel it by its own fence,
You cannot have the old source Run's callback find the "latest attempt" and incorrectly terminate the new execution.
When the optional source work has been completed, the answer will only be audited and the work will not be automatically revived.

### 4.4 U3 real preparation request build (2026-09-09, request and SDK receive joint slice verified)

The request builder is layered with model execution preparation. The builder only reads the task/request snapshot of the original Run, the events before the watermark was stopped in the same Run, and the frozen seed;
The normal message/queue_followup entry is not called, Turn/Task/Run is not created, and replies are not injected into the active Pi session.
The task identity, participant, workflowStep, source message attribution and original delegated requirement remain unchanged; new requests only use the delivery idempotent identity.

- Original task context, original Run narrative/atomic tool record and accepted question/answer partition rendering. Narratives do not serve as evidence of completion of operations.
- Does not read neighbor agents, other turns, or new history. Explicitly block preparation when the number of events/characters exceeds the budget, and do not silently discard answers or execution records.
- Save seedRef, source input fingerprint, event watermark/refs. If the prepared request already exists, it will only read back and verify the original source, without reselecting the content.
- Source API keys/headers, old permissionConfirmation, effectivePolicySnapshot, and resource leases are not copied as new permissions.
  Preserve non-secret provider routing and tool/skill request caps; execution preparation must re-parse current provider/tool/permissions.
  `sourcePolicyIntent` Freezes the original read-only/access mode and approvalProfile separately, does not copy approval confirmations, and does not interpret missing confirmations as default permissions.
  Ordinary executeRunRequest explicitly rejects user_input_answer or this internal context; it can only be started after the dedicated coordination layer verifies the current authorization and original restrictions.
- The original operation set of the typed workflow must still be consistent with the current step; the missing typed requirement must not be treated as a normal execution.
- The product of this step is the new three-surface RunRequest and persistent preparation, not the actual dispatch. SDK input, startup CAS, and recovery coordination still need to be connected.

Verification new: original request builder project 29/29; builder → real SDK input → unique Run admission → Host ACK → fixture transport
Combined Receive 14/14. Three surface's saved options, Markdown multi-line answers are sent verbatim, no new topics are introduced after restarting SQLite; repeated reception,
SDK system prompt/provider Drift, replacement Attempt, and ACK write failures must not start the model transport.
Combined readiness/replica prototype specialization 65/65; request/receiver 43/43 on Electron embedded Node, 0 skip.
Daemon final 1718/1725, original 7 failed name set added=[] / removed=[]; not all green.
These numbers do not prove that the execution builder, current permissions revalidation, real model, or packaged GUI have been completed.
The execution plan and startup state transition are still combined by the test fixture and have not replaced the real coordinator; the original execution plan is Memory/Skill in the actual SDK
The text is also not fully incorporated into the new execution preparation. It cannot be claimed based on this that long task recovery context is not lost at all.
See `output/user-input-prepared-request-u3-handoff-20260909.md` for details, where the last full result is the current baseline.

### 4.5 Three surface Pi source execution inputs (2026-09-09, production capture wiring verified)

This section updates the source input preconditions of §4.4 and does not mean that its execution builder/coordinator has been completed.

- `prepared-runner-input.ts` Unify capture/read/restore and Memory eligibility for non-secret SDK inputs;
  The ordinary session module only manages its own prepared request parent reference and first persistence, and continues to reuse the original unique winner.
- Orchestrator executes on the actual Pi adapter's normal/private/channel, capturing SDK input before Run/WorkUnit;
  The payload is reused when there is normal prepared execution, and no second SDK preparation is performed.
- `Run.requestSnapshot.runnerExecutionInput` persists valid task, provider description, tools/MCP/media schema,
  runtime features/paths, system/append prompt, SDK original model context, usedMemory and Skill source context.
  Does not save credentials, approval confirmations, sandbox/resource leases, or execute callbacks; the public parser does not accept this internal field.
- After awaiting SDK preparation and awaiting sandbox, continue to review the current provider, MCP, runner, and Memory; the current Host policy
  Parse after these awaits. The original source input is not the current permission, and the review will not be skipped because the source has been prepared.
- A non-Pi adapter cannot inherit the caller's forged runnerExecutionInput, nor forge Pi input evidence; its own recovery contract remains unimplemented.

Verification: Shared Capture/N03 Special 27/27; Electron Embedded Node Federation 70/70; Actual Pi + Native SSE Service 3/3,
Verbatim verification of persistent SDK prompts with actual requests, and verification of tool names, covering creation files, Engineer/QA file collaboration, and #421 Save after continuing the chat.
Daemon full volume 1728/1735, original 7 fail name added=[] / removed=[]; Daemon build/Web typecheck/diff check PASS.
This round has not changed the Runner/Core source code, has not re-run both, has not packaged/launched the GUI, and has no real models or screenshots.

The next step must be to consume this source snapshot: U3 request is still based on the original request/task snapshot, and the actual SDK task and task have not yet been unified.
Add Memory/Skill input; execution preparation must also bind the new answer to the source input, freeze successor valid options,
Verify current resources/permissions. You cannot just copy the old systemPrompt in and call the recovery complete.
Evidence: `output/run-source-prepared-input-u3-handoff-20260909.md`.

### 4.6 U3 source SDK input consumption (2026-09-09, source input slice verified)

The source request/task snapshot may be different from the actual SDK task, for example, the stored Task does not contain the accepted session context;
Memory/Skill append text only exists in runnerExecutionInput during runtime. Continuation must consume the same source Run
Real input, do not rebuild or recall from old requests to fill in, do not add compatible fallback to missing source SDK snapshots.

- Standalone read-only helper checks the source Run/Task/channel/cwd, the actual runner, provider and original Attempt
  Prepared input fingerprint, get source execution input. Confirm the owner first, and then read the text.
- Continue the task using the actual executed task text and retain the identity; the system/append prompt and Memory sources are inherited.
  Original valid input. Tool/runtime request caps are derived from real source options and do not adopt new tools or new agents.
- The fingerprint of the entire source execution content is added to the continuation context lineage; after the first request is saved, the source
  If the source of SDK text, tools, and Memory/Skill changes, replay will be refused and the first input cannot be overwritten.
- The original policy intent is still frozen separately; the old effective policy, approvals, credentials, callbacks, and resources are not copied. old
  runnerExecutionInput does not put in the successor request to pretend to be a new prepared execution. Subsequent dedicated execution
  The builder must re-verify the current Memory/Skill/provider/tool/permissions, freeze new SDK input and connect to the coordinator.
- This slice does not open the ordinary Run entrance or question and answer tool, and does not regard the request construction as actual recovery. The second question and answer,
  Current policy/resource CAS, receiver restart and macOS full matrix still require subsequent complete wiring verification.

This slice request 41/41, the source input is missing/damaged/foreign/task-prompt does not match and all are rejected; three surfaces
Memory/Skill text is retained at runtime. source helper line/function 100%, branch 85.71%, does not represent complete U3.

### 4.7 U3 successor performs input persistence (2026-09-09, storing/receiving slices verified)

The new Run that continues the first answer will also become the source of the next question. execution plan must save its own
`runnerExecutionInput` cannot only save the SDK fingerprint, nor can it borrow the original parent Run input during the second connection.

- This field is a required field for internal new contracts, and there is no default or old record fallback. Core only checks the general envelope,
  Identity correspondence between runner/task/cwd/provider and preparedInput; SDK text and tool semantics are still verified by Daemon/Runner.
- admission writes this field to the new Run.requestSnapshot in the existing transaction. request preparation remains
  As is, the execution input belongs to the execution plan, the original request or seed is not overwritten in reverse, and the SQLite table is not added.
- Binding readback and ACK must be compared with the complete execution input of the new Run. If missing or replaced, valid receiving credentials cannot be given.
- This is just a necessary persistence prerequisite for the execution builder. Current policy/resources, unique startup CAS, secondary questions
  Production scheduling and real App acceptance have not yet been completed, and automatic recovery is not claimed to be available just because the storage use case has passed.

This slice first reproduces the Core 4 behavioral red tests, and then expands to 49/49. Added second question/answer for three surfaces,
After restarting SQLite, go through the actual builder, SDK preparation, admission and receiver again, receiver 17/17.
The physical yield/start and execution plan assembly is still a test fixture, not a production coordinator, real model, or GUI.
Final Contracts 83/83, Core 901/901, Runner 169/169, Daemon 1803/1810 (original 7 fail, 0 skip);
Electron embedded Node union 107/107, Web type checking and three-package build:ci passed.
See evidence and next execution builder implementation unit
The source input is handed over to the successor (`user-input-source-and-successor-u3-handoff-20260909.md`).

#### U1-B receives lease and single renewal intention (history slice)

Reuse user_input_deliveries, migration 133 only adds field columns: revision, attemptCount, updatedAt,
claim owner/token/expiry, retryAt/errorCode, unique successorRunId. updatedAt of existing pending row
Initialized with self createdAt, without changing conversation_items or the real client database. Errors only save the closed code, not the exception body or model secrets.

- get/listDue/claim/retry are all queried according to workspace/thread scope; read verification request/answer fingerprint and canonical
  The scope and payload lineage of question/answer item. Cross-thread returns do not exist and corrupted records do not become retryable work.
- claim within BEGIN IMMEDIATE with expectedRevision CAS. required must have a valid wait checkpoint,
  The original Run/Attempt yielded, WorkUnit has no active attempt, and the original Task/step is still waiting; check the atomic tool tail number again.
  optional Only remains pending when there is no safe continuation point; canceled, completed or invisible consumer is marked obsolete and no Run is created.
- The first claim is assigned a unique successorRunId, which only indicates the intention to continue; it is reused for expired claims, worker replacements and failed retries.
  The claim token is renewed every time; lease 1–60,000ms, retryAt is not earlier than the current time and is up to one hour.
  Writebacks for expired leases or old revision/token/owners are all rejected. When successor Run already exists, do not recycle or retry, wait for U3
  The receiver is restored based on the Run, attempt, snapshot and applied evidence and cannot be started repeatedly.
- Cancel the legal pending/claimed/failed delivery that still has no successor when the same transaction is revoked, clear the lease and add revision;
  If there is already a successor or applied, cancellation using the old source is still refused. Corrupted claimed rows with missing token/intent do not provide compatible release.
- Status and control-plane invalidation are the same as transaction commit; DB two connections, reopen, lease expiry, COMMIT rollback
  There must be real ad hoc SQLite tests. There is no await in the transaction, and no model or process is touched.
- This slice does not provide applied ACK write entry. ACK must be sent by U3 on unique successor, new frozen answer input, receiving side exponentiation, etc.
  Submit when the current execution right is established; it cannot be marked applied without real evidence of receipt. List retry scheduling, Host coordinator, public API,
  Three surface hydration/UI, N03 and all original acceptance still need to be wired. Claim lease is not equivalent to enforcement authorization or OS stop certification.

Module: delivery types / migration / records / store / cancellation helper layering; waiting source verification
Extract the share from the existing cancellation module, preserving its conditions. Large sqlite-run-store and RunStore just add wiring.

Final special project 51/51, related Q&A/waiting 140/140, Core 703/703, Electron embedded Node 51/51;
Daemon 1520 pass / original 7 fail, the failure set remains unchanged. New module line 100%, branch 91.27%, function 96.43%.
The expiry list is only responsible for discovery, the claim does not start a Run, has no applied ACK, and is not a GUI/full U3 acceptance.
See U1-B Handover (`user-input-delivery-u1b-handoff-20260907.md`) for details.

#### Slicing implemented: User cancellation after safe yield (2026-09-07)

`cancelUserInputWait` Verify checkpoint, original Run/Attempt/fence, WorkUnit,
Task binding and current workflow step. Only valid waits for which there is no active successor are allowed; it closes the corresponding
WorkUnit/Task/step, the original Run/Attempt is still yielded, and the old execution events are not appended or the summary is rewritten.
Canceling the current step does not mean canceling the entire Workflow, all dependencies or independent branches; the parent aggregation still requires complete U2 wiring.

- The pending request becomes canceled; the answered request, receipt, and canonical answer item remain unchanged.
  U1-B is now broken down by persistence intent: pending/failed/legally claimed variable obsolete that this owner has not consumed and has no successor yet;
  New executions will not be canceled accidentally if there is already a successor, applied, damaged non-lease claimed or other consumer explicitly rejects it.
- wait revision, logical cancellation event, Turn/Thread recalculation, control-plane invalidation are the same as transaction submission;
  Errors including COMMIT failures are rolled back. The logical audit does not borrow the closed attempt header, the original fence is only the source data.
- Repeated cancellation and reading back the original results; after waiting for checkpoint, request-only cancellation is rejected to avoid leaving orphans waiting.
- The HTTP/RPC cancellation entry returns the original Run.status=yielded, active=false and typed inputWait.status=cancelled.
  Do not abort subsequently registered execution handles; returns HTTP 409/RPC -32009 when the source has been replaced or is no longer cancelable.
- Running/waiting sibling in the same round or different rounds maintains the original Run/Attempt/WorkUnit and Thread status.

Evidence: Cancel slice handoff (`user-input-wait-cancellation-u2-handoff-20260907.md`).
Core total score 594/594, Electron embedded Node special score 54/54, Contracts 75/75, API client 51/51, Web type check passed.
There are 1480 pass / 7 fail among the total 1487 items of Daemon. The failure name is exactly the same as before, not all green.
This is a real storage/HTTP/RPC cancellation after a trusted test fixture commit wait, not a real Runner safe stop, GUI or full U-09 acceptance.

#### Slicing has been implemented: Thread final state aggregation and waiting preservation during restart (2026-09-07)

Recurred: Turn retains A's waiting_for_input, but B's success/failure/cancellation callback or stale-run recovery
Still directly change Thread to the corresponding final state. Fix in Core shared wait for projection and Thread write boundaries, not for three surfaces
Fix the UI separately. When the final notification occurs before the Run status is written, only the Run to which the notification belongs is excluded, and other active Runs cannot be cleared.

- When there is a valid required wait, other queued/running or waiting_for_approval Run will keep their active status first;
  waiting_for_input is displayed only when no other activity is executing. Damaged/blocked Wait for blocked to appear, without fabricating recovery capabilities.
- Checkpoint reads and Thread updates are in the same snapshot of the savepoint; nested calls do not commit the upper-level transaction,
  Complete rollback if COMMIT fails, dual connection contention cannot write stale status. Infrastructure exceptions continue to be thrown and are not disguised as business blocking.
- Late final state notification does not reactivate the archive Thread; unarchiving by the user with explicit archivedAt=null is still allowed.
  The original unarchiving regression was caught in the full test, has been fixed and retested, and the intermediate failure cannot be omitted as a full green.
- Canceled/resumed waits do not overwrite subsequent final states. This slice is not responsible for answering claim/successor, nor does it modify the original yielded Run/Attempt.

Final evidence: Core 611/611, Electron embedded Node specialization 75/75, Web 219/219 and type check passed;
Among the 1491 items of Daemon, 1484 pass / original 7 fail, new failure is empty. Stop/start of real loopback daemon
The source waiting, single attempt, zero occupation and HTTP Thread status are verified; the crash sibling is a fixture structure and there is no actual kill process.
See Thread recovery handover (`user-input-thread-recovery-u2-handoff-20260907.md`) for details.
This is not a fix migration of any historically dirty state, a full startup recovery, a real model, or a packaged GUI acceptance.

restart at least distinguishes: request before writing; request has been written but not stopped; safe stop but transaction is not committed;
yielded has been submitted and is waiting for an answer; receipt has been submitted but not claimed; claim has been submitted but not started; successor has been started but not acked.
Each point must be restored with persistent evidence, it cannot be considered successful or replayable just because it is "not in activeRuns memory".
SDK idle only proves the SDK life cycle; the exit of OS sub-processes and Host tool jobs still needs to be proved by each executor.

### 4.1 U2 implementation: SDK typed yield and Host input source (2026-09-07)

This section is a complete U2 link under construction and does not change the exit threshold of §6. Not a delivered Q&A pause, nor a GUI acceptance.

#### Runner boundary

- Host boundary callback returns the closed set `{kind:"user_input_required", requestId, requestVersion}`.
  undefined means there is no pause request; any other shape reports a protocol error and is not considered completed by default.
- `runTask` Normal resolve still only indicates Runner completion; `PiRunnerYielded` is an independent typed control exit.
  Only thrown after SDK prompt/abort/idle have been closed. No compatible defaults are accepted that modify the normal result of yielded.
- deliberate yield does not send run_end / run_error. True Host failure and user cancellation retain the original semantics;
  Pause proofs cannot be generated when canceling a race with yield. The host still needs to re-verify the original fence, corresponding issues and atomic events.
- `sdkStoppedAt` only proves the SDK life cycle. It is not UserInputQuiescence, nor is it a command descendant,
  MCP Proof that the remote job or build task has stopped. The host shall not directly regard this timestamp as a complete checkpoint receipt.
- SDK 0.84.4 parallel batch will prepare all tools first and then execute the prepared projects. Now reproduced:
  After the second preparation is rejected, the first item may still enter the Host callback.
  Therefore, except for the prepare stage, the actual MCP, approval, permissions, hydration, media and other Host call entrances are shared.
  per-run admission latch, no new Host action will be started after closing. Callbacks that are already running must still complete cleanup.
- Not within tool/extension callback await session idle; abort Promise is collected uniformly outside the callback.
  SDK cleanup failures must not issue typed yield.

#### Core source identity and wait slot

- Ordinary conversations/private chats/channels are subject to the actual Run/WorkUnit/Turn. Not the taskId of each Run
  All correspond to Tasks in the tasks table; a normal session can only have Run.taskSnapshot.
- The source of the problem is frozen on creation of `taskBinding={kind:"stored_task"|"run_snapshot", taskId}`.
  stored_task must still exist, be running, and have the correct currentRunId when paused; run_snapshot does not forge a Task.
  Subsequent changes in the existence will cause the source fingerprint verification to fail, and the lost Task cannot be regarded as a non-Task compatible path.
- This is a new problem domain format that has not yet been opened to the model. It has strict requirements for reading taskBinding; no backfilling of real data,
  No new tables are added, no history is rewritten, and no default values are silently added to old records without fields.
- `findRequiredUserInputForAttempt` is the original fence query inside the Host, not a public query route.
  workspace/run/attempt + complete fence isolation, check the source of the freeze after finding the record.
- The same attempt can have at most one outstanding required wait slot, checked and created in the same write transaction.
  The user's early answer is that the receipt has been accepted, and the slot will not be released before checkpointing. optional does not occupy this slot.

The next step is to prove the Host pause coordinator and all executor quiescence, and then connect to the terminal / scheduler /
goal/cancellation/restart recovery. U4 still won't register for the question tool or create an entrance publicly until it shares the UI and complete wiring.

#### U2 Under Construction: Run/Channel Downtime Barrier

It has been reproduced and fixed. The two-second deadline of registry/channel worker is treated as idle, late registration escapes stop,
and Run preflight does not incorporate the waiting window. The new Run entry is rejected after the shutdown reason is locked; already registered in transit HTTP,
The entire Run request, channel drains, and subsequent settlements must be truly completed before SQLite is closed.
The queued observer receives a shutdown error but the durable queued work is not faked to complete; the Host completes before locking the screen and waiting
Start accounting and stop checking before Runner is called to avoid exceptions falling into illegal queued -> runner_failed transition.

The default shutdown wait does not use time to infer safety; explicit time-limited observation times out and returns an error without releasing execution.
This does not prove that OS descendants, remote MCPs, or media/plugin jobs have stopped, nor does it directly cause UserInputQuiescence.
Uncooperative executors still require subsequent observable blocking/termination protocols, which cannot be solved by resuming fixed sleep.
For evidence and producers that have not yet been covered, see Shutdown Handover (`user-input-shutdown-u2-handoff-20260907.md`).
The final proof of Runner typed yield is in Runner handover (`user-input-runner-yield-u2-handoff-20260907.md`).

## 5. U2-P: Real SDK pre-fix evidence

2026-09-07 The Pi SDK used for historical verification is 0.84.3. Currently installed version is 1.1.0; `_runAgentPrompt()` of `AgentSession.prompt()` will wait
`agent.prompt()` with post-run continuation, then `_emitAgentSettled()`;
`abort()` await idle, while `dispose()` just cleans up synchronously. It has been measured that the normal cancellation of the executing tool will wait for cleaning.
Both parallel tools will also be terminated, so fire-and-forget abort is not declared as a reproduced premature termination bug in this round.

The real red test for this round is:

- If canceled during the Host await of before_agent_start, the SDK may still start agent.prompt and send a request after creating an internal signal.
- The Host callback of before_agent_start / before_provider_request throws an error, and the SDK captures it as extension error and continues.
  The original Adapter can still eventually emit `run_end`.

Fix per-Run stop signal and first boundary error held by runner-pi independent `task-boundary.ts`;
The Adapter connects it to its own ModelRuntime, rechecks the model entry and payload hook after returning, and returns the original error to the Host.
There is no need to modify the global fetch/SDK, no change of permissions, no introduction of persistent checkpoints, and no marking of yielded in advance.
This is not the N03 prepared-request persistence implementation; this only prevents the request from being sent after it has been canceled or rejected by the Host.

Verification: Actual Adapter + Pi session + Ling extensions + OpenAI SSE parser; only replace provider transport for that instance
For in-memory Response, the test directory is created by itself. It does not connect to the Internet, does not read credentials, does not connect to external MCP, and is not a packaged GUI.
3 of the initial 7 items were red; after repair, it was expanded to 13/13, including tool boundary, concurrent run isolation, and dual tool cleaning.
and two competing sequences of host rejection and user cancellation. Runner total 51/51, Runner build/typecheck and Daemon typecheck passed.
New module coverage: line/function 100%, branch 85%; does not represent entire Runner or complete U2 coverage.
The evidence log index is found in U2-P Handover (`user-input-runner-boundary-u2p-handoff-20260907.md`).

## 6. The next complete implementation unit and exit threshold

1. U2 pause coordinator + Core atomic checkpoint/wait for transfer + Runner typed yield result: implemented together,
   At the same time, it accepts cancellation, late event, supervisor/recovery, Turn/Task aggregation, usage and workflow callback.
   Do not deliver "enumeration only added" or "tool return awaited" half links.
2. U1 remaining delivery state machine + U3 unique successor + scoped hydration/summary + N03 new input: verify crash reinvestment together.
3. After U4 API/client/shared UI is completed, register the question tool and publicly create the entrance; then run the complete U5/G/K/S/packaged.

| Required tests | Minimal assertions | Current status |
| --- | --- | --- |
| core pause transaction | complete fence, request/Run/Attempt/logical state/lease atomic rollback, wait no completion time | U2-C Core special project 25/25; Host safety stop has not yet been connected |
| core New Attempt and late callback | New owner is unique; old event, heartbeat, action, terminal cannot change the new result | Core resource/event isolation, captured hydration, two execution entrances and summary access see §8; complete pause/resume has not yet been accepted |
| daemon life cycle | does not call success/failure callback; does not occupy semaphore; does not automatically retry/goal continuation | not_run |
| workflow secondary question / fan-in | step.runId remains relevant; completed cannot be generated each time it is waited; success is achieved only when all evidence is present | not_run |
| Workflow independent branch | After A waits for the answer, B can be scheduled in time; it depends on A's summary and continues to wait | not_run |
| crash/restart full window | persistent recovery or explicit blocking; single successor; no blind replay when side effects are uncertain | not_run |
| goal accounting | yielded The cost is counted once; it is not considered as evidence of success; the real success after the answer can continue to the original goal chain | not_run |
| cancel/delete/optional | The old answer does not wake up and cancels the task; the receipt is not lost; waiting can be canceled but cannot be deleted directly | See §4 for logical wait cancellation slices; delete/optional/real recovery linkage is still not_run |
| UI/SSE/packaged | Same version, wait/answer/continue/final state, three surfaces have the same rules as child | not_run |

## 7. U2-C: Atomic wait for slices and late write boundaries (2026-09-07)

- migration 132 only adds wait status/revision/checkpoint/checksum and index to the problem table, without creating a new batch table.
  The source history is not changed. The revision numbers of checkpoint and answer receipt are separated so that early answers will not be lost during cleaning.
- `commitUserInputYield` Verify source fence, required questions, Host stop receipt, in the same `BEGIN IMMEDIATE`
  Complete tool log and pending approval, submission Run/Attempt yielded, logical wait, resource release, control plane invalidation.
  Resources are released according to the complete old fence before the active pointer is cleared; legal workflow_step owner-level leases are released separately,
  Not compatible with "old Run without Attempt". Transaction/commit failures will be fully rolled back.
- Core only verifies the trusted Host receipt and database facts, and does not itself prove that the OS child process has exited. The tool entrance remains closed,
  Models are not allowed to declare themselves safe-stop by calling this storage method directly.
- Semaphore acquire checks the current fence in a write transaction; resource lease checks atomically with INSERT SELECT,
  Prevent another connection from submitting yield after prefetching. Old heartbeat/renew/release does not affect the resources of new Attempt.
- The SQLite admission of `appendEvent` rejects the execution text/tools/results of yielded Run before the event file is written.
  Special `appendIgnoredRunnerCompletionEvent` only publishes fixed audit kind; does not allow any final state writing or business success.
  The direct Run setter does not override yielded and does not generate erroneous skill success/failure accounting.
- Turn projects from the effective checkpoints of all related yielded Runs, and cannot only look at the latest sibling; A waits for input, and B completes
  Still waiting. If the checkpoint is damaged, it will show blocked, and the state can be restored without forging. History progress also does not keep the trace running forever.
- The first logical transfer of Daemon runner cancellation carries the original fence; the replaced/yielded old callback does not change the new work.
  Ordinary cancellations of the current execution are still retained. Waiting for task's owner/system cancellation protocol pending complete U2 wiring.
- Existing UI status consumers have an explicit distinction between "Execution yielded" and "Waiting for user input", no green success/red failure.
  The thread fallback that lacks durable wait data remains blocked and cannot rely on Run yielded to create a recovery basis.

Verification: Core 554/554 (including 25 suspended special items), Contracts 75/75, UI-core 137/137, Web 219/219;
Daemon cancels isolation/audit 5/5, approval recovery/supervisor 9/9; Contracts/Core/Daemon build and Web type check passed.
For the specific red → green process, logs and remaining entries, see U2-C handover (`user-input-atomic-wait-u2c-handoff-20260907.md`).
No real model request, no packaged App test, no real database modification; cannot be marked as complete U2/U3/U4/U5 or G/K/S to pass.

## 8. Captured execution admission and summary release sequence (2026-09-07)

This section continues U2 and does not create a new execution plan. The latest design round of the source task "Find Codex Problem Description"
01a077d1-3330-71f2-89e8-f9b9875aadc5 has been rechecked and no new decisions have emerged that conflict with the joint design.
The user has confirmed the complete link repair according to Core, normal execution, approval recovery and testing; no new tables will be added, no real SQLite will be changed, and no code will be submitted.

### 8.1 Completion rights are not "Run looks like it's still running"

The identity is captured before Host dispatch, including workUnitId, attemptId, runtimeInstanceId, and fencingToken.
The callback must not re-establish its identity after finding a new attempt using the current activeAttemptId.
Core's `appendExecutionEvent` and `transitionRunExecutionStatus` are mandatory fence entries; Host management
Using the existing independent entry, the fixed type audit still uses `appendIgnoredRunnerCompletionEvent`.
Instead of adding an optional fence to the Runner and letting it pass by default.

SQLite INSERT/UPDATE self-validation Run → WorkUnit → current Attempt, linkedRunId, complete fence,
status and endedAt. The pre-check is only used for early rejection and cannot replace the verification within the write statement; when another connection takes over after the pre-check
Old writes must still fail. Rejection occurs before event files, tool invalidation, artifact forks, and external streams.

| Boundaries | Allow | Deny |
| --- | --- | --- |
| hydration / new tool / successful conclusion | original identity is still current and has not stopped | new attempt, yielded, final state, new work in cancellation |
| Cancel/timeout cleanup | Current identity's tool update/end, run error/cancel, and failure ending | Cleanup of successful conclusion, new tool start, and other attempts |
| Final state business callback | The legal final state of the Host with the same original identity can start the approved interrupt redirect continuation | The old identity that has been replaced cannot be released or settled again for the new attempt |
| Late audit | Fixed stale_runner_completion_ignored, keep old sources | Arbitrary tool/result spoofing audit |

The two entrances of normal execution and approval-resume share Core access, and you cannot just modify the orchestrator.
The old callback finally only releases the lease/semaphore of the original fence; it only removes the ActiveRun registration of the same attempt.
Final state reconciliation requires original identity matching, not reopening for execution; the two predicates must not be merged.

### 8.2 Summary is a derivative of the approved final state

The order is fixed as: approved atomic execution event → state CAS of captured fence (approval is restored to its atomic terminal
commit) → derive summary → the downstream business callback of the original identity. Success, failure, and approval recovery are not supported in CAS
Summary was written before; if CAS fails, the original file bytes will be left unchanged, and only the fixed late audit will be appended.

summary does not serve as SQLite authority, nor is it new completion evidence. File writing failed after database submission
Already submitted running results will not be reversed; summaryPath is a derived file location, not proof that the file exists or that the content is trustworthy.
Consumers and subsequent recovery cannot be completed based on this path inference task alone. Files and SQLite do not promise atomic commits across media.

### 8.3 Evidence and residual boundaries

- The tool loads 13 items: current, cached replay, materialization attempt, complete identity forgery,
  canceled/yielded/succeeded, late rejection; does not return new schema, nor pollute new attempts.
- The real execution path first reproduces 5 behavior failures among the 6 items: the new owner is settled by the old success/failure, ordinary and
  Summary of approval recovery is overwritten when completion CAS fails. The test runner is in memory and not called the real model or GUI.
- Core 14 items cover complete identity, final state/unbinding, owner change during payload normalization, two SQLite
  Connection competition between prefetch and UPDATE, and the difference between timeout cleanup and new tools.
- Full verification found and repaired this interrupt redirect regression: the original identity callback is still required after the Host has canceled the original run;
  Added host-cancel / replaced-terminal paired test cases. The test cannot be passed by restoring any final state callback.
- For the complete log, full failure list and final status, see
  Perform a write isolation handover (`user-input-execution-admission-u2-handoff-20260907.md`).

This is still not complete U2: Runner typed yield, Host/SDK/OS real stop, logical wait cancellation, restart recovery,
The only successor, answer delivery/new freeze input, shared question UI and original G/K/U/S/packaged all matrices remain unfinished.
Not equating local late-write admission with all external side effects already having safe pause protocols.

**VERDICT:** Core life cycle wiring requirements and Runner reproducible pre-risks have been clarified; there are no new ones that require user selection
Product direction. Full suspend/resume is still to be implemented and tested above, not marked CLEARED.
**UNRESOLVED DECISIONS (updated on 2026-09-08):** N03/batch and normal/private chat attribution, MCP/SDK internal link
It has been authorized for continuous implementation and will no longer be confirmed one by one based on the number of documents. External Relay, T2-B, and AR strategies are still pending independently;
Don't change colleagues' WIP, don't submit code. The pending records in the previous historical slices are covered by this update, which does not mean that the implementation has been completed.

## 9. U2 internal pause barrier increment (2026-10-03, production routing has not yet been enabled)

Implement independent modules according to established contracts, without rewriting Pi sessions or stuffing SQL/executor logic into Orchestrator:

- The sequential `request_user_input` of the opt-in inside the Runner is actually connected to the SDK active tool list. The Host receives only toolCallId and untrusted question payload; the question source/fence/idempotency is still selected by the Host. Strict receipt only retains kind/requestId/requestVersion, prohibits accessor/extra fields, and freezes copies. Close the shared Runner latch before the required callback returns; typed yield will be given after the SDK cleanup is completed.
- `AttemptExecutorGroup` Synchronously retains captured Run/quaternary fence, private ticket authentication, same-time access closure and effect launch re-verification. The producer must register before the fork is started; late registration is prohibited after shutdown. Host independently verifies whole-operation durable proof, unknown/timeout/callback return/leader exit cannot become a security settlement or release permission.
- `UserInputPauseCoordinator` After the synchronous Core is created, the host access is closed with the callback, and required takes precedence over other boundaries; typed SDKyield → this attempt drain → the final real event watermark → Core atomic checkpoint. No ActiveRuns cancellation or global idle, no hidden terminal finalizer/resource release. The early answer is to save the outbox first, and claim is rejected before safe yield; blocked retains the original execution right and has no safe wait.
- Core shares durable veto with transactions covering Broker activities/unknown, Host command journal, source media and unknown tool protocols, and is reused by yield/claim. Full fence and immutable history sources do not borrow the identity of the successor; they do not change existing records or treat the terminal as a known stop.

The currently executed command journal `completed` still clearly descendants=unverified; when media/MCP/plugin/remote lacks the complete ownership/confirmed-stop protocol, the required yield remains blocked. You cannot change strings, clear blockers, or cover capability gaps with SDKidle.

Actual automatic verification: Core1071/1071, Runner244/244, first Daemon2225/2225. Independently reviewed canceled create replay/pending expiry have been isolated and confirmed by SQLite RED. After repair, group/coordinator/probe50/50: Core create idempotent receipt is not equal to request and is still active. Create and boundary share active guard. Expiry only vetoes pending. The accepted answer is still valid; required matches the current identity before it is closed. The independent narrow review has been closed, and finally the full set of Daemon 2229/2229, exit0, 0fail/cancel/skip has been stabilized; the abort log does not count as a pass. The three surfacecoordinator tests are real PiSDK + temporary SQLite + deterministic provider transport, not executeRunRequest/real model/GUI. See `output/e6-20260928/U-PAUSE-SLICE-20261003.md` for the complete log and outstanding items.

Production also requires specific executor protocols/wrappers, Orchestrator typed-yield and blocked preservation, physical-close accounting/Goal/channel scheduling, unique answer continuation and current permissions/resource verification, delivery/recovery/API/shared UI and packaged matrix. Do not create route open tool to production model/expo until completed.
**UNRESOLVED DECISIONS: No new user product decisions. The above is engineering access control and is not completed due to internal slicing by declaring complete U.**

## 10. Persistent members and file side effects boundaries of U2 Host operation (2026-10-03, under implementation)

Memory group and domain execution records must be connected one-to-one; model toolCallId, success text, and paired tool_end are not connected through this connection.
The operationId is created by the group and the complete Run/Quad fence, kind, toolCallId, parent/producer are persisted before any asynchronous preparation or derived start.
The new Host operation journal only records executive members and security facts, does not add UI batches, does not rewrite old history, and does not grant database row replay capabilities; live tickets are still held by the original Host store private objects.

The status is `admitted → launched → safe | unknown_outcome`:

- The domain evidence binding is irreplaceable and one-to-one. It uses the executionId actually returned by the Broker or the executionId actually returned by the Host command. It is not recorded based on the tool name.
- The first physical side effect is rechecked with the captured owner and journal launched writing to share the synchronous SQLite writer boundary; subsequent effects of the same operation are still rechecked synchronously and cannot be checked only at the asynchronous callback entry.
- File snapshot/evidence preparation remains outside the transaction; every real write/delete callback goes into the guard. Rollback only processes the effects that have occurred in the original operation. It allows bounded cleanup after closing access, but the original owner must be maintained and cannot be written by the successor.
- After the side effect occurs, if COMMIT fails, callback is thrown, or thenable enters synchronized launch by mistake, it is not allowed to roll back the memory launch fact and then declare known-no-start. Durable admitted/unknown still blocks yield/claim/restart; an observation timeout does not change it.
- The first safe closed set only contains the real no-start that has not been launched and has no effect on the domain, as well as the complete file Broker facts: the original source, bind-before-start, terminal known outcome, real result digest, sealed policy/result artifact and time/lineage are all independently verified. The safe row is read again and revalidated in the yield/claim transaction, and the previous cache is not trusted.
- The approved file result is also sealed in SQLite; artifact-created public metadata excludes sealedPayload/contentSha256. Do not read old results from current disk to replace archiving evidence.
- The preparation helper/OS descendants of the launched command, as well as the MCP/media/plugin/remote job, have no whole-operation and remain unknown when the contract is terminated. You cannot use the main command not_started to cover up the derived helper, nor can you use the universal callback to complete the upgrade safe.

Access control requirements for this film: real temporary SQLite, accurate domain binding, dual connection owner change, parent-child membership, reopen preservation, no side-effect rejection, real File Broker multi-file write/deletion/rollback, off/shadow/enforce no bypass, and the delete rollback recovery gap introduced by the new guard. See `output/e6-20260928/U-HOST-OPERATIONS-20261003.md` for logs and status.
This section is a continuation of the existing engineering contract and does not mean that the tool has been opened for the model; Orchestrator non-terminal preservation, physical-close, answer continuation and packaged Computer Use still continue according to §9 access control.
**UNRESOLVED DECISIONS: No new product decisions are made; the complete U must not be announced as available before the above production wiring and verification are completed.**

## 11. U2 local writer and retained authority layering (2026-10-03, incremental under construction)

`enableUserInputPause` only allows trusted Host internal verification opt-in, which is turned off by default and does not read the public Run input.
The question and answer capability also requires the frozen `harnessFeatureSnapshot.toolBroker === "enforce"`, canonical source item, and non-delegated execution of the run.
off/shadow does not expose `request_user_input`, nor does it create a Host tracker that relies on Broker receipts due to internal opt-in; retains the original file execution semantics,
Do not secretly upgrade the mode to enforce. Initial preparation, re-preparation/recovery and coordinator execution share the same ability determination.
If true has been archived but the current judgment is not satisfied, `prepared_tool_capability_changed` will be used to reject, and the archive input/fingerprint will not be modified;
Archived false will not add tools when the current gate is opened. The complete file effect/stop certificate still only recognizes the actual durable Broker receipt.
Prepare, archive, restore, extension and real SDK use the same `initialToolSurface.userInput` selection tool; explicit false takes precedence over callback presence.
Archiving true cannot be restored after the gate is revoked, and archiving false cannot temporarily add tools because the gate is opened later. Fingerprint verification is not relaxed.
The required check is rechecked before and after lock await, and cannot rely on a check before await to allow the provider to continue.

There are three different facts about suspension, which are not interchangeable:

1. The SDK has exited and unsubscription/dispose completed (typed yield).
2. The outermost Host callback of the captured source and the derived **local writer** are actually completed; including Broker post-writing and cleanup.
3. Core's independently verified whole-operation physical/effect evidence has been submitted; only it allows safe checkpoint, lease release and answer successor.

`AttemptLocalWriterGroup` is responsible for item 2: synchronous registration, private completion closure, prohibiting new callbacks after closing, and independent background producer pre-registration.
A limited observation window only returns blocked and does not release members or generate security evidence. Neither SDK/Host operation observation nor local writer observation can block the execution function indefinitely.
`ActiveRunRegistry.retainBlockedAttempt` takes over the remaining callbacks before the function returns; after the local writer is actually completed, it only cleans up the live timer/entry/completion, retaining SQLite Run/Attempt/resources and unknown blocker.
The original source cleanup can only remove the same live object and does not touch the successor. When there is no safe wait for pending required, generic cancel shall not finalize the retained source and release the permission; the yielded wait will continue to use the existing atomic entrance if it is canceled.

File/command admission is captured before the outermost approval queue; file uses real Broker receipt, command/native preparation each persists members and is rechecked before real spawn/send.
After the native helper actually spawns, the COMMIT fails and the handle cannot be lost immediately; the unified close/deadline observer and the original source bounded cleanup must still exist. Kill returns true/pipe destroy/deadline, which proves that it is not stop. The current command/remote does not confirm that the scope is still unknown.

Reviewer registers the private local producer in the first synchronization step of actual `runTask`. Each retry has an independent ticket. The underlying Runner and output verify the real resolve/reject before releasing it.
Manual/deadline can return in time, but the physical slot of the coordinator waits for the underlying promise to be truly settled; the settled path does not occupy additional microtask, and retry resets the settled state. The outer approval callback is responsible for writing to the Store/CAS behind the Host.
This local completion does not generate Core safe/remote stop and cannot release unknown. The entire Media background chain has used shared `MediaLocalExecutionRegistry` to replace the placeholder producer that lost the finish closure: reserve before the first write, capture the original source once, and cover the dispatch/catch tail write, timer → tick, collector and completion after binding; 202 or parent callback return does not count as drain. Shutdown first disables new effects/clears the futuretimer, waits until the local writer has entered, and then closes the Store without forging a remote stop.
Core verifies and saves the `executionAdmission` of the existing child request in the same Media creation/reuse transaction; only verified, frozen, and one-time internal snapshots of the same Store can retain the real fencingToken, and ordinary secrets and forged requests are still desensitized. The serializer re-verifies the actual SQLite transaction and the original owner after the masked traversal. Reuse and verify the source/digest/toolCall/child-job link, and do not resubmit when restarting, approving, or manually missing the original opaque capability; late writes from the old parent/child replacement are explicitly rejected.
The control entry is verified before any intervention/step/approval/resource is written; the channel first verifies all linked nonterminal/non-yielded Runs to avoid partial cancellation. Ordinary terminal-linked reconciliation is not accidentally damaged by required wait, and is safely yielded and waits for Core atomic cancellation of transactions.
Reviewer37/37, real Orchestrator shutdown1/1, the latest merged narrow matrix 136/136 and the full set of Daemon 2383/2383 have all passed (0fail/cancel/skip); see `output/e6-20260928/CONTINUE-HERE.md` for evidence and subsequent status.
Media local slice Core37/37, Daemon74/74 narrow matrix and finally Core1172/1172, Daemon2432/2432 full passed, two independent narrow review 0 new finding; frozen source code and all original RED are retained in `U-MEDIA-LOCAL-ACCEPTANCE-20261003.md`. Media independent typed remote receipt/physical proof, complete evidence of other executors, retained restart, answer continuation/delivery/recovery and new packaged Computer Use are still to be continued under the same overall plan. Local full does not pretend to be integral U or GUI acceptance.

UNRESOLVED DECISIONS: No new product decisions; this is the implementation layering of the established security contract, and the overall U has not yet been completed.
