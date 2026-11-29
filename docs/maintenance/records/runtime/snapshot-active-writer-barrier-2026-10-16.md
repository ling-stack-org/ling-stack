# A30: Snapshot active writer and fence access

Status: Atomic claim and A29/A30 final complete adjacent return 104/104 actually passed; final independent narrow review with no confirmed residue, approved=false.
Packaged App acceptance is listed separately, and global completion is not inferred from narrow review or adjacent regression.

## Confirm root cause

`hasActiveWorkspaceRun` Use latest-200 for UI `listRuns`, and only compare cwd for equality.
The real old running command is squeezed out by 200 subsequent terminal Run or sibling queued Run,
Or when its cwd is a subdirectory of root, capture/restore will enter committed by mistake.
First run 13 items 7 pass / 6 fail, actual exit 1, zero skip/cancel/todo;
File replacement does occur in the restore counterexample, and subsequent PROBE commands can still actually write.
evidence:`output/e6-20260928/a30-red-20261016.log`, not user data corruption that has occurred.

## Data and responsibility boundaries

- `listRuns` It continues to be the history paging API without expanding the limit, changing the UI and public history reading semantics.
- Core provides page-free read-only `listActiveRunScopes()`, returns the id/cwd of active Run,
  Reuse the same state set of internal recovery queued/running/waiting_for_approval。
  No model snapshots are loaded, no new tables are created, and no new SQL callbacks are added.
- Snapshot shares the same writer before fence and after fence check:
  1. existing `listHostCommandWriteBlockers(root)` Query all prepared/stop_unconfirmed command fact.
     It is not inferred that the physical command has been stopped by Run terminal/yielded or the existence of lease.
  2. No paging active scopes check parent/child overlap by canonical cwd; true sibling does not block each other.
     Root not accessible errors don't pretend to be safe. Only lexical scope checks remain for disappeared directories.
- New Run, Approval, and Execution state transitions continue to use existing persistent snapshot fence admissions.
  Fence itself does not kill commands and cannot be used to clear old command blockers; it will not automatically replay or rebuild stop receipt if it fails.
- yielded itself is not considered as active write permission; if there is still an independent command blocker, it will continue to be blocked.
- Restore is only available via Core `claimSnapshotRestoreFence` Obtain execution rights: enter requestId,
  The original request state (requested/validating) and the original request epoch; the workspace is read from the real request row.
  same `BEGIN IMMEDIATE` The kernel verifies the original request, checks fence owner, increments workspace epoch,
  Bind the request status to fenced with the new epoch; complete rollback on failure of either step or COMMIT.
  No longer submit requested→validating/acquire/bind separately to avoid binding exceptions leaving intermediate states.
  If the prefixed CAS misses, undefined is returned, and the fence is not claimed; the foreign owner explicitly rejects it and does not change its status.
  Capture and recovery check continue to use the existing general acquire, and do not expand the epoch combination of general request update.
- The second writer check is entered only after the atomic claim succeeds; the check error and busy exits with the same failure end.
  The real epoch returned by the atom is the only cleanup right; if the claim fails, the owner or release receipt will not be replaced.
  The entire post-claim chain is inside try/finally.
  Failure of a workspace syscall that has not yet been attempted can release this exact owner/epoch; fence is retained when the effect exists and rollback is unknown.
  If the final state recording or release itself fails, the original exception and cleanup exception will be retained (both entries use AggregateError/cause),
  Does not overwrite the subsequent owner, nor pretend that the recovery was successful. Failure before COMMIT keeps the original request (usually requested) instead of pretending to be failed.

## verify

Real isolation SQLite + current Attempt + Host command journal + owned Node writer with limited life cycle.
Covers two entries of buried writer, >200 active, subdirectory, sibling, normal command close/Run terminal,
A real rollback of another connection-created Run during the fence, and an active Run without a command journal.
Atomic claim directed coverage status/original request epoch conflict, foreign owner, COMMIT full rollback of failures after the first two real writes,
Successful exact epoch, new connection readback; Daemon fault test observes new claim synchronously, without weakening busy, original exception and side effect assertion.
Recheck the original complete file of the snapshot, Core command/fence/store proximity and type check.
Do not change the daily database, do not request models, and do not count this set of tests as macOS App acceptance.

## pending matters

There are no design decisions for this project that require new authorizations. OS isolation for unmanaged same-UID processes and Full Access is not covered by this contract;
The actual controlled directory contention of A18 is listed separately, and its security is not deduced from this fence.
