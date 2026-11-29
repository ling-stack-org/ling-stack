# R02 packaged dual SSE disconnection recovery acceptance — 2026-10-26

Conclusion: This new case passed true disconnection, automatic final state recovery, no replay, and draft/focus/folding retention.
Not all P3, H09, or packaged acceptances are complete; the scroll anchor is not measured and will not be written as passed.

## Freezing inputs and methods

- Product source code checkpoint `23e7e7ac`; QA tool saves pre-baseline `1335660d`。
- Current ASAR `4db75650e50300c45fdc033f715ef231fa41dc1db0d670eaf1f34c1dfeb70c35`。
- Original official builder exit0; strict codesign, resource/module and full Web 618 file byte matching passed.
- Original isolated QA profile/workspace only; relay 17928, controlled backend 17930. Actual GUI Main 66400,
  Backend 66373, belongs to supervisor 66369. Not Main-owned shutdown Verify topology.
- Submit unique new tasks using Codex built-in Computer Use `E6-R02-RECOVERY-20261026-0310`，
  Really click approve_once; do not resend old failed nonce, do not use CDP or cua-driver.
- QA supervisor original inheritance `ELECTRON_RUN_AS_NODE=1`, causing GUI flags to be rejected by Node.
  Actual Main spawn now clones env and only removes this field; original bug command remains with RED, native GREEN 6/6,
  There is no unresolved finding in the independent review of the difference. Matched product packages are not retyped as a result.

## The real result of this time

- run `run_4a41868f-67f4-4f8a-9919-c6bef11d6d07`, a Turn/Run/Attempt/action.
- 19:17:59.700Z At the same time, cut off control #61 and execution #215 that already have and received data.
  Both streams have real closes; not just DevTools Offline, reload, or new GET failed.
- Host received command settled at 19:18:19.666Z during the disconnection period, and Run succeeded at 19:18:23.347Z.
  The marker is start + 24 ticks + done with PID 66565, a total of 26 lines.
- 19:18:32.650Z Recovery. control #672 continues with afterSeq 816, receiving 817–833 and
  complete replay_ready. There is only one execution POST, and there is no resending of the execution request.
- After recovery, built-in CUA real screenshot/complete AX automatically displays the final Chinese reply and an assistant copy,
  No network error, no residual running; the draft is still "R02 Draft not sent · Keep focus", the focus is still in the input box,
  The execution area remains collapsed. There is no manual reload/resend to achieve this result.
- 014 (finalized during disconnection) and 015 (after recovery) Run 101 events, nextSeq 102, action revision,
  All marker bytes remain unchanged; prepared/settled/tool_start/tool_One each for end/result.
- Subsequent read-only GET has materialized the unique generation1 TerminalReport/result item, which corresponds exactly to lineage/fingerprint.
  The report is a deterministic fallback, contains a model verification failure code, and cannot be called a valid model structured report.

## Evidence and Limitations

Local complete evidence directory:`output/e6-20260928/r02-recovery-successor-20261026/`。

- `.qa-evidence/003–005`:Package, Full Resource/Web Readback.
- `.qa-evidence/006–011`:QA GUI env root cause, reserved RED/counterexample and GREEN.
- `.qa-evidence/012–015`: Baseline not submitted, under approval, during disconnection, and host status after recovery.
- `gui-{before,during,after}.png`, corresponding to AX and `gui-after-full-ax.txt`: Real client evidence.
- `../r02-dual-stream-transport-20261026/topology-xIIqTR/001–005`:Real start/disconnect/restore receipt.
- `assert-saved-recovery.mjs`: Offline assertion only, does not trigger API, tool, model or database modifications.

The original R02 failure directory remains unchanged from the original verdict/screenshot. This record is a new follow-up case and does not overwrite the failure history.
The descendants of the command settled remain `unverified`;Do not regard exit0 as the whole tree containment,
Fan-in or safe cancellation proof. This topology does not replace Daemon restart, dynamic cooperative federation, and Main-owned shutdown.
This time, the rolling offset was not measured and no new copy operation was performed; it does not replace the existing R03 real copy acceptance.
Office pending packet remains false/null, does not forge new personal certifications; only isolates QA, does not release.
