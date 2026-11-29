# Office V2 original Host composition and directory window

This slice establishes a fixed connection from the Core bridge to the original private custody of the Daemon.
Host composition itself does not issue Core-safe receipts and does not change native-only API or production MCP protocol selections.
Fixed actor manifest, default enrollment and original Core close claim wired; standalone certificate/atomic
See the end of the article for the Core contacts of the pair. Fixed release seams to protect the lease have been implemented; production MCP/Tracker wiring and packaged acceptance still need to be completed.
The source portal registration is not a complete implementation of the isolation certificate.

## Fixed sources and retirement

`createOriginalOfficeDirectoryStoreFactory` Only original, unretired Supervisors will be accepted;
It constructs exact by itself `SqliteRunStore`, private channel setup, seal before returning to Store.
Do not accept caller endpoint, provider, Store factory, nor retrofit ordinary injection into Store.

Core captures the actual Store constructor owner. Daemon looks up exact by its own WeakMap
composition, cached NativeRuntime and constructor-captured `#scopes` reader。
serialized scopeRef, same field, Proxy, or public no-op are not authoritative.
The malicious self-built isolated channel of trusted Host JS does not belong to the boundary of this capability; the hidden export itself does not prove the source.

Supervisor private lifecycle enrollment only retains the sealed setup / exact owner verified by Core.
Replaceable callbacks are not accepted.`releaseAll` Shill the original root inactive, and then cancel all enrolled bridges.
Finally turn off native binary identity. Closing exceptions does not preserve core effect admission for bound tickets.
Cache ownership can still be used for original resource cleanup and cannot be used to restore forward admission.

## Window responsibilities

The original read-only chain sharing stage and destination is responsible for two layers:

- `protected-host-office-directory-window.ts`: Complete original FD chain, dev/inode/mode
  Historical closure facts with first identity check, dual-group one-close, and no I/O.
  This module itself does not provide Registry/Run/Core authority.
- Registry constructor private fixed reader: real inventory/source/history/backend
  Validation, window membership, actor domain exclusion and protection lease.
  Replacement of the public inventory/stage method will not affect this reader.

destination is a normal workspace directory, which can be the workspace itself; the 0700 requirement of stage does not apply.
The complete ancestor chains of stage and destination are respectively aligned with the owning Core row, and each holds the original FD;
Sharing pathname does not mean sharing FD, and turning off deduplication by path is not possible.
Directory publication can change size/timestamps, but cannot replace the original dev/inode/mode.
Nor can the inode/mode read later be used to make up for the original identity.
There may also be additions and deletions of irrelevant directories between preparing the snapshot and the first original native fstat; three access points
(Daemon slot ledger, Core observation, Core replay) shared stable directory identity comparison,
Only size/mtime/ctime differences are allowed, the original device/inode/mode/type is still fixed.
The complete identity of the first fstat is retained intact, and subsequent historical copies must be accurate and consistent;
Full before/after authentication of file readback unchanged. This concurrency boundary cannot be circumvented with serial testing.

Both sets of chains are checked for conservative domains of existing and new actors. Compile deny roots with both stage and
destination; new actor admission is denied during binding, unknown, and pending status.
Controlled process boundaries are not extended here: isolation is still not guaranteed for Full Access or other unrestricted UID processes.

## Closing and subsequent settlement

The window is closed first and it is irreversible. `close_entered`, and then try to close both sets of original read-only FDs.
After all close returns `closed_pending`;Any return to unknown permanent `unknown`。
Repeated close does not retry the integer and does not reopen the path; closed/pending history reading does not execute fstat/lstat.

Resource closure does not release protection lease: Registry's stage map retains pending/unknown members.
ordinary `closeStage` The window-bound stage must not be deleted. There is no release API for caller DTO/boolean.
The fixed release seam of the Registry only consumes the opaque permit issued synchronously by the original Runtime after Core settlement.
The production window cannot be closed early by Core returning a DTO or window field.

The destination cleanup of failed binding enters first `cleanup_entered`, refuse to re-enter the normal close stage.
Protected members are retained after cleanup is completed or return to unknown; even if the original stage FD is known to be closed, only enter
`closed_pending`, the lease cannot be released implicitly in the absence of the original invalid-cleanup claim.
Native-only normal shutdown semantics that do not enter Office binding remain unchanged.

Window-bound raw resource closure requires only exact private membership, epoch, bound, and active lifetime.
The run final state, policy revocation, or path substitution will not prevent the original FD cleanup this time; they will still prevent subsequent
Safe proof and protected release, forward authorization cannot be restored through cleanup.

Subsequent connections must be strictly serial: complete child roster ready → Core latch parent/producer admission
→ Original Host readonly FD close, protection lease reserved → Same Core transaction certificate / atomic pair
→ original committed pair read-back → genuine committed claim releases lease.
You cannot close the pending child when it still needs to be launched, and you cannot use native-only graph or JSON receipt to replace claim.

## Current validation scope

The new mechanism test uses the real temporary directory, original read-only FD and SQLite to cover identity changes, shutdown return loss,
foreign FD reuse, public no-op, borrowed scope, root retirement and cleanup exceptions.
Negative example of native conformance using explicit native build manifest and real cached runtime,
Do not consider the inventory bypass of bootstrap fixtures as genuine.

Fixed reader now retains 20 source module exact exports, and default Supervisor enrolls the same list.
Tests for independent cold import, counterfeit/clone, explicit empty/same name fixtures and sticky history only prove
Source and registration contracts do not certify isolation of the original native profile, kernel, or all descendants.

`closeCoreWindow(scope)` / `readCoreWindowClosure(scope)` is constructor-bound primitive
Runtime contact, only the runtime's private bound scope can read its opaque window.
latch before closing, success only arrives `closed_pending`;Read the history of closed FD without re-fstat/reopen,
No forward authorization is run, no closeclaim is issued, Registry lease is released, or Core is settled.
Refuse to close the window before the native session ends; undo/root retirement does not prevent the original resource cleanup.
original Store factory → Core row/ticket → private scope/authority → Registry window
The owning example has entered exclusive testing, along with scope forgery, closing reply-loss/reentry and the revocation path.
It is not running the OOXML/native writer graph and is therefore not evidence of success in the missing catalog product task.

Core safe, production MCP/Tracker, same real OOXML and GUI are still not accepted.
These gaps must be verified when subsequent close-claims, independent certificates, and atomic pairs are connected.
Cannot be replaced by read-only owning tests.

## Implementation contract for Core close claim

The original Core ticket/bound authority enters the closing gate through the original owning journal, first in the same
SQLite snapshot reads raw full descendant roster. The producer itself is a role to be settled and does not press safe
child is verified, but its descendants must still be traversed; independent safe evidence for other required children is missing
Host cannot be blocked or called. Executions that have entered native must also have a full native shutdown/terminal fact.

After ready, first close the new admission/effect of parent/producer and all descendants in the original realm.
Entry, and then call the fixed Host contact. This shutdown is not a no-start and does not change the existing V1 cleanup contract.
The current close claim is the opaque memory capability of the original owning Store, and does not claim to have implemented cross-Store
Durable admission seal; pending child inserted by another connection must be replaced by subsequent atomic certificate /
The pair's raw roster reread is rejected and cannot be released based on the old roster or the fact that there is only a local latch safe.

The three synchronized void contacts of the fixed composition are `assertBinding`、`closeBoundWindow`、
`assertClosedBoundWindow`. They only consume private custody and owning Core execution; no
caller closure DTO, FD integer, callback injection or success boolean.
Runtime's constructor-private reader verifies exact bound scope/window and reserved protection
lease, current source/policy/owner/backend/domain, and original closed/returned slot.
The pending check does not fstat/reopen the original window; the domain check and epoch tail check do not rely on public replaceable methods.

The resource phase is separate from the certification qualification:`proofAdmissionClosed` In undo/cancel/native result unknown/true
Permanently shut down after source or protection verification fails. cleanup can make the resource closed_pending, but unable
Reopen a revoked certificate; closed retirement or invalidation must also reject the claim after the endpoint returns.
Already originally closed_The pending window can be verified and claimed at one time without re-physical close; it is truly unknown
close does not repair or retry FD. The outer COMMIT return is unknown and the Host known shutdown fact is retained separately,
Reconciliation can only verify the original claim and cannot re-close the window or execute the native graph.

This contract has connected the original Core/Daemon link, and has owning-window and failure regression; this is not
Core-safe receipt, certificate, lease release or packaged product acceptance. Subsequent independent certificate
and atomic pairs must still be fully implemented and cannot be replaced by this claim. Synchronous reentrancy after native/source reading
Registry, original identity lifetime, runtime snapshot and factory must be re-verified;
The native calling exception of inspect also permanently closes the certification qualification, and restoring the source cannot revive the old certification.

## Next point of origin list

Docker's default backend detection is unique through the source module `DOCKER_PROBE_ACTOR_ENTRY` into the captured
`execFileAsync`, keep the original argv, timeout, output budget and result format. Private one-time records in front of the gate
After consumption, the producer then deletes the record; the caller argv, clone or flags cannot issue the original record.
Real gate refusal retains the original Error and does not reduce it to ordinary Docker readiness diagnostic; real detection
Ordinary failures of the process still use the original diagnostics. injected `commandRunner` Does not get default source identity.

Fixed import’s 20 exact exports being cache frozen when the reader reads them for the first time to avoid native/staging
Initialization loop; original Supervisor startup uses the same manifest, explicit custom/empty lists are not automatically upgraded.
The two Core bridges reuse singletons with guard installed and cannot be rebuilt on every read or Supervisor construction.
The sticky history of previously unbound native entries is not cleared by full list, re-registration or root retirement.

## Source domains and historical contracts for multiple registries

The default full enrollment causes the same source wrapper to be attached to multiple Supervisor Registries.
The actor still belongs only to its own private Registry; other registries do not get its Run/source, launch or
Security settlement authority cannot directly regard foreign actors as themselves. `#actors` members to verify.

The original native entry must first obtain the original launcher domain of the current actor from the fixed private reader.
Perform read-only preflight on all attached registries: identity/backend, limited roots budget, each
Exclusion of active stage/destination and pending/unknown lifetime.
Entry facts are propagated after all preflight permissions; any post-registry rejection cannot pollute the previous registry.
The one-shot launch record of the real source is consumed and verified for exact actor/prepared binding before preflight;
Error prepared cannot be submitted to the owner domain first and then rejected by the physical producer.

The global source history and each Registry domain retain private epochs respectively. Store/original FS synchronization
Re-entry If a new domain is submitted during preflight, the outer old snapshot will be rejected before entry; if it occurs during commit preview,
Registry epoch verification before writing retains the inner new domain, and partial fan-out failures permanently close the coverage.
You cannot just protect the global aggregate and allow a registry's old domain to overwrite the newer permission history.

The source keeps a limited aggregate of backend/staticReadRoots, rather than a permanent set of tokens per command.
Post-binding Registry inherits the actual entered aggregate domain or sticky unknown; cannot be passed
New Supervisor or weak reference GC clears the source history of the entire process.
unknown domain only allows ordinary execution when there are no protected members, and then closes future Office admission;
It must be rejected when there is an active/pending/unknown member, and the actor cannot be given additional startup permissions.

Independent native scenarios use independent processes to avoid intentionally unknown-history scenarios contaminating other use cases;
However, true cross-registry attribution and history testing must be completed in the same process, and regression cannot be masked by process isolation.
This contract does not extend the isolation commitments of Full Access/other programs with the same UID, nor does it provide Core-safe.

Exclusive cross-registry regression using multiple default supervisors of the same process inside each scene with real
Seatbelt launcher, covering two construction orders, post-binding, error prepared, two-phase reentrancy and sticky
unknown. Isolate source lifetime between scenarios, do not reset product internal history, and do not replace security gates.

## Independent certificate and Core settlement contract of the original pair

This paragraph describes the Core settlement contact point and does not represent the production MCP, real OOXML or packaged acceptance.
`settleHostOfficeLocalDirectoryExecutionV2(originalTicket)` Only consume V2 privately stored in the original Store
ticket, binding authority and original close claim; the V1 settlement portal must not use this ticket.
prepared, terminal, full effect/observation set, native replay and raw full descendant
The roster is all in the same `BEGIN IMMEDIATE` Revalidation in write transactions does not inherit the roster cache at shutdown.

The independent append-only certificate table retains the original prepared request/policy digest, execution/source,
Original parent/producer domain identity, terminal/effect set, full roster digest, replay and first
settledAt. What is saved here is the original archive summary, and does not claim that Core has independently restored or verified the original MCP input; real request
The correspondence with prepared is still the responsibility of the subsequent fixed production route. Live owner/source/policy for first settlement
Currentness must be verified by the original closing window reader and owning gate.

The constructor-private SQLite issuance latch only allows writing of the exact certificate that has been verified this time.
Bare SQL INSERT, UPDATE, DELETE, OR REPLACE do not constitute the release entrance; the other connection can only read history,
The original memory ticket cannot be claimed. It is not an isolation measure against unrestricted programs with the same UID or malicious trusted Host JS.

Certificate insertion, producer safe and parent safe must be committed with the same transaction. producer first becomes
candidate, parent then becomes candidate, and finally the two roles can be submitted after independent re-examination; if any step fails, it will be rolled back.
Cannot expose half-safe or treat callback return value as fact. Generic safe reads are dispatched to independent
certificate verifier, and continue to recursively verify required children; cannot return to V1 receipt verification.

The original settlement time and exact first certificate intent are retained across rollback/COMMIT packet loss. real rollback
Only the same intention is allowed to be retried later; when the COMMIT is successful but the return packet is lost, the original ticket is only claimed through private SQL readback
For the same certificate/dual safe pair, the current qualifications of the Host will not be re-required, FD will not be closed, and native will not be executed.
Half-safe, corrupted evidence or different intent must be rejected, and the caller DTO cannot be used after a mistake.

After the transaction returns, the constructor-private reader re-verifies the original pair with the committed snapshot before mint is empty and frozen.
`HostOfficeLocalDirectoryCommittedPairV2` handle. Internal fixed subpath provided
`readOriginalOfficeDirectoryCommittedPairV2` and `assertOriginalOfficeDirectoryCommittedPairV2`：
They verify exact Store, opaque handle, same original close claim and execution/source/pair identities,
Read the private database directly without calling the public Store getter, Host or original window FD.
Returned deep-frozen `{parent, producer}` It is a de facto DTO, not another authorized capability; clone, foreign
Store/claim, same fields, or reopening the connection cannot reconstruct the original grant.

Fixed for use by lease consumers `assertOriginalOfficeDirectoryCommittedPairAuthorityV2` additional
Compare the object identity of the original Core authority. The private authority of the grant can only be obtained from the original close of the original ticket.
The history is exported and cannot be registered by the caller; the same bridge, new authority or the same field window do not match.
This matcher still only reads the Core committed history and does not call Host/current/FD; the Daemon must start again from the fixed
The composition private map finds the corresponding same runtimeCustody. This step cannot be omitted.

Daemon verifies the continuous closed proof of the first release along with the original Runtime custody, and then only releases the Registry
exact original lease. Core committed handle itself cannot directly delete the Registry member, nor can
Turn off Tracker barriers. Retry after release only checks the private history and Core of the same member/handle/claim
committed fact; deleted members must not be disguised as still holding the original window. Tracker's V2 proof is still to be wired,
Must come from a fixed readback and cannot be made from replaceable public getters, native-only flags, or tool text.

## Synchronous release of original lease is idempotent with history

The fixed entrance is `releaseOriginalOfficeDirectoryLeaseV2(originalAuthority, committedGrant, closeClaim)`。
composition privately stores authority → exact Store/runtime/runtimeCustody in the original authority mint;
The lookup **Do not export**. Exposing raw runtimeCustody will cause the caller to bypass the Core ready/roster gate,
Calls the original closing contact early, thus disallowing exposure of this mapping with a public reader or caller callback.

Runtime first enters the constructor-private release gate and refuses to re-enter synchronously; then it uses Core to fix the matcher core.
same original authority/grant/claim and private execution. First release continues nuclear source closed_pending /
all-returned facts, current source/Supervisor/cache/factory/identity and sticky proof.
If the proof fails, the protection member is retained, and the old proof cannot be reopened by restoring the source.

After passing, only an empty frozen opaque permit is issued in the same synchronization call stack. Registry fixed reader self-examination
window/stage/registration/full execution, consumer compares Runtime private permit, and then does pure
member/epoch/coverage/closed-returned tail check, delete a member exactly and save the same permit private history.
There are no native/current/FD I/O, listener, await, path cleanup, or public no-op methods on the tail.
The original window remains closed_pending history, but old live membership assertions must fail after deletion.

The permit expires in finally. Even if the same object is obtained externally, it cannot be used later or lent to other Registries. actually delete and
When private history is completed but returns are lost, the runtime claims from the fixed Registry history rather than redoing the live proof.
History retries with authority/grant/claim only Core SQL readback + double-layer private history; can be done on Host
Completed after retirement, the original window FD will not be reopened, reopened or checked, forward qualifications will not be restored, and other members will not be released.

Exclusive real-addon fixture uses default 20-source startup, original Store factory, real DOCX bytes,
Raw sync effect gates, raw native packets/resource facts and terminal seal; limited writer helper
It is only used for mechanism acceptance and is not a substitute for evidence of production MCP route, SDK transport or packaged App.
The production adapter's bound close sequence, Tracker local barriers, and full packaged acceptance must still be completed.
