# B-006: Atomic migration of task status and audit facts

Date: 2026-10-16
Status: Root first ran 6 new items, 1 pass / 5 fail, exit 1, zero skip/cancel/todo, half written.
Private wrapper + private WithinTransaction implemented; Root fresh Core/Daemon build actual exit 0,
Task / approval / state machine five complete files final 194/194 actual exit 0, zero failures/cancellations/skips.
Individual review for those who have not implemented it `b006-final-independent-review-20261016.md` No confirmation residue, approved=false; not App acceptance.
Original RED:`output/e6-20260928/b006-task-ledger-red-20261016.log`。

## Current Root Cause and True Entrance

`SqliteRunStore.transitionTaskStatus`（`sqlite-run-store.ts:2981–3051`) first read Task / idempotent events,
Then execute Task status-CAS UPDATE independently, and finally INSERT `state_transition_events`。
`state-transition-store.ts:38–81` No new business will be opened. ordinary
`features/runs/orchestrator.ts:2003,2475,2779` The start / success / failure calls
There is no outer transaction that contains the two writes; the failure of the second write will leave the migrated Task and the missing ledger / idempotent fact.
This is a static confirmation of the current checkout, not a claim that the daily database is corrupted.

The entrance to the final state of approval recovery is different:`approval-resume-store.ts:445–625,631–743` Already owned
`BEGIN IMMEDIATE`, respectively through `579`、`696` line calls the Task method.
You cannot use a new unconditional BEGIN to repair the normal entry but destroy these legal nested calls.

## minimum complete contract

1. dedicated `task_status_transition` SAVEPOINT includes reading, original idempotent check, original state machine determination,
   Original Task CAS and original ledger INSERT. The outermost RELEASE commits when called independently; when there is a caller transaction
   RELEASE only completes the local savepoint and does not commit/rollback the caller.
2. Preserve existing legal status, actor, expectedStatus, idempotent keys, and currentRunId / assignee update rules.
   This savepoint must also be released when returning stale / invalid / missing / duplicate.
3. The original Task full field and its ledger / idempotent fact succeed or fail together. Second join at INSERT boundary
   The half-write cannot be seen; after the exception, the same connection, the second connection and the reopened connection can all see the original fact.
4. Failure only `ROLLBACK TO` This savepoint will RELEASE again; the outer transaction shall not be unconditionally ROLLBACKed.
   Other legitimate writes that have been made before the caller fails COMMIT or ROLLBACK are still up to the caller.
   No dependencies on supported Node 22 unreliable `DatabaseSync.isTransaction`。
5. When a rollback / release error occurs, the original error must not be overwritten or success returned; the original error is the same as the cleanup error
   Remain in AggregateError/cause.`ROLLBACK TO` If it fails, it is forbidden to continue RELEASE to avoid
   The outermost RELEASE commits an unknown half-write; the savepoint will be cleared only if the rollback is successful.
   You cannot pretend that the connection can continue to be used by ignoring all cleanup errors.
6. This operation is still fully synchronous, no await / external callback; no new general transaction callback API, no new table, no migration of history,
   Do not put all Task/Run/Workflow into the same large transaction, nor expand to other B/C items.

The implementation can continue to use the existing `transitionChannelWorkflowStepStatus` Private wrapper + private
WithinTransaction method shape; additionally correct the exception retention of Task itself without changing other wrappers.
SAVEPOINT just overrides authoritative reading; retains the existing CAS and does not introduce unproven global locks or arbitrary SQL callbacks.

## Test-only counterexamples and regression range

new `packages/core/test/task-status-ledger-atomicity.test.mjs` Use explicit temporary root,
HOME/env-free storage paths, real Task/Run, two real Store connections and reopening the connection:

- The original state of the normal INSERT boundary is not visible to the second connection; the two facts appear together after submission; no fields are changed if the same key is repeated.
  Don’t write much about ledgers.
- True SQLite BEFORE INSERT trigger RAISE(ABORT); the executed Task UPDATE is rolled back, all fields are the same as
  ledger / idempotent keys retain their original values. After removing the one-time failure, the same key can be retried normally.
- A recognizable fault will be thrown after the real ledger INSERT succeeds; the Task and the actual newly added ledger must be rolled back to retain the original error identity.
- Successful Task migration within the outer BEGIN is not submitted in advance; the caller ROLLBACK cancels the Task/ledger/extra Task at the same time.
- If the INSERT fails before or after the outer BEGIN, only this migration will be rolled back, without losing the additional tasks previously created by the caller;
  After the fault is removed and the same outer transaction is retried and COMMITed by the caller, the second connection can be observed.
- Add one rollback/release fault each (without modifying the original 6 assertions): first actually write the Task and ledger,
  Inject the original error and cleanup error again; confirm that both errors and cause are retained, and the peer is not half-written.
  When rollback fails, the actual uncommitted writes remain in the writer, and there is no RELEASE; when release fails, they must have been actually
  rollback to original state. The same connection can be retried after the test has an explicit rollback, and the test cleanup is not treated as a production receipt.

The true approval-resume combination is added in `approval-policy.test.mjs`, reuse the original legal fixture, and add explicit isolation
The storage option is only used for new instances and does not change the default path of the original instance: observe the reality `commitApprovalResumeTerminal`
The second connection fact after internal Task migration; the normal final state is submitted together, and the real control-plane INSERT after the Task
Failures are rolled back checkpoint / Run / WorkUnit / Attempt / Task / runtime and control-plane ledger / capacity.
The original file already has a normal and fault matrix and still needs to be jointly tested. There is no need to manually BEGIN to pretend to be the real approval entry.

The first RED and subsequent fresh GREEN/build are executed by Root and the actual exit is logged; this design/implementer does not run them.
No new user decisions; these SQLite regressions are not substituted for packaged app acceptance or full content approval.

## Implementation scope and module risks

Product only changes `sqlite-run-store.ts` Task migration method: the original public signature and return contract are retained, and the original method body is entered
Private WithinTransaction; wrapper manages local SAVEPOINT and double faults. No new general callback is added.
No modifications to the Workflow wrapper or refactoring of the entire Store. The Store is still a large file, which is an existing module boundary risk;
This round will limit the new responsibilities to 25 lines of dedicated wrappers. The Task Store can be migrated separately in the future, but it cannot be pretended that this project has been completed.
Root's fresh joint testing and final narrow review of non-implementers has been completed. Original RED and cleanup failure evidence preserved,
This targeted GREEN does not replace full Store, Office, packaged GUI or release approval.
