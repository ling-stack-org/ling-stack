# Read-only recovery observation after approval (R6)

Status: Web implementation, native regression and differential review completed, the real GUI of the new package has yet to be verified.
It belongs to packaged acceptance/P3 approval recovery and does not mean that P3/P4/P5 overall acceptance has been passed.

## Root cause and factual source

True R11 Each of the six approvals is approved only once. GET receipt confirms approval as approved, three postcommits
effects are finally completed; the owner's asynchronous connection completes after 40–499ms. old web in deferred
After the response, the query journal is immediately discarded and a warning is displayed for 15 seconds. This prompt cannot be revoked upon subsequent completion.
The evidence is located `output/e6-20260928/p3-bash-cwd-contract-live-20261025/.qa-evidence/103/`。

The Host's durable decision and postcommit ledger remain unchanged. Model narrative, Run success, or tool exit0
None can replace approval receipt. postcommit completed also does not mean that the Run or the entire delegation tree has ended.

## observation contract

| receipt | Interface meaning | journal |
| --- | --- | --- |
| mutation postCommit=deferred；GET pending/claimed effect | Approval has been saved and is being restored (info) | reserve |
| GET blocked effect | Recovery is blocked, check the running status, and do not repeat authorization (warning) | reserve |
| GET failed, missing effects, illegal/duplicate kind/status, error approvalId, effect_unknown | Unable to confirm at the moment, no repeated authorization (warning) | reserve |
| GET all effects completed | Cancel the same scope prompt, read-only refresh the ownership view | Clear only now |
| mutation did not return a deferred, or explicit null effects of resolved GET | Completed semantics for existing APIs | Clear |

When the original mutation response is lost, the status of GET is classified as it is, and blocked/unknown cannot be changed to pending.
still-pending approval only retains the query pointer and cannot claim that the approval has been successfully recorded or restored.
scope continue to use `approval:<id>:postcommit`. The same token and the same status will not send reminders repeatedly.

Each mounted workspace has only one observation timer, starting at 500ms and exponentially backing off to a maximum of 30 seconds.
timer and manual refresh are the same as cwd/approval/token solo GET; refresh generation changes and discard old receipts.
Switch cwd, reset, and unmount to cancel the local timer and fence to delay the response, and do not delete the durable journal.
Resume GET observation the next time the list is read normally. Disable observer POST, automatic reauthorization, replay tools, or creation of new Runs.

`approval.recoveryChanged` and `approval.resolved` Separation: former undo/update prompt; GET completed
Carrying the run/media/external/channel ID to which the receipt belongs, refresh the dependent view with the existing read-only entry and do not refresh the receipt recursively.
The original mutation is still only resolved once; it does not trigger a second set of repeated dependency refreshes at the same time.

Channel priority is given to receipt.channelId, which exactly matches the currently selected channel; when metadata is missing, only the observed one can be used.
Exact ownership of the current channel Run, no guessing from name/model text. Cross-channel receipts do not refresh the current channel.
Refresh according to the existing read-only entries of Run, Task, messages, protocols, files, artifacts, actions, and transitions.
The overall refreshChannelActivity containing refreshApprovals cannot be called, nor should the completed effect be treated as the Run final state.

Distribute and bind the fixed owner identity of this render: cwd/channel changes will replace the identity and return to the original channel.
Do not restore the old identity. Must be verified during helper entry, after each await and in delayed callbacks, not during entry
Adopt the latest ref owner, otherwise the resolved prefix await can still disguise the old closure as the new owner.

## Authentication and restrictions

- 104: All 8 items in the original source code are RED; 105: 8 items in the initial revision are GREEN.
- 106: Expanded to 17 items, 13 passed/4 failed, exposing the misclassification of status after missing completion targets and missing responses.
- 107: Same as command 17/17 GREEN; 108: Web typecheck exit0.
- 109: Input Web at that time complete 815/815, zero failures/cancellations/skips; contains 17 items, no repeated counting.
- 110: Existing UI/AppShell lint exit0; diff-check exit0.
- 111: Translation audit exit1, stderr is clearly missing three Chinese keys in the old Harness interface; only these three en/zh directory entries will be added in the future.
  123 Original audit command exit0. The new three R6 texts are also present in their entirety.
- An independent review found a P2: Channel view was missed when original distribution was completed when SSE was disconnected. 112Real AppShell callback returns 2pass/2fail,
  113 Same as command 4/4GREEN; the new test only uses the existing TypeScript AST to extract the real private callback and run it within the test.
  No production exports, injection parameters, or test branches are added.
- First channel fix input: 114 typecheck exit0; 115 Web complete 819/819; 116 lint exit0.
- Independently review the asynchronous boundary of the same P2: 117 enters the helper and cuts the owner three items RED, 118 the same as the seven items GREEN; 119 typecheck/
  120 was Web822/822. Then 121 made up for the pre-enter stagger (8pass/2fail), and 122 render-frozen owner repaired
  Same as 10 items GREEN. Only the last combination of the full set of final numbers is entered, and no intermediate versions can be added or called accepted.
- Final input: 123 i18n, 124 typecheck, 125 full Web825/825, 126 lint all exit0, no failure/cancel/skip.
  Two returning 17+10 items have been included in the 825 items; the unchanged Core/Daemon package will not be re-run.
- The real independent Agent has the same SHA recalculation for the first and last inputs of 9, and the Root recalculation is the same item by item; the two items of P2 are closed loop, and the remaining finding=0.
  Report:`output/e6-20260928/r6-approval-observation-independent-review-20261025.md`。

The native test reuses the existing catalogConsumerHarness/catalogHookPort and compiles the real hook source code; only replaces
API, React test hook port, journal and clock. No new production test seam. This is not a Host, real model,
Evidence of disconnection or packaged GUI. New packages still require actual approval, cancellation prompts after completion, and readback of a single tool execution.
