# H09 Manual Assessment 160: Implementation and Acceptance Checkpoints

The only implementation tree:`ling-e6-continuation/ling-stack`, branch `codex/e6-safe-continuation`。
baseline submission `fd7e6655`. This slice is only authorized to be saved locally and does not push, create PR, merge or publish.
See the design contract [QA producer](../../../design/platform/evaluation-qa-producer-detailed-design.md)。

## Complete internal link implemented

- migration 160: one-time intent, current head, append-only event; do not change 137 grade, 159 request quota,
  Original Run/Attempt or promotion sample. Strict sources are registered QA and masked review artifact pins.
- Host frozen evaluation, five pins, sealed config/rubric, current head and seven authority binding;
  digest is UTF-8 `JSON.stringify(payload)` SHA256, not arbitrarily reordered JSON.
- Intent consumption, head CAS, correction/revocation events, and durable control-plane audit are in the same own transaction.
  All rollbacks if audit or final sync authority checks fail; asynchronous checks and DTO reentrant overrides are rejected.
- private loopback Main ingress; random confirmation key only in Main/Daemon private memory; payload-by-payload
  HMAC is generated after native confirmation. Independent of Computer Use, lock screen control switch, and active Run.
- Main exact owner webContents/mainFrame/known app URL; preload only exposes submit/cancel/inspect.
  Renderer cannot submit authenticated, adjudicator, secret or arbitrary Host paths.
- Each separate native invocation; the complete frozen payload can be scrolled and displayed before performing system user authentication.
  Check session/user/lock/epoch/expiry before/after; cancellation, timeout or missing helper does not fall back to token authentication.
- abort/error/timeout only requests to terminate the native child, and does not release busy before actual close; shutdown and other real drains.
- No response will be retransmitted; up to 32 private unknown intents can be read-only checked for consumed/pending through inspect.
- Bounded revision pagination, returns actual latest headEvent; reports reference fixed `{taskId,eventId,revision}`，
  After correcting/withdrawing, it will be judged as stale and the old reference will not be modified. This is the readback capability, not the full report producer that is connected.
- Fixed resources helper path, realpath/symlink/X_OK Verification and macOS package entry are wired.
  Office fixed authored inventory already includes five Cores, four Daemon runtime leaves, type-only contract
  and native build/source; does not fake official source-review approval.

## The boundary that is truly reproduced and repaired this round

1. private HTTP writer calls public `writeJson` Then add CORS again: change the private writer, and verify that there is no CORS in the real HTTP regression.
2. Undici Main fetch comes with `sec-fetch-mode:cors`: Trusted Main cannot be rejected on its own; Origin/sec-fetch-site is still rejected.
3. Large page readback budget: 100 legitimate Chinese events exceed 65KiB; worst case JSON escape 4000 code-unit rationale
   Make the legal page exceed 2MiB. The snapshot is changed to an independent 4MiB UTF-8 byte cap, but the mutation is still 65,536 bytes;
   Actual Main client→HTTP→101 Actual SQLite events Verify full pagination, over 4MiB reject and cancel response read.
4. Postcommit/revoke window/epoch changes during cleanup: 4 new controlled REDs (0/4) were added, revised to cleanup
   exact-owner check before current fence and IPC returns. Invalidation only revokes the restored permissions, and does not roll back the COMMIT fact;
   Save the exact unknownIntent for subsequent read-only verification and no further authentication or submission.

OS changes and commits that have entered server-side transactions do not have cross-process physical atomicity. Main abort HTTP does not prove server-side rollback;
The above unknown/readback is exactly how this boundary is handled. It cannot be claimed that locking the screen will erase the fact that it has been submitted.

## Authentic receipts and pending acceptance

The receipt is located at `output/e6-20260928/`;Failure, intermediate and final logs are kept separately.

- Core focused Node22/24 are 107/107 each, and finally full2823/2823, actual exit0.
- Daemon author's final worst escape Node22/24 each 21/21, actual exit0; real Main client/HTTP/SQLite,
  Not OS identity or model acceptance. index `h09-human-daemon-verification-receipt-20261010.md`。
- Desktop finally focused Node22 contains source-only371/371; Node24 does not contain source-only135/135;
  actual bundled preload independent dual Node 6/6 each. Final full2144pass/3Windows-onlyskip, actual exit0.
- workspacefinal `typecheck:ci` actual exit0; Main tsc and actual preload esbuild exit0.
- Office source-only236/236, actual exit0; native/codesign call is a test stand-in, which does not equal official approval.
- The real Swift helper is finally compiled and the session probe passes:`h09-human-native-final-build-20261010.json`。
- Daemon first full4036pass/1cancel/0fail, actual exit1: old media `submission-precommit` Hit 8000ms
  timeout. Original log `h09-human-daemon-isolated-full-20261010.tap`Reserved, not considered fully green; does not change assertions or timeouts.
  Same file isolation serial 24/24, exit0; the final TAP footer of the complete process-by-process isolation serial recheck has been read back:
  4037/4037, fail/cancel/skip/todo are all 0. The log is
  `h09-human-daemon-isolated-serial-full-20261010.tap`. The original session28088 has been closed and the independence has not been recovered.
  exit metadata, so it does not claim that the actual exit has been completed; it is not allowed to poll again or run the old matrix again.
- 46 copies of source/test SHA manifest:`h09-human-final-source-20261010.sha256`, check OK item by item.
- 10 bypasses generated by mistake in one preload tsc `.js` Moved to dedicated temporary archive, not stage, inappropriate source code;
  Subsequent preload tsc only uses `--noEmit`, the actual CJS is generated by esbuild.

The first real native long content UI attempt is because Computer Use/auth is not available, and the owned timeout actually ends child;
This failure log is retained. Subsequent display-only fixtures return confirmed and the child is actually closed; the user explicitly confirms
"See it, complete the certification yourself." This only proves that the user has completed system authentication for the synthetic payload and does not generate SQLite
Samples, not equivalent to durable manual submission, scrolling/cancel screenshots, or packaged GUI acceptance. The reason for canceling the dedicated fixture is
Expecting canceled but returning confirmed, actual exit1 is not an authentication failure; original log
`h09-human-native-ui-cua-20261010.log`reserve.
The true grader completion is still 0. See the new internal wiring of QA and report producer
[follow-up implementation contract](../../../design/platform/evaluation-human-qa-surface-detailed-design.md); it is no longer listed as unimplemented.
Real packaged QA, formal Office approval/isolated Keychain, Mobile native and owned macOS12 type acceptance
Still not finished. You cannot mark the entire H09 or the overall goal as completed.

## Implemented successor: Visible QA and report-only wiring (acceptance layering)

The following internal links have been implemented and independently verified, and the actual packaged acceptance is still to be completed; do not redo 160, 159,
Provider/Pi/Expo, R03, duration or old Codex research. Reuse existing modules:

1. Core's narrow enrolled-task read-only paging: press canonical namespace/enrollment JOIN and then LIMIT,
   Contains completed/unknown, does not borrow, only returns the queued worker selector, and does not enumerate ordinary sessions.
2. Private Main capability returns minimal QA metadata; places standalone QA panel/controller in existing startup and diagnostic settings,
   No manual forms are crammed into the running timeline, and batch authorization is not disclosed.
3. Single item adjudicate/correct/revoke; exact head event, duplicate submission disabled, unknown first inspect;
   Native final confirmation still shows the complete Host frozen object, and the form is not human authentication.
4. Independent QA human report producer: fixed enrollment/event/revision/intent/audit/pins/config/rubric,
   report-only, do not forge 137humanGrade, do not add promotion statistical threshold; read back missing or drift explicitly unavailable.
5. Visible reports retain immutable references; old reports are only marked stale, and users explicitly generate new reports. Cover scope switching, paging,
   Correction/revoke, failure response readback, real packaged UI, and real model verification within budget.

There are no new user policies to be selected for this slice. H10 root budget is still independent and unanswered. H09 budget or D1 A cannot be applied, and dynamic children are not enabled.
The overall goal is to remain active; the independent writer document will not be changed, the stage will not be changed, and the root checkout will not be changed.
