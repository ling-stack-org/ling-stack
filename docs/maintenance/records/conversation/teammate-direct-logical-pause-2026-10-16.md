# A28 — Teammate direct logical pause and terminal reconciliation

Date: 2026-10-16. Status: Detailed design is frozen, product implementation and new behavior verification have not yet been completed.

## 1. Problem, measured evidence and scope

The end of a Runner call does not mean the end of a logical private chat reply. The real host has been submitted for approval, suspension or Q&A
When yielding, the original reply still belongs to the original teammate, private chat thread and canonical turn, and should not be changed to failure.
Nor can it be regarded as a success just because the model has a narrative. After the resume execution is actually terminated, it must return to the same message to complete the closure.

Root is running `packages/daemon/test/teammate-direct-logical-pause.test.mjs`, correct fixture
The log after the premise is `output/e6-20260928/a27-20261016/a28-corrected-first-logical-pause.log`：

- Among the six cases, four were ordinary success, failure, empty result, and user cancellation; two shutdown business assertions failed.
- Both items have reached the real approval checkpoint: revision from 1 to 2, and the original Attempt is
  `lost/runtime_suspend`, Run/WorkUnit is still `waiting_for_approval`。
- But the SQLite private message is written as `failed`, the error is `Private execution failed.`。
- The tests include independent home/workspace, real index stop, HTTP/SSE, and SQLite reopen;
  Not faking a pause with an error string or handwritten status. The authors of this design did not rerun these tests.

The failure of the first run fixture is not the above business RED:`read_only` session policy put workspace `read:ask`
Normalized to allow. Existing fixture has only Agent profile changed to
`{mode:"standard",requiredForTools:["read"]}`, the six examples and the original assertion remain unchanged.

This slice does not add new tables, migrate real history, modify permission policies, or enable unfinished public Q&A continuation.
Do not rewrite the three session UIs, do not change multiple Agent fan-in, and do not use the main CI as a threshold. The primary CI continues to be deactivated.

## 2. Checked existing links

- `features/teammates/direct-replies.ts`：`await startRun` Called unconditionally after returning
  `finishProjectedRun`;Except succeeded/cancelled, if Run exists, write failed;
  Its callers call all except ready `onBlocked`. Changing only one state branch will still cause the SSE to be terminated by mistake.
- `direct-execution-projection.ts`: Real-time narration of private chat messages, but runtime update is currently
  There is only the message ID, which alone cannot protect against late callbacks of the old Attempt after a pause.
- `direct-message-narration.ts`:GET can supplement narratives and segments from persistent RunEvents,
  Not responsible for life cycle. So only live Promise is fixed, refresh/restore may still be out of sync.
- `direct-run-owner.ts`: There is a read-only owner check; Run has no turnId and must be read.
  `getLingTurnForRun` and Turn–Run link, which cannot be inferred from an existing field or thread latest pointer.
- Core `approval-resume-store.ts`：`commitApprovalResumeSuspension` in real affairs
  Atomic commit checkpoint revision, Attempt lost, resource release and runtime audit, retaining logical state.
- Core `user-input-wait-store.ts`：`commitUserInputYield` Atomic commit checkpoint,
  Run / Attempt yielded, WorkUnit waiting, clear activeAttemptId, and release the original fence resources.
- `server/router.ts` of `maybeContinueRunInterventions` and `index.ts` of
  `afterChannelRunTerminal` The termination callback of normal execution/approval recovery/daemon recovery has been received.
  But the private message has not been closed yet. The function name with Channel does not mean that it only handles channels.

## 3. Modules and data flow

Reuse existing owners, narratives, checkpoint parsers, and Core transaction facts. Add a new focused
`features/teammates/direct-message-lifecycle.ts`, do not stuff classification rules into large routers.
It contains read-only fact loading and pure lifecycle classification; live, GET, terminal reconciler share this classification.
Persistence uses Core's short atomic verification/conditional update and does not put Daemon UI logic into SQLite mapper.

```text
live startRun settlement -----+
GET /teammates/:id/... -------+--> one synchronous readSnapshot
terminal/recovery hook -------+        |
                                      +-- message + owner + canonical Turn/Run
                                      +-- WorkUnit + original/current Attempt
                                      +-- approval/yield proofs + durable narration
                                              |
                                     pure lifecycle classification
                                       /          |           \
                                logical-open   terminal    indeterminate
                                   pending     exact result   preserve + diagnostic
                                       |          |
GET: return read-only DTO <-------------+----------+
live/terminal: guarded short commit --> invalidate private message view
```

The new type/helper name is a plan and does not represent an existing API. Specific responsibilities:

- UI: Continue to use the existing private message and shared conversation components, and do not judge completion based on text.
- Daemon lifecycle: classification, description and results visible to end users; no tools are started, no approval is given, and no lease is released.
- Core persistence: Recheck observation, message attribution/link, status and proof revision within its own writing transaction;
  If the verification fails, stale is returned and unconditional overwriting is not performed. No new escape hatches for general arbitrary affairs shall be added.
- Routing/recovery adapter: only pass in the submitted Run identity, call the same reconciler, publish the existing
  Private chat invalidation; whether the HTTP response exists or not does not affect persistence.
- Test: Keep the existing six cases, increase the real recovery and proof boundaries, and do not produce false closed loops in the handwritten success state.

## 4. Single snapshot fact and owner check

Loading must be synchronized at once `store.readSnapshot` Completed within, cannot await; reread the message first,
You cannot replace the current fact with a linkedRunId from a pre-paged, old callback, or old DTO.

1. message is `ai-teammate`, workspace, teammate, directThread, author match the request scope.
2. directThread does belong to this teammate; the kind of canonical LingThread is `teammate_direct`，
   teammate/workspace matches and does not exist for channel/workflow ownership.
3. message.linkedRunId, Run ID, Run.teammateId / threadId matching; original Run canonical
   Turn and Turn–Run links exist and have the same owner. Not allowed `thread.activeRunId` or the latest Turn alternative.
4. For the request snapshot generated by this implementation,`linkedMessageId`、`sourceMessageId`、threadId、
   turnId, teammateId must correspond to the real source; reuse existing input snapshot / source anchor
   check. If it is missing or damaged, the owner will not be replaced and the source of the private message will not be borrowed from another one.
5. Run.workUnitId, WorkUnit.linkedRunId, workspace/participant and corresponding Attempt
   workUnitId/runtimeInstanceId/fencingToken must be consistent.
6. Only read the proof and description of this owner/Turn/Run; those of other Agents, channels or sibling Turns
   The waiting/terminal record cannot meet the condition. Q&A requestId was found by the same Turn canonical anchor.

If owner is not established, indeterminate is returned immediately, and external content is no longer scanned to "complete" the result.

## 5. Classification and evidence requirements

The classification result distinguishes at least `active`、`logical_wait`、`terminal`、`indeterminate`。
`logical_wait` Bring specific proof kind/identity/revision; it is not task success, nor authorization credentials.
`pending` Is the existing message storage state and is not equivalent to "proven safe pause".

### 5.1 Running, queued or normally holding approval

The message remains pending while the owner of the Run / WorkUnit / current Attempt is consistent with the valid execution fence.
Live approval waiting must still read the corresponding approval, checkpoint, and basis; it cannot be because the Run string is
Waiting recognizes the approval of an orphan or alien owner. No process record does not mean that execution rights can be released.

### 5.2 Suspension of approval: approval_wait

Verify the authenticity with the same snapshot `commitApprovalResumeSuspension` Corresponding combination:

- Both Run and WorkUnit are `waiting_for_approval`;checkpoint is pending or approved.
- The corresponding fields of approval ID, Run ID, toolCallId, actionType, and checkpoint are exactly the same.
  The approval status is compatible with checkpoint and does not treat rejected/expired/cancelled approvals as pending recovery.
- `resumeBasis` Pass the existing schema/fingerprint verification; basis.workUnitId is consistent with Run,
  `priorAttemptId` Points to original pause Attempt, tool side-effect fingerprint matches approval.
- Pause Attempt for `lost`, with endedAt,`errorCode === runtime_suspend`, its complete fence
  Consistent with associated runtime suspension audit/checkpoint; current activeAttemptId does not point to someone else.
- checkpoint revision is compatible with the submitted audit source above; cannot just use revision greater than some constant
  or only `errorMessage` If suspend is included, it is regarded as a real suspension.

classified as `logical_wait/approval_wait`: Keep text, segments, original message ID, linkedRunId
and Turn, message pending, no false failure.`signal.aborted` Only transport/runtime status is described.

### 5.3 Suspension before approval and resumption of distribution: resume_pre_dispatch

This is another legal form and cannot be applied to waiting_for_approval: Run/WorkUnit is running,
checkpoint is `resume_pending`, approval means approved. Original approval basis/side-effect
lineage must still be established; suspend Attempt must be `checkpoint.runnerResumeHandle.attemptId`，
Instead of borrowing basis.priorAttemptId or thread latest Attempt.

Verify the closure ownership of handle kind/runner/run/Attempt, the current WorkUnit pointer, and Attempt's
lost/runtime_suspend/endedAt, corresponding to submitted suspension audit and revision.
If it is true, pending means that the recovery has not been completed; it does not mean that the command has been executed, and it must not trigger tool distribution again.
The current mapper of handle is just JSON cast, and the existence of handle cannot be regarded as passing runtime validation.

### 5.4 Submitted required questions and answers yield

reality `getUserInputRequest(threadId, requestId)` and `getUserInputWait` The reading results together form
Enter evidence; reuse its request/source/checkpoint hash, fingerprint, version, revision,
Water level and time verification. You must also check:

- required request is pending or answered; wait is waiting that is compatible with the original source.
  Or resuming, do not treat blocked/cancelled/resumed as "still waiting for the user". answered does not mean that the run has continued.
- The original Run / Attempt are both yielded; WorkUnit is waiting_for_input, activeAttemptId cleared;
  The complete four-tuple of unit/run bidirectional link and source.fence corresponds to the original closed execution.
- source workspace、private participant、canonical thread/Turn/item、task binding、cwd
  All match; run/attempt endedAt is consistent with checkpoint.quiescence.stoppedAt.
- canonical question anchor, requestVersion and submitted lastRunEventSeq belong to the same source;
  Don't lend the successor's event level or fence to the old Q&A. When wait actually enters the subsequent run, press the subsequent lineage
  Classification does not require the new Attempt that has been taken over to continue to meet the original waiting source form.

The ____ does not work `findRequiredUserInputForAttempt` Looking for committed wait: This method only looks for
`wait_status IS NULL` And it requires the current owner, activeAttemptId to be cleared after yield.
`getUserInputWait` Prove that the checkpoint after submission does not allow the UI to perform another commit.

### 5.5 unknown / corrupt proof / not drained writer

typed yield, Runner Promise settled, memory activeRuns is empty, HTTP disconnected, are not safe
Suspension of proof. For example, there is an unpaired durable tool after the real required receipt._start, Core will refuse
quiescence commit; Run/WorkUnit and original fence must still be retained.

This case is classified as indeterminate, existing persistent messages and blockers are retained, and scoped diagnostics are logged.
No disguise `logical_wait`, ready or completed. The original message is pending and can continue to be kept pending.
However, "safe waiting" cannot be declared internally, let alone releasing lease/attempt, clearing blocker, or restarting tools here.
Corrupted history failed messages cannot be automatically reset to pending without proof.
Valid independent terminal facts can close subsequent executions that have ended; expired history checkpoints must not be reversed
Cover it. If the ownership/status of the current terminal itself is inconsistent, it is still indeterminate.

### 5.6 Narrow termination of true cancellation before dispatch

Canceling the entrance may be the real end `teammate_direct_reply` WorkUnit, but Run has not been created yet.
This is not allowed pre_dispatch writes any canceled: Core reader must verify the original message and native
Complete ownership of thread, canonical source/Turn/input snapshot and WorkUnit request;
WorkUnit must be canceled and have endedAt. When Attempt is present, it must also be true canceled and complete
fence matches; without Attempt, there must be no distribution record. Only this observation is available with the reconcile closure canceled.
GET and bounded start patching reuse the same Core fact, do not create Run, do not redeploy tools, do not change history.

## 6. Writing, SSE and old callbacks

`store.readSnapshot` Use query_only, is a read-only transaction. The runtime updater must not be called within it,
Nor can it be used as the original after the snapshot is returned. `WHERE id = ?` Write unconditionally.
Persistent updates must go through Core short-write transactions: recheck the same observation’s message identity/link, owner,
Run/WorkUnit/Attempt status is related to fence, proof identity/revision, and then conditional update.
If there are changes, reject the old patch and re-read/classify it; you must not silently retry the old text across the new Attempt.
Idempotent hits with the same value will not change updatedAt, and invalidation will not be issued repeatedly.

The live projection captures the full fence of the original Run and Attempt during writeReady. Every statement, error,
Writing of ready, delta, and settlement callback requires rechecking captured fence and current message link:

ready producer must carry its own fully captured sourceFence; projection is missing the payload,
Or if it is inconsistent with the current Attempt of the same snapshot, it will be directly no-op, and the permissions cannot be reversed from the "latest Attempt".
Queuing only transmits the real local Attempt identity; the duplicate caller does not have the original producer permissions and does not forge fences.

- When the original Attempt has been lost/yielded, terminated, or the successor has obtained execution rights, the old callback no-op.
- When the original message has been canceled/terminated/replaced, it cannot be changed back to pending by late delta, nor can it be overwritten with the new text.
- Closing after recovery is done by the Host reconciler based on the current persistence facts, without borrowing the permissions of the old Runner callback.
- The live Promise settlement/catch must also match the complete Attempt fence it originally captured; it is currently replaced
  When the successor or fence has not been captured, it only returns read, does not reconcile, and does not send a final frame.
  The Host terminal/recovery entrance does not use old fences.
- The catch path must also classify/core the owner first, and all abort or exceptions cannot be unconditionally blocked.
- After transport close, no events are written to response, but persistent classification/closing is still executed normally.

`logical_wait` and `active` The message remains pending and onDone or onBlocked is not called;
Closing/ending the HTTP transfer itself does not send the done/error/blocked business termination frame.
Only trusted terminal categories have final onDone or raw finalization fail/cancel semantics; cancellation is not suspension.
indeterminate only logs diagnostics, not old `else -> onBlocked` False end.

## 7. Terminal reconciliation after real recovery

Original `createAiTeammateDirectReply` The Promise has been returned after being suspended, and will not be entered again if it is restored successfully.
Therefore, "Pause failed" is only the first half of the chain and cannot be accepted here.

1. Normal execution, approval recovery/rejection, and daemon recovery’s afterRunTerminal all call the same
   Private chat reconciler; reuse router/index existing shared entry, non-private chat Run immediate no-op.
2. Locate its original linkedMessageId with terminalRun identity and reload the complete snapshot;
   No teammate updates are used, and no second private chat reply or new turn is created for recovery.
3. Verify the final consistency of the real Run, WorkUnit and the final owning Attempt; approve the recovery and check the current
   checkpoint/continuation terminates lineage. It is not considered succeeded just because endedAt or has a final statement.
4. succeeded uses the same owner durable narration: it is ready only if there is text or real generated media;
   Empty body and no media maintains existing localized empty-result failed semantics. true failed, canceled
   The existing diagnosis and cancellation meanings are retained, and success cannot be changed to eliminate red errors.
5. Publish existing private chat view invalidation after short atomic check/condition update. Repeat hook, repeat approval,
   Restart scanning is idempotent, without repeating text, messages, or re-running the tool.
6. If the terminal has been submitted and the process crashes before the private chat is updated, the candidate linked pending messages will be restored next time
   Do bounded idempotent reconciliation; GET also has a read-only fact projection, and does not rely on old SSE/Promise to survive.
   Do not poll the entire database, do not start new executions, and do not batch migrate old failure histories without authorization.
   When the message link is not submitted for the first time, Core needs to verify the unique canonical according to the original linkedMessageId.
   WorkUnit/Run; dispatched operations cannot be treated as pre just because message.linkedRunId is empty_dispatch。

GET and live final DTO use the same classifier / narration projection: the same owner, the same body,
In the same state, GET does not secretly write to the database or initiate recovery. The eventual consistency of persistent state is the responsibility of the Host reconciler.

### 7.1 True recovery acceptance of exposed existing seams

- Harness approval recovery already has the target Attempt when the coordinator claim is successful; the Daemon needs to be asynchronously
  Runner preflight binds the complete fence and continuation of the database Attempt. Otherwise, an error occurs when the machine shuts down.
  If attempt is still empty, generic WorkUnit failed will occur, causing a split of Run running / WorkUnit failed.
  Stop in real tool_available before start existing `resume_pre_dispatch` Atomic commits; there are current or unattributable
  durable tool_start must not prove safe pause, release and replay. Core re-cores tool boundaries within short transactions.
  A successful pause returns the original Run id instead of undefined to prevent the coordinator from returning the physical when dispatch fails.
- HTTP manual rejection needs to be done in the same way as startup recovery. `finalizeSuspendedApprovalDenial`。
  The original live Runner still observes durable denied by itself; only the real suspended owner is closed by the strict finalizer.
- The invalidation after the private chat status is closed uses the existing `runs` Domain: of the current UI `teammates` Domain only refreshes
  Teammate list, selected private messages will not be refreshed. There is no need to add a new Desktop protocol or create a new UI data flow.

## 8. Implementation sequence and acceptance matrix

Sequence: retain business RED -> lifecycle reader/classifier -> guarded write and old callback access ->
live/GET wiring -> terminal/recovery reconciler -> full file and adjacent regressions -> independent review.
Not incorporated into A27 permission axis modifications; this document does not replace product implementation, test passing, or packaged GUI acceptance.

| path | behavior that must be proven | evidence method |
|---|---|---|
| There are two approval shutdowns | Same as message/Turn pending, checkpoint is truly advanced, no pseudo-terminal SSE | Keep two items RED, real index stop + SQLite reopen + GET |
| There are currently four terminal controls | Success/failure/null success/user cancellation does not degrade | Run the original six examples completely without deleting assertions. |
| bash approval recovery terminated | The same message goes from pending to ready or actually fails. The tool works exactly once and repeats to restore idempotence. | Real request->shutdown->restart->HTTP approve->Host tool->terminal transaction |
| resume_pre_dispatchstop | lost/runtime in running mode_suspend is still pending and will not be distributed repeatedly. | Real coordinator/claim/suspend transaction barrier, no handwritten status |
| committed required yield | The original owner/Turn pending, the Q&A water level is correct, and the refresh is consistent. | Internal opt-in real receipt/PiRunnerYielded/Core commit |
| Unpaired durable tool evidence | No wait proof, no risk of success/safety waiting, no release of the original fence | Reuse the real quiescence rejection path of user-input-pause-production |
| Damaged/different owner/expired proof | Do not borrow other Agents/Turn/Attempts, do not pretend to be ready or revise your history | Limited directional negative examples, real Store boundary verification |
| Late callback competes with takeover | Old delta/error/settlement cannot overwrite successor or cancellation status | The original captured fence will deliver the old callback after actual takeover/termination. |
| terminal crashes after falling out of library | Restart or read-only GET can retrieve the correct state, and the persistent closing is idempotent. | The real terminal is submitted and reopened first, without relying on the original Promise. |

Recovery tests cannot give the current read-shutdown fixture a direct approve after expecting success:
`ApprovalResumeCoordinator.resumeAfterApproval` Currently only payload.type=bash is clearly supported.
And Runner must declare the corresponding hostApprovalContinuation. Independent bash fixtures should be added, using owned
The number of host side effects of marker is verified exactly once; manual markRunSucceeded is not called to forge the result.

Default private chat HTTP is currently not turned on `enableUserInputPause`;public
`user_input_answer` continuation is still returned by orchestrator
`user_input_continuation_coordinator_required`. This slice can use the existing internal opt-in production execution chain
Verify committed yield, but it cannot be used to claim that the public Q&A complete continuation has been completed, nor to bypass 409 for testing.

## 9. Decisions, Risks and Completion Thresholds

This slice does not require user decision-making: adopt authorized atomic facts, same owner/Turn, pause non-terminal, resume with same message,
The principle of no proof and no decentralization. Implementation details and the following verifications are still pending and do not count as product decisions verified:

- The new guarded write must be established at the Core boundary; just adding a Daemon if check does not prevent cross-process competition.
- Terminal hook cannot only connect to ordinary routing and miss approval recovery/daemon recovery; nor can it only modify GET to cover up SQLite.
- The new lifecycle module keeps its responsibilities focused and does not further expand the direct-replies.ts/router/index large file logic.
- The read pause does not mean that all tools can be resumed; the internal yield does not mean that the public Q&A coordinator has been connected.
- Local target test passes are logged separately from real macOS packaged acceptance; main CI deactivation does not require repeated queries or waits.

Completion threshold: six existing cases and new real recovery/proof/late-callback regression passed, SQLite/GET/live results consistent,
There is no duplication of tool effects, and there are no unprocessed blocking issues for this slice during independent review. Only at this point can we say that the A28 implementation is complete;
It does not automatically equate to the overall completion of E6, official release, or full review of Office.

## 10. Supplement after actual testing: claimed preparation and unknown tool effects

The first run of the new six cases proves that HTTP deny does not call the existing suspended-denial terminal owner;
In addition, shutdown immediately after the real resume claim, the asynchronous preflight fails first and the local target Attempt has not yet
Binding, generic catch only fails WorkUnit, Run is still running. Fix must bind before async preflight and
Verify the full fence/continuation of the real claim; call the existing atomic suspension and cannot hand-write Run/WU.

Daemon's "tool not seen"_start" read-only preflight is not guaranteed to be final across connections.
Root adds real claim + durable tool_Core transaction negative example of start, the first run rejects the assertion and fails;
therefore `commitApprovalResumeSuspension(resume_pre_dispatch)` You must check again in your own write lock
The durable start of the current target (unowned starts are also rejected). Existing effects cannot be marked as safe to retry.
Preserve the original status, checkpoint revision, resources, and unknown effect facts when rejecting.

live Promise settlement explicitly requires the original captured fence; missing fence cannot borrow Host due to parameter undefined
reconciler permissions. Host terminal/recovery still closes based on the current persistent fact. Read only when full fence does not match,
Do not write CAS and do not send terminal frames. Product source code, partial testing and real packaged GUI acceptance continue to be recorded separately.
