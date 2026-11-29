# Native query capabilities: Execution portal integrated with Typed Transcript v3

Date: 2026-09-06. Status: Investigation reviewed, incremental design incorporated; implementation and real capability QA not completed.

This document is [Master Implementation Plan §6.4](conversation-codex-style-transcript-implementation-plan.md#64-increment-of-local-query-capabilities-2026-09-06-not-implementedaccepted)
Supplementary, not new timeline/session/de facto authority.
Data semantics obeys [typed detailed design](../conversation-typed-transcript-detailed-design.md), components obey
[the component design](../conversation-codex-parity-component-detailed-design.md); presentation follows
[the visual specification](../conversation-codex-parity-visual-spec.md), and permissions follow the scope
[surface contract](../conversation-surface-contract.md).

## 1. Current facts and root causes

Related tasks: "Locate and confirm problem repair status" (2026-09-01). The task is investigation and program discussion, no
Complete implementation; suggestions therein should not be considered fixed. 2026-09-06 Review in independent recovered worktree:

- There is no definition, registration, or implementation of `host.local_network_info` in contracts/daemon.
- The deterministic branch of `channel-intent-selector.ts` still calls `materializeCommandIntent`.
  This method relies on execution verbs and executable whitelist, and cannot bind "query local IP" as a named Host capability.
- The model-assisted branch has used `bindChannelOperationPlan` and no longer guesses the command from the entire paragraph;
  This is progress and must be reused. The current candidates only support file/read/create/edit, run_command, and open.
  `run_command` requires source-bound exact command; the lack of capability cannot be automatically remedied by Pi's bash.
- Binding failures may still prompt the user to perform teamwork and input/output files, even if the request is not a file operation.
- The original matcher also carries `commandMatchesPolicy`, which is bound, approved, and workflow evidence
  call. Directly deleting the entire file will destroy the security boundary; the correct goal is to remove the natural language discovery logic after moving the security logic out.

Confidence: **High** (missing capabilities and production call points confirmed by current source code). The independent probe of the old matcher is not equal to
Full selector/model/packaged GUI reproduction; end-to-end query still requires K-01/K-07 certification.

## 2. Retention and replacement

Preserve SQLite canonical history, Run/Attempt, permission snapshot, ExecutionAction, TerminalReport,
Existing typed source binding and unified renderer. Replace the old keyword discovery responsibility and no longer add "query/network card"
Regularize or add ifconfig whitelist as a long-term fix, and do not retain the matcher second-line fallback.

Three levels of responsibilities:

```text
User input + visible history -> model selects a capabilityId from the catalog + typed input
                     -> Host validates source/owner/permission and compiles a deterministic execution binding (no side effects)
                     -> actual tool call/persistent scheduling -> atomic action evidence
                     -> canonical projection -> shared Timeline -> single TerminalReport
```

The selector ability to select is not equal to the ability being executed. Inputs that ask about IP concepts, discuss commands, or explicitly "don't do it yet" are still
reply; The model can give narration first, but only the actual execution results can prove the success of the query. Source text used to bind users
Requests no longer require natural language to contain an executable token.

## 3. Minimum Capability Contract

Start with a static closed catalog, without adding a plug-in market, remote registry or general session system.
Each entry defines capability ID, contract version, input validator, effect scope, permission requirements,
executors and output limits. Models cannot submit executors, arbitrary scripts, permissions, or trusted sourceRefs.

First capability: `host.local_network_info`. Enter a closed set:

```ts
type LocalNetworkInfoInput = {
  readonly family: "all" | "IPv4" | "IPv6"; // default: all
  readonly includeLoopback: boolean;        // default: false
};
```

Defaults are applied and documented by the Host; unknown fields, error types, overlong envelopes are rejected. Candidate request only carries
operation ID, capability ID/version, typed input, owner candidate and user source quote; Host from
Validates the current accepted input/scope and generates trusted sourceRefs, participants, and execution bindings. Candidate cannot
Obtain authorization through self-reported workspace/run/attempt ID. The catalog and compiled input versions enter an immutable running snapshot.

`host_capability` is the explicit closed branch of operation/action/target, and the contract gate synchronizes contracts and core
types, validators, approval classifiers, evidence projectors and exhaustive fixtures.
Contract migration cannot be skipped with `as`, unknown string fallback, `mcp_tool_call`, or false `bash`.

## 4. Host executor and permissions

- The daemon uses Node `os.networkInterfaces()`; the model and renderer do not read the OS directly.
- Only the interface name, address family, IP, internal tag and collection time are returned. Stable sorting; up to 64 interfaces,
  256 addresses, 32 KiB normalized results, clearly exceeding the limit `truncated`; the tail of the display is still affected by the existing smaller evidence
  Upper limit. The interface name is data-escaped and not spelled shell/HTML.
- Does not start the shell, does not access the public network, and does not return MAC/environment variables/credentials. Do not claim to obtain the public network exit IP.
  When users request public IP addresses, they must be clear that the current capabilities are not covered and cannot secretly request external services.
- The empty interface list is a successful empty result with description, without forging `127.0.0.1`; OS exceptions are structured failures.
  IPv4/IPv6, loopback, and virtual network cards are all filtered by explicit input, and "only primary network card" is not guessed.
- Capabilities require independent `host.local_network_info` authorization; have workspace read, bash or file viewer
  token does not automatically obtain this permission. When authorization is lacking, follow the existing durable approval/blocked process and disable the background
  Change channel or private chat permissions. This call does not make a network request, but the query results may still expose intranet information.
- normal/private/channel reuses the same Host implementation and bridge. Explicit when runner has no corresponding bridge
  `runner_unsupported`, cannot be downgraded implicitly by changing teammates or shell; private chat does not introduce other Agents.
- Host supports intersection of runner bridge, workspace, surface, and participant strategies; verify before execution
  Valid attempt, lease, scope, approval decision. Only the compiled result of a selector must not be trusted.

## 5. Structured failure and user prompts

| Reason code | What the user should see | Prohibited actions |
| --- | --- | --- |
| `unsupported_capability` | This type of query is currently not supported | Guess file name/fake shell |
| `invalid_capability_input` | Which input field is invalid and optional | becomes missing_target |
| `missing_command` | The complete command is missing when explicitly executing the command | The model splices the command without authorization |
| `runner_unsupported` | The current runner has not received this ability | Change Agent, change runner to sneak away |
| `blocked_by_policy` | Current scope/teammate permissions are not allowed | Relax the policy and try again |
| `approval_required` | Wait for a scoped authorization | Treat as executed or fail permanently |
| `host_capability_failed` | Local collection failure and feasible next step | Use narrative as the result |

reason code runs through binding/dispatch/evidence/terminal reason, but does not force adding an action with the same name
status. Inherit the existing waiting/denied/failed/cancelled status mapping and retain the differences. Missing target only for
File/path manipulation is indeed required.

## 6. Shell safe migration and deletion threshold

1. Change quote-aware parser, `commandMatchesPolicy`, exact-command/executable policy
   Security comparison machinery moved to standalone `shell-command-policy.ts`; without relaxing any acceptance conditions yet.
2. Binding, approval, and workflow evidence switch to the same security module. Protect existing hazardous structures,
   Quotes/escaping, platform casing, and fail-closing behavior; stating "execute ifconfig" still requires policy permission.
3. The selector uses named capabilities/typed command candidates, removing natural language discovery branches and duplicate parsing helpers.
   Model output without source binding should still be rejected, and shell authorization should not be relaxed just because the keyword matcher is removed.
4. The production code pair `command-operation-match`/`materializeCommandIntent` import is nil,
   Selector, approval, binding, evidence, and runner delete the original files after passing the regression; no re-export is left.

## 7. Evidence, UI and recovery

The true `host_capability` action is projected into the existing `dynamicToolCall`. Keep stable actionId with
run/attempt/participant/workflowStep/sourceRefs, start/update/end follows revision/fence.
Only real collection can form a result; the plan card or Agent ready text must not be used as evidence of completion.

The Host is responsible for converting bounded structured results into readable tool details. The UI follows the common icon, verb, status, and disclosure,
No new network result cards, no forged commands or `exit 0`. The IP is only displayed/copied as text and not automatically linked. MVP doesn't
Host queries are mixed into command/exploration batches; existing atomic boundaries still strictly apply.

TerminalReport only reads the required atomic evidence of the current valid attempt. SSE reconnect/daemon
Resume reading of submitted facts, and cannot re-query the OS to replace the original time results; interrupt actions with uncommitted results are not considered successful.
Explicitly retry using new attempt and collection time. Replay/repeat end does not generate a second action/result.
Use the same rendering but strictly different scopes across surface/child/private messages; visibility filtering is done before projection/copy.

## 8. Integrate into existing implementation sequence

| Original stage | Work of this increment | Exit conditions |
| --- | --- | --- |
| contract gate | Five authoritative seams, named capabilities/closed set contracts, input/permissions/errors/lineage fixtures | contract red test lock; do not pass unimplemented fixtures |
| evidence integration | independent shell security module, Host catalog/compiler/executor and runner bridge | Maintain original strategy, real tool evidence, delete old discovery responsibilities |
| canonical projection | source/owner/attempt Strict join, Host action to dynamicToolCall | Do not string Agent, do not add facts/results owner |
| shared rendering/surface migration | Three sessions and child reuse renderer/permission diagnosis | Same as UI fingerprint, no new private chat agent |
| recovery and completion | Approval, reconnection/restart, retry, fan-in | Result recoverable, pending authorization/lack of evidence Unsuccessful |
| packaged acceptance | K-01–K-07 real macOS QA | The new package is consistent with the source code; screenshots, semantics, lineage, and desensitization logs are complete |

Complete the copy/color verification of currently installed packages first, and then implement capability slicing; do not snatch away scheduled packages at this increment
channel narration footer, child segmentation/ownership, prepared-request and original G/packaged acceptance full matrix.
The current branch is for local development only and does not commit, push or merge. If the closed contract or permission bearer needs to be changed, you must first
Synchronize the contract gate fixtures, and then connect the business code; you cannot declare that the Host capability is connected just because the new renderer exists.

Pending product directions: None. Determined to be included in the same plan, independent capability authorization, no old matcher fallback.
Implementation verification to be completed: contract gate needs to prove that each closed set bearer type can be connected with the actual approval/runner bridge; in the corresponding
Until the test and real package evidence is available, this capability remains `not_run` and no repairs shall be announced.

## 9. Failed projection of missing Host capability (2026-09-09, wrong path verified)

This increment only fixes the error path where the `open_local_target` capability is not connected but is regarded as ready/clarify.
It does not represent completion of turn-on capabilities or seven forward channel acceptances, nor does it replace the full Host capability design of Sections 3–7.

- The binder first completely verifies the owner/source/path/dependency graph. A legitimate open request returns a named
  `operation_binding_host_capability_unavailable` blocks; does not generate bash permission application,
  Executable plan, proposal, task, run or tool fact. Source/path/map errors are still binding failures.
- selector returns internal `action: blocked`; SQLite retains committed assistant item's
  `deliveryStatus: blocked`, and save the intent decision of `action: reply, status: failed`.
  `reply` is a failure description here, not an accepted normal reply or an alternative plan that allows execution.
  The existing execute contract requires a complete plan and participant manifest, and these fields cannot be faked to save failures.
- The committed blocker uses the idempotent key bound to source/thread to become the recovery anchor. decision write failed
  Cannot enter the normal response fallback for model failure; restart the readback blocker and then complete the failed decision.
  Does not call the model or start the operation again. Index enumeration does not scan all messages in long sessions.
- Verify blocker's channel/thread/turn/actor/domainRef/valid item identity; incomplete lineage
  Explicit failure. Replays from the same source reuse a result; new turns do not inherit the old blocker.
- This result is shared by existing HTTP canonical `assistantItems`, SSE blocked event, and source LingTurn.
  No new UI cards, batch tables, summaries, or compatible response fields are added.

Verification: 10/10 New use cases passed, including real default Pi + native static SSE provider, HTTP/SSE,
SQLite is closed and reopened, decision writing failure, concurrent duplication, subsequent turn isolation and illegal input.
The total number of Daemons is 1738/1745, 7 fail, 0 skip. The original open success test still failed without modification or exemption.
Not a real model, daemon process restart or packaged GUI acceptance. See details
Current round evidence and remaining threshold (`channel-host-open-blocker-handoff-20260909.md`).

## 10. Host tool bridging and independent approval basis (2026-09-09, forward execution has not been connected yet)

This section implements the contract/Runner/approval/projection seams of Sections 3–7 and does not replace the capabilities of Section 9
Missing handling. The existence of schema in the catalog does not mean that the running environment supports execution, and binder/readiness cannot be released based on this.

- Contracts fixed `host.open_local_target` / `host.local_network_info` two IDs, respectively registered names
  `host_open_local_target` / `host_local_network_info`, version 1. Open input only canonical relative
  `path`; Network input is only `family` / `includeLoopback`, Host applies and records the default value.
  Unknown fields, commands, absolute paths/URLs, and model-provided owner/approval/executors are rejected.
- `hostCapabilityTools` is an independent Runner schema surface, which does not extend the built-in RunTool or borrow MCP.
  The real SDK is used to register the schema during the preparation phase. It does not require forging Run or executing callbacks; it is required during execution.
  Run/Attempt, common tool-before, independent approval and actual Host callback.
- Fixed calling sequence: pre-execution admission → durable approval → re-admission → Host callback → SDK
  tool result. No approval ID, rejection, approval processed alternative result, canceled or expired attempt are not allowed
  Continue to distribute. Host callbacks must also independently verify current capabilities/approvals/lease/owner; the bridge does not issue these permissions.
- `host_` is a reserved name, MCP/built-in tools cannot be used fraudulently; it must be verified before the SDK resource loader and cannot be relied upon.
  The SDK treats extension-load errors as normal diagnostics and continues. Unknown host names are not downgraded to MCP.
- Core/Contracts adds explicit `host_capability` action and target; the approval payload is saved as typed input,
  capability/version/cwd. Neither the allow of read/bash nor the allow hint of the tool caller can bypass the independent
  durable approval, deny remains deny. Reuse the original approval/restoration table and do not add new tables.
- `runnerExecutionInput` holds the non-secret Host schema. Read back to verify the complete closed set, and restore it with the current schema
  Compare; undo/replace rejected, newly added capabilities cannot enter prepared input. Callbacks and grants are not persistent.
- Host action uses existing `dynamicToolCall` projection and tool result details, retaining existing atomic lineage,
  Failure status and batching boundaries; no command/MCP target generated, no `exit 0` appended.
  Illegal tool parameters can be displayed as failed attempts, but they cannot crash the entire action projector or get file references.

Current unfinished items: Host executor/support capability discovery, intersection of current permissions of three surfaces, actual dispatcher
and continuation wiring, open branches of operation binding/effect/evidence, real file viewer receipts and
HTTP/process restart/packaged GUI acceptance. The current catalog is not automatically injected into the production run and is still blocked accurately.
When this section is implemented, the network capability is only schema; see Section 12 for subsequent collection implementation and integration testing, and production distribution has not yet been connected.
Do not use schema, approval or
The model "Opened" text is considered successful execution. You cannot open HTML results directly using any system-associated program, command or
URL bypasses existing content preview security boundaries.

Verification evidence and see you next step
Host capability bridge handoff (`host-capability-bridge-handoff-20260909.md`).

## 11. Host original call verification and approval writing boundary (2026-09-09)

This section implements the established source/owner/attempt and independent approval requirements and does not imply support for capability discovery, actual executors
Or the positive acceptance of seven channels has been completed.

- `host-capability-authority.ts` captures the original Run input and dispatch fence when creating the handler, not from
  Latest active Attempt derived identity. Use the same SQLite read-only snapshot to check the current owner, task/cwd,
  channel/thread/teammate/workflow ownership, and the Host schema in the actual SDK preparation input.
- Re-inspection is performed before approval, after the approval wait is completed, and after the approval status callback is completed. Approval and checkpoint run/task,
  The channel, toolCallId, and typed payload must be consistent; the original Attempt and workflow of the resume basis
  The step and action fingerprints must also be consistent. Missing preparation input, replaced Attempt, different file path, or borrow approval rejection.
- Approval maintains a single owner: Run approval uses runId/taskId; workflowStepId is stored in its unmodifiable
  In resume basis, Run approval is not converted to workflow-owned approval at the same time.
- Core `createExecutionApprovalRequest` uses execution-owner SQL conditions within the actual INSERT,
  And check the task/channel; approval and checkpoint are successful or rolled back in a savepoint. read-only precheck
  Cannot replace write boundaries. Host approval status changes use existing `transitionRunExecutionStatus`.
- The approval result is still not evidence of implementation. Host does not take away the handled effect of file/Bash; the actual executor still has to
  Recheck the current ability/permission intersection, file object identity and cancellation, and then generate a real receipt. This only matches batched paths and
  typed input, pre-execution verification of file inode/contents has not been implemented, nor has windows been opened or network cards read.
- This checker only recognizes the original called Attempt. Restoring to the new Attempt must be done through an independent, proven durable
  handoff/resume link; you cannot replace the old fence with a new Attempt to pass this check.

At the same time, full regression found a concurrent read and write problem with the default teammate Memory scope initialization. This method instead reads
Obtain `BEGIN IMMEDIATE` before membership and existing scope to prevent WAL read snapshot upgrade write transaction from failing, and
Generate the range using snapshots of expired members; do not expand the visible range of Memory, do not replace storage, and do not rely on retries to cover up errors.

For exact regression and final full record, see
Host approval identity and initialization competition handover (`host-capability-authority-handoff-20260909.md`).

## 12. Local collection, SDK evidence integration and Host callback life cycle (2026-09-09)

Status: The following internal links have been verified, and the acceptance of production capacity discovery/authority intersection/dispatcher and the original seven channels has not been completed.
Test harness wiring is not a production support statement and does not therefore release command/open's runtime interlock.

- `host-capability-results.ts` Defines the network result type and 64 interfaces, 256 addresses, 32 KiB limit.
  `host-local-network-info.ts` Use `os.networkInterfaces()` to verify input before collecting, press
  family/loopback filters and stably sorts, retaining only the interface name, address family, IP, internal and collection time.
  OS exception return structured failure; unpreserved AbortError. Empty results and exceeded limits are both explicit, and public network addresses are not forged.
- `host-local-network-result.ts` Converts the result into readable tool text and bounded structured details. text
  Limited to 8 KiB/40 lines, with names escaped as data and no MAC, environment variables, or raw OS exceptions.
  Continue to use the existing tool details display, without adding new cards or forging bash/MCP/exit codes.
- The new integration use case actually runs the Pi SDK, which already has Host authority, durable approval, collector and
  `appendExecutionEvent` to SQLite action/evidence. Use loopback static SSE service and
  Fictitious address, not a real model, does not send the real address of the machine. Approval and tool results are combined into one action;
  SQLite retains the same collection time and results after closing and reopening, and does not re-collect to replace the history.
- Rejection, OS error, borrowing approval, replacing Attempt before and after approval, and cancellation during approval do not generate success evidence.
  Writes to terminated Runs/old Attempts are still rejected by SQLite without using the fenceless appendEvent fallback.
  The way the test wiring captures stale_run_execution follows the production event entry and does not pass this rejection off as a provider
  Failures, nor treating narrative texts as successful facts.
- Discovered and fixed `createPiTaskBoundary` missing lifecycle check for new `onHostCapabilityCall`.
  The same guard that reuses MCP/media etc. callbacks, after pausing, canceling or failing, the previously captured Host callbacks must not
  Reach executor. The internal revalidation of the Host extension and the independent authority of the executor are retained and do not replace each other.

Verification: 11 items for collection/results, 7 items for SDK/SQLite integration, and 5 items for Host callback boundary. The callback boundary counterexample is
1 pass/4 fail before repair, 5/5 after repair. The original seven channel use cases are retained independently and are not counted in these new tests.
Expose the full amount of the exclusive creation test and fix the failure to the timing assumption of Promise reject; the real OS open has been supplemented
Barrier, strict verification of unique success, clear failure code and winner byte are not overwritten, and the production creation logic is not modified.
There is no real daemon process restart, full surface projection, real model or packaged GUI at this stage
Verification; no QA App updated or new screenshots generated. For complete regression results, see
This round of handover (`host-capability-sdk-evidence-handoff-20260909.md`).

## 13. Original item 2: Host opening receipt and completion verification (2026-09-09)

Subsequent product decisions have been confirmed: HTML is isolated by default for interactive preview, and source code viewing is separated from authorized system browser opening.
This section retains the historical scope of evidence slicing, and the implementation is subject to [Seven Closed-Loop Plans](channel-seven-execution-closure-plan.md),
No more waiting for users to repeatedly select Cancel or HTML policies.

The implementation scope is the layer of evidence that the original item 2 must pass through and does not represent the opener, strategy selection, or completion of the seven forward use cases.
The existing completion check that classifies open_local_target as Bash and relies on exitCode must be moved to a standalone Host action.

- The new closed set HostOpenLocalTargetReceiptV1 only expresses that the opener has accepted the actual launch:
  capability/version, path, runId, attemptId, toolCallId, approvalId, receiptId, launchedAt.
  Fixed visibility=unverified, successful launch cannot be said to be that the window has been displayed; queue reception, model description,
  Bash exit 0 and tool_end without receipt cannot meet the required open.
- The receipt is generated by the future Host executor after the actual call and does not enter the model input schema. read model
  Read only the original tool_start/tool_end and SQLite, strictly match the path, Run/Attempt and
  Independent approval and its immutable checkpoint. Approval and checkpoint use the same readSnapshot verification.
  Does not parse JSON in outputText, display tags, or errors to create a receipt.
- The first accepted end is retained; repeated/late ends do not overwrite the results. ExecutionAction adds derived fields
  hostOpenReceipt, does not add a new SQLite table or conversation_items summary. Use the original actionId,
  revision, sourceRefs and shared dynamicToolCall render without making command evidence or exit 0.
- workflow/fan-in only accepts Host launch evidence with currently valid Attempt. Original of old Attempt
  Receipts can still be checked in history, but cannot be loaned to new executions. If there is no evidence, it is blocked and it will not be completed automatically.
- This section only covers the approved checkpoint of the original call; cross-Attempt approval recovery requires additional recovery.
  For protocol verification, the identity of the receipt cannot be re-binded for access. Read receipts do not reopen the file.

Do not select HTML isolation preview or system browser for this slice, and do not enable Host tool discovery/dispatcher.
Does not unbind/readiness, nor change macOS sandbox and descendant stop commitments. Verify using temporary SQLite
With clearly labeled receipt fixtures; real openers, real models, and packaged GUI acceptance are still independent requirements.

This section verifies: 25 items of receipt/attribution and 4 items of actual SDK/static provider integration are all passed.
The new combination of receipt verification and outer completion verification also exposes and fixes the read-only snapshot nested BEGIN:
The inner layer reuses the snapshot held by the same module, does not commit the outer layer transaction, and still refuses to take over the external write transaction.
Core 903/903, Runner 169/169, Contracts 83/83, Web type checking and build:ci passed;
Daemon finally reached 1832/1839, the original seven items still failed, 0 skip, and no addition/removal to the failure set.
See Current Round Evidence and Residual Implementation (`host-open-evidence-handoff-20260909.md`) for details.
