# Mainline and WIP liquidation records for more than ten days (2026-09-19)

## Purpose

This record fixes the baseline and boundaries of this round's implementation to avoid changing what has been entered into the local `main` The contents are repeatedly moved,
It also avoids accidentally deleting old structures in the current dirty workspace or directly mixing them into the new mainline.

## Git baselines and protective boundaries

| project | value |
| --- | --- |
| new development branch | `codex/ten-day-wip-cleanup` |
| new branch baseline | `main@fa7783b9a2437d8e0ffa6be99d5a31b7b3decdfb` |
| new branch worktree | `/private/tmp/ling-stack-ten-day-wip-cleanup` |
| Original WIP branch | `codex/retry-report-supersession@8b259da0ff4302b97c69f9ef65e221fd108e0ee0` |
| Original WIP workspace | `$HOME/ling-stack` |
| Original WIP snapshot | 71 workspace entries: 62 modified/deleted, 9 untracked |
| remote operation | No push was made this round, no remote PR was merged, and no remote changes were made. `main` |

The original workspace is only used as a source of evidence and traceback, and no branches, resets, cleans, batch stages or commits are performed on it.

## Contents already in local main

The following main lines are no longer copied from the original WIP:

- Continuity / typed transcript / canonical timeline；
- Ordinary conversations, private chats with teammates, and channel sharing Timeline projection;
- ExecutionAction、tool evidence、source refs、batch/disclosure；
- Harness durable continuation、Attempt fence、restart recovery；
- Automatic approval, approval recovery, command rules;
- TerminalReport atom evidence, retry/failure lineage;
- Multi-Agent fan-in and evidence verification;
- Channel tool allowlist, command approval settings and common session approval projection basis;
- Related localization, root `package.json` and design documentation.

The following untracked files in the original WIP are related to `main` The content is completely identical and shall be regarded as a duplicate copy and shall not be transplanted again; among them
`RuntimeApprovalDialogQueue` It is an old experiment in the baseline that has been replaced by subsequent Composer design and is not used as a new entry:

- `apps/web/src/features/approvals/RuntimeApprovalDialogQueue.tsx`
- `apps/web/src/features/workspace/ChannelExecutionProposalEditor.tsx`
- `apps/web/e2e/ui2-channel-proposal-input-migration.spec.ts`
- Five Codex/typed-transcript/harness/sandbox design documents

## Unfinished content that needs to be continued in a new branch

### 1. The three session approval entrances are unified (this branch has started to be repaired)

baseline `main` The real wiring is:

- Ordinary conversation received by mistake `RuntimeApprovalDialogQueue`；
- Channels and private chats with teammates are still available `RuntimeApprovalComposerGate`；
- old `ConversationDecisionGate`、`RuntimeApprovalComposerGate` and
  `ChannelExecutionProposalComposerGate` still exists;
- `ChannelExecutionProposalEditor` Exists, but the channel proposal projection with the current typed timeline does not yet exist
  Complete the closed loop.

This branch has switched back to normal sessions `RuntimeApprovalComposerGate`, and delete the remaining old
`RuntimeApprovalDialogQueue` accomplish. Three sessions now reuse the same runtime approval gate and unique
control owner; the channel still retains multi-Agent participant semantics, and does not mistakenly project channel-specific proposals to ordinary conversations or private chats.

The global approval Dialog is no longer introduced here: it will grab focus, change the Composer height, and interact with Codex-style
Session-owned gate conflicts with existing return contracts. Real blocking approval is still only in owning session
Composer slot display.

### 2. Channel proposal decision-making entrance audit

Original WIP's `ChannelExecutionProposalDialog.tsx` exist `main` does not exist in the file and cannot be restored directly. existing
`ChannelExecutionProposalComposerGate` Already reused `ConversationDecisionGate`, and the channel returns to the contract
It is explicitly required that the proposal only replaces the Composer of the owning channel. The new branch does not reintroduce the central Dialog to avoid and
Runtime approval forms two control owners; in the future, only the stale/concurrent decision and proposal of the proposal will be completed.
cancel and participant isolation return.

### 3. Principles for deleting old structures

The following files were deleted from the original WIP, but the new branch will not be deleted directly yet:

- `apps/web/src/features/approvals/ConversationDecisionGate.tsx`
- `apps/web/src/features/approvals/RuntimeApprovalComposerGate.tsx`
- `apps/web/src/features/workspace/ChannelExecutionProposalComposerGate.tsx`
- `apps/web/src/lib/runtime-approval-ownership.ts`

These deletions are only performed as separate commits after all consumers have been migrated to the new shared entry and type checks and UI regressions have passed.
They are currently `main` There is still the real code of the consumer in it, and it is not a file that can be directly judged as obsolete based on the "new design".

## Execution order of this branch

1. First audit the real route → projection → renderer → decision endpoint chain of approval/dialog and lock it
   Owner, scope and state mapping of three types of sessions.
2. by `RuntimeApprovalComposerGate` For shared shells, ensure normal sessions, teammate private chats, and channel runtimes
   approval accesses the same decision shell;
   Does not change the daemon approval contract, SQLite facts, or policy semantics.
3. Keep the Composer wiring of the channel proposal and connect to the current `ChannelWorkflowProposalCards`, keep proposal and runtime
   The boundaries of approval complete stale/concurrent decision and participant isolation.
4. Only delete old Dialog files without consumers; share ComposerGate, DecisionGate and ownership resolver
   It is not an old skeleton and cannot be deleted for the sake of "unification".
5. Run Web typecheck, related single tests, channel/private chat/normal session E2E; then do macOS packaged GUI
   acceptance. Logical test passing does not equal packaged GUI completion.

## Completion threshold

- There is only one visible approval control owner for the three types of sessions;
- Ordinary conversations, private chats, and channels all support the same allow-once / allow-similar / deny / cancel semantics;
- Channel proposals are still strictly limited to owning channel and owning participant/run;
- Approval, retry, SSE reconnect, daemon restart do not generate duplicate actions or ghost pending;
- All facts come from Host/daemon evidence and cannot be determined by ready text, batch number or UI summary;
- PRs will only be allowed to be created after Web/Daemon returns to full green and a real packaged macOS case is completed.

## invariant boundary

- The original WIP workspace is not changed;
- Do not copy duplicate files with the same name in the original WIP to the new branch;
- Do not directly modify the remote `main`, does not automatically merge or push;
- No need to remove old components to cover up unfinished wiring;
- Do not treat mocks, fixtures, builds, or reasoning summaries as evidence of real macOS acceptance.

## The first repair evidence of this branch

change:

- `ConversationHome` Share with channels and teammates in private chat instead `RuntimeApprovalComposerGate`；
- Normal conversation restarts `composerGateApprovals` Non-interactive waiting flag passed to Timeline to avoid duplicate approval cards;
- Delete old consumer-less `RuntimeApprovalDialogQueue`；
- The Daemon/API/SQLite approval contract has not been modified.

Verification results:

- Web typecheck: passed;
- Web unit test: 338/338 passed;
- Ordinary session approval E2E (Allow once, Allow similar, Deny): passed;
- Teammate private chat approval E2E (Allow similar, attribution isolation): passed;
- Channel task proposal and runtime approval E2E: passed on 3/3;
- Web UI boundary lint: pass;
- True packaged macOS, daemon restart, SSE reconnect are not yet declared complete in this record.

## Judgment currently pending

`sidebar-approval-proposal-dialogs-implementation-plan.md` Still retain the "Channel proposal use center Dialog"
slice of history, but `conversation-surface-contract.md`、`inline-runtime-approval-detailed-design.md` and
Existing Playwright contracts stipulate that proposals use the Composer decision shell of the owning channel. To avoid again
There are two control owners. This branch will take the latter one for now: runtime approval and task proposal are both shared.
Composer slot decision; only open another design change after the product explicitly reselects the global Dialog, and does not switch secretly in this fix.

## Cleaning up final boundaries after authorization (2026-09-19)

Users have confirmed that "the latest design is the main one, the old implementation can be cleaned up". This authorization only covers products that can be proven to be replaced by new designs.
WIP does not mean discarding all 71 workspace entries as a whole.

### 9 items that can be cleaned directly

The following content only existed in the original WIP workspace and has been superseded by the current mainline or Composer-owned design:

1. `apps/web/src/features/approvals/RuntimeApprovalDialogQueue.tsx`: Global approval queue,
   by owning session `RuntimeApprovalComposerGate` replace.
2. `apps/web/src/features/workspace/ChannelExecutionProposalDialog.tsx`: Center channel proposal
   Dialog, which generates a second control owner, is replaced by the channel Composer decision shell.
3. Original WIP in vs. `main` 7 duplicate copies that are verbatim identical:
   - `apps/web/e2e/ui2-channel-proposal-input-migration.spec.ts`
   - `apps/web/src/features/workspace/ChannelExecutionProposalEditor.tsx`
   - `docs/design/conversation/conversation-codex-parity-visual-spec.md`
   - `docs/design/conversation/plans/conversation-codex-style-transcript-implementation-plan.md`
   - `docs/design/conversation/conversation-typed-transcript-detailed-design.md`
   - `docs/design/platform/plans/evaluation-gap-closure-plan.md`
   - `docs/design/platform/plans/platform-native-sandbox-v1-implementation-plan.md`

Deleting these original WIP copies will not delete the latest `main` corresponding content in the old workspace; they are just untracked in the old workspace
Duplicate files. Recoverable snapshots should be retained before execution and used after cleaning. `git status` and path hash review.

### 4 items that cannot be deleted

The deletion of the following shared components by the original WIP is an incorrect replacement implementation and should be restored to the latest mainline instead of continuing to retain the deletion:

- `apps/web/src/features/approvals/ConversationDecisionGate.tsx`
- `apps/web/src/features/approvals/RuntimeApprovalComposerGate.tsx`
- `apps/web/src/features/workspace/ChannelExecutionProposalComposerGate.tsx`
- `apps/web/src/lib/runtime-approval-ownership.ts`

They still have real consumers and are the basis for a unified approval UI for all three sessions. Removing them would directly contradict the current design.

### Content that cannot be discarded in its entirety

The remaining tracked modifications in the original WIP cannot be rolled back as "Old" in one go: there are channel proposal concurrency/cancellation regressions,
Codex style transcript projection, Full Access/Permission Preset and UI acceptance use cases. They must be file by file
Check the latest `main` Report; conflicts between different designs cannot be covered up with one big merge.

## Conflict verification with the latest design

The current clean branch is based on `main@fa7783b9`, consistent with the core boundaries of the latest design:

- All three sessions share the same Composer-owned runtime approval gate; channels only retain additional multi-agent/proposal semantics.
- Facts come from Host/daemon evidence and canonical timeline, cannot be used with ready text, batch number or
  UI summary judgment completed.
- TerminalReport publication is separated from workflow settlement, and real reports of public APIs such as harness are
  Do not relax the daemon's fail-closed rule.
- The global Dialog will not be restored, the old generation will not be fully republished, and the workspace root configuration will not be replaced.

Therefore, the current 3 implementation commits of this branch have no structural conflicts with the latest design; conflicts only exist with older alternatives to the original WIP.

## Remaining workload (not 71 features)

Remaining after cleaning **5 Implementation/Acceptance Loops**, plus a PR landing:

1. **Channel proposal closed loop**: stale/concurrent decision, cancel, participant isolation, and
   The complete return of the Composer proposal shell.
2. **Codex style transcript production wiring**：`tool_start/update/end` Fold into stable action,
   command/exploration batching, activity summary and source refs in three sessions and sub-Agents
   Real implementation in unified renderer.
3. **Three session real GUI/CUA acceptance**: Ordinary conversations, private chats with teammates, channels, verification and approval, narratives, commands, files
   Unified presentation of change, copy, and closing summaries.
4. **Full Access / Permission Preset Real Experiment Collection**: Set entrance, approval strategy, Allow once / Allow
   Similar / Deny / cancel real browser and macOS packaged processes.
5. **Recovery and Release Review**：PR/CI, remote `main` hash, SSE reconnect, daemon restart, fan-in and
   The final return of the TerminalReport lineage; the Windows native sandbox does not count towards this round of macOS completion threshold.

The final completion conditions are still: the above five closed loops all have source code/test evidence, and there is at least one real packaged macOS
GUI evidence; otherwise it can only be called "design completed" or "logic test passed", but not overall completed.

## Root causes and solutions for remaining Packaged Continuity failures

After fixing the restricted-command helper for the first time, the last failure of the packaged harness was:

```text
terminal_reports: {"reports":[]}
```

This is not a fallback reported by SQLite `effectiveOnly` Logical filtering, not packaged daemon
No report was written. Three layers of verification were performed on the same database left by the failed package:

1. `ling_terminal_reports` There is already one `status = 'fallback'`、`outcome_status = 'succeeded'`、
   `result_item_id` non-empty workflow report;
2. Corresponding `conversation_items` Already `kind = 'terminal_report'` and payload `reportId`
   consistent with the report;
3. Use current `SqliteRunStore.listTerminalReports({ channelId, effectiveOnly: true })`
   This report can be obtained by reading the same database directly; existing daemon API regressions also cover committed/fallback and
   generation filter.

The actual timing is: the Host completion gate of the workflow is submitted first `succeeded`, then
`maybeScheduleWorkflowTerminalReport` Asynchronous execution of evidence barrier, synthesis/fallback and
publication. Thus the workflow endpoint is already `succeeded` When, terminal-report collection
Briefly returning an empty collection is a legal intermediate state; it takes a few hundred milliseconds for the report to be visible from the public API. original packaged harness
Misjudg this intermediate state as a permanent failure.

The processing method is to only change the acceptance waiting boundary and not relax the daemon's fail-closed rule: harness is in the workflow gate
After success, poll the terminal-report collection until the public API returns the only succeeded report before continuing.
Check each run's `tool_start/tool_end`, terminal item lineage and SQLite integrity. This way
Preserve true asynchronous publication semantics and avoid replacing user-visible API evidence with "the database will eventually have a record".

Corresponding modifications this time:

- `apps/desktop/tests/run-packaged-continuity-smoke.mjs`: Add terminal report publication
  Bounded waiting, and it is clear that workflow settlement and report publication are two durable steps;
- daemon/core source code has not been relaxed to bypass acceptance `effectiveOnly`, fallback or eligibility rules;
- existing `packages/daemon/test/terminal-report-api.test.mjs` Verified fallback reports are publicly readable,
  Developer-only synthesis metadata will be stripped, and historical generation will only return the latest valid version.

## Packaged macOS acceptance results

Fix the harness and rerun using the real packaged app:

- App：`$HOME/Applications/Ling Stack V3 TenDay QA Fixed.app`；
- Artifact：`/private/tmp/ling-v3-ten-day-qa-package-fixed/Ling-Stack-fixed-macos-arm64.zip`；
- Report:`/private/tmp/ling-v3-ten-day-packaged-continuity-fixed-2/report.json`；
- result:`status = passed`, macOS arm64, real packaged daemon/app process.

Inspections passed include:

- Packaged app startup, daemon readiness, release migration rollback/recovery;
- SSE disconnect/reconnect, reconnect replay to `ready`；
- workflow completion gate for two required participants `verified`；
- The terminal report public API returns the only succeeded report, and `terminal_report` item lineage is correct;
- Every run has truth `tool_start` and `tool_end` evidence；
- naked-ready `required_operation_evidence_missing` block; block;
- The workspace default provider is missing and blocked and has no workflow/run/side effect;
- restart safe checkpoint、no-checkpoint interruption、effect-unknown approval recovery；
- After daemon restart, canonical replay is idempotent and has no duplicate user items;
- SQLite foreign-key/integrity, workflow/step/run/evidence/report/result-item lineage all pass.

This result only proves that the current packaged continuity and recovery link has reached the acceptance threshold of this branch and is not equal to the root workspace
All 71 original WIPs have been ported or resolved; the root workspace remains intact.

## Original WIP audit conclusion (no automatic access)

File-by-file transfer of original workspace content to local `main` After comparison, it was found that:

- Most untracked files are `main` a verbatim repeated copy of;
- The remaining UI WIP includes switching the three sessions back to the global Dialog, deleting ComposerGate, and
  `composerGateApprovals` renamed `dialogOwnedApprovals` a full set of alternatives; this is in contrast to the current
  Composer-owned contract conflicts and will not be transplanted this round;
- `packages/daemon/src/features/channels/terminal-report-coordinator.ts` of WIP will be restored upon recovery
  Re-publish all committed/fallback reports one by one, and delete the "only restore the latest generation from the same source"
  Regression testing. This will reintroduce duplicate results from the old generation, which is a rollback and will not be accessed explicitly;
- Delete from original WIP `ConversationDecisionGate`、`RuntimeApprovalComposerGate`、
  `ChannelExecutionProposalComposerGate` and ownership resolver actions, none of which satisfy consumer clearing requirements
  and new adapter evidence, explicitly not connected.

Therefore, only verifiable wiring repairs were submitted for approval in this round; the remaining WIP continues to remain in the protected original workspace, waiting for item-by-item audit.
Conflicts between different designs will not be covered up with one big merge.

## packaged acceptance follow-up verification: N05 operation diagram and approval boundaries

screenshot `N05 clean exact repro` , Ling repeatedly asked `sourceQuote`, and made it clear that "implementation has not yet started."
This is not evidence of UI loss after the command has been run: the selector can parse the outer JSON returned by the model, but the model output
`execution.operations` Missing v2 required field. Host binder correctly rejects non-source binding operation graph;
The original selector did not have a bounded fix request for this structural error.

In a standalone, complete checkout, just give `execute/workflow_proposal` One-time model fix for illegal v2 graph
Chances are, the repair results are still verified by the same strict Host binder. When the repair fails, becomes a normal reply or forges a quote,
Keep the original image and use structured clarification, and the model text will not be used to declare that it has been executed. Special return coverage "The second legal map can be entered
Binding "Second Forgery" `sourceQuote` Still Rejected" and "Repeat the bad image and only request it twice at most";
The total of the four groups of directional regression of operation binding, source, and ability blocking is 49/49 passed, and Daemon compilation passed.
After the full Daemon test was started, there were multiple sets of API use cases that had not been settled for a long time. This test run has been stopped and cannot be
Scored as a full pass. Original `/private/tmp` implement
The snapshot has 3,692 tracked files missing and 107 modified files. It cannot be regarded as a complete worktree that can be built.
Nor can these missing files be considered code to be deleted; the old root workspace WIP is untouched.

"Allow similar commands" needs to be accepted according to the security boundary:`node -e` Can execute any script, reusable prefix of Host
Candidate will not have rules generated for it; Engineer standard profile's `requiredForTools: ["bash"]` also requested
Approval on a case-by-case basis. You cannot bypass the profile or change the `node -e` into broad lasting rules.
use `node --test` When the restricted candidates are reviewed, it is also necessary to clarify whether the standard profile allows rules to be deducted from successive approvals.
Then verify the second match, mismatch, reject, restart and SQLite rule lineage at the same time.

This section only records the source code/logic test progress of the isolated checkout. It does not mean that the fix has been merged into the implementation branch, nor does it mean that
The new packaged macOS GUI has been accepted. Visual matrix of packaged acceptance, SSE reconnect, daemon restart,
Allow similar positive and negative examples and TerminalReport generation display must still be certified item by item according to the same new package.

The generation reported by channel retry also has a display layer error: old UI pair
`reportId:evidenceFingerprint` The last call of `parseInt`, defaults to 1 when starting with a letter.
Now use the submitted canonical under the same workspace/channel/thread/turn `terminal_report`
Item and cross-check report ID, source, evidence fingerprint, outcome; missing or conflicting
The guessed algebra is not shown. Web full volume 348/348, type check and independent lineage test 3/3 passed.
This is still source code verification, not proof of the new packaged GUI for the current isolation checkout.

### packaged acceptance packaged GUI Actual test additional: The original N05 loop has been bypassed, but the complete link has not passed

In the quarantine data directory `/private/tmp/ling-e6-safe-smoke-kl5rqs` In the packaged macOS client,
with truth `gpt-5.6-sol` Prefabs, Designer/Engineer members, and UI send the same N05 request:

- Requests for the old smoke workspace no longer repeatedly prompt for missing `sourceQuote`, enter the two-step workflow; Designer
  Done, Engineer's `node -e` **Not running**. Host returns `command_stop_unconfirmed`，
  SQLite `host_command_settled` Display previous command results for this workspace `cancelled` Enter
  `stop_unconfirmed`. This is a persistent security block and must not be cleared or bypassed for testing.
- Create a new independent directory `/private/tmp/ling-e6-n05-clean-T30H9N`, channel
  `channel_b0f83b3e-2b53-4f3a-aa0a-7c61e9568f7b` Bind this directory, original membership
  Itemized retention. When UI automatically inputs Chinese, the first word of "check" is moved to the end of the message; this requires another manual keyboard
  The recurrence cannot be said to be a defect in the product input method at present, nor can it be called a word-for-word retest of the original screenshot.
- new directory `channel_intent_decisions` ultimately for `reply/accepted`, the reason includes
  `Intent model output was unavailable or invalid; fail-open to an ordinary reply`；
  Therefore, the one-time illegal operation graph repair logic of N05 does not cover the fallback path. Old style in Ling's normal reply
  `<ling_task_proposal>` quilt `ai-replies.ts` Extracted into proposals, the source is Assistant reply Item;
  There is no participant manifest associated with the proposal that is accepted by the host. The UI still says "Allow starting this task",
  after click `proposal-workflows.ts` Correctly reject `required_participant_manifest_missing`。
  The screenshot is `evidence/n05-clean-participant-manifest-failure.png`. This approval failure is not
  The user didn't press a button, and it can't be masked by compositing the manifest or relaxing confirmation validation.

Conclusion: A request in the new package is no longer stuck in the original `sourceQuote` Loop, but real GUI dual agent commands,
fan-in and final report**Not passed yet**. Next Steps to Fix Unified Access: Legacy Proposal Extracted from Common Replies
It must be bound by the same Host operation/participant before it can become a confirmable proposal; otherwise, it will only be displayed as a narrative.
There must be no "Allow" that is clickable but must fail. At the same time for `reply` Fallback, no manifest proposal and Chinese
Make up the tests separately in the input sequence, and then rerun Designer/Engineer in an independent workspace without old journal blocking.
Real commands, approval, stdout/exit, two-party evidence and TerminalReport. Cannot put existing 49/49
Directed testing or packaged continuity smoke as this GUI acceptance.

### packaged acceptance follow-up fix: unsourced manifest proposals and participant responsibilities

`ai-replies.ts` Originally required normal reply output old style `<ling_task_proposal>`, and then directly use Assistant
Item is written to the source `ChannelExecutionProposal`. The proposal is not bound to the Host's intention to accept the decision and
participant manifest, it must be confirmed when confirming `required_participant_manifest_missing` reject. Now
Ordinary replies no longer generate such proposals; even if the model still outputs the old block, the visible body of streaming and dropping will evict it.
Confirmable proposals are still created only by structured intent selection, action binding, and Host decisions. Verify the old code before returning
Two items failed. After repair, the three entrances including streaming reply, explicit mention, and model intent parsing failure fallback were covered. 3/3 passed.

Running the full channel test file also revealed another manifest error: model intent path call
`createParticipantManifest` The participants’ `stepAction`, leaving no operations on the second bit
Engineer was misjudged as synthesis, bypassing the required operation check and forming a blocked proposal. Now incoming selected
Collaboration actions; "No action execution participants need clarification" and "Review participants can submit traceable output packages"
Both opposite boundaries pass, Daemon compiles and `channel-workspace.test.mjs` The exit code for the full file run is 0.

These are source code and test evidence, the old packaged app is running and has not yet been updated. The next step must be repackaging and independent
The workspace resends dual-Agent requests according to the real model/UI, checks issues/approvals, tool events, two-party evidence and
TerminalReport; The above test green light does not mean that packaged acceptance is completed.

### packaged acceptance new package real dual agent retest and report display gap

In the new packaging client (`/private/tmp/ling-e6-packaged-gate-20260923/report.json` of
artifact SHA-256 is `51001811b61d9dd3c288c1691baa555bbe7c7088906de320ec8dbe671b13cb15`）
and isolated workspaces `/private/tmp/ling-e6-safe-smoke-kl5rqs/user-data/workspace`, through the real UI
insert `@Designer`、`@Engineer` And send dual-Agent requests. The channel is
`channel_be153c80-82f5-427b-a542-1b47b2a00e3d`, the workflow is
`workflow_6b200196-b9c0-4459-adf1-f7f5ec6189a0`. Designer's review run
`run_4c7c03c7-cb04-48b5-8b5a-c7f3f9445024` Finish first; Engineer Run
`run_e89ab9eb-274f-4fc7-8914-08522b114789` Receive successive approvals and approvals
`approval_c4f5dc43-688f-4291-90f1-b6d6fb8b02b4` for `approve_once`, not created
`node -e` Reusable command rules. Engineer's RunEvent contains a set of `tool_start`, two
`tool_update`（stdout `E6-QA-PROOF`, stderr is an Electron codesign warning) and
`tool_end`;Real command exit 0. Both WorkUnit attempts succeeded, workflow 2/2
Step succeeded, only generation 1 reported
`terminal_report_d86cfd5f-5f61-4f39-89c4-e1d4a04e244b` The result of Item has been submitted.
The report is `deterministic_fallback`, not a model generation summary; 2/2 success cannot be mistakenly written as complete
packaged acceptance matrix completed.

When the real GUI expanded the report, another display gap was found: the Markdown in the participant contribution was exposed as it is.
Approval `check/operation` with members `workflow_step/run` Different source links are directly tiled into the same name
Duplicates. Atomic source references must be retained. Shared renderer now gives contribution to Markdown
component, and the metadata source without file path will be collapsed by default, and can still be expanded for traceability; the file/diff link remains direct
visible. Static regression first red and then green, Web type check, 349/349 single test and `git diff --check` pass.
existing channel `terminal-report-privacy.spec.ts` Original simulation report not found: simulated report list
There is no corresponding channel paging committed item, and the current generation check correctly rejects the guess. now only
This test fixture completes the necessary `terminal_report` Item and complete source, fingerprint and
generation, do not relax product-side verification; 6 use cases for normal, private chat, open/restricted channels, and new channels
Markdown/source folding use case passed 7/7 total. This fix occurs in a new round of source code and browser simulation testing,
It has not yet been repackaged into a running dedicated client, and the visual issues cannot be claimed to have been closed in the new package.

### packaged acceptance report showing fixed new packages and acceptance boundaries

Fixes for reporting Markdown, source folding, and mock channel reporting fixtures have made their way into isolated builds:

- branch `codex/e6-safe-continuation`, HEAD when building `3ffd2681`, contains uncommitted WIP;
- ZIP：`/private/tmp/ling-e6-ui-fix-20260924/Ling-Stack-0.1.2-alpha.1-macos-arm64.zip`；
- ZIP SHA-256：`b6955527da92afa6aba27c39ebb3953b4db6c39336372fc757fb9b325ff563d5`；
- Isolate packaged continuity report:`/private/tmp/ling-e6-ui-fix-gate-20260924/report.json`，
  `status=passed`, 14/14 checks passed. Check coverage release migration recovery, SSE
  disconnect/reconnect, required participant gate, real tool events and TerminalReport lineage,
  naked-ready/missing-provider blocking, safe/no-checkpoint/effect-unknown restart and SQLite
  integrity; this is still a harness, not a real mockup GUI visual test of the new package;
- Web Simulation Report Privacy and Markdown/Origin Folding E2E 7/7 Passed. Channel fixtures now contain committed
  `terminal_report` Item: The generation verification on the production side is not relaxed.

Still need to pack it new here**Isolate userData** Open the real client and check the report Markdown and metadata sources
Default folding/expanding, file linking, old case recovery, and case-by-case saving of screenshots,
semantic-state, thread/run/attempt/action lineage, desensitization log, build hash and
`simulation=false`. Running old client PID `27305` Pointing to an old package does not serve as visual evidence of a new restoration.
remote `main` The refresh has not been successful; before this, this branch shall not be claimed to be consistent with the latest remote code, nor shall it be
The above 14/14 and 7/7 declare that packaged acceptance is completed or entered into PR/merge.

This independent review is re-run `terminal-report-privacy.spec.ts` 7/7 and report generation / timeline
Special single test 8/8; Daemon’s three test files of operation binding, source and channel workspace 251/251,
`git diff --check` pass. These are simulations and source code regressions and do not replace the real GUI. Real new package GUI
Not yet reviewed: Cua Driver Press
`com.lingstack.desktop` When launching a new instance, LaunchServices actually selects the old package of the work tree
`apps/desktop/release/mac-arm64/Ling Stack.app`（PID `45724`, independent userData
`/private/tmp/ling-e6-gui-20260924.QU8uoa/user-data`), and use the new `.app` the absolute path of
start return as name `APP_NOT_INSTALLED`;The exact path to another PC control entry back to Mac is locked.
This old packet probe does not include new packet evidence, nor does it modify the data of the original test client. Unlock your Mac first when restoring packaged acceptance.
Confirm that the new `.app` And verify the process executable path before collecting the new package GUI case; do not
Reuse this old package probe or infer the package version just from the bundle ID. remote `main` Two read-only queries of
HTTP/2 framing error and GitHub 443 connection failed, new remote SHA not obtained.

### 2026-09-24 Continuation verification (not included in the packaged acceptance GUI case)

- Approval of joint returns `approval-policy-run.test.mjs`、`approval-postcommit-response.test.mjs`、
  `approval-policy.test.mjs` Final exit code 0, 165/165 passed. callback after persistent decision
  Exceptions will now not falsely report "Approval failed" to the client; the `postCommit.status=deferred`
  It only indicates that subsequent projections need to be reconciled,**It does not mean that the command execution is successful or that the automatic recovery of the same process is completed.**。
- `git ls-remote origin refs/heads/main` Restore available, return
  `7679003189711eaceb1f57ef39f2c8937f22a215`;local `origin/main` Consistent with it.
  implementation branch `3ffd2681` Compared to it, which is 97 ahead and 0 behind, there are still 19 uncommitted paths.
  This only determines the Git commit relationship and does not mean that WIP has been merged, CI has been passed, or published.
- The SHA-256 of the new ZIP is then checked as
  `b6955527da92afa6aba27c39ebb3953b4db6c39336372fc757fb9b325ff563d5`。
  Current desktop capture is pure black frame; old packet process PID `27305`、`45724` Still running, not repackaging
  Path starts. Therefore, visual evidence of passing a real new package cannot be collected.
- new attachment `codex-clipboard-6236431c-0bd7-4f96-bd63-fe1b8355b1b8.png`
  The temporary path for no longer exists; its specific feedback has not been analyzed and product behavior may not be modified based on it.

The next step requires the user to unlock the Mac and reattach the screenshot; then accurately confirm that the new package process is executable and press the original
12 types of packaged acceptance lists are retained case by case `simulation=false` evidence. In-process reconciliation/visible diagnostics for approving deferreds
Still needs to be verified; do not submit a PR, merge, or mark this goal as complete until these exit conditions are met.

### 2026-09-24 Automated threshold supplementary test and the next only continuation point

- Sidebar approval test first red and then green: the same thing repeated `approval.id` Originally in normal conversations, teammate private chats, and channels
  Notify that the projection is repeated by array row count, while the Composer gate has been merged by ID. Now the three sidebar projection buttons
  Unique pending ID count; three different approvals shown for channel E2E `3 pending approvals`，
  No more requests for generalizations that are inconsistent with the facts `Waiting for approval`。`sidebar-status-projections.spec.ts`
  and `ui2-approvals.spec.ts` total **20/20**;Web typecheck exit code 0.
- Daemon default cross-file concurrency exact failure as multiple test processes contend for the same default workspace
  `.ling-stack/runtime.lock`, four files reproduce **234/335 failed**, first error
  `runtime_already_running`. Production locks cannot be relaxed. Only use Daemon `test`/`test:ci`
  The script is set to serialize across files; serialize two files **98/98**, full set **2016/2016** pass,
  Final exit code 0 (took ~489 seconds). To restore cross-file parallelism in the future, each test process must
  Allocate a separate default workspace instead of disabling the Runtime Supervisor lock.
- The first serial run of the full set also found that Harness successfully restored the fixture to the provider's `lastCheck`
  fixed to `2026-09-13T02:00:00.000Z`. Once the 24-hour threshold for initiating a recheck is exceeded,
  `fixture.invalid` was re-detected as `network_failed`, the resume distribution was rejected at the pre-check.
  The fixture was successfully restored to the current time, and the production pre-inspection was not relaxed; Harness integration use case **12/12**，
  Run Daemon full set again **2016/2016**. The temporary diagnostic probe has been removed.
- Retained product risk: If the provider pre-check of the real old Run fails during recovery, the existing controller can be scanned repeatedly
  `stale` WorkUnit, and the cause of the final recovery failure is not necessarily visible in the session; this cycle does not claim that this path is fixed.
  Subsequently, the "structured blocker/retry to be manually repaired" boundary must be separately defined and verified to avoid
  Preflight rejects false positives as success or infinite silent retries.
- macOS GUI still cannot be accepted as a new package after probe: Accessibility and Screen of Cua Driver
  Recording permissions are all true, but `launch_app(com.lingstack.desktop)` Return old package PID
  `45724`; Process executable confirmed as working tree `apps/desktop/release/mac-arm64/Ling Stack.app`。
  its window `32763` AXWindow is not resolved and ScreenCaptureKit window capture fails; full desktop
  `3456×2234` Captured content is solid black. The new package is actually located at
  `/private/tmp/ling-e6-ui-fix-20260924/mac-arm64/Ling Stack.app`，ZIP SHA-256
  Still as recorded above `b695…563d5`, but no new GUI test processes were started from the executable.
  The temporary path of the original attachment still does not exist, so we cannot guess the picture feedback or judge the repair result based on the old package.

The next and only continuation point: first obtain readable new screenshots and an unlocked Mac to verify the process executable of the new package
path, and then complete the 12 categories of packaged acceptance item by item under the isolated userData `simulation=false` GUI evidence; simultaneous verification
Approve deferred's in-process reconciliation and above provider recovery diagnostics. Automation and full green are not completed through packaged acceptance.
No PRs, merges, or goals should be submitted as a result.

### 2026-09-24 Restore preflight failed atomic closing (WIP not submitted)

- Directional test first red and then green: provider check returns `network_failed` , the old implementation still treats the original Run
  stay `running`, WorkUnit remains in `stale`, will be sent again in the next scan; if it fails, only the error will be entered without recording the error.
  detached sink. The first failing assertion of the new test is `running !== failed`。
- Now only for `daemon_recovery` of `provider_preflight_failed`, the original Attempt is still
  `lost`, and Run/WorkUnit/Task and complete fence match, use SQLite single transaction to combine the three
  become `failed`, leaving the old Attempt as `lost`. Write after transaction `run_error`、TerminalSummary、
  Thread status and control plane failure events. Provider is explicitly retryed by the user after repair, not every 5 seconds
  Silently retry; if a new Attempt has taken over, the old preflight result is CAS rejected and the new execution cannot be terminated.
- `@ling-stack/daemon build` Exit code 0; recovery/approval special **28/28**, Daemon complete set
  **2018/2018** exit code 0,`git diff --check` pass. Error visibility here is only given by
  SQLite Run/WorkUnit/Task, RunEvent, TerminalSummary and Thread assertion proof,
  Not manually confirmed via the packaged GUI.
- Still need to check: other non-provider failures before recovery may still go to the detached sink; this time there is no
  Relaxed provider preflight does not claim recovery and completion for all failure classes or packaged acceptance of the real GUI.

The next step is still to get a readable new screenshot, verify the new package executable and isolate the userData to truly
`simulation=false` Class 12 GUI case validation; same-process reconciliation for approving deferreds is also not completed.

### 2026-09-24 packaged acceptance New package GUI continuation: tool text, dual teammates and restart boundaries

The continuation point above about "can't get the new pack GUI" is outdated. The current quarantine QA App is
`$HOME/Applications/Ling Stack E6 QA Artifact Review 20260924.app`，
Launch the executable file for the App `Contents/MacOS/Ling Stack` (PID `96028`), userData
for `/private/tmp/ling-e6-qa-data-20260924-AnWEvK`. ZIP SHA-256 for
`f7505b1801d4937fcd978efa6bc66528989ac598e75bcbccbae6d6e5dc5e372c`，
copy `app.asar` SHA-256 is
`861c04d784e7d11438a44efe13d8e95404b8c75388cbc86b00bdc4665f6c2f42`；
Copy ad-hoc re-sign,`codesign --verify --deep --strict` Passed, cannot replace formal signature acceptance.

- first `printf E6-ARTIFACT-RECHECK` Failed before creating Task/Run.
  `packaged-restricted-command-bootstrap.ts` only fixed `node`,therefore
  `restricted_command_executable_unavailable` The probe command is not supported, it is not a helper
  disappear. However, the UI briefly displays "Allow start", and after rejection, a failure description and repeated diagnosis are left; this display boundary
  Additional verification is required and shall not be counted as command execution.
- Use a supported `node -e`, proven true `approve_once` After execution, stdout is obtained
  `E6-ARTIFACT-RECHECK`. Host RunEvent sequence includes tool start/update/end, approval,
  prepared/settled; WorkUnit Attempt and workflow step succeeded.
  Model visible tool text no longer contains artifact ID, atomic Host evidence retains ID; new package channel
  Screenshot/AX Text No internal artifact ID. The evidence is
  `/private/tmp/ling-e6-qa-evidence-20260924/case-03b-rebuilt-tool-output/`。
- The new package is running again**brand new** Designer+Engineer required Dual teammate tasks: Designer’s narrative is completed first,
  Engineer is actually running after one approval `node -e`, stdout is `E6-TWO-AGENT-RECHECK`；
  After both run/attempt/steps succeeded, workflow 2/2 and only generation 1 report
  succeeded. AX with screenshots showing depth-1 activities, commands, stdout and final state, no internals exposed
  artifact ID. The evidence is
  `/private/tmp/ling-e6-qa-evidence-20260924/case-03c-rebuilt-two-agent/`。
  The report is still `deterministic_fallback`, not the final description of model generation.
- The complete test of Daemon is under this source code. **2019/2019** pass. Old daemon for dedicated apps
  PID `96032` After receiving SIGTERM, the desktop automatically starts PID `37695`, retained after channel re-navigation
  The original two Run lineage and generation 1 reports only. Host capability and
  Office Driver claim request failed/authority invalid appears, followed by no persistent error log;
  This only proves**History recovery completed**, it has not been proven that the active tool during the restart and the Host after re-registration
  capability can be executed normally, but packaged acceptance daemon-restart cannot be given a full PASS.

Next only continuation point: Execute/Host capability for partial fan-in, restarting activities, SSE reconnect,
Allow similar success or failure, retry/cancel, file/MCP, copy/hover/fold/narrow window/theme, permission settings,
depth-1 sub-Agent and approval deferred reconciliation to provide real evidence item by item; if product defects are found, repair them first and then repackage them.
No PR will be submitted or merged before category 12 is completed, and these partial passes will not be called packaged acceptance.

### 2026-09-24 packaged acceptance command detail flow boundary: new package rendering retest

The previous real Engineer command `tool_update` Logging stdout and stderr in turn, but the old UI will
fragment direct `join("")`,Bundle `E6-PARTIAL-FANIN` stderr with Electron/macOS
The diagnosis is glued into one section. Fix using share `formatCommandOutputTail`: Fragments of the same stream remain
Connected, only add clear boundaries when stdout/stderr switches; the original Host events and order remain unchanged.
Single test 3/3, three sessions related Web E2E 7/7, Web typecheck,`git diff --check`
passed; subsequently `package:mac` Success, ZIP SHA-256 is
`f48d31c26def00f5b422a555ca5bfbf84c3fbb670a217145cfbdcd76175bedcf`。

The new package is re-signed as an independent ad-hoc `com.lingstack.desktop.qa.e6stream20260924`
Start, continuing to use isolated userData. Cua Driver's AX can read the channel, but the background window
The screenshots are always old homepage frames and cannot be used as visual evidence. Started by Playwright instead**Same packaged App**
And enter the old channel through real controls, expand Engineer and command line:`fact.command` of
`actionId=approval:approval_30cab0fb-0844-4c6e-adce-3d310c7496dd`，
Details display `stdout:\nE6-PARTIAL-FANIN\nstderr:\n...`. Isolate SQLite
`run_f04db8ab-bef0-485d-942c-fcb8bfc4895d` The seq 15/16 are respectively
stdout/stderr, seq 20 is `tool_end`. Before and after screenshots, partial close-ups, semantic status,
lineage and desensitization logs in
`/private/tmp/ling-e6-qa-evidence-20260924/case-10-command-detail-stream-boundary/`。

This case is**New package rendering acceptance with real execution evidence**, not the new package executes the command again, nor can
Replaces the remaining packaged acceptance scenarios. The floating "Scroll to bottom" button in the full window image is pressed to the lower edge of the command details and needs to be
Copy/hover/folding/narrow window visual matrix re-determination. After the screenshot is completed, the Playwright connection display window closes.
But the main Electron process is still there; there is not enough evidence to attribute it to a product crash, and the external window needs to be closed,
Automation life cycles are checked separately. The old QA App remains as `... pre-stream.app`, the original working tree remains unchanged.

### 2026-09-24 packaged acceptance Allow similar: real approval and rule reuse

Continue using the packaged App above, standalone userData and the same ZIP SHA-256. channel
`@Engineer` of `node --test e6-allow-similar.test.mjs` Show only while awaiting approval
"Allow once/deny": The Run in SQLite `approvalProfile` yes
`standard + requiredForTools=[bash,edit,write]`, Host for mandatory approval
Proposal of persistently reusable command rules is prohibited by policy. Run succeeded after clicking "Allow once"; this is not
The UI is missing buttons, which cannot be fixed by relaxing the Engineer approval requirements.

When a normal session executes the same command in the same isolation workspace, the Host proposes an exact prefix
`[node,--test,e6-allow-similar.test.mjs]`, the SQLite decision set contains
`approve_once/approve_command_rule/deny`. Packaging UI "Allow options" dropdown menu
Actually displays "Allow similar commands"; after clicking `approval_c3d07d12-43a2-4a86-b956-7353fb952138`
by `approve_command_rule` solve, rule
`approval_rule_c97acc29-fb60-4792-91e2-c90a316a257a` Persistence. First run
`run_fac44cf9-77e7-4040-8bd3-95f12cdea3ed` Complete real Host commands and tool results;
Run the same command for the second time in the same session `run_39febddf-6b15-4697-adca-0ace6db2913f`
There are still `tool_start/host_command_prepared/host_command_settled/tool_update/tool_end`，
The number of approval requests is 0, and 1/1 of the tests passed. Screenshot with SQLite lineage in
`/private/tmp/ling-e6-qa-evidence-20260924/case-11-allow-similar/`。

This case only proves the restricted prefix**Positive examples and reuse**；`node -e` Creating broad reuse rules is not allowed,
Its "allow once" has been independently verified. Full risk/rejection counterexample, SSE/restart, documentation/MCP,
Packaged acceptance such as permission settings and narrow windows/themes is still not completed. The completion page also has independent English
`The task completed.`, visually like a second summary; should be clarified in the final report presentation matrix
The presentation of TerminalReport and Agent's final answer cannot be approved for "No Duplication Summary".

### packaged acceptance status result row and new package review

ordinary conversational `follow_user` Previously fixed to fall `en-US`; has been changed to be called based on the current message
`inferUserLanguage`, explicit language settings still take precedence. New Chinese Run
`run_6596371a-8e24-4567-a430-07b160366749` Turn reporting with persistence
`terminal_report_2738cf2f-6c60-4b30-8166-78ab88c0ee9f` All are `zh-CN`。
The result projection of deterministic fallback no longer repeats the user request. The old English report remains intact;
No rewriting of history.

The real packaged GUI also exposes another gap: the latest status report does not have a details partition,
However, it remains blank after clicking; generation/1 agents/success is repeatedly displayed next to the title "Task Completed."
Renderer is now only for**No visible details and no summary**The report uses a compact static status line;
Reports with changes, validations, risks, sources, or multi-agent details still retain expansion and lineage.
Web directed testing 6/6, type checking and `git diff --check` pass. again `package:mac`
Success, ZIP SHA-256 is
`0d3fdcaa1a4c0594b305e438ce351aeb6b31ebbdd8f488df7337913430b26cf7`；
Independent QA copy `$HOME/Applications/Ling Stack E6 QA Compact Review.app`
Re-signed ad-hoc,`codesign --verify --deep --strict` pass.

When a new package reopens the same isolation history, the latest report of a single root Timeline is static
`任务已完成。` ("Task completed."), with no empty expansion, duplicate status, or jump-to-latest
buttons; the copy action is shown only after hover. After the actual click, the system clipboard is
`# 任务已完成。` ("# Task completed."). Run/Attempt, command actionId,
Host tool_The SQLite relationship start/update/end to TerminalReport generation 1 is aligned.
New package screenshots, semantic status, lineage, desensitization event summary and `simulation=false` List at
`/private/tmp/ling-e6-qa-evidence-20260924/case-12-compact-zh-outcome/`。

This Run was actually executed in the last QA build, this time it is just**New package rendering and historical restoration re-inspection**；
macOS native window capture temporarily fails, the screenshot is from the same packaged Electron rendering process.
Do not pretend to be Cua native screenshots. The remaining packaged acceptance scenarios and final CI, PR, merge are still pending.

### Renderer/SSE reconnect recheck in packaged acceptance activity execution

To verify that the history is not just re-read after completion, the Isolated QA workspace has a new side-effect-free
`e6-sse-delay.test.mjs`, run through a real packaged client
`node --test e6-sse-delay.test.mjs`, and clearly displayed in Host approved and Timeline
`running` Refresh the renderer immediately after. The same is observed before and after refresh
`run_56793fc5-8433-4127-8ff0-84b6bca0c652`, the same command action and the same
Attempt, still after refresh `running`, no second tool action or report is created. command nature
Test after completion `1/1` Passed, only one TerminalReport is generated in the end
`terminal_report_8811c893-5412-4c18-be57-b7de2c5f7707`。

SQLite event time explicitly covers:`tool_start:9`、`approval_requested:10`、
`approval_approved:12`、`host_command_prepared:13`、
`host_command_settled:14`、`tool_update:15`、`tool_end:18`、
`run_end:78`、`result:79`;One Run, one Attempt, one start/update/end,
A TerminalReport. What this case proves is**Active renderer reload/SSE reconnect
continuity**, not daemon process restart or Host capability re-registration. The evidence is
`/private/tmp/ling-e6-qa-evidence-20260924/case-13-sse-reconnect-active/`，
Contains screenshots, semantic status, lineage, desensitization events and `simulation=false` Checklist.

### Desktop capability authority continuation after packaged acceptance daemon restarts

Restart the daemon's old Run in the active command `run_37cf22d0-6635-469c-9b5d-64d2b2998d00`
by `runtime_interrupted_no_checkpoint` fail. The settlement of its Host journal is
`stop_unconfirmed`：`leaderExited=true`、`stdioClosed=true`、`stopReason=cancelled`，
But the status of the offspring is still `unverified`. This is an agreed-upon fail-closed fact; SQLite,
Guess the unlock according to the process list or record this failure as a successful automatic continuation. The persistent state of the old thread and Run has been
`failed`、`active_run_id` is empty. The sidebar briefly still shows that it is running and needs to be retested to refresh the projection.

The Desktop startup log of the same restart records the Host capability and Office after daemon ready
Driver claim is short-lived `authority_invalid`. The two permanent bridges previously relied solely on timed heartbeats of 4/5 seconds.
Republish availability to the new daemon. Explicit authority-invalid in both claim loops
Errors will be republished immediately, and the original heartbeat will be retained; network errors and other approval/permission denials will not be automatically released.
The two new regressions first failed under the 60-second heartbeat configuration and then passed after being repaired; Desktop orientation 9/9,
Full Node test 1143 passed/3 skipped, three TypeScript typechecks and
`git diff --check` pass. These are source code tests, not acceptance of the new packaged GUI yet.

Next step: Use the new package and**New isolation workspace**Verify re-registration of two capabilities after restart and subsequent
Standalone commands can run; the originally blocked workspace remains fail-closed. Complete case 14
`case.json`, lineage, desensitization logs, and check sidebar updates. Do not overshadow the old directory with the success of the new directory
risk status, this section should not be treated as a packaged acceptance full matrix or final CI/PR completion.

### packaged acceptance continuation build and automation gate

exist `codex/e6-safe-continuation@3ffd2681` Re-execute the current source code gate on the uncommitted implementation:

- Desktop Host/Office and packaged intent directed test 17/17, passed; complete Desktop Node
  Tests 1145 passed, 3 skipped, 0 failed; three Desktop TypeScript typechecks passed.
- Daemon full test 2020/2020, passed; Web single test 353/353, passed;`git diff --check` pass.
- `package:mac` Success; approved post-commit independent owner has been repackaged after repair, and the current candidate ZIP is
  `apps/desktop/release/Ling-Stack-0.1.2-alpha.1-macos-arm64.zip`，SHA-256
  `5c7b16524c6dd384350d8da279edf28bc300d0b4074403b6054f41b532d6714a`；
  Main program SHA-256 `5eaf479a442c815b1c0bbe5943c202011a031078f8c876b592fe0bbdfaebc2df`。
  `codesign --verify --deep --strict` pass. These hashes identify new builds for this round and cannot be compared with previous
  A copy of QA or a previous ZIP remix is installed.
- The approval post-commit callback originally relied on Run, workflow, and media serially; now the three are independent
  owner are tried, any failure will still return the persisted decision and deferred reconciliation status by the route.
  Added owner isolation test, approved post-commit orientation 4/4 passed. Same process deferred automatically retries
  It has not yet been completed and this test cannot be regarded as all evidence for approval of reinstatement.
- read only `git ls-remote origin refs/heads/main` return
  `7679003189711eaceb1f57ef39f2c8937f22a215`;local `main@fa7783b9` yes
  Implement a baseline and should not call it the latest on the remote side. The other uncommitted WIP of the root workspace is not modified.

Currently, the Mac is still locked, and the native UI control clearly returns and requires the user to manually unlock it; there is no startup/switch this time
The new package performs GUI operations and does not generate new `simulation=false` case. New packages are only candidate builds,
After unlocking, you must still use the isolated data, accurately verify the executable and build the hash, complete Case 14 and
Screenshots of the remaining packaged acceptance matrix, semantic status, SQLite lineage, desensitization logs and `case.json`。
previously `desktop_capabilities.rebound` The process-level logs and new package source code regression are evidence of link recovery.
Does not replace full GUI acceptance of new packages.

### Packaged acceptance continues: Approval transaction boundaries and event deduplication

exist `codex/e6-safe-continuation` On uncommitted WIP, approval callback fault injection continues to find two
Persistence gaps are first reproduced with failed tests and then repaired:

- ordinary `createApprovalRequest` Originally, write request first, then checkpoint; checkpoint
  Failure to write will leave pending requests without checkpoints. Now request, checkpoint and
  LingThread metadata same SQLite savepoint rollback. Ordinary allow once for approval resolution
  Deny, expire, and cancel may originally leave resolved requests and old checkpoints; now the same transaction is rolled back.
  Core returns to cover the pending/no request status after the failure and retry after repair. Core passes 992/992 in total.
- `approval.resolved` Control-plane events were originally appended repeatedly on retries. Now press Approval ID
  Using the original idempotency key of the storage layer, only one persistent event is retained for fault retries; Daemon
  control-plane/approval recovery orientation 38/38, Daemon full volume 2021/2021 passed. SSE still has transfer semantics of seq replay and cannot
  Therefore declaring all owner's side effects completed.

This source code has been re-executed after the change. `package:mac`, ad-hoc codesign passed strict verification: ZIP
`apps/desktop/release/Ling-Stack-0.1.2-alpha.1-macos-arm64.zip` The SHA-256 is
`3eb0ceec4f1c1272f86a70b0dc08985b283cb77758b023bb2e8a72507e687668`，
The main executable SHA-256 is
`435e4231a0aa3cd6a9f1152cbd6f2428e89d8108fb87afab3726b21a41ebc3f1`。
The latest Cua Driver desktop capture is still a pure black frame, and the old package PID 27305 has no visible window, so it cannot be
The capture counts as new package UI evidence and the process is not started from the new package path.`postCommit=deferred` Still missing the same process button
Automatic reconciliation of owner; cannot blindly replay all callbacks or use a timer as durable recovery. screenshot
`codex-clipboard-6236431c-0bd7-4f96-bd63-fe1b8355b1b8.png` The temporary path is not readable,
Its content has not yet been included in the judgment. No new packages are generated `simulation=false` Evidence; waiting for user to re-upload
Take a screenshot and unlock your Mac to continue verification. If the source code is changed later, the new ZIP hash in this section will also become invalid.

### packaged acceptance continuation: manual rejection recovery and checkpoint full scan

Continue to verify approval recovery using persistence failure scenarios. Fixed: Manual `local-user` refused suspended
Run was originally not included in the startup recovery scan, and the rejection final state only recognized automatic auditing; now the original Attempt has lost contact,
Under the condition that Run is yet to be approved, the Run/WorkUnit/Task will be converted to failed at one time and the rejected ones will not be executed.
command, repeated scans do not increase Attempt or repeat Deny events. Here we restore the final state submission that lost Attempt.
Host/system fence, do not use expired users to execute fence.

Scan the original pair of approved, resume_The maximum number of pending and denied records is 500; old records may be taken forever.
Cannot be restored. Now SQLite presses `(created_at DESC, id DESC)` Stable sorting with the same key
Pagination; even if created_At is the same and does not skip records. Core same timestamp paging test, Daemon page
501 rejection of recovery test, and manual rejection of real SQLite/Run test first red then green. Current Core
Full quantity 993/993, Daemon full quantity 2023/2023,`git diff --check` pass.

The above is source code recovery evidence, not packaged GUI acceptance. Old ZIP hash becomes invalid after modification; next step
First generate a new package, and then verify the same process deferred owner reconciliation and packaged acceptance 12 types of isolation GUI cases.
Missing temporary screenshots need to be re-uploaded, and the content cannot be inferred from the file name.

This round `package:mac` Completed, new candidate ZIP
`apps/desktop/release/Ling-Stack-0.1.2-alpha.1-macos-arm64.zip` SHA-256 is
`105bf1db94351135e39fdea2f81af76870a4c338becff5f27285b19abb0db072`；
The main program SHA-256 in the package is
`abb7195d241468d06c6d34e958dc6788c16bceb84045990d8979890adc8f8afc`。
`codesign --verify --deep --strict` pass. Cua Driver daemon is running normally,
Accessibility and Screen Recording permissions are both true, but the new full desktop screenshot is still
`3456×2234` Pure black frame. It cannot be used to prove that any real UI cases pass; no new packages are launched in this section
Executing the packaged acceptance GUI action did not generate new `simulation=false` case.

Then review and approve the owner boundary: Run has Attempt/checkpoint recovery, and workflow has status gates.
The status of external work can be rechecked synchronously; media's approval callback will dispatch asynchronous external work and cannot
Simple timed replay of entire `onApprovalResolved`。`postCommit=deferred` owner by owner
Persistent reconciliation and effect-unknown processing are still incomplete, and the loop cannot be declared closed based on existing HTTP 200.

### Recovery and completion extended design: owner-by-owner reconciliation after approval resolution

The approval resolution is a fact that has been submitted, the subsequent callback is not a fact. for each new resolution in the same SQLite
Create three types of to-dos in the transaction: only available for Run `decision_event`, the only one belonging to `owner`,as well as
`control_plane_event`. An approval only allows Run, workflow, media, and external
One of the owners does not allow a failed callback to suppress another independent to-do. OK
`approvalId + effectKind` As a unique key, reserve revision, claim token/period,
Number of attempts and last structured error; restart scan to read rows, without relying on HTTP responses or memory timers.

Execution threshold: First persist the approval event of Run, and then execute Run continuation; each effect has separate claim/CAS
And read back the actual owner status. Run only runs existing checkpoint/Attempt fence and workflow
Recalculate according to the pre/post gate state of the current step, external only synchronizes the local action state;
The control-plane event uses the approval ID idempotent key. All owner callbacks must be re-observable,
But the real command cannot be re-executed due to retries. Media split into approval status projection and external submission: only in
`waiting_for_approval` And the transfer has been approved `queued`;The external operation may have been submitted once entered
But the window to restore the handle is missing, marking `effect_unknown` Waiting for manual processing, not passed
`onApprovalResolved` The overall replay is reissued. Final state media jobs do not retry implicitly.

Recovery gate: Allow bounded automatic retries for owners who can prove that they have not crossed the side effect boundary;`claimed`
When it expires, the persistent owner evidence will be rechecked first. If it cannot be proved that it has not been executed, it will be blocked. List must be paginated, restore
You cannot read only the last 500 items. HTTP `postCommit=deferred` Traceable outstanding
effect, instead of falsely reporting submitted approval as a failure; the same process and daemon restart use the same
Persistent scanner. Completion evidence includes resolution transaction fault injection, repeated requests, concurrent claims, power outages/restarts,
media effect-unknown, SSE reconnect and real packaged GUI.

### 2026-09-25 Continued: Approval of pending storage slices by owner (recovery and completion/packaged acceptance not yet completed)

exist `codex/e6-safe-continuation` On uncommitted WIP, new migration 139 is created
`approval_postcommit_effects`, and press in the same SQLite savepoint that approved the resolution
`approvalId + effectKind` Write Run resolution event, unique execution owner, control-plane
event. The workflow step associated with Run is only lineage and will not create another execution owner.
The storage API supports stable paging, CAS claim/settle, and expired claim recovery with revision;
Media owner's expired claims are prohibited from being rescheduled to auto-pending. HTTP manual decisions have been collected item by item,
Independent commits; media callback exceptions marked conservatively `effect_unknown`, external dispatches may not be replayed.

The fault injection test first proves that there are no to-dos after restarting, and then after implementation, it verifies that there are still three atomic to-dos for shutdown/restart.
And failure to insert ledger will roll back the approval resolution; concurrent token, error token, expired lease and
Old revisions all have directional assertions. Core full amount **995/995**, Daemon full amount **2023/2023**
Passed after the main implementation of this slice; the subsequently added expired-claim directional assertion also passed.
The old schema fixture has explicitly removed migration 139 and does not pass the old snapshot off as the latest schema.

**Still not implemented:** daemon same process/restart scanner for pending/expired-claimed owner-by-owner
Status evidence verification and security recovery; non-HTTP manual resolution paths such as system audit, expiration, cancellation, etc. are also required
Confirm the effect settlement. Run event crash-window deduplication must check persistent facts, media loss can be recovered
handle can only `effect_unknown`. Pending in the current table cannot be considered completed and cannot be repackaged.
Candidate for packaged acceptance. The temporary path of the new attached picture is still unreadable and needs to be uploaded again; the native Mac desktop capture is pure black.
No Class 12 yet `simulation=false` GUI acceptance. The modified old ZIP hash of this slice is invalid.

The only starting point for continuation: first add a failure test for daemon restart/claimed crash-window; implement sharing
owner reconciler and bounded scan, cannot be replayed directly `syncMediaJobForApprovalDecision`; then
Re-execute Core/Daemon/GUI acceptance and generate new packages. Do not treat this storage layer pass as recovery and completion/packaged acceptance.

### 2026-09-25 Status correction: The persistent reconciliation scan has been connected, but the client acceptance has not yet been completed.

The "daemon scanner is not implemented" and "the only starting point for continuation" in the previous section are historical snapshots at that time.**No longer in its current state**。
The current WIP has been started in the daemon and the same process is connected to the store-by-store pending scan every 10 seconds: processed separately
`pending` and expired `claimed`, pagination by SQLite stable key, and when the Run approval event has been persisted
Avoid duplicate additions. Manual HTTP approval is reconciled item by item after the resolution transaction is submitted. In case of exception, the submitted but
`postCommit=deferred` Queryable status; resolution pending decisions generated by system review, expiration and cancellation are handled by the same
Scanner reads. media `ling-pending:*` It is a local placeholder, not a vendor handle; the scanner must not
It proves that it can be restored and the order cannot be reissued.

This round of first red and then green fault testing also covers another restart window: the media owner’s to-do list has
`completed`, job is `queued`, but there is no persistent external handle. Original session media startup scan
will treat it as a normal pending task; now the shared recovery gate isolates it as `effect_unknown`，
And verify that session media scans after SQLite is closed/reopened are not dispatched again. This conservative treatment may require
Manually checks supplier status without claiming that external actions must have occurred. Core’s total volume this round is 996/996;
Another first red and then green return found that the cancellation of approval has been `approval_cancelled` event, but was caught by the scanner
Completed by mistake `approval_denied`; Now press the final state to match the event, cancel or cancel, control-plane
The resolution field is also retained `cancelled`. Directed recovery test 6/6, final source code Core full version
996/996, Daemon full volume 2031/2031, Desktop type check sum `git diff --check`
pass. New package generation and real GUI acceptance are still pending the final results of this round being recorded.

Previously SHA-256 was `105bf1db…` The ZIP corresponds to the old source code,**Cannot be used as the current acceptance package**。
The remaining gates are to be re- `package:mac`, signature/hash, and the latest packaged App
Class 12 `simulation=false` Screenshots of the case,
SQLite lineage and masked logs. Temporary screenshot `codex-clipboard-6236431c-0bd7-4f96-bd63-fe1b8355b1b8.png`
It is currently unreadable and needs to be uploaded again to determine whether there are new requirements; there is no new GUI passing evidence in this section.

### 2026-09-25 New package and startup acceptance blocked

final source code `package:mac` Success;ZIP
`apps/desktop/release/Ling-Stack-0.1.2-alpha.1-macos-arm64.zip` The SHA-256 is
`86f18287a53c437c3f71e72fdffd075224ed06e7223d2362ff7d87a07313dc2e`，
The main program in the package is `bf53f085f880eb31f353f5d48df07a612232f96606207f619e82330670265389`。
`codesign --verify --deep --strict` Passed on both new packages and independent QA copies. The first time I packed
`SqliteRunStore` Public declaration references private SQLite implementation class, missing from the Web `node:sqlite`
Type fails; wrap method signature to public `RunStore` Post-contract, full builds for Web and macOS
Repackaging passed. This change is limited to TypeScript declaration boundaries.

Real UI still**block**, not via: new and not overwriting old cases
`$HOME/Applications/Ling Stack E6 PostCommit QA 20260925.app`
Started in the background through Cua Driver with an independent bundle ID, the PID is returned but there is no window, and the process exits immediately;
The same goes for repeated launches without additional parameters.`~/Library/Logs/DiagnosticReports/`
Correspondence at 10:31, 10:34, 10:42, 10:46, 10:47 `Ling Stack-*.ips`
Record `EXC_BREAKPOINT/SIGTRAP`, the stack stops at Electron/V8 early initialization. Copy for the first time
Re-signing misses the JIT entitlement of the original package; restore the three original entitlements and strictly verify the signature
Still crashes, so missing entitlement cannot be claimed as the sole cause. Another time the original bundle ID
The launch is resolved by LaunchServices to the existing QA copy with the same ID on September 22,**Not tested as a new package**。

After binding the original new package with the exact path, I do get its own PID/warning window with the content
`http://127.0.0.1:17891` There are other Ling daemons that are incompatible. This port is managed by an existing QA
The client is occupying it without finalizing or modifying it. The original package is not confirmed to "crash on startup", but it is not yet accessible.
Session UI; the cause of the standalone replica crash still needs to be determined. No new packages are generated
`simulation=false` GUI case. The old QA copy and its data have not been modified, and the current WIP has not been committed.

### 2026-09-25 packaged acceptance first case and follow-up question of real client: found that the item has not been approved

The previous section "No real GUI case" is a snapshot when starting the troubleshooting, now a standalone copy
`$HOME/Applications/Ling Stack E6 Isolated 20260925.app` and isolated port
`127.0.0.1:17907` Run through the real UI. The isolated workspace is
`/private/tmp/ling-e6-isolated-v2-workspace.o5h4l5`;Existing `17891` QA daemon
No stops or modifications. Paste and send via real composer, Ling created `todo.py` and
`README.md`；SQLite Run `run_c5b2655c-e0b7-4f21-96e6-ec10563cd3ed` for
`succeeded`,two `write` and once `bash` have `tool_start/tool_end` evidence,
The Host command is settled as `completed`, command exit code 0. Two files exist on disk.

The model is issued twice in the same Run `find {}`, lacking necessary `pattern`, the tool actually returns
`isError=true`. The old version of TerminalReport promoted any failed action to the entire Run
`failed`, so that the UI displays "File edited/command successful" and "Task execution failed" at the same time. Added
Red first and then green regression testing, in `terminal-report-evidence.ts` Change "Successful Run to failure at the same time"
and successful action" are classified as `partially_succeeded`, retain failed operation and risk; only
The old use case for the failed action is still `failed`. Related TerminalReport tests 54/54 passed.
**This source code fix has not yet repackaged and verified the GUI, and failure reports from older copies will not be retroactively modified.**

The second round interrogates files, verifies commands and unresolved errors in the same real session. New Run
`run_c531a773-9bcc-4fef-a0c4-6df1333e686d` Correctly recall files and commands,
But the answer "No unresolved errors have been found so far" was missed twice. `find` Verification failed and visible
TerminalReport. its lasting `normalConversationContext.renderedHistory` long 1206
characters, including `todo.py`, does not include `Validation failed` or "Task execution failed."
`normal-conversation-context-hydrator.ts` Currently only user and assistant narratives are included.
Host TerminalReport/action risks within the current scope are not projected as contextual facts.
Therefore, the "key facts consistent" acceptance of continuous questioning**failed**;Can’t just rely on file memory to say
Continuity packaged acceptance passed. When repairing, you need to start from the visible, same thread/turn, and same fingerprint
Submitted reports read atomic evidence and project within context budget/segment/privacy boundaries,
Avoid copying UI text or using model readme as tool fact. Old report risks must also be verified when retesting
How to mark/correct subsequent valid evidence? Historical errors cannot simply be deleted.

Then the read-only Host report fact projection was added to the source code: only the shared projector has been admitted.
`terminal_report` anchor, check its valid generation, published item ID, workspace,
thread, turn, source, outcome and recalculated evidence fingerprint; only use
Report status and conversation-visible unresolved risks are put into the same context role
whole-Turn budget. Old/hidden/unmatched reports cannot be reflowed out of bounds; report text is not written back
`conversation_items`. Total normal context and TerminalReport related tests **57/57**
pass. Daemon full volume follows **2033/2034**:only
`harness-continuation-integration.test.mjs` The entire file failed, and the summary did not give a specific assertion;
This file is rerun separately **14/14** pass. Therefore, the full amount cannot be recorded as green this time and is temporarily listed as pending for recurrence.
The entire set of operational instability items.**This is still source code verification, not a repackaged GUI retest**;Old running snapshots will not be
Writing back requires a new round of continuous questioning to verify that the model actually read this fact.

The only starting point to continue: Check that the new context is projected on the public/private and supersession boundaries
For the remaining tests, repackage the latest source code, run continuous query and packaged acceptance and isolate the remaining GUI use cases. Currently not submitting PR,
Class 12 cases are not consolidated nor declared complete. Temporary attachment
`codex-clipboard-6236431c-0bd7-4f96-bd63-fe1b8355b1b8.png` Still unreadable;
The screenshot content needs to be re-uploaded to evaluate whether there are other requirements.

### 2026-09-25 packaged acceptance New package real continuous questioning: report folding and repair, the cause of the error still needs to be retested

Quarantine client database originally reported generation 1 as `failed`, the new source code is restarted and recalculated for the first time.
generation 2 mistakenly becomes `succeeded`, but two failed `find` Neither actions nor unresolved risks have disappeared.
The atomic operations of the two snapshots are the same, and the only differences are the snapshot ID, final state, generation time and fingerprint.
The root cause is `deriveAtomicUnitStatus` has been generated `partially_succeeded`,upper layer
`deriveCompositeAtomicTerminalState` Only recognize `succeeded`/`failed`/`blocked`/`cancelled`，
Turn some successful units into success. Normal session Turn regression testing red then green; related 40/40 and
Daemon passed in full 2033/2033.

The repackaged ZIP SHA-256 is
`fdc58805a008404820a5ea8a79355c6c7155d69a084062356ca500592ef112d2`。
Used independent copy `Ling Stack E6 Outcome QA 20260925.app`, original isolation workspace and port
`17907` Startup; the previous dedicated QA copy exited gracefully, and the existing `17891` Not moved. Start recalculation generation
Generation 3, the final state of SQLite is `partially_succeeded`, the UI risk is still 2.
The real composer did not prompt the error name when sending the third round of questioning; new Run
`run_25033e8a-d719-4e3e-bf7f-5d29f067098f` The persistence context also contains partial success
final state and `find` Regarding risks, the model’s response acknowledged two unresolved risks and no longer misstated “no errors.”
GUI screenshot at `/private/tmp/ling-e6-qa-evidence.VzZ9J0/`, Run is
`simulation=false` of real packaged App operations, not yet covering all 12 categories of packaged acceptance cases.

The round also found that the risk summary was only `find: <工作区路径>` (the captured
"workspace path" placeholder), not exposed explicitly in RunEvent
`Validation failed ... pattern: must have required properties pattern`, so the model
Misattributed to environmental/endpoint risks. The source code has been appended with strict format required parameter verification summary projection.
Only the tool name and field name are retained, and the original tool output is not copied to the report or subsequent context; regression testing
First red then green, and assert to ignore subsequent injected text output by the same tool. Relevant tests 40/40 passed again,
The second Daemon is still running at full capacity.**This summary fix has not yet been repackaged, currently generation 3
It is not proven that the precise error cause has taken effect in the GUI.**The next step must be to wait for the full results, repackage and
Restart the dedicated copy, check generation 4 risks and new round of model answers, and then continue with the remaining packaged acceptance cases.

### 2026-09-25 packaged acceptance generation 4 GUI and the fourth round of questioning: N-03 partial retest passed

This section covers the "not yet repackaged" historical snapshot of the previous section. Latest ZIP
`apps/desktop/release/Ling-Stack-0.1.2-alpha.1-macos-arm64.zip` The SHA-256 is
`9a3726453428a6c3d75754ca2daf1fa32cae9980ec80fc9d02554f48f9896432`；
This round uses a dedicated packaged client
`$HOME/Applications/Ling Stack E6 Validation QA 20260925.app`，
PID `64128`、daemon PID `64145`, isolated port `17907`, original isolation work area
`/private/tmp/ling-e6-isolated-v2-workspace.o5h4l5`, no touch `17891`。
The old attachment temporary path is unreadable, but this is not a reason to ask the user to repeat the acceptance that is being performed this round;
Directly continued from this checkpoint and existing client evidence.

The only valid TerminalReport of generation 4 after the real client opened the most recent session
`terminal_report_5bfab715-2981-43c3-ac75-a4459c3ebf2c` Show in GUI
"Task partially completed", 2 changes, 2 risks, both risks
`find: missing required pattern argument`。SQLite `report_json` of
`outcome.status=partially_succeeded`、`risks.length=2` and two summaries are consistent with the interface;
The result item is `result_terminal_report:terminal_report_5bfab715-2981-43c3-ac75-a4459c3ebf2c`。
The initial visible screenshot is
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/gen4-open-attempt.png`
（SHA-256 `1fd593a4809c5d1015c0d5c48521c0670599645c8c46c96f7c94bf493b6416d3`）。

The fourth round sends follow-up questions through the real composer of the same client.**User input not given `pattern` Field name**，
It is required that no new commands be executed or files modified, and only two risk reasons are stated and distinguished from the completed work. Run
`run_18e10639-eaf9-4b04-8ba4-ae1954a2e092` Corresponds to Turn
`turn_normal_7922a7d37108abaec2519549ccc61d77d099b840c9fe8a279f7340124f66bc13`，
`status=succeeded`, the runner resolution is `pi→pi`,Model `gpt-5.5`。
Lasting round `normal_conversation_accepted_input` The hydration entry is with
`normal_conversation_prepared_execution` The runner prompts all contain Host projections
`partially_succeeded` and two precise risks; RunEvent only describes events and has no `tool_start`，
Consistent with "do not run new commands". GUI final answer pointed out twice `find` Lack of necessary `pattern` parameter,
Distinguish at the same time `todo.py`、`README.md` Creation is successful, Python add/list verification is successful and tool risk remains.
The final screenshot is `/private/tmp/ling-e6-qa-evidence.VzZ9J0/fourth-turn-complete.png`
（SHA-256 `967d9b027c447a80170b8b6b2107b0d6e40392e058b77641a07e487cf35ec756`）。
This proves that the exact cause chain of this continuous context passes through the packaged GUI,**It does not mean that all packaged acceptances are passed**。

Execution caliber correction: packaged acceptance list currently has **20 case IDs**, the previous "12 categories" in many places are old statistics.
This round only covers `N-03` A real continuous questioning/reopening episode;`N-03` "More than 8 messages"
The remaining 19 items still need to be settled item by item according to the complete list, especially active SSE/restart, approval recovery,
Multiple Agent fan-in, private chat/channel consistency, long history and narrow window. The current WIP has not been submitted, PR has not been created, and it has not been merged.

### 2026-09-25 packaged acceptance N-01: The naked URL swallows Chinese sentences, the source code has been repaired, and the GUI needs to be repackaged

Continue to create a standalone normal session in the same old packaged client, real composer input titles, paragraphs, lists,
inline/fenced code, the URL `https://example.com`, and the local path `.../todo.py`; the
captured input literal was `https://example.com；以及本地文件路径 .../todo.py` ("; and a local file path").
The assistant's title/paragraph/list/code block and local file chip have their own structures in the GUI, but user messages
The bundle's captured `；以及本地文件路径` text ("; and a local file path") was swallowed with the
web link, and the AX target became
`example.xn--com;-e65fpdu52b44gj2uxxnjiejv1m`;**Didn't click on this error link**.
The screenshot of the old package is `/private/tmp/ling-e6-qa-evidence.VzZ9J0/n01-malformed-url-before-fix.png`
（SHA-256 `53a61e14d7e29fcc69555ee9c9bd3da832d7ab3bec2c3d9dfeea4bec8e846591`）。
SQLite `conversation_items` the original `body` Correct, not overwritten; composer parser is also correct
Cut out `https://example.com`. Root causes are shared `parseMessageBody`:GFM for naked URL
`link.url` Contains subsequent Chinese, the rendering layer directly trusts its target. Only sharing the bare GFM link of UI-core
and plain-text linkification entries are split on natural language boundaries; explicit Markdown internationalized URLs are preserved.
Added test first red then green, UI-core **184/184**、Web unit **353/353** Passed; source code directly
Recurrences only occur `https://example.com` Links, independent Chinese text and workspace file tokens.

**N-01 is still fail/to be retested, not pass.** `package:mac` The source code construction phase passed,
But Electron Builder is accessed during the macOS packaging stage `20.205.243.166:443`
return `ETIMEDOUT`, the entire command exits 1; the existing ZIP hash is still the one from the previous section
`9a372645…`,old `.app` Nor has it been replaced. The complete package must be regenerated after network/cache recovery.
Strictly verify the signature, then reopen the session on the real packaged client, and check the link's display name, tooltip,
The clickable target and Chinese body/path are both correct, and then continue with the remaining assertions of N-01 and other cases of packaged acceptance.

### 2026-09-25 packaged acceptance N-01 New package reopened and retested: the bare URL boundary passed, and the entire item was not settled

The previous Electron Builder download timeout has been restored and re-executed. `package:mac` Success; new ZIP
`apps/desktop/release/Ling-Stack-0.1.2-alpha.1-macos-arm64.zip` SHA-256 is
`89b7c2e09843adfd5f91ceb7efbbbe878450c30d7408494feea1c726e51d9738`，
with old package `9a372645…` different. Both the build product and the dedicated QA copy passed
`codesign --verify --deep --strict`. Dedicated client restarts as PID `17935`、daemon
PID `17965`, still only listens to the isolated port `127.0.0.1:17907`;Original workspace
`/private/tmp/ling-e6-isolated-v2-workspace.o5h4l5` And the existing history is preserved and untouched
`17891`. Old dedicated apps are saved in
`$HOME/Applications/Ling Stack E6 Validation QA 20260925.old-app-backup`。

The replacement copy misses the original QA App when it is launched for the first time. `LSEnvironment`, only the default homepage is opened;
Then exit normally, check and restore from backup `LING_STACK_DAEMON_URL` and
`LING_STACK_DEFAULT_WORKSPACE_CWD`, re-sign ad-hoc and strictly verify the signature before starting.
The first default homepage cannot be regarded as evidence of isolation acceptance. The most recent conversation initiated by the second time is confirmed to be the original quarantine
History, the native screenshot after restarting the N-01 typesetting session is
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n01-new-package-reopen-real.png`
（SHA-256 `c3781bc819cc1a09cf9b6f4f76574982558f615e1d37f44a488c79d8edd41946`）。
AX tree appears simultaneously `AXLink (example.com) [help="https://example.com"]`,independent
the captured `；以及本地文件路径` text ("; and a local file path") and `todo.py` File button;
the old version's mistakenly created punycode link
no longer appears and the external link is not clicked. Titles, independent paragraphs, numbered lists, inline code,
`python` Code blocks also maintain structure. This will only display the naked URL/Chinese boundary of N-01 and reopen it.
Marked as true packaged GUI partially passed; N-01 remaining assertions and packaged acceptance other case IDs still to be itemized
Accept, do not submit PR, do not merge.

### 2026-09-25 packaged acceptance N-01 lineage supplementary review (still not passed in full)

Read-only verification of isolated SQLite, current packaged window (client PID `17935`,window
`37960`) displays the typesetting session corresponding to `ling_threads.id =
thread_08c71ff6-3f59-4115-88fa-ba9829a4f9ee`，`surface_kind=direct`、
`relation_kind=root`. This round `ling_turns.id =
turn_normal_3cc3bf5870dedbb1789819241e2b167778d770d0ecb93d70fd59ac42a952b70e`；
`run_sessions.id = run_86916ae4-c3ec-400c-95f0-d2f9263825ff`，
`work_unit_attempts.id = work_unit_attempt_ef0f8182-6cb7-4c3b-9cbb-b5e3c21018c8`。
`conversation_items` Only sequence 1 `user_message` with sequence 2
`assistant_message`, both are committed; Run starts with seq 83 `result` Finish,
Status succeeded. This only proves that the plain text round has a persistence source, but does not prove that all UIs of N-01
The assertion or remaining packaged acceptance case passes.

The screenshot of reading the real window again is
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n01-lineage-snapshot.png`
（SHA-256 `d122bea4c5ccea32e3b62738e1cf19ca49c9295a5b134eef30061a3e5adb8894`）。
Copy has been previously clicked for real: the clipboard contains the title, two paragraphs, code and links, and the original clipboard has been restored;
The background AX/pixel click does not take effect. Only the authorized short-term foreground click is successful. The background input cannot be failed.
Record as Ling Copy failed. complete `case.json`、`semantic-state.json`、
`lineage.json`, desensitization logs and hover/path permission assertions still need to be completed, and N-01 remains partially passed.

### 2026-09-25 packaged acceptance N-02 status mismatch and new package retest (still not passed in full)

The background AX of the dedicated client old package has been switched to the small project session, but the screenshots still cache the old frames of the layout session;
With the user's authorization, the window can be temporarily moved to the front and back, real screenshots
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-foreground-confirmed-partial.png`
Only consistent with AX. Isolating generation 4 in SQLite
`terminal_report_5bfab715-2981-43c3-ac75-a4459c3ebf2c`
for `partially_succeeded`, the old package read that fact line as "blocked".
The root cause is that the shared projection maps partial completion to blocked; the old adaptation of the channel will also change from the WorkCell state
Inferred succeeded. Both layers have been changed to retain the original outcome of the verified TerminalReport,
Added independent status copywriting, warning icons and tests. Return to red first and then green: UI-core 185/185,
Channel emulation end-to-end 8/8, web type checking &amp; `git diff --check` pass;
The full version of Daemon 2033/2033 passed before this fix.

up to date `package:mac` Success, ZIP SHA-256 is
`65ded4025b1555ab4c0622155a4aa3d43a9b3bc6b6a789b46170cccb1730615c`，
The app passed strict verification. Keep old QA copy for later replacement
`Ling Stack E6 Validation QA 20260925.app`, restore the original isolation environment variables and re-sign;
New client PID `38205`、daemon PID `38229` Listen only `127.0.0.1:17907`。
Initially, LaunchServices mistakenly selected the backed-up old package, and the old daemon exited; exiting the mistakenly launched instance,
After unregistering the two old copies and explicitly registering the new package, check the actual process path before continuing with acceptance.
New package screenshots
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-new-package-partial-status.png`
（SHA-256 `a8cb947f11d9bfa2738e918a401339ebb50117d191686421d38c3f97fc023f02`）
Displays "The task has been partially completed. · Partially completed", yellow icon, generation 4,
2 changes and 2 risks. The screenshot also shows the interior `find content` and patch plan attachments into the report expansion area,
Its visibility boundaries need to continue to be reviewed. Complete assertions and such as read×3, diff, commands required by N-02
The four-piece set of evidence is not yet complete and cannot be recorded as passed; all 20 case IDs of packaged acceptance have not yet been settled.
No PRs or merges are being submitted yet.

### 2026-09-25 packaged acceptance N-02 Internal attachment out-of-bounds repair and real new package retest (still not passed in full)

In the same isolation database, the report of generation 4 puts `runId/.../find-content.md` Copy of tool content,
`.ling-stack/provenance/.../forward-plan.json` and `inverse-plan.json` As a delivery accessory.
`RunArtifact` Real evidence of this is documented, but the old projection only filters by a few titles and lacks the Host pair internal storage path
Visibility classification. After repair, Host retains the original artifact and lineage in TerminalReport evidence,
Mark the attachment references of the run storage, provenance, harnessness, and workflow paths as `developer_only`，
And don't attach such references to public step/operations; the Changed path of the real workspace file still comes from the atomic action.
Shared UI projections simultaneously process old reports by structured path, clean attachments and duplicate source references, and preserve file changes.

Return to red first and then green: Daemon related 41/41, conversation-ui-core 186/186, three types of conversation
Playwright reports Privacy 8/8, Core/Daemon/Web type checking passed. New macOS ZIP SHA-256 for
`8ffb94e0ff3129ee553716d330f37e848c42efc2c5e0e842b37f710df857a065`。
independent copy `$HOME/Applications/Ling Stack E6 Artifact QA 20260925.app`
Use the new package yourself `ElectronAsarIntegrity`, only inherit the isolation environment variables of the old QA copy and re-sign;
PID after startup `67247`、daemon PID `67259`, only listen to `127.0.0.1:17907`。
First copy the entire old `Info.plist` Causes old asar hash to be inconsistent with new package, Electron SIGTRAP;
The crash report and the two package hashes have been located, and the copy has been rebuilt using the original plist of the new package without changing the source code or the old QA package.

The screenshot of the same session on the new client is
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-artifact-new-package-open.png`。
Isolating SQLite latest generation 5 is still `partially_succeeded`;evidence artifacts is 17,
Reported public artifacts dropped from 11 in generation 4 to 0, while changes are still 2 and risks are still 2.
Screenshot display `Changes 2`、`Risks 2`, no longer displayed `find content`、forward/inverse plan；
The user frontend has been restored. This item is only a partial pass of the internal attachment boundary of N-02, read×3, diff, command and other assertions,
Four sets of evidence and packaged acceptance. The remaining 20 case IDs have not yet been settled, PRs have not been submitted, and they have not been merged.

### 2026-09-26 packaged acceptance N-02: The approval waiting error was displayed as failed. It has been fixed and retested in the new macOS package.

The next round of real requests for the same isolated small project is added `tests/test_todo.py`, read first `todo.py`、
`README.md`, write out the test file, and then request to run
`python3 -m unittest discover -s tests -v`. The old package displays both the approval card and
"Ling Assistant is temporarily unable to complete this request."; at that time `ling_turns` and Run are both
`waiting_for_approval`, not failure. After approval, the original Turn is successful, the command exit code is 0, and both tests pass.
The waiting state screenshot of the old package is
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-new-turn-approval-foreground.png`，
The final screenshot is
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-new-turn-success-foreground.png`。

Root cause in normal session detail projection:`waiting_for_approval` folded for display `blocked`,blank
Assistant messages are therefore filled with generic failure text. The Host's Run/Turn/Approval facts remain unchanged; it will only wait for approval
Projection to non-final state `running`, represented by a dedicated approval action/card waiting. Added Daemon regression use case first red
Back green,`narration-owner.test.mjs` 17/17；Desktop `package:mac` Successful, Candidate ZIP
SHA-256 is `52c148c944ac67c5d065cb27253c8940a9cbc61ddc4279b698cd87335f86191d`。

The new quarantined copy is `$HOME/Applications/Ling Stack E6 Approval QA 20260925.app`，
Same build `app.asar` SHA-256 is
`056d53c2eb3669323ccd025faa1b3b0b7522078282d292a8fe75dddec72103d1`。
Only inherit the isolation environment key and retain the new package itself `ElectronAsarIntegrity`, and pass strict signature verification.
First QA copy mistakenly had extra changes `CFBundleName`, SIGTRAP during Electron initialization phase;
After restoring the original value and re-signing, the PID `20083` Isolate daemon PID `20542` Start normally, still only use
`127.0.0.1:17907`. No modifications were made to the quarantine database or original test history to produce a pass.
After this source code change, all Daemons will return to 2035/2035 with zero failures.

Send the read-only test command to the new package in the same normal session, Turn
`turn_normal_ab8811fd29e433f85ed62919401125a643ccd16ac1a240e28536bf0cfd905282`、
Run `run_ebbed4fb-b3db-4be1-90e1-8ff72b90a548`, approval
`approval_6ebeb445-e1c2-4e1d-b319-f920167499dc`. Screenshot of real waiting state
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-approval-fixed-new-package.png`
（SHA-256 `a9b5d3e9d01ba7e5f5aebf75d0996f1e880ebd1bad37fafac3740c2fd7221dd6`）
Show approval card, waiting action and non-failed "thinking"; after approval once, RunEvent has
`approval_approved`、`tool_update`、`tool_end`, command exit 0, 2 tests OK,
Turn `succeeded`，TerminalReport `succeeded`. Final state screenshot
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-approval-fixed-success-new-package.png`
（SHA-256 `aeba3cd14d51de614da9b4c27fda931494e844073fa4a0f59b0580002bd568fd`）。
After each brief foreground screenshot, check and restore ChatGPT as the foreground. Here only the settlement approval waits for errors that appear to have failed.
Real GUI return; for this sub-case `case.json`、`semantic-state.json`、`lineage.json` and
Desensitization logs are recorded in `/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-approval-waiting/`，
Unknown renderer/virtualizer internal field explicitly `null`, not guessed from the screenshots. N-02 Whole term
read×3, diff viewer and corresponding complete evidence, as well as packaged acceptance and remaining case IDs are not yet fully completed.
English is still displayed at the bottom of the Chinese interface `Help me approve`, need to be in the packaged acceptance localization/settings item
The check is settled, and this partial success cannot be regarded as an overall pass.

### 2026-09-26 packaged acceptance N-02: three reads, three diffs and command evidence (cross-package reopening)

Isolate the real run of small projects `run_df5a7cab-7b0b-41ad-84d1-ba982be46b39`
Keep three independent reads `todo.py`、`README.md`、`tests/test_todo.py`, and then edit these three
file and run `python3 -m unittest discover -s tests -v`. There is a model description between the three reads,
Keeping three atomic actions pressed by batching boundaries is correct behavior. Host has three corresponding copies of `.diff`
artifact; previous normal session `fileChange` Projection is not carried `changePreview`, causing the UI to have
The "View diff details" entry cannot open the real differences. Now fixed
`canonical-transcript-projector.ts` artifact-to-action association, and cross-action/
scope is incorrectly associated; the corresponding test is first red and then green, conversation-ui-core 187/187, Web type check and
`git diff --check` pass.

Newly packed ZIP SHA-256 for
`f80fe6e8c4a85749fd10fcf982a075482bf035b4378f7a1c1f0b4ffa6538b9ef`。
Standalone signed QA client
`$HOME/Applications/Ling Stack E6 Diff QA 20260926.app` to be independent
`LING_STACK_HOME` Start, restart the same persistent Run and actually click on three diff entries, all displayed
Differences in the respective files; the command details show cwd, two tests passed, and the Host exit code is 0.
The four pieces of evidence are in `/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-read3-diff/`;in
`case.json` clear `simulation=false`, the execution package is different from the view package, and assertions have not yet been run.
All JSON passes `jq` Syntax verification, the SHA-256 of the five referenced screenshots is consistent with the record.
After the dedicated client was temporarily put aside for review, the screenshot of the small project session is as follows
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-foreground-refreshed.png`；
Then check that ChatGPT is in the foreground again. Cua's exact z-order validation of target window returns partial
(auxiliary `Window` The window is ranked first), so only the screenshot content and the foreground process read back are used as evidence.
This exact window activation verification is not claimed to pass.

This item is a cross-package reopening verification of the same Run, not a new package that completes the entire execution process;
`allN02PhasesInOnePackage` Still marked with packaged acceptance full matrix `not_run`. Chinese interface
`Help me approve` Still need to be dealt with individually. Not committed, pushed or merged.

### 2026-09-26 The packaged acceptance approval copy directory is broken: the source code/new package has been repaired, and the GUI is still to be verified.

The Chinese approval mode in the new package still displays in English `Help me approve`. The root cause is the old age of the Web
`zh-CN.ts` There is already "Help me approve", but `I18nProvider` What is actually loaded is
`@ling-stack/localization` Compilation directory, specification `zh-CN.json` The key is missing;
The regression test for the newly added compilation directory before the revision was in English and failed. The key has been added in the standard en-US/zh-CN directory.
The remaining 53 directories only have mechanical synchronization keys, source revision and source hash, and retain the original translations.
The automatic translation service connection timed out, so the new key temporarily falls back to English in other languages and does not pretend to be a complete translation.

After repair `@ling-stack/localization` Directory check 55/55, 6547 keys, test 11/11;
Web `check:i18n`、`git diff --check`、macOS `package:mac` All passed. New ZIP SHA-256
`c069f99b23638cf39af429ae45bde12725e29a6e3e5a341e8f9b9a9001799b92`；
Strict signature verification passes, and the web asset and `app.asar` Chinese catalog
Read back the target key and Chinese translation.

Standalone QA package `$HOME/Applications/Ling Stack E6 Locale QA 20260926.app`
daemon code 1 when first pointing to the old quarantine project; reproduced as packaged binary to explicit
`runtime_already_running`: This project has been replaced by the old QA daemon PID 69251, port 17907
Possession. The old daemon was not terminated and the persistent database was not changed. The second independent instance uses the new temporary workspace with
User root, port 17915, client PID 3008, daemon PID 3012; startup log confirmation
`daemon.ready`、`daemon.connected`、`main_window.loaded`. Its window ID 38903 is in
Unable to obtain provable AX/pixel frames under current macOS session (the foreground process read back is also empty),
so**The Chinese display of the new package GUI is still `not_run`**, you cannot use strings in the package or startup logs to pretend to be screenshots.
Original N-02 client, run and screenshots remain unchanged; read-only capture should be prioritized in desktop sessions that are available again
Composer of this new package, verify that "Help me approve" is displayed, and then continue with the remaining cases of packaged acceptance.

### 2026-09-26 packaged acceptance Continuation: New package Chinese actual test and three types of conversation regression

The Chinese display of the new package GUI in the previous paragraph is still `not_run`"has been updated by subsequent actual testing. Independent Locale QA
Client PID 3008, window 38903, short time before and after, native window screenshots
`/private/tmp/ling-e6-locale-help-approve-foreground-20260926.png` with same window
AX controls all display "Authorization mode has been selected. Help me approve", and the English button copy is no longer displayed; it has been verified after operation.
ChatGPT PID 84715, window 36552 restores the foreground. This client does not have a chat model configured, so this is only billing
The packaged GUI sub-item of the Chinese approval document, not N-02 or packaged acceptance, is passed in all cases.
The SHA-256 of the front-end screenshot is
`d232b4f171388261db2d48b842fd06f12af4c53c01bb7284df0542aadff67b3e`。

Full browser regression for three sessions was initially 160/163. Find out item by item: Normal session Full Access
The test still looks for the old button copy; the proposal accepted by the channel shows a "View task" with invalid clicks; the development status
Although the multi-Agent sample is injected with TerminalReport, it lacks the submitted thread/turn/fingerprint
`terminal_report` Item, based on existing fact access should be hidden. Test targeting has been updated separately, only in
Display the entrance when the proposal is operational, and complete the internally consistent Item anchor points and projection wiring for the development sample.
**No relaxation of production reporting access control**. Orientation 3/3, Web Unit 353/353, Web Type Checking, and
General conversation/channel/teammate private chat E2E 163/163 all passed;`git diff --check` pass.
Then full position `corepack pnpm typecheck` and `corepack pnpm test` All end with exit 0.

The old Diff QA client PID 69247 is no longer running at the time of this review, and the original window 38835 has returned
`window_id_not_found`; Existing N-02 screenshots remain in
`/private/tmp/ling-e6-qa-evidence.VzZ9J0/n02-foreground-refreshed.png`。
The old client has not been restarted or its persistent run modified. The above web source code modification occurs during the Locale QA package build
**after**, so the SHA-256 of this package only proves Chinese document items; subsequent complete packaged acceptance GUI acceptance must
Repackage the latest source code. There are currently no commits, pushes, PRs, or merges.

### 2026-09-26 packaged acceptance Latest package review: normal conversation real picture and private chat capture boundary

The latest source code is at `codex/e6-safe-continuation@3ffd2681` Add uncommitted WIP and repackage,
macOS arm64 ZIP SHA-256 for
`a9dc073f71b6496fe442dac2ba2e9e08ce4776dda95d4a5ea1fa1f39ad2909ac`，
DMG SHA-256 for
`3440422d4d4d392eb632d5754776813487d2dbe978cedd6b350a7a177811a282`；
App bundle `codesign --verify --deep --strict` pass. Quarantine client
`Ling Stack E6 Latest QA 20260926.app`(PID 34932, window 39168, port 17916)
exist `/private/tmp/ling-e6-latest-qa.zDpIer/workspace` Open an existing small project normal session.
After a short foreground refresh, a screenshot of the real window
`/private/tmp/ling-e6-latest-conversation1-front.png`（SHA-256
`5e0ddf45b55c9940ad5b0d065437197f1cec86843fd8ace8f3426da7fa0d3eac`）
visible `python3 -m unittest discover -s tests -v`, two tests `ok`、`OK`、
Exit code 0, completion status, file changes, and "Help me approve" in Chinese. This is the latest package**Already Run
Reopen display**Verification does not mean that the entire N-02 phase is executed from scratch in this package; N-02 or packaged acceptance cannot therefore be judged as completed.

Serial full position test `corepack pnpm --workspace-concurrency=1 -r test` has come to an end and is over;
Observed Core 2035/2035, remote-client 9/9, mobile 28/28, CLI 68/68
None of the final abstracts failed, Web 353/353, remote-protocol 40/40 and typecheck passed separately.
This time, the continuation tool only retained the final test output and did not retain the final shell exit code of the aggregation command.
Therefore, it cannot be claimed that the full warehouse gate has passed completely through this alone.

As you continue to check private messages, the main title of the Cua Driver accessibility tree has changed to `Engineer`, but the background window captures
Still showing old frames from the last normal session; transient `delivery_mode=foreground` Clicks are restored faster than
Electron redrawn, screenshots still haven't been updated. Cua Driver's read-only typed browser bind return
`browser_route_unavailable`, you cannot use the screenshot of the CDP page in the same window to supplement the certificate. Based on user authorization,
Will**Exact QA App bundle ID** Briefly brought to the front, waiting for redraw, captured by Cua Driver,
After restoring the ChatGPT PID 84715 front desk, the actual image of the trusted private chat window has been obtained:
`/private/tmp/ling-e6-latest-private-reply-front.png`（SHA-256
`2c9879f7811fb0eb4d5686771eecd165f093b6a3c37cc994af1cb167d5e1664e`）。
In the picture there is only Engineer's reply, the text and two lines `python` fenced code is rendered separately, user message is on the right,
Engineer messages are on the left, with no other teammate messages or tool rows.

Read-only SQLite verification:`teammate_direct_messages` The current round of users and AI messages are bound
`teammate_builtin_engineer`,same `dm_thread_a007aee1-bff0-4c70-b27c-4814159b91e2`；
`ling_threads` Belong `thread_071c598b-b950-4ce7-b9f2-5e45baf077fa`, kind is
`teammate_direct`, surface is `direct`,state `succeeded`；
`turn_19a52abc-699e-4285-95af-d5fce9afc81c` and
`run_44ecb0e7-4ba9-4406-bfda-1d0d41ca1f2a` All belong to Engineer.
The Run events only have the message/turn/run life cycle and text delta, but no tool events.

This input delivery**Not clean**: First time backstage `type_text` newspaper `delivery_failed`，
Immediately after the foreground retry, a repeated prompt word appears in Composer, and then the AX send button actually
Duplicate text submitted. Whether there is late background input has not been confirmed; it may also be handled by the Ling editor.
Not yet attributed; this round cannot be counted as an input path pass. P-01 only records "private chat attribution, reply and code layout"
Partially passed, N-02 equivalent command/file task, copy/hover and duplicate entry root cause still pending.
No source code or other client data has been modified, and it has not been committed, pushed or merged.

When the same Engineer private chats for another round of continuous questioning, only call**once**front desk `type_text`，
There is no background to retry after failure. The client's AX/screenshot in the background still retained the old frame for a while, but after a brief refresh,
The Composer text is exactly as expected; after one AX send, the original text of the user message in SQLite is exactly once,
same `dm_thread_a007aee1-bff0-4c70-b27c-4814159b91e2` The Engineer replied with
"Received for the second time" corresponds to `run_0886ab2f-4166-497f-b2e7-ce0b3f91703f`；
The Run still only has text and lifecycle events, no tool events. Final front desk screenshot
`/private/tmp/ling-e6-latest-private-second-reply-front.png` The SHA-256 is
`d0edfff84b407b5270d4eb047950949fd22ad6262bef34a8e450291bebee880e`，
It shows two consecutive rounds of private chats, the user’s right side and the Engineer’s left side, code blocks, and the second round of plain text replies.
ChatGPT is back in the foreground again. This round narrows the scope of reasons for repeated input: a single foreground input does not recur,
But the first background call returns `delivery_failed` Whether there is late input at the time still requires evidence from the Cua delivery layer;
This cannot be used to directly determine that the Ling editor has a duplicate writing bug. Continuous plain text/typesetting/attribution of P-01
Partially passed, full command/document equivalence matrix still pending.

### 2026-09-26 packaged acceptance P-01: Real retest of private chat approval anchors and duplicate lines

Perform a new read-only task in the Engineer private chat of the isolated QA workspace: sequential reading
`README.md`、`todo.py`、`tests/test_todo.py`, then run
`python3 -m unittest discover -s tests -v`。Run
`run_7e07a668-bab9-4fe0-b562-6bbbcda9a21f` in 3 groups of reads
`tool_start/tool_end` both exist; the command is in `approval_requested`(seq 105) pause,
Approval `approval_dbb53ab1-8827-45ba-9971-30198296706b` Selected by real clients
`approve_once` later for `approved`, then `approval_approved`、`tool_update`、
`tool_end` and success final states have been built into SQLite. The test output is 2 passes, exit 0, and no workspace file is written.
Waiting for screenshot `/private/tmp/ling-e6-latest-p01-approval-front.png` The SHA-256 is
`6721db1f122942fffa68b049304e7503ca6c6a497457cb994d465bc9320da3c0`。

Screenshot of the old package's final state frontend `/private/tmp/ling-e6-p01-terminal-front.png`（SHA-256
`007d9e0d128e4c2e5de437b8aa39062b86f735b07e66001b150d7846f0b86ae6`）
Still showing `Activity unavailable`: The approval record and RunEvent have been persisted, but the Turn
`conversation_items` only `user_message`,No `approval_request`/
`approval_decision`; The shared adapter originally only checked these two Items, resulting in lack of anchor point diagnosis for approval.
Host's `ExecutionAction` Already have the same approval ID, Run, toolCallId, participant and real user
Item anchors, so the adapter now only uniquely matches the above identity and the anchor belongs to the same workspace/thread
(When the action turnId is known, it must also be the same as Turn). It is reused without rebuilding the Item or relaxing the projector.
Missing anchor access. The first version of the new package proves that the diagnosis is gone,
However, the additional approval line runs after the final summary; the second version uses the same action to carry the approval status and suppresses this line.
Duplicate, misordered supplemental lines. Independently approved items are still displayed according to the original rules.

The final macOS ZIP SHA-256 is
`1564465dfec8ac8939c7e907d944d970d17def8c03be237bef716c4a7590df38`，
Independently signed QA copies are
`$HOME/Applications/Ling Stack E6 Anchor QA 20260926.app`；
`codesign --verify --deep --strict` pass,`app.asar` Exactly the same hash as the latest release.
Screenshot of the final status of the front desk after reopening the same private chat in this package
`/private/tmp/ling-e6-p01-terminal-final-bottom.png`（SHA-256
`b82441d95e299aa43c27e7628660ba07c206860812a196610f7aa40ef5cbccfc`）
Display summary of 3 reads, command fact lines, and 2 test passes; none `Activity unavailable`、
There is no independent review and approval after summary. ChatGPT has returned to the foreground.`canonical-transcript-snapshot.test.mjs`
19/19、`canonical-transcript-projector.test.mjs` 58/58, Web typecheck and diff check
All passed; the test covers pending/approved of normal/private chat/channel and fail-closed of identity mismatch.
complete after `corepack pnpm --workspace-concurrency=1 -r test` Ended with exit code 0.

**settlement boundary**: This is a re-projection verification of the real old Run by the new package, not a re-run in the final package.
The complete stage of pending→allow. P-01's hover/copy, file modification equivalent tasks and first background input
The duplicate reason has not yet been settled; all 20 case IDs for packaged acceptance have not passed. There are no commits, pushes, or merges in this round.

### 2026-09-26 packaged acceptance P-01: The private chat approval card mistakenly entered the narrow column on the right

A screenshot of the real client shows that the card to be approved is squeezed into a narrow column on the right side of the private chat, and the text is folded and cropped. The root cause is
`TeammatePrivateChatSurface` Use naked while pending approval `RuntimeApprovalComposerGate` replace
Normal Composer; the latter comes with Column 1, Row 2 `.teammate-private-composer-owner`，
The approval card does not have this layout container and is automatically placed in subsequent columns by CSS Grid. Now reuse the same approval card
owner, does not change approval decisions, operations, or SQLite data.`app.spec.ts` Add owner ownership and
Main content column geometry assertion: 1/1 failed before repair, 1/1 passed after repair; related approval E2E 12/12,
Web typecheck, Desktop build and diff check passed.

Repaired version of macOS `dir` wrapped in
`/private/tmp/ling-e6-approval-layout.xoNKmg/mac-arm64/Ling Stack.app`，
`app.asar` SHA-256 is `b56e94f16763f323ff2f07bb37c2dad033492cead8667e0d8b33ed9189e27143`，
`codesign --verify --deep --strict` pass.**This package has not replaced/launched the dedicated QA client,
So the real packaged GUI reenactment and packaged acceptance still haven't passed**;See also in the screenshot
`Activity unavailable` It needs to continue to be checked according to the approval anchor fact chain, and settlement cannot be repaired by this layout.

### 2026-09-26 packaged acceptance P-01: Internal provenance artifact mistakenly entered the public session timeline

Private chat with Engineer about real Run `run_59b275b9-ca28-4073-9e1c-8881b56dcd22` in the read-only projection of
All 6 approvals can be attributed to their respective real actions; there are also 6 artifact missing anchor point diagnoses, which come from 3 file modifications.
produced `Workspace forward/inverse patch plan`. These `.ling-stack/provenance/...` JSON
Is the Host's internal evidence for restore/revoke, with `sealedPayload`, should not be used as session deliverables or forged
conversation-item anchor. Original normal/private chat details `listArtifacts` If the full amount is returned, the timeline will
Treat it as a visible artifact and report it `missing_anchor`。

Now a new shared Host artifact visibility projection: normal/private chat DTO excludes internal storage paths and removes them from all
Public artifact removal `sealedPayload`; TerminalReport evidence is determined along the same internal path.
The shared front-end adapter filters internal artifacts for ordinary, private chat, channel and depth-1 sub-Agents;
If the real workspace artifact lacks an anchor point, the fail-closed diagnosis will still be displayed. Regression fails first and then passes:
Web canonical snapshot 20/20, general/private chat details 24/24, TerminalReport evidence 25/25,
privacy 6/6, Daemon build and Web typecheck passed,`git diff --check` pass.
**The file modification task has not been repeated in the repaired version of the packaged macOS App; this item cannot be marked as packaged acceptance.**

This round is re-executed from the above source code `package:mac` Success, ZIP SHA-256 is
`087c7b1809ef949f3cfe10209b256dfced194995bf2343e11cde00a96cfda11c`，
`app.asar` for `80ac49c5727050ed4810d51db9c31b5d267b534dc4ef54b0ce8d868d86ea1c44`，
Web `index.html` for `72569752f7fed8623df584dfcf3c121eab6f75eba21a323fdee8042d031d2f2a`；
`codesign --verify --deep --strict` pass. Isolate temporary user data and packaged on workspace
The continuity smoke report is located at
`/private/tmp/ling-e6-packaged-continuity-HH1a9Hd5/report.json`,state `passed`：
Startup, migration recovery, SSE disconnect/reconnect, safe/no-checkpoint/effect-unknown restart, SQLite
Both lineage and daemon restart checks pass. Running original QA client PID 36412/36427
Not replaced, not exited; this automatic smoke does not have screenshots, hover/copy or real approval clicks and cannot be replaced.
Complete GUI case matrix for packaged acceptance.

Also uses the read-only private chat details of the original QA daemon (still contains 43 old public artifacts, 6 of which
Internal provenance) is fed to the current shared front-end projection, resulting in 17 visible items and 0 diagnoses.
This proves that front-end protection can handle real historical shapes, but is not yet a visual acceptance of the new package GUI.
This round will be executed later `corepack pnpm --workspace-concurrency=1 -r test`, 19 workspaces
The project's test chain ends with exit code 0; Web `check:i18n` pass. Test coverage is not a substitute for
The above-mentioned missing real client screenshots and interaction stages.
Targeted Playwright E2E for Normal/Private Chat Approval Composer and TerminalReport status is another 3/3.

Subsequent read-only audit findings `automation-context/` and `external-work/` It also belongs to Host internal input material,
Artifacts cannot be delivered as sessions. Now these two types of reserved paths are included in Host public DTO and shared
TerminalReport visibility determination;`media_jobs/` The real output continues to be visible. New regression fails first and then passes:
Daemon artifact/TerminalReport 26/26、Web canonical snapshot 20/20、TerminalReport
privacy 7/7。**This change occurred after the above ZIP packaging. The old hash does not represent the current source code; it needs to be repackaged.
The signature is verified and replayed on the real client, and P-01 or packaged acceptance cannot be settled based on source code testing.**

This time re-execute from the latest source code `package:mac`, exit code 0; new ZIP SHA-256 is
`aeb081d1a101e7714d28d9c78e0557731c61525d708ca22cfef16b7f551ff253`，
`app.asar` for `723f44ba8c3f5cb13ce757167bbdce9c2a2d59784e93987e66e778ab538b00c6`，
Web `index.html` for `9a070b044480f15f399b2f4f5548611b6e0d8b95796948a4c889a01ba014179c`；
`codesign --verify --deep --strict` and `git diff --check` All passed. Private chat approval card main column
Geometric Orientation Playwright 1/1, Daemon and Web typecheck passed. Dedicated QA on the fly
The client is still the old frontend, so these results are still not a substitute for real packaged GUI retesting.
Perform an isolation packaged continuity smoke on the new package, resulting in `status=passed`, verified startup,
Recovery, SSE reconnection, daemon restart and final status reporting; original dedicated QA client PID 36412/36427
Keep running, not replaced. The latest artifact/TerminalReport directed regressions are 26/26, 7/7, and 20/20 respectively.
This automatic smoke does not actually click the approval card, nor does it save the screenshot of the packaged acceptance GUI. It cannot be P-01 or complete packaged acceptance.
Mark as passed.

This additional execution of full Web Playwright (single worker): 1,035 passed, 67 failed, 26 did not run,
It took about 39 minutes,**packaged acceptance/PR threshold is red**. Failure distribution in old Dialog/title bar selector,
Channel sessions and proposals, settings/profiles, media, etc. cannot all be called product regressions or out-of-date testing.
Three test clusters have been settled based on root cause targeting: the automated title bar is portaled outside the page container (1/1 passed);
TerminalReport without public details should be static row, copy still available (4/4 passed);
Channel file recovery mock is missing result Item, Host that has been submitted and has the same fingerprint as the report
Press lineage to hide the report correctly, complete the mock and recover successfully/failure (2/2 passed).
The rest of the failures still need to be attributed and returned one by one, and the full amount of green cannot be calculated based on these three partial passes.
The dedicated QA client has not been restarted; the actual approval card location, new package internal artifacts and packaged acceptance 20 items
Screenshot/Semantic Status/SQLite lineage still pending acceptance. The next step is to check the outdated Dialog test and the new one.
Override mapping of the Composer contract before handling real session regression and after being allowed to restart the dedicated QA client
Repeat pending→allow and file modification. Currently no PRs are submitted or merged.

### 2026-09-27 packaged acceptance continued: The right layout will not be redone, Web E2E batch attribution

The main column geometry of the private chat approval card has been repaired to maintain the existing 1/1 directional verification, and the layout has not been re-modified this round. last time
Playwright's total remains at 1,035 passed, 67 failed, 26 not run, and cannot be moved up by partial pass
packaged acceptance or PR gate. The first batch of this round, 304 passed and 10 failed, the old model/title block/dark/ will be processed according to the root cause.
Language selector, think tank duplicate entry and normal session navigation receipt race condition; navigation receipt use case was originally continuous
3/3 failed, 3/3 passed after repair. The second batch of 81 items was 75 passed and 6 failed; Settings
The status of the title bar, authorization name, inference summary panel and channel summary button has been directionally corrected.

In the remaining fork-and-run use cases, mock has verified child Thread, Turn, Run, primary
turn-run link, the page also displays `Working on Implement child branch immediately.` and
`Working`;Failure only comes from assertions looking for removed `Task in progress` Card name. Assert press
Locating the running fact of the shared timeline;`runtime.spec.ts` and `settings.spec.ts`
running together **36/36**，Web `typecheck:ci` and `git diff --check` pass. Continue next
Settle other E2E in batches, then repackage and verify signatures from the latest source code to create truly packaged macOS
Screenshot/semantic/SQLite lineage/desensitization log four-piece set. Previously only
`app.asar=723f44ba…` It is determined that "corresponding to old source code" is inaccurate: the packaging configuration puts the Web UI separately
`Contents/Resources/web`，`app.asar` Sameness does not prove whether the Web UI is new or old; the entire package and
`Resources/web` Build resources. The dedicated QA client has still not been replaced or restarted.

Additional scan: Web full volume presses 10 failure threshold to stop at 482/1,128, 472 passes, 10 fails,
646 not running; the second half of the shard stopped at 115/563, 105 passed, 10 failed, 448 did not run,
The two results cannot be added together to constitute a full pass. The old assertions at channel 3 and session panel 3 are still closed
Summary marked pressed; channel old in two places `.message-bubble` Updated to shared timeline
protocol/approval fact, details and retry direction **3/3** pass.`channel.spec.ts` of
Summary Orientation **3/3** pass. old `ui2-channel-proposal-input-migration.spec.ts`
The editing Dialog that only tests the formal design exclusions has been deleted from this branch; the new Composer gate
Summary reselection, Allow/Deny, None Edit/Old Dialog has been replaced by `channel.spec.ts` cover.
Other scanning red items are recorded separately: media preview loading/Vite development client console errors, Sidebar
Recent height change, Braintrust lazy loading visibility, Full Access old "select to confirm" assertion.
These have not been itemized yet; there have been no product UI changes or packaged acceptance status changes as a result.

### 2026-09-27 packaged acceptance continuation checkpoint: right layout freeze, test entrance attribution

This round, in compliance with user requirements, the layout of the approval card on the right side has not been redone. Adjust only the obsolete contract for Web E2E:
Protocol reset Dialog is closed before cross-channel navigation; Summary is not required when hidden `aria-pressed`
If true, no additional clicks will be made after the space is restored to avoid reverse closing; normal session identity assertion follows
`initialReasoningSummary`、`initialAuthorizationMode` true dependency; channel approval and
Execution proposals are verified by Composer gate instead of old Dialog; blocked workflow step
Press Start/Start + run/Cancel with blocker text verification; loading of Council/Media
Change to explicit Promise gate to avoid 350–420ms transient assertions. The relevant orientation re-inspection has passed,
Web typecheck, production build and `git diff --check` All passed.

Production preview full scan passed on 629/1126, failed on 20, 477 Not running and one non-use case error
Trigger failure threshold.**20 product failures cannot be determined based on this**: The same batch of 20 red items in Vite
Restart the development server **20/20 passed**. Among them, the multi-Agent display-only demo is in
`channelWorkCellDemoFixtureEnabled()` Depend on `import.meta.env.DEV` clear limits,
Does not exist under production preview;`public-asset-url` The use case also explicitly validates the development server resource path.
Therefore, this set of E2E currently has a mixture of dev-only and production preview assumptions, and the production preview cannot be
Running is regarded as the only acceptance entrance, and the demo injection switch of the production package cannot be turned off to accommodate testing.

The only starting point for continuation: complete the complete scan of 1126 items under the current development server and settle the actual red items;
Then re-package the macOS package according to the latest source code and check `Resources/web`/`app.asar`/signature, at
Real screenshots, semantic-state, and SQLite lineage of the isolated QA client completing packaged acceptance 20 cases
and desensitization logs. The above test results do not replace packaged GUI acceptance; they are not committed, pushed, or merged.

### 2026-09-27 packaged acceptance New package startup and acceptance continuation

The approval card layout on the right continues to be frozen, and the relevant UI/source code has not been changed this round. Old QA client
`com.lingstack.desktop.e6anchorqa20260926` Exit confirmed. The latest ZIP SHA-256 is
`3106fb7929a0340250047cb7d644f8200407381a8c9dcea3b1fe5ae385a82828`；
The independent copy is located at `$HOME/Applications/Ling Stack E6 Latest Review 20260927.app`，
That `app.asar=723f44ba8c3f5cb13ce757167bbdce9c2a2d59784e93987e66e778ab538b00c6`、
`Resources/web/index.html=1be4492aa84b0f2810481f754e049e0362221f16dea16f787fa6bfcfb9cb6e85`。
Initial copy `CFBundleName` and `CFBundleDisplayName` When changing the name to a longer QA name at the same time,
Electron start trigger `SIGTRAP`(crash report `$HOME/Library/Logs/DiagnosticReports/Ling Stack-2026-09-27-050126.ips`）；
Restore only two items to standard `Ling Stack` and re-signed the independent copy, process PID 31020,
Window 40302 generated normally, QA daemon `GET /health` return `ok=true/readiness=ready`。
This proves that startup is related to the replica metadata combination, and the two name fields have not been isolated independently and cannot be asserted to be one of them.
The Electron root cause of a certain field; the original release package, old QA copy or product source code has not been changed.

Isolate packaged continuity smoke saved to
`output/e6-20260927-packaged-continuity/report.json`, 14/14 inspection passed, coverage started,
Migration recovery, SSE disconnect/reconnect, three restart results and SQLite lineage. This smoke uses isolation
fixture/relay, only proves the real packaged process chain and data facts, not the 20 packaged acceptance GUI cases.
Currently Mac lock screen, Cua Driver returns to window 40302 `ax_window_unresolved`、
`px_capture_unavailable`, another GUI entry also explicitly requires the user to manually unlock it;
Therefore, real GUI cases such as screenshots, hover/copy, approval clicks, and N/P/C/A/R/F are still `not_run`。
The user has been requested to unlock and then continue collecting from this window screenshot/semantic-state/SQLite lineage/
Desensitized logs, do not pretend to be GUI acceptance with health checks or smoke reports. No commits, pushes, or merges in this round.

### 2026-09-27 packaged acceptance The latest source code and new packages are back (GUI is still to be unlocked)

The layout of the approval card on the right remains frozen and has not been changed again. Web Full E2E In Repair Media Video Preview
`NETWORK_NO_SOURCE` After occasional permanent loading, the second round is **1127/1127 passed, 0 failed,
0 skip**;The result is located in `output/e6-20260927-web-e2e-postfix.json`. Previously imported theme single time
The timeout was not reproduced in independent replication 10/10, and the product code was not changed accordingly. Warehouse typecheck, document link,
License, public repository security, dependency security, localization and diff check all passed.

The latest macOS ZIP's SHA-256 is
`2590c58a70db5c12eed279c75958799033b08ac90da27279de27991bdcf7caf0`，
`app.asar` for `b875d31fb0316d8fa3361a8a20dff587124c81cb01a08b9f33c040b29836f4d0`；
In the bag `Resources/web` Consistent with current web builds,`codesign --verify --deep --strict` pass.
Rerun packaged continuity smoke of standalone userdata/workspace on this new package, report
`output/e6-20260927-packaged-continuity-postfix/report.json` for **14/14 by**，
Includes SSE disconnection/reconnection, three restarts, SQLite lineage and daemon restart; still running ones are not touched
Old dedicated QA client PID 31020. There are also Core 45/45, Daemon 45/45, Desktop 17/17
Item directed regression passed.

Real window 40302 still exists, but system session reports `CGSSessionScreenIsLocked=Yes`，Cua Driver
return `ax_window_unresolved`, window screenshots are also unobtainable; currently cannot be executed reliably
Hover/copy, approval click or screenshot acceptance.
So the 20 real GUI case IDs for packaged acceptance **Still not settled**, cannot automate 1127/1127 or
packaged smoke 14/14 is called packaged acceptance completion. After unlocking, let the latest package enter the isolation QA client first.
Keep the old history, and then press §6.3 to record screenshot, semantic-state, SQLite lineage, item by item.
desensitization log and `case.json`. No commits, pushes, or merges in this round.

To continue after unlocking, have been in the background from the latest `release/mac-arm64` Copy the standalone test app to
`$HOME/Applications/Ling Stack E6 Postfix QA 20260927.app`, only set uniqueness for the copy
bundle ID `com.lingstack.desktop.e6postfixqa20260927`, keep the standard display name `Ling Stack`
To avoid the startup exception of the last round of custom names, and re-sign temporarily. copy `app.asar` and
`Resources/web/index.html` The hashes are consistent with the latest release corresponding files, and the in-depth signature verification has passed.
**The replica has not been started; the old QA client and history have not been replaced.**

### 2026-09-27 recovery and completion/H1 continuation: real reply to input budget access control

Recovery and completion of target attachments also includes digest failure, single long run compression, memory freshness and unified tool result budget;
Packaged acceptance cannot be considered the only remaining item. Reviewed based on the current source code, Memory recall has been filtered by scope/health status and has
More than 500 items, Chinese lexicon, retraction, etc. return; Pi `session-factory.ts` Still set
`compaction.enabled=false`, H2 does not close the loop; H4 still does not unify model result budgeting and on-demand reading across tools.
Although the original channel hard summary has typed execution result,`messages.ts` This result is not consumed to form the final capacity gate.

This round first implements a necessary link of H1: channel tool-free reply in summary, web evidence, memory and system
After the text is all assembled and before Run is created, check the actual prepared input according to the selected model input budget;
No valid budget or excess protected pack/full input explicitly blocked; compatible model with no declared capacity
Following the Host's 8,192-token conservative window (not an exact capacity commitment), small inputs can continue, beyond
Conservative budgeting is blocked. after context-length
Compacted retry also goes through the same check and cannot be bypassed. New pure strategy 4/4, SQLite/Host integration 1/1
(provider will not be called and Run will not be created if the budget exceeds the budget), summary/Memory/12 rounds of historical related orientations, a total of 55/55,
The first round of the total channel volume was 223/223, and Daemon build:ci and diff check passed. Then check the real QA provider
For undeclared capacity `openai-compatible` Model; previously strictly unknown capacity rejection would block normal channel recovery,
It has therefore been adjusted to the conservative gating described above, and the test fixture capacity fields added to accommodate the strict gating have been withdrawn.
After final adjustments, Daemon build: ci, budget pure strategy/integration 5/5, unknown model visual summary, hard summary and
context-length retry directed 3/3, diff check passed. The total amount of channels 223/223 belongs to the previous operation of adjustment.
It cannot pretend to be a full retest of the final code; it will be merged with the remaining links of H1 before running the complete package.

**H1 is still not finished**: The typed failure result of hard summary still needs to enter traceable observation/recovery and final budget determination.
The system/tools budget and H2/H4 for other execution portals are still to be implemented. Since the above source code changes occurred in the previous section
After the ZIP/QA copy is prepared, that package and copy are now old builds and cannot be used for the packaged GUI of this round of changes.
Acceptance; after the reliability link converges, repackage, verify signature, and replace the isolated copy. Mac still locks screen, packaged acceptance real GUI
The case remains open. No commits, pushes, or merges in this round.

### 2026-09-27 recovery and completion/H1 Continuation: hard summary results and current input protection

The layout of the private chat approval card on the right has not been changed; its main column geometric orientation Playwright re-run **1/1 passed**。
The real packaged GUI has not yet been reproduced in the final source code, and packaged acceptance cannot be settled accordingly.

hard abstract typed `completed`、`generation_failed` The result is now recorded in the claimed
`channel_turn_dispatch` fenced of attempt `work_unit_progress` event; incompressible
`no_eligible_prefix` Also recorded. Summary planning exceptions are no longer swallowed as `undefined`, handed over to the dispatch worker
Produces a visible blocker. After the abstract fails, the current projection after submitted abstract and permission filtering is still used. Finally,
The prepared-input budget gate determines whether a reply Run can be created; failure does not authorize the discarding of the fact.

Targeted regression first finds an actual security gap:`buildContextPack` In the past, it would `priority=must_keep`
The current user input is treated as discardable `summarize` section, long requests may therefore occur when the model has not received the original text.
Show success. The new test failed before repair (the section that should be retained is actually `[]`); when the current budget is insufficient
Keep this section and mark it `overBudget`, the upper layer explicitly blocks, and the current request cannot be shortened silently.
Success summary, within-budget reply after failure, no compression prefix and over-budget blocking three integration/directed regressions **3/3**；
Daemon `build:ci` Complete test related to channel **364/364** pass. Daemon full volume follows
**2044/2044** Passed; after the full startup, another detail that only affects event attribution was added: asynchronous waiting in the summary
The previously captured dispatch attempt fence prevents old results from being incorrectly recorded for new attempts. final source code `build:ci`
and summary/budget targeting **3/3** Passed again, the full test has not yet been re-run on this last detail.
No commits, pushes, merges.

The next step is still single long run compression and unified model tool result budgeting of recovery and completion; automatic threshold compression of Pi SDK
The current dependency behavior is **After agent run ends** before triggering, directly
`session-factory.ts` of `compaction.enabled` Change to `true` Safe compression midway through long missions cannot be proven.
Real SDK isolation life cycle test will be run again this round **16/16**, where simultaneous confirmation of manual compact interrupts the active
The tool does not automatically resume running, overflow only has bounded retries, and cancellation must cover independent summary requests.
H4 entry review (History Pi 0.84.4) also confirmed `tool_result` hook replacement `content` After that, the SDK uses the replacement value
form a follow-up `tool_execution_end`;You cannot directly cut the existing Hook and still call the event a complete Host.
evidence. The next slice is to separate the complete atomic facts from the bounded model view and unify read/search/exec/MCP/dynamic.
After these links converge, they are repackaged, signed, and packaged acceptance is completed. A four-piece set of 20 real GUI cases.

### 2026-09-27 recovery and completion/H2 continuation: atomic evidence of compression life cycle (automatic compression is not turned on)

The layout of the private chat approval card on the right remains frozen; the UI of this slice has not been modified. History of Pi SDK 0.84.4
`compaction_start/end` with assistant `message_end.usage` Projected via Runner whitelist
Enter typed RunEvent; Host is filled in from the current execution fence `attemptId`, SQLite saves ordered events.
Public events only include triggering reasons,`sdk_installed/aborted/failed`, Whether the SDK intends to retry,
Integer token count and bridge policy version, without summary body, provider raw error, or SDK Session.
`sdk_installed` Explicitly only means that the SDK memory digest is installed,**Not a Host recoverable checkpoint**。

Real SDK fixture coverage success/failure and private content is not leaked; Core regression proves cross-connection readback order,
The old Attempt cannot append end events; Daemon fixture verifies Runner→Host ownership.
Contracts 85/85, Runner 184/184, Core execution access 23/23, Daemon continuation
14/14, Daemon full quantity 2044/2044, related three guarantees `build:ci` and `git diff --check` pass.
No testing of real models or packaged GUIs; no commits, pushes, or merges.

Still need to be completed: model boundaries, Host checkpoint content and CAS for safe compression mid-run,
Approval/required/cancellation and daemon restart are continued. Can't just open `compaction.enabled`：
The SDK may also trigger threshold compression between tool rounds, and success depends on the safety cut point;
Manual `compact()` The active tool will be interrupted and will not resume automatically. H-02/H-05/H-06 and packaged acceptance remain `not_run`。

### 2026-09-28 recovery and completion/H2/H4 Continuation: checkpoint identity, evidence verification and artifact streaming reading

The UI on the right remains frozen and has not been modified repeatedly. The repeated creation of Run compaction checkpoint is now verified and fully restored.
Identity (Model, Strategy, Goal, Constraints, Predecessors, and Pending Associations) rather than just relying on event keys to return old rows; return first red then green.
Daemon recovery evaluation, recalculation of sealed snapshot/summary summary and verification of payload lineage, permission drift,
Workspace water level changes, unknown side effects, and summary tampering all fail closed. Automatic compression is not enabled.

H4's artifact unscoped content request used to read the entire file synchronously; now it is changed to a stream with backpressure, retaining media and downloads
Full response; explicit range is still limited to 1 MiB. 2 MiB full response and range read pass. Run artifact
List/item metadata, RunEvent history and live SSE are no longer exported either `sealedPayload` or its SHA-256
Fingerprint (return first red then green),
The Host SQLite fact remains unchanged. this**no**
participant/action Authorization or proof of completion of total transfer budget per request. Real SDK adds counterexample description
`agent_end` The end of the post-compressed view may be assistant, which cannot be blinded after restarting. `agent.continue()`。

Core full volume 1001/1001, Runner full volume 193/193, Daemon single file concurrency full volume 2048/2048,
Core/Daemon build/typecheck and `git diff --check` pass. Daemon runs concurrently with four files by default.
There is environmental contention on this machine; the same approval case passed when re-run in isolation, so the single-file concurrent result was ultimately used.
H2 next step is independent provider-dispatch fence, true summary/accurate model view before next model request
Atomic checkpoint, and recovery that distinguishes between "completed closing" and "tool loop continuation". H4 remaining
Authorization and overall budget. packaged acceptance The 20 latest packaged macOS GUI cases have not yet been completed and cannot be declared accepted.

### 2026-09-28 recovery and completion/H2 real SDK point cut counter example

Previously, threshold compression was summarized as “only in `agent_end` After" is not accurate. Historical Pi 0.84.4 at each
Compression is also attempted between tool rounds and the next assistant request; when the most recent tool result is larger than the retention window,
The end is postponed until a usable cut point cannot be formed. Real SDK fixture used
`keepRecentTokens=200` Reproduce the compression before the last tool execution, and continue the task request after the summary request;
Another use case for the same file retains post-end compression when there is no point cut point, and proves that `enabled=false` Neither triggers.
After the summary fails midway, the SDK may still continue with the next task request, so provider dispatch must reject it independently.
The checkpoint request was not submitted. Special 21/21 passed. The UI on the right remains unchanged; Host submits,
Neither fenced recovery nor packaged acceptance GUI settled.

Daemon's `before_provider_request` Now the Run has ended but the Host checkpoint has not yet been submitted.
Compression boundary fail closed (success digest map `checkpoint.missing`, failed/unmapped
`checkpoint.compaction_failed`). The existing Runner task boundary will latch Host callback failure to
Before the actual provider transport. Runner full volume 196/196, Daemon serial volume 2048/2048,
Daemon build:ci、continuation integration 17/17、`git diff --check` All passed;
This gate is not equal to the actual checkpoint submitted or automatic compression enabled.

### 2026-09-28 recovery and completion/H2/H4 implementation continues: recovery view installation and artifact access boundaries

H2 has been advanced from "only preventing false restarts" to verifiable Host recovery: Daemon reads and verifies sealed
After compaction checkpoint, pass the exact model view into the new Pi Session without replaying the original prompt.
At the end of assistant, it only ends and does not send the provider request; only at the end of toolResult, a tool loop continues. recover
The view's toolCall/toolResult pairing, end state, capacity, Run/Attempt lineage are all at the Runner boundary
Verify again. Daemon continuation integration 17/17, Runner adapter compaction recovery
Special pass. The private chat UI on the right has not been modified repeatedly.

H4 artifact routing now requires explicit `cwd`, the artifact with the same name is no longer available from the opened sibling workspace
store parsing; optional `runId`、`participantId`、`workflowStepId`、`actionId` Must be accessible by Run
or ExecutionAction refs to prove ownership, otherwise 404. Full unscoped download exceeds 8 MiB Return
`artifact_transfer_budget_exceeded`, the range can read up to 1 MiB; realpath/symlink root directory verification
reserve. Added boundary regression to cover missing cwd, wrong run/action and over budget downloads.

This time we still don’t claim that packaged acceptance is complete: H4’s full tool entry model context remaining capacity access control, the latest packaged macOS
GUI, SSE reconnect, daemon restart and 20-case visual matrix are still to be accepted by real experiments; no PR will be submitted and no merge will be done.

### 2026-09-28 packaged acceptance Continuation: Approval post-commit migration conflict repair and new package

First replay of temporary file approval for real packaged macOS exposes `no such table:
approval_postcommit_effects`. The root cause is not the approval callback itself, but the old branch has been occupied SQLite migration
version 139（`create_delegation_tree`), the new table is also reused incorrectly 139; the database records this version but the table does not
does not exist, causing the migration to be misjudged as completed. The post-commit ledger is now officially migrated to version 144.
And add the "version is recorded but the table is missing" self-repair check; add conflict regression to overwrite and delete the table, forge old 139 records and then restart
store scene. Core approval-policy directed regression **76/76** Passed, followed by checkpoint,
Focus on approval recovery, compaction and continuation returns to Core **83/83**、Runner
**43/43**、Daemon **160/160**。

Repackage from currently uncommitted WIP `package:mac` Success, arm64 ZIP SHA-256 is
`5f64cb03c6c2c451149933e1d7935613362cd01705c23d25e85c35f99979c80e`, DMG SHA-256 is
`1e3142041fea8c0a6561652d34d54b0d32e92e80c88b5f7f450d6789b557d893`;Build `.app` pass
`codesign --verify --deep --strict`. The first package exited due to Electron download network timeout 1, and succeeded after retrying.
Do not treat failed packages as evidence of new packages.

The current macOS session remains on the lock screen and Cua Driver returns `Mac is locked`, so it has not yet been restarted with a real client
Or click Approval, it’s useless `open`, AppleScript, kill and other methods to bypass UI acceptance. Private chat layout on the right for this round
Keep frozen; after unlocking, only the approval corresponding to migration and repair → file evidence → final state screenshot, SQLite version 144/table
Read back and continue in the remaining order of the packaged acceptance 20 cases. Not committed, pushed or merged.

Same day continues H4's model view exhaustion boundary: 3 non-empty tool results, total budget 40 bytes old projection puts first two
directly become `[]`; Now each clipped result must be clearly marked. If the marking budget is insufficient, it will be rejected before the Provider.
The complete small results are retained as usual. Runner full amount **203/203**、`build:ci` and `git diff --check` pass;
Details noted in `docs/design/platform/evaluation-context-reliability-integration.md`. After this change, execute macOS again `package:mac`
Success, new ZIP SHA-256 is `c5955cf45eba029d329928d37f25e1bcb1917d8076dc341b56c92f9ed7056a1e`，
DMG is `47cc4bfa27c8fedb140bab58c2817cde240e70076312a024fef5461bc99e1bcc`，
`.app` Passed strict verification. Your Mac is still locked.**This new package has not been launched or interactively accepted yet**;Old package from the previous paragraph
Hashes must no longer be used in packaged acceptance conclusions for latest source code.

### 2026-09-28 recovery and completion/H4 Continuation: Crop the model view according to the actual remaining capacity

The private chat layout on the right remains frozen, and the UI is not redone for this slice. Runner originally fixed the tool results of the SDK to
24 KiB/item, 96 KiB/request, then only check the full model input capacity; small context model even if further trimmed
As a result, you can continue and will be rejected in front of the Provider. There is a second seam in the first request for approval recovery: the SDK
`context` The hook has clipped the large results, but the prepared-input verification still compares the complete Host results, resulting in false positives.
"approved tool continuation changed". Both items were reproduced first by the new test.

Provider boundaries now estimate remaining capacity based on system, tools, and current messages, for transport-only
Tool results view further tightened to retain explicit truncation markers for each non-null result; Host/SDK raw tool facts
Not modified. Approval recovery verification is aligned with the SDK fixed projection before dynamic tightening is performed. Another pair of projected copies
Perform fingerprint review before sending to prevent subsequent hook modifications to system/tools/messages from escaping prepared-input
check. Runner `build:ci` with full amount **205/205** pass,`git diff --check` pass.

This only settles the model sending boundary of H4 and does not represent the unified artifact preview/on-demand reading and Host cross-tool
recovery and completion/H2 automatic compression completed. The latest macOS package is still above `c5955c...` Version,**This slice is not included**；
It must be repackaged and accepted with a real client after the remaining reliability links are completed. Old package screenshots cannot be used.

### 2026-09-28 recovery and completion/H2 continuation: tool access control not completed before compression

Host's `commitInstalledRunCompaction` checked `activeToolCallIds`, but Orchestrator
It turns out that Hengchuan `[]`, let one have only `tool_start`,No `tool_end` The Run still commits the recovery checkpoint.
The new Daemon integration counterexample first failed on the old build, and error submissions were indeed observed; now from the persisted
`tool_start/tool_end` The event tracks the activity count of this Attempt and the orphaned end event, and then the unpaired ID
Pass to commit gate. The unfinished tool was judged `checkpoint.effect_unknown`, the next model request is rejected;
Comparative use cases for tools that have been completed can still be submitted. Daemon continuation integration **17/17**、
Serial full amount **2049/2049**(exit 0) and `build:ci` pass. Automatic compression is still turned off, and the same package joint test of real SDK→Host→SQLite→restart has not yet been done.
Therefore do not mark H2 or packaged acceptance as complete.

### 2026-09-28 recovery and completion/H2 continuation: three types of recovery rights and automatic compression access

The layout of the private chat approval card on the right has been frozen, and the UI has not been modified in this section. First red reappears: the compressed checkpoint has been submitted
`conversation_run`、`teammate_direct_reply` The old version that was removed by Core when SQLite was restarted
`task_run` The exclusive retention condition is first marked as failed, and Daemon resumes scanning and only looks at `task_run`; Even if the scan is expanded,
Orchestrator originally still required real Task rows. Core now retains normal/private chats managed by enforce Harness
Run, Daemon only scans `task_run`、`conversation_run`、`teammate_direct_reply`, and with
Run/WorkUnit/Attempt fence and existing idempotent keys only take over. Use frozen when there is no real Task row
`taskSnapshot`, only for non- `task_run` The daemon recovery release; channel
`channel_ai_reply` Still owned by the stale child replacement process of channel dispatch, no double takeover.

Integrated counterexamples, 2 normal/private chat failed before revision, 2 passed after revision; 1 channel exclusive passed, related Core,
Daemon, channel targeting suite total 74/74. Runner adds Host automatic compression explicit opt-in: turned off by default.
Only enforce continuation, stable `contextViewId`, real Pi Runner, with Run/Attempt
Identity, event callbacks, and provider admission fence are only enabled. The SDK Session switch test is first red and then green.
Refuse to start when access control is missing;`RunRequest` The type does not accept the Host-owned switch. Runner full amount 207/207,
Core passed with 1002/1002 and Daemon serial passed with 2052/2052. Then add private chat teammate ownership
Anti-crossing verification, normal/private chat/channel/private chat mismatch orientation 4/4 and `build:ci` pass. Core is the first full volume
3 migration tests failed because the simulated fallback still asserted that the highest version was 134/138, while the current schema had reached 144;
The test was changed to check the existence of the target old version and the lack of the new version. The 17/17 orientation and full retest passed, and the real migration was not rolled back.

**Unsettled**: Real Pi SDK→Host→SQLite automatic compression long tool loop,
Failed/cancelled/restarted joint testing of the same package without repeated side effects; latest source code repackaging, signature verification and packaged acceptance packaged GUI
20-case evidence. old bag `c5955c...` This section is not included and cannot be used for the GUI conclusion of this section. Not committed, pushed or merged.

H2 counterexample added on the same day: the tool cycle can continue after SDK compression; if the checkpoint has been successfully compressed
`tool_start/tool_end`, the old recovery check will be misjudged as `verified` and possibly re-run the tool. Test red first,
Now check the checkpoint follow-up progress by page according to the RunEvent sequence. It can still work across 1000 benign events.
Discover completion tools and return `checkpoint.effect_unknown`. The corresponding design has been added
`docs/design/platform/evaluation-context-reliability-integration.md` §4.1: Subsequent rounds of security tools after compression
Submit a progress checkpoint and recovery can only continue from the latest security view; the current fail-closed access control is not equal to
This progress chain has been implemented. New special items 4/4, Daemon `build:ci`、`git diff --check` Passed; not rerun since then
With 2052 items in total, the previous full amount results cannot be passed off as a complete regression of the new access control.

### 2026-09-28 recovery and completion/H2 continuation: tool round progress checkpoint and cross-Attempt recovery

The private chat layout on the right continues to be frozen, and the UI has not been modified. Runner is `before_provider_request` Change Host-only
The SDK model view is passed to Daemon; when each round of tools is completed after compression, the Host checks the new tool pairing, view prefix,
Pending approvals/issues/commands, permissions and run ownership, watering views and RunEvents before next model request
Archive as existing `run_compaction_checkpoints` successor. Old compressed summaries no longer span completed tools
Re-execute. Recovery verification checks the sealed digest along the predecessor, the tool ID in the event, the original compression
Install Facts and only the latest security views. The new Attempt of daemon restart can be used in verified recovery
Advance old Attempt view under input; unauthorized cross-Attempt takeover is denied. No new SQLite table required.

Added counterexample and real link: real Pi SDK execution after recovery `read`, SQLite has been submitted before the second model request
Progress checkpoint; restarting again will only continue from this checkpoint, and the completed tool will not be replayed; there are two consecutive rounds
Tools, wrong model views, cross-Attempt without authorization, non-commit regression after cancellation. 14 Tools for the Real Pi SDK
Long loops trigger automatic compression and continue execution; the recovered tool cancels the wait for closure and does not request a second time. failed built-in
`read` is retained as an error fact, allowing the model to continue correcting; a failed consequential tool still fails closed.
Runner full volume 210/210, Harness directional 29/29, Core checkpoint directional 4/4, Core full volume and
Daemon serial re-run passed.`git diff --check` pass. Testing using local isolation SQLite with no network
Real SDK provider transport, not user credentials, real external models, or packaged GUI.

**Unsettled**: Automatic compression, failure/cancel/restart mixed with non-repetitive side effects of the same real Host Run
Joint testing; packaged acceptance 20 cases of the latest packaged macOS four-piece set. The old QA App does not contain this change.
Cannot be used for acceptance. No commits, pushes, or merges in this round.

### 2026-09-28 packaged acceptance new package normal session N-01 continued checkpoint

The layout of the private chat approval card on the right has been repaired with the main column container and the geometric regression of red before repair and green after repair; it has been frozen according to user requirements.
No more repeated changes. Dedicated new client `Ling Stack E6 Progress QA 20260928.app` Use independent
`userData`, workspace and port 17928, already running in the real packaged GUI. N-01 same
`thread_3929b3ae-0b1f-484f-ad83-c07ffe7b449e` Three consecutive rounds of real model responses were successful;
`output/e6-20260928/N-01/` save `terminal.png`、`plain-path-followup.png`、
`short-turn.png`、`reopened.png`. Visible Markdown titles, paragraphs, lists, inline/fenced
Python, links, plain text path basename/icon, user and agent tracks, and post-restart history.
There is one user and assistant item for each round in dedicated SQLite; the first round has 138 RunEvents and no tool calls.

**N-01 Partial pass only**: Path hover full address, copy button/copy content, complete
`semantic-state.json`、`lineage.json` The desensitization log still needs to be completed. The next step is to only add these assertions and
Set of four pieces of evidence, and then advance N-02’s real read×3, command start/update/end, and file diff;
H2 also requires automatic compression and failure/cancellation/restart to be combined in the same real Host Run without repeated side effects.
Previous full-scale single tests of Core/Daemon/Runner, screenshots of old packages, or partial results of this round of N-01 cannot be regarded as packaged acceptance.
Replenishing the certificate in the same round: the copy button of the short answer appears after pointing to the message; the background AX/pixel click does not write to the clipboard,
Read back after a previously allowed brief foreground click `收到` ("Received"), the QA App
will then return to the background. The `N-01` `case.json`, `semantic-state.json`,
`lineage.json`, and `logs.redacted.txt` files have already been prepared, but their state is unknown;
The renderer/viewport field is clear `null`, the whole is still `not_run`, do not pretend that the documents are complete and pass the assertion.
Then macOS switches to another Space, and the driver returns to window 832 `off_space_or_ax_unresolved` and
Rejecting background operation; N-02 has not sent the prompt. Three input files without sensitive data have been prepared in the isolated QA workspace,
Wait for an operational window to allow the real client agent to read and complete the code/tests. During this period, joint testing of H2 and Run will continue.

### 2026-09-28 packaged acceptance N-02 continued: real two-round tasks, Run diff export and new package click verification

After the last checkpoint, the dedicated packaged macOS client completed two rounds of real tasks in the same Thread: the first round
Read three input files respectively, create a small Python project and run 8 tests after approval; continue to read existing files,
Two failed edits were retained as fact, followed by two successful edits and 10 tests were run with approval. Both rounds of Run are
`succeeded`, but the continued TerminalReport was retained due to two failed attempts. `partially_succeeded` and
2 risks; test success should not erase the history of failures.`output/e6-20260928/N-02/` Leave operation, approval,
Real screenshots and four-piece records of final state, edit line and difference view.

New discovery: Successful editing actions have their own `resultArtifactIds` and real `text/x-diff`，
The special test for Web projection also passed, but Daemon `projectConversationArtifacts()` In normal/private chat
Details export first filter all `${runId}/...` Internal artifact that makes the GUI only have "open paths". New
Daemon exit, normal conversation and private chat return, first red and then green; now only run and only edit/write are allowed
actions clearly related `.diff/.patch` Metadata, still stripped of sealed payload and digest, not attributed
Run internal files remain hidden. Orientation 28/28, Daemon full quantity 2064/2064, packaging and strict signature verification passed.
The latest ZIP SHA-256 is `8760ca4a63b50fa85d5d13668eea809871459453383c3cc84c7e9a56602a3175`；
The dedicated App retains the original userData and restarts. Two successfully edited rows have been expanded in the real GUI and clicked on their respective
"View diff details" displays the real red and green differences on the right. Click on the screenshot of the new package to see `screen-26-real-diff-verified.png`
and `screen-28-real-tests-diff-open.png`. The original QA App has been moved to
`$HOME/.codex/ling-qa-app-backups/Ling Stack E6 Progress QA 20260928.pre-daemon-diff-fix.app`，
Recoverable; historical data is not cleaned.

**N-02 has not yet been approved in its entirety**: Two rounds of execution precede the latest package, and the latest package reopens for verification diff; real-time command
`tool_start/tool_update/tool_end` same-line changes, all layout/disclosure semantics, and "same-in-all-stages"
Latest package" has not yet been fully certified. packaged acceptance full 20 case and H2 same as Run automatic compression + failure/cancel/restart
The hybrid joint testing is still not completed. The private chat layout on the right is frozen according to user requirements and will not be modified again. No commits, pushes, or merges in this round.

### 2026-09-28 packaged acceptance N-02 New package real-time command output retest

Old package real command `run_9c2f0167-09e7-4efe-aae5-54018bd3de25` three short segments of output until the end of the command
Just generated one `tool_update`. The root cause is that the Daemon command output is fixed at 256 characters before desensitization, and short lines are always left in
buffer. Full security rows are now desensitized and issued immediately; cross-row Authorization values and explicit multi-row keys are still retained until
Security boundaries. Special first red then green, 21/21; Daemon full volume 2067/2067 and `build:ci` pass.

New macOS package ZIP SHA-256 `05609198520ab31cbc2bd2ce747a7dd471ac06c316957ef1b70d2868ff921d32`，
`app.asar` SHA-256 `9a86dea26ef1b8974afebec905250570bf4267d226d5eb50b9b20d3f1f0faf51`。
Dedicated client retains isolated userData and history Controlled restarts, old App backup is
`$HOME/.codex/ling-qa-app-backups/Ling Stack E6 Progress QA 20260928.pre-stream-fix.app`；
The new copy has been strictly verified and passed. Add a new run in the same Thread of the real GUI
`run_17fb015b-8471-41ac-b13d-ea0cdd81307d`: AX is displayed while the operation line still displays "Processing"
`E6-N02-LIVE-A`. SQLite then records three A/B/C records about 8 seconds apart in seq 11/12/13.
`tool_update`, seq 17 `tool_end`;Run successful, exit code 0. Therefore, "short output only appears after the end"
The original question has been retested with real packaged GUI and persistent evidence. Screenshots of each stage during operation have not been placed on disk and cannot be impersonated.
Complete screenshot evidence.

N-02 Entire project still unsettled: re-execution of all stages in the same latest package, full collapse/expand and viewport
Attribution assertions are still missing; 20 cases of packaged acceptance and mixed joint testing of H2 and Run are still not completed. The layout on the right continues to freeze;
No commits, pushes, or merges in this round.

The same latest package is isolated from the Thread `thread_ff83e1b2-d8e1-4c94-9eed-082b4c50cbb5` of
Complete small project retest. Real Host Run `run_a196711f-31eb-433a-b6cb-2414053a7244` has been generated
three times independent `read`, a directory enumeration, a failed read where the target test file does not exist and a successful read of two files
`write`;specified `python3 -m unittest discover -s tests -v` Approval was requested. Originally recorded here
`waiting_for_approval` Outdated: First Approval `approval_99fc6d6c-6041-496a-8c89-c32c8fc0885f`
Expired at 13:18:58 UTC, Run becomes `failed`;The old package mistakenly wrote the second one `pending` Approval
`approval_9ae90018-15ab-4f71-b58e-5b74b7547eb2`, and subsequently expires at 13:49:21 UTC.
If you have not clicked Approve and the command has not been executed, this Run cannot be regarded as N-02 success. Real screenshot after the window returns to the current Space
for `output/e6-20260928/N-02/screen-32-expired-approval-old-package.png`, visible failure and
`Activity unavailable`, not the command result.

The root cause is `createRunApprovalHandler` only `host_` Tool considered as Host Approval; Real Host `bash`
with brokered `write/edit` Falling into normal write without Attempt fence when creating approval. After adding failed Run
After repeated approval of the red test, the three parties share it. `createExecutionApprovalRequest` and fenced Run state transition;
Core's response to legacy pending `approve_once` and command rule approval are both denied within SQLite UPDATE
terminal Run, API returns 409 `approval_execution_stale`. Core Approval 77/77, Daemon
Command risk 7/7, Daemon approval API 97/97 passed. New fixed package and full N-02 GUI still to be verified;
It is not allowed to use screenshots of old packages to claim approval.

### 2026-09-29 packaged acceptance N-02 Continuation: New package real tasks and approval competition

Isolate QA Client (`app.asar` SHA-256 `ab226765e4a7b4a1ff87a66df8aaa153f15aa112169767e62674d0a7bb5bd847`), Thread
`thread_f5238182-1e59-46d7-b862-4454698263e2` The real Run
`run_c06ef9f2-80e4-4ae4-8e9b-a3b6e4416d65` Completed: three independent reads, two file edits, one
`python3 -m unittest discover -s tests -v` Approval and actual execution; 25 tests passed, exit code 0.
For GUI command expansion and file preview, see `output/e6-20260928/N-02/screen-38-command-expanded.png`
and `screen-39-file-preview.png`. Then two A/B/C output Run
`run_df1f3c99-30ae-4ebc-9536-3b6b5157e68f`、
`run_dcdde477-ec83-48af-a10c-188e9e0d54cd` Both are successful, each has three SQLite `tool_update`。
`screen-41-live-a-running.png` The file name is misleading: the command has been completed during the capture and cannot be counted as a running screenshot.

Another approval race condition was also discovered: after approval is inserted, if the fenced Run state transfer fails, the original path remains `pending`。
Now the failed branch will have its approval canceled and recorded `approval_cancelled`, the system canceled `resolved_by` is NULL,
Do not cancel by pretending to be a user. 188 Core/Daemon related regressions passed. The source code repair in this section has not yet entered the above installation package;
Acceptance must continue with repackaging, real GUI after installation, and running screenshots. The layout on the right will no longer be modified repeatedly;
N-02, packaged acceptance, all 20 items are jointly tested with H2 and have not yet been settled.

Approval competition for online download of new package encountered twice `ETIMEDOUT` and 600 second request timeout; this machine has
Electron 44.1.1 arm64 cache ZIP, SHA-256 and installation dependencies `checksums.json` consistent.
Packaging configuration is only set explicitly `LING_E6_QA_ELECTRON_DIST` Verify and use this ZIP, published by default
The path remains unchanged. New package ZIP SHA-256 for
`b3be6d035400db3065fc8d9ec61178f3394adf9eac7ee45d788a44239f9d69b0`，
`app.asar` for `7bc28b5cc52f8aaa0e15afc52567ef404cff813d9479618ae5b53fda1ae626fd`；
Passed strict signature verification. Old dedicated apps have been moved to
`$HOME/.codex/ling-qa-app-backups/Ling Stack E6 Progress QA 20260928.pre-postwait-race.app`，
The original isolated userData has not been changed. Use the same `--user-data-dir` After restarting, the real GUI reopens the original session history.

New package Run `run_32bebdf5-fa70-4209-bf97-f3759fd97cc2` Request one via the GUI
`E6-N02-FINAL-A/B/C` Long output command; screenshot before approval is
`output/e6-20260928/N-02/screen-42-postwait-package-approval.png`. After selecting "Allow once",
`screen-43-final-a-live.png` The command is clearly displayed as "processing" and the output is only A; at the same time, SQLite Run
still `running`、`tool_start` seq 6, first article `tool_update` seq 11, not yet `tool_end`。
This is a credible screenshot of running state A, and is not the same as the previously mislabeled screen-41. B/C and final state still need to be verified.

### 2026-09-29 packaged acceptance N-02 Latest packaged small project and concurrent approval counterexample

Long output of the same latest signed package Run final `succeeded`, persistent B/C updates and `tool_end`，
GUI `screen-44-final-terminal.png` Three lines are displayed with exit code 0. Create a new normal session
`thread_96ce010a-6fcc-48c3-a73a-d482e56ea7da` The real Run
`run_d583a948-386d-4dd7-bc00-74718d472c2c` divided into three times `read` Acceptance input,
once `write` create `qa_taskbook_v3.py` and `tests/test_qa_taskbook_v3.py`；
`screen-45` For real GUI approval, command exit 0 after allowed once, 34 unittest passed.
`screen-46` It is the final state,`screen-47` Expand the two-file operation,`screen-48` Open source code preview.

Continuing with Thread and asking Run `run_d70fa2bd-28dc-48b9-a36b-6b940c4324b0` have been read separately and
Edit the above two files accurately and persist RunEvent seq 160/164 respectively. `text/x-diff`. But the model is the same round
Launch unittest in parallel with `git diff` two `bash`: The former enters `waiting_for_approval`，
The latter again tried to do `running → waiting_for_approval`,fence reject,approval
`approval_5f72eb8b-68a7-4914-a04e-22f036f3c3a4` System cancellation; seq 204/205
for `approval_cancelled` and failure `tool_end`, not user rejection. Then macOS locks the screen,
Test approval `approval_08adb2f5-80a4-4e09-b0ba-706f19c5e8f7` Not clickable via GUI,
Expired at 19:14:29Z, the Run failed;`screen-49` It only proves that the approval card appeared before expiration.
It cannot be used as evidence of test passing. The concurrent Host approval of the read-only tracking confirmation order Run lacks serial access.
The second failure cannot simply be regarded as an Agent selection error. Two regressions have been added: concurrent approval,
After the first item is rejected, the second approval will no longer be created; the first item is actually measured to have one more approval before repair (2 ≠ 1),
Two passed after repair. Daemon presses Run to serially enter the approval callback and review it before the next request is allowed.
Run active state and AbortSignal, do not relax the original Attempt fence. Daemon build and approve suite
99/99, recovery and host ownership 44/44, targeted cancellation scenario 4/4 passed; these are still source code verification,
The current installation package has not been entered. Another one has been built from this source code**Not installed yet**Isolated macOS QA package:
`/private/tmp/ling-e6-approval-qa-package.hrd1ME/`，ZIP SHA-256
`2aae476bafce388bdf0c418897b6edd42d35716d5c83e0c98370840ffb8d8776`，
`app.asar` SHA-256
`717e75a326f40a1eeb94149d981364e935ab1372ddf17665189a873af1072622`，
`codesign --verify --deep --strict` pass. The signature is ad-hoc, and there is no Apple notarization in this round;
The original QA client and quarantine data are not replaced. After macOS is unlocked, install this package and re-run the GUI concurrent approval counterexample.
N-02 Keep `not_run`: After unlocking, you need to open two real diffs in the latest package and check the viewport ownership.
Then use the new Run to complete the test, and continue to test the packaged acceptance 20 items with H2 with the same Run. The private chat layout on the right has not been changed.
Not committed, pushed or merged.

### 2026-09-29 packaged acceptance N-02 Parallel approval cancels boundary supplementary inspection

Add a real Daemon API return to the above single Run serial approval: the first of two parallel Bash
Cancel Run when approval is pending, wait for SSE to end and verify that the original approval changes to `cancelled`, there is no second approval,
Run keep `cancelled`. Orientation 1/1,`approval-policy-run` Full set 100/100,
`harness-continuation-integration` 29/29、`git diff --check` pass. The test
It only verifies the source code and isolates SQLite, and does not replace the real GUI retest of the repair package; the dedicated client is still the old package,
Native GUI reads still report macOS lock screen, N-02 and packaged acceptance status unchanged.

### 2026-09-29 recovery and completion/H2 real SDK automatically compresses into Host checkpoint

Added independent Daemon integration test `run-compaction-host-integration.test.mjs`:Isolate SQLite
Host Run uses the real Pi SDK, 12 different built-in `read` and no network simulation provider, trigger
Automatic summary request; the same Run continues executing the tool after compression, finally checking SQLite's
`context_compaction_end`, completed tool events, latest committed progress checkpoint
and its sealed artifact. The initial test triggered execution loop detection due to repeated reading of the same path and changed it to a different file;
Then I found that the small contextWindow cooperates with the SDK by default `keepRecentTokens=20000` There is no compressible tangent point,
The test passed after switching to a large enough real context input. Harness has 29 existing and new use cases in total
30/30、`git diff --check` pass. This proves the true seam of automatic compression → Host persistence,
**Not proven yet**Failure, cancellation, daemon restart are mixed in the same Run without repeated side effects;
The joint testing and packaged acceptance packaged GUI continue to be done.

### 2026-09-29 Daemon’s full return and approval fixture alignment

The full first run exposed TerminalReport. The two old fixtures were only "approved" after the run ended, and the new final state
Approval fence conflict; adjust to approve when Run is active, then end Run, retain the "approval is not an operation fact"
original assertion. The second round also exposed that the control surface fixture bypasses the Daemon Store registration and allows the restart to restore and close the orphaned Run.
And the Host cancellation test mistook "persisted approval in request" for "execution permission granted." Use the former instead
Daemon-owned Store, the latter respectively asserts that cancellation before request does not create approval, cancellation during request only throws
`AbortError` without returning execution permission. All four failure points passed the directional retest; finally
`node --test --test-reporter=tap --test-concurrency=1 test/*.test.mjs` for
**2074/2074 passed, 0 failed**，`git diff --check` pass. Unchanged Core's
The rule that "final state Run cannot be newly approved" does not use the approval record as a tool for execution. The full result is Daemon
Source code regression, not H2 failure/cancellation/restart, is the same as Run joint testing or packaged acceptance packaged GUI acceptance.

### 2026-09-29 recovery and completion/H2 Same as Run failed, canceled and restarted joint testing

Added real Pi SDK + Host + SQLite**Isolate process**Joint test: After automatic compression of the same Run,
First record a failed built-in `read`, again successful `write` Test marker; Host on next model request
Archive the progress checkpoint containing the write before. The first scenario kills the child process to simulate Daemon crash.
Restart recovery only issues one follow-up model request, and retains one each for failed reads and successful writes. `tool_end`，
marker is not overridden. In the second scenario, the user is sent to cancel at the same position, and then restarts to resume scanning; Run remains
`cancelled`, the Runner is not dispatched, and the original failure and writing facts are still one each. Both scenarios failed to check and read
did happen in `context_compaction_end` afterwards, without using user credentials or the real workspace.
`run-compaction-host-integration` Add two restart/cancel use cases **3/3 passed**。
What this section adds is the previously missing joint test of the same Run source code; the latest full 2074/2074 statistics occurred in the newly added
You cannot pretend to have overwritten them before restarting/canceling them. Real external model and packaged acceptance packaged GUI
Still pending acceptance, N-02 status remains unchanged.

### 2026-09-29 Added full retest of Daemon after H2 joint testing

Full Daemon testing including the above three new use cases of automatic compression, crash recovery and cancel recovery has been completed:
`node --test --test-reporter=tap --test-concurrency=1 test/*.test.mjs` for
**2076/2076 passed, 0 failed, 0 canceled, 0 skipped**. This only proves that the current source code is regression;
The new QA package for the parallel approval fix has not been installed, nor has N-02 and packaged acceptance of the 20 real client cases been completed.
Although macOS currently lists the dedicated window in this Space, the desktop capture is a black screen, and the window screenshot fails and AX
Window cannot be parsed; no input was sent to the unobservable interface, waiting for the system to be unlocked before continuing.

### 2026-09-29 Current WIP warehouse static access control retest

exist `codex/e6-safe-continuation`, while retaining all existing WIPs, the root repository
`corepack pnpm typecheck`(19 workspace projects),`corepack pnpm build`
(19 workspace projects) and `corepack pnpm check:docs`(272 Markdown files)
Both complete with exit code 0;`git diff --check` Also passed. Building and static checking are no substitute for
packaged acceptance Real GUI evidence of the latest package. Reading the dedicated QA window again still shows no valid frames and no AX controls.
The desktop screenshot is completely black; there is no restart or replacement of the client in this round, and there are no operations pending approval for Run.

Package-level regression of the same source code also has Core **1003/1003**、Runner Pi **210/210**、
Web single test **356/356** Pass; Desktop single test **1145 out of 1148 passed, 3 skipped,
0 failed**. These four sets of results are obtained by re-running the current working tree without borrowing statistics from previous old packages.
Web Playwright first round full volume **1126/1127 passed**, the only failure occurs with Quick Theme
Studio Test: Broad `getByText` Matches both the visible toast and the screen reader live announcer.
The page itself has only one visible Toast; the assertion has been narrowed to the Notifications area, related documents
**2/2 passed**. The test assertion is being re-run in full after being corrected, and it cannot be declared that it has passed in full.
root repository `corepack pnpm lint` Exit code 0; most packages' lint scripts are just placeholders,
Web's UI import, control, overlay, icon, animation and feedback rules are indeed implemented.
`check:i18n`(55 locales with Web audit),`check:licenses`(1223 dependency versions)
and `check:dependency-security`(9/9) all passed.`check:public` The first round of discovery of this ledger
Three personal macOS username paths; only change these three places to `$HOME` The subsequent rerun passed and 3892 files were scanned.
This document desensitization does not alter the backup files or quarantine QA data. Web Playwright after fixing test assertions
The second round of full volume has been completed in the same current working tree:**1127/1127 passed, exit code 0**. this is still
Browser regression of mock daemon, not packaged acceptance of real GUI acceptance of latest packaged macOS.

### 2026-09-29 packaged acceptance N-02 GUI continuation of the current signed package

On the premise that the independent userData remains unchanged, the current dedicated macOS App has been updated to ZIP SHA-256
`89351307b115649b7d6b9312d47334e0f43205eb1b72b9a20247e903f831e024`；
In the installation package `app.asar` for `717e75a326f40a1eeb94149d981364e935ab1372ddf17665189a873af1072622`，
Web `index.html` for `1795dcf76fff861640cadc2c61ae8819cb8df5ff574717ddfeb0355f25d529fd`。
The current package contains temporary `tool:` Line elimination and repair; the source code Web single test was previously **357/357** and the build passes,
These two items cannot replace the client evidence in this paragraph.

New GUI Run for the same small project Thread `run_e3f59384-e407-4e4c-a8c7-0de68ba1b382`
spawn two different bash in one round `tool_start`(seq 29/30). Two copies approved by the client
"Allow once" will be persisted as `approved`；`tool_end` In seq 42/50 respectively, Run is
`succeeded`. The real command fact is unittest **37 items OK, exit code 0**, independent counting command
output `1`, exit code 0. Screenshot of the final front-end state of the latest package
`output/e6-20260928/N-02/screen-67-new-package-terminal-frontmost.png`
A completion line is displayed for each new call, without the old "Processing" ghost line; after switching to another session and reopening
`screen-68-new-package-reopened-terminal.png` There is still one line each and no running line.
Captured in the background `screen-63/64/66` It is an old frame of WindowServer. It is only used for diagnosis and is not included in the acceptance.

The same current package also opens the real red/green diff separately for two successful edit lines from the earlier failed query:
`screen-69-latest-package-v3-source-diff.png` correspond `qa_taskbook_v3.py`，
`screen-70-latest-package-v3-tests-diff.png` Corresponding test file. File ownership and expandability
Content is proven by real GUI, independent viewport/root virtualizer count is still not read back.

Found another independent gap: TerminalReport of this Run
`terminal_report_1c4ada19-639d-4e76-80fe-3beab9d9b918` evidence snapshot
Contains two operations and zero checks, so the two verifications are marked as `unknown`, and says it's not provided
unittest details and count stdout; but the same Run `tool_end` and the Agent message above actually contains
`37 tests ... OK` and `1`. This is because the report evidence projection is inconsistent with the conversation facts, and cannot be used in the report.
"Output not available" covers the atomic tool fact and needs to be investigated and fixed. The AX value entered by QA has also been compared to
The old frames in the background are inconsistent and form repeated prompt text within the same user message after sending; this is the current round of driving/rendering
For observed gaps, subsequent UI acceptance should be checked with the current foreground frame and SQLite Turn at the same time to avoid repeated sending.

**N-02 The entire item has not been settled yet**: New parallel approval, successful continuation command and two diffs have been supplemented,
But per-row viewport ownership, all stages rerun in the same latest signature package, and the above TerminalReport
The projection gap is not completed; the packaged acceptance 20 items and the H2 packaged GUI general access are not declared passed. Private chat layout on the right
The freeze continues and no WIP has been submitted, pushed or merged this round.

### 2026-09-29 packaged acceptance N-02 Report evidence repair and partial acceptance of new packages

The foregoing `unknown` The reporting gap has been filled at the source code level: Daemon put `python3 -m unittest`
The real command result is converted into a Host check, and Core no longer allows the model to downgrade or miss this check.
Related Core full quantity **1004/1004**, Daemon full amount **2077/2077** pass,
`git diff --check` Passed; these are source code regressions and do not replace client acceptance. New macOS ZIP
SHA-256 is `47114a303d2cce241962f03189dd29e4c7e50531f58a514f73b79c246a3f25f5`，
Install `app.asar` for `6ed93ad1b5b27344102819d0b57ad37d60dec521682235118409a5ed2858574c`，
Independent userData reserved, passed `codesign --verify --deep --strict`。

New package New Turn for the same isolated Thread
`turn_normal_61053c7120674aa72c4cd9aaafae4c04cc2220c4d5babb87594028f8a4b4831b`
There is only one committed user Item, although the input driver once spelled duplicate copy in the same message;
No test questions were sent again. Run `run_c06f5e95-138f-4ea7-b0c3-e863b7d84d19`
once `approve_once` implement `python3 -m unittest discover -s tests -v`，
`tool_start` seq 6、`tool_update` seq 11/12、`tool_end` seq 16，
Exit code 0, stderr logged **37 tests / OK**. New TerminalReport
`terminal_report_a030f84e-e534-4d5c-ae6f-3a6f638b1815` Is generation 1,
`committed/succeeded`, a Host check and report verification of evidence snapshot
All are `passed`. Old reports remain original `unknown`, don’t write history back.

After the client's report button is clicked, AX starts `Expand details` become `Collapse details`，
And the expanded content appears in AX; but the same window PNG is still stuck at the collapsed old frame, the desktop capture shows at the time
Chrome is in the foreground, so `output/e6-20260928/N-02/screen-71-report-expanded-ax-stale-window-frame.png`
Just a diagnostic diagram, not a qualified GUI screenshot of the "expanded report". Thereafter the QA process no longer runs, no evidence yet
Determine the reason for exit. The four-piece set has been supplemented with this lineage and screenshot restrictions.**N-02 Keep `not_run`**：
Report expansion, line-by-line viewport ownership needs to be added under a verifiable fresh foreground frame, and in the same latest package
Remaining stages completed; all 20 packaged acceptance items and H2 packaged GUI are still incomplete. The private chat layout on the right continues to be frozen.
Not committed, pushed or merged.

### 2026-09-30 packaged acceptance QA starts quarantine alert

After the dedicated QA process exits, it is called with the bundle ID `cua-driver launch_app` The signed package will be restarted,
But this interface does not carry the previous QA required `LING_STACK_DAEMON_URL`、
`LING_STACK_DEFAULT_WORKSPACE_CWD` etc. Per-process environment variables. Such a restart
(PID 97297) Default Ling turned on `Application Support/Ling Stack` configuration directory,
The interface appears with the old channel instead of the N-02 isolation workspace.**Did not click approve, send message or execute in this instance
Test operation**; Stop the driver after discovery, and exit from the instance that was accidentally started requires separate confirmation. This window cannot be
Screenshots or statuses are recorded as N-02 evidence, and the test cannot be continued using bundle ID startup without environment parameters.
Original quarantine data `/private/tmp/ling-e6-qa-userdata.NBCJ2x/` It still exists and needs to be verified later.
Only when the userData, port 17928 and workspace of the actual process belong, GUI operations are allowed to continue.

### 2026-09-30 The latest package independent life cycle supplementary certificate

exist**Create additional temporary userData, Ling home, workspace and dynamic port**Below, for the latest signature package mentioned above
Running repository existing `run-packaged-continuity-smoke.mjs`,result `passed`, 14/14 inspection passed.
Covers release migration recovery, SSE disconnection/reconnection, canonical lineage, bare `ready`
Blocking, missing provider blocking, security approval checkpoint restart, no checkpoint restart, effect-unknown
Replay after restart and daemon restart is idempotent. Report see
`output/e6-20260928/H2/packaged-continuity-20260930.json`;its ZIP SHA-256
Consistent with the current package of N-02, it is `47114a303d2cce241962f03189dd29e4c7e50531f58a514f73b79c246a3f25f5`。
The first pre-migration startup failed injection process after a 5 second cleanup window by script `SIGKILL` Closing, the rest
The check passes; it cannot be claimed that all exits complete gracefully.

The script uses a mock provider and API/SQLite semantic assertions, with no real model and no visible
GUI screenshot; therefore just recovery and completion/H2 life cycle supplement,**No settlement H2 with Run automatic compression and
Fail/cancel/restart the hybrid joint test, and the 20 packaged GUI cases of packaged acceptance will not be settled.**。

The H2 directed source code joint test of the same WIP checkout is re-executed as **3/3**: Real Pi SDK
Host checkpoint submission after automatic compression, crash and restart will not replay sealed writes, and restart after cancellation will not be distributed.
Runner. The actual script for the root workspace is `corepack pnpm build`(no root level `build:ci`）；
The complete workspace build exited with code 0 this time. None of the above results change the packaged acceptance GUI `not_run`。
