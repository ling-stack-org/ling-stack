# Separation of approval results and execution life cycle

Status: 2026-10-26 Source code repair and automatic regression have been completed; subsequent re-verification of the packaged GUI is currently pending.

## real question

In the real rejection case of A-01, Host action, approval, and checkpoint are all `denied`，
No commands prepared/settled, output or files, and no retries. The client displays the command line as `Failed`。
The root cause is that the canonical projector aggregates `denied/expired` mapped to `failed`，
The shared fact row only gets the collapsed execution life cycle and cannot retain the approval results.

## contract

- `ConversationTimelineItemBase.approvalOutcome` Save only Host's `denied | expired`。
  action must be present at the same time `approvalId`; Standalone supplemental approval uses its own authoritative ID/status.
- This property is a derived view and does not add new SQLite fields or tables, does not write back history, and does not create permissions or operations.
- lifecycle is still not successful `failed`, terminal evidence, fan-in and batch isolation rules remain unchanged.
  "Rejection" cannot be regarded as a failure to execute the command, nor can "not executed" be regarded as completion of the entire task.
- standalone approval `decision` Map from original state.`expired` not reduced to `denied`，
  ordinary `failed/blocked` User rejection is not inferred.
- only `TimelineFactRow` Prioritize explicit `Denied/Expired`;Commands, files, tools, approvals
  and normal/private chat/channel/sub-Agent are all reused without adding special cases for each surface.
- Does not generate spurious model endings. When there is no model text, the existing Host generic failure text is still Host status,
  No claim is made that it is a true model summary of agentMessage; this time only an explicit expression of the atomic approval fact is restored.

## Verification and follow-up

- Permanent return:`apps/web/test/approval-outcome.regression-1.test.mjs`, use true canonical
  projector and React SSR renderer, no calls to models, runners or real databases.
- 9 fail/1 pass before repair; adjacent raw-decision check also reoccurs expiry→denied and generic failed→denied.
  After revision 11/11, Core UI full set 197/197, Web full set 858/858, Web typecheck and diff-check passed.
- Four source code/test freeze inputs completed independent read-only differential review, with 0 identified issues.
- The real original case, screenshot/AX, read-only Host and non-overridable failure judgment are located locally
  `output/e6-20260928/a01-deny-packaged-live-20261026/`; Source code repair evidence is adjacent
  `a01-deny-outcome-repair-20261026/`. These native products are not included in public submissions.
- The subsequent new package will only open the original A-01 history for read-only, check "rejected" and the marker still does not exist; the original command will not be reissued or approved.
  The automatic return of expiry does not replace the real clock expiration acceptance; R-02 is truly disconnected, and other P3/P4/P5 are still open.
