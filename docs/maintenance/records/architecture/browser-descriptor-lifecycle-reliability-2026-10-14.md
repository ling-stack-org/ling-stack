# A01 Browser descriptor life cycle and cross-instance coordination

Status: True isolation of two root causes RED→GREEN with subsequent incremental independent review completed; not Office review approval or packaged GUI acceptance.
The only implementation tree is `ling-e6-continuation/ling-stack`, original RED baseline `360abd58`, the final implementation baseline is the merged `c557de47` Add this group to freeze modifications.
Continuation of packaged acceptance, full independent review and successor A01, without rewriting browser authorization or Native Host agreement.

## goals and boundaries

user level `runtime-v1.json` It can be published successively by legal Daemons in different workspaces.
The successor files cannot be deleted when the old instance is closed; the old port cannot be refreshed and republished after the shutdown is completed.
Legitimate services in different workspaces/ports can still run, they cannot be blocked with workspace singleton locks.
This is inter-user controlled process reliability and does not promise isolation from Full Access or other unrestricted same-user programs.
Does not change descriptor JSON schema, Native Host path, token/version/origin verification or permissions.

## Module responsibilities

| module | sole responsibility |
| --- | --- |
| Browser Host private coordination helper | Stable sidecar's cross-process critical section, asynchronous bounded lock acquisition, accurate errors and connection release |
| runtime-descriptor | Perform generation comparison, real publish/remove, permissions and owned temp cleanup in the same critical section |
| Daemon native-broker | Capture each generation life cycle, start/close/refresh single-flight, closing admission and in-transit drain |
| Daemon stop seam | When the broker cleanup fails, other drains will continue to exist, and finally thrown up accurately, without leaking resources due to new rejected paths. |
| isolation test | Package real owned FS/SQLite/socket and child IPC timing, without adding production fixture API |
| Desktop audit inventory | The new authored helper must be included; freezing and specific user approval are completed separately, and the old approved is not inherited |

## private coordination contract

Using a stable SQLite sidecar bound to the descriptor path, no business tables, no workspace Store coupling.
First create or open the same file exclusively and restrict permissions; cannot truncate, rename, unlink/recreate sidecar.
Directory POSIX 0700, sidecar 0600; Windows uses the existing current-user ACL chain without risking real Windows acceptance.
Each operation is connected independently,`PRAGMA busy_timeout=0`，`BEGIN IMMEDIATE` Enter the FS critical section only after obtaining it.
Only true SQLITE for BEGIN_BUSY（Node `errcode` Main code 5) Asynchronous, bounded retry; synchronous waiting,
Retry IO/corruption errors, replay operations that have produced effects, or return without locking after timeout. Files will not be deleted after timeout.
Do not release the lock after using Promise.race on a started asynchronous FS/ACL; the lock must still be held before settling.
finally releases the connection exactly, retaining the original operation and cleanup errors. SQLite rollback does not undo FS effects.

startup means explicit takeover; refresh means production CAS `expectedGeneration`, reading the existing generation within the lock.
Missing or inconsistent is distinguishable superseded/no-write; bad JSON, permissions, IO, etc. continue to fail, improperly superseded.
remove is read/compare/rm in the same lock. If it is missing or does not belong to the current generation, it will be false. If it fails, it will be thrown.
Only the temp successfully created with wx will be cleared in this operation; EEXIST cannot delete other people's files. Failure after rename may not claim zero effect,
Cleaning up published files must also verify the current generation within the lock or after re-obtaining the lock, and the path cannot be deleted unconditionally.

## Broker and closing contract

The callback captures the lifecycle object/epoch and does not read the subsequent global server/descriptor for old generation cleanup.
close synchronizes the closing mark and stops the timer, rejecting new publish; delete the current generation file after drain has entered start/refresh.
Repeated closes share the completion result; concurrent start does not create two servers; failed startup can still be retried after complete cleanup.
start checks closing after await and cannot continue listen/publish/start timer after closing.
If startup fails to clean up, it must not wait for its own start/close Promise; refresh can avoid self-waiting in the same way.
The TTL candidate only updates the local descriptor if the real release is successful and is still in the current generation.
When replaced by a successor, the old refresh is stopped, the legal server/transport of the old workspace is not closed, and the descriptor is not snatched back.
The real refresh/cleanup failure is retained in the observable error chain; late failure will not clear the subsequent resources, and the shutdown will be successful if the exception is not swallowed.
Daemon stop delays only this broker failure and continues to close the original resource; if subsequent failures occur, both must be retained.

## Behavioral Evidence and Exit Conditions

First retain the trusted RED of the original product: refresh rename before pausing and then close, you can return and revive first; A read(A) and then B
publish(B) accidentally deletes B after releasing A. Both in-process and independent child versions must have real FS/ports, no fake file facts.
GREEN must observe the real B lock contention before releasing A. It cannot wait for B to complete or use timeout to act as a contention while A holds the lock.
Further verification: the same process gives up the event loop; cross-process creation/mutual exclusion/crash releases the same sidecar for the first time; superseded
refresh; start/close/failure callback/repeated close; accurate failure and release of write/rename/ACL/remove/lock errors;
Existing handshake/expiry/generation/startup failure retry and Desktop authored inventory regression.
Each group retains the source code/dist SHA, actual exit, original log, isolation path and child marker, and does not repeat cumulative tests.

First round RED receipt:`output/e6-20260928/a01-browser-descriptor-red-20261014.md`。
The real refresh/close scenario is 1 fail, and the same-process and cross-process generation deletion scenario is 2 fail.
All actual exit 1, zero cancel/skip; not fixture timeout failure. The original log remains unchanged.

True Windows ACLs, exact packaged/source mapping, macOS GUI, and full packaged acceptance are independent of each other and do not depend on this
CONTRACT OR Narrow GREEN autocomplete. There are currently no new user product decisions; all implementation judgments still require behavioral verification and incremental independent review.

## This group has completed verification

Final core five complete file 22/22, Daemon four complete proximity 31/31, BrowserHost forward selection of six cases 6/6,
All zero fail/cancel/skip, actual exit 0; BrowserHost/Daemon direct TS build actual exit 0.
Root Desktop source-only audit input complete regression 304/304, real esbuild two new helper sources and
The source digest matches, and the dist runtime inputs of the nine workspaces are zero. native compiler/codesign
Still an explicit synthetic fixture that does not assume native artifact execution or formal approval.

Author Freeze:`output/e6-20260928/a01-final-implementation-freeze-20261014.md`，
SHA `6ab1390f7ba14c9a168f4e10abf2b99fa2dde646f2d8ec8315d29c8c7187a807`。
Root returns:`output/e6-20260928/a01-root-desktop-validation-20261014.md`。
Final independent review for those who have not implemented:`output/e6-20260928/office-full-content-review-20261010/a01-final-incremental-independent-review-20261014.md`，
SHA `7d2943bc588135a2b16d1f86ddd40ebc31754343f9025a2b309f3015103133f1`，
Judgment `PASS_SCOPED_WITH_LIMITS / approved=false`, no remaining P1/P2 is confirmed within the range.
The independent review binds this contract to supplement the state before SHA `5adf2b6269e450c40da40530403bfaf5441d026465ef3071516fb3547e32c77b`；
This section only supplements the actual test acceptance status and receipt, does not change the above implementation contract, and does not pass the new document bytes as the original independent review input.

Real Node22, Windows ACLs, Office specific user approvals, new macOS packaged GUI and packaged acceptance and other items are still pending;
The master CI remains deactivated and no longer acts as a waiting gate. There are no new unresolved product selections here.
