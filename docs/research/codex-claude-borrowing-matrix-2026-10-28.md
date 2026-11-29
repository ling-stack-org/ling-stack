# Codex/Claude's design reference and gap list for Ling

Date: 2026-10-28. Purpose: Convert external references into a checklist that can be implemented and verified item by item.

This article is a research comparison record. Existing designs, implementation plans, and `docs/design/governance/implementation-status.md` continue to have behavioral commitments and delivery status; this article does not establish a second set of architectures, feature queues, or completion criteria. For existing implementations, priority will be given to supplementing evidence and correcting true regressions; new capabilities will be marked separately.

## Research Snapshot and Subsequent Implementation

The following status quo retains the code baseline when first studied; it is not the current completed state. Successor implementations have moved to `ling-design-parity/ling-stack` and still use `codex/e6-safe-continuation`. Integrated `main@0b25fc18`, local integration commit is `071cbb85`. A03 command details, A06 reading snapshot and A07 file expansion preference have not been submitted yet; the corresponding automatic and actual client acceptance must be recorded separately and will not be automatically determined by this list. The scope of delivery is the original 21 items, the measurement evaluation of supplementary B08 and the remaining work of the original packaged acceptance. For independent experiments, see [C01/C05 Prototype Record](codex-claude-prototypes-2026-10-29.md). The prototype pass is not equal to production access.

The current increment, actual verification and outstanding boundaries are concentrated in [2026-10-29 Implementation Checkpoint](../maintenance/records/clients/design-parity-implementation-checkpoint-2026-10-29.md). The initial gaps in A03/A06/A07 below should not be interpreted as meaning that the current code is still unimplemented.

## Initial evidence scope and reading

- Code Baseline: Workspace `ling-e6-continuation/ling-stack`, Branch `codex/e6-safe-continuation`, HEAD `22204d64f5fab1ca0cdd81b5cedad6477ae8d050`.
- The local `origin/main` pointer is `60ed948820311933edf3ce24a8282b560e3aca5d`, and there is no re-fetch in this round. The implementation of packaged acceptance, the main merge state, and the running installation package are not the same proof of delivery.
- This workspace has existing WIPs for Composer, permission selection, AppShell, private chat, and related testing. This article reads the current working copy; these WIPs are not considered committed or published. Only this article will be added, the product code and existing plans will not be modified.
- This round of verification includes targeted source code reading, existing test/acceptance record verification, and article structure inspection. There are no reruns of tests, models, desktop operations, VMs, builds, or installations; the "acceptance method" below is a requirement for evidence to be executed or reused, not a new conclusion.
- The Codex reference package has more complete information on session renderers, events, and desktop bridging, but there are still static inferences. "24 slots", "fixed restart interval", "rollout/compress", etc. cannot be directly turned into Ling contracts; in particular, storage compression is not equated with model context compression.
- Claude's material analysis is **Claude Desktop 4.29.0**, which includes Claude Code/Cowork access and is not the complete source code of Claude Code CLI. The main session loads web pages by the independent WebContentsView, and the local MainWindowPage is mainly the window shell and error recovery. Therefore, it cannot be assumed that Claude's chat folding, scrolling, or product interaction has been fully verified.
- "Unverified" means insufficient evidence; "Lack of capability" means there is a clear basis for the code; both are handled separately. User screenshots of this round only show the project title and are not used to prove product behavior or defects.

Reference number:

| Number | Material | Availability |
| --- | --- | --- |
| C08 | Codex package `docs/08-桌面壳实现细节与IPC契约.md` | Desktop bridging, snapshot/increment, chunking and ACK, capability ports; static evidence |
| C09 | Codex package `docs/09-会话流事件模型与进程生命周期.md` | item/turn events, life cycle, diagnostics; misreading of compression semantics in materials must be eliminated |
| C10 | Codex package `docs/10-会话UI组件树与排版规格.md` | Text/Tools/Final reply division of labor, process grouping, subagents and product panels |
| C11 | Codex package `docs/11-线程持久化与rollout读取链路.md` | Reference for historical reading, paging, reconnection and merging; the storage structure is not directly moved into Ling |
| C12 | Codex package `docs/12-原生层与沙箱Aperitif拆解.md` | Static clues to native plugins, capabilities, and sandboxes; no performance benefits are promised |
| K01 | Claude `Claude-Desktop-4.29.0-架构逆向报告.md` | Dedicated runtime, IPC, native layer entry; internal product responsibilities still require code/dynamic verification |
| K02 | Claude `analysis/native-cowork-vm.md` | Virtualization.framework, VM RPC, mounting and network related symbols; dynamic effects have not been verified |
| K03 | Claude `analysis/mcp-runtime.md` | MCP host entrance, OAuth/reconnection related clues; keyword zero hit does not prove "no authorization logic" |

Original data location:

- Codex: `codex-desktop-reverse-20261028.zip` provided by the user; this round reads the decompressed copy `codex-desktop-reverse-20261028/`. After the temporary copy is deleted, it should be restored from the original attachment; this article only quotes the material and does not copy the original build product.
- Claude: User-provided `re-claude/` directory.

## Overview and implementation sequence

The "sequence" here is a reference recommendation. The existing P0/P1 or UX1–UX3 range is not redefined, nor is the prototype automatically approved for production modification.

| ID | Project | Current Category | Next Step |
| --- | --- | --- | --- |
| A01 | Division of labor between text, facts and final reply | Already implemented | Align existing contracts and fill in missing scene evidence |
| A02 | Process folding and activity grouping | Already implemented | Reuse existing acceptance and only fill in new differences |
| A03 | Complete details of a single command | Increment has been implemented and browser regression | Complete actual execution acceptance of the same package |
| A04 | Exception, approval and questioning exposure | Already implemented | Check final state, nesting and unique attribution of errors |
| A05 | Streaming reading, scrolling and long history | Already implemented | Reuse reading stability acceptance, supplement real combination scenarios |
| A06 | Restore reading position and expansion status by session | Increment has been implemented and browser regression | Complete history/streaming/restart joint acceptance |
| A07 | Files, Diffs and interactive products | File expansion increments have been implemented and returned | Completion of same-contract product entrance acceptance and adoption of product plans |
| A08 | Subagent display and positioning | Already implemented | Check parent-child ownership, abnormal penetration and copy boundaries |
| B01 | Separation of host and execution kernel | Already implemented | Follow the Pi/native path and consistency access control |
| B02 | Cancellation, timeout and actual stop | Already implemented | Closure real execution and interface consistency |
| B03 | Approval waiting and renewal | Already implemented | Check approval, revocation, restart and renewal once |
| B04 | Crash, lease and recovery | Already implemented | Complete joint acceptance of the same package, prohibit blind replay side effects |
| B05 | Subtask budget and completion convergence | Already implemented | Check required subtasks and emptying evidence |
| B06 | Event back pressure and large output | Already implemented | Covering slow clients, reconnection and large product portfolio |
| B07 | Startup, exit and diagnosis | Existing implementation and follow-up plan | Align process truth, recovery actions and diagnostic portal |
| B08 | Background read scheduling (supplementary item) | Isolated synthesis measurement completed; production merging not enabled | Decide whether to optimize after supplementing the evidence of real UI duplicate requirements |
| C01 | MCP connection multiplexing and generation | Isolation prototype and local measurement completed | Host/auth joint access control before production access |
| C02 | MCP/Provider configuration changes and expiration results | Already implemented; some authentication behaviors have not been verified | Keep atomic publishing and check the real authentication life cycle |
| C03 | Native capabilities, IPC and credential boundaries | Already implemented; not fully audited | Completed item by item along the existing capability entrance |
| C04 | Computer Use and PiP | Existing implementations and platform items to be tested | Continuing existing reinforcement/platform plans |
| C05 | VM Isolated Execution | Minimal VM Real Machine Prototype Verified | Continuing Research on Production RPC, Networking and Recovery Boundaries |
| C06 | Desktop shell startup optimization and underlying runtime | Two real-stage observations have been made, and no controlled benchmark | First locate the resource preparation time, add the first frame, input and RSS measurement |

It is recommended to implement the batch: first complete **A03 and A06**, and at the same time check the missing real evidence of A01-A08; then continue the current unfinished acceptance of Group B. C01/C05/C06 can carry out independent measurements or prototypes, and access to production must still meet the original execution, authorization, recovery and platform access control. C02–C04 continue along existing plans.

### Shared Acceptance of Conversational Experience

The following five items were used to check Group A's final experience. Existing component/browser regression and historical packaged evidence are reused according to their respective inputs; the true combination of the current increment of the same package must still obtain separate evidence, and cannot be judged in advance based on this table.

| User concerns | Corresponding items | How to accept the same new package |
| --- | --- | --- |
| Whether it jumps during operation | A01, A02, A05 | Experience flowing text, tool status changes, and delayed image loading during tail-chasing and upward reading respectively; when reading upward, the anchor point error after stable layout is ≤2 CSS px, and tail-chasing will only resume when you explicitly return to the bottom |
| Whether to grab scrolling after expansion | A02, A03, A05, A08 | Expand long commands, processes and subagents in the middle of reading, and then go through status update and virtual remount; retain the original visible content and relative position, command copy and log entry still belong to this execution |
| Is the historical reopening consistent | A01, A06, A07 | A→B→A, reload and check the reading position, expansion preferences, final reply and file ownership after the actual exit and restart; safe rollback after target failure, no re-running tasks, no new duplicate replies |
| Whether the failure is exposed | A02, A04, A06, A08 | If there are failures, approvals, inquiries and results to be confirmed in the history of restoring the collapse preference, they can all be seen and located; retain their respective precise status and single error owner |
| Is the product easy to find | A03, A07 | Open the real file, Diff, picture and complete log from the corresponding reply, and then return to continue reading; the entrance has the real source, and it is clearly unavailable when there is no source, and the expansion preferences will not be lost due to remounting |

## 2026-10-29 Supplement: Code cross-checking of the complete structured package

The five mechanisms added by users have been aligned with the original 21 items; the original number remains stable, and **B08 background read scheduling** is added, the total is the original 21 items plus 1 item. This supplementary package is `codex-desktop-reverse-full-20261028/` and does not treat structured packaging modules as complete original projects. The following read-only check does not run the attachment script.

| Supplementary mechanism | Corresponding items | This clear supplement |
| --- | --- | --- |
| The process and final reply are presented separately | A01, A02, A04 | End tools, approval/question insertion, final reply with the same searchItemId and consistent content are deduplicated; legal retries are not swallowed according to text similarity |
| Preserve the reading position when the interface is updated | A05, A06 | Save the visible unit identity and pixel offset before switching the rendering mode, and compensate after the update; this and the cross-session/restart reading snapshot are two acceptance scenarios |
| Conditional merge background reading | Newly added B08 | Mergeable conditions for background metadata requests, reconnection cleanup, sub-thread reload concurrency upper limit; test Ling path first, cannot merge globally GET |
| Large object transfer and backpressure | B06, C03 | Chunking, sequence numbers, and ACK belong to the transport layer; not equal to the UI that can render the model text block by block or that all block caches are bounded |
| Life cycle generation and concurrent merging | B04, B07, C02 | Old generation read/callback failure, quick exit and restart, configuration switching and actual emptying joint acceptance |

Direct source code evidence (all relative to the supplementary package root directory):

- **R01**: `structured-source/modules/session/split-items-into-render-groups-bbfa674b23c3.js:190–286`. The returned object contains**25 fields**; the final reply deduplication also requires the final_answer, the same non-empty searchItemId and the object content to be consistent. The "24 slots" of the analysis document cannot be solidified into Ling's data structure.
- **R02**: `structured-source/modules/session/local-conversation-thread-de0d137b0115.js:15894–15947`. `getSnapshotBeforeUpdate` / `componentDidUpdate` Only attempts to save and compensate for visible content anchors when switching to the native history timeline; skip when following the end. It is not a global rule of "any updates are automatically saved".
- **R03**: `structured-source/modules/entry/app-initial-b539f0af92f3.js:122202–122322`. Background thread/read sharing conditions, up to 500 read states, reconnection hydration generation cleanup, and collab reloading up to 2 workers. The number is a local choice of the reference implementation and is not a default parameter for Ling.

"Fixed 1 second restart" can only be used for observations corresponding to Local Work executor and is not generalized to all process policies. The division of labor between JSONL and SQLite does not constitute a reason for Ling to introduce a second set of persistence authorities. The current implementation status of A03/A06/A07 is recorded along with the "Research Snapshot and Subsequent Implementation" of this article and each owning plan, and is no longer an undeveloped item.

## A. Conversational experience

### A01 — Division of text, execution facts and final reply

- **Reference Design**: C10's typed renderer and commentary/final division of labor. General narrative, instrumental facts, and final responses are presented separately to avoid all content being stuck.
- **Ling Status**: Unified ConversationTimeline, TimelineFactRow and response-level footer already exist. `conversation-turn-response-ownership.md` User bubbles, final replies, file cards, and copy attribution have been added; their specific rules take precedence over conflicting examples in earlier mockups.
- **Specific Gap**: No new structural deficiencies were identified in this round. Old wording of existing index/history designs cannot be taken as evidence of "missing renderer"; latest package consistency across regular sessions, private chats, channels and subagents still needs to be checked against existing acceptance records on a case-by-case basis.
- **Modification plan**: Use the existing projection and renderer, and only fix reproducible differences. Maintain an owning row, a vertical scrolling owner, and a final action bar for each response. Structured results continue to be retained as authoritative evidence, and the daily interface suppresses duplicate reporting according to existing rules.
- **Acceptance method**: The order, status, and ownership of the same set of facts on each surface are consistent; the final reply and file card will not disappear due to process folding; rolling out/rolling back the virtual window will not add a new footer; the entire round of copying will not be mixed with private messages, subagent full text, or original logs. Reuse `conversation-process-disclosure.spec.ts`, `timeline-response-presentation.test.mjs` with existing packaged records.

### A02 - Successful process convergence, runs and exceptions remain visible

- **Reference Design**: C10's process entry, tool grouping and single drill-down; automatic folding details are combined with existing user screenshot requirements, and desktop UI rules are not derived from public protocols.
- **Ling current situation**: `timeline-process-presentation.ts:34` handles attention, `conversation-timeline-display-model.ts:178` forces expansion; existing processes, activities, command/exploration batches are all display projections. `conversation-turn-process-disclosure.md` has historical packaged acceptance records.
- **Specific Gap**: The subject has been implemented. The fixture evidence presented by the new activity cannot be directly inherited as a new real streaming, SSE or packaged acceptance; there are no newly reoccurring folding defects in this round.
- **Modification plan**: Continue to use the existing group identity and view store; only fill the current incremental evidence gap. The completion judgment depends on the Host life cycle, and the content of missing ownership/stage remains visible; no batch data table or new summary authority is added.
- **Acceptance method**: Covers live→settled, unknown, revision updates after manual expansion, batch threshold changes, retries and subagent boundaries; pending approval/failure/cancellation/partial success covers manual collapse preferences. Reuse `timeline-process-presentation.test.mjs`, and add GUI supplementary testing only for differences that have not yet been covered.

### A03 — Original text, copy and complete output entry of a single command

Subsequent status (2026-10-29): The following entry gaps have been implemented in the current working copy, and there are single tests and browser regressions; the remaining are the real commands, clipboard and Host log opening acceptance in the same new package. The initial gap is retained as a basis for changes. For details, see Implementation Checkpoints.

- **Reference Design**: C10's command activities are unfolded layer by layer; the original command, cwd, output and exit results belong to a single execution fact.
- **Ling Current Status**: `ConversationTimelineCommandRenderer.tsx:7` Put command in lightweight line header/tooltip. The CommandDetail of `timeline-renderer-details.tsx:13` displays cwd, output tail, output scale, truncation copy, and execution results; the expanded body does not have independent command code blocks, copy operations, or clickable complete log entries. `detailExists` also does not use "only command" as the basis for details.
- **Specific Gap**: Long commands are omitted from compact lines; complete commands are still missing for easy selection/copying after user expansion. When truncated, there is only the text "open the full log from evidence", and the CommandDetail has no corresponding jump control. What is confirmed here is the entry gap of the current command component, and it is not claimed that the entire product does not have any log viewer.
- **Modification plan**: Add the ability to display the original text and copy of the command in the existing CommandDetail, and copy the output if necessary; records with only command can also be expanded. Opens the log using the authenticated source ref of the owning item; displays an explicit unavailable status without complete log evidence. Through the existing onOpenSourceRef link transfer capability, the path written by the model is not directly used as the permission. Complete the internationalization of copywriting.
- **Acceptance method**: Long commands, quotation marks/multi-line commands, and historical items with only command can be fully viewed and copied; expand without grabbing scrolling. exit 0 and stderr is non-empty will still be displayed as a real success, non-zero exit/timeout/cancel are accurate respectively; the log can be opened when there is a ref, and there is no false link when there is no ref. The command details are not copied after the final reply; this item needs to add meaningful components and browser regression.

### A04 — The sole ownership of exceptions, approvals, inquiries and diagnoses

- **Reference Design**: C10 distinguishes permission/user-input/system-error from ordinary text; errors and waits require identifiable and processable entries.
- **Ling Current Status**: `timelineItemNeedsVisibleAttention` has covered failure, blocking, cancellation, partial success, pending approval, follow-up and sub-activities. `conversation-error-ownership-and-feedback-isolation.md` Single error owner that defines precise scope; TimelineFactRow displays Stale snapshot when observation is paused.
- **Specific Gap**: No new defects identified. It is still necessary to check whether the "persistent failure reply" and "transmission error without reply" in the current package still follow the same attribution; canceled, blocked, and unknown effects cannot be combined into a generalized failure.
- **Modification**: Reuse existing failure/status projection and Composer control. If repeated errors or refresh clear errors occur, fix them according to the original scope/operation/epoch; do not use message text to guess the status, and do not add a global general error card to suppress the original line.
- **Acceptance method**: Pending approval, approval expiration, follow-up inquiries not delivered, Provider interruption, SSE disconnection and results pending confirmation can be seen separately; the channel root/topic/branch and different workspaces cannot be cleared from each other. Child agent exceptions penetrate the parent fold; existing recovery operations are keyboard reachable; recovery notifications cannot alter the original failure history.

### A05 — Streaming scrolling, reading anchors and long history windowing

- **Reference Design**: Stable turn/item and virtualization of C10; the specific rolling strategy adopts Ling's existing reading contract and does not infer Claude behavior from package files.
- **Ling current situation**: `use-conversation-reading-viewport.ts:60` Pause tail chasing and compensate by row anchor point; NormalConversationFeed uses message ID to form content identity. Private chat uses the same hook, and the channel retains its scroll owner with pagination anchors; Timeline only has one copy of the row virtualization. There are tests and historical evidence for P2 reading stability.
- **Specific Gap**: These mechanisms are not capabilities to be built. There is no real jitter recurrence in this round; the current code has protection logic, and it cannot be declared that all streaming combinations have passed based on the source code alone.
- **Modification plan**: Use the original scroll owner, rowKey, measurement-scroll distinction and locator. New issues are first recorded which content/layout change triggered them, and then minimally fixed; only when actual responsibilities or behavioral differences require it, the convergence channel implementation continues.
- **Acceptance method**: Covers bottom chasing, reading up, expand/collapse, image lazy loading, resize, virtualization threshold crossing, history prepend, search and explicit return to the bottom. After using the existing stable layout, the anchor point error assertion is ≤2 CSS px; the performance budget first reads the existing records and measures the baseline. Reuse `p2-reading-stability.spec.ts`, `p2-surface-reading.spec.ts`; independent annotation of evidence for real models/SSE.

### A06 — Save and restore reading sessions by session

Successor status (2026-10-29): Local reading snapshots, range isolation, expiration/capacity control, and expansion preferences have been implemented; restored collapse preferences will not obscure subsequent running/attention. The browser return has been passed, but the actual desktop package's streaming, historical reloading, and exit and reopen combinations are still to be accepted.

- **Reference Design**: A proposed Ling increment from the historical continuity of C11 and the division of views from C10. Existing external materials do not demonstrate Codex/Claude's specific reading position persistence strategy, and this suggestion is not packaged as evidenced behavior.
- **Ling current situation**: `conversation-view-provider.tsx:15` creates a new memory store according to surfaceId; `use-conversation-reading-viewport.ts:31` clears the anchor point and restores the default tailgating when the scope changes. The current implementation protects reading within the same mount, but does not persist reading anchors and expansion preferences on a per-session basis.
- **Specific Gap**: After switching to another session and then coming back, remounting or restarting the application, you cannot reliably return to the previous reading scene. This is a clear incremental capability, and does not call the original "switch session by default tailgating" test an implementation bug, nor does it tuck it into an omission from the completed P2.
- **Modification plan**: Add a lightweight, cleanable local view snapshot adapter to the existing view store, and isolate it according to local profile+workspace+surface+thread. Only the stable row/item ID, relative offset, user explicit expansion preference and version/update time, set capacity/expiration cleanup are saved; the message body, key, permissions, and execution final state are not saved. Recovery is performed after historical data can be located; when the target has expired, the current default location is used and the task is not re-executed. External snapshot update of multiple windows does not force moving of the window being read.
- **Acceptance method**: A→B→A, refresh, restore position/expand after restart; threads with the same name across workspaces do not string the status. Target deletions, history not yet loaded, and corrupted/expired snapshots are all safely rolled back; restoring does not open permissions, trigger models/tools, or hide emerging attention. Relevant switch session tests are updated with new product behavior, retaining first entry and explicit Jump to latest coverage.

### A07 - Entrance to files, Diffs, images and interactive products

Successor status (2026-10-29): File "more" has been moved into the shared view store, and remount and reload preservation preferences are verified. When the real new private chat was completed for the first time, the gap of no persistent scope caused by the late arrival of workspace metadata also appeared; it has been filled with the same verified directThreadId, and obtained delayed read + actual Composer SSE's RED→GREEN. This subsequent fix still awaits re-inspection of the new package GUI; other products can continue to be accepted according to the original owning plan.

- **Reference Design**: C10's file changes, division of labor between Sources/Artifacts and text; Claude's real Artifacts interaction still requires subsequent real-machine observation, and the current package can only provide preview/host clues.
- **Ling Current Status**: `ConversationTimelineResponseFiles.tsx:11` has the first three files, more, net change Review and unavailable prompts; workspace-file-capability is responsible for file opening capabilities. Attachment/media preview and interactive HTML also have independent entrances and tests, see `ux-gap-roadmap-02-gen-ui-artifacts.md`.
- **Detailed differences**: It is not a new "product panel" from scratch. The file card "More" uses component local useState, and remounting will return to the default value; whether visible loss is caused in the current virtual window path needs to be verified by the browser. The remaining functions such as document delivery and built-in browser have their own plans, and no full completion audit has been conducted in this round.
- **Modification plan**: First check the real entrance and return path; if the re-mounting loss occurs again, connect the file card disclosure to the same view store. New documents/interactive products continue to connect to existing artifact types, previews and permission links, reusing the 01/02 product plan. Diff unavailable Reason for retention; normal file preview separate from historical net change review.
- **Acceptance method**: Open files, pictures, interactive HTML and Diff from the owning response; keep the reading scene after closing the preview. More than three files, rollout/reload, missing history diff, file move/deletion and incapacity ref all have accurate feedback; preview does not grant write permission; private chat content does not appear in the parent session or global product list.

### A08 — Hierarchy and positioning of subagent activities

- **Reference Design**: Subagent activity grouping, summary and drill-down entry for C10.
- **Ling Current Situation**: The existing Timeline display model projects depth-1 child, retaining the child's run/attempt/participant; the locator can expand the ancestor paths of Agent, process, and batch; the second child Timeline virtualizer has not been created.
- **Specific Gap**: The subject has been implemented. It is necessary to check whether the current new state can penetrate the parent fold and whether the historical source can locate the hidden atomic item; multiple agents seem to be "all over" and cannot replace the completion evidence of B05.
- **Modification**: Use the same display model, disclosure and identity rail. Summary only represents real tasks/status, full child content is expanded on demand; parent reply copy and count do not implicitly merge private child content. Complete the status mapping based on actual defects, and do not add multiple complete chats side by side.
- **Acceptance method**: When only one of multiple children waits/fails, the corresponding child can be located; the expansion state is retained across revisions; the source navigation automatically opens the correct ancestor and does not jump to the sibling with the same name. Child agent ended, parent still running and parent stopped/child not yet drained are displayed correctly respectively.

## B. Execution and recovery architecture

### B01 - Ling Host and Replaceable Agent Kernel

- **Reference Design**: C09's app-server life cycle and K01's dedicated Agent/runtime access, drawing on the division of responsibilities between the host and the execution kernel.
- **Ling status**: `runtime/runners.ts:21` The default runner is Pi; RunnerRegistry has tools and restore consistency access control. The current branch also has Codex/Kimi/OpenClaw native access and some real experiments. It can no longer be written as "these adapters have not been implemented yet." Whether the production portfolio is open is still subject to profile, trusted verification and platform access control.
- **Specific gap**: Mainly the existing native T7 and the delivery acceptance boundary, see `native-execution-engines-implementation-plan.md`. There is no requirement to rebuild the top orchestrator or replace the default kernel.
- **Modification**: Retain Ling's ownership of tasks, approvals, facts, recoveries, and artifacts. New runners are accessed through existing adapter/conformance interfaces, and unguaranteed tool subsets, system commands, or recovery capabilities should be explicitly rejected; no implicit fallback to another account/engine is allowed.
- **Acceptance method**: Pi checks the connection, command/tool restrictions, event projection, approval, cancellation and recovery with each declared native combination separately; combinations lacking credible evidence remain unavailable. The source code, designated engine candidate, installation package and production opening are recorded separately, continuing the original T7, and there is no need to reset its progress in this table.

### B02 - Cancellation, Timeout and True Stop

- **Reference Design**: C09's process/lifecycle layering, learn from the distinction between stop requests, process events and final settlement.
- **Ling status**: `run-execution-supervision.ts:17` shares Attempt clock, heartbeat and exact-fence stop writing for Pi/native; run-shutdown-coordinator, host completion and active run stop have been implemented. Approval suspension and delegation tree absolute cutoff have different semantics.
- **Specific Gap**: The lack of a cancellation state machine is not confirmed in this round. Existing native plans still list external engine stops and unknown side effect boundaries; "client received abort" does not directly prove that external work has stopped.
- **Modification plan**: Use the original RequestStop→actual emptying→persistent settlement link. Unacknowledged remote effects remain unknown/blocked; project the current source explicitly to the session without UI animation or closing the window in lieu of stopping acknowledgment.
- **Acceptance method**: idle timeout, hard timeout, approval suspension, active cancellation, tool sub-process not exiting, late success callback and old Attempt writeback are handled separately. Old attempts must not overwrite new results; canceled model calls, tools, and spawned processes are logged to match the actual state. Reuse `run-execution-supervision.test.mjs` and shutdown/native verification records.

### B03 — Approval waiting, one-time authorization and renewal

- **Reference Design**: C10's approval/user-input distinction, and K03's elicitation/authentication interaction clues; confirming the problem and granting execution permissions each have clear semantics.
- **Ling current situation**: Durable approval checkpoint, Host continuation, command rules and Composer decision entry are already available; authority epoch/field continuation of pending operation is also currently implemented. Page permission selections still have parallel WIP and cannot be treated as published actions.
- **Specific Gap**: It is not a new set of approval centers. Currently, the single operation owner of multiple surfaces, the revocation/expiration status, the approved consumption after restart, and the actual linkage of the new permission UI WIP should be checked.
- **Modification plan**: Reuse checkpoint, policy snapshot, exact fence and existing Composer gate. Only the original operation is allowed to be consumed at one time; the directory/parameters are modified and then rebind or rejected according to existing rules; approval feedback and "supplementary information required" are projected separately.
- **Acceptance method**: approve/reject/expire/revoke, double-click approval, approval before and after restart, cross-window simultaneous operation and permission ABA changes; when only filling in fields, the original command/owner remains unchanged, the old authorization is not revived, and the side effects can only enter the original allowed path. Reuse existing valid evidence, save new failure history, and do not repeatedly rerun completed cases.

### B04 - Crash Recovery, Persistent Queues and Side Effect Reconciliation

- **Reference Design**: Recovery Read and Lifecycle for C09/C11. Base recovery on durable facts, current ownership, and verifiable execution results.
- **Ling status**: `daemon-recovery-coordinator.ts:45` recovers by durable continuation and paging discovery; `tool-execution/recovery.ts:22` handles legacy tool execution and determines applied/not_applied/unknown through file hashes before and after; SQLite, lease, and Attempt fence are already authoritative.
- **Specific gaps**: These foundations are not blank; the remainder are the original joint acceptance and specific platform boundaries such as T13/H09. Full combined acceptance of the current packaged acceptance is still not inferred from a single checkpoint or green in the report.
- **Modification plan**: Continue the original recovery barriers, claim/lease and idempotent rules; if tool_end has been dropped, it will be settled from the evidence. If there is only tool_start and the effect is unknown, it will be blocked and will not run again automatically. Keep failure records, paging cursors and staged startup, and do not migrate the Codex JSONL dual-write solution.
- **Acceptance method**: Interrupt/restart the window before the tool starts, after the function but the result has not been dropped, after tool_end but the run has not ended, the approval has been approved but not consumed, etc.; check that there are no repeated side effects, no orphan leases, old callbacks are rejected, and the recovery results can be reopened. Isolated workspaces/side-effect counters must be used, and experiments cannot be done with blind replays of real user tasks.

### B05 — Subtask budget, required convergence and parent completion

- **Reference Design**: C10's multi-agent activities and execution results are layered; specific budget/convergence rules follow Ling's existing Harness contract.
- **Ling Current Status**: `delegations/completion-wait.ts:10` Make it clear that the SDK returns only the end of model production, and the parent completes waiting for the descendant to actually stop and the required successful sealed result; registry, budget, permission subset and recovery attribution have been implemented.
- **Specific Gap**: It's not just the "multi-agent UI" that's missing. What needs to be supplemented at present is the joint evidence of multiple requirements, real recovery and physical draining of the original plan; the completion of the sub-agent message cannot be used as an acceptance certificate.
- **Modification scheme**: Reuse existing budget reservation, completion evidence, and parent-child ownership; parent results are only settled by Completion Gate. Unify the interpretation and positioning of pending/failed/unknown in the session, without adding a second scheduler or using memory Promise instead of persistent evidence.
- **Acceptance method**: One of multiple required fails/unknown, optional fails, the child is still running when the parent is canceled, old child callback, insufficient budget and restart recovery; the success of the parent must meet the real required and emptying conditions. Reuse `delegation-completion-wait.test.mjs`, combine it with actual small project records, and retain the original failure cases.

### B06 — Bounded event streams, large output and reconnection

Subsequent status (2026-10-29): The bounded writer has been connected to Run, ordinary session, channel and private chat entrance. Real HTTP slow reading/disconnection regression confirms that the socket will no longer be written after stopping observation, and Run continues to be the only persistent settlement. The full repository SSE entrance audit or the new package reconnection combination acceptance has not yet been completed.

- **Reference Design**: Chunking/ACK for C08 and Snapshot + Incremental Read for C11. Drawing on the fact that traffic is bounded, slow consumers do not hinder execution, and can be rebuilt after disconnection; the protocol is implemented according to Ling's SSE/RPC actual boundaries.
- **Ling current situation**: `shared/sse-stream-writer.ts:4` has limited the number of frames, buffers and items to be sent, and has a congestion timeout; `server/rpc-outbound.ts` also has bounded sending; large content can be moved artifacts, and remote projection has outbox. HTTP drain does not mean that the remote user has received it.
- **Specific Gap**: No need to introduce backpressure from zero was found. It still needs to be checked whether all relevant event entries reuse bounded writers, and whether the snapshot/replay after disconnection covers the latest facts; this round does not claim to have completed the full entry audit.
- **Modification**: Keep bounded writer and persistent replay, fix actual bypass path. Large outputs only pass bounded preview/stats/source ref; non-replayable UI notifications are not used as the sole source of truth. Only add blocks when there is a real need for existing protocols and do not copy the entire Codex IPC.
- **Acceptance method**: Slow reading/stop reading client, oversized single output, continuous events, connection interruption, event duplication and disorder; memory/queue does not grow unbounded, reconnection does not duplicate owning row, no state rollback. Verify that the transport has been written, the persistent result has been committed, and the client has recovered separately, without confusing "delivered" once.

### B07 - Startup, Exit and Operational Diagnostics

- **Reference Design**: C09 life cycle management and diagnosis, K01 local window shell retry/Reload/Restart. Each recovery action should match the actual fault layer.
- **Ling Status**: `daemon-lifecycle.ts` Managed readiness, owned process, startup/shutdown and resource identity; `startup-lifecycle.ts:35` merge concurrency turned on and invalidate old generation on exit. Startup diagnostics are listed as implemented routes, full installation/platform proof is still the responsibility of the original plan.
- **Specific Gap**: It is not a new "diagnostic panel". It is necessary to check whether the interface can distinguish between connection failure, engine not ready, service identity incompatibility and business operation failure; this round has not measured the current cold start time, and does not equate the existence of existing panels with the ability to diagnose all problems.
- **Modification scheme**: Output recovery actions along existing diagnostic objects and life cycles. Reconnection, reloading the page, restarting the own Daemon, and repairing the engine respectively retain the applicable conditions; the unknown identity process will not be stopped. Logs retain run/attempt/time and masked errors without exposing keys or requiring users to understand internal fields.
- **Acceptance method**: First startup, connection failure, port occupation, old generation late callback, quick exit/restart, exit during startup; repeated recovery does not create duplicate processes, and the emptying evidence after exit is accurate. Reuse desktop lifecycle tests and existing diagnostics plans, with real installation behavior in separate columns.

### B08 — Conditional background read merging and concurrent scheduling (supplementary)

- **Reference Design**: R03's `readThread` is only shareable when the scheduler is turned on, does not contain turns, background, source is thread_hydration, coalesce is not explicitly disabled, no separate timeout, and no clientUserMessageId time stamp; durable non-shared threads and background lookup branches of other Hosts have their own conditions. Reconnection invalidates the old hydration generation and clears the cache; collab reload uses two workers instead of unconditional Promise.all for all requests.
- **Ling current situation**: Private chat `use-teammate-private-timeline.ts:83–169` has single owner serial reading, pending merging, 750ms throttling, final state emergency refresh and Host observation epoch verification; ordinary sessions have request/owner fencing and history paging. `packages/api-client/src/client.ts` is a public request entry, but this directed reading does not confirm the "backend metadata only" shared scheduler across consumers. Existing partial merges cannot be written without read scheduling at all; it has not been measured that the frontend is slowed down by prefetching.
- **Specific Gap**: The original 21 items did not separately cover the concurrency upper bound of repeated background reads across consumers, sub-thread reloading, and front and back queuing times. This is a new measurement/optimization candidate and is not a confirmed performance glitch. There is no basis to promote Codex's 2/500 or Ling's private chat 750ms as global constants.
- **Modification plan**: First record the number of requests, concurrency, repetition ratio, queuing and front-end delay according to the actual endpoint/source/Host epoch. Only access small-scale single-flight/bounded queues for proven duplicate and equivalent read-only background metadata; keys must include Daemon identity, workspace, surface/owner, parameters, visibility, and authentication generation. Foreground reads, requests with independent timeout/cancellation/message attribution, history text pages, mutations and SSE are not shared by default; cancellation of a subscriber cannot cancel requests of other owners. Switching workspaces, changing permissions, reconnecting and uninstalling will invalidate the old generation results. The existing observation/publication access control will be used, and the cached results will not be regarded as the execution authority.
- **Acceptance method**: Record the number of front and back requests, peak concurrency, queuing and response distribution under the same construction conditions; the merged metadata is only sent once, and the parameters /owner/epoch are not mixed and can be read again after failure. The foreground can still enter when the background queue is full; canceling a consumer does not affect other consumers; old results cannot be released after reconnection, permission ABA and fast switching; sub-thread reloading is bounded and there is no duplicate owning row. It will be enabled only if the measured improvement is achieved and the original read/restore regression passes. If the conditions are not met, the existing local schedule will be retained.

Subsequent measurement: The isolated synthetic load of real Daemon+SQLite+loopback HTTP has been completed, and the model call is 0. For details, see [Probe and Actual Data](../../packages/daemon/experiments/read-scheduling/README.md). With four backend consumers, the frontend median is 6.11/5.81ms, and only the frontend is 2.86/2.48ms; there is no isolation queue time-consuming, and the real UI duplication requirements have not been measured, so global sharing is not introduced for the time being. It has also been confirmed that private chat GET will create/get threads and flush governance notifications, and cannot be a candidate for pure metadata sharing.

## C. Extension, native capabilities and isolation

### C01 - MCP connection reuse, configuration invalidation and old generation draining

Subsequent status (2026-10-29): Independent connection pool prototype and real SDK stdio/HTTP local measurement has been completed, and the number of connections for ten calls in the same generation has been reduced from ten to one. The prototype is turned off by default; the production broker must still meet the Host/auth/revocation and recovery contract before it can be connected.

- **Reference Design**: K03's dedicated MCP host and reconnection thread, C09's runtime life cycle. Single-flight, connection generation, and in-transit binding are specific solutions for Ling, and there is no claim that these details have been dynamically verified from the Claude package.
- **Ling Current Situation**: `mcp/broker.ts:315`'s general withMcpClient currently creates a new Client, connects, and finally closes after execution; it already has Host operation admission, actual sending review, cancellation, and bounded closing mechanisms.
- **Specific Gap**: The lack of cross-call connection reuse of the universal entrance is a clear structural fact; whether it constitutes a user-perceivable performance problem has not yet been measured in this round. Simply putting the connection into the global Map will destroy the original Host permissions and recovery semantics bound by call.
- **Modification plan**: First record stdio/HTTP startup, handshake, call, authentication, cancellation and shutdown time consuming and number of connections. Create an independent reusable prototype, isolate the workspace/server/valid configuration and credential generation, single-flight connection establishment, configuration change marking, new generation atomic switching, old generation waiting for in-flight calls and then closing; each call still has independent admission, permissions and result verification. Clarify that Daemon exits emptying and idle recycling, and cannot allow shared connections to expand the authorization of a certain Attempt.
- **Acceptance method**: Continuous calls of the same generation can reuse connections within the established keep-alive window; new calls from the old generation will no longer be accepted after changing configurations/credentials/disabling services; concurrent first calls will not re-establish connections; canceling a call will not accidentally kill other owners. Compare latency, memory, failure rate and cleanup cost; only prototypes are counted until the original Host execution proof is met, and production reuse is not enabled.

### C02 - MCP/Provider Expiration Results and Certification Lifecycle

- **Reference Design**: C09 configuration/life cycle division of labor, K03 OAuth/authentication callback clues. Asynchronous results from the old configuration cannot overwrite the new configuration.
- **Ling Current Status**: `mcp/metadata-publication.ts:16` has durable admission, atomic commit and superseded rejection; `providers/check-publication.ts:14` only publishes committed results; `mcp/result-authority.ts:52` verifies server/tools revision with specific activation generation.
- **Specific Gap**: "No Expired Results Protection" can no longer be listed as a current gap. Whether the universal OAuth full status, callback and credential rotation are fully covered is not fully verified in this round; the static appearance of the PKCE field does not prove that the entire process is correct.
- **Modification plan**: Retain the existing request ticket and transaction submission; verify the validity of the current configuration for authentication callbacks, tool directory updates, and new connection generations of C01. Supplement the projection and recovery entry for the authentication status that is not actually covered, and successfully impersonate the tool authorization without transport.
- **Acceptance method**: Request A is slow and A returns after configuring B; results are returned when deleted/disabled; credential rotation, authentication cancellation, repeated callbacks, expiration callbacks and restarts. Status/catalog/events cannot be rolled back. Submitted but live notification fails can still be replayed. Reuse the metadata/provider publication test, and the real authentication is only verified in the dedicated test account/service scope.

### C03 - Native capabilities, IPC sources and credentials

- **Reference Design**: Dedicated native bridge for K01/K02 and capability port for C08. Use limited capability interfaces and clarify sources and scopes; conclusions such as "credentials never enter JS" in the report are not proven premises.
- **Ling Current Status**: Desktop bridge, Host capability, SecretResolver and Keychain paths are available. `main/local-files/ipc.ts:37` repeatedly verifies the window/frame/document source after request entry, asynchronous check and menu action, which is a reusable actual mode.
- **Specific gaps**: This round only checked representative paths, and the security audit of all IPC/credential exports has not been completed. It cannot be called "all safe" or "all lack of verification". Cross-platform availability of native features remains gated by their respective releases.
- **Modification plan**: The new capability is registered according to the existing typed bridge, and the sender, scope, asynchronous post-identity and revocation are checked against the actual high-privilege path. The frontend only holds the necessary capability handle/secret ref; production key resolution is left to the existing Host path. Fix the specific omissions found along the original plan to avoid adding a new native execution entry that bypasses the Daemon.
- **Acceptance method**: The correct window can be called; iframes, other windows, old frames after navigation, and late responses after cancellation are all rejected. Sensitive values do not enter text, snapshots, logs, and exports; there is a clear status when platform capabilities are not supported. Test and fill in the actual missing paths along the existing local-files/desktop bridge.

### C04 - Computer Use, PiP and Permission Status

- **Reference Design**: K02's native computer-use primitives, C08's preview media lifecycle and capability isolation. Specific product interactions require additional real observation.
- **Ling Current Status**: Already have coordinator, typed bridge, PiP, provider permission, lock screen revocation and cleanup/restoration logic. `desktop-computer-use-picture-in-picture-implementation-plan.md` and bundled CUA plan to retain signed/clean-host/macOS/Windows access control; the 10-26 hardening document also has follow-up content such as status, watchdog, error classification, etc. The specific completion level must be checked according to the code.
- **Specific Gap**: It is not a new set of desktop controls. Platform acceptance is to clarify the boundaries to be delivered; writing "to be done" in the hardening document itself cannot prove that the corresponding logic does not exist in the current coordinator. No control or real permissions processes were initiated this round.
- **Modification plan**: Continue the existing settings, coordinator and hardening owner; first check the code/test item by item and then fill in the actual missing status, watchdog, and error mapping. Hide/Close only affects the presentation, Stop waits for Daemon confirmation; old media and input rights cannot be revived after locking/revoking.
- **Acceptance methods**: Authorization denied/granted/revoked, screen lock, display change, target application unresponsive, driver exit, old frames arriving late, turning PiP on and off repeatedly. The simulation frame/input sink can only prove the logic; the evidence of the real TCC, display, auxiliary technology and signed installation package will be completed separately, the original gate will be retained, and the prototype test will not be washed into a release pass.

### C05 - Isolate execution backend and VM prototype

Subsequent status (2026-10-29): Two real Virtualization.framework minimum RAM guest experiments have been completed, covering restricted read and write, product export, normal stop, and actual stop after cancellation. The current production path is still not connected to the VM; network policies, production RPCs, and recovery boundaries are not presumed passable from this prototype.

- **Reference Design**: Centralized management of K02's Virtualization.framework, guest RPC, mounting and network-related symbols, and C12's sandbox policy. Hosting agent/certificate notation does not directly prove that all traffic is audited.
- **Ling Status**: This native execution boundary of `runtime/sandbox/native-process-launch.ts:23` in darwin uses sandbox-exec and restricts paths/networks; it cannot be extrapolated to all runners/platforms. The standard execution paths currently checked do not show a Cowork-style VM backend, and there is no evidence of new live machines for the VM.
- **Specific Gap**: VM-level object isolation is an architectural capability that can be added and requires clear platform support, resource costs, and mount/network/recovery contracts; it is not synonymous with "the existing process sandbox has not been written yet".
- **Modification plan**: First make a minimal execution backend prototype that is independent and closed by default: single task, read-only mounting, explicitly writable output directory, network ban by default, Host RPC, cancel/exit and product export; continue to let the existing Run/Attempt/Broker manage permissions and results. The first prototype does not inject real SSH private keys/user cookies, and does not introduce extensions such as CA/EDR. After completing the evidence, the production access and subsequent functions will be decided.
- **Acceptance method**: The object cannot read the unmounted canary, and out-of-bounds writing fails; only specified output recycling is allowed; network ban and allow list actually take effect; the object and mount are emptied after cancellation/crash, and no old tasks are resurrected. Tests cold boot, memory/disk, and tool compatibility and compares to existing execution backends; saves platform, image/code versions, and limitations, without preset performance improvements.

### C06 — Desktop Shell, First Screen Snapshot and Customized Electron Research

Subsequent status (2026-10-29): The same real macOS QA package reopens the new profile and the same profile for the first time, module→window loaded is 32,026 / 24,134 ms respectively, and resource preparation takes 31,335 / 23,448 ms. Samples overlap with the full set of test loads and do not constitute a controlled performance comparison; first frame, inputable, and RSS are not measured. The stage evidence is shown in the implementation checkpoint. There is no basis for replacing Electron or skipping resource verification.

- **Reference Design**: First-screen bootstrap, theme initialization, shared object increment, and dedicated workers for C08; custom runtime cues for C12. The package structure proves that the technology exists, but does not prove that Ling will necessarily be faster after adopting it.
- **Ling Current Situation**: Shared Web UI + Electron shell + Daemon is already in its current form, and the startup/exit owner already exists; theme persistence, diagnostics, and native workers also have their own implementations/plans. There is no cold start performance trace in this round, nor does it prove that standard Electron is the current bottleneck.
- **Specific Gap**: What can currently be confirmed is the lack of performance evidence for this candidate in this round, and "no customized Chromium" cannot be directly listed as a product defect. Theme flickering, empty sidebar, and main process blocking all need to be truly reproduced before they can be established.
- **Modification plan**: First test the process startup → first frame → first screen data → you can enter each stage and check the existing theme/bootstrap and worker boundaries. Only minimal optimization is performed on measured bottlenecks; synchronized first-screen data is limited to minimal, necessary, and I/O-free content, and synchronized DB/network requests are not moved in. If there are still specific capabilities that cannot be satisfied by standard Electron, then make an isolated underlying prototype and list the long-term upgrade, signature and maintenance costs separately.
- **Acceptance method**: Compare cold/hot start, theme first frame, existing historical first screen and input time on the same machine and under the same build conditions; at the same time, confirm that the main process responds, exits, and macOS/Windows behavior has no regression. The underlying prototype must demonstrate reproducible benefits and upgrade maintainability, and cannot be replaced with a "can compile" decision.

## Execution and Delivery Record Method

Each execution is appended to the original owning plan or the independent evidence file for this item: `ID → exact source/build for this run → changes → verification → result → unfinished items`. This table remains a snapshot comparison and does not carry a new long-term progress account.

1. **New capabilities**: A03 and A06 are first split into small changes according to existing component/storage boundaries; A07 can only be changed when the actual path or remount difference is established.
2. **Ability to close up**: Group A/B will read the existing evidence first and only fill in the uncovered scenes or fix new recurring problems. Neither the document's old status, nor the screenshot title, nor a single status string are sufficient to reopen completed work.
3. **Architecture Candidate**: C01/C05/C06 Measure or prototype first; code existence, prototype passing, production enablement and platform release are recorded separately. There will be no automatic replacement of the execution core, storage authority, user credentials or operating environment due to "borrowing".
4. **UI/Real Execution Evidence**: Record the actual surface, workspace, thread/run/attempt, build and scene, and save screenshots/semantic status/desensitization logs if necessary. Fixtures, real models, historical restarts, and actual platform installations are marked separately and cannot replace each other.
5. **Definition of completion**: It is clear that the specific behavior has been implemented and the corresponding acceptance is met; source code modification, test passing, PR, merge, installation and release are reported separately. This article does not mark any new revisions or new acceptances as complete.

## Entrance to existing authoritative documents

- [Implementation status index](../design/governance/implementation-status.md)
- [Session surface contract](../design/conversation/conversation-surface-contract.md)
- [Conversational Visual Contract](../design/conversation/conversation-codex-parity-visual-spec.md)
- [Reply and File Attribution](../design/conversation/conversation-turn-response-ownership.md)
- [Process Folding](../design/conversation/conversation-turn-process-disclosure.md)
- [P2 session experience plan](../design/governance/five-point-optimization-implementation-plan.md)
- [Evaluation gap closure plan](../design/platform/plans/evaluation-gap-closure-plan.md)
- [Runtime Supervisor](../design/platform/runtime-supervisor.md)
- [Native execution engine plan](../design/integrations/plans/native-execution-engines-implementation-plan.md)
- [Existing competitive product gap route](../design/governance/ux-gap-roadmap.md)
- [Computer Use Reinforcement](../design/governance/ux-gap-roadmap-06-computer-use-hardening.md)
- [PiP platform acceptance](../design/clients/plans/desktop-computer-use-picture-in-picture-implementation-plan.md)
- [Built-in CUA platform acceptance](../design/integrations/plans/cua-driver-bundled-embedded-implementation-plan.md)
