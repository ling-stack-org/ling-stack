# A31: Cross-process Runtime singleton ownership

Status: Final complete entry and adjacent regression 42/42 actually passed; final independent narrow review with no confirmed residue, approved=false.
Subsequent A32 modifications to shutdown drain require separate incremental review; not Office/packaged App or official release approval.
Original evidence:`output/e6-20260928/a31-red-20261016.log`; Added two new Registry first runs: 0 pass / 2 fail,
The release fault item first runs 0 pass / 1 fail, see respectively `a31-registry-red-20261016.log` and
`a31-release-red-20261016.log`, both actual exit 1. Not a double-write assertion on the real user Daemon.

## Confirm root cause

The old RuntimeSupervisor unconditionally unlinks runtime.lock after reading the dead PID, and then creates wx.
After real A/B reads the old lock together, B can delete the new lock issued by A, enter reconciliation and affect A's real Attempt.
Different Supervisors with the same PID/host/port are also mistaken for the same owner; only probe is thrown when reconcile throws an error.
releaseAll only cleans the cached RuntimeInstance, causing lock leaks.

The independent review further confirmed that RunStoreRegistry executes recoverStaleRuns and
recoverStaleChannelWorkflows; the legal second Daemon can overwrite the first owner's real preparation Step and
Corresponds to lease and non-Harness Run. After another self-projection unlink EACCES, the old implementation throws an error but still releases SQLite,
Therefore, "Don't release the owner until the cleanup is complete" is not implemented.

## ownership primitive

Reuse repository has been used for fixed SQLite sidecar coordination mode for migration/browser descriptor:

- Per workspace state root use fixed `runtime.lock.coordination.sqlite`, never delete it to compete for recovery.
- Independent of business DB `DatabaseSync` connection held `BEGIN IMMEDIATE`, through obtaining owner, startup reconcile,
  Runtime lifecycle, diagnostic projection updates and final cleanup.`busy_timeout=0`, the competing party made it clear that 409 will not wait indefinitely.
- OS/SQLite releases transaction after process crash closes connection. Owner takeover cannot be implemented with read-check-unlink competition.
  This is a legitimate collaborating process mutual exclusion and does not promise isolation from any uncontrolled program with the same UID/Full Access.
- Each Supervisor is an independent owner. The PID/port is a diagnostic field only and does not authorize the second instance to share the lease.
- `runtime.lock` Reduced to diagnostic projection; only the owner still holding the original connection can write and clean up.
  Reading an old projection that is still active is not forcibly overwritten by a missing sidecar lease; only ESRCH indicates exit, EPERM/unknown cannot be considered dead.
- The old owner release must release SQLite after metadata cleaning is completed. Repeated releases will not affect subsequent owners.
  If the startup without RuntimeInstance fails, you must clean up your own probe and connection, and you cannot clean up other people's projections.
- When metadata is deleted or ownership verification fails, the original SQLite write transaction and owner object are retained without ROLLBACK/close;
  The Supervisor has retired and is not allowed to continue execution, but the same object releaseAll can retry its own accurate projection cleanup.
  After a complete release, no subsequent projections are read or deleted.
- Reconcile can only be executed after the owner is actually obtained; failure will not permanently cache the reconciled status.
  It does not relax per-Attempt source fence or stand-alone tool stop certifications.
- The synchronization beforeRecovery entry of RunStoreRegistry first obtains the original Supervisor runtime, and then executes the two Store
  recovery and initialized callbacks; production assembly is forced to wire regardless of default or factory injection. Inject factory
  It does not obtain original Office custody, nor does it promise to restrict any side effects of the uncontrolled factory itself.

## Modules and error lifecycle

Add new small `runtime/workspace-runtime-owner.ts` Supervisor only manages the lease/diagnostic files and the application life cycle.
If any phase of acquire, publish, reconcile, release fails, the original error and cleanup error will be retained.
Do not write residual unknowns as success; only clear the projections owned by the object and do not delete the sidecar.
New source code is added to the Desktop frozen input list and reviewed by subsequent reviewers, and Office approved is not reused.

The ownership admission of the Store is not cached, and any of the two synchronized recovery or initialized callbacks throws an error.
Registry removes the accurate cache and memorized aliases of the Store, and closes the Store; it will be retained if it fails to close again.
The original cause of AggregateError and cleanup error, not cache or false alarm have been recovered. asynchronous initialized
The background task still follows the original life cycle, and the successful synchronization initialization is not regarded as complete.

Moving access forward allows createDaemonServer to reject the same workspace owner with 409 during the construction period without waiting for start.
This does not prove that all other services established during the construction period have been completely rolled back; this time it is guaranteed not to execute the Registry when the owner is not held.
recovery, and close the failed Store. Full constructor resource rollback still needs to be independently verified and does not work without HTTP listen
Alternative timer/connection/other resource evidence. Office identity shutdown error is still not native stage or tools stop proving.

## Verification and pending matters

Isolated with PID, two real processes interleaved with barriers after old read, live owner rejects contender,
GREEN is required for release and subsequent acquire, SIGKILL takeover after own test process, and reconcile failure cleanup.
Added real Registry access, uncached Store close/retry, metadata unlink for default/custom factory
The independent SQLite writer is still BUSY after the failure, the exact retry release, and the old release does not touch the successor must be GREEN.
Continue the original runtime-supervisor / daemon startup cleanup and restore complete files, type checking, and Desktop input testing.
Without operating a real Daemon, there is no real model or HTTP service; there are no new user design decisions here.
