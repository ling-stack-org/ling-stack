# Office local directory native v2: fixed diagram and wiring contract

Date: 2026-10-05.

Status: **Fact map, pure replay, original Core atomic pair, fixed lease/tracker and consumer wiring have been verified step by step; the Keychain controlled domain and packaged acceptance of the real default startup have not been completed and are not overall security credentials.** See [Tracker/consumer checkpoint](../../maintenance/records/integrations/office-tracker-consumer-checkpoint-2026-10-07.md) for the latest stage boundaries. This article is based on the current Core v1
Read-only check of binary facts / terminal / replay with frozen `native/office-local` protocol 2.
Independent Core v2 types/parsers, migration152, historical storage, Daemon facts/graph, typed runtime,
fixed adapter and the fact that the final state has been dropped. native protocol 2 is not equal to full Core binary protocol v2
Security capabilities; for detailed evidence, see the connection entrance and this round of checkpoint.

**2026-10-06 Actual progress**: fixed adapter and complete fact map replay has been
Connects, but only returns `published_native_only / graph_verified_only / coreSafe:false`.
Added exact initial mkdirat/exclusive-open failure guard for Core43/43, adjacent Core196/196 and
Daemon29/29, real addon adapter12/12 all passed; real nested DOCX/XLSX/PPTX, original
mkdirat EEXIST, cancel/COMMIT/ACK/Projection loss after installation verified. Full original launcher coverage,
live scope, absolute canonical/window, original pair safe settlement, six routes and packaged
The acceptance loop is still not closed, and the success of the product cannot be deduced from the above facts. See evidence
`output/e6-20260928/OFFICE-CREATE-FAILURE-ACCEPTANCE-20261006.md`.

The current native primitive's `scopeBinding=unbound`, `protectedStageVerified=false`,
`coreSafe=false`;Native build evidence is not equal to packaged binary/final app identity. currently controlled
The protection domain of a typed actor has not yet completed full actor coverage and cannot be inferred from a denied actor test.
All controlled entrances have been isolated. Real Full Access / manual external / Other unrestricted actors with the same UID are not included in the isolation commitment; legacy/raw is a transport and does not automatically obtain this exemption.
There is currently no native/Core security release; the missing item in this article's full actor coverage is subsequent bound issuer access
The required gate is not to mark the slices that have not been connected to the product this time as product RED.

This article does not authorize changing native freeze, relaxing old verifier, rewriting history receipt, retrying unknown native
effects, install services, adjust ACLs/permissions, or expose new native APIs directly to untrusted callers.

## 1. Goals and clear unsupported scope

The goal is to establish a complete Core / Host closed loop for the **missing-subtree-no-replace** branch: in real
Create the entire missing directory subtree in the protected private domain, write the complete OOXML, and verify the content with the original FD, once
no-replace installs to the original existing destination parent, and finally checks publication visibility, all
The original resource closure and the original journal pair.

The first fixed image only supports:

- A complete new OOXML file with output greater than 0 and no larger than 50 MiB.
- The target is absent, and there is at least one missing directory level in the target parent path.
- The first missing component under the existing destination parent is installed as a whole.
- No overwriting, no merge, no copy, no normal rename fallback.

Example: `existing` in `workspace/existing/new-a/new-b/report.docx` already exists, `new-a` is missing first,
Then the destination parent is `existing`, the installation name is `new-a`, and the private domain subtree contains
`new-b/report.docx`. The actual staging top basename can be different than canonical's `new-a`.

The following are independent branches and are not incidentally supported by this diagram:

- Only one leaf file is added under existing parent.
- overwrite, edit, recovery/backup.
- Any directory tree, any effect sequence, cross-device copy or merge.
- Same-UID isolation of Full Access actors.

This branch cannot be selected with just `input.state === "absent"`. native `installTree` is currently installed
created-directory root, not a new leaf file under existing parent. existing-parent of old v1
Chain and history verification should be kept independently; genuine nested examples should not be changed to expected blocked to claim support for completion.

## 2. Verified v1 blocking points

The following paths are all relative to the repository root directory. The line number is used to locate the baseline for this verification. The function name should prevail in the future.

| File/Function | Current constraints | v2 changes that cannot be omitted |
| --- | --- | --- |
| `packages/core/src/host-office-local-types.ts` | schema1 / `ling-office-local-binary-v1`; mkdir none resource lifetime; NativeResult none success/errno | Standalone v2 discriminated types, not cast v1 |
| `storage/sqlite/host-office-local-records.ts:120` / `validateOfficeLocalEffect` | exact effect keys; resource effects are only temporary/recovery | capture, directory creator, original read, tree install, batch close dedicated validator |
| `storage/sqlite/host-office-local-observations.ts:66` / `validateOfficeLocalObservationPayload` | observedAt of first original fstat after outer native returnedAt | Adopt real native internal monotonic window without returning Date() fake first fstat time |
| `storage/sqlite/host-office-local-terminal-payload.ts:70` / `validateOfficeLocalTerminalPayload` | Explicitly deny directory resource | Full roster including two ancestor chains, stage/destination parents, created directories/files |
| `storage/sqlite/host-office-local-terminal-records.ts` / `validateOfficeLocalTerminalSeal` | open/close effect bound to v1 file/member roster | Accurate callRef and set check of each real syscall inside batch capture/close |
| `storage/sqlite/host-office-local-replay.ts:47` / `assertWriterMembers` | Fixed tmp→link/rename→unlink diagram; initial-absent directory rejected | Independent directory/install replay, not relaxed v1 diagram |
| `storage/sqlite/host-office-local-replay-resources.ts:56` / `OfficeReplayResources` | effect inode blanket uniqueness; read uses path-reopen member_read roster | to distinguish logical slot / physical lifetime / node; legal duplication of existing ancestor inode; same-original-FD read diagram |
| `storage/sqlite/host-office-local-migration.ts` / terminal migration | SQL CHECK only schema1/protocol-v1 | New version append-only storage and dispatcher, cannot only expand TS union |
| `packages/daemon/src/features/office-documents/office-local-writer.ts:259` / `nativeResult` | Any normal return is converted to a simple v1 result | It cannot be reused; native normal return may also have success=false |

The `storage/sqlite/` paths in the table are all located under `packages/core/src/`.

## 3. Minimum fixed graph

Each native API invocation is executed in a real synchronous Core effect gate. Once inside the API
Multiple syscalls are the **internal call batch** of the effect, not multiple independent admissions spelled out afterwards.

| Sequence | Core Diagram Phases | Actual facts/status that must be preserved |
| --- | --- | --- |
| 0 | Original pair/source/permission/scope admission | Original tracker/store/reservation/ticket/factory and real protection scope; close the binding before native entry for the first time |
| 1 | capture parents | `openSession`'s stage and destination two complete root→parent open/openat/fstat chains; each acquired lifetime |
| 2 | create missing directories | Once per layer mkdirat→openat→first original fstat; parent lifetime, basename, creator effect/callRef |
| 3 | create final file | O_RDWR/O_CREAT/O_EXCL/O_NOFOLLOW/O_CLOEXEC open and first fstat of original parent FD; initial size=0 |
| 4 | bounded write | The original FD's continuous offset, request amount, actual return amount, limited attempts; cumulative output.sizeBytes |
| 5 | file fsync | actual fsync of original file lifetime return 0 |
| 6 | original FD readback | 50 MiB upper limit, budget exactly expected+1, actual EOF, before/after full identity and Host this time bytes hash |
| 7 | original file close | single explicit close return 0; tombstone before close entry; no integer retry |
| 8 | bottom-up directory fsync | All created directories retained during fsync and install after the last modification |
| 9 | install once | original stage parent / source basename → original destination parent / first missing name; once RENAME_EXCL |
| 10 | parent durability | post-install fsync actual return of original stage parent and destination parent 0 |
| 11 | canonical visibility | Sufficient evidence for section 6 below, cannot be replaced by pre-install read |
| 12 | explicit close batch | Complete, accurate, actual closure of all original acquired lifetimes; unknown state retention blocker |
| 13 | terminal / pair settlement | complete immutable terminal, original live pair atomic settlement, independent public history verification |

The image does not include link/unlink/rmdir/path cleanup. The failure graph is only allowed to retain real failure/partial facts and release them
still-retained resources of the same original session. unknown, cap not obtained, residual or missing original return fact
Execution or safety determination cannot be resumed via reopen/path observation.

`openSession` and `closeSession` currently native `operationId` is empty and contains multiple syscalls.
The adapter must use the original invocation envelope to bind the entire return batch to the Core effect; it cannot
Wrapping the batch close into a v1 file close cannot pretend that each internal call passes through the Core gate independently.

## 4. v2 data and resource contract

### 4.1 Prepared: Logical diagram is not a resource permission

Suggested new protocol constant `ling-office-local-binary-v2`, schemaVersion=2, fixed graph discriminator
For example `missing_subtree_no_replace_v1`. These names are proposed contracts, not existing APIs.

Prepared is at least fixed:

- original source five-tuple, executionId, parentOperationId, producerOperationId, toolCallId.
- workspace / The historical identity of the destination chain already exists. If the history cannot be verified, check today's disk again.
- tool/format, requestDigest, policyDigest, output bytesSha256/sizeBytes.
- existing destination parent, first missing component, canonical directory/file member chain.
- Explicit correspondence of actual stage root / top basename / relative creator chain with canonical path.
- A scope reference bound by the original scope release path of the real Host; only digest/serialized payload does not grant live authority.

Target directory members separate from namespace / ancestor resources: ancestors may be in workspace
In addition, v1's "all members are inside workspace" constraint cannot be shoehorned in.

### 4.2 Logical slot, native lifetime and callRef are separated into three layers

The real native lifetime ID is known after capture/create returns. therefore:

1. prepared expresses logic diagrams using a predetermined `resourceSlotId`.
2. actual observation records actual `nativeLifetimeId` with acquisition callRef.
3. adapter private WeakMap binds slot→original opaque cap; subsequent effects accurately reference the obtained slot/lifetime.

The caller cannot specify native nonce/lifetime to obtain resources, and cannot obtain resources from sealed roster or matching.
inode, numeric FD, structure clone or persisted row restore cap.

Each resource records at least: kind, basename, parent lifetime, slot, native lifetime,
acquisition effect/callRef, first original identity/window, status and corresponding original explicit close.
Status retained `not_acquired | retained | closed | unknown`. real fstat EBADF caused by unknown
Must be expressed separately from close-entered unknown, and cannot create a close effect for it that has not occurred.

Two ancestor chains may legally hold the same existing inode with different lifetimes, such as each opening `/`.
Duplicate lifetime / duplicate acquisition callRef must be rejected, but the same inode cannot be blanket rejected.
Ownership check for newly created nodes is different from existing ancestor alias; same before and after installation
Changes in the logical location of a created node are not new lifetimes either.

### 4.3 Native invocation and syscall facts

The outer Host invocation saves wall-clock called/returned/completed and the original Core effect/source
Binding; internally each call saves effectId, ordinal, native lifetime, parent lifetime, syscall,
actual return state/value, success, errno, native monotonic window, and I/O offset/request.

- outer `nativeOutcome=returned` does not represent aggregate success.
- call success only means that syscall returns non-negatively. For example, write return 0 does not prove progress; fstat return 0
  It is also possible that a subsequent size/node mismatch occurs and aggregate packet still fails.
- Limited EINTR/short-I/O call traces are allowed, but the accumulated bytes, offset, budget and final result must be consistent.
- Failure errno of fstat/fsync/close/install shall not be erased or converted to success.
- `fsyncReturned`, `closed` snapshot must match the specific original trace and cannot be granted security alone.
- Result.calls for non-read APIs currently do not have the full retrievable history in the Session. marshalling
  When the original trace is missing after an exception, only unknown can be expressed, and facts cannot be returned from phase/synced.

native monotonic is not epoch. v2 must verify the internal order and bind the entire batch to the actual Host
invocation; cannot convert a monotonic number into a fictional wall-clock, nor can it be returned after using the N-API
The Date() acts as a viewing window for the first fstat that has already occurred.

### 4.4 Content proof of Readback

It must be the same still-retained original created-file FD, which occurs after file fsync and before the original close.
expected≤50 MiB, budget=expected+1; there is a real one-byte EOF probe after the continuous bounded pread
And returns 0, before/after full identity is equal, the node still matches acquired initial dev/inode/type.

The Host calculates the hash of the actual returned Buffer and binds the hash/bytes count to the original read effect,
expected output, native session/lifetime, full call roster. Caller digest self-certification is not accepted.
read snapshot does not cache/resend the payload, restore the original ticket or redo read/write.

file must have an actual explicit close return 0 to enter install. EBADF/unknown tombstone
Retained as a blocker, does not pretend to be a successful close; destruction is never an explicit close proof.

## 5. Host protection and original authority

The adapter should hold an irreplaceable private frame: original tracker/store/reservation/Office ticket,
original source/pair, original registered factory, owned permission authority/signal, true
protected scope, original native session/caps. Only non-authorized historical facts are available externally.

Each time the actual synchronization callback of forward is rechecked, current source/fencing, owner,
permission, signal, factory and protection scope. cleanup only releases the original retained data of the same original session
Resources, do not use the current successor source, reopened store or the same field borrowing rights.

Protection must cover the stage root, each renameable ancestor, inherited FD/IPC/debug, etc. that affect the namespace
boundary, and continues to cover all native creation, native node observation and installation windows that depend on it. 0700, nonce,
Neither opaque cap, one-time fstat, nor manifest hash can replace kernel isolation.

The currently controlled typed actor coverage has not closed the loop. Host must be given based on the actual issued/registered execution entry
coverage roster and evidence, itemizing those entries and their inheritance/subprocess paths; cannot start from a sample actor
or a helper to successfully infer the universe. This article does not speculate that the specific entrance has been opened that has not yet been verified.

### 5.1 Verified all-actor coverage seams

- `packages/daemon/src/runtime/sandbox/platform-native.ts`
  `buildMacosSandboxProfile` currently allows file-write of `/tmp` and `/private/tmp`; cannot
  This old generic profile is equivalent to the Host staging exclusion policy.
- The readiness of the same file uses the configuration `policyVerified === true`, which is not what the original issuer observed.
  Kernel stage protection fact; this configuration field cannot be lent to v2 `protectedStageVerified`.
- `packages/daemon/src/features/runs/orchestrator.ts`
  `maybePreparePlatformNativeSandboxBinding` checks capability/readiness and returns to runner
  profile/manifest/sessionRef. This return by itself does not prove that every actual execution entry of the runner has adopted protection.
- The current sandbox retrieval for `packages/runner-pi/src` only falls at the binding type of `types.ts`; it cannot be used by
  A runner label, capability, or type exists to declare that the Office stage's actual actor override is turned on.
- The current `ProtectedHostStageRegistry` wiring is at fixed typed
  `NativeRestrictedCommandRuntime`;This is not a proof of coverage for all Ling controlled execution domains.

The future bound issuer must be held by the Supervisor and have a true coverage relationship with the original issuer for all related controlled actors.
evidence, or fail closed for uncovered/unknown actors. Stage registration is successful, old config policyVerified,
The success of the runner label and a typed helper is not enough to skip this gate. Must be checked before expanding actual wiring
Whether all related actors can write to the stage or rename ancestors, and whether inherited resources/child processes inherit the same protection.

True Full Access / manual external / Other unrestricted actors with the same UID are always explicitly excluded; for normal controlled sessions
The legacy/raw transport is still a controlled entry and cannot be used to replace persistent Full Access authorization.
MUST NOT be represented in the UI, documentation, or receipts as isolating unrestricted processes. The scope evidence must be bound to the actual backend/policy, original issue object,
The role window, stage namespace and final native/app identity do not accept caller `verified:true`.

## 6. Publication canonical Visibility is the threshold of independence

Currently, the original FD readback only proves the contents of the original created inode before close/install. original directory
fstat only proves that the node is held, not that the node is still in the logical canonical workspace path.
Similarly, `installationEntered` is the original entry latch, not success or Host ACK.

Canonical proof must have one of the sufficient facts:

- The post-install read-only canonical chain/entry observation of the original destination-parent-relative,
  Check the installed directory chain with the final file original node, and provide the required complete final read/identity
  window. New observations are for validation only and do not provide creator adoption, replay or cleanup authority.
- The actual continuous protection of the destination entry, all renameable ancestors, and the window required for the content is proven to be in the original parent
  The successful result of kernel RENAME_EXCL continues to correspond to the canonical namespace; it must have a real scope
  issuance/coverage/window evidence, not the boolean filled in by the adapter.

Only the protected stage does not satisfy the second form; only the original FD identity is the same, the digest is the same or the current canonical
Nor is it satisfied that the file "looks correct". Implementations MUST explicitly provide complete factual and counterexample testing in the form used; this
Core must not upgrade pre-install read to terminal canonical success when not yet implemented/released.

The envelope of once install must be fixed source parent/lifetime/basename, destination
parent/lifetime/name, RENAME_EXCL flags and actual callRef. Current native install trace
Instead of outputting the complete destination/name tuple separately, the adapter must record from the original private invocation frame
Its real parameter binding cannot be guessed from the logical target path afterwards.

## 7. Native outcome and Host ACK layering

| Situation | Preserved Truth | Allowed / Disallowed |
| --- | --- | --- |
| Normal packet, success=false | The actual failure, errno, and partial facts returned by native | callback returns normally and retains the facts, then stops forwarding and closes the original retained resource; it cannot default to success or change to native threw |
| SQL COMMIT ACK is lost after native returns | The original physical result is not overwritten, and the Host is unconfirmed | The original ticket performs persistence reconciliation within the permission range for the same artifact/claim; redoing syscall is prohibited |
| syscall/N-API reply exception, complete return unknown | Really enter the latch and remaining facts; missing items remain unknown | Do not rebuild successfully from inspect phase/synced; do not restore session/cap from nonce/path |
| close has been entered, the return failed or unknown | original slot unknown/-1, the integer is no longer used | foreign FD that does not retry/check/adopt and later reuses the integer |
| terminal/settlement ACK unknown | immutable published/native facts and original retained intent | Do not change published to failed to cover up ACK; do not create a new terminal or replace claim |

Original Core `uncertainLaunch`, tracker unknown-outcome prohibits upgrade and double role atomic settlement
The rules should remain. Reading persisted rows does not mean that unknown launches can be cleared or execution rights can be regained.
The reconciliation of the same settlement intent of the original pair is not equal to the syscall retry.

no-start is not inferred from failed manifest, empty effects, success=false or no logs. min v2
The figure shows capture as the real gated stage; after capture actually enters, you cannot press "No file written" to pretend that it is not started.
If you need an independent closure/no-start branch after readonly-capture, it should be completely defined separately and cannot be borrowed.
v1 member_read receipt or ignore ancestor resources.

## 8. Versioned storage and minimal module routing

It is recommended to add v2 append-only execution/effect/terminal tables and retain migration148/149
v1 table, CHECK and historical semantics. Unify reader dispatch based on actual schema/protocol; execution ID
Cross-version collisions must be rejected, and the original pair must not be bound again in another version. Only adding union does not solve SQL
Issues with constraints, FK, immutable triggers, domain identity and history readers.

Proposed module boundaries:

1. **Core types**: Added `packages/core/src/host-office-local-directory-v2-types.ts`,
   Define prepared graph, slot/lifetime/call, scope, visibility, native and terminal unions.
   `index.ts`, `run-types.ts`, `storage/sqlite-run-store.ts` only add thin interface/forwarding.
2. **Core persistence/validation**: Added v2 migration, records, observations, terminal
   module, the exact keys are bound to the original source/effect/immutable seal; the terminal re-compares the complete effects,
   Internal calls are compared to all resource sets, not just count.
3. **Core replay**: Added independent `verifyOfficeLocalDirectoryReplayV2` and resource state machine;
   `host-office-local-journal-evidence.ts` of `verifyHostOfficeReceipt` is dispatched by protocol.
   Original v1 `verifyOfficeLocalReplay` and `OfficeReplayResources` were not extended to arbitrary graph executors.
4. **Core original gate**: original owner/pair/atomic fan-in of `HostOfficeLocalJournalGate`
   The mechanism can be reused, but the type, reader, domain digest, table query and version routing must be accurately upgraded.
5. **Daemon adapter**: Added `office-local-native-adapter.ts`, responsible for private frames/caps,
   Fixed API calls, instant raw packet latch, checked type conversion, failure stop and original cleanup.
6. **Daemon preparation/terminal**: `office-local-authority.ts` Add explicit v2 preparation
   Branched and independent terminal assembler; does not change old v1 member semantics or reuse `nativeResult()`.
7. **Tracker**: `attempt-host-operation-tracker.ts` Add typed v2 routing, use the original source/
   owner/pair and synchronization gate, do not expose replaceable caller callback to bypass the fixed adapter.

The size in the original identity is number, and the size/nanosecond in native2 is decimal string. v2 parser must be accurate
Verify range and conversion; cannot mute Number large integer, delete mode/type or forge time. Large file/illegal identity
And packets that do not conform to the fixed graph will fail, and the compilation will pass without relying on cast.

## 9. Implementation sequence and each step of exit gate

### A. Complete the original Host scope / actor coverage

First close the actual source/factory/scope issuance and controlled actor matrix, and list the Full Access exclusion boundaries.
exit: original live object binding, revocation/stale source, namespace ancestor changes and escape boundaries are actual
Evidence; Supervisor holds all related controlled actor coverage relationships, or fails closed for uncovered/unknown actors;
Typed actor coverage is no longer inferred from local examples, policyVerified configuration, or runner labels. unfinished
Native is still unbound primitive, and Core is not issued for safe release.

### B. Define v2 schema and append-only persistence

First implement the above fixed prepared map, slot/lifetime/call-batch, independent clock domain, return/ACK
unions and version dispatch, and then implement storage validator.
exit: illegal/extra fields, cross-version ID/original pair reuse, wrong source/effect/hash, missing/extra call/resource
Rejected; the original v1 historical verifier, old receipt and migration data have not been modified.

### C. Connect to the dedicated fixed adapter and only issue facts first.

Call native2 in the original synchronization gate, retain the relationship between raw packet and actual cap, and do not use the v1 writer path to read and write.
exit: normal-return-false, first-fstat-before-NAPI-return, batchcapture/batchclose,
marshalling/COMMIT unknown, cancel/revocation and the original resource closure can be expressed accurately; they cannot be reissued.

### D. Implement fixed directory/install replay

Consume the real facts slot by slot, verify creator chain, bounded write/read, explicitclose, directory and
parent fsync, no-replace provenance.
exit: complete missing-subtree positive example passed; wrong parent/name/order/identity, EEXIST/EXDEV/ENOTSUP,
Safe cannot be earned if ancestor/close, unknown, fake cap/packet is missing; there is no fallback or pathcleanup.

### E. Supplement publication canonical proof and original terminal/pair

Implement the full proof and true protection window of Section 6; the terminal consumes the complete original roster. Then settle through the original pair atoms,
Public getter independent reverify. Raw native success or terminal text may not be used instead of safe receipt.
exit: stage-only protection cannot pass canonical final state; leaf/ancestor ABA, protected-window gap,
lostACK, extra/unsettled children and unknown cannot be hidden; the original pair is the same as the intent persistence reconcile
Do not redo native effects.

### F. Packaged runtime and complete product acceptance

Finally, connect the explicit build-time native resources, final app/binary identity, target arch and Electron N-API.
No runtime compilation for the first time. Verify that the complete product nested write corresponds to the actual controlled actor, retaining fresh input/output evidence.
exit: real packaged capabilities, protection scope, Core graph and product routing are the same implementation; local primitive
Tests, native Node builds, or unsigned output cannot replace this threshold.

## 10. Counterexamples and final verdict that must be retained

The contract test covers at least: returned success=false and errno; missing/extra ancestor/open/fsync/close;
Legally different lifetime from existing inode; pseudo slot/cap/source/pair; read budget and real EOF;
protected-window gap; install wrongparent/name; EEXIST and other failures have no fallback; the original read is not equal to
canonical final; lostACK does not resend syscall; unknown cannot be safe; v1 history and genuine nested positive example
Intents are not overridden. The specific fresh results are recorded by each implementation slice, and this article does not declare in advance that these tests have passed.

The final completion conditions are: controlled actor scope and original Host authority → v2 historical facts → fixedgraph → canonical
visibility → all original closures → original pair settlement → packaged product capabilities are completely closed.

The current unfinished implementation prerequisites are: real Host coverage/window, publication absolute canonical
Proof, original pair safe settlement, production wiring and packaged runtime. v2 storage is already bound to clock/call
Independently directed evidence, no longer list them as unrealized repeatedly. The remaining premises are not omissible taste options; if any one is postponed, the branch must be maintained
If the product is not safe, no completion statement will be issued. This article does not require adding a new user decision gate, nor does it grant permissions beyond established boundaries.
