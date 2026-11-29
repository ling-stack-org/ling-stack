# B-012: Trace tool sub-span uses complete canonical action

Status: Implemented and passed limited regression, narrow review for products that have not yet been implemented. Effective first RED 20/20 failed, actual exit 1; the last four complete Trace files 25/25, actual exit 0 (including real denied approval), zero fail/cancel/skip/todo. contracts/Core/Daemon fresh build each actual exit 0. Master CI is deactivated and not queried or enabled. This design does not change session, Run completion, TerminalReport, or multi-agent fan-in; it is not GUI, Office, or packaged acceptance.

## 1. Confirmed reachability chain

- `packages/daemon/src/server/router.ts:1161` call `/traces` collection handler；`:1176` call `/traces/:traceId` and `/traces/:traceId/spans` handler。
- `packages/daemon/src/features/runs/traces-routes.ts:113` of `buildRunTrace` Find the Store through the real Registry, read the real Run, and then call the Core `projectLingTrace`;Thread entry is `:85`。
- `packages/api-client/src/endpoints/runs.ts:191`、`:207`、`:211` Expose list/get/listSpans respectively. This search did not locate the actual renderer caller for the current web, and the fix cannot be claimed as a reproduced GUI fix.
- `traces-routes.ts:158` Only the first 1000 RunEvents are read; the actions of Run trace are only taken as 500, and the thread actions are limited by the thread/workspace 500 window.
- `packages/core/src/runtime-trace-projection.ts:26` Use global toolCallId Set across Runs;`:74` As long as the raw window appears with the same callId, the complete ExecutionAction is skipped.`:120` Then use raw start/end to re-determine successfully, but it does not comply with canonical's accepted lifecycle/fence.
- `packages/daemon/src/features/runs/execution-actions.ts:121` Already `listAllExecutionActionsForRun`；`:615` AfterSeq has been used to read 1000 pages per page. Same as Run. The action itself has been covered by the old fix, and there is no need to reimplement the action state machine.
- `packages/core/src/storage/sqlite/run-event-store.ts:97` The real paging query is the same as Run, seq ascending order,`seq > afterSeq`; 1000 is the upper limit for a single page, not the total historical upper limit.

Therefore, when the first window contains start and terminal after the 1000th item, Trace will cover the complete terminal action and mistakenly retain the running sub-span. Reusing callId across Runs will also incorrectly cover another owner's action. The real route clearly transmits Run/thread status, so this defect does not equal an error in determining whether the entire task succeeds or fails.

## 2. Minimum implementation boundary

1. Daemon calls the existing `listAllExecutionActionsForRun`. Run trace no longer relies on the 500 window; thread trace takes the complete canonical actions for the selected runs run by run. You cannot first check the workspace 500 and then claim that the selected run is complete. The thread's Run selection window is still the existing API boundary and does not expand to the entire history of the entire thread.
2. Core preferentially casts tool/external action spans from canonical actions. Relevance uses at least `[runId, toolCallId]`, use stable action.id for independent actions; do not use global callId, nor change the approved approval/tool ​​logical lifecycle merge results.
3. Raw events cannot override canonical status, receipt, or time. Real HTTP object facts can come directly from the paged canonical action, without having to re-evaluate the raw results of the first window. Retaining raw-only pure projector calls must output explicit structuring `partial`/`raw_event_fallback` Source tag, raw isError cannot be used as Host to confirm success; the tag is exposed through the Core type and trace contract. When a complete canonical match exists, no additional fallback span will be generated with the same logic tool.
4. Non-tool diagnostic spans continue to maintain existing semantics. This item does not rewrite the full paging of runtime-event, transition, and intervention, and does not describe their windows as full coverage of the entire Trace.`complete` Action projection override for selected Run only.
5. span reserved `executionActionId`, run/workUnit/attempt/workflowStep, etc. already have real lineage; the original text of raw payload/command/result must not be stuffed back into redactedAttributes. When source records are required, only keep the accepted structured source reference, and do not mix in diagnostic sources to risk final receipts.
6. The end time of the object span is canonical completedAt and is not filled with approved/resolvedAt, Run endedAt or generatedAt. Approval span itself still uses resolvedAt. Cancellation/failure but no real tool end receipt is allowed when no endedAt;terminal run adjudication does not commit the tool to physical stop.

No new SQLite tables are added, no history is cleaned, no arbitrary total caps are increased, and Trace is not allowed to become tool-complete or fan-in authoritative. Maintain stable action/span identity to avoid repeated display of the same logical action due to switching sources.

## 3. Return acceptance contract

- Isolate real SQLite/Registry, legitimate production Run and real router HTTP: more than 1000 events, start on the first page, terminal on the next page; both getTrace and listSpans read accurate canonical status/time, or explicit partial, rather than undeclared running.
- If a single Run exceeds 500 actions, verify that the complete actions are not truncated by the end window; multi-page reading cannot be mixed across Runs.
- If late/duplicate raw failure occurs after canonical accepted success, the tool must not be changed to failure; raw end must not be forged after terminal fence completedAt.
- The two Runs reuse the same callId and have independent parent, status, and executionActionId respectively; the raw fallback of one Run does not inhibit the other Run.
- Failed, canceled receipts without physical termination, approved follow-up runs, pending/denied approvals, normal short flows and repeated HTTP reads all follow canonical status and time semantics.
- Pure projector's events-only input is explicitly partial; empty input, yielded thread, privacy redaction and deterministic ordering original positive examples are retained.
- No forging Store/listEvents, no raising limit stubs to prove fixes, no writing to user databases, no claims of packaged App or GUI acceptance.

Test freezes, active REDs, product fixes, and limited GREENs have been completed accordingly. The original first run command splicing exit 127 is a running configuration error and does not count as business RED; the historical log is retained. The final log is `output/e6-20260928/b012-canonical-trace-neighbors-final-20261016.log`;The first round 24/24 and the newly added denied 25/25 will not be added repeatedly.

## 4. Investigate Snapshot SHA-256

| document | SHA-256 |
| --- | --- |
| Core runtime-trace-projection.ts | `080073d57ee2f86c3e2297f6f2b6cbbe1c7396bba9daecdb6599d65ca40f9d09` |
| Core runtime-trace-types.ts | `ef6b4ca9274dc3d02e0c0ab7950cdda157c594ad04185563509c829a0808ffce` |
| Daemon traces-routes.ts | `a884feaba263d0d8ea1caf3bd1d9c19bf0dd5e758b8ce02f6e4fd0c23c5b5863` |
| Daemon execution-actions.ts | `5939e0ab49b103f025cd51dcfdc6d8e87e73695fa63677ef88af9baabbfe7349` |
| Core run-event-store.ts | `32f8d580385aa680bd6711296f6b2ab5c5a6508b11b37071cc0a38c10f046242` |
| Core runtime-trace-projection.test.mjs | `5c56af802db97aa414ace9b73014e16855346037595e5e9e2e4d89f1c5f8d2bb` |
| Daemon runtime-traces-api.test.mjs | `f2650d2867d2ecbaf860d16c82ceb75c64b5bbe877b1ae57f1476686ecdcf5f2` |

Pending design choices: None. Core/contract has been used uniformly `evidenceCoverage.source/completeness`, keeping raw-only non-authoritative contracts. independent review report `output/e6-20260928/b012-canonical-trace-independent-review-20261016.md` SHA `3b5d5d64622c59d4e6028f137fd8e89506f1733d753872b8bd355ba17eac5ba1`,in conclusion `PASS_SCOPED_WITH_LIMITS`, no confirmation blocker,`approved=false`, Root has read/hash the full text. Section 4 retains a pre-implementation survey snapshot, not the current product input hashes. The actual installation package/GUI and final review are still subject to independent verification and will not be automatically approved due to this narrow review.
