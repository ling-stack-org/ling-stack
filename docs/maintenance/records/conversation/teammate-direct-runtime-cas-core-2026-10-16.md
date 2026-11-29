# A28 Core runtime CAS implementation boundary

Status: source-only implementation record; does not represent build, test, or A28 acceptance passes.

`getTeammateDirectMessageRuntimeObservation(scope)` is nestable `readSnapshot` Read-only entry.
`commitTeammateDirectMessageRuntime({expected, operation}, now)` self-turn on short
`BEGIN IMMEDIATE`,exist `readSqliteWithinTransaction` Serialize input and reread owner, source,
Turn/Run link, WorkUnit, Attempt fence, checkpoint proof and RunEvent water level.
The caller cannot pass SQL, predicate, status whitelist, or arbitrary transaction callback.

`operation.kind` There are three fixed permissions:

- `pre_dispatch`: Only the pending progress or blocked configuration of truly undelivered messages is allowed to be blocked.
  A null linkedRunId is not a sufficient condition; Core also checks the WorkUnit that the message has been created for.
- `execution`: Only the pending writing and first binding of the current active owner are allowed; the captured
  Complete quad fence. After being lost, yielded, terminal or taken over, the old callback does not have write permission.
- `reconcile`：active/logical_wait can only be pending; indeterminate cannot be written.
  terminal failed/cancelled can only correspond to the original result; succeeded is based on the same Run persistent narrative and media facts,
  Only ready or true empty-result failed is allowed. Localized error text does not count as a success narrative.

Cancellation of narrow borders:

- Run-less standalone WorkUnit Cancel Cancel `scope.workUnitId`, but must be true canceled,
  There are endedAt, native source/thread/request/input snapshot/canonical Turn attributed closure.
  When there is no Attempt, attemptCount must be zero; when Attempt is present, it must match the complete fence.
  durable canceled Attempt, lost itself is not a cancellation proof.
- committed user-input wait cancels and retains the yielded status of the original Run/Attempt; must be verified at the same time
  immutable checkpoint, wait canceled, WorkUnit canceled and their dedicated cancellation audit.
  No new relaxed cancelling, abort or error string branches are added.

Stable observation fingerprint includes message original value, link, life cycle, source fingerprint,
Attempt identity, proof revision/audit and final RunEvent identity/seq, excluding heartbeat time.
Intra-transaction conditions UPDATE recheck scope and original message fields. The same value returns unchanged, unchanged, updatedAt,
Do not repeat invalidation; stale does not automatically replay the old patch to the new Attempt.

Core does not send SSE or control-plane invalidation; Daemon only publishes existing private message notifications for applied.
GET Read only. If the approval/yield proof is missing or damaged, it will not be replaced and resources will not be released.

The old updater only retains compatible APIs; all A28 product callers must be migrated to the new boundary. Original design acceptance matrix and
The master agent exclusive build/test constraint remains unchanged.

## Approval continuation complete persistence chain supplement

Recurred boundary: the original approval basis is fixed to A; the first claim is established A→B, B is in
`resume_pre_dispatch` The atom pauses and claims again to establish B→C. The current handle already points to C,
Run/WU/C all succeeded, but only accepted `sourceAttemptId === basis.priorAttemptId`
B→C will be incorrectly rejected, causing the original message to remain pending. You may not rewrite basis or remove strict conditions.

Added independent read-only chain proof helper, only for terminal approval continuation verification:

- unique from current C along `target_attempt_id` Precursor backtracks to A on immutable basis; up to 64 hops.
  Global repeated predecessor, missing link, loop, abnormal Run/WU/runner/context, non-continuous attemptNumber,
  Non-increasing decimal fencingTokens are fail-closed. Generation is not a hop count and cannot be required to increase hop by hop.
- Each hop must be a deterministic replay continuation of the same approval; accurate verification
  `runner-continuation:<run>:<source>:approval_resume:<generation>:<approval>`
  idempotency. The latest continuation must still have the same result as the current terminal Run; only intermediate ones are allowed
  prepared/claimed/running/recovery_pending, does not preempt future superseded or other terminals.
- Read SQLite sealed replay artifact at each hop without accessing the artifact file; core content digest,
  replay fingerprint, same as Run/WU/context/runner, complete source fence, and only approved
  approvalId/sideEffectFingerprint of approval evidence. This is only required to verify Core message ownership
  The persistence sub-protocol of Daemon does not migrate the complete runner input parser of Daemon into Core.
- Every non-root source (such as B) must be true lost/runtime_suspend/endedAt，sealed priorAttempt
  It must also be consistent; the only work with full fence_unit_stale audit, the only one with checkpoint
  resume_pre_dispatch control-plane commit must be at the same time. The old revision in commit must be
  Safe integer, lower than the current checkpoint revision, and monotonic along the chain; cannot use the current revision-1
  Guess history pauses. Reject source of durable tool_start or unattributable tool_start。
  The writer's suspension gate and the reader's history chain proof use the same effect bounds: the attribution must be
  Non-empty text; missing, null, number, array, object, empty string or just blanks are all unknown effects.
  Cannot be passed because it is not equal to an Attempt ID. Starts that clearly belong to other Attempts do not block this jump.
- All existing checks of the original checkpoint/basis/approval/side effect/current handle C are retained.
  The frozen feature snapshot is a continuation enforce, or this Run already has an approved continuation
  When the current target continuation is missing, the empty array cannot be used to take the legacy branch; it is truly non-enforceable and has no
  The old path of the continuation line retains the original behavior.
  The continuation, source identity, sealed digest, audit, and commit of the entire chain are included in observation
  Witness and writer reread the same transaction, and chain changes will make the old observation stale.

Verification division of labor: Added Core proof positive/negative examples to cover chain integrity and damage, the original two groups of six examples will not be modified; real SDK
Recovery and original message readiness are still proven by Daemon integration tests. Implementer source-only, does not execute build/test/Git/CI.

Bug correction implemented and evidence obtained: New helper incorrectly selected in the first version `control_plane_events.id`, but the table only has
`seq` Primary key. Explicit reporting of real SQLite read-only queries retained by Root `no such column: id`,therefore
The legal chain throws an error when reading the audit submission, and the observed entry is conservatively judged as indeterminate. Root only removes this
After the non-existent column, the newly added 7 attribution negative examples first pass the real Core terminal chain premise, and then are actually
2 pass / 5 fail, prove that number/array/object/empty/whitespace will be old NULL-only
reader missed. Root then aligns only the reader's effect attribution predicate with the writer and reconstructs it exclusively
and full validation; this record does not preemptively claim that full regression has been passed.

Undecided items: None. Beyond 64 hops are explicitly indeterminate and do not automatically compress or rewrite history proofs.
