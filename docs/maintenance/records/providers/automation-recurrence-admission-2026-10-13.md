# Automated recurrence admission and fault isolation

Date: 2026-10-13. Scope: A09 RRULE, immutable anchors, draft acknowledgements, and timer resumes; not full packaged acceptance or Office release approval.

## Unique facts and module boundaries

- `packages/core/src/automation-recurrence.ts` It is the only pure domain computing module that directly type-imports AutomationDefinition/AutomationSchedule and does not rely on Daemon, SQLite, network or Core barrel.
- Daemon's `features/automations/recurrence.ts` Only the shared domain API is transferred out; schemas perform support range verification, and routes verify the actual next slot before writing threads in ordinary create.
- SQLite Store verifies create and author trigger/rrule/enable modifications before writing; internal nextRunAt/error writes are not readmitted to isolate historical bad definitions.
- Scheduler distinguishes typed `AutomationRecurrenceError` and persistence failures. The former only isolates the definition; the latter cancels the entire entry's timer and enters a recoverable error.
- Draft uses existing `draft_json` Save rrule and enter canonical snapshot/CAS; no new tables are added, historical data is not changed, and historical strings are not guessed whether they come from derived projections.

## limited rules contract

support `MINUTELY`, `DAILY`, `WEEKLY`. This is a limited subset of the implementation with INTERVAL, BYDAY, BYHOUR, BYMINUTE, BYSECOND, and WKST; MINUTELY does not support BY* and WKST. Duplicate/unknown fields, ordinal BYDAY, COUNT, UNTIL, DTSTART, and illegal values are explicitly rejected without declaring the full RFC 5545.

1. persistence `createdAt` is the phase and creation lower limit,`updatedAt` Not involved in scheduling. The query is strictly after and no 999ms grace is given.
2. DAILY/WEEKLY uses the timezone local calendar; WKST of WEEKLY defaults to Monday, and when BYDAY is omitted, the week of the creation day is taken.
3. MINUTELY Use fixed createdAt's elapsed-time phase and preserve milliseconds.`cadence=interval` Keep the independent everyMs contract and don't change it to a rounded RRULE.
4. DST gap is skipped and will not be postponed to another wall clock time; overlap only allows earlier folds, and the same local time will not be executed in the second fold.
5. Jump by period instead of a fixed number of days lookahead; search for up to 370 periods, fail explicitly when the next slot cannot be generated, and do not return to irrelevant daily.
6. Daily cache time zone offset and valid wall clock interval; dense gaps are pruned by intervals, and the past first-fold seconds are bisected by the UTC lower limit bounded. The precise timezone roundtrip and final UTC judgment remain authoritative; unresolved probes shall not be used as evidence for removal candidates.

## Draft vs. SQL NULL

Draft create/GET/PATCH/preview/confirm share the rrule field; omitting PATCH means no change, and null means clearing it. Incomplete drafts will not be rejected due to lack of the next slot; the new createdAt anchor will be made based on the confirmation time that is about to be written to the definition after actual confirmation.

Confirm to keep the original A08 sequence: BEGIN IMMEDIATE → fresh draft → already_confirmed fact check or ready/CAS/source conflict check → check recurrence with actual now → create thread/definition/source association → COMMIT. Rollback on failure; confirmed retry will not re-admit or rebuild, and the submitted facts will not be overturned due to subsequent rule changes.

Definition's GET RRULE can be derived from trigger, but update's retained value must read the raw SQL rrule column. The original NULL and null-clear will continue to remain NULL and cannot be fixed to explicit by the scheduler's due update. An explicit string is explicit authorial intent even if it happens to be the same as a derived string.

## Operation and error attribution

The historical non-runnable definition is cleared by durable nextRunAt, leaving a readable error in the item; legal tasks continue to have timers, and explicit refresh can be restored after correction. If writing to the database due to clear due fails, you cannot lie about being isolated and still use failEntry.

The reread/plan replacement failure before scheduling does not increase the execution tick, lastRunAt, does not create Run/AutomationRun, or changes the definition to execution failure. The execution error boundary is entered only after entering runAutomation.

The next registration after successful execution does not belong to the completed execution: it shares scheduling recovery with generation and generation after refresh; the database error cancels the entry and does not rewrite the successful Run/AutomationRun. A revoked durable due must not be automatically re-admitted by finally when it has not entered execution; the old entry/generation/callback still cannot affect the successor.

## Actual verification and failure retention

Evidence root directory:`output/e6-20260928/office-full-content-review-20261010/`. All new products Node entrance fresh HOME/LING_STACK_HOME/default workspace double isolation, env -i; no online model or daily database is used.

| scene | true initial result | final result |
| --- | --- | --- |
| Intensive New York spring gap / Apia full day gap | 2 fail; Intl call 36,012 / 864,022; exact next correct but budget failed | Final 33 / 35 times, the original 128 times budget has not been relaxed |
| dense new york second fold | 1 fail; 7,227 Intl calls | 65 times, still only taking the first fold; Lord Howe gapped 32 times in half an hour |
| Core Draft/author admission | 10 fail, 1 already out of 11 tests_confirmed positive example pass | The final complete matrix contains all 11 cases |
| HTTP author admission / Draft RRULE | create returns 201 instead of 400; after fixing the fixture with missing contextSelectors, Draft actually fails due to missing rrule | Reject before writing; Draft full chain, null-clear, confirmed rollback and idempotent pass |
| start/refresh Isolation of historical bad rules | 2 fail, throw an error and cancel the workspace through global catch | After isolation, the legal slot is available exactly once; bad due clears the SQL fault and still failsEntry |
| Due/cleanup write failure after completion of the same generation | 2 fail: scheduler is false, running and definition are marked as error, but Run actually succeeds | Shares the correct boundary with refresh rearm, and the success fact is retained |
| The return of due revocation for the first finally refactoring | Among 182 tests, 181 pass, 1 fail, the original due was canceled and was automatically re-admitted. | After the executionEntered guard, the original assertion passes; if the preexecution SQL fault is added, only GREEN will be remembered, and RED will not be replaced. |
| Office authored inventory | New recurrence missing list 1 fail; subsequent positive examples also expose the previous A21 eight missing list source codes | Explicit complement list, no approval generated; final full suite 296/296 |

Final: eight complete Core/Daemon files **184/184**，fail/cancel/skip 0、actual exit 0；packaged-source input full suite **296/296**, fail/skip 0, actual exit 0; Core/Daemon build and final typecheck actual exit 0. 54 pure computing use cases are included in 184, and the number of repeated runs is not accumulated.

Final log:`a09-final-matrix-green-20261013.log`、`a09-final-inventory-green-20261013.log`;16 source/test freezes:`a09-final-source-freeze-20261013.txt`. Intermediate 134/132/2, 182/181/1 and all original RED/fixture faults are retained and not rewritten to pass first time.

## Acceptance and follow-up

The packaged test uses real esbuild, source code hash and missing/changed input rejection chain; Native compiler/codesign only has synthetic fixtures, the product is not executed, and cannot be passed by pretending to be packaged GUI or Office native.

The final incremental independent review for those who have not implemented it has been completed:`a09-final-independent-review-20261013.md`，SHA `13379c8cf5c2a0e400a647fc8087529b6d2641a24f5d2be72499b734c2078a95`，`PASS_SCOPED_WITH_LIMITS`、`approved=false`; 16/16 The frozen input is consistent and there is no remaining confirmed finding in the range. The reviewer reads back Root's actual logs, and no one reruns the test.

The next step is limited to commit/remote draft backup, and then handles the controlled integration of the main lock file, unfinished items such as A11 upper API, specific Office user approval and fresh macOS joint acceptance. Existing approved does not cover new modules and new hashes, and is not automatically refreshed; the saved results are subject to the connection entrance and live PR head.

This bounded design has no new product decisions to be made by users; partial GREEN does not replace the complete packaged acceptance threshold, and failed PRs are not merged.
