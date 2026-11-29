# B-010: Don’t pretend to have completed your empty contribution.

Date: 2026-10-16
Status: Single helper product fix, real RED→GREEN and non-implementer narrow review completed; not packaged App acceptance yet.

## current real chain

`maybeScheduleRunTerminalReport` Just put conversation / teammate_direct Go to Turn path; task thread
Still using Run as source.`collectRunTerminalReportEvidence` The contribution comes from assistant summary /
failure summary instead of Turn aggregator's typed-action priority summary. There is no assistant after completing the tool once
The summary is cancelled, Run SQL `error_message IS NULL`(The public mapper is exposed as `errorMessage:undefined`）、
operations is not empty, participant.status=cancelled but contribution is empty.

`processRunTerminalReport` → `synthesizeTerminalReportContent` In the absence of runtime/provider, request failure, etc.
The situation actually enters a deterministic fallback. Core `terminal-report-fallback.ts` Still used for all empty contributions
`terminal_report.participant.completed`, so although outcome and participant in Store are canceled,
The human visible narrative instead states that "the assigned work was completed." Shared view-model/copy takes this contribution directly and will not fix it.

This is a confirmed narrative accuracy issue and does not extend it to mission status success, cancel security failure, or permission bypass.

## Minimum contract and implementation boundaries

1. Only repair `buildDeterministicTerminalReportContent` Fallback for truly empty contributions in the middle. Already contributed and sourceRefs,
   Participant status, overall outcome, instrumental facts, and evidence fingerprints all remain unchanged.
2. When participant.status=completed, the original completed text will be used; failed / blocked / canceled cannot appear.
   assigned-work-completed semantics, use status sentences that are explicitly failed/blocked/cancelled, or equally true neutral sentences.
3. The minimum implementation can pass status into the current helper: completed and use participant.completed; the other three values ​​​​are reused
   Already localized `terminal_report.outcome.<status>`. The participant row already has an identity, so there is no need to spell the name again for contributions.
   Do not add multiple front-end patches, do not hide error descriptions in the UI, and do not add dozens of locale keys.
4. Do not change the existing typed-action priority summary of the normal/private chat Turn aggregator, do not overwrite the Host status with the model "said completed",
   Do not change model synthesis or execute completion judgment.
5. The legal final state of Run is not blocked. The blocked positive example uses legal Workflow/Step status and real Store evidence,
   Do not write Run as illegal blocked to make tests. Shared fallback cannot use completed copywriting for such empty contributions.
6. No tables are added, real data is not modified, and existing reports are not migrated. Only future reconstructions/new reports will adopt the revised deterministic copy.

## Special Tests and Evidence Limitations

- `packages/daemon/test/support/task-terminal-empty-contribution-fixture.mjs`: Explicit standalone repo-local
  SQLite; real task thread, Turn, Task, Run. The fixture runner actually reads the temporary file and the tool events write
  Store; after reading, it is terminated through the real state machine and direct SQL assertion `error_message` is NULL, exposing the DTO assertion
  `errorMessage` is undefined and does not confuse the two-tier contract. synthesis uses no runtime
  Or a local runner that throws an error and doesn't have access to the network, provider service, Keychain, daily DB or real GUI.
- `packages/daemon/test/task-terminal-participant-fallback.test.mjs`：en-US / zh-CN，cancelled /
  failed / succeeded, true synthesis unavailable / request-failed → fallback → commit / publication
  → Reopen, verify that outcome / participant and copywriting are consistent; legally blocked empty contributions, existing contributions remain intact;
  conversation / teammate_direct's typed-action digest is not degenerate.
- `apps/web/test/task-terminal-participant-fallback.test.mjs`: Use the same real Store coordinator product
  Shared `terminalReportToViewModel` and real `terminalReportCopyText`, canceled/failed/blocked without copying
  completed copy; not a fabricated DTO, nor does it claim to run through the DOM or packaged App.

Root effective RED is 10 pass / 16 fail, actual exit 1 out of 26 items, the target is non-completion status and is described as completion;
An earlier SQL NULL/DTO undefined setup fixture failure is retained but does not count as product RED. Core minimal helper
After fix fresh Core build actual exit 0, 11 full file union 159/159, actual exit 0, zero fail/cancel/skip/todo.
The current Desktop source-input of B009/B010 bytes is 412/412, actual exit 0, native/compiler/signing is
synthetic, fixtureOnly=true, artifactExecuted=false, not package or GUI acceptance.

Those who have not implemented will be subject to narrow review `output/e6-20260928/b010-task-fallback-independent-review-20261016.md`
Conclusion PASS_SCOPED_WITH_LIMITS, no current narrow range confirmation residue, approved=false. Shared copy function test
This is not the current round of real clipboard verification, and there are historical reports that have not been migrated. This entry does not approve Office review records or official releases.

No new user decisions. B-010 does not replace the remaining B items or packaged GUI acceptance; keep the large evidence/coordinator file as
There are existing module risks. This project only modifies the core small helpers and does not add new responsibilities to these large files.
