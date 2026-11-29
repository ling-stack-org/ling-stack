# H09 dedicated QA producer: implement checkpoints

The only implementation tree:`ling-e6-continuation/ling-stack`;branch `codex/e6-safe-continuation`。
Basic submission:`7e6fb06f`. This record does not represent production enablement, real provider, artificial OS, or macOS GUI acceptance.
See Policies and Module Boundaries[detailed design](../../../design/platform/evaluation-qa-producer-detailed-design.md)。

## Implemented internal links

- 159 sidecars: fixed QA namespace, sealed config batch, explicit desensitization review enrollment, request ledger.
- Atomic quota/admission and final state/receipt; batch 3, rolling 24 hours 12, clock high-water, single owned lane.
- No refund, no automatic resend unknown; request quarantine across boot without drain; explicit write-off to retain audit reference.
- Independent non-streaming OpenAI-compatible transport, private prepared/owned batch/receipt, single fetch, retry0,
  redirect is disabled, full input/response upper bound, no AgentSession is established, tools or compression are not started.
- The original usage is separated from the model score; the unknown amount remains unknown, the results remain unverified, and the 137 grade is not modified.
- Credential rotation does not reset the durable request quota; D1 certificate, actual provider/address and configuration must be consistent.
- The worker does not register for production. The original limit1 of ordinary executors and ordinary Run/source/grade/quota remain unchanged.
- The Office fixed list explicitly adds 12 authorized inputs (11 reachable runtime, 1 type-only contract);
  Source-only acceptance is separate from native/codesign/GUI.

## Defects and corrections confirmed in this round

1. Cross-boot quarantined completed-undrained requests cannot be explicitly written off: true Core RED→GREEN saved.
2. Fixed 100 normal/old batch queue prefix causing permanent starvation of the current QA: Change to SQL to first filter owned batches and then LIMIT,
   Narrowed ports, compound index, EXPLAIN, and prefixes with more than 100 items are returned, and the original 158 claimCAS is retained.
3. Finally, the generation callback can re-enter and change the lane/lease: after the callback, the clock/re-examination admission will be taken.
   Only fetch after last abort check; reject path requires true HTTP0.
4. D1checker is miswired with the actual address: providerId/baseUrl/api/model bound to originalProvider,
   Mismatches are rejected when the checker is created, and neither batch/request nor HTTP are incremented.
5. Reentrant unnested BEGIN within the final synchronization transaction: the complete response has been verified and the atomic commit successfully wins;
   Cancellation or commit failure before the transaction remains unknown. The real Core transaction callback returns and is not successfully replaced by mock.

## Current received final state and scope to be inspected

The receipt is at `output/e6-20260928/`;Old failures and intermediate receipts are not overwritten.

- Core before selector increment: 63/63 for each dual Node, Core full2755/2755, actual exit0.
  After the source code is incrementally changed, the full version only belongs to the freeze at that time and cannot be used as final full evidence for the new selector.
- `h09-qa-office-required-twelve-green-20261010.tap`: static list 1/1, exit0;
  Only confirmation that the explicit manifest contains 12leaf, not the actual esbuild/native or GUI.
- New selector dual Node 67/67, final Core total 2759/2759, Daemon/old worker dual Node 109/109,
  Root combines double Node176/176, both of which have received true exit0. Root uses a combination of real-time SQLite and owned loopback HTTP.
- workspace CI typecheck scripts actually exit0; Desktop full 2046pass/3Windows-onlyskip, exit0.
- Office's first real source-only result was 186pass/2fail among 188 items: mistakenly only`export type *`The contract requirements are
  executable runtime input. After accurately separating the type-only list, 188/188, exit0; the source still retains all digest/
  mutation/source-absent rejects verification, does not delete protection, and does not add false runtime exports. The first failure log is retained.
- The three real esbuilds all have 4009 runtime inputs, 1173 authored workspace inputs, and 0 workspace dist;
  The captured 11 new runtimes matched the final 31-source/test manifest with a type-only review SHA.
  The native compiler/codesign is still synthetic, the bundle is not executed, and no formal approval or GUI evidence is generated.
- The final total of the isolated Daemon is 4016/4016, 0fail/cancel/skip/todo, and actualexit0 has been received; session82634 has ended.
  Isolate home/defaultworkspace on a process-by-process basis, without changing the old real database or relaxing migration verification; no more polling/rerunning.
- Real grader completion request 0; authorized model directory HTTP 200/36 item, not the actual model score passed.

## Next unfinished link

After completing the current internal freeze/joint post-test, independent review, source-only list verification and scoped local saving, enter the complete
Manual 160/Main intent→OS→Daemon append-only adjudicate/correct/revoke/audit.
Cannot use IPC token, username, teammateId or`authenticated=true`Impersonating manual authentication.
Create real Provider and new owned QA macOS12 cases subject to this quota, retain the old history, and do not collect daily conversations.

Formal Office source approval/isolation Keychain, Mobile native compile/sign/install and overall macOS acceptance
Still not finished. The H10 root budget is an independent selection, the H09 budget is not applied, and dynamic children are still not enabled.
The root checkout will not be changed; the independent writer document will not be changed or staged; without push/PR/merge authorization, this slice will only be saved locally.

Receipt index (relative to the above output/e6 directory, unless otherwise noted):

- `h09-qa-core-selector-node22-20261010.tap`、`h09-qa-core-selector-node24-20261010.tap`。
- `h09-qa-core-selector-final-full-20261010.tap`：2759，actualexit0。
- `../h09-qa-model-verification-receipt-20261010.md`:author build/narrow RED→GREEN terminal metadata;
  It is not a complete raw log, and the missing initial stream is not reconstructed.
- `h09-qa-joint-final-node22-20261010.tap`、`h09-qa-joint-final-node24-20261010.tap`: 176 each.
- `h09-qa-office-source-final-20261010.tap`: true type-only error RED;
  `h09-qa-office-source-final-green-20261010.tap`：188、actualexit0。
- `h09-qa-desktop-final-full-20261010.tap`、`h09-qa-workspace-types-final-20261010.log`。
- `h09-qa-daemon-isolated-final-full-20261010.tap`：4016，actualexit0。
- `h09-qa-final-source-20261010.sha256`: 31 copies of final source code/tests, check OK one by one.

## current verdict

159 dedicated QA internal implementation, abnormal path and full regression passed; the same harness independent review has no remaining confirmation P1/P2,
Not an external Claude review, real provider or GUI. 31 copies of source code/tests and 4 copies of designs/checkpoints are saved as scoped local.
Does not include independent writer documents. There are no pending items in the user policy for this slice; the next step is to complete the authorized 160 manual links.
The overall H09 and the overall goal remain active, and there is no production registration, push/PR/merge.
