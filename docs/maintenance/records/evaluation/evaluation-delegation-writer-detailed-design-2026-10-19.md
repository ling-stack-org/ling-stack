# H10 Delegation Writer detailed design

Status: Design frozen, phased implementation candidates are available, awaiting current combination verification and real client acceptance.
Scope: H10 root budget authority, delegation writer, reservation/settlement; and H11/H12 seams that must be reserved.
Does not mean: dynamic child is enabled, G19/G20 passed, H11/H12 completed, or packaged macOS accepted.

## 1. Conclusion

Ling does not add a second orchestrator. Dynamic delegation continues to reuse existing Run, WorkUnit, Attempt,
RunnerContinuation, approval, sandbox, and workflow completion boundaries.

Authoritative writing of H10 must satisfy the following invariants:

1. RootRun on first entry `running` Previously, the immutable root budget snapshot was persisted by the Host;
   The first spawn cannot temporarily supplement the budget, nor can it derive the budget from the later editable Goal.
2. child creates and root/parent capacity reservation in a `BEGIN IMMEDIATE` Completed within transaction.
3. H10 only creates queued children.`delegation_steps` Keep `spawning`，
   `child_run_id` Still empty; new reservation row uniquely binds queued child Run.
4. H11 will only be executed within the same transaction when the child's real Runner start is accepted by the Host.
   `spawning -> running` and put `delegation_steps.child_run_id` Bind to this child Run.
5. Do not modify a published migration 154 protected by a startup assertion, nor replace its trigger.
6. Permissions, tools, workspaces, providers, networks, and secret scopes must come from Host-owned producers;
   Neither plain JSON, model parameters, artifact IDs, nor digests themselves are permission authorities.
7. The dynamic child producer remains closed until all H10/H11/H12 gates are met.

## 2. Approved decision

### R1：root budget

- RootRun freezes once while performing admission.
- The whole tree shares the same root ledger.
- Child reservation and child durable identity are committed with the same transaction.
- Goal token tally, final state usage summary, and runtime semaphore cannot replace this ledger.

### R2: absolute deadline

- root saves absolutely `deadlineAt`。
- child deadline is `min(root deadline, parent deadline, requested deadline)`。
- Daemon restart, retry, resume and wait cannot extend the deadline.
- `wait(timeout)` Just an observation timeout, not proof of cancellation, final state, or resource release.

### R3: Amount budget

- Use Host-managed, versioned, currency-fixed, Provider/Base URL/API/Model scope binding price snapshots.
- When the price is unknown, just refuse to bring it `costBudgetMicros` of spawn.
- token/time-only spawn is not disabled due to unknown price.
- Reserve an unresolved reservation when usage or external charges are unknown, and do not invent zero charges or refunds.

### R4：child authority

- The child creates the effective authority and effective budget when the transaction is frozen.
- Subsequent parent privilege increases cannot enlarge the old child.
- resume/recovery still superimposes the current withdrawal rights; the historical frozen snapshot will not be written back.

## 3. Non-target

H10 is not implemented:

- Runner starts;
- message、wait、interrupt、resume；
- workflow required/optional fan-in；
- new transcript renderer;
- accepted workflow graph rewritten;
- Determine "child is completed" based on the model text;
- Overwrite historical root/child snapshots from current Goal, current settings or current price.

These are H11, H12 or existing UI/projection respectively.

## 4. Module boundaries

### 4.1 Contracts

document:`packages/contracts/src/harness.ts`

Only add persistent DTOs and stable enumerations that must be shared across packages:

- root budget snapshot identity；
- reservation/charge state；
- artifact pin；
- writer/recovery failure code；
- H11 required child binding identity.

Contracts do not contain SQLite, Runner, Daemon producer or coordinator operations.

### 4.2 Pure authority math

document:`packages/core/src/harness/delegation-authority.ts`

Responsibilities:

- root/parent/requested budget inheritance and subset checking;
- absolute deadline calculation;
- price scope check;
- BigInt fee calculation with conservative rounding up.

This module explicitly does not prove Host provenance, does not read SQLite, and does not make reservations.

### 4.3 Shared ancestry

Suggested documents:`packages/core/src/storage/sqlite/run-ancestry.ts`

Evaluation, delegation writer and subsequent recovery share the complete ancestry resolver.

It must:

- return `root -> ... -> parent` complete chain;
- missing parent, cycle, repeated run, fail closed when exceeding fixed upper limit;
- Do not pass off direct parent lookup as complete ancestry;
- Disobey `delegation_steps.depth` Reverse Run ancestry.

### 4.4 Host authority producer

Suggested directory:`packages/daemon/src/features/harness/delegations/`

Responsibilities:

- From actual Run execution, effective approval/sandbox policy, canonical workspace scope,
  tool inventory, Provider runtime scope, network/secret policy and participant manifest
  Generate frozen authority bundle;
- Generate root budget authority and child launch plan;
- Use module-private brand/WeakSet or equivalent custody to prevent route/model/plain JSON construction
  Authority objects that “look the same”;
- Do not write the plaintext secret to the artifact, only write the stable secret ref and scope digest.

Core writer does not accept a caller-chosen set of artifact IDs. artifact must be consumed by writer
Create it within your own transaction after Host-issued authority capture, or through a custody bridge of equal strength
Created after verification.

### 4.5 SQLite writer

Suggested documents:`packages/core/src/storage/sqlite/delegation-write-store.ts`

Don't stuff mutations, artifact authentication, and child creation into authenticated
metadata-only `delegation-store.ts`。

The writer only exposes a narrow interface:

```ts
prepareDelegatedChild(input): PreparedDelegatedChild
freezeRootDelegationBudget(input): DelegationRootBudgetSnapshot
reserveModelInvocation(input): DelegationBudgetCharge
settleModelInvocation(input): DelegationBudgetCharge
settleDelegatedChild(input): DelegationBudgetReservation
```

H10 is not in public `RunStore` Exposes a wide mutation API that can directly pass raw JSON via ordinary routes.

## 5. Migration 176 candidate structures

The original design reserved 169 on head 168; after integrating the native execution engine, it has been extended to 176 (177 for T13B).
Modification of existing migrations is prohibited 154; migration head and startup assertions should still be rechecked before submission.

### 5.1 `delegation_root_budgets`

One RootRun per row. snapshot identity is permanent and immutable.

Suggested fields:

```text
root_run_id                 PK, FK run_sessions
schema_version              = 1
authority_artifact_id       UNIQUE, FK artifacts
authority_digest            sha256
price_artifact_id           nullable, FK artifacts
price_digest                nullable sha256
token_budget                nullable safe integer
cost_budget_micros          nullable safe integer
deadline_at                 canonical ISO timestamp
frozen_at                   canonical ISO timestamp
created_at                  canonical ISO timestamp
```

constraint:

- row prohibits UPDATE/DELETE/REPLACE;
- `cost_budget_micros` Must have price pin when present;
- `deadline_at > frozen_at`；
- authority artifact owner must be `root_run_id`；
- artifact bytes, stored SHA and row digest are consistent;
- A root run must not have another root budget row.

### 5.2 `delegation_budget_reservations`

One line for each committed delegation step. It is both capacity allocation and H10 queued
The only pre-start binding for child.

Suggested fields:

```text
id                          PK
schema_version              = 1
root_run_id                 FK delegation_root_budgets
delegation_step_id          UNIQUE, FK delegation_steps
parent_reservation_id       nullable, FK self
child_run_id                UNIQUE, NOT NULL, FK run_sessions
request_digest              sha256
token_reserved              nullable safe integer
cost_reserved_micros        nullable safe integer
deadline_at                 canonical ISO timestamp
state                       reserved | settled | released | unresolved
settled_token_usage         nullable safe integer
settled_cost_micros         nullable safe integer
failure_code                nullable stable enum
idempotency_key             UNIQUE
revision                    monotonic safe integer
created_at
updated_at
settled_at                  nullable
```

Contribution rules:

- `reserved`: Contribute a complete reservation to the direct parent/root;
- `settled`: Contribute only verified actual usage;
- `released`: Contribution 0, must have no-dispatch/no-usage certificate;
- `unresolved`: Continue to contribute full reservation until there is a credible ruling.

`child_run_id` Immutable on reservation as of H10 commit. It is not proof that child has been started.

### 5.3 `delegation_budget_charges`

Child reservation alone is not enough to close G20: root/parent's own concurrent model calls will also consume
same capacity. Therefore, each budget-constrained Provider call must first reserve and then receive the trusted usage receipt
settle, you can't just do post-hoc tally in the Run final state.

Suggested fields:

```text
id                          PK
schema_version              = 1
root_run_id                 FK delegation_root_budgets
reservation_id              nullable FK delegation_budget_reservations
run_id                      FK run_sessions
attempt_id                  FK work_unit_attempts
invocation_id               stable provider invocation identity
request_digest              sha256
price_artifact_id           nullable FK artifacts
price_digest                nullable sha256
reserved_tokens             nullable safe integer
reserved_cost_micros        nullable safe integer
input_tokens                nullable safe integer
cached_input_tokens         nullable safe integer
output_tokens               nullable safe integer
actual_cost_micros          nullable safe integer
state                       reserved | measured | cancelled_before_dispatch | unresolved
idempotency_key             UNIQUE
revision
created_at
updated_at
settled_at                  nullable
```

same `invocation_id` Only settled once. Unknown usage/cost entry `unresolved` And keep the original reservation.
Late or repeated receipts will not allow for secondary deductions or refunds.

### 5.4 Do not modify migration 154

In particular, reserved:

- `spawning -> running` time to write `delegation_steps.child_run_id`；
- child binding one-time;
- tree-edge trigger；
- immutable identity and append-only message constraints.

The new table only adds the pre-start binding of queued child and does not change it. `running` factual semantics.

## 6. RootRun admission freeze

### 6.1 Precise time point

Root budget freeze occurs when:

1. Run, WorkUnit, and current Attempt already have durable identities;
2. WorkUnit has been claimed by Host;
3. Runner has not started yet;
4. Run has not entered yet `running`。

It is recommended to connect freeze to the existing Run start admission,`startObservedRuntime` before, instead of
The first spawn, first usage callback or Run terminal.

For queued Run: dynamic children are not temporarily created during queuing; they are frozen when execution access is actually obtained.

### 6.2 Access matters

Requirements within the transaction:

- Run `queued`；
- WorkUnit `claimed`；
- Attempt `created` And it is active Attempt;
- runtime instance/fencing token exact match;
- Run, WorkUnit, Attempt are not terminal/cancelling yet;
- Host authority capture is consistent with this Run/Attempt/scope.

The transaction creates a root authority artifact, an optional price artifact, and a root budget row.

Only after the transaction is successful can the existing start path advance Run/WorkUnit/Attempt to running/started.

### 6.3 replay and crash

- Repeated freeze of the same authority digest returns the original row;
- Different snapshots of the same RootRun return conflict;
- crash before commit: without root budget, Run must not start;
- Crash after commit and before start: recovery reads the original snapshot and does not recalculate the deadline;
- Runs that are already running but lack root budget are not allowed to backfill and then spawn, and must be explicitly rejected.

### 6.4 Value sources

- token/cost only comes from explicit Host policy; maintained when not configured `undefined`, no fictitious amount;
- The deadline must come from an authoritative Host timeout policy. It is recommended to use the one that is frozen when performing admission
  effective WorkUnit `hardTimeoutMs` Calculate absolute times instead of reading from model parameters or editable Goals;
- root admission or cost-mode activation when cost budget exists but does not match price snapshot
  Must fail; weighted token unit cannot be used to impersonate currency.

## 7. `prepareDelegatedChild` single transaction

### 7.1 Input

Suggested input only contains:

- parent Run id + exact RuntimeAttemptFence；
- caller-stable `spawnCallId`；
- objective payload；
- requested budget；
- required/optional tag;
- Host-issued child launch/authority capture；
- Host timestamp。

child Run/WorkUnit/step/reservation IDs are generated by the writer and returned from SQLite on replay,
Don't let models specify durable identity.

### 7.2 replay sequence

After the transaction starts, press `(parent_attempt_id, spawn_call_id)` Check existing step/reservation:

- `request_digest` Same: return the original complete result, even if the parent is later terminated;
- digest or authority identity are different:`delegation.idempotency_conflict`；
- No further deduction of budget or creation of a second child due to response lost is allowed.

Only new requests with "no committed results" continue the current-fence check.

### 7.3 parent execution gate

Reuse `runExecutionOwnerSql` identity/fence part, but must be additionally required in the same mutation SQL:

```text
parent Run       = running
parent WorkUnit  = running
parent Attempt   = started
abort_requested  = null
allowCleanup     = false
```

`queued`、`claimed`、`waiting_for_approval`、`waiting_for_input`、`cancelling` or cleanup
Neither authority can spawn.

### 7.4 ancestry and delegation lineage

1. Parse the complete Run ancestry;
2. root must exist and have a frozen root budget;
3. The root id must be consistent with authority capture, parent effective budget and parent delegation lineage;
4. The root child depth is 1; the nested child must refer to the current parent delegation step;
5. nested parent step must have `running` and `child_run_id == parentRunId`；
6. missing ancestor, cycle, depth overflow all rollback.

H11 The interrupt/resume of the delegated child must maintain the same child Run and create a new Attempt;
You cannot use any successor Run to replace the parent step. `child_run_id`, otherwise it will break migration 154
The tree-edge contract.

### 7.5 workflow lineage

- When there is a workflow step, the workflow id/step id must be consistent with the parent Run and accepted graph;
- Both are empty when there is no workflow;
- Dynamic child is an overlay and does not add, rearrange or rewrite the accepted workflow graph;
- participant must come from the frozen participant manifest/scope;
- The child can reuse the workflow step as the projection lineage, but cannot advance the static step by itself.

### 7.6 authority validation

The writer reads and revalidates the Host capture, generates and pins:

- permission snapshot；
- tool allowlist；
- workspace scope；
- provider policy；
- network scope；
- secret refs/scope；
- common authority-set id, source revision and scope digest.

For nested children, all dimensions must be strict subsets or equal values ​​of the parent frozen authority:

- tool/network/secret: unique collection subset;
- workspace: canonical root containment + access mode does not expand;
- Provider/Base URL/API/Model: must hit parent to allow scope;
- approval/sandbox: Use explicit partial ordering and do not replace security strength with string equality;
- plaintext secret, extra header, unknown capability fail closed.

SHA-256 only proves that the bytes have not changed, but does not prove that these bytes are Host decisions. Therefore writer does not accept "already
artifact id + digest" as the new authority.

### 7.7 budget reservation

In the same transaction:

1. Use pure authority helper to calculate effective child budget/deadline;
2. Check price scope;
3. along from direct parent `parentReservationId` Verify each ancestor allocation's used and
   active reservation and unresolved contribution, the middle layer cannot be missed;
4. Also verify the root ledger;
5. If any token/cost/time dimension exceeds the limit, it will be rolled back;
6. Create reservation row.

SQLite `BEGIN IMMEDIATE` Serialization competing sibling writers; cannot read balance first, create child outside transaction,
Come back and debit.

### 7.8 durable child create sequence

Recommended order within the same transaction:

1. Create parent-owned objective/authority artifacts;
2. Create queued child WorkUnit and do not bind Run yet;
3. `createRunWithinTransaction` Create queued child Run and write `work_unit_id`；
4. Bind the child Run id back to WorkUnit;
5. insert `delegation_steps(state='spawning', child_run_id=NULL)`；
6. insert `delegation_budget_reservations(child_run_id=<queued child>)`；
7. Reread all lines and pins;
8. COMMIT。

H10 does not create child Attempt, does not call Runner, and does not mark step as running.

When any step fails, artifact, WorkUnit, Run, step, and reservation must all disappear.

## 8. H11 Precise Seams

### 8.1 start

H11 coordinator obtains queued child identity from reservation, creates/claims child Attempt and prepares
Runner. When the Runner's real start is accepted by the Host, a start commit is completed:

- child Run `queued -> running`；
- child WorkUnit `claimed -> running`；
- child Attempt `created -> started`；
- delegation step `spawning -> running`；
- `delegation_steps.child_run_id` Binds to reservation from NULL `child_run_id`。

The above identity must be exactly the same and the step/reservation revision still current. Cannot be used in only queued,
Bind running when only creating an Attempt, only issuing a Promise, or only receiving the "I will start" model text.

### 8.2 spawn crash windows

- After H10 commit, before H11 claim: recovery see `spawning + reserved + queued child`, claim can be retried;
- Runner has not started and can be proven no-dispatch: step failed/cancelled, reservation released;
- Dispatch outcome unknown: step does not pretend to be failed, reservation enters the unresolved/lost path;
- Runner has started but start commit is lost: must rely on Host start/Attempt evidence reconciliation,
  Running cannot be supplemented by child output alone.

### 8.3 message / wait / interrupt / resume

- message：append-only `delegation_messages`, idempotency key to remove duplicates;
- wait: bounded observation, does not change step status, does not release reservation;
- interrupt：`running|waiting -> interrupting`, only after the actual stop receipt `interrupted`；
- resume: Same as creating new fenced Attempt on child Run,`interrupted -> resuming -> running`；
- daemon restart: SQLite state/lease is authoritative, EventHub is only responsible for waking up;
- stale child Attempt completion cannot terminate step or parent workflow.

### 8.4 interruption overlay and Attempt reading range

Interruption does not mean canceling the logical task. Host sets the child WorkUnit/Attempt to cancelling and saves the binding
sealed control message for parent fence, child source fence, and call id; child Run remains running.
Only the original Host lifetime has been drained, tools and native effect journals have been reverified one by one, and are durable
Only when quiescence is established, the physical Attempt/WorkUnit canceled, step interrupted, and release the
Resources for Attempt. This exception only allows resource cleanup and does not grant execute, resume, or success permissions.

resume re-verifies the current parent fence, frozen permissions, current revoked permissions, and absolute deadline in the same transaction.
Attempt to create a new monotonic fence. child Run and reservation/deadline unchanged; new Attempt still required
Real adapter acceptance can move from resuming to running.

resume's sealed control fact is bound at the same time `callId`, parent fence, expected step revision,
The interrupted source fence, and the new target fence. The first call must complete the above real-time verification;
If the response of the same call is lost and retried, it only reads and verifies the fact. It does not re-dispatch, nor is it affected by subsequent ACK, final state,
The original result will be overwritten when an absolute deadline expires, the Store is reopened, or a subsequent Attempt is issued. same `callId` Different combinations
parent fence/revision, or fact inconsistent with source/target Attempt lineage, must explicitly conflict.

Existing readers retain whole-run fail-closed behavior by default. Only true committed delegation ownership
Exact-attempt scope can be used; before excluding the facts of the old Attempt, the original owner/fence,
terminal Attempt, original drained lifetime, and continue validating old receipts/journal. Cannot pass SQL
Filter only the current attempt and forget orphan, pending, unknown or stale history.

### 8.5 Late acceptance and rejection stop

Claim replay is an observation, not a re-dispatch. Completion of an adapter Promise does not mean it has been started; only the actual
Acceptance callback can submit start. After the callback fails, is swallowed by the adapter exception, or after the Promise ends
Late acceptances are held by the coordinator exact-once. Physical stop Promise; shutdown/recovery
Must wait for drainRejectedStarts, failure cannot be swallowed, and no-dispatch refund cannot be faked.

### 8.6 Original preparation artifacts and real Pi ACK

Execution preparation inherits the policies, tools, secret rebinding and SDK preflight of the existing Run orchestrator;
Do not create a second Runner loop. Host commits the only child-owned before the first model call
`delegation.execution.v1` sealed artifact, including the original first Attempt fence,
non-secret request, actual SDK prepared input, effective policy and preparation time.

- The preparation token of private factory is verified by constructor reader; ordinary JSON, copy token,
  Neither the same reader nor another factory's token can be used as a preparation authority.
- Core `commitDelegatedChildStart` Force verification of original preparation artifacts, not just start observation
  Bypass preparation. When artifacts are missing or conflicting, they remain claimed/unknown and do not automatically create new inputs or re-dispatch.
- The real receiving point is `PiRunnerRunOptions.onPreparedInputAccepted` of `pi-session-ready` ACK：
  Accurately check Run, current Attempt, Task, SDK fingerprint, complete non-secret Provider descriptor,
  deadline, as well as fence and sealed artifacts that are still current when received.
- After a callback has been attempted, the model is not allowed to be executed again due to COMMIT failure, cancellation in the callback, or repeated ACK;
  Physical stop/drain is held by the existing orchestrator, and unconfirmed stops remain in indeterminate state and reservations.
- resume still reads the original preparation artifact of the first Attempt, and ACK binds the new monotonic Attempt;
  The nested child inherits input from the parent child's original preparation artifact, not from later chats or minimal requests.
- inline Provider credentials and headers are not included in the artifact; each child's real Provider original must be
  The same Host composition is bound separately, and the root's Provider reference cannot be used to impersonate child access.
- The SDK prepared input's fingerprint is bound to its original JSON attribute order. only
  `delegation.execution.v1` Using order-preserving data-only serialization and byte SHA-256: reject first
  getter, proxy, function and `toJSON` Wait for impure data and then retain the original `JSON.stringify`
  Sequential warehousing and readback verification; its nested keys must not be sorted, and the SDK fingerprint must not be recalculated to accommodate the sorting results.
  Other artifacts such as budgets, controls, results, etc. still retain the existing canonical JSON and do not expand exceptions.

Currently prepared-input receivers and low-level transaction tests are only implementation candidates. Reading initial prompt is not equal to
Resume transcript after executed tool; in full continuation/stop/resume/convergence and packaged
Before the acceptance is passed, the dynamic producer is still closed, and re-prompt cannot be said to be a recovery without repeated execution.

## 9. H12 Precise Seams

H12 reads atomic delegation facts, but does not read the UI batch number or model summary:

- Parent step success is only allowed if the required child and all required descendants are terminal-success;
- required child failed/cancelled/lost/unresolved will block or fail;
- optional child adopts the one approved by the user on 2026-10-22 `stop_with_parent`: Not allowed in parent Run/step
  After finishing, continue the background execution. The return of the parent model is not completed by the entire tree. The Host must first close access to the subtasks executed by the parent.
  Stop the still active optional subtree on the exact Run/Attempt fence request and wait for the actual execution of the original
  stop/drain, effect quiescence, budget settlement and sealed result. abort/requestStop return value,
  The disappearance of the process or the expiration of the lease are not stop receipts; unknown results remain owner/reserved, blocking the parent final state;
- Optional verified business failure/cancellation is not converted into required failure; but optional `lost`, unsettled,
  Lack of original completion/results, remaining issues or approvals still constitutes the entire tree as unconfirmed and cannot be called succeeded.
  Descendants of required maintain the original fan-in rules and will not silently rewrite required due to the ancestor mark optional;
- stop_with_parent covers success, failure and cancellation closure. Freeze input/private Host registry execution stopped,
  There is no new finish/permission interface that can be called by the model. Repeat ending only re-reads the same evidence and does not re-run the tool/model.
  No-dispatch refunds are also not made. Interrupted, awaiting Q&A/approval, unknown startup result, or cross-process child
  Must follow its existing private recovery/stop chain; explicitly blocked when there is insufficient stop evidence, and will not bypass the general entrance;
- `spawning` even though `delegation_steps.child_run_id` remains empty, as long as the reservation has a queued child bound to it,
  It is still an outstanding child and cannot be missed by fan-in;
- The accepted workflow graph remains unchanged, and the delegation tree serves as the completion overlay;
- TerminalReport lineage points to step, reservation, child Run, Attempt, and evidence refs.

The terminal producer must be created with the same transaction as the step final state. Child-owned sealed `delegation.result.v1`
artifact and unique `child_to_parent/result` message. payload includes step/reservation/root/
parent/child identity, complete current source fence, true outcome, settlementDigest, and fixed three categories
Atomic references: Host attempt completion, settled budget reservation, all of the child Run
measured/cancelled-before-dispatch Provider charge. References a stable digest using the original record, which cannot be retrieved from
Model text, UI batch or arbitrary caller refs generation.

The fan-in reader must independently reread these atomic facts and recompute completion coverage/quiescence and refs.
The final state step fails closed if it has missing results, duplicate results, unknown charge, stale fence or digest mismatch;
You cannot backfill the success result only based on the final state UI after restart.

## 10. Stable error code

When a new request fails and the transaction is fully rolled back, a writer error using non-persistent step state:

```text
delegation.invalid_input
delegation.source_attempt_stale
delegation.parent_not_running
delegation.root_budget_missing
delegation.root_budget_conflict
delegation.lineage_invalid
delegation.workflow_lineage_invalid
delegation.authority_invalid
delegation.capability_escalation
delegation.price_unknown
delegation.price_scope_conflict
delegation.deadline_exceeded
delegation.budget_exhausted
delegation.depth_exceeded
delegation.cycle_detected
delegation.idempotency_conflict
```

migration 154 existing `DelegationFailureCode` Only used for existing step final state, not enriched
request error and rebuild the old table.

## 11. Phased RED/Acceptance

### H10-A：pure authority

- deadline, inheritance, root/parent subset;
- price scope；
- BigInt ceiling and overflow;
- getter/extra field/unsafe integer/canonical timestamp rejected.

### H10-B：migration

- Current real schema head -> new migration;
- reopen/rerun；
- marker/object/trigger damage rejection;
- DDL/fault injection full rollback;
- migration 154 SQL/trigger/hash unchanged.

### H10-C：root admission

- The budget is frozen before Run start;
- Restart after freeze commit and the deadline remains unchanged;
- running-but-unfrozen Run does not allow additional construction and spawning;
- Subsequent changes to Goal/Settings/Price will not change the historical snapshot;
- cost cap + unknown price fail closed; token/time-only remains available.

### H10-D：writer / G19-G20

Contains at least:

1. stale parent Attempt/fence: zero artifact, zero reservation, zero child Run/WorkUnit/step;
2. parent queued/waiting/cancelling rejects even if fence matches;
3. missing ancestor, false root, cycle, depth overflow all rolled back;
4. permission/tool/workspace/provider/network/secret Any permission expansion is denied;
5. When sibling sees the same balance concurrently, only the legal amount succeeds;
6. Duplicate spawn returns the same queued child without repeated deductions;
7. Same key, different request digest, clear conflict;
8. Any token/cost/deadline limit will be fully rolled back;
9. unknown price: cost mode denied, token/time-only allowed;
10. price revision/scope any drift rejection;
11. child deadline clamp, reopen will not be extended;
12. Subsequent rights increases of the parent do not expand the old child;
13. The start/resume after the current rights are revoked does not restore the old rights expansion;
14. settlement exactly once；
15. unknown usage reserved unresolved reservation;
16. fault injection, zero orphan lines at each insertion point of artifact, WorkUnit, Run, step, and reservation;
17. Root/parent's own Provider charge will not exceed the total amount when concurrently running child reservations.

### H11

- spawn/message/wait/interrupt/resume retry is idempotent;
- pre-start、unknown dispatch、start-commit-lost、daemon restart；
- same child Run + fresh Attempt resume；
- stale completion does not write step terminal;
- The fake Runner passes first, and the dynamic producer is still not open to ordinary models.

### H12

- required、optional、transitive、failed、cancelled、lost、unresolved；
- spawning reservation cannot be missed by fan-in;
- TerminalReport lineage；
- selected workflow enforce；
- Joint acceptance of packaged macOS, daemon restart, and SSE reconnect.

## 12. Feature gate

- `off`: No root budget is created, dynamic delegation tools are not exposed, and the behavior of existing static channels remains unchanged;
- `shadow`: Allow root snapshot/decision observation and direct test entry, but not exposed to ordinary Runner
  Tools that actually create children;
- `enforce`: Only after H10/H11/H12 hard gates, recovery and packaged acceptance are all passed,
  Only open to selected workflows.

Rollback only turns off the flag and restarts; it does not delete or rewrite the persisted history.

## 13. Semantics that still need to be fixed before implementation

The following is not a R1-R4 fallback, but the specific producer/adapter parameters still need to fall into the code:

1. **Root deadline source**: It is recommended to freeze effective WorkUnit `hardTimeoutMs`;If you choose Host policy instead,
   Must be an immutable value determined before admission and cannot come from the model or subsequent Goal.
2. **Price registry content**: The versioned rate and currency of the supported Provider/Base URL/API/Model need to be defined;
   Unlisted scopes can only run token/time-only.
3. **Provider usage receipt**: Every actual Provider adapter must explicitly measure/unknown semantics and
   invocation id; a path without receipt cannot create a fictional settlement.
4. **Root/parent direct usage admission**: Must be connected to the same ledger; only child rows cannot be declared
   G20 completed.
5. **Optional child cancellation policy**: Fixed before opening selected workflow in H12; does not affect
   H10 writer’s required flag and durable identity.

The dynamic child producer remains closed until 1-4 is completed.

## 14. Implementation sequence

1. pure authority tests；
2. shared ancestry resolver；
3. migration and adversarial migration tests;
4. root admission freeze；
5. Host authority custody/producer；
6. provider charge reservation/settlement port；
7. `prepareDelegatedChild` writer + fault injection；
8. H10 G19/G20 full gate；
9. H11 coordinator/recovery；
10. H12 fan-in/selected workflow enablement；
11. combined macOS packaged acceptance。

Any earlier phase pass cannot open the dynamic child producer in advance.
