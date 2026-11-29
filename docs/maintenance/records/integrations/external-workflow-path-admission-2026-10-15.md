# A18: External workflow path access and real operation boundaries

Status: Public HTTP has been actually reproduced, five cases 4 pass / 1 fail, actual exit 1, zero cancel/skip/todo.
The static defect repair has been actually verified after Root fresh Core/Daemon build: 20 cases of full path + 25 cases of original import, a total of 45/45,
actual exit0, zero fail/cancel/skip/todo; the new helper corresponding to Desktop source code input returns 348/348.
For those who have not implemented it, the source code will be frozen and narrow review will not confirm any remaining issues. Specific receipt `output/e6-20260928/a18-20261015/root-static-validation-20261015.md`。
These results only close reproducible static side effects and do not represent controlled OS competition thresholds or full A18 completion; do not risk packaged GUI/Office approval.
original evidence `output/e6-20260928/a18-20261015/`。

## Confirm root cause

`handleExternalWorkWorkflowConfigure` → `resolveExternalWorkflowWritablePath`，
Target non-existent targets first `mkdirSync(parent, { recursive: true })`, and then realpath is verified.
When the workspace already has `escape` The symbolic link points to the dedicated outside fixture,
`escape/new/deep/WORKFLOW.md` Although the request ultimately returns 400, outside has been added `new` and `new/deep`。
This is not an inference from reading screenshots, nor is it an expanded conclusion that permissions have been leaked or files have been overwritten.

The independent positive example has been confirmed to be legal. The nested missing parent directory can still be configured, and the existing legal file is repeatedly configured to retain bytes.
existing file symlink/lexical escape/directory target/missing channel is still correctly rejected.
Original five case test SHA `43bbd735baa1dfba8616847b66fd90816582a70c18c1e3e12011a3c040b1b622`。

## Unable to announce full fix with superficial order adjustment

The lstat/realpath admission to the most recent ancestor must precede any mkdir, and only the final assembly cannot be checked.
However, if you move realpath before recursive mkdir, or check after mkdir layer by layer, there is still OS-level ancestor replacement competition window.
`O_NOFOLLOW` Only the final component of the open is constrained; holding the parent directory FD does not automatically prove that the inode always remains at the channel root.
Controlled Agents may still modify their workspace concurrently, and all of these legal concurrencies cannot be assumed to be outside Full Access boundaries.

existing `captureProtectedHostStagePaths` Explicitly only the history of existing directories FD/identity capture,
Not safe mkdir creator. There are already component-by-component openat / mkdirat / exclusive-open implementations in Office native for reference.
However, the current API roles, review/hash, and native runtime bindings belong to Office and cannot lend their permission tickets or approvals to workflow.
The Office native README also makes it clear that mkdirat→openat cannot self-certify creator-safe.

## Current implementation scope: First fix the reoccurring static access side effects

The original independent review confirmation scope was the pre-stored symlink under the premise of no race condition, resulting in the rejection of the previous mkdir, and no overwriting of any files was confirmed.
There is also no requirement to isolate uncontrolled programs with the same UID. Controlled process boundaries are maintained; isolation between Full Access and any external processes with the same UID is not guaranteed.
The "competition window remains fail-closed" of the original authoritative plan is not deleted:**Static access fix**and**Controlled OS Competition Acceptance pending**sort,
The entire project of A18 cannot be completed just because of the former GREEN.

Currently there are no new sandbox/native artifacts/permissions, no reduction of existing support for Linux/Windows/macOS, no forging Run or borrowing Office capabilities.
only in new `features/external-work/workflow-path-admission.ts` Cohesive file admission/FD operations,
Depend on `workflow.ts` The configure chain and original resolver packaging are used; the shared status GET, secret handlers, Core and router remain unchanged.

1. First fix the canonical root and make lexical containment, and then use lstat/realpath to check the existing ancestors component by component.
   Only lstat's ENOENT can indicate missing layers; dangling symlinks, EACCES, ENOTDIR, etc. that exist but cannot be realpathed are rejected.
   Do not continue to create after missing. inside-directory/file alias maintains the original success semantics and does not simply disable all symlinks.
2. After all existing ancestors are admitted, non-recursive mkdir is used layer by layer for missing subsequent levels; the parent/root identity is re-verified before each creation.
   Directory and canonical ownership are checked immediately after each creation; EEXIST/identity changes are rejected, and there is no blind following or automatic replay.
   Do not call recursive mkdir on unadmitted paths and do not clean unknown/outside paths. Failure can leave legitimate parts of the directory inside.
3. Subsequent configuration operations only operate on the canonical targets that have been admitted, and no longer use the original alias/workflowPath to adjust the shared reader for re-parsing.
   New files exclusive-create; existing valid files are opened read-only and retain bytes and permissions; invalid files retain repairable behavior,
   Read first, then open the writable FD without truncate, write the contents of regular file/dev/ino/ before writing, and finally observe from the same FD.
   If the platform supports it, add O to the final canonical open._NOFOLLOW; This flag is not described as an ancestor protection or OS atomic operation.
4. Keep the default WORKFLOW.md, legal nested missing parent directory, existing valid, existing invalid repair, inside alias.
   Expand the original exposed HTTP use case, and narrow the helper fault validation non-ENOENT, exclusive creation violation, FD identity change and error closure.
   Root holds only build/test/dist/the real process and Git; the source code author does not perform these verifications.

The synchronization handler only excludes interleaving with Host JS callbacks in this synchronization segment; configure currently does not participate in the Run channel/bound-path resource lease.
Controlled child processes that have been started can still be concurrent. Successive path and FD identity verification cannot prove root/ancestor rename, symlink replacement,
Opened after inode moved out of root or cross-root hardlink contention has failed-closed.
You must use exclusive fixtures, real actors and syscall before and after barrier checks outside the whole tree/bytes; error reporting after detecting changes will not have zero side effects.
If the controlled competition is RED, keep pending and complete the complete boundary, and do not silently rename ordinary controlled actors to Full Access to exclude them.

## Historical candidate: request-level sandbox helper (not currently implemented)

A candidate minimally complete chain is a short-lived, no-elevation, fixed-operation helper within the scope of this configure request:

1. Host verifies the requested channel/workspace and relative path, fixes the root, operation and input; does not open any general write service.
2. The helper handles access, reading existing objects, creating parent directories, writing files, and finally observing in a truly implementable restricted process.
   Use per-component nofollow/FD relative operations; a real sandbox must prevent outside effects from occurring after ancestors are moved out of the root.
3. The Host no longer uses the original path to do an unprotected write or read to "complete" the operation after the helper returns.
   Errors, partial results, races, and non-deterministic returns are structured and do not automatically retry writes that may have occurred.
4. Requires independent artifact/source hash/packaging review and clear platform backend; does not copy Office review authorization,
   No sandbox-less fallback is used to claim security, and no new long-term services or system users are added.
5. To convert the original static symlink use case to GREEN, you need to use a real sandbox and formal race barriers to verify ancestor replacement, parent directory removal,
   Saved files, failed cleanup, valid nested configuration. Test doubles can only be used as logical evidence and cannot be used to pretend that system isolation is established.

This candidate does not serve as a new precondition for static defects, nor does it authorize cross-platform regression.
The actual reusable interfaces, platform/coverage/packaging restrictions have been saved as a read-only preparation report; if this route is needed later, the implementation boundaries must be clearly defined.
There is no new privilege escalation or official release authorization, so there is no need to reopen the completed A15/A16/A17 or old Office full-text independent review with this candidate.
