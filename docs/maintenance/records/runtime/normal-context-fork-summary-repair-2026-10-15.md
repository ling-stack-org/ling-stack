# Normal context: TerminalReport fork and summary rebuild fix

## Scope and immutable boundaries

Continuation of packaged acceptance A14/B-007 after full text independent review; baseline is merged `f806aa8d`。
This group does not rewrite sessions, provider sessions, report publishing or permission mechanisms, does not add new tables, and does not modify daily history.
UI and packaged macOS acceptance are independent of this group of source code regressions and cannot be replaced by regression passes.
The main CI is not queried, enabled, or waited for according to the user's decision, and is not used as the threshold of this group.

## A14: Legal report types for freezing fork history

When reading the normal session history, the Host has verified the report's published Item, belonging workspace/thread/Turn,
effective generation and evidence fingerprint. hydrator is generated from these facts:

```text
origin = terminal_report
role = context
turnId = the reported Turn
reportId = the TerminalReport record ID
sourceRefs = one canonical conversation_item reference
```

`reportId` It belongs to a different identity than the published Item ID and cannot be required to be equal.
The fork validator should accept this exact variant while maintaining field closure, non-null identity,
Legal Item sequence/revision and single Item ref. The report cannot be converted into assistant narrative,
It also cannot accept any origin or run/tool ref due to the new variant.

Branch creation is still completed within the original transaction; capture failure leaves no child or seed.
The child branch reads the frozen payload and does not recapture due to subsequent parent history changes, nor does it inherit execution permissions.
Budgets are still selected as full groups, and summary overrides and budget omissions cannot truncate the report or change the original grouping.

First real comeback: official `processTurnTerminalReport` Publish the historical report and follow the final state Turn
HTTP fork route returns `409 normal_fork_context_invalid`;child/seed is zero before and after failure.
The original log is saved in `/tmp/ling-a14-b007.UEzCk4/a14-first-red.log`, not hand-made report JSON.

## B-007: Full history monotonic version distribution

The existing unique key is `(thread_id, segment_id, version)`, excluding scope/status.
The old implementation calculates the version from the current active record, and the old version will be reused after the active is corrected and invalidated;
Different scopes of the same segment may also be assigned the same version.

In the original `BEGIN IMMEDIATE` After passing the existing access and source/assignment/active fence,
Read all status/all scopes of the same workspace/thread, NULL-safe and segment:

```sql
SELECT COALESCE(MAX(version), 0) + 1 AS version
FROM conversation_context_summaries
WHERE workspace_id = ? AND thread_id = ? AND segment_id IS ?;
```

Continue to supersede only the active predecessor of the same scope. invalidated The history keeps the original bytes,
Do not fake supersedes relationships; late results continue to be returned `discarded_stale`。
Failure of INSERT must be rolled back as a whole, and the superseded old active or half of the new digest cannot be left.

First real return: public commit v1 → public assignment move → invalidated → fresh fence
Rebuild, triggering the above unique key conflict; the original log is `/tmp/ling-a14-b007.UEzCk4/b007-first-red.log`。
After minimal repair, the actual number of complete related files of Core/Daemon is 31/31, with zero fail/cancel/skip/todo and exit 0.
Contains multiple rebuilds, cross-scope, NULL segment, double Store late results, and complete rollback of two INSERT failures.
As well as the coordinator's new checkpoint and non-resurrected content that has been removed from the topic.

## Final source code verification of this group

The nine related packages were compiled successfully fresh first; after the two minimum products were repaired, Core / Daemon were compiled successfully again.
A14 new files complete 41/41 (eight main tests, 33 negative example tests), B-007 two complete files 31/31,
Eight complete adjacent files 99/99, all three batches have actual exit 0, zero fail/cancel/skip/todo.
These are three independent commands, not a full repository test; intermediate or overlapping results are not accumulated.

The original failure and final success logs have been copied to `output/e6-20260928/a14-b007-20261015/`。
3,147 items of Core/Daemon source+dist have consistent hashes before and after execution;
All 13 quarantined guard files have zero cumulative network/keychain attempts.
Reviewers who have not participated in the new part of this product or test have completed the limited incremental independent review, and there are no remaining confirmed issues.
receipt `output/e6-20260928/a14-b007-final-independent-review-20261015.md`，
SHA-256 `930cc16a005cd9b003485f77a4e89c18eb5fd0b766de412fcda0c44f30dc3ddb`。
This independent review only covers the listed increments,`approved=false`, not Office or GUI approved.

Follow-up continues with A15's SSE/RPC WebSocket outbound backpressure and lifecycle boundaries.
Office affected input and specific user approval, new packages and packaged acceptance, real GUI acceptance still need to be closed separately.

There are no new pending product design choices; the specific review and approval of Office is still an independent threshold, and approval is not automatically generated.
