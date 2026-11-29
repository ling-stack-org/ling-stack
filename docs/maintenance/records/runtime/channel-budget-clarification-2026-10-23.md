# packaged acceptance P3: channel budget and clarification failure fix

Scope: Real C01 failure fix within packaged acceptance private branch. Isolate QA only, not collaboration success, merged, or published records.

## Real Failures and Sources of Facts

channel `channel_dac98dcb-eb5f-49ce-9198-1d167b80daf5`(packaged acceptance-C01 Qinglan Collaborative Acceptance 20261023).
Run package ASAR `114ddf774501da14eb9df2035b21a10533e62f2cb688f0ab2a6f0283c801d3a0`，
This page and the first three private chat fixes are not included yet.

1. first round `turn_036320fa-e7a0-404c-aba6-933d09a75da6` Blocked before budget admission, workflow not created.
   The output upper limit is 8192, and the window is not configured, but the conservative 8192 window is marked as known; the output and 512 overhead are reserved.
   And artificially fill in the 1024 input space. Enlarging the window or resubmitting cannot be regarded as source code repair.
2. Lowered the output cap to 1024 via the real GUI, leaving the window empty; and moved the channel to local QA workspace,
   Open the reading/writing/command tools required for the task. second round `turn_09585fe5-c8ef-4290-85c0-315853b2649c`
   Still no workflow: model clarification `qaCliCommand` The field does not appear verbatim in the Chinese question, and the verification throws an error.
   Reduced to normal toolless recovery. There were other reasons for the same in the first round `originalInputPaths` Checksum error.
3. The second round of normal reply Run `run_f9b4caa7-9038-44bb-b54e-8b3cfb9e4c30` Although succeeded,
   It only proves the end of the reply, not the execution of the two required participants. C01/F01 still fails and cannot be counted as fan-in success.
4. UI’s “web_search 8 sources” is not a forgery: the old package does Host web prefetching on an explicitly “off the internet” task.
   These facts are in the WorkUnit runtime events, not the model tool events for that Run.
   `work_unit_9c2faf93-8137-4518-bbe3-7aca6ef40432` There are 3 progress events and 1
   `web_evidence_recorded`(8 return sources). Simply looking at Run's empty tool list previously was not enough to infer that there were no outbounds.
   Limited negative statement prefetch fix see [Private chat QA fix](private-conversation-qa-repairs-2026-10-23.md), still need to re-inspect the new package.

Read-only evidence is located at `output/e6-20260928/p3-live-20261023/`：

- `c01-budget-and-intent-host-capture.json`: Original two rounds, intent reason, empty workflow and Run event.
- `c01-workunit-web-evidence-20261023.json`: Complete Host prefetch facts, SHA256
  `5856e9ed7a9df12afdb81f6c6e0a8882a01c8d6d8a0722296a6a7fdb5fe01a6a`。
  The capture script only reads the existing API, no longer calls the search service, and does not modify the SQLite history.

## Restoration Deed

### Window and output are modeled separately

- Just setting maxTokens does not represent a known contextWindow. Window along true template/family/conservative source estimates,
  Preserve legal runtime downwindows; explicit output reservations cannot be lost because confidence is not known.
- input space `max(0, window - output - overhead)`, there is no fictitious minimum capacity.
  Used when output exhaustion window `output_reservation_exhausted`, prompting to lower the output upper limit or fill in the verification window.
- Input sizes less than 1024 do not initiate digest maintenance requiring a minimum of 1024; this is not a bypass for reply admission.
  Final render inputs and SDKs must still pass strict capacity gates.
- The necessary dependencies of the workflow must be retained even if they are compressed; if they cannot be put down, the Host will be blocked and the execution cannot continue after losing the dependencies.
- The create/PATCH/import token fields must all be positive safe integers, and the explicit output must be smaller than the window.
  import must verify the final combination after catalog enrichment and inheritance of existing values; the entire batch is verified first and then written.
  An invalid successor cannot cause the predecessor to be written or start a background Provider check.

### Clarification is a structural deficiency, not executive authority

- `missingFields` is audit data, and question is a localized product question; fields are no longer interpreted as regular rules or requirements.
  Chinese/French questions contain camelCase/English internal names. Host cannot rely on a limited vocabulary to prove natural language semantic relevance.
- Keep non-empty, legal schema, and unique field verification after trim; clarification with execution is not accepted.
  Repeated fields are rejected before any questions are written to avoid orphan questions contaminating subsequent playback.
- Ordinary content questions cannot be converted by the model to request local targets; reply/no_The toolless fallback of reply does not add execution rights.
- clarification does not generate Task/Run/proposal or permission changes; it is the same as sourceItem to replay and reuse the original issue and decision.
  Subsequent actual execution still goes through the complete operation graph, current-source, owner, dependency, tool and approval binding.
  This time, source verification has not been relaxed, and keyword automatic execution has not been restored.

## Verifications run

- Five new red tests were added to the original budget; real HTTP small window/exhaustion/workflow compression ended up being 9/9.
- The two adjacent assertions of the old 1024 input floor have been revised to exactly 512 according to the fixture, and the outputs 1024 and overhead512 are asserted simultaneously.
- import real HTTP red test proves that after raw verification, the inherited value can be written into invalid combinations; after repair, the saved value inheritance and catalog will be overwritten.
  Complementary value, invalid successor is not partially written, zero provider check.
- Core and Daemon are compiled and passed; budget/save/import/runtime/summary related final 82/82, 0 fail/cancel/skip,
  `p3-provider-budget-final-regression-20261023.log`. The failure logs of 2 items among the previous 81 items are retained and not overwritten.
- The valid fixture of clarification failed Red Test 5 (the failure log of another incorrect fixture is not used as root cause evidence);
  After the repair, there are 9 new items and the operation source/owner/command/content boundary totals 45/45, 0 fail/cancel/skip,
  `p3-clarification-green-20261023.log`。
- All subsequent SQLite/Daemon tests run on new `/private/tmp` Run under Ling home/default workspace,
  Do not migrate the real database and do not weaken the migration guard.

## Unfinished and continued

clarification The differential independent review has been completed, and the selected range has zero confirmation finding; independent isolation regression passed 45/45.
Two additional consumer gaps recurred in the independent budget review, which have been repaired. The final difference review has zero remaining confirmation issues:

- The unsafe integers of the old preset are still marked as known in Core, and the input may become safe after subtracting the reservation.
  Core token parsing now only accepts positive safe integers; verify the window, output, overhead and input at the same time before calling.
  input cannot exceed the actual available capacity. The two new red tests have actually failed and passed after revision.
- The zero-budget intent/auto-route still calls the adapter, and the retry/graph fix does not separately verify the actual request.
  Now uses the same access for the actual system+prompt before each runTask; typed Host budget error
  Retry without entering Provider context-length. Real input budgets less than 1024 do not start summary maintenance,
  Existing summaries/minimum projections are still subject to final admission, without fictitious capacity or weakening of the coordinator's original contract.
- new `channel-selector-budget.test.mjs` The 7 valid fixtures are all red → all green, covering the first time, lowering the window and retrying.
  rendered system, image restoration and small-budget maintenance. Fake pass caused by failure to restore check after early fixture update Provider
  Corrected, the original log is retained but will not be used as causal evidence; the valid log is`p3-selector-budget-causal-red-20261023.log`。
- In the end, this group had 28/28, zero failures/cancellations/skips, actual exit0,
  `p3-budget-review-green-20261023.log`; Adjacent HTTP/summary/channel integration is still in a single column, and does not pretend to be passed through the entire tree.
- Subsequent adjacent channel integration 68/68, HTTP/Provider/runtime/summary73/73 are all actual exit0, no skip.
  After adding the real local HTTP entry, the clarification returned to 10/10, the canonical assistantItems have been submitted, and there is no Run/Task/
  workflow/proposal; SDK/Provider is still an isolation stub, not a real model or GUI.

Independent review of new findings requires separate repair and directed regression, and old input hashes cannot be used.
Another session is still synchronously sharing the activity UI; it freezes the overall input and new QA package only after it has finalized.
New package re-inspection, private chat approval/diff/offline, channel clarification and local collaboration, and then continue to complete the C/F/recovery/Office matrix.
No more sending C01 repeatedly with old packages and expecting the source code fixes to take effect.

N03 has reopened the history through the real GUI and continued the 11th round of restricted plain text tasks: Qingtong-47, 137 yuan, November 6
All are correct, 38+47=85, balance 52; there are no execution actions in the whole session. Host capture
`host-lineage-2026-10-23T14-12-37-312Z.json`，SHA256
`ed00c09da32ce9effc636b127b7e4d7442bacf7de0d5f86fc82fd2f3f11b33bd`。
The failure of the original 6th round Provider is retained, and the eleven rounds are not claimed to be successful without interruption; this example does not prove that all historical facts will never be lost.

H09's CPA hard output cap has not yet been proven, the pilot is not run, the shared CPA is not changed, and the GUI maxTokens is not set.
Treated as a hard upper limit for real transmission. The overall target is still active and PR/merge has not been executed.
