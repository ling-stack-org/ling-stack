# Workflow retry: Start attribution and late execution isolation

Status: Product fixes and final full return passed, awaiting independent review and limited save of frozen increments; not Office/GUI approval.

## Confirmed behavior

The real HTTP workflow first fails with Runner A and the step is blocked; the retry creates Task B, but Run A remains during the preparation period.
Concurrent orchestrate can therefore block B again if A fails. Preparation failure also retains A's runId.
After the two entries are canceled in the preparation period, the late ready can still enter Runner B and generate a successful read; this is not just an error display.
The old A terminal callback of the existing lane can also pollute the already running B.

The normal retry of the two lanes has passed a complete Run/WorkUnit/Attempt/action/workflow positive example once.
For the first time, the 22-item matrix 13pass/9fail, the nine failures belong to the above failure areas and are not regarded as nine independent root causes; the original log is retained. After atomic Task/Run/Step ready wiring, these 22 items have actually passed on 22/22, but this cannot be used to replace subsequent complete boundary regression.
The manifest lack of frozen providerBinding for the first time is a test prerequisite failure; it has been corrected by using regular provider preflight and freezing at creation time, and the original log is retained.

Additional evidence after the expanded regression: B's post-step approval decision is delayed by the durable post-commit effect when replayed, and only comparing routes with the same workflowStepId will mistakenly hit C. Both isolation counterexamples reach the real pending gate of C: the old approved changes C to running, the old denied changes C to blocked, and the second SQLite connection's full table invariance assertion fails. Its fix belongs to the same launch generation isolation contract and does not infer security by "Approval Processed" or UI status.

## Minimum boundaries of responsibility

1. Core uses the existing Task ID to represent a launch generation and the exact resource lease ID to represent this mutual exclusive ownership.
   step still uses running; typed `startOwner` Explicitly preparing/linked, no new top-level state, table or session system.
2. The atomic begin creates the Task, clears the old run, writes the preparing owner, and retains the immutable participant/provider/plan/source authority within the same transaction.
   What is cleared is the old result pointer of this round, and the old Run/Event/Artifact history is not deleted.
3. ready is the task/lease/authority CAS that Core must have to succeed. After the preparation period is cancelled, the source is changed, or subsequent takeover occurs, it shall not be ready, nor shall it enter the Runner.
   `onRunReady` It is only for notification/auditing and does not assume access; its exception being caught cannot be a reason to continue the old execution.
4. Online reconcile distinguishes between legal preparing and damage attribution: the former is waiting, the latter is explicitly blocked.
   daemon restart follows the existing semantics and changes the unstarted preparer to require retry, without automatic replay and without waiting for six hours for the lease to expire.
5. Failures, terminal callbacks, completion proofs, and lease cleanup all use the capture owner.
   Old B cannot block C, publish C's results, or release C's lease; existing Attempt/Host effect fencing continues to take effect independently.
6. post-step decisions must also be attributed to the current `postStepApprovalId`, current Run and current typed owner; the same Step ID does not represent the same generation.
   Core's narrow resolved transaction rereads and verifies the approved canonical approval/type/post/workflow/step/run and current owner within the lock, atomically restores Workflow/Step, and clears activeGateStage; repeated restoration of the same generation is idempotent.
   Daemon's decision synchronization shares this transaction with the canonical finalizer. Replays of old generation approved/denied must have no side effects and cannot continue to update source turns, reports or audits after rejection. Legal current denied will still be processed according to the established failure policy and will not be mistakenly regarded as successful approval.
7. Resource conflicts may occur before ordinary Task claims. Enable Host-only for fresh conflict-queue producer only `claimQueuedTask`：
   Core uses the same owner/lease/authority transaction core canonical queued Run, real queue marker/reason, task-owned queued WorkUnit, Task/Step/participant ownership of two persistence requests, and active Attempt that has not been started/terminated/aborted, and then claims the todo Task atom and establishes dual links.
   Those with ordinary ready, continued running and queued evidence will still refuse to receive the task; they will not add the todo to the ordinary executable state, nor will they receive it in advance outside CAS. Task claim/audit or any link failure must be rolled back.
8. Preflight's fan-in context review is dropped together with begin or failed settlement. Even if the context has expired and been blocked before begin, the fact of this review is retained; it cannot rely on another metadata update without owner CAS after begin.
9. Pre-approval and execution ownership hierarchy: The current pre gate of canonical approval can make the Step enter running, but it has not yet begun and cannot be misjudged as a lost execution owner.
   Online reconcile and candidate scheduling share precise judgment: no Task/Run/startOwner, currently `preStepApprovalId` Corresponds to approved and channel/workflow/step/type/pre all match; then begin, lease and ready must still be normal. Forged references, non-approved, post-approval or existing execution fields cannot take this branch. The retry-required policy of restart is not relaxed due to this online determination.

## Wiring range

Shared Core startup/ready/failure transaction; Daemon prepare, two detached factories and manual SSE entry;
executeRunRequest's normal/queued/duplicate ready path and mandatory review before execution;
existing/manifest finalizer, reconcile, startup, approval recovery and precise resource cleanup.
Add new transaction and judgment focused modules to avoid duplicating multiple sets of logic in the existing large router/orchestrator.

create_The non-Run ability of the task remains independent; approval/restoration only restores the current linked owner, without re-begin, and does not rely on missing field compatibility guesses.
Permissions, cancellation of commitments, required participant/evidence/fan-in will not be relaxed; daily history and database will not be modified.

## Complete the door

- The original 22 real RED and positive examples are retained; after repair, focused all green and affected workflow/approval/startup/fan-in return.
- There are isolation tests for Core begin/ready/failure rollback, concurrent CAS, expired owner, and precise lease cleanup.
- Covers legal preparing/restart, missing/corrupted markers, three actual link writers, queued/duplicate and pre-execution cancellation.
- Use the real path to form B terminal→reconcile→retry C→late B callback, and edit the supersession with the real source message; do not directly change the SQL virtual C reception.
- Real B post decision → canonical blocked → C linked and pending post gate → old B approved/denied The entire table remains unchanged during replay; legal C approval and Core resolved transaction failure rollback are separately compared with positive and negative.
- The new authored helper supplements the Desktop input list, source-only and missing input rejection regression; it is finally frozen and partially saved after independent review.
- Packaged macOS, Office user approval and total packaged acceptance are still subject to separate acceptance. The main CI is not enabled or used as a waiting item according to user requirements.

## 2026-10-15 Actual verification

- Core/Daemon is directly compiled and passed; the final six complete files are 254/254, and the original thirteen adjacent complete files are 374/374, all of which actually exit 0 and have zero fail/cancel/skip/todo. The two groups are separate files and are not cumulative with old 169 or first-round diagnoses.
- Keep the original RED, the true out-of-bounds RED of the old approved/denied B→C, and the queuing/review record/pre-approval issues exposed by the expanded regression; the original business assertion is not deleted.
- The 22 isolated child receipts in the final six files were read one by one: passed, model/external network/Keychain observations are all 0, and there is no cleanupErrors record in observations (the fields are defaulted and do not pretend to be an explicit empty array). Keychain attempts triggered by the default initialization of proximity tests are rejected by the isolation preloader, not claiming that all guard counts are 0.
- Isolate the preloader `execFile` The packaging once lost the custom promisify return agreement, causing Git/worktree to falsely fail; after the correction, the asynchronous Keychain rejection capability was retained, and the complete retest was finally passed. This test facility fix does not change production Git behavior.
- The original log and final frozen list can be found locally `output/e6-20260928/a12-final-product-verification-20261015.md`. Independent review, the last source input verification of Desktop is continued by Root, and does not pretend to have been released or the real GUI passed.

There are currently no new unresolved product decisions. For detailed static point-cutting, please see the local receipt.
`output/e6-20260928/a12-minimal-ownership-design-20261014.md`;It is a design, not proof of implementation.
