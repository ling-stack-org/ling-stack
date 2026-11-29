# TerminalReport: Select submitted evidence and published results separately

## Problem has been reproduced

Generation 2 of R11 has actually been released canonical `terminal_report` Item; then restore the generated
generation 3 has submitted fallback, but due to `source_turn_conflict` Not published. The default collection query only presses
Latest committed/fallback selection, causing generation 2 to be obscured; frontend correctly rejects no matching anchors
Generation 3, in the end, there was neither finishing nor change cards. True GET-only captures 177/178 Retain original evidence.

## contract

- `effectiveOnly` The original internal semantics remain unchanged: select the latest committed/fallback for each source.
- Add internal `publishedOnly`: There must be an exact matching committed canonical result Item.
  At the same time, verify the workspace/channel, thread/turn when it exists, the original user source Item ownership, and the payload
  report/generation/source/fingerprint/outcome; only accepts those without private owner `channel`/
  `thread_participants` Visibility, private/operator-specific anchors do not participate in presentation. Alone `result_item_id` Cannot prove release.
- Combination of two options: select only the latest generation in the published collection, filtering and deduplication before LIMIT.
  Unreleased/broken links/wrongly anchored new versions cannot obscure the last truly released version.
- Common/channel default report collection and common context fact selection using combined queries;`includeHistory=true` remain
  Unpublished audit history has been committed, details and coordinator recovery policy unchanged. The original result item verification of ordinary session details will not be relaxed.
- Approval of post-commit receipts still reads the latest committed evidence and requires corresponding publication certificates; old reports cannot be replaced
  Verification of whether the current approval effect is completed.

## Things not to do

Do not modify the release/settlement transaction, do not allow successful Turn re-settlement, do not reopen successful Turn, do not automatically replay the tool,
No real history is written, no anchor points are created, no orphan reports are deleted, no UI exact-anchor guard is relaxed, and no new tables are added.
Successful Turn and final state content modification require an independent non-re-settlement release contract and are not included in this fix.

## verify

Native regression via real SQLite, real publishing portal and temporary Daemon HTTP routing coverage: publishing failure retains old results;
Dangling/error marker; pre-LIMIT filtering; release replacement of legal blocked→retry→success; normal and channel lists;
If there is no release record, it will be empty by default; all versions will be retained for auditing. Fake model/synthetic run is not a live model or GUI acceptance.
After modification, R11 must be opened read-only with the exact successor QA package to verify the closing and change cards without re-executing its tools.
