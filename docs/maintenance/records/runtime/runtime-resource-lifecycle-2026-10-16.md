# B011 Implementing Contracts: Explicit Renewal Periods and Security expiry SQL

Date: 2026-10-16. The only implementation tree: the native worktree `ling-e6-continuation/ling-stack`(Absolute paths are only saved in local QA records).

This contract uses a single interface that Root has fixed, covering the previous `b011-resource-lifecycle-trace-20261016.md` Interface options that have yet to be determined.
This contract does not add general reconciliation transactions, arbitrary callbacks or automatic revocation mechanisms; the broader suggestions of previous traces are not included in the scope of this implementation.

Status: Implemented in accordance with this contract and passed narrow review for limited return and unimplemented products. Final seven complete files 200/200, actual exit 0; contracts/Core/Daemon fresh build each actual exit 0. This article saves the implementation contract, and the historical RED classification is retained; not packaged App, Office approval, or packaged acceptance,`approved=false`。

## 1. Goals and non-goals

The goal is to allow the heartbeat of the current Attempt to truly extend the expiration time of the resource lease and semaphore slot, while preventing an owner who still has execution rights from being released early by a fixed TTL scan.
An expired date is not a lost/terminal fact, nor is a missing owner evidence of a safe stop.

This item only claims resource/capacity life cycle repair, and does not claim to have proven double effects, nor does it remove Host command blocker, Host operation journal, or per-tool claim.
Do not increase the current 6h window, do not infer the duration from the historical period, do not modify the real database, do not introduce independent services/tables, and do not accept the Core test as a packaged App.

## 2. Single type interface, no old interface fallback

```ts
interface RuntimeResourceRenewal {
  readonly renewedAt: string;
  readonly expiresAt: string;
}

interface RecordRuntimeHeartbeatInput extends RuntimeAttemptFenceV1 {
  readonly ts: string;
  readonly resourceExpiresAt: string; // Required; constructed by the trusted Host.
  readonly source: RuntimeHeartbeat["source"];
  readonly detail?: unknown;
}

renewResourceLeasesForAttempt(fence: RuntimeAttemptFenceV1, renewal: RuntimeResourceRenewal): number;
renewRuntimeSemaphoreSlotsForAttempt(fence: RuntimeAttemptFenceV1, renewal: RuntimeResourceRenewal): number;
```

The second parameter no longer accepts a string. Lack `resourceExpiresAt`, old string calls, corrupted objects must be rejected, not passing optional/default to retain the old behavior of just writing lastRenewedAt.
TypeScript types, RunStore ports/facade, joined heartbeat ports and all real callers are migrated as well.

Root adds a new small module `runtime-resource-renewal.ts` Centralize the trusted 6h policy and ISO/window verification; the test does not pre-import new exports that do not exist to avoid missing-import impersonating product behavior RED.

### 2.1 Time verification

- Both renewedAt/ts and expiresAt/resourceExpiresAt must be legal and standardized ISO strings that can be round-tripped. `new Date(ms).toISOString()` And consistent with the input.
- `0 < expiresAt - renewedAt <= 6h`;Equal to, earlier than, beyond window, and illegal/non-canonical dates are rejected.
- deadline comes from the same ts+6h of the trusted host and is not read from model parameters or heartbeat.detail.
- The three real Host entrances are Run orchestrator, Media provider executor, and Media workflow executor; each time a ts is captured, the same ts is used to construct the deadline to avoid accidentally making the window larger than 6h by using Date.now twice.
- Need not `expires_at - acquired_at` or `expires_at - last_renewed_at` To calculate the lease renewal window, only the line with lastRenewedAt is written to guess the original policy without history.

## 3. Heartbeat and atomic boundaries of two types of lease renewals

reserve `recordRuntimeHeartbeat` Existing BEGIN IMMEDIATE skeleton:

1. Verify trusted deadlines, and verify accurate current Attempt fence/lifecycle.
2. Write heartbeat, update WorkUnit/Attempt heartbeat.
3. Pass the same `{ renewedAt: input.ts, expiresAt: input.resourceExpiresAt }` Renew for both categories.
4. COMMIT on all successes; rollback the entire process if any failure occurs.

The UPDATE of the two types of renew must also verify the accurate fence, current pointer, workspace/owner ownership and non-final state Attempt. It cannot only rely on the outer heartbeat verification.
current created/started/waiting_for_approval/cancelling allows resources to be maintained according to the original holding/cleanup life cycle; succeeded/failed/cancelled/lost/yielded will not be continued.

Resource rows only update status=active:

- `last_renewed_at = MAX(previousValue, renewedAt)`;
- `expires_at = MAX(previousValue, expiresAt)`;
- The original acquiredAt/identity remains unchanged;
- released/expired will not be revived; the old fence will not touch the successor.

The monotonic constraints here clearly target the renewal time and period of the resource row. Do not shorten the resource retention period based on the time of an old callback.
Legal current heartbeat can be recorded even if there is no active resource, but freed resources must not be recreated as a result.

## 4. expiry: positive evidence of withdrawal in a single UPDATE

This expiry **No self-marking, no recovery callback, no external execution of cancellation**。
The fact that the old life cycle is already lost/terminal/replacement comes from the existing authority process.

Both types of safe expiry UPDATE retain status=active, expires_at<=now, and determine whether to recycle within the same SQL mutation:

### 4.1 Attempt-backed resources

Must be able to join WorkUnit/Attempt accurately, matching workUnitId, attemptId, runtimeInstanceId, fencingToken, workspace; Attempt is terminal and ended_Only if at is non-NULL, it will be regarded as a positive fact that the right has been revoked.

The following conditions are always active:

- current is not final, even if the heartbeat is very old or the fixed expiry has passed;
- terminal but endedAt is missing;
- owner/WorkUnit/Attempt is missing, token/runtime/workspace does not match, or the ownership cannot be determined;
- Reading/SQL fails and cannot be safe when count=0 or owner does not exist.

Suspected missing conditions other than final text (such as NOT EXISTS owner) cannot be added to the safe-release OR branch.
It does not rely on the race condition judgment of read first and then unconditional UPDATE.

### 4.2 Owner-level lease

Only the ownerType of resource lease is workflow_step/system, and work_unit_id、attempt_id、runtime_instance_id、fencing_token **All four columns are NULL**, will expire according to its original TTL.
Rows that are partially owned or have suspicious fences cannot use owner-level names to bypass inspection.

The runtime semaphore slot does not have ownerless bypass; even if the ownerType is written as system, the terminal+endedAt fact of Attempt still needs to be accurate.

### 4.3 Relationship with original lifecycle

The exact release of replacement, required-input yield, approved suspension/terminal/deny and Run finally maintains the original semantics.
expiry is unclear journal blocker, does not turn unknown physical results into known_no_start。
The ordinary terminal helper currently does not include lease/slot release; this time, multiple Store calls are not promoted as a new atomic aggregation interface.

The atomic guarantee for this item is:**heartbeat+two types of renew same write transaction**,as well as **Exact SQL access for safe-expire same statement as mutation**。

## 5. acquire and startup/recovery

- semaphore is reserved under BEGIN IMMEDIATE safe sweep→active count→INSERT; the applicant still needs fresh current fence; failure rollback/fail closed.
- The resource retains fresh-fence INSERT and active unique index; the current owner is not swept out of active, so the new owner cannot exceed the exclusive constraint.
- Supervisor startup and Core stale-run recovery move sweep after existing reconciliation; obtain A31 protection of workspace ownership first without fallback.
- This reordering does not claim existing multiple Store Reconciliation calls as a single atomic transaction, nor does it replace safe-expire SQL itself by "reordering the calls first".
- When stale HB is still current, this item would rather continue to block; it can only be legally reused after the existing authority path is actually written with verifiable terminal+endedAt or exact release.

## 6. New dedicated Core testing and evidence classification

New test:`packages/core/test/runtime-resource-lifecycle.test.mjs`。

Isolation mode: explicit `resolveStoragePaths(...homeDir: ownedDirectory, env: {}, workspaceStateLocation: repo-local)`, two real Store connections point to the same owned SQLite file; no connection to the real App HOME, no Provider/Runner/network, no sleep for 6 hours.
The peer is opened before the business row is created to avoid mistaking the recovery of the constructor using the real wall clock for the controlled test clock.

| cover | specific assertion | First run classification |
| --- | --- | --- |
| Long wall time sliding lease renewal | Core's controlled approval waiting status sequence spans 9h, the real expiresAt/lastRenewedAt, and rival still cannot get resources/slots | The original heartbeat accepts extra deadline, so it can form a real "expiry is not extended" behavior RED; it does not risk the real UI approval |
| stale HB/current expires | All created/started/waiting/cancelling are kept active, and none are automatically lost. | True behavior of original expiry RED |
| direct renew type/period | Explicit short window, monotonicity, final state rejection, old string/illegal object rejection | The old dist may first bind TypeError; only the new interface does not support it, and you cannot pretend that the final state logic has been reproduced. |
| known revoked | terminal+endedAt After exact matching, the number of expiry is correct, and then another owner can obtain it. | Keep legal recycling examples |
| unknown attribution | missing Attempt/WorkUnit, wrong token/runtime/workspace, missing endedAt to keep active | Positive disclaimed evidence rules |
| released/expired | direct renew=0; legal HB does not rebuild old resources | Status is not resurrected |
| replacement/late callback | old HB/renew/release does not touch successor; the overdue line of the current generation is still blocked | fence does not fall back |
| Two connection order | Two actual submission orders: heartbeat-first and acquire-first | Is true SQLite sequential coverage, does not claim simultaneous writer stress |
| trigger rollback | lease/slot AFTER UPDATE really triggers RAISE, heartbeat/WU/Attempt/two types of lease renewals are fully rolled back, you can try again after removing trigger | Actual trigger/transaction failure, no mock DTO counter |
| time verification | Missing deadline, illegal/non-standard date, or a window `<=0` or `>6h` is rejected without a partial write | New contract RED |
| owner-level | workflow/system four NULL guarantees TTL; partial ownership/no precise Attempt slot does not bypass | Return of old design boundaries |

unknown/missing-parent test-specific construct**Damage history fixture**: Only briefly close the foreign on the test's own temporary SQLite connection_The keys are restored immediately after the bad row is built to avoid expiry not being reached due to FK setup error.
This is not a product change, normal business way of writing, or closing a foreign key to the actual database; legal rows with normal acquire/heartbeat/trigger paths have always used real Store/SQL.

existing `channel-runtime-store.test.mjs` The "abandoned slot" test is actually still current+started and has no rights revoked, but it requires reuse according to TTL, which conflicts with the new contract.
Root changes it to a real different owner and the old Attempt is legal terminal+endedAt before recycling it, keeping the expired quantity/new capacity as a positive example, not deleting the positive example, and not adding the old interface fallback.
Migration of all old heartbeat fixture and direct renew string calls is handled by Root, and the author of this article does not edit old tests.

## 7. Acceptance and Pending Decisions

Implementation sequence: Root full-text read/hash new test → original dist first run and classify business RED/interface not supported/fixture error → minimum product repair → fresh Core/Daemon build → dedicated GREEN → original runtime/yield/approval/media/startup adjacent regression → review by those who have not implemented the product → limited save.
You cannot say that interface binding errors, setup errors or unrun authored tests in the first run are business RED; you cannot pass off Core GREEN as packaged acceptance/Office/packaged GUI in full.

This design interface and security policy have been fixed by Root.**No remaining interface selections or new user decisions**。
Implementation and qualification verification have been closed: Core dedicated 39/39, three Host entries 3/3, and finally seven complete files combined 200/200, all actual exit 0, zero fail/cancel/skip/todo; overlapping groups are not accumulated. Early interface binding failure and Host fixture missing objective setup failure are retained and not counted as business RED.

Narrow review for those who have not implemented the product `output/e6-20260928/b011-resource-lifecycle-independent-review-20261016.md`，SHA `2d35121e4de3e77fb20b9667d347645bd773313bc37c543e508952779e3d0ae0`，`PASS_SCOPED_WITH_LIMITS`, no confirmation remains; Root has read/hash the full text. The overall acceptance of the app is still to be completed, and the main CI remains unchecked, unstarted, not waiting, and not as a threshold.
`approved=false`。
