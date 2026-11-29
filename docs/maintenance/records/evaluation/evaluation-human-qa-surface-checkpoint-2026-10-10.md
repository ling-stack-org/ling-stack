# H09 Visible QA with Fixed Manual Reporting: Implementing Checkpoints

unique implementation tree `ling-e6-continuation/ling-stack`, branch `codex/e6-safe-continuation`;baseline `29ed9745`。
See the design[Visible QA contract](../../../design/platform/evaluation-human-qa-surface-detailed-design.md). Only save locally, not push/PR/merge.

## Internal link completed

- Core: First enroll JOIN in the fixed namespace and then paginate, default 25/maximum 50, all task states;
  own read-only SQLite snapshot verifies the consumed intent, real audit, sealed bytes of the immutable report,
  config/rubric and complete head lineage. Correction/withdrawal only changes the currentness, not the original event or 137grade.
- Daemon/Main: dedicated private list/report and strict DTO; Main fixed configuration path/canonical trusted binding,
  Alias ​​retarget/missing rejection; check owner, epoch, OS session again after cleanup, and do not disclose path selection rights.
  The list is independent of 2MiB/report256KiB, the read field 500/4096 is aligned with the Core legal upper bound, and the old mutation budget remains unchanged.
- Web: The QA area is collapsed by default within the startup and diagnosis settings, and is read only after it is expanded; feedback is only opened after a single inspection.
  Save the exact unresolved request before dispatch, suspend/reopen or late rejection without pretending that the submission failed;
  unknown read-only recovery, no automatic resend/authentication. The old report retains the original content and is only marked current/stale/unavailable.
- Module layering: UI/controller/styles are independent; Main read-operation/read-response/workspace-scope is independent;
  Core read-store/validation independent. The control plane form is not inserted into the session timeline, and the SQLite table is not added.

## This real failure and minimal fix

1. Web in transit submit→suspend→reopen loses pending flags: controlled RED 0/1, exit1; changed to registration before dispatch,
   GREEN and subsequent exact-request/rejection/late failure tests passed. The original RED is retained.
2. `/var`and`/private/var`Or the symlink workspace was mistakenly rejected by Renderer simple string comparison: Main binding fixed raw and
   canonical, the UI only accepts one of the two Host verifications; foreign scope still refuses, and retarget still refuses.
3. Office fixed input is missing 5 new read link items: inventory RED0/1→GREEN1/1.
4. Core is purely for interface use`export *`Leave empty runtime edges: true source-only RED254/256, exit1;
   Change one line`export type *`, do not relax the assertion, and finally source-only256/256, exit0.

## Final actual verification

Receipt Catalog `output/e6-20260928/`;Failure, old receipt and GREEN are saved separately.

| level | final result | Receipt |
|---|---|---|
| Core new read-only matrix Node22/24 | 60/60 each, actual exit0 | `h09-human-visible-core-type-export-node{22,24}-final-20261010.tap` |
| Daemon focused Node22/24 | 28/28 each, actual exit0 | `h09-human-read-daemon-node{22,24}-green-20261010.log` |
| Desktop focused Node22/24 | 85/85 each, actual exit0 | `h09-human-read-desktop-node{22,24}-20261010.log` |
| Web focused Node22/24 | 26/26 each, actual exit0 | `h09-qa-surface-web-alias-node{22,24}-final-20261010.tap` |
| Web full Node22/24 | 481/481 each, actual exit0 | `h09-qa-surface-web-full-node{22,24}-final-20261010.tap` |
| Web noEmit Node22/24 | actual exit0 | `h09-qa-surface-web-typecheck-{node22-final,final}-20261010.log` |
| Office real source-only | 256/256，actual exit0 | `h09-qa-surface-office-source-green-final-20261010.tap` |
| Workspace typecheck:ci | actual exit0 | `h09-human-visible-workspace-typecheck-final-20261010.log` |
| docs/public/diff check | actual exit0 | `h09-human-visible-{docs,public}-final-20261010.log` |

Contracts/Core and Daemon/Main/preload are compiled and passed. Office real esbuild overwrites the original authored inputs three times,
Nine workspace dist inputs are 0; native/codesign is still testing stand-ins, has not executed bundles, and has not forged official source approval.
Independently review the new read/alias/bounds/controller source code and confirm that there is no remaining P1/P2; the results will not be used to risk the real UI acceptance.

## Native and real experimental harvest boundaries

- The previous display-only synthetic payload returned confirmed and the child was actually closed; the user personally confirmed that he saw the window,
  Click Confirm and complete system authentication. There is no SQLite sample, only the real user authentication of this specific payload is recorded.
- The newly canceled special fixture records the actual child PID, but it has ended before the window is discovered, and returns confirmed, actual exit1
  (Expect canceled). No agent clicked any authentication button; the human origin has yet to be verified and the roll/cancel failed.
  Receipt `h09-native-ui-owned-cancel-cua-20261010.log`, do not repeat blind runs.
- The Cua shared service maintains the standard profile; the true TCC status is currently unknown, and the authorization host is unavailable.
  Official Computer Use inventory returns`Codex auth token is unavailable`;No changing permissions/profile or bypassing input.
- The historical dedicated QA app and isolated userdata directory currently no longer exist, and old screenshots or old instances cannot be used for current acceptance.
  The official Office source-review row is missing, does not produce approval, and is not tested in ordinary daily clients/DB.

The real grader completion is still 0; the unknown Provider output-cap is not sent. H09 budget batch3/rolling24h12,
owned lane1/retry0/unknown no refund; only`OPENAI_API_KEY_2`Quote, don't print/save the key.
The next one continues with independent QA client, real rolling/cancellation/manual durable submission and budget provider verification.
Formal Office approval/isolated Keychain, Mobile native, and macOS12 joint acceptance have not yet been completed.
The H10 root budget is an independent unanswered question, dynamic children are not enabled; the overall goal is active, and no new internal design is pending.
The root checkout and independent writer WIP do not change; the writer diff SHA is
`312530d527ff7d209c8c281de4bc17e27261bfb7d15358a9006a281dc59e43db`。
