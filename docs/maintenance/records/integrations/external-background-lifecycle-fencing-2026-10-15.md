# A16 / A17: External background scheduler life cycle ownership

Status: The first three public Registry / real SQLite / Core producer use cases have been actually reproduced by Root,
0 pass / 3 fail, actual exit 1, zero cancel/skip/todo, all reach product behavior assertions.
The same implementation chain has been fixed as per the following invariants; Root fresh Daemon tsc actual exit0,
Complete life cycle 23/23, original external-work-import 25/25, new source code Desktop source-input 340/340,
Each actual exit0, zero fail/cancel/skip/todo. In the end, the incremental independent review of those who have not been implemented has been closed, and there are no remaining confirmation issues in the selected scope.
`approved=false`; Not risking GUI/Office acceptance, main has not been merged yet.
See the original record `output/e6-20260928/a16-a17-20261015/`。
Continuation of merged #547 `666da85f`;Do not reopen completed Automation scheduler / A09.

## Problems and Boundaries

Currently, background-scheduler.ts writes running directly after await poll/reconcile; stop can only clear the scheduled timer.
Reconcile startup will throw an error after registering map/key and fail to clean up; repeated stop of old A will also unconditionally delete the index of successor B with the same key.
These are current source code candidates and must pass public Registry / HTTP producer and real await barrier verification, and do not risk RED with static derivation.

This group only maintains the current generation, status, deduplication index and timer life cycle of the memory scheduler.
No new tables, services, providers/session or permission axes are added, and no commitment is made to forcibly kill poll/reconcile or hooks that have been sent to the Core.
Stopping polling is not revocation proof that an external action has occurred; a known result cannot be disguised as having not occurred by stopping it.

## module boundaries

- `features/external-work/background-scheduler.ts`: Entry identity/ownership determination, stop idempotence, post-await stage admission, timer and startup failure closure.
- `features/external-work/background.ts`: Retain the existing HTTP error, list and stop interfaces; only change them when required by the real contract.
- new `test/external-work-background-lifecycle.test.mjs`: Independently isolate the life cycle matrix and no longer import test heap logic to the existing large-scale.
- Original `external-work-import.test.mjs`: Normal background/error path as complete neighbor regression.

## life cycle invariants

The unique identity of an entry uses the existing random scheduler.id and entry objects, without creating a useless global intergenerational service.
The current identity must belong to the current pointers of entriesById and idsByKey and status=running.

1. stop/stopped is the intergenerational final state of the entry; repeating stop does not change the original stoppedAt, and does not delete the subsequent pointer with the same key.
2. stopAll synchronously terminates the subsequent admission, clearing timer and own key of currently registered entries; old ticks that are already in transit cannot be continued to be scheduled.
3. Poll/reconcile Re-core the current generation after each await; when it is stopped, it will not start the next phase that has not yet entered.
4. The late result can be recorded in the old entry's lastPoll/lastReconcile/error and the fact that the tick has actually been admitted, but its final state, stoppedAt, or subsequent entries cannot be changed.
5. timer callback and then/catch/finally only process captured entries; check the owner again before scheduling. Running without timer/fake is not considered as a healthy success.
6. The current timer's failure closure does not allow changing stopped to failed, and the old finalizer cannot clear B's timer/key.

## startup failed

Keep the existing running/stopped/failed closed set, and do not add a new starting enum to change the public protocol.
When the reconciliation startup actually fails: there is no timer, the entry is retained as failed and readable error, and only the key it still holds is released; HTTP retains the failure response.
Retrying can create a new entry with duplicate=false, and does not return a ghost duplicate that is running but never has a timer.
If the await period has been replaced by stop/stopAll or the successor of the same key, late success/failure will only record the old facts, and the final state cannot be overwritten or the successor key cannot be deleted.
Normal startup, existing running duplicate, and error cwd stop maintain the original behavior.

## Verification sequence and completion threshold

1. The original production Core/Registry or HTTP creates legal workflow/channel/state; fetch is an instance-level controlled stand-in and does not request the real GitHub.
2. The first batch of RED covers poll/reconcile await→stop/stopAll→release success/common error, and A stops→B starts→stop(A)→C still duplicate=B.
3. If the startup fails, there must be a regular external state so that the real reconcile can reach fetch; an empty store checked=0 cannot risk network failure to reproduce.
4. Covers startup failure/list consistency/normal retries, stop or stopAll+B startup during failure, timer triggered ticks without rearrangement, normal startup and duplicate.
5. All pending are cleaned up after finally released and await settled. No dangling background timers or calls can be left for RED.
6. Only the minimum complete product repair after actual RED, freshbuild, complete matrix and adjacent GREEN, and incremental independent review by those who have not implemented it can be saved for a limited time.

Root guarantees the only Daemon build/dist/actual test window; the preparation author does not execute or modify the real data by himself.
The main CI does not query/enable/wait, and does not publish; this group does not replace Office specific approval or fresh macOS GUI acceptance.
There is no product decision for new users; the boundary of existing hooks that have been admitted and will not be forcibly killed is maintained.
