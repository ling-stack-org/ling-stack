# packaged acceptance: graceful tree suspension / restart

Status: The S1–S10 main chain has directional implementation and evidence; the final full set of returns, Office specific approval and client acceptance are currently being collected.
The gaps in the earlier stages below are only historical checkpoints, which are subject to this section and the latest acceptance general ledger, and cannot be used as a complete E6 acceptance pass record.

2026-10-23 Subsequent incremental coverage above "Auto-start combination is still missing": By default Daemon's new PID only calls`start()`Passed
Ordinary archived three-layer trees are automatically restored and will not be reassigned the second time they are started. queued/noAttempt has independent never-dispatched
Proof and first dispatch verification; final SDK tree 9/9, Core association 304/304, Daemon adjacency 139/139, all actual exit0.
Subsequent S8/S9 has completed the compaction/final-assistant independent authority, and S10 directed 163/163 and original gates 58/58 passed.
Currently, full new batch failed, Office new batch approved, and real model/client acceptance have not yet been completed; the historical unimplemented status is no longer applicable.
Full amount of successors have been repaired to cancel the executor`stop_without_resume`Shutdown path, the terminal handoff provided still needs to be verified first.
The post-run hook of the old production optional test has been moved to the real SDK settled window, complete file 13/13, actualexit0;
There is no relaxation of Core/Host admission, timeout, drain, usage or result assertions. Finally, the full set of Core/Daemon is being executed.
Baseline:`codex/e6-safe-continuation`，`c71bae7526955d6458909ea6d919de7ac6ec317a` Add current WIP.
The only implementation tree: the native worktree `ling-e6-continuation/ling-stack`(Absolute paths are only saved in local QA records).

## fixed boundaries

- User approved optional `stop_with_parent`;Failure does not equal required failure, but the unknown stop result does not count as tree completion.
- Descendants of required do not automatically become optional because their ancestor is optional.
- Harness does not delete or automatically TTL/enroll by default; it only accepts host explicit deadlines to clear unquoted text, and ordinary history is not deleted.
- Graceful suspension is not a failed/cancelled terminal intent, nor is it an explicit interrupt by the user; the three facts cannot replace each other.
- The original prompt, completed tools, and unknown effects will not be replayed; no refunds will be given, and the original reservation/deadline will not be extended.
- No production native Session handle; Pi `SessionManager.inMemory(cwd)` The real recovery input is the Host-sealed SDK view.

## S10: Optional termination and shutdown independent handover (directed GREEN + frozen independent review)

`stop_with_parent`Ordinary termination and graceful suspension must remain two independent facts. aborted executor
Cannot be reclassified as resumable; nor are pure signal.reason, completion Promise, or status proof of termination.

closeParent must save the durable of the exact original source for the complete selected subtree leaf→parent before any physical abort.
terminal intent. Stop only if all are successful; if failed in the middle, keep the original line and do not perform partial abort. Already failed disposition
Priority must not be rewritten as canceled. The old intent exact replay is before Core182 admission veto, keeping the original guard.
The original Host completion is not registered, the foreign source, and the old process-only abort have no durable intent and are still blocked.

The original composition issued constructor-custodied nominal terminal handoff for each delegated execution.
In the shutdown request phase, only the intent and exact source are captured; the real final verification is placed on the original executors, registry and order
After all finalizers are completed, read the Core termination result and Host drain/effect/quiescence, usage, and reservation.
and full descendant evidence. The persistence failure of other sources cannot be cleared, and replay, refund or deadline extension is not authorized.

evidence:`output/e6-20260928/s10-optional-terminal-handoff-evidence-20261023.md`。

## S9: The final assistant’s independent settlement authority (combination GREEN + frozen independent review)

Real SDK regression confirmed:`onTaskSettledBoundary` The host is missed, so that the pause request that arrives after the final assistant is reported.
`suspension.boundary_unavailable`. You cannot put the final assistant into the normal checkpoint allowlist or remove it from the chat
Text derivation SDK, tools and subtrees have been discontinued.

- Runner was not aborted in the original `agent_settled`、`run_end` Freeze the independent SDK view before; WeakMap receipt only in
  This original window is readable and a detached clone is returned. Modification of the Host callback parameter cannot change the original observation.
- Core additive187 `run_final_settlements` Save independent immutable ledger; private writer only accepts original
  The observation reader captured by the constructor. Freeze lineage, SDK view, canonical final/tools/effects,
  budget/usage and retained dependencies; only verify that the tools actually executed by the current source belong to its SDK inventory,
  It does not require restoring the view's history tool and re-executing it on the new source. A normal run without dynamic budget does not add charge requirements out of thin air.
  The cost amount of SDK usage must be a finite non-negative number; optional `totalFromProvider` Only accepts boolean values, leave them as is
  Not counted as amount or additional Provider usage in frozen SDK view.
- witness use `kind: settlement` / `.settlement`, does not create ordinary/compaction checkpoint. 182 seal、
  183 physical stop, 184/185 root activation/ACK, 186 child activation/ACK and recovery pins are verified
  Original ledger. The final settlement is not proof of success of the entire tree, and does not require the parent to save all required children when SDK view
  Completed; the original required fan-in / optional stop-with-parent chain will still be followed after actual recovery.
- Host receives the request in the original settled callback, seals it, waits for descendants-ready, seals it again for verification, and then begin-stop;
  Can't wait for your lifetime. unknown effect/usage/drain is still blocked, the real data is not changed, and it is not automatically replayed.
- The stopped private reader supports revalidation before and after activation and actual ACK. root/child selects the original based on the verified view
  ordinary or compaction installer, real SDK ACK and Host permission freshness are still required when restoring the complete final.
  But there is no new provider wire; it does not prompt again, does not create a new Task, and does not treat settlement as a normal progress witness.

### An independent authority that is suspended again after complete recovery

The restored complete assistant view is not a new model settlement. Runner in real prepared ACK with
`before_agent_start` After verification, enter independent `onTaskRestoredCompleteBoundary` window; original settled reader
The window cannot be read, nor can a new nominal reader take effect within an ACK, outside the window, or on a replicated receipt.
Host reuses the same final/fan-in control logic, but provides independent`pi_restored_final_settlement` kind。
Core reads the exact184/185 or 186 immutable predecessor chain by itself, and re-verifies the complete view, real ACK and all pins;
At present, Attempt must zero new tool inventory/charge, canonical new addition only allows it to have ACKed by itself.`run_start`。
The right to seal again cannot be granted via an inherited boolean or old checkpoint passed by the caller.

Both the original and restored final windows must cover the optional true drain and required fan-in. durable shutdown request only
Cancel Host observation and waiting, and then save it in the same original window; do not abort SDK/child, and do not return closeParent as drained.
After a long wait, check the owner, predecessor and Provider/D1 again. The complete path without new wire must also be active after ACK
Verify that the Provider does not rely on the invocation gate that only runs when the model is issued.

The return must cover A original final→pause→B actual ACK complete→required sub is still pending→pause again→C actual ACK,
And verify step by step the new attempt, zero new root wire, original read/spawn exactly once, budget/deadline unchanged and real fan-in.

Evidence and continuation:`output/e6-20260928/s9-final-settlement-evidence-20261023.md`. S8 GREEN FROZEN
The new bytes of S9 will not be covered by the independent review; S9 must be freshly built, the original Host RED converted to GREEN, and the exception/right removal/child matrix must be used before independent review.

## Root cause confirmed

1. child shutdown has dropped durable interrupt first, then leaf-first stop/drain, but root is not approved `runtime_suspend`
   Still walking `runtime_interrupted_no_checkpoint`, is not a logically resumable pause.
2. `recoverStore()` dispatch only `queued_unclaimed`;Inter-process queued use cases cannot be counted as running recovery.
3. Currently, ordinary checkpoints are only archived at the next provider boundary; they are directly disposed after SDK abort, and the latest view is not saved.
4. interrupt has changed child Attempt/unit to cancelling; the normal checkpoint writer, which only allows running/started, can no longer be called.
5. After abort, the orchestrator discards non- `run_cancelled` event, late `tool_end` Cannot be paired with SDK view;
   Simply increasing the snapshot callback after abort is not enough to recover. May not relax regular writer or accept aborted assistant.
6. registry `stopAdmission()` Immediately abort the global wait, possibly before the source suspend intent turns the tool into a normal failure.
7. Ordinary checkpoint lacks delegation tool support. This item has been supplemented with source code/isolated regression this round and still needs to be verified by the fresh combination;
   `wait_agent` Just an attributed observation, not evidence of subtree completion/stopping/budget settlement.

## minimum implementation order

### S1: Persistence request, closing new access

Host maintains suspension identity for the exact Run/WorkUnit/Attempt/runtime/fence of the existing root/child.
First stop new admission and recovery scan, but do not abort in-flight delegation wait or change the source to cancelling.
A persistence failure cannot continue to claim to be suspended. The new source cannot consume requests from the old source.

### S2: Archived at the security boundary of the real SDK

Reuse `onTaskContinuationBoundary("before_provider_request", modelView)`。
Host first verifies the source, all tool pairs, original canonical watermark, effect receipts, current permissions and provenance.
Then use head CAS to save the actual SDK view. This dedicated producer even if there is no new `tool_end` Also verify the complete view,
Cannot use ordinary controller `not_needed` shortcut. The compacted view takes the existing compaction producer.

Add independent suspension directive/latch and do not pretend to be user-input yield; model/HTTP DTO cannot create this authority.
The next provider/tool ​​distribution must not be started after the archive is completed. You cannot wait for your own Run completion within the boundary callback.

whole `stopReason:"stop"` assistant requires actual provider settlement and exact terminal snapshot verification,
can be restored to `complete` The model is not released; Core does not currently support it, and the allowlist cannot be directly expanded.

### S3: interrupt, stop, and actually drain again

Inherit existing durable interrupt and leaf-first exact stop for archived sources.
Original `runCompletion`, local writers, Host effects, required questions and descendants all drain before writing stopped receipt.
The security boundary cannot be reached, the SDK/tool ​​does not end, partial tool batch, and unknown usage/effect are all retained/blocked.
A shutdown timeout is not proof of physical shutdown, nor is it an authorization to release the store or resources.

### S4: root logic remains open

The dedicated suspend branch precedes generic failure and terminal `stop_with_parent`。
Only when the suspension checkpoint + original source stop/effect proof are established, the formation of a recoverable root is allowed.
Reuse existing atomic continuation activation; if a new suspension audit/receipt is required, startup must verify this precise fact,
cannot be forged `runtime-startup-reconcile` Or expand access to any stale/lost source.
The old identity of the frozen root budget must be retained; the new Attempt's Host binding needs to be restored from the original persistent authority verification, and the budget cannot be refrozen.

### S5: The new process resumes from parent to child.

Root first obtains the real new Attempt/fence, prepared input/SDK ACK and live parent authority.
Private registry only automatically resumes interrupted children with verified Host suspension sources;
The user's explicit interrupt does not automatically recover, nor does it guess the source based on the call-id prefix.
Nested tree parent to child recovery, same as Run, new monotonic Attempt, original reservation/deadline unchanged.

#### Root activation and physical SDK start are two different atomic facts

- additive184 only consumes exact183 stopped receipt, creating new monotonic Attempt, replay continuation with Run
  and claim; ordinary Run without delegation budget does not create a new dynamic ledger. Replay only returns audit records and does not re-authorize dispatch.
- additive185 only receives the private nominal observation captured by the original composition constructor. model/routing provided
  `authenticated=true`, copied receipt or ordinary Store's `startRunnerContinuation` Neither can produce an ACK.
- observation binding 184 identity, target fence, continuation, task, prepared input fingerprint, actual
  `pi-session-ready` callback and observation time. Core rechecks current target and claim revision/token/ in the same transaction
  owner/expiry, unabort, Provider/D1, policy, budget/deadline and original witness, then atomic advancement
  Attempt/continuation/WorkUnit (and Task if present); persistent ACK is an independent immutable artifact, retaining pins.
- The target-start authority of ordinary Run is read separately and cannot be borrowed from the recovery reader of old lost source, nor can
  Depends on non-existent dynamic budget. Host temporary receiver only surrounds synchronous Core transactions and is finally revoked.
- Regardless of whether there is a budget, activation and actual ACK must verify that the frozen SDK tool surface is still used by the current teammate/
  channel authorization; it is unsafe to only filter out revoked tools from the authority projection without checking the old SDK tool surface.
  Revocation of rights must be rejected before 185 and the next wire. There is no need to empty the ledger to compensate for this permission check.
- Task compares canonical task input using frozen runner execution, not against database Task full rows with status/timestamps
  Mixed ratio. Repeated submission of 184 records can only be read-only and rejected, and cannot enter the general preparation failure cleanup to modify the original WorkUnit/claim.
- Runner must first verify the session assembly, then install/verify the ordinary/compaction SDK view, and then send ACK;
  The next wire cannot be sent if the ACK callback fails, the view is invalid, or the callback changes the assembly/view. cannot be recorded first
  started and then found that the recovery input could not be installed. Events are buffered before the real ACK and are not released in advance for run_start is a fact.
- 184 has been submitted but crashed or failed before dispatch/ACK and remains blocked. Do not change the claimed target to schedulable queued.
  Nor is it automatically reassigned. Child activation is only allowed after the parent's true ACK; only after the child's true start ACK, the grandchild is restored.
- The historical read qualification of immutable successor is separated from the live admission: B still needs to be verified after it has been stopped or terminated normally.
  The original history tool/journal of A→B; does not return whole-run false positive foreign source because B is no longer live. old callback
  New write admission is still subject to active pointer/current fence/live status.

continue to use `assessDelegatedRunRecovery` → sealed ordinary/compaction view → SDK install → `continuePiSession`。
The first actual model context and ACK revalidation witness; missing/changed/revoked continues to be blocked and cannot `.prompt(originalTask)` Fallback.

#### Subtree wiring (implemented, real SDK reopened with PID 4/4)

- private `activateDelegatedRunSuspension` Enter exact suspension/source receipt, current direct-parent
  fence, step revision, new runtime and time. The fresh result contains claimed child only once; the same replay will only return to audit
  record, does not contain child/entry, crashes before dispatch and will not be automatically redistributed.
- source child has been canceled/emptied, the new process has no old live facts; the constructor is independent
  `readDelegatedSuspensionRecoveryAuthority` Only available during synchronous activation transactions, rebuild the subtask's own
  Provider/D1/current policy, frozen tool surface and parent permissions, finally cleared. It is not an exception to the average live reader.
- additive186 save child source→target activation; actual child `commitDelegatedChildStart` continue
  Consume the original SDK nominal observation and write an independent immutable start receipt in the original transaction. Sun tasks must be verified
  This start receipt of direct-parent cannot be restored just by seeing the started flags set by root185 or caller.
- discovery continues bounded paging; only `interrupted` And sources with sealed182/stopped183 can use this private entrance.
  Manually interrupted, created/unknown, resuming, expired or unsettled sources remain retained and ordinary resume is not called.
- The original Root and child SDK each trigger a bounded discovery once the ACK is successful; if the trigger fails, the ACK or forged terminal will not be rolled back.
  Subsequent periodic scans will still review the current parent owner item by item. Sorting is not permissions, you cannot root ACK all depth at once.
- Within the owned write transaction of activation, use the read-only query of the original constructor's private scope; do not nest the snapshot transaction.
  Do not call the recovery classifier that starts the write transaction by itself. Atomic rollback of Attempt/control/artifact/pins on failure.
- It has been verified that the actual ACK of the child fails and the claimed/created is retained, not reassigned, and the grandchild is not started; the original budget/reservation/
  The deadline is maintained and the required results are complete before success. Root fresh log:
  `/private/tmp/e6-s7-real-tree-owned-read-fresh-green-20261023.tap`;Core nine files 371/371:
  `/private/tmp/e6-s7-core186-fresh-joint-20261023.tap`. These do not replace different PID or GUI acceptance.
- Concurrent recovery cannot require that all Provider requests in the entire tree be settled first: there may be requests in transit after the parent's real ACK.
  Only the reserved charge of other Runs is allowed to be started when the exact active Attempt is still started, Run/WU is still running and
  When there is no ended/aborted coexistence, the reservation continues to be included in all ancestor budgets in full. unresolved, old Attempt, non-live owner
  And the unsettled charge of the current subtask to be restored is still rejected; the reservation will not be canceled, no refund will be given, and reserved will not be forged as measured.
  The unfinished SDK use case has been reproduced and repaired in RED with the real parent HTTP response, the three-layer combination is 5/5; the positive and negative examples of Core's four budgets
  Combine 200/200 with related migration/activation. The original lineage diagnostic precedes the new suspension latch, and the rejection still occurs before writing.
- 186 Two immutable tables add BEFORE INSERT fully unique identity conflict check to prevent recursive_triggers=0
  REPLACE bypasses DELETE protection; does not change the strict verification contract of migration markers, and refuses to rebuild when the recorded schema is missing.
  The production writer still only plain INSERT, no external exploitable entrance has been confirmed; this is a defense contract supplement that has not been released 186.

### Explicit interruption and normal continuation after 186

Real SDK reproduction confirmation: A stops after 183 and resumes to B, B completes the new tool and saves the checkpoint, and then displays it explicitly from the current parent
After interruption and real draining, the normal resume was mistakenly rejected by the old 182 latch. The old latch can only recognize live186 target; B has been canceled.
There will be no new 186 rows in subsequent C. This is not a reason to allow automatic reassignment of unknown tasks.

- Ordinary resume is only verified at the exact current child`interrupted/cancelled`, original Host emptying, effects and Q&A silence,
  Then identify the consumed old latch through the original 186 actual ACK and historical lineage; all ancestors must still be exact live owners.
- Original`delegation.resume.v1` Control is saved in the same transaction that created the successor and before dispatch verification. control,
  Attempt, claim and pin are rolled back together; there is no new model/HTTP bypass field, and the callId prefix is ​​not used to determine the recovery source.
- Historical read-only lineage bounded traversal 186 activation and ordinary resume edges, edge-by-edge verification of immutable control, digest/pin,
  parent/source/target fence, adjacent Attempt number, original SDK ACK, interrupt control/stopped audit, Host emptying,
  Independent effects/questions, resource release and settled usage. Rejection due to lack of evidence.
- The control of the new target is not actual SDK ACK. Actual tool/model access still requires the original Host of the Attempt
  `delegation_runner_start`Event; Runner's own namesake`work_unit_started`The narrative does not belong to this ACK.
- Manual interrupt does not create a new graceful stop authority, and periodic discovery does not automatically restore it; it must be explicitly resumed.
  C installs B's latest checkpoint, D installs C's new checkpoint, and cannot return A's old view.
- There are real SDK/temporary SQLite use cases to verify two consecutive explicit interrupt/resume, each read is only executed once, and the original budget/
  The deadline remains unchanged and the required task results are retained; it does not yet represent manual resume or packaged GUI acceptance of different PIDs.

See the new delta and final joint verification`output/e6-20260928/s7-manual-resume-lineage-evidence-20261023.md`。

### Descendants are not dispatched and the default Daemon starts automatically

- No attempt does not mean it has stopped physically. 183 new`never_dispatched`Proof, begin fixed queued Run/WU
  Complete fingerprint, original step/reservation. Submit stop and recheck before activation: spawning/queued/reserved, zero history
  Attempt, zero count, no active pointer, no Host/Tools/native/continuation/Resources/Q&A/Events/usage.
- Any changes to original facts or signs of execution are rejected; there are no fake drains, SDK ACKs or terminal results. Stop parent without changing
  Queued child, no refund, no extension of deadline; required fan-in is still pending. Passed only after the parent recovers and actually ACKs
  The original queued claim is dispatched for the first time, and the subtask still needs its own real ACK, tool, and result to be completed.
- After the source Host actually exits, the default Daemon with different PIDs only passes normally`start()`Automatically discover root, father first, son first
  Restore the three-layer SDK; the test does not inject the Store factory/private registry or directly call the continuation entry. journaled
  Write/read/spawn are not replayed, and the budget and marker mtime are maintained; no new calls are added when starting normally again.
- The current evidence covers the normal sealed tree; it cannot be used to open compaction/final-assistant or claim GUI pass.
  See logs, source code hashes and review boundaries`output/e6-20260928/s7-queued-and-automatic-daemon-evidence-20261023.md`。

### S8: Independent storage authority for compressed views (layered verification passed, incomplete packaged acceptance)

`ordinary` and `compaction` You can't just change the allowlist to mix things up. After compression, the latest SDK view is no longer what it used to be.
ordinary head is the complete prefix; the rejection of ordinary writer is the correct boundary. The new archive witness uses an independent
`kind:"compaction"`, still refer to the existing compaction checkpoint, summary and original snapshot, without creating an ordinary row.

- `checkpointId/revision/sourceEventSeq` Bind real compaction head;`boundaryEventSeq` Bind alone
  Current full canonical water level. legal turn_start/end can be later than checkpoint, but cannot carry content or tools.
- summaryArtifact/digest, contextSnapshotArtifact/digest, original sdk_installed seq/digest, complete
  sourceFence is saved together with lineage. Subsequent progress may belong to B, but the original installation still belongs to A, and must follow the predecessor
  Verify to the real original compaction_start instead of forcibly assigning installed to the current Attempt.
- Host first uses the existing producer to submit the real new tool round; there is no new tool_At end, only the existing exact view will be rechecked.
  Don't relax the old progress writer, don't let summary or empty DTO replace tool facts. Pass in SDK view and durable
  summary.modelView is inconsistent, there are unpaired tools, unknown effects, pending approval or required questions continue to be blocked.
- Core structured readers are read-only observers and do not authorize stop, dispatch, or live owners of historical sources.
  182 seal, 183 stop, 184/185 root activation/ACK, 186 child activation/ACK each hold the original authority,
  Re-read the witness's dependencies and status in the corresponding transaction. All predecessor content is connected to recovery/audit pins.
- Finally, the assistant does not perform this round of compaction suspension even if the text looks complete. Host/Runner
  `complete` The necessary conditions have been supplemented to normal stopReason/SDK content; the original provider settlement and
  Exact terminal view, effects, descendants and usage settlement can safely return to zero new model request complete.

The final fresh Core8 file is 334/334, Daemon suspension 125/125, compaction adjacency 63/63, and Runner full set 558/558.
All actual exit0,0 skipped. The real SDK covers repeated suspension, complete dependency damage and three-layer compression recovery; new collector chaining and
Any omissions in lock screen await will be valid first and then fixed by RED. The independent read-only review found zero new actions and all 16 file manifests matched.
The new actual RED, complete log/hash and unfinished gate are recorded in
`output/e6-20260928/s8-compaction-suspension-evidence-20261023.md`。
Final-assistant settlement, Office approval/H09/macOS acceptance are still not completed; this section does not constitute complete E6 acceptance.

## Documentation Responsibilities

- Runner：`types.ts`、`task-boundary.ts`、`adapter.ts`, only independent suspension control, stable view and idle proofs.
- Host producer：`run-ordinary-progress.ts`, secure boundary containment and head CAS.
- Core: source-bound suspension authority, checkpoint API, necessary additive migration; do not relax ordinary live owner.
- Daemon：`active-runs.ts`、`orchestrator.ts`、registry/composition、startup recovery、`index.ts`。
- All new suspension/preparation/view/control/effect receipts are connected to existing original transaction recovery/audit pins,
  It will not disappear due to ordinary retention sweep before recovery or settlement.
- The terminal-intent Agent currently occupies the orchestrator/registry/supervisor/Store bus line. It must be stopped and handed over before changing.

## acceptance matrix

1. Process A actually runs root → child → grandchild, completes read and journaled write; in the next provider
   boundary requests graceful shutdown. After A exits normally, B with different PID opens the same isolation library and recovers automatically.
2. The assertion is the same as Run, new Attempt/fence, the first wire context has the latest toolResult, the marker/tool ​​count is still 1,
   Reservation/deadline remains unchanged, and finally fan-in/settle.
3. Stop before boundary, after sealing, after interrupt, and before drain; repeat startup without repeating dispatch.
4. Covers in-flight wait, late arrival tools, unknown effect/usage, tail watermark changes, missing snapshot,
   Policy/provenance/selection changes, explicit user interrupt, missing native handle, retention sweep.
5. Source-overlay/temporary SQLite/offline SDK is layered evidence and does not pretend to be fresh packaged macOS, real mockup, or full packaged acceptance.

### Added cross-PID evidence (including source process real exit)

`run-graceful-suspension-tree.test.mjs`First start the dedicated source Host worker and confirm that it is sealed/stopped and normal
Exit (code=0/signal=null) before starting the new PID recovery worker. NewStore/composition/Supervisor/Registry
by original`executeExistingRunContinuation`Restore the three-level tree; the driver process never holds the original Host private object.
The actual SDK ACK occurs by layer, the original toolResult enters the new wire, and the original read/spawn and
File writes with Host evidence are not replayed; file mtime, original root budget and reservation/deadline are retained.
Clearly distinguish this evidence from full Daemon auto-start, real Provider and packaged GUI acceptance; this example starts from the test driver
Explicitly enter the original Host recovery entrance. The final six entries
`/private/tmp/e6-s7-source-exit-six-cases-final-20261023.tap`(6/6 exit0); shared SSE A21 adjacency
`/private/tmp/e6-s7-shared-transport-a21-neighbors-20261023.tap`（4/4 exit0）。

This record fixes the found link and will directly implement/verify it later without retrieving the same SDK/Codex data from scratch.
