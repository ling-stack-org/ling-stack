# Office local synchronous syscall primitive (macOS)

This is the native primitive of the dedicated N-API v8 addon (native protocol 2), not the complete Office native runtime.
It does not issue a sandbox manifest, accept a caller-supplied digest/boolean as protection evidence,
perform Core admission, or generate a Core receipt or Host COMMIT acknowledgment.
All snapshots are fixed to `scopeBinding: "unbound"`, `protectedStageVerified: false`,
`coreSafe: false`, and `packaged: false`. **Calling this addon alone cannot establish a creator-safe or product-safe determination.**

## Boundaries and Modules

- `src/runtime.{h,cc}`: only synchronous macOS syscalls, original FD/resource lifetimes, and once state.
- `src/publication.cc`: destination-parent-relative read-only observation of the original installation roster.
- `src/runtime-internal.h`: shared internal syscall/ledger helpers. Raw FDs are not exported.
- `src/addon.cc`: N-API argument validation, opaque live caps, and native-returned historical facts.
- `scripts/build.mjs`: explicit build-time clang compilation. Downloads, installation, and first runtime compilation are forbidden.
- `tests/`: real FD/filesystem/Seatbelt actor tests and original-input fingerprints. No other project modules are built.

The Session retains the staging parent and existing destination parent as-is, and captures every ancestor FD component by component with
`O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC`. Each directory in a new private tree retains its original FD with `openat` after a successful `mkdirat`. Files use the original parent FD with
`O_RDWR|O_CREAT|O_EXCL|O_NOFOLLOW|O_CLOEXEC`. Subsequent write/read/fsync/close operations affect only the original FD.
After every file has been fsynced and explicitly closed, and every created directory has been fsynced while still retained,
one `renameatx_np(..., RENAME_EXCL)` installs the complete missing subtree. EEXIST, EXDEV,
ENOTSUP, and every other errno fail closed. There is no overwrite, merge, copy, or ordinary rename fallback.
After installation, new creation/write is forbidden. Original-parent fsync, original-handle observation, and explicit close remain allowed.
The primitive does not perform link/unlink/recursive cleanup. Complete files are built directly in the private domain, so temporary leaf publication is unnecessary.

Opaque session/resource objects use an N-API type tag plus native wrapping. Serialization/clone
produces only objects without live authority. Foreign sessions, already-closed original resources, and duplicate operationIds
are all rejected. `operationId` is only a native once label. **It is not an original Core ticket or authorization credential.**
The product adapter must call concrete functions inside the actual synchronous Core effect gate. It cannot use this string
to reconstruct the original source, ticket, or cap. Cancellation only stops new forward effects and cannot rewrite executed facts.

Every original close first tombstones the FD as `-1` / unknown, then calls `close` once. Even when
errno=EINTR/EBADF, that integer is not checked or retried. Each other original resource is closed once.
Explicit `closeSession` reports only the actual close return value. An unknown lifetime remains unknown.
Destruction only makes a best-effort abandonment of FDs still held. It does not emit or fabricate explicit-close proof. Failed remnants are not cleaned up by path.
Resource records and syscall-return slots are allocated before entering the syscall. After a successful return, non-throwing scalar assignments
bind the original FD, return value, and errno. An exception while assembling a Native/C++ or N-API return leaves a failure latch.
An unknown return is not treated as an effect that can be retried. A closed state does not revert to building because of return assembly or a duplicate call.

## Preconditions Required but Not Bound by This Primitive

`mkdirat → openat → fstat` **can be used for creator proof only inside a genuinely controlled Host staging namespace**.
An ordinary same-UID actor can swap in a foreign staging inode. The addon's
opaque cap, random nonce, 0700 mode, and original fstat cannot compensate for missing kernel isolation.
In particular, the install source basename remains name-based. If staging is replaced by an uncontrolled actor,
a foreign tree may be installed. Therefore the local unbound API is only an implementation/verification primitive.
It must not be released to untrusted callers or directly enabled in the product. A future adapter must bind from the real Host scope,
including the effective actor policy/backend, stage root and all renameable ancestors, inherited FD/IPC/debug
boundaries, original execution/source, and final native binary/app identity. Serialized self-attestation is unacceptable.

Controlled-actor tests prove only the actor actually started for that run through the existing Seatbelt launcher. Full Access
legacy/raw/external same-UID actors are outside this isolation commitment. This implementation creates no privileged service,
privilege escalation, entitlement, permission/ACL adjustment, or global installation.

## Synchronous API

```js
const native = require("/explicit/build/output/office-local.node");
const held = native.openSession("/absolute/real/staging-parent", "/absolute/existing/destination-parent");
// Validate held.success and retain every returned object before any effect.
const tree = native.createDirectory(held.session, held.stageParent, "private-tree", "original-mkdir-effect");
const nested = native.createDirectory(held.session, tree.capability, "nested", "original-nested-effect");
const file = native.createFile(held.session, nested.capability, "report.docx", "original-file-effect");
native.writeFile(held.session, file.capability, docxBuffer, "original-write-effect");
native.fsyncResource(held.session, file.capability, "original-file-sync-effect");
native.closeResource(held.session, file.capability, "original-file-close-effect");
native.fsyncResource(held.session, nested.capability, "original-nested-sync-effect");
native.fsyncResource(held.session, tree.capability, "original-tree-sync-effect");
const publication = native.installTree(held.session, tree.capability, "first-missing-component", "original-install-effect");
// publication.nativeOutcome is independent of a later Host COMMIT/ack.
native.fsyncResource(held.session, held.destinationParent, "original-destination-sync-effect");
native.fsyncResource(held.session, held.stageParent, "original-stage-sync-effect");
const observed = native.observePublication(held.session, tree.capability, docxBuffer.length + 1, "original-canonical-observation");
// Check observed.success and observed.publicationFiles; snapshot never reissues bytes.
const closes = native.closeSession(held.session);
// Every result must be checked. This example does NOT establish scope or Core safety.
```

Other functions: `observeResource(session, cap, operationId)` only fstats an original
retained handle; `inspectSession(session)` only serializes native historical state;
`cancelSession(session)` stops forward effects. Raw FD integers are never exported.
Open return facts redact the descriptor as `descriptor_acquired_redacted`, not a fake
numeric syscall return. Absolute parent paths reject every symlink component and dot segment.

### Complete Original FD Identity and Bounded Readback

`readFile(session, originalFileCap, expectedSizeBytes, budgetBytes, operationId)` must
receive all five arguments explicitly. No default budget is provided, and `budgetBytes` must equal `expectedSizeBytes + 1` exactly.
The expected payload limit is **50 MiB**. The extra byte is used only for the actual `pread` EOF probe.
Only a still-retained, building, fsynced original created-file cap is accepted. Cancelled, closed,
unknown, and foreign/clone caps are rejected before fstat/pread. The data Buffer and the complete bounded Call slot are preallocated before
pread. Caller identity/digest/boolean values do not prove the real content or original node.

```js
const read = native.readFile(held.session, file.capability, docxBuffer.length, docxBuffer.length + 1, "original-readback-effect");
// Check read.success, read.bytes, read.readback and every actual returned fact.
// This read must occur AFTER file fsync and BEFORE its original close.
native.closeResource(held.session, file.capability, "original-close-effect");
```

Native fstat returns the complete `identity` and the preserved, unmodified `initialIdentity`, including dev/inode,
sizeBytes, mtime/ctime nanoseconds, mode, and file/directory type. Large integers and nanoseconds use decimal strings
to avoid loss of precision in JS numbers. mode/type are observations only and do not change permissions. Every syscall fact explicitly records
`nativeReturnState / success / returned / errno`, along with the native monotonic-clock window and
I/O requestedBytes/offset. These are not bindings to a Core wall clock, source, or ticket.

Readback first verifies that the real original FD still has the dev/inode/type of the initially acquired node, then verifies that the real size
and native bytesWritten equal the expected value. The original FD is read with `pread` in 64 KiB chunks. After the expected data is read,
one byte is actually read at the exact EOF offset and must return 0. The final second fstat of the original FD must have an identical identity
(atime is not compared because reads can legitimately change it). Any mismatch produces no successful payload. errno
failure, early EOF, missing real EOF, or differing identities before and after all block. If the FD integer is found to refer to another node,
it immediately becomes unknown/-1. That foreign integer is neither adopted, read with pread, nor closed. If the original fstat actually returns
EBADF, it likewise immediately becomes unknown/-1, preventing closeSession/destruction from closing a later reuse of the integer. Other
fstat errno values only block and do not imply that the original lifetime has been released.

The payload budget is not an execution-count budget. The pread attempt limit is
`ceil(expectedSizeBytes / 65536) + 1 EOF + 32 retry/short-read allowance`, with the trace limited to
`attempts + 2 fstat`. Original writes also use 64 KiB chunks, with at most
`ceil(sizeBytes / 65536) + 32` attempts (the existing 64 MiB per-write limit is unchanged). When exhausted,
the operation stops while retaining partial native facts and original resources. It does not grow or loop without bound. **A timeout is not guaranteed to interrupt a single
pread/fsync.** The Native Session holds a readback fact record before reading. An exception during native/C++ or N-API
Buffer/result marshalling does not erase original fstat/pread facts that already occurred, and it stops new forward
effects. The Session snapshot does not cache or resend the payload, and these facts cannot restore the original ticket or rerun the operation.

Installation still requires the original file close to complete after readback. This slice proves only facts within the readback window while the original file FD remains held. **It does not prove the canonical post-publication state or that the entire Core graph is safe.**

### Original Destination-Parent-Relative Observation After Publication

`observePublication(session, originalTreeCap, budgetBytes, operationId)` takes exactly four arguments.
One observation is allowed only when the original installation syscall succeeded, the original session is still published, the original destination-parent FD
is retained, and cancellation has not occurred. The Session binds the original destinationName, created-entry roster, original parent relationship, and
file bytesWritten before the original installation syscall. Callers cannot provide a new path/name,
identity, digest, or protection boolean. Total payload is <=50 MiB and the roster is <=128 entries. budget must
equal the sum of bytesWritten for all original files plus one EOF-probe byte per file. No default budget is accepted.

Each layer is captured from the original destination-parent or the held read-only parent for this run using
`openat(O_RDONLY|O_NOFOLLOW|O_CLOEXEC|O_NONBLOCK)`, with `O_DIRECTORY` added for directories.
Real fstat must match the original creation dev/inode/type/mode. A foreign node is not read with pread and receives no creator,
write, adopt, or path-cleanup authority. New `publication_directory/publication_file` lifetimes create only a read-only close obligation.
They never export a cap, and bytesWritten is always 0. Original size comes from the actual original write count before installation,
not from initialIdentity.sizeBytes, which may have been 0 at creation. After every file has undergone bounded
pread + EOF + complete identity checks before and after, all original roster entries receive a parent-relative
`fstatat(AT_SYMLINK_NOFOLLOW)` fence. Files are checked for complete after identity, and directories for the original node/type/mode.
The original destination-parent also checks the original node before and after observation. Success requires a guarded explicit close
of every read-only handle opened in this run. Failure stops new forward effects while retaining the original session and retained read-only handles.
If read-only close/abandon detects actual EBADF or an FD integer reused for another node, it becomes unknown/-1
and the foreign FD is not closed. Destruction still emits no explicit-close proof.

The actual return/errno/identity, monotonic clocks, and bounded trace for installation and publication
are all retained as native facts. A native/C++ exception leaves unknown_exception and a once claim. An N-API reply
exception also cannot retry with a different operationId. The successful payload is held only by `publicationFiles` on the current Result.
Session/inspect does not cache or resend it. The only declaration is observationBasis
`original_destination_parent_relative`. **It does not prove an absolute canonical workspace namespace above the destination parent,
atomicity of the entire observation window, a Host protected scope, or Core safety.**
A single kernel syscall is not guaranteed to be forcibly interruptible. A malicious same-process FD close/reuse race is outside the isolation commitment.

## Explicit Build and Real Tests

First choose a new ignored output directory. Its parent directory must already exist. The paths below are placeholders.
An existing output cannot be reused (even an empty one is rejected), and missing tools/headers are not installed automatically.

```sh
/Users/example/.nvm/versions/node/v22.22.1/bin/node native/office-local/scripts/build.mjs \
  --headers /Users/example/.nvm/versions/node/v22.22.1/include/node \
  --out /absolute/worktree/output/e6-20260928/office-native-build-fresh
/Users/example/.nvm/versions/node/v22.22.1/bin/node native/office-local/tests/run-isolated.mjs \
  /absolute/worktree/output/e6-20260928/office-native-build-fresh/office-local.node \
  /absolute/worktree/output/e6-20260928/office-native-tests-fresh
# Only the new publication slice, without re-running the historical 26 tests:
/Users/example/.nvm/versions/node/v22.22.1/bin/node native/office-local/tests/run-isolated.mjs \
  /absolute/worktree/output/e6-20260928/office-native-build-fresh/office-local.node \
  /absolute/worktree/output/e6-20260928/office-native-publication-tests-fresh publication
```

Local tests depend on the existing `packages/{core,daemon}/dist` launchers. They import them read-only and do not invoke
any other module build. The test runner does not compile the addon automatically or install a runtime.
The Native lifetime executable is test-only. After the original FD is actually closed and product close receives real
EBADF, `/dev/null` actually reuses the integer to verify that an unknown lifetime is not retried and the
foreign FD is not closed. A separate retained-reuse case verifies that an original-node mismatch only fstats,
does not pread, and does not close the foreign FD. It is not an addon export and provides no product bypass entry.
`runtime-budget-injected.test.cc` links only to an independent test executable. A wrapper that changes libc request counts to one byte confirms the bounded budget.
**This injects short-I/O behavior. It is not an actual spontaneous kernel short read/write or actual EINTR failure.** It does not link the addon.
`runtime-publication.test.cc` likewise links only to an independent executable. It covers actual read-only FD EBADF/reuse,
deterministic kernel-root ABA after actual EOF, and explicitly labeled short-read budget and bad-allocation injection.
These are not spontaneous kernel races, actual spontaneous short I/O, or N-API marshalling failures.
Test fixtures verify the original fixture device/inode and precisely delete their own disposable root only after every
held original resource has been explicitly closed.

## Product Gates Not Yet Complete

1. Bind the Daemon dedicated adapter from the real protected Host scope. The original source/admission/ticket must not be reconstructable.
2. Core v2 directory resources, creator/window, install provenance, fixed graph replay, and original close receipts.
3. Acceptance of the original terminal state/unsafe recovery for six real writer routes with nested directories. Existing parent overwrite/leaf ABA is a separate gate.
4. CI/Desktop native packaging, Electron N-API, target macOS/FS and x64, and the final signing/hash/manifest handshake.
5. Real EXDEV/ENOTSUP, open/fstat faults after successful mkdir, actual EINTR/spontaneous short I/O, concurrent writes during the read window, process loss, and N-API marshalling faults have not been measured. They are not substituted by real EBADF, static guards, or test-only exception/budget injection.

Local build evidence is not part of the product manifest and does not change current packaged readiness or Core safety.
