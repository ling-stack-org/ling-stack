# Codex-style Typed Transcript v3.9.1-final: implementation plan

Status: implementation plan; v3.9.1-final component-level detailed design has been locked and implementation is in progress. The historical implementation sequence pass record does not prove the current combined WIP; this round of single root window, pending ordering and effective-attempt changes must be re-examined, and packaged macOS has not yet been accepted. The current completion judgment is uniformly read from §6.2–§6.3, and is not inferred from the historical pass quantity.
Date: 2026-09-01
Design revision: unified viewport and root display model 2026-09-05 (Design first; implementation is promoted by contract gate→packaged acceptance gate)
Design baseline: `origin/main` @ `ebfadd1b` (historical design baseline; this round records the remote SHA, implementation SHA and WIP content fingerprint after fetch, and does not use this line to prove that the latest code has been synchronized)
Canonical design: [Conversation Typed Transcript — Detailed Design](../conversation-typed-transcript-detailed-design.md)
Visual contract: [Conversation Codex-Parity Visual Specification](../conversation-codex-parity-visual-spec.md)
Surface contract: [Conversation Surface Contract](../conversation-surface-contract.md)
Component design: [Conversation Codex-Parity Component Detailed Design](../conversation-codex-parity-component-detailed-design.md)
Execution-entry increment: [Channel Execution Capability Integration Plan](channel-execution-capability-integration-plan.md) (2026-09-06: Included in the plan, not yet implemented)
User-input and sandbox increment: [Joint detailed design and execution sequence](../conversation-user-input-and-sandbox-integration.md) (2026-09-07: User requirements are processed together, the design has been incorporated, and the implementation has not been completed)

The goal is not to rewrite the session, but to project existing durable facts into a simple, traceable, cross-surface
Consistent transcript. The user's current dirty checkout is not modified during implementation.

This plan limits "good-looking" to verifiable engineering constraints: document flow does not contain heavy cards, and facts have clear actions and
Status, details disclosed in place, three sessions and depth-1 sub-Agent use the same renderer fingerprint.
Any visual optimization cannot change item kind, order, lineage, completion, or context semantics.

Achieve hard thresholds: normal, private chat, channel sharing `ConversationTimelineFeed`, unique viewport, root
`ConversationTimeline`, display model and renderer registry. Called once per surface
`mountConversationTimeline`; The sub-Agent is depth-1 rows in the same root window, no additional mount is required.
The channel only adds participant/roster, topic/branch and multi-agent fan-in. old
`ConversationVirtualFeed` is not preserved with outer virtualizers that measure only one Timeline root.

v3.9.1-final only supplements the interface-level component implementation details and does not change the fact authority and storage boundaries of v3.9: SQLite is still durable facts,
batch is still display-only, and `terminalReport` is still the only result of execute turn. The implementer must first
Deliver evidence, projection, renderer, surface, recovery, packaged according to the work package of this article
With six layers of macOS, you cannot start with CSS or a piece of model text on a page.

## Canonical phase naming (unique execution number)

To avoid misunderstandings caused by multiple historical plan numbers, starts and PRs only use the following `contract gate`, `evidence integration`–`packaged acceptance`:

| Unique number | Responsibility | Exit evidence | Alias in historical documents (not new stage) |
| --- | --- | --- | --- |
| `contract gate` | Design, contract, parity fixture and selector are locked; not connected to the business UI | Five authoritative documents are consistent; reply/execute fixture, closed union, fingerprint and selector are all passed | `P0`, `S0`, `R0/R1` |
| `evidence integration` | Host evidence fold: `tool_start/update/end`, revision, terminal fence, invalidation | The same `actionId` converges in place, out-of-order/duplicate/late events have audit | `P1`, `S1`, `R5` |
| `canonical projection` | canonical atomic projector, owner/attempt/context verification, display-only batching | fingerprint, split reason, child lineage and completion isolation; batch can be expanded to restore atomic identity | `P2`, `S2/S3`, `R6` |
| `shared rendering` | shared Timeline registry, Markdown/fact/nested renderer, Host file/diff/artifact viewer, document row geometry | exhaustive registry, single scroll owner, capability issue/redeem, no right bubble | `P3`, `S4`, partial `P1b` |
| `surface migration` | normal/private/channel/topic/branch surface cutover + root-flattened child rows | One mount per surface, one viewport/root virtualizer, no additional child mount; old caller deleted | `P4`, `S5`, `R7` |
| `recovery and completion` | approval, retry, SSE reconnect, daemon restart, fan-in, TerminalReport recovery | atomic evidence conclusion and latest generation convergence | `P5`, `S6`, `R8` |
| `packaged acceptance` | packaged macOS real UI and evidence collection | screenshot/semantic/lineage/log tuple of `simulation=false` | `P6`, `S7` |

If the numbers `P`, `S` or `R` appear later in the article, they are only used to compare old discussions, and no new branches, repeated implementations or changes are allowed.
Dependencies. The implementation order is fixed to `contract gate → evidence integration → canonical projection → shared rendering → surface migration → recovery and completion → packaged acceptance`; pure tests of evidence integration/canonical projection can be parallelized,
The rest are advanced serially in that order.

The current implementation comes from the independent `<historical-recovery-worktree>` (2026-09-06
Restore from the preserved WIP and original HEAD; the original temporary workspace is no longer developed); whether it contains the latest `origin/main`
Must pass fetch/ancestry and build manifest verification this round. host
Checkout and historical experiments The dirty WIP of the worktree is not used as implementation input. Any code submissions must be from this article's
Design gate re-examination, do not treat an unreviewed dirty work tree as a baseline.

## 0. Prerequisites for starting work (contract gate: does not cut production UI)

After the design PR is merged, first build a clean implementation worktree derived from the same `origin/main`/design commit,
Log Node, pnpm, Xcode/macOS target, current test baseline and commit SHA. Existing dirty checkout
Experimental worktrees with history are not used as implementation input; candidate implementations can only be cherry-picked after review by commit.

The only artifacts of `contract gate` are failing tests and bounds lists for contract/type, fixture/selector; modifications allowed
closed union, pure projector contract and testing, but no production surface switching. Current implementation of worktree
Restored from `/private/tmp/ling-typed-transcript-v3-clean` to the above independent directory; first contract, renderer registry and
The surface adapter has been implemented on this baseline; subsequent commits advance by the unique evidence integration through packaged acceptance slice.

The current code review also exposed a breaking contract that must be locked first in the contract gate:
`ConversationItemV1` Without `terminal_report`, the publisher still writes the report as
`assistant_message`, while conversation detail is missing record's `generation` and result Item
identity. v3.7 does not allow guessing the highest report by time or text, so the contract gate must first add a dedicated final-result
Item, `ConversationTerminalReportProjectionDto(report + generation + resultItemId)` and
assistant `presentationRole`. Internal `publishedMessageId` is migrated once to `resultItemId`; no
Keep doublewrite, old renderer or feature flag. See typed transcript design §19 for detailed contract.

| Product | Minimum Content | Pass Conditions |
| --- | --- | --- |
| contract fixture | Six types of surface, success/failure/wait/blocked/retry | All items have anchor/lineage |
| semantic selector | id/kind/status/revision/depth/source ref | registry exhaustive |
| evidence matrix | start/update/end, reconnect, restart, fan-in | clear atomic owner |
| visual snapshot | document/fact/result/nested/approval | No square bubble/repeat summary/Timeline outer scorecard |

The contract gate also writes three layers of naming into the assertion of the fixture: the `snake_case` wire kind of persistence/API passes through once
The contract adapter is mapped to core's `camelCase` projection kind, and then mapped to stable dotted
`rendererKey`. The fixture must record these three columns at the same time; any surface directly treats wire kind as DOM kind,
Or fall back to `agentMessage` with an unknown kind, which should fail at the contract gate instead of waiting for visual regression to find out.

### contract gate: design document lock (completed first in this round)

Before writing business code, lock the terms and boundaries in the five authoritative documents into the same implementation input:

- `TimelineSourceSnapshot` only carries durable records, coverage and revision watermark;
`TimelineSnapshot` only carries typed items that have completed scope/owner/attempt/revision verification,
Is React's only historical input;
- `mountConversationTimeline()` is only responsible for pure rendering and combination, and cannot be sorted, read SQLite, or spliced again.
message/action/approval or create batch;
- Old types such as `ConversationSurfacePolicy`/`ConversationSurfaceView` are explicitly marked as migration inputs,
New codes use `ResolvedConversationSurface` + `ConversationInteractionPolicy`;
- document/fact/nested three levels of visual weight, single scroll owner, state closure and
The owner rule of EnvironmentPopover/Composer/Right Dock/TerminalReport must be able to
Item-by-item verification in semantic selectors and visual fixtures.

**contract gate exit conditions**: The five documents are linked to each other; `TimelineSnapshot` no longer has double definitions; the old wire type only
Appears in sections marked source/migration input and cannot appear in production renderers or JSX compatible;
`node scripts/check-markdown-links.mjs` and
`git diff --check` passed. When the contract gate fails, evidence integration will not be entered, and the old caller will not be deleted.

**contract gate current status (2026-09-03)**: five authoritative documents have been synchronized to v3.9.1-final contract; implementation branch
Already have `terminal_report` closed-union, Host `presentationRole`, `result_item_id` migration,
Atomic publication item, pure projector's highest generation join and `result.terminal` renderer.
The current merged evidence is contracts `50/50`, UI-core `93/93`, API client `51/51`, runner-pi
`25/25`, Web `137/137`, Desktop staging/path `89/89`, all Core and Daemon tests are based on
exit 0 ends; Web lint, TypeScript, production build, Markdown links and `git diff --check`
Also passed. The contract gate of the contract gate has been completed; the following five items have been automatically covered, but they still need to be packaged acceptance packaged
Replay in the client, source code testing cannot be used to replace the real App acceptance:

1. The reply turn ends with the final `agentMessage`;
2. execute turn only generates one `terminalReport`;
3. The report only takes the highest committed generation and binds the final-result item;
4. There is no repetition of final assistant summary after report;
5. The packaged Web DOM selector can read `result.terminal`, report id, generation and lineage.

At the same time, it must be proved that: report publication uses dedicated `conversation_item(kind="terminal_report")`,
Instead of `assistant_message` with TerminalReport Markdown; after execute
`execution_summary` is suppressed by the same turn outcome slot, and `reply_result` of the normal reply is still visible.

These five items and selector smoke have been passed at the automation layer. The source audit of the real surface cutover belongs to surface migration,
Visual, interactive, and recovery proofs in packaged clients belong to packaged acceptance; the two cannot backfill each other.
This implementation does not include a new batch SQLite table, provider session or runtime compatible renderer. implement sequence
source/automated evidence has been completed, packaged acceptance must not be released or claimed to be complete until it is completed.

The contract gate does not introduce the feature flag, nor does it retain the old renderer compatible branch; the test failure first is the expected design gate.

### 0.1 Historical slice evidence and current retest boundaries

The following table records the passing reports of previous slices to avoid duplication of existing infrastructure. Quantities are not current test results;
The source code, windowing and state folding modifications after this round of merger must be re-verified according to §6.2. For packaged acceptance, see §6.3 for case-by-case acceptance:

| Already implemented | Historical evidence (not this round of acceptance) | Still needs to be completed |
| --- | --- | --- |
| closed item union, canonical snapshot, pure projector, `protocolEvent`, `terminalReport` result anchor | contracts/UI-core/Web tests | unique result row verified in packaged App |
| Unified `ConversationTimeline`, renderer registry, mount/fingerprint | Web source audit and `137/137` | packaged normal/private/channel/topic/branch/child visual equivalence |
| shared Timeline CSS/row shell, unified state copy, single feed scroll owner | Web lint, semantic contracts, production build | True long output, folding and narrow window UI acceptance |
| `tool_start/update/end` action identity/revision, terminal fence, live invalidation | Daemon/Core full test | packaged SSE reconnect and daemon restart replay |
| display-only command/exploration batching | UI-core `93/93` | packaged mixed action/batch disclosure acceptance |
| file/diff/artifact capability issue/redeem with dedicated viewer | API/Web/Daemon capability tests | packaged click, tooltip, cross-workspace rejection evidence |

Therefore, the implementation sequence must be "first receive real evidence, then close the surface, and then do packaged macOS acceptance."
You cannot replace the fact that the Host has not yet been connected with a beautiful screenshot, nor can you replace the fact that a surface still has an old caller
Just copy a local renderer.

### 0.2 What already exists

This is not a rewrite from scratch. The current worktree already has reusable fact and projection entries:

| Existing entrance | Content covered | Processing of this plan |
| --- | --- | --- |
| `packages/conversation-ui-core/src/canonical-transcript-projector.ts` | scope, anchor, attempt, owner, terminal evidence, reconnect merge | Continue as the only pure projector, no surface reconstruction |
| `packages/conversation-ui-core/src/typed-transcript-batching.ts` | Reversible display batch of adjacent read/command | `projectDisplayBatches()`, `BatchSplitReason`, boundary diagnosis and `expandDisplayBatch()`; no dropout |
| `apps/web/src/shared/conversation/timeline/*` | typed renderer registry, row, nested child, semantic selectors | Continue as sole renderer; remove route-local caller |
| `packages/daemon` RunEvent/ExecutionAction and TerminalReport | durable action/evidence, fan-in and recovery | Complete live invalidation, latest-generation replay and true restart verification |
| `WorkspaceFileCapabilityRegistry` and source-ref adapter | capability scope, TTL, daemon epoch, realpath verification | connect the callback of three surfaces for secondary verification |

Existing tests have covered the foundation of projector's anchor/attempt/reconnect/batch and web snapshot
full-history/context segment, cross-scope rejection of source-ref, epoch and daemon capability
symlink rejection, and resume publishing of TerminalReport. The follow-up tasks will only supplement these production paths that have not yet been proven.
No additional sessions, batch tables, or second renderer are created.

### 0.3 Delivery boundary of this round

This round only delivers fact projection and unified display of typed transcript, without changing provider session and SQLite
Persistent topology or business approval policy. The contract gate allows you to change the publication anchor of TerminalReport from
`published_message_id` is closed as `result_item_id`; otherwise, no new persistent topology is added. Achieving results must
It allows users to understand "what was said, what was done, and whether it needs to be processed now" in the same timeline:

```text
Host/SQLite facts -> one snapshot -> atomic projector -> optional batch -> one Timeline
                                           │
                                           ├─ document lane (Markdown)
                                           ├─ fact rail (action/status)
                                           └─ nested rail (depth=1 participant)
```

### 0.4 NOT in scope

- provider session/schema, Pi loop, Codex/Claude runtime adapter: they are not transcript
The owner of the projection will not change its life cycle this round;
- Add `session`/`batch`/`activity_summary` SQLite table, or write the summary back
`conversation_items`. The one-time contract migration of contract gate's `result_item_id` belongs to this plan.
However, this does not allow you to override the SQLite topology; existing durable records are still the source of truth;
- Windows client, mobile client and cross-machine synchronization: this round of packaged acceptance is only locked for macOS;
- New workflow engine, approval policy or fan-in protocol: just fix them to read atomic evidence
boundaries without changing business rules;
- Pixel-level screenshots are forced to run in every CI job: semantic fingerprint, real packaged macOS
evidence is the release gate, and pixel snapshots belong to the subsequent testing infrastructure strategy;
- Unretroactive "old client compatible" renderer: project still in development, old lines via strict adapter
Read, if lineage is missing, blocked diagnostic will be displayed directly.

These exclusions limit this round to the four necessary layers of "Fact Access → Unified Projection → Unified UI → macOS Verifiable".
Avoid mixing provider session or storage topology rewrites into session visual modifications.

### 0.5 This design is closed (Codex-parity v3.7)

To take the guesswork out of implementations, this round treats the following visual and semantic decisions as locked input:

1. The historical input of `ConversationTimeline` has only one immutable `TimelineSnapshot`; `policy` and
`callbacks` only controls/Host dependency, message, action, approval must not be split into multiple lists, nor
Allow surface to re-stitch history in JSX.
2. `userMessage`, `agentMessage`, `reasoning` and `plan` remain document/structured-document
Reading order; keep the text internally aligned to the left, the avatar of the user message is on the right side of the text, the message track is on the right, and the Agent
The avatar and narrative/fact tracks are on the left, no longer the square bubble that is typical of normal conversations. `plan` uses standalone
`document.plan` renderer, but does not have command completion semantics.
3. command/file/tool/approval/protocol is the same set of fact row: `icon + verb + text status + a
 disclosure`。状态词只使用 `Queued/Working/Waiting/Waiting for approval/Succeeded/
Failed/Cancelled/Blocked`; Approval is solely controlled by the Composer/approval gate.
4. The output only displays bounded tail; beyond the first screen, use `Show more` or trusted artifact of the same row.
Does not create a second vertical scroll container. The only scroll owner is surface's
`ConversationFeedViewport`; `ConversationTimeline` and its children are ordinary document streams.
5. `EnvironmentPopover`, Composer, right dock, TerminalReport only do ambient/control/
preview/final owner, Timeline copy, output or summary cannot be copied.

To implement deviations, the canonical/visual design must be modified first, and then the code and fixtures must be modified; it must not be used on a certain surface
These rules can be bypassed via additional CSS or the old WorkCell caller.

### 0.6 Implement startup package (after design PR merge)

The implementation starts with a reproducible input packet, rather than starting with a page's JSX:

```text
contract gate design/fixture lock
  -> evidence integration evidence fold
  -> canonical projection atomic projection + display batching
  -> shared rendering shared Timeline + Host viewers
  -> surface migration surface cutover
  -> recovery and completion recovery/fan-in
  -> packaged macOS evidence
```

The starter package must have the following fixed:

1. Commit SHA, Node/pnpm version, macOS target and baseline test results for `origin/main`;
2. One contains paragraph/list/code/path, command, file/diff, tool, approved, nested
Agent, retry, partial fan-in and blocked canonical fixtures;
3. The same fixture is in normal/private/channel/topic/branch/child
`itemKinds/order/rendererKeys/disclosureCount` expected;
4. `actionId/runId/attemptId/participantId/workflowStepId/sourceRefs` for each fact line,
and `diagnostic` which must be obtained when evidence is missing;
5. packaged macOS evidence directory and masking rules. Browser mocks can only be used as debugging input and cannot replace the real thing.
Client acceptance.

The design PR does not delete the old caller before merging; evidence integration–shared rendering completes the parity fixture before entering the surface cutover.
Packaged acceptance is only allowed to be executed after the recovery/fan-in of recovery and completion has passed. In this way, each stage can be rolled back independently, and the "visual
"Made simpler" and "The source of truth is connected" are mixed into a non-locatable change.

### 0.7 Codex parity starts handover (new in this round)

From this section onwards, R5–R8 are only used as aliases for historical discussions, and engineering implementations only use `contract gate → evidence integration → canonical projection → shared rendering → surface migration →
recovery and completion → packaged acceptance`. The corresponding relationship is fixed as follows:

| Historical statement | Current stage | Delivery target |
| --- | --- | --- |
| R5 | evidence integration | Host `tool_start/update/end` folding, stabilization action identity, live invalidation |
| R6 | canonical projection | atomic projection, owner/attempt/context verification, reversible command/exploration batch |
| R7 | shared rendering and surface migration | Codex-style renderer registry, unified row grammar, normal/private/channel/topic/branch/child single mount |
| R8 | recovery and completion plus packaged acceptance | recovery, approval, fan-in, TerminalReport and packaged macOS real experiment acceptance |

Implementing slicing is not to rewrite the provider session or create a new set of session storage, but to reuse existing durable records:

```text
RunEvent/ExecutionAction/Approval/Artifact
  -> EvidenceFold
  -> CanonicalTranscriptProjector
  -> optional display batching
  -> ConversationTimeline renderer registry
```

#### 0.7.1 Design to the minimum boundary of code

| Module | Only responsible | Explicitly not responsible |
| --- | --- | --- |
| `packages/contracts` | closed item union, wire→projection mapping, lineage/source refs | React JSX, state copy inference |
| `packages/daemon` | durable evidence, revision, terminal fence, invalidation, capability | UI sorting, batch, summary copywriting |
| `packages/conversation-ui-core` | Pure projector, attempt/owner/context, display batch, fingerprint | SQLite, network, fan-in side effects |
| `apps/web/src/shared/conversation/timeline` | exhaustive renderer, Markdown/code/path, fact/result/nested row | raw SSE, DB, completion judgment |
| `apps/web/src/features/*` | scope/policy/chrome, one mount, typed callbacks | route-local renderer, second scroll area, second summary |
| `apps/desktop` | packaged shell, daemon lifecycle, real macOS smoke | mock screenshot pretending to be accepted |

#### 0.7.2 PR shape and exit conditions

1. **PR-contract gate `docs(transcript): lock codex-parity contract`**: Update the design documents and parity of this group
fixture; confirm child uses parent Thread + participant span, remove all legacy renderer/fallback
Entrance description. The exit conditions are docs link, `git diff --check`, fixture/selector passed.
2. **PR: evidence integration `feat(transcript): fold host evidence`**: implement `actionId + revision + terminal
fence` and live invalidation; duplicate/out-of-order/late events go into audit. The exit condition is the same action only
An atomic row, reconnect/restart fingerprint remains unchanged.
3. **PR: canonical projection `feat(transcript): project atomic items and batches`**: Complete scope/owner/attempt/
context, TerminalReport join and reversible batch. The exit condition is to expand the batch and restore exact child ids,
completion/fan-in read-only atomic.
4. **PR: shared rendering `refactor(web): use Codex-style shared renderers`**: implement document/fact/result/
nested/batch/diagnostic renderer, Markdown/code/path, trusted ref, single scroll owner.
The exit condition is that the semantic fingerprint is stable, there is no right bubble, and there is no second vertical scroll area.
5. **PR: surface migration `refactor(web): cut over all conversation surfaces`**: normal/private/channel/
topic/branch calls `mountConversationTimeline` once for each viewport; Topic/Branch faxes the real child
Thread, Agent child enters the root display rows with parent Thread + participant span. The exit condition is
`timelineOwnerCount=1`, `syntheticThreadCount=0`, all old production callers are deleted.
6. **PR: recovery and completion `test(transcript): prove recovery and fan-in`**: approval, retry, SSE reconnect,
daemon restart, partial/complete fan-in, TerminalReport generation/supersession. quit
The condition is that ready/plan/batch count cannot be settled in advance, and there is lack of evidence to clearly indicate waiting/blocked.
7. **PR-packaged acceptance `test(desktop): record packaged macOS evidence`**: Real packaged App execution N/P/C/
A/R/F/E cases, save screenshot, semantic-state, lineage, redacted logs. The exit condition is
Each case `simulation=false` and build/thread/run/attempt can be chained back.

PR-contract gate is merged first; pure testing of evidence integration/canonical projection can be divided into lanes, and shared rendering must be serialized because the registry, callback and
surface adapter. Failures at any stage are fixed at that stage, without crossing the gate with CSS, screenshots or compatibility layers.

## 1. Success criteria

```text
durable facts -> evidence fold -> pure projector -> atomic timeline -> shared renderer
```

After completion, normal, private chat, channel root/topic/branch and depth-1 sub-Agent:

- Use an item union, a projector, a renderer registry, and a scroll owner;
- Markdown keeps the document structure, command/file/tool/approval is a small fact line;
- `tool_update` is updated in place, and the same action id is not repeated;
- retry, SSE reconnect, daemon restart, and fan-in are still driven by atomic evidence;
- Batch is reversible and does not fall into SQLite;
- No old WorkCell/message-bubble production caller, no second summary owner;
- The packaged macOS real client has screenshots, semantic state, lineage and masked log evidence.

## 2. Branch and Baseline Discipline

```bash
git fetch origin --prune
git show-ref --verify refs/remotes/origin/main
git worktree add /private/tmp/ling-typed-transcript-v3-clean \
  - b codex/typed-transcript-v3-implementation origin/main
```

Implement branch's first commit record `origin/main` SHA, Node/pnpm, macOS target and test baseline.
The existing dirty checkout does not reset, clean, or batch stage. Design commits are separated from code commits.

If you want to bring in a candidate implementation later, you can only explicitly cherry-pick the reviewed commit and record whether it has changed.
evidence contract; it is prohibited to copy the entire dirty work tree of another work tree.

## 3. Module boundaries

| Floors | Entrance | Responsibilities | Prohibitions |
| --- | --- | --- | --- |
| contracts | `packages/contracts/src/*` | item union, lineage, source refs, revision | React temporary fields |
| daemon | `packages/daemon/src/features/runs/*` | start/update/end fold, snapshot/delta, terminal evidence | Use copywriting to supplement facts |
| core | `packages/conversation-ui-core/src/*` | pure projection, ordering, batch, policy | I/O, completion, SQLite |
| shared UI | `apps/web/src/shared/conversation/timeline/*` | registry, row, Markdown/code/path, a11y | raw SSE, DB, approval decision |
| surfaces | `apps/web/src/features/*` | scope, policy, Host callbacks, Composer wiring | route-local renderer |
| desktop | `apps/desktop/*` | packaged shell, daemon lifecycle, trusted Host action | mock-only acceptance |

The production call chain is fixed as:

```text
Host snapshot/SSE
  -> daemon merge + evidence fold
  -> core projector（pure）
  -> optional display batching
  -> ConversationTimeline
  -> surface policy/chrome + Host callbacks
```

### 3.1 Access points for existing code

Prioritize reusing existing sources of truth and do not create a new session or action store on the web side:

| Existing capabilities | Access methods | Migration completion conditions |
| --- | --- | --- |
| `ConversationItem` / channel item page | `ConversationSnapshotAdapter` converted to canonical position/source ref | The old message list no longer determines the sorting |
| `RunEvent` / `ExecutionAction` | daemon evidence fold, merge according to `actionId + revision` | start/update/end only generates one action row |
| TerminalReport / fan-in | Continue to read atomic evidence by daemon | batch/visible row does not participate in completion |
| Approval / Artifact / diff | typed source ref + unique owner callback | Composer/dialog does not copy results |
| existing surface feed | only scope/policy/chrome adapter | normal/private/channel no route-local renderer |

The implementer must first write the boundary of "input → projector → renderer → callback" next to each adapter.
Change the code again. If the existing fields cannot meet the strict envelope, the new contract adapter or diagnosis will be added.
Guess values cannot be filled in the projector.

### 3.2 Implement file map

The first round of implementation searches for entries in the following order to avoid re-piling logic in large surface files:

1. `packages/conversation-ui-core/src/`: item union, pure projector, sorting, batch,
fingerprints and fixtures;
2. `packages/daemon/src/features/runs/`: evidence envelope, fold, revision, terminal
fence, snapshot/replay and invalidation;
3. `apps/web/src/shared/conversation/timeline/`: registry, document lane, fact row,
 batch disclosure, nested depth, semantic attributes;
4. `apps/web/src/shared/conversation/`: trusted file/diff adapter and source refs;
5. `apps/web/src/features/workspace/NormalConversationFeed.tsx`,
 `apps/web/src/features/teammates/TeammatePrivateChatFeed.tsx`,
`apps/web/src/features/workspace/ChannelMessageRenderers.tsx`: Only surface adapter is retained;
6. `apps/desktop/`: packaged shell, daemon lifecycle, Host callback and real evidence collection.

If any file also bears projection, renderer, approval or scroll ownership, first remove the boundaries and then
Keep changing; don't stuff old WorkCell logic back into the shared timeline for "temporary compatibility".

## 4. Dependency order and delivery gate

```text
contract gate design/fixture lock
  -> evidence integration evidence fold
  -> canonical projection atomic projection + display batching
  -> shared rendering shared Timeline + Host viewers
  -> surface migration surface cutover
  -> recovery and completion recovery + fan-in
  -> packaged macOS
  -> ship gate
```

Each stage must meet the three-piece set of "code, semantic testing, and visual/recovery evidence" before entering the next stage. unit
If the test passes but the semantic fingerprint is inconsistent, or the screenshot is beautiful but the lineage is missing, it is considered a stage failure.

The old `S0/S1/...` section of this section is an implementation description split according to responsibilities, not the second set of stage numbers; when executing, use this page
The `contract gate → evidence integration → packaged acceptance` at the top prevails.

### contract gate (historical alias S0/R1): contract and fixture frozen

**accomplish**

- Establish `ConversationTimelineItem` closed union (including `terminalReport`), strict operation
envelope, source refs, `TimelinePosition`, revision and semantic selectors;
- Extend canonical `ConversationItemV1`: add `terminal_report` payload and assistant
`presentationRole=narration|reply_result|execution_summary`; conversation detail use
`ConversationTerminalReportProjectionDto` Explicitly pass generation/resultItemId;
- Prepare the same canonical fixture for normal/private/channel/topic/branch/child;
- Check existing `ConversationItem`, `RunEvent`, `ExecutionAction`, `Approval`, `Artifact`,
`ParticipantSpan`, the real fields of TerminalReport; non-existing fields are filled in contract adapter first.

**Exit conditions**

contract/typecheck green; fixture contains action/run/attempt/participant/workflow/source anchor,
Failure to relax the projector's test with missing fields; report/result Item missing join, generation conflict or
Only blocked diagnostic is generated when the evidence fingerprint is inconsistent.

**Unify fixture shape** (all surfaces only replace scope/chrome):

```text
userMessage → plan(2 steps)
           → agentMessage(narration)
           → exploration ×3  → commandExecution(start/update/end)
           → fileChange(+diff) → subAgentActivity(depth=1)
           → terminalReport(sourceRefs，execute turn only)
```

Fixture also provides: success, failure, cancellation, approval waiting, missing evidence, retry supersession, out of order
delta, repeat end, cross participant boundary. Each item has `actionId/runId/attemptId/
participantId/workflowStepId/sourceRefs`；无 action 的叙述 item 仍保留 `sourceRefs` to
Its `conversation_item` anchor.

### evidence integration (historical alias S1/R5): evidence fold and live invalidation

**accomplish**

1. `tool_start/update/end` is merged into an action and a DOM identity;
2. output tail bounded + redacted, revision uses monotonic number;
3. The first durable end is the terminal fence; late events retain the diagnostic/source ref;
4. Each accepted revision triggers live invalidation and rejects stale/equal-conflict;
5. daemon restart/SSE replay can rebuild the same action state.
6. A one-time SQLite migration will lineage the old TerminalReport assistant publication
Convert it to a dedicated result item, and close the `publishedMessageId` contract to `resultItemId`; after migration
Runtime double reads are not preserved.

**Implementation details**: eventId is deduplicated first, entityId+revision is then merged, and only audit is written after terminal fence;
The accepted revision of `tool_update` must trigger the same `data-conversation-timeline-id`
invalidation, prohibiting "appearing to have output" by appending message.

**test**

fold replay, duplicate end, late update, terminal immutability, redaction, SQLite lineage
round-trip, SSE delta merge, invalidation count.

**The implementation order is fixed as**: drop durable event first, then fold, then invalidation, and then project UI. Forbidden first
Render `tool_start` text, and later use `tool_end` to insert another line; `tool_update` must hit the same
`data-conversation-timeline-id`, only append audit diagnostic after terminal fence.

### canonical projection (historical alias S2/R6): canonical projector and reversible batching

**accomplish**

- Sort by `ConversationItem.sequence + partIndex`, not by time or SSE arrival;
- Verify scope, conversation-item anchor, owner, attempt supersession, revision conflict;
- Missing lineage/anchor generates blocked diagnostic, and does not guess the default value;
- The child span is placed after the parent anchor, and only depth 1 is allowed;
- Bind the TerminalReport with the highest committed generation to the final-result of the same thread/turn
`conversation_item`; fail closed when anchor is missing; execute turn to suppress duplication after projecting report final
assistant summary, reply turn does not generate report;
- Press `terminal_report.payload.reportId/generation/evidenceFingerprint` with
`ConversationTerminalReportProjectionDto` does a strict join; it must not be based on report time, array order,
Markdown or adjacent message selection results;
- `contextSegmentId` only from the submitted `TurnContextAssignment` and its ContextSnapshot/
ContextSummary lineage derived;
- `batchCanonicalTranscriptItems()` is called only once after atomic projection is complete;
- command/exploration batch retains child ids, lineage, source refs, and never enters completion.

**test**

Out-of-order delta convergence, retry/latest attempt, cross-thread, owner conflict, missing anchor, context
segment, each hard boundary, batch expansion exact recovery, fan-in partial evidence, and
TerminalReport latest-generation, missing-final-anchor, reply-vs-execute and duplicate summary
inhibition.

**projection pseudocode**:

```text
items = snapshot.items
  .filter(scope == resolvedSurface.threadId)
  .flatMap(projectConversationItem)
  .flatMap(projectRunEvidence)
  .sort(sequence, partIndex, stableId)
atomic = resolveOwnerAndAttempt(items)
visible = batchCanonicalTranscriptItems(atomic)
```

`visible` is only used for drawing; TerminalReport, fan-in, and retry continue to read `atomic`. any batch
Both wrappers must carry child ids and lineage so that the exact order can be restored after disclosure.

Historical diagnosis of missing canonical anchor cannot be inserted at the end of the new Turn according to the latest watermark. adapter is only available from
Authenticated Run → Unique TurnRun → Same as owner/workspace/thread's Turn.sourceItemId → Visible
User message relationship output `diagnosticId → afterItemId` displays positioning information; this relationship does not prove canonical
Item exists. Share `buildSurfaceTimelineSnapshot` Unify application positioning before batching, only move
diagnostic, retains the relative order of all item objects, sequences, sourceRefs, blocked status and non-diagnostic items.
Missing, ambiguous, conflicting, duplicate endpoints or non-user targets are kept in place; surfaces are prohibited from being reordered or hidden by themselves
Diagnosing or forging canonical anchors for typography. normal/private/channel use the same pure projection contract.

### shared rendering (historical alias S3/R7): shared timeline and renderer registry

**accomplish**

- `ConversationTimeline` uses exhaustive registry; messages go to document lane, facts go
`TimelineFactRow`, the execute result goes to `terminalReport` result row; the user avatar is on the right, the Agent is on the left, the text is all left-aligned, and plan is a low-weight structured-document
`document.plan` row does not bear execution completion semantics;
- The status labels of `TimelineFactRow` must be unified into a design closed set; the old `Pending`, `Completed`,
`Done` and other raw copies cannot be directly transparently transmitted. `Waiting` is reserved for non-approval waiting. Approval waiting must be displayed.
`Waiting for approval`, both generated by shared status mapper;
- Channel decision, handoff, summary, workflow/task/run life cycle and state-transition are first converted to
`protocolEvent`, and then enter the same `TimelineFactRow`. They are traceable protocol facts and do not carry execution
completion semantics; old action buttons must not be injected by renderer callback, and control remains in
Composer/approval gate, Timeline only provides status, details and focus.
- Markdown AST retains the paragraph /list/fence/link/path; command output uses pre-wrap and bounded
tail, do not add a second vertical scroll owner;
- file/path basename-first, trusted ref granted by Host before click;
- `tool_update` reuses stable DOM id; active row and batch disclosure do not cover each other;
- `subAgentActivity` calls the same registry (depth=1) and adds participant label + rail;
- `subAgentActivity` group uses a stable disclosure: real-time active/attention is expanded by default.
History safe-completed can be collapsed by default; revision does not cover the user's manual state, and no scrolling area is created in the group;
- approval is only owned by Composer/dialog gate; EnvironmentPopover only displays active ambient state;
- Delete production WorkCell/message-bubble activity caller and test migration to semantic selector.

**test**

registry exhaustiveness, paragraph/list/code/path, row states, canonical status copy,
keyboard disclosure, reduced motion, dark/light geometry, normal/private/channel parity,
nested narration, no duplicate summary/action/TerminalReport; model random path and Host trusted file/diff ref
Must be verified as "copyable but not navigable" and "navigable but twice verified" respectively.

**renderer acceptance**: registry to closed union exhaustive; same fixture in normal/private/
channel/topic/branch/child produces the same `rendererKeys`, kind, status text, disclosure count;
Only shell title, roster, participant rail and policy hints are allowed to be different.
`ConversationFeedViewport` is the only scroll owner; `ConversationTimeline` and nested depth=1
New vertical `overflow:auto|scroll` must not be created.

**Codex style review gate**: document lane must not have a fact-row frame; fact row must have a first screen
icon + action + basename/real command, non-success status is clear; success history converges by default;
active/failed/approval only expands one layer; the same action cannot
Appears simultaneously in message, WorkCell, result row and Composer; execute turn must not be in
The final assistant summary is repeated after `terminalReport`.

**v3.7 combination gate**: The input of `mountConversationTimeline` can only be resolved surface (scope +
policy + chrome), canonical snapshot and Host callbacks; the output can only be a Timeline and a
fingerprint.
The adapter of normal/private/channel/topic/branch/child must not export renderer, sorting function,
batch function or second scroll owner. nested depth=1 must call the same registry, depth=2
Only `diagnostic(nested_depth_exceeded)` can be generated.

**Implement acceptance sequence**: first let the three surfaces use the same mount/fingerprint, and then delete route-local
old renderer. You cannot delete the UI first and then rely on screenshots to guess whether the item order is still maintained; each cutover must be done at the same time
Preserve semantic-state and lineage fixtures to ensure visual simplification does not reduce fact traceability.

#### shared rendering acceptance: default fact rows and unique display rules for details (refined in this acceptance)

This is an acceptance refinement of a confirmed UI rule that does not add a new design version or change the fact state or execution semantics:

1. The default fact line has only one line, `icon + 动作 + 文件 basename / 真实命令 + optional disclosure`.
The full path is displayed through the hover/focus tooltip; whether it can be clicked is still determined by the Host trusted ref.
2. Success is expressed by the completion state of the action, without additional repetitions of `Succeeded/已完成`, `exit 0` or time consumption. status remains at
typed model and accessibility semantics; other state enumerations and diagrams in this article do not require another success label to be displayed.
3. The exit code and elapsed time only appear once each in the expanded details, and do not appear in the summary, title, and details at the same time.
4. Expands only add real output, errors, diffs, or unshown evidence fields; do not copy titles, action summaries, or identical
output. Do not fill in details with a summary because the tool has no additional results; do not provide an empty disclosure when there is no new content.
5. Failure, timeout, cancel and approval must be shown explicitly, cannot be hidden for "brevity", and cannot be merged
to the successful batch. The state of execution must also be identifiable.
6. normal, private, channel and child use the same renderer, batch/disclosure rules.
The child only adds the participant identifier and depth=1 indentation, and does not maintain its own tool UI or scroll container.
7. The narrative of the same message is interleaved according to real events, but attachments, generated media, errors and full-text copy/feedback are only represented by the last
A narrative paragraph carries. The display owner does not modify the canonical identity, nor does it cross run/attempt/participant
Sharing; user messages retain their original editing capabilities. The copy action clearly corresponds to the entire message and cannot be repeated for each paragraph.
8. The avatar of the document user row is located on the right side of the text, and is in the same grid row as the text; the user message track is on the right,
Keep the text internally aligned to the left. The Agent avatar is placed to the left of the text, in the same direction as the narrative and fact lines.
Copy/edit the action line after the exclusive body text. The DOM order must not allow the avatar to be automatically arranged into the action row, resulting in a seemingly
Display of "empty messages". Reusable components must not be misunderstood to mean that both users and agents adopt the left avatar. Variant with separate author column
Keep the author/text/action lines; when there is no avatar in a normal session, no empty avatar column is allowed. Shared styles and three surfaces
Wide/narrow screen geometry regression jointly guarantees this rule without adding channel-specific renderers.

Both component testing and packaged macOS acceptance check: folding line, full path tooltip, no duplication of success status
Metadata; after expansion, exit/time consumption is once each, and there is no duplication of title, summary, and output. Three surface and child
Use the same fixture to verify the same renderer behavior.

### surface migration (historical alias S4/R7): surface cutover

All surfaces only retain adapter:

```text
normal      -> scope + model policy
private     -> scope + single participant policy
channel     -> scope + roster/topic/branch policy
child       -> parent anchor + depth=1 policy
```

The adapter is not allowed to branch by kind; `ConversationTimeline` only accepts the parsed canonical snapshot.
No reservations allowed
Summary below the old workflow skeleton, second portrait activity panel, or Composer.

#### surface migration private chat agent boundary (implementation constraints of confirmed behavior)

- Private chats only include the user and the selected teammate. Sharing UI does not represent sharing participants or scheduling permissions; multi-Agent collaboration
Only belongs to the channel. If the names of other Agents are ordinary text that the user actively pastes, they will not obtain participant status.
- API, context builder, narrative/media/transcript and front-end adapter must be checked
`teammateId + directThreadId + canonical private LingThread`. Run must also be the same as owner/thread,
There is no channel/workflow, and there is a consistent owning Turn/Run link; the linked ID itself is not authorization.
- The idempotent early return of the existing reply is verified first by owner/lane/author; the history helper must not re-mark heterogeneous messages.
is the current Agent. Linked task/workflow content is not read when there is no provable private chat ownership.
- Feed filters owner before constructing body, message action, attachment and activeRun; when explicit runId does not match,
Same-turn is prohibited. After switching teammate, old snapshots and late responses must not be published.
- Private chats do not publish other Agents' facts, source quotes, or collaboration buttons. Collaboration/sub-Agent/channel of current owner
Protocol entries can only produce generic scope-blocked diagnostics with no external target and operable sourceRefs; success cannot be faked.
- The Host must restrict the private chat delegation capability and cannot just change the prompt or hide the UI. Register capability according to actual
Determine and execute at dispatch/hydration boundaries, no guessing by tool name, and no normal read/bash/MCP disabled.
When the external runner cannot prove compliance, it must be truthfully listed as not accepted, and the single-agent guarantee shall not be claimed to have been completed.
- Users who explicitly "convert to tasks" can still create channel tasks assigned to the current teammate, which cannot be combined with automatic cross-Agent
Transfers are lumped together. UI components are still reused, and it is prohibited to add renderer, a private chat exclusive tool.

Minimal regression: foreign author/owner/lane, same turn but different run, linked channel/foreign run, old response
Idempotent early return, owner collaboration entries, late SSE/GET, legal owner narration/tools do not return; replace with true
Private chat request confirmation is not dispatched across agents. P series acceptance will not be closed until all this boundary is passed.

#### The surface migration channel startup narrative must read the real state

The proposal being accepted, the workflow being created, and the run being started are three different things. pending only expresses that it is being checked
Execution conditions; the fixed Starting now must not be left when orchestration returns blocked/approval/idle. Verifiable
startedSteps/runId only proves that the dispatch is accepted; running + startedAt of persistent Run is also required to indicate that it has been started.
Run may cancel, fail, or wait for approval during dispatch await of other participants; current persistent state takes precedence over
started envelope, terminal/approval Run must not be written as queued or started. Multiplayer mixed statuses are listed separately,
A partial launch must not claim that all required participants have been launched; completion of a single run does not mean the workflow/fan-in is successful.
This rule does not change final facts, permissions, or fan-in; faulty action plans must still be fixed independently and cannot be renamed later.
Original C01 completed. The test must cover pending, blocked normal return, exception throwing, approval, idle, partial and full startup.

Old renderer compatibility paths are not retained during development:

1. First migrate the old caller to semantic selectors and canonical item fixture;
2. Remove the old WorkCell/message-bubble activity renderer and its production imports;
3. Old SQLite lines are still readable, but lines missing strict lineage only show `diagnostic(blocked)`;
4. The same PR must not "fix" the tests by restoring the old class/selector, the tests must be migrated to a typed contract.

### recovery and completion (historical alias S5/R8): recovery and fan-in

Verify in order:

1. retry: failed attempt → successful attempt, the old completion does not pollute the main lane;
2. approval: pending/allow/deny/expired, only one control owner;
3. failure/cancel/blocked: The fact row displays the next step and cannot be hidden by batch;
4. SSE reconnect: active action continues in the same row;
5. daemon restart: restore the same fingerprint from SQLite;
6. fan-in: settle after all required participant evidence or structured blocked;
7. Packaged macOS does not belong to recovery and completion; you must wait for recovery/fan-in to pass before entering packaged acceptance.

TerminalReport commit, private result Item, supersession link and invalidation must be in one
Submitted in a publication transaction. Any failure in the process will be rolled back as a whole; report committed cannot appear
But the Timeline has no results, or the result Item is visible but the report is still a draft.

Recovery tests must inject process and transport failures while the action is still running:

```text
running action
  ├─ SSE disconnect ──> reconnect replay ──> same actionId/revision/row
  ├─ daemon restart ─> SQLite fold      ──> same fingerprint; old capability blocked
  └─ late end after terminal fence ───────> audit only; no second result
```

Known regression guardrails: channel reconnect has to wait for durable terminal projection and cannot use early request count
or fixed sleep inference cursor; TerminalReport recovery only replays the highest committed per source
generation, historical revision cannot be republished into multiple results; old revision must be stopped after approval deny
runner, cannot continue writing post-terminal events. The above three items must have daemon integration test and at least
A packaged smoke case to prevent unit tests from hiding process life issues.

### packaged acceptance (historical alias S7/P6): packaged macOS

The real client must execute commands, files, codes, nested Agents, environment pop-ups and recovery cases, and keep them intact
evidence tuple. packaged acceptance no longer adds transcript renderer or source of fact, only verifies the implementation sequence in packaged
Real closed loops in the shell.

**Real UI evidence gate**: Each case must save screenshot, semantic-state, lineage and
Desensitized logs; when there are only mock/API screenshots, the status is marked as `simulation`, and packaged acceptance cannot be claimed.
SSE reconnect and daemon restart must be executed when the action is still running, and the action will be compared after recovery.
fingerprint, terminal fence and scroll owner instead of just looking at the final text.

## 4.1 Slicing by implementation of PR

| PR/Submit (stage only) | Content | Does not contain |
| --- | --- | --- |
| contract gate docs/fixture | Five authoritative designs, source/canonical snapshot layering, fixture shape, selector contract | Business code |
| evidence integration evidence | envelope, fold, revision, restart/replay | renderer/layout |
| canonical projection | canonical projector, attempt/owner, batch | React/CSS |
| shared rendering timeline | registry, Markdown/code/path, fact row, nested, Host viewer | route cleanup |
| surface migration surfaces | normal/private/channel/topic/branch/child adapter cutover, delete old caller | new fact model |
| recovery and completion recovery | SSE, daemon restart, retry, approval, fan-in | visual reconstruction |
| packaged acceptance packaged QA | macOS package, real cases, evidence tuple | mock-only conclusion |

Each PR introduces only one ownership change, and lists old callers, deletions, and rollback boundaries in the PR description.
`P0–P6` in the old discussion is only used as a historical alias for the above-mentioned only stage, and new branch names or test names are no longer written.

## 4.2 Construction start list (closed loop based on documents and acceptance)

The following is the exact sequence of execution continuing from the current `codex/typed-transcript-v3-implementation` baseline. Every item is required
Submit implementation, single test and semantic evidence at the same time; you cannot do visuals first and then use screenshots to guess whether the facts are correct.

| Stage | Primary file/module | Specific work | Exit conditions |
| --- | --- | --- | --- |
| evidence integration evidence | `packages/contracts/src/conversation-continuity.ts`, `packages/core/src/terminal-report-types.ts`, TerminalReport SQLite migration, `packages/daemon/src/features/runs/execution-actions.ts`, `execution-action-command-evidence.ts`, `execution-action-invalidation.ts`, `unified-exec.ts` | Add dedicated `terminal_report` Item/resultItemId; one-time migration of old publications; folded `tool_start/update/end`; fixed `actionId + revision + terminalFence`; bounded stdout/stderr; accepted update invalidation | contract/migration round-trip, replay, repeated end, late update, equal revision conflict all green; the same action/result has only one stable id; no runtime double read |
Canonical projection `terminalReport` and suppress `execution_summary`; display-only batch; missing lineage/anchor fail closed | out-of-order, retry, reply/execute, report generation/anchor/fingerprint, cross-agent/run/attempt, non-contiguous and consequential boundaries all covered; batch expansion exact recovery |
| shared rendering capability/viewer | daemon workspace-file action and `apps/web/src/shared/conversation/timeline/source-ref.ts` | Issue short-term opaque capability; bind workspace/thread/run/action/participant; callback the first two realpath/permission verifications; daemon epoch invalidation; prohibit lineage from filling in according to path `hostTarget` | Cross workspace, symlink, expiration, restart old token all blocked; legal file/diff can be opened, but the model path can still only be copied |
| shared rendering renderer | `apps/web/src/shared/conversation/timeline/*`, `packages/conversation-ui-react/src/styles/blocks/message-frame.css` | Markdown AST, command/output, file/diff, tool, approval, protocol, `terminalReport` result, diagnostic, nested depth=1; a disclosure; document row is uniformly positioned by sender, and the text is left aligned | registry exhaustive; DOM semantic selectors Stable; no square message bubble, no second scroll area |
| surface migration surface | normal/private/channel/topic/branch adapters are exactly the same as `apps/web/src/features/workspace/ChannelMessageRenderers.tsx` | All entries only construct `ResolvedConversationSurface` and call `mountConversationTimeline`; remove route-local activity caller, old workflow skeleton and Composer summary | kind/order/status/disclosure/fingerprint of the same fixture; difference only shell/policy/participant rail |
| E4b channel scope | channel thread resolver, protocol event adapter | `protocolThreadId()` no longer generates `channel:<id>`; root/topic/branch uses real `LingThread.id` and anchor; parsing failure generates `scope_mismatch` | protocol line can be linked back by `lineage.json` SQLite thread; synthetic id never enters Timeline snapshot |
| recovery and completion recovery | `workflow-fanin.ts`, `terminal-report-*`, retry/reconnect adapters | fan-in, etc. all required participant evidence or structured blocked; TerminalReport read-only atomic; SSE/daemon restart rebuild the same fingerprint | ready/plan/batch quantity cannot be settled; old attempt only audit; active row restore in place |
| packaged acceptance packaged QA | `apps/desktop`, macOS packaging scripts, evidence harness | Build packaged macOS, execute real normal/private/channel/nested/approval/retry/reconnect/restart case, save evidence tuple | Each case has screenshot, semantic-state, lineage, desensitization log; no simulation to pretend to be a real experiment collection |

### 4.2.1 Implementation sequence of a single action

Implementers must wire the connections in the following order to avoid the race condition of "draw a line of text first and add the facts later":

```text
Host emits tool_start/update/end
  -> durable RunEvent/ExecutionAction write
  -> evidence fold (dedupe + revision + terminal fence)
  -> invalidation(actionId, revision)
  -> canonical projector (scope/owner/attempt)
  -> optional display batching
  -> shared renderer (same DOM id)
```

If any step fails, the last durable evidence will be retained and displayed in the Timeline
`diagnostic(blocked)` or `Reconnecting` shell hint; MUST NOT fake a successful action in the UI.

### 4.2.2 Real UI case number

The packaged macOS client is executed according to a fixed case ID, which is convenient for screenshots, logs and lineage comparison:

| Case | Input | Must See |
| --- | --- | --- |
| `N-01` | Normal conversation: paragraph, list, fenced code, model path | document lane retains structure; path only copies/tooltip |
| `N-02` | Ordinary session: read×3, command start/update/end, file diff | read batch can be expanded; command can be updated in place; file has trusted ref |
| `P-01` | Private message reuse `N-02` fixture | fingerprint is the same as normal, only participant chrome is different |
| `C-01` | Channel two participant + narration + read batch + command/file | participant rail; complete action description and status; no old activity card |
| `C-02` | child no evidence, depth=2 child | child display `Activity unavailable`; depth=2 structured blocked |
| `A-01` | approval pending → allow/deny/expired | There is only one control owner of Composer/dialog |
| `R-01` | failed attempt → successful retry | The main lane only displays latest; old attempts can be audited |
| `R-02` | Reconnect after running action interrupts SSE | Continue with the same action id/revision; no second row |
| `R-03` | daemon restart when running action | capability expires and is reissued; fact fingerprint remains unchanged |
| `F-01` | partial fan-in → all required evidence | partial can only wait; TerminalReport settled after all evidence |
| `E-01` | active action + long cwd + dark/light + reduced motion | EnvironmentPopover Up to two lines; do not copy timeline/summary |

Each case's `case.json` records at least `surface`, true `threadId`, turn/run/attempt, input text,
Expected owner and whether to simulate. Only `simulation=false` and screenshots, semantic, lineage, log
Packaged acceptance is only when the four-piece set is complete.

### 4.3 Dependencies and parallelizable workflows

The implementation is split into four lanes according to module boundaries; only the steps that share `conversation-ui-core`/Timeline are executed sequentially.
Avoid changing the same set of renderers in two branches at the same time:

| Lane | Modules | Prerequisites | Products |
| --- | --- | --- | --- |
| A Evidence | `packages/daemon`, `packages/contracts` | contract gate contract fixture | fold, revision, terminal fence, invalidation |
| B Projection | `packages/conversation-ui-core` | A's envelope/fixture | projector, attempt/owner, batch, fingerprint |
| C Renderer | `apps/web/src/shared/conversation/timeline` | B's item union/fingerprint | document/fact/nested renderer, a11y selectors |
| D Surfaces + QA | `apps/web/src/features/*`, `apps/desktop` | C's mount contract | route cutover, packaged macOS evidence |

Execution order: Start A and the fixture/selector document that does not depend on the code in parallel first; A is merged and then B is started; B is merged
Then start C; after C is merged, D can delete the old caller and perform real UI acceptance. A and B should not change the same thing at the same time
contracts file, C and D should not modify the same surface adapter at the same time.

If the team only retains one worktree, it will be executed serially in the order A → B → C → D; no copying will be done for parallelism.
`ConversationTimeline` or maintain two batch algorithms.

### 4.4 Implementation Tasks

These tasks start from the remaining gaps in the current baseline; each must simultaneously submit implementation, testing, and corresponding semantics
evidence:

The `(P1)/(P2)` in the task title here is the release priority, not the stage number; the execution order only depends on `implementation sequence through packaged acceptance`.

- [ ] **T1 (P1)** `packages/daemon` + shared source-ref adapter: turn on capability
UI callback and capability-bound preview of issue/redeem, scope/realpath/permission/
epoch/TTL is verified twice before preview/open; transcript ref is `POST /workspace-files/preview`
Same as `POST /workspace-files/open`, across workspace, symlink, expired and old token after restart.
 blocked.
- [ ] **T2 (P1)** channel adapter: remove `channel:<channelId>` synthetic scope, root/topic/
branch only uses real `LingThread.id` and anchor; parsing failure outputs `diagnostic(scope_mismatch)`.
- [ ] **T3 (P1)** daemon recovery: latest-generation TerminalReport replay, approval deny
After stopping the old runner, late event terminal fence is incorporated into the same integration fixture; no second
action row or post-terminal event; report record + `terminal_report` Item + supersession +
invalidation atomic commit.
- [ ] **T3a (P1)** final-result contract: remove TerminalReport-as-assistant-message publication;
Added `presentationRole`, generation/resultItemId detail projection and one-time schema migration;
The production `publishedMessageId`/TerminalReport Markdown renderer must not exist after migration.
- [ ] **T4 (P1)** shared Timeline cutover: normal/private/channel only called once per viewport
`mountConversationTimeline`, child only adds root display rows; deletes production WorkCell/activity caller, old workflow skeleton,
Composer/Popover/Right Dock duplicate summary; the same fixture fingerprint must be consistent.
- [ ] **T4a (P1)** document geometry: retain legacy `message-bubble-*` selector as migration
mark, but the document row is uniformly positioned according to the sender: on the right side of the user's avatar, on the left side of the Agent's avatar, and inside the text
Left-aligned, no card chrome; synchronous migration `expectOwnMessageBubble` A type of old assertion, check separately
The left and right positions and the bubble frame cannot cancel the identity of the right side of the user message by canceling the bubble.
- [ ] **T5 (P1)** fan-in/completion: ready/plan/batch quantity cannot be settled; required participant
Keep waiting if evidence or structured blocked is missing, and indicate missing participant.
- [ ] **T6 (P2)** regression suite: complete Markdown AST fallback, single scroll owner, horizontal
Overflow, SSE reconnect, daemon restart, capability expiry, retry and nested depth-2
unit/integration/Playwright override.
- [ ] **T7 (P1)** packaged macOS: execute N/P/C/A/R/F/E all real cases, write screenshot,
Only the four-piece set of semantic-state, lineage and redacted logs; `simulation=false` can pass the release gate.

The execution order is fixed to `T1/T2/T3 → T4/T5 → T6 → T7`. T1/T2/T3 can be in different modules worktree
Parallel; T4/T5 must wait for the canonical contract to close and then be serialized; T7 must be in semantic and recovery
Conducted after passing the test.

### 4.5 v3.7 blueprint for starting construction (implemented according to the Codex item idea)

v3.7 no longer takes "the page looks uniform" as the completion condition, but first puts the fact of each Codex style item
The source, renderer and acceptance selector are fixed, and the surface only provides scope/chrome. Implementer press
The following responsibilities are submitted sequentially, and each step can be rolled back independently; these are the task decomposition of `evidence integration`–`packaged acceptance`, not new
Stage number:

```text
contract gate  contract fixture + selector
 └─ evidence integration  evidence fold（start/update/end、revision、terminal fence）
     └─ canonical projection  atomic projector + display projection（scope、owner、attempt、context、batch）
         └─ shared rendering  shared renderer registry + Host viewers + one scroll owner
             └─ surface migration  normal/private/channel/child mount cutover
                 └─ recovery and completion  recovery + approval + fan-in integration
                     └─ packaged acceptance  packaged macOS real UI evidence
```

#### 4.5.1 Item → renderer → evidence comparison table

| Item | Renderer | Source of fact | Completion judgment |
| --- | --- | --- | --- |
| `userMessage` | `document.message` | `conversation_item` | durable item accepted |
| `agentMessage` | `document.message` | `conversation_item`/stream + Host `presentationRole` | narration/reply visible; execution summary does not own results |
| `reasoning` | `document.reasoning` | safe summary | without chain-of-thought |
| `plan` | `document.plan` | durable plan step | Does not mean execution is complete |
| `commandExecution` | `fact.command` | RunEvent/ExecutionAction | exit/status/evidence |
| `fileChange` | `fact.file` | ExecutionAction/Artifact | stats/diff/source ref |
| typed tool | `fact.tool` | tool call/result | redacted result |
| `approval` | `fact.approval` | Approval record | Composer gate decision |
| `terminalReport` | `result.terminal` | committed TerminalReport + `conversation_item(kind="terminal_report")` + generation/resultItemId | Completion Gate + atomic publication barrier |
| `subAgentActivity` | `agent.nested` | ParticipantSpan + child items | required evidence or blocked |
| `commandBatch`/`explorationBatch` | `batch.*` | atomic child projection | Display optimization only |
| `protocolEvent`/`diagnostic` | `fact.protocol`/`fact.diagnostic` | protocol/audit record | source ref can be linked back |

#### 4.5.2 Implementation order of each fact row

It is forbidden to first draw the model text as "Executing" and then wait for the Host to provide evidence. The code sequence is fixed as:

```text
Host event
  -> durable write
  -> fold + dedupe + revision
  -> invalidation(actionId)
  -> atomic projector
  -> optional batch
  -> renderer + semantic selectors
```

The accepted revision of `tool_update` must be read in the same render cycle; if the daemon restarts or
SSE is disconnected, first rebuild the atomic snapshot from SQLite, and then restore the same DOM id. Any missing action/run/
The facts of participant/source ref are stopped at `diagnostic(blocked)`, and `ready`, `done`, plan cannot be used
step or batch count instead.

#### 4.5.3 Implementation constraints of three surfaces

Each entry only implements one adapter:

```text
NormalConversationFeed        -> ResolvedConversationSurface(normal)
TeammatePrivateChatFeed      -> ResolvedConversationSurface(private)
ChannelMessageRenderers       -> ResolvedConversationSurface(channel/topic/branch)
SubAgentActivity              -> ResolvedConversationSurface(child, depth=1)
                                   │
                                   └-> mountConversationTimeline()
```

adapter must not export renderer, sorter, batch function, Markdown parser, status copy or second
scroll owner. The channel must pass in the real root/topic/branch `LingThread.id`; if the parsing fails, only the
`scope_mismatch` diagnostic. Child depth exceeding 1 only generates `nested_depth_exceeded`.

#### 4.5.4 "Simple and beautiful" gate implementation

UI screenshots and semantic tests to implement PR must meet both:

1. Document lane is a natural Markdown flow and does not contain square message bubbles;
2. The fact row has `icon + 动作动词 + 文本状态` on the first screen, and the details are only in the same row disclosure;
3. The success history converges by default, and bounded detail is expanded only in active/failed/waiting/blocked;
4. Composer, EnvironmentPopover, Right Dock, and Timeline outer areas do not repeat historical facts;
execute turn has only one `terminalReport` result row;
5. The fingerprint of normal/private/channel/child is the same, the difference is only shell/policy/participant
 rail;
6. Each real macOS case saves `screenshot + semantic-state + lineage + redacted logs`,
The screenshot of `simulation=true` can only be used for debugging and cannot be used as proof of completion.

#### 4.5.5 Notes on file capability implementation

`capabilityTarget` (`open_file/open_diff/open_artifact`) and user-selected `appTarget`
(`vscode/cursor/zed/system`) A different field must be used. The front end can only pass the information signed by the Host.
`capabilityId`; The path, `file://` or editor name in the model body cannot be regarded as authorized input. accomplish
The order is "issue → scope/realpath/permission/epoch/TTL secondary verification → open", diff/artifact
The `open_file` endpoint cannot be silently reused.

### 4.6 v3.7 start execution board

The following is the only sequence of execution continuing from the current implementation of worktree. It puts "Design frozen" and "Code not yet accepted"
Separate to avoid falsely reporting existing infrastructure as complete:

| Stages | Code actions | Evidence that must be left behind | Things that cannot be done in advance |
| --- | --- | --- | --- |
| evidence integration evidence | Complete the `WorkspaceFileCapabilityAuthority` test; connect `tool_start/update/end`, terminal fence, and live invalidation to durable fold | action/revision/fence fixture, scope rejection fixture | Don't draw fake execution lines in the UI first |
| canonical projection | Complete the owner/attempt/context verification of the atomic projector; close the only batch entry | parity fixture, split reason, batch child lineage | Do not write batch to SQLite or participate in fan-in |
| shared rendering host viewer | Three capability targets are connected to respective viewers; callback passes complete item lineage | file/diff/artifact issue→redeem test | Do not downgrade diff/artifact to `open_file` |
| surface migration surface cutover | normal/private/channel/topic/branch One mount per viewport, child is the root display rows; remove route-local WorkCell/summary | DOM fingerprint, `rg` caller audit, channel real-thread lineage | Do not retain the old production renderer |
| recovery and completion recovery | approval deny, SSE reconnect, daemon restart, retry supersession, partial/complete fan-in | integration trace, latest-generation fingerprint | not needed ready/plan/batch count settle |
| packaged acceptance packaged QA | Run the N/P/C/A/R/F/E case and collect macOS evidence | screenshot + semantic-state + lineage + redacted logs | No need to use browser mock screenshots to pretend to be real experiments |

The stage dependency is `evidence integration → canonical projection → shared rendering → surface migration → recovery and completion → packaged acceptance`. Evidence integration's daemon single test and canonical projection's pure fixture can
Parallel in different worktrees; shared rendering must be serialized later because they share callback, renderer registry and
surface caller. If any stage fails, the failure evidence will be retained and returned to that stage for repair without jumping to the next stage.

### 4.7 Forced mapping of design to code

To implement submission, you must fill in the following mappings item by item in the PR description to prevent "only changing CSS" or "only adding screenshots":

```text
typed item kind
  -> source of truth (ConversationItem / RunEvent / ExecutionAction / Artifact / Approval)
  -> projector function
  -> rendererKey + semantic selectors
  -> owning callback/viewer
  -> unit/component/integration/E2E evidence
```

Minimum review order:

```bash
rg -n "mountConversationTimeline\\(" apps/web/src/features apps/web/src/shared
rg -n "ConversationWorkCell|renderOperationTranscriptBlock|workflow skeleton|activity summary" \
  apps/web/src/features apps/web/src/shared
rg -n 'protocolThreadId|threadId:\s*`channel:|scope.*`channel:' \
  apps/web/src/features/workspace apps/web/src/shared/conversation packages/conversation-ui-core/src
rg -n "type TimelineSnapshot =|interface TimelineSnapshot" packages apps
rg -n "publishedMessageId|renderTerminalReportMarkdown|kind:\s*\"assistant_message\"" \
  packages/core packages/daemon packages/contracts
```

The condition for exiting surface cutover is not "find a mount", but only one for each canonical turn
Production DOM output; all old renderers/callers must be removed. If there are indeed old durable wire lines that need to be read, only
Exists in the source adapter and must not export JSX, state copy, or second Timeline entry, nor enter the production DOM.
If synthetic `channel:<id>` still appears in the channel, or there is a second Timeline owner, the stage will fail directly.
The design layer must also ensure that `TimelineSnapshot` has only one canonical definition; durable original records can only be used
`TimelineSourceSnapshot`, otherwise it will be directly determined as contract drift.

## 4.8 v3.9.1-final implementation launchpad (from now on)

The design is ready to start. The following is the execution board arranged according to "facts first, projection second, visual second, and real client last";
Each item has clear input, code boundaries, and exit evidence. In addition to the existing contract gate WIP of the current implementation branch, there is no need to
Open a second set of transcripts or create a new SQLite table.

### WP-0: Closure contract gate baseline (completed)

**Input**: `origin/main=ebfadd1b`, v3.9.1-final five designs, closed contract/result-anchor implementation.**action**:

1. Complete the remaining daemon TerminalReport contract migration test and correct `resultItemId`,
`terminal_report` item and partial-lineage fixture;
2. Update remaining in `apps/desktop/tests/run-packaged-continuity-smoke.mjs`
`publishedMessageId/published_message_id` Quote;
3. Pass docs link, contract, core, daemon, web typecheck, and record baseline SHA and failure logs.

**Exit evidence**: contract gate contract/selector fixture is all green; `rg` is no longer found in the old production path
`publishedMessageId` or TerminalReport-as-assistant renderer; unresolved daemon failure must
Classified as specifically P1, rather than brought through with "Basic Pass".

### WP-1: evidence integration evidence fold

**Code Boundary**: `packages/daemon` execution-action, RunEvent, invalidation; contracts
the operation envelope.

**Implementation order**:

```text
tool_start/update/end
  -> durable RunEvent/ExecutionAction
  -> actionId map + dedupe + monotonic revision
  -> terminal fence
  -> invalidation(actionId, revision)
```

**Must cover**: repeated start/end, late update, out-of-order SSE, equal-revision conflict, output desensitization
With tail limit, restart replay. Any rejected events are written to audit diagnostic only, and the ended row is not reopened.

**Exit evidence**: The same `actionId` produces only one atomic item and one DOM id in all event sequences,
Accepted updates can be seen in the same render cycle, and old revisions never overwrite new revisions.

### WP-2: canonical projection atomic projection + display batching

**Code Boundary**: `packages/conversation-ui-core` projector, attempt selection, owner join,
`commandBatch/explorationBatch`, fingerprint.

**Implementation order**: scope → sequence/part order → action owner → latest attempt → context
segment → TerminalReport join → atomic items → optional batch. batch only accepts adjacent and same
participant/run/attempt/workflow step, read/command of successful final state; the header is only displayed if ≥3.
active/failure/approval/consequential is always independent.

**Exit evidence**: The same fixture outputs the same in normal/private/channel/topic/branch/child
`kind/order/rendererKey/status/disclosureCount`;batch expansion can restore exact child order;
The tests for `TerminalReport`, fan-in, and `contextSegmentId` only read the atomic projection.

### WP-3: shared rendering shared Timeline + Host viewer

**Code Boundaries**: `apps/web/src/shared/conversation/timeline/*` and source-ref/capability
adapter.

**accomplish**:

- exhaustive renderer registry: document, fact, result, nested, batch, diagnostic;
- Markdown AST, fenced code, path, file/diff/artifact viewer;
- fact row fixed `icon + verb + status + disclosure`, result row fixed `Result · status`;
- `ConversationFeedViewport` is the only vertical scroll owner; the maximum detail is 240px, and the output is bounded;
- The capability callback checks the workspace, realpath, permission, epoch, and TTL twice on the Host side.

**Exit evidence**: DOM selector/fingerprint is stable; no right square bubble, no second vertical scrolling area, no
Composer/Popover/Right Dock repeats summary; model path can be copied but not navigated, only trusted ref can be used
Open.

### WP-4: surface migration surface cutover

**Code Boundaries**: normal/private/channel/topic/branch/child surface adapters.

Each entry only constructs `ResolvedConversationSurface` and calls `mountConversationTimeline` once;
Delete production WorkCell/activity caller, old workflow skeleton, partial status copy and Composer
summary. The channel must pass the true `LingThread.id`; topic/branch parsing failure will only generate
`diagnostic(scope_mismatch)`.

**Exit evidence**: `rg` Only the migration adapter is left in the audit; the renderer fingerprint of all surfaces
Same, difference only shell/policy/participant rail.

### WP-5: recovery and completion recovery, approval, fan-in

**Code Boundaries**: TerminalReport publication/recovery, retry, approval, fan-in consumers.**Must be covered**: failed→retry latest attempt, approved allow/deny/expired, SSE reconnect,
daemon restart, late terminal event, partial→complete fan-in, ready-only child, depth-2
child blocked. TerminalReport/report Item/supersedes/invalidation must be submitted with the transaction; fan-in
Must wait for all required evidence or structures to be blocked.

**Exit evidence**: The old attempt is only in audit; reconnect/restart to get the same action fingerprint; the second one does not appear
action row, TerminalReport or final summary; when participant is missing, the user will see clearly Waiting/Blocked.

### WP-6: packaged macOS real experimental results

**Code Boundaries**: `apps/desktop` packaged shell and evidence harness. Windows, mobile and
Mock-only browsers are outside the scope of this round.

The basic case is `N-01/N-02/P-01/C-01/C-02/A-01/R-01/R-02/R-03/F-01/E-01`, the complete execution set of this round
Subject to §6.3, including continuous context, topic/branch, protocol actions, all typed kind, long history and complete small projects.
Each case is saved
`case.json + screen-01.png + screen-02.png + semantic-state.json + lineage.json +
logs.redacted.txt`。`case.json` 必须写 `simulation=false`, bundle/version/hash, true
thread/turn/run/attempt, input and daemon epochs.

**Exit evidence**: You can see complete Markdown, real command/file/tool, and
nested Agent, batch disclosure, approval, retry, SSE reconnect, daemon restart, fan-in
and EnvironmentPopover; missing one of the four-piece set can only be marked as debugging evidence.

### 4.8.1 Submission status when starting work

Submit in the following order, each commit can be rolled back separately, and only the files in this stage are staged:

```text
docs: v3.9.1 Codex-parity component design（本次）
feat(transcript): fold tool evidence and terminal fence
feat(transcript): project atomic timeline and reversible batches
refactor(web): mount shared ConversationTimeline and Host viewers
refactor(web): cut over normal/private/channel/child surfaces
test(transcript): recovery, approval, fan-in and renderer parity
test(desktop): packaged macOS evidence cases
```

If changes to `kind`, lineage, Thread mapping, context allocation or completion authority are required at some stage,
First modify the five authoritative designs and fixtures, and then modify the code. Cannot keep "temporary compatibility" as sixth in implementation branch
kind of renderer.

## 4.9 v3.9.1-final component-level implementation list

This section translates the detailed component design into executable files and test tasks. The implementer must check items one by one according to the stages and shall not
All logic is stuffed back into `ConversationWorkCell.tsx` or a surface page.

### 4.9.1 contract gate: freeze the input first and do not cut the production UI

**Code Boundaries**

- `packages/contracts/src/*conversation*`: wire kind, lineage, TerminalReport
The closed set contract of projection; snake_case only converts once in the adapter.
- `packages/conversation-ui-core/src/transcript-item.ts`, `timeline-snapshot.ts`,
`canonical-transcript-projector.ts`: projection kind, snapshot layer, owner/attempt
Select and blocked fallback.
- `packages/conversation-ui-core/test/*transcript*`: reply/execute, unknown kind, missing
anchor/lineage, highest generation, fingerprint fixture.

**Exit Evidence**

```text
wire kind -> projection kind -> rendererKey
reply     -> agentMessage(reply_result)
execute   -> terminalReport(result.terminal)
unknown   -> diagnostic(fact.diagnostic, Blocked)
```

React does not access raw source snapshot; the old type only appears in the migration adapter.

### 4.9.2 evidence integration: evidence folding and refreshing

**Code Boundaries**

- `packages/core/src/storage/sqlite/run-event-store.ts`,
`conversation-item-run-event-projection.ts`: read start/update/end, reserved
event sequence, bounded tail, artifact ref and redaction tags.
- `packages/daemon/src/features/channels/workflow-operation-evidence.ts`,
`terminal-report-evidence.ts`, execution action/invalidation path: stable `actionId`,
monotonic revision, terminal fence, duplicate/late event audit.
- `packages/contracts/src/terminal-reports.ts`, `packages/core/src/terminal-report-*`:
result anchor and publication/recovery input.

**Tests that must be written first**

1. `start → update → end` only generates one action row, and the DOM id remains unchanged;
2. Updates that are out of order, repeated, late updates after equal revision and terminal are all fail-closed;
3. tail is limited to 40 lines/8KiB/64 chunks, and the complete content is only available through artifact ref;
4. accepted update triggers invalidation by `actionId + revision`, the old run key must not become
The only refresh condition;
5. Got the same `actionId/revision/terminalFence` after reconnect/restart replay.

### 4.9.3 canonical projection: atomic projection and reversible batch

**Code Boundaries**

- `packages/conversation-ui-core/src/canonical-transcript-projector.ts`: scope, order,
The only pure function entry for owner, attempt, and TerminalReport join.
- `packages/conversation-ui-core/src/typed-transcript-batching.ts`, `command-batching.ts`,
`activity-projection.ts`: display-only grouping of adjacent successful low-risk read/commands; output
`splitReason` is used for testing and diagnosis, but is not included in the library.
- `packages/conversation-ui-core/src/timeline-fingerprint.ts`: same fixture across surfaces
 kind/order/status/renderer/disclosure fingerprint.

**hard border**

```text
same participant + run + attempt + workflow step + source scope
  -> may batch when safe and terminal
otherwise
  -> flush; keep atomic rows
```

approval, retry/resume/repair, failed/cancelled/active, consequential action, missing lineage
All are forced to split. TerminalReport, fan-in, contextSegmentId only reads atomic items.

### 4.9.4 shared rendering: a Timeline and Host viewer

**Code Boundaries**

- `apps/web/src/shared/conversation/timeline/ConversationTimeline.tsx`: only accept one
immutable snapshot, responsible for sequential combination, disclosure, focus and semantic selectors.
- `renderer-registry.tsx`: exhaustive registry; delete the rollback of unknown→generic message.
- `ConversationTimeline*Renderer.tsx`: document/fact/result/nested/batch/diagnostic only
renderer; all action headers are generated from typed payload.
- `source-ref.ts` Verifies workspace, realpath, and Host capability adapter: issue/redeem
thread/run/action, daemon epoch and TTL.
- shared timeline CSS: document without bubble, fact minimum 28px, detail maximum 240px, unique
`ConversationFeedViewport` Vertical scroll owner.

**Special handling**

The old `renderFactActions` injection point and route-local action controls have been removed from the current implementation. shared rendering/surface migration
Only typed row action + callback is allowed; Composer/approval gate reserves the only allow/deny/stop/retry
control. If action is later found to be missing, closed enum and Host callback must be added, and any actions cannot be restored.
`ReactNode` injected.

### 4.9.5 surface migration: surface cutover

**Code Boundaries**

- `apps/web/src/domains/conversations/canonical-transcript-snapshot.ts`,
`timeline-snapshot.ts`: Unify snapshot assembly.
- `NormalConversationFeed.tsx`, `TeammatePrivateChatFeed.tsx`, `ChannelMessageFeed.tsx`
and topic/branch adapters: only parse true `LingThread.id`, policy/chrome/callbacks, and
Call `mountConversationTimeline()` once.
- `ChannelMessageRenderers.tsx`, `conversation-work-cell.ts`,
`collaboration-task-work-cell.ts`, `WorkspaceClientView.tsx`: The old activity caller is changed to
Delete it after strict adapter and do not keep WorkCell, old workflow skeleton, etc. in the production DOM.
activity summary or report card.

**Exit Evidence**

```bash
rg -n "ConversationWorkCell|renderOperationTranscriptBlock|message_workflow_terminal|execution_summary" \
  apps/web/src/features apps/web/src/shared
```

Results are only allowed to appear in migration/test documents or explicit adapters; normal/private/channel/topic/
branch/child uses the same fixture to get the same fingerprint.

### 4.9.6 recovery and completion: recovery, approval, retry and fan-in

**Code Boundaries**

- `packages/daemon/src/features/channels/terminal-report-coordinator.ts`,
 `terminal-report-publisher.ts`, `workflow-completion-gate.ts`: publication transaction,
highest committed generation, supersession and blocked fallback.
- `workflow-fanin.ts`, `workflow-evidence.ts`, `workflow-participant-run-profile.ts`: Press
atomic evidence join of required participants, not by batch/ready/plan quantity.
- `apps/web` reconnect/invalidation handlers: in-place revision, reconnecting hint, focus and
disclosure maintained.

**Testing order**

```text
approval allow/deny/expired
  -> failed attempt -> retry success
  -> SSE disconnect/reconnect
  -> daemon restart replay
  -> partial fan-in waiting
  -> complete fan-in terminalReport
  -> ready-only child => structured blocked
```

### 4.9.7 packaged acceptance: packaged macOS real experimental acceptance

Only macOS packaged clients are accepted; Windows, mock fixtures, and browser screenshots cannot replace this stage. use
`apps/desktop/tests/run-packaged-continuity-smoke.mjs` extends the following real-life cases:

| Case | Must See |
| --- | --- |
| `N-01` | paragraph/list/fenced code/path/link, line breaks and code format are not lost |
| `N-02` | read batch, live command update, file/diff viewer |
| `P-01` | private is the same as normal's renderer fingerprint |
| `C-01` | Two participants, child narration, command/file/tool, same registry |
| `C-02` | ready-only child or depth=2 shows structured Blocked |
| `A-01` | approval waiting, allow, deny/expired only one control owner |
| `R-01` | failed attempt → retry success, old attempt enters audit |
| `R-02` | The same action/revision after SSE reconnect, without appending the second line |
| `R-03` | The same fingerprint and disclosure after daemon restart |
| `F-01` | partial fan-in Waiting, single TerminalReport after complete evidence |
| `E-01` | EnvironmentPopover has only two lines of active action and is closed after terminal |

Each case must be placed in `case.json`, `screen-01.png`, `screen-02.png`, `semantic-state.json`,
`lineage.json`, `logs.redacted.txt`, and write `simulation=false`, build hash, true
thread/turn/run/attempt, daemon epoch. Screenshots and semantics/lineage/log Any missing items are marked as debugging evidence.

### 4.9.8 Commit and rollback boundaries

Advance in the following commit order, each commit only touches its own stage file:

```text
docs(transcript): lock v3.9.1-final component design
feat(transcript): fold host evidence and terminal fence
feat(transcript): project atomic timeline and reversible batches
refactor(web): mount shared timeline and host viewers
refactor(web): cut over normal private channel and child surfaces
test(transcript): recovery approval fan-in and parity matrix
test(desktop): capture packaged macOS evidence
```

Any changes to item kind, lineage, Thread mapping, contextSegmentId, completion owner or
To implement the Host capability boundary, five authoritative documents and fixtures must be updated first; adding it to the code is not allowed
"Temporary Compatibility" as the sixth path.

### 4.10 v3.9.1-final starts detailed design (the implementer will directly split the tasks according to this)

This section translates component designs into executable module boundaries. It is the input of this round of construction, not a new architecture layer.

#### 4.10.1 The only data stream of a turn

```text
Host/SQLite/SSE
  -> TimelineSourceSnapshot (raw, scoped, coverage)
  -> EvidenceFold (action identity, revision, terminal fence)
  -> CanonicalTranscriptProjector (atomic items, owner, attempt, result join)
  -> DisplayBatchProjector (optional, reversible, display-only)
  -> mountConversationTimeline (one registry, one viewport)
```

Each arrow can only occur once in a module. React cannot read source snapshot directly; surface cannot
Reorder or merge; batch cannot write back to SQLite; TerminalReport/fan-in cannot read display rows.

#### 4.10.2 Modules and responsibilities

| Module | Only responsible | Explicitly not responsible |
| --- | --- | --- |
| `packages/core` source readers | durable item/run/report/approval reading | sorting, UI copywriting, batch |
| `packages/daemon` evidence fold | action identity, revision, terminal fence, invalidation | Markdown, CSS, completion summary |
| `conversation-ui-core` projector | scope/order/owner/attempt/context/result join | I/O, Host mutation, surface chrome |
| `conversation-ui-core` batch | Adjacent safe final states grouping, split reason | completion, fan-in, persistence |
| `apps/web` shared timeline | renderer registry, disclosure, focus, a11y selector | raw source, sorting, permission determination |
| surface adapter | `LingThread`/scope/policy/chrome/callbacks | self-built row, parser, status, scroll |
| Host viewer | capability issue/redeem, realpath/permission/epoch verification | history list, summary, second action owner |
| packaged harness | real macOS case and evidence tuple | mock screenshot pretending to be accepted |

#### 4.10.3 Key implementation pseudocode

```ts
function projectSurface(source: TimelineSourceSnapshot): TimelineSnapshot {
  const folded = foldEvidence(source.runEvents);
  const atomic = projectCanonicalItems({ ...source, folded });
  const displayItems = projectDisplayBatches(atomic); // never used for completion
  return createTimelineSnapshot({
    scope: source.scope,
    activeRun: source.activeRun ?? null,
    items: displayItems,
    canonicalRevision: source.sourceRevision,
    sseCursor: source.cursor,
    contextSegmentIdByItemId: source.contextSegmentIdByItemId,
  });
}

function renderItem(item: ConversationTimelineItem, ctx: RendererContext): ReactNode {
  // Exhaustive switch. Unknown wire kinds are blocked before this function.
  return rendererRegistry[item.kind](item as never, ctx);
}
```

`createTimelineSnapshot` only does immutable snapshot encapsulation and does not copy or rewrite items. `fingerprint` contains only
`kind/order/status/rendererKey/disclosureCount/lineage ids`, does not contain copy, color, or shell title,
In this way, the same fixture can perform semantic parity comparison on three surfaces.

#### 4.10.4 Start gate and stop conditions

| Gate | Write failed tests first | What to do after passing |
| --- | --- | --- |
| G0 contract | closed union, unknown kind, scope mismatch | Create fixture and selector |
| G1 evidence | start/update/end, out of order, duplicate, late, equal conflict | access live invalidation |
| G2 projection | owner/attempt/result join, missing lineage blocked | access batch |
| G3 display | 3 security actions, each type of split reason, expansion and reversibility | Connected to shared Timeline |
| G4 surface | normal/private/channel/child fingerprint parity | Delete old WorkCell caller |
| G5 recovery | retry, approval, SSE, restart, fan-in | Packaging macOS |
| G6 packaged | `simulation=false` Complete four-piece set | Announcing the completion of Codex-parity |

Any gate failure must be repaired at this level. Do not use CSS to hide duplicate rows, and do not use model text or plan
Progress, batch number, or ready/done copy fill in missing evidence.

#### 4.10.5 Minimum Acceptance Combination for Real UI

The final macOS packaged acceptance will show at least one continuous timeline:

```text
Agent Markdown（段落 + list + fenced code + path）
  -> Read / Run / Edited（真实 Host facts，成功可折叠）
  -> child Agent narration + fact rows（depth=1 rail）
  -> Waiting for approval / Failed / Retry
  -> partial fan-in Waiting -> single TerminalReport result
```

In the same case, the same action ids/revisions must be restored after SSE reconnect and daemon restart;
EnvironmentPopover only appears two lines when the action is active and closes after the final state; Composer only retains the input and
Control, do not display the second summary. Without this continuous chain of evidence, screenshots can only be considered partial component debugging.

## 4.11 v3.9.1-final currently implements order reception

The design has been locked. The next step is not to open a new v4 session project, but to continue closing the existing worktree implementation.
Uncommitted WIP in the current worktree is not automatically considered completed, nor should it be reset; when implemented, it is only implemented piece by piece in the following order
Review and Submit.

### 4.11.1 Three things to do first

1. **evidence integration evidence audit**: Check `tool_start/update/end`'s `actionId`, revision, terminal one by one
fence, late/duplicate/equal-conflict processing and invalidation by action; add SSE reconnect,
The same fingerprint assertion for daemon restart.
2. **shared rendering/surface migration real mounting**: normal, teammate-private, channel root/topic/branch and child
The route adapter converges to once `mountConversationTimeline()`, deletes the old WorkCell in the production DOM,
workflow skeleton, partial status copy, and second summary owner; not retained by the current implementation
`renderFactActions` Runtime compatible entry, all controls go through typed row action + unique gate.
3. **recovery and completion/packaged acceptance acceptance closed loop**: verify capability issue/redeem, approval, on the real daemon/Host
retry, fan-in and TerminalReport; then use packaged macOS to collect complete evidence tuple. Windows is not there
Within this round of testing matrix.

### 4.11.2 Contracts that cannot be changed by the implementer

```text
模型文本 = narration
Host evidence = command/file/tool/approval/completion 的唯一事实
batch = reversible display projection，不能落库或参与完成
一个 actionId = 一个 owning row
一个 execute turn = 一个 terminalReport outcome
一个 surface = 一个 Feed viewport + 一个 ConversationTimeline
child = depth-1，同一 registry；depth-2 = structured blocked
```

Any implementation needs to add session/batch/summary tables, retain dual-write/old renderers, allow model text proofs to be completed,
Let batch count participate in fan-in, let surface parse Markdown/sort/scroll by itself, or let path bypass Host
capability, you must first stop coding and update the design and fixtures. The development phase allows direct switching to new contracts,
The introduction of a sixth path "for compatibility with older clients" is not acceptable.

### 4.11.3 Minimum delivery format for each PR

```text
1. contract/fixture 变化（如有）
2. 实现代码（单一阶段边界）
3. 对应 unit/component/integration test
4. data-* semantic selector 断言
5. lineage/action/revision evidence
6. 未通过项和下一阶段阻塞原因
```

PR only enters the next stage after the testing and evidence of the corresponding stage are complete; "the screenshot looks correct" cannot replace the source of truth,
Restore or complete gates.

## 4.12 v3.9.1-final start execution board

Implementation starts from here, no longer deducing the protocol from JSX of a certain surface. Each stage begins with the same canonical
fixture, the same set of semantic selectors and the same lineage as input; if a stage fails, it stops at this stage.
Not relying on CSS to hide or renderer-compatible gets past the floodgates.

| Stages | Failed tests written first | Achieving goals | Exit evidence |
| --- | --- | --- | --- |
| contract gate | unknown kind, scope mismatch, missing result anchor | lock closed union, lineage, `TimelineSourceSnapshot`/`TimelineSnapshot` boundary | contracts/typecheck, fixture fingerprint |
| evidence integration | out of order/duplicate/late `tool_*`, equal revision conflict | `EvidenceFold`, terminal fence, same action in-place revision, live invalidation | fold replay + SQLite/SSE lineage |
| canonical projection | batch split, expand round-trip, retry/approval boundary | pure canonical projector + reversible command/exploration batch | atomic evidence and display rows comparison |
| shared rendering | Markdown/code/path, bounded output, Host ref expired | shared Timeline, exhaustive registry, file/diff capability viewer | component/semantic selectors, single scroll owner |
| surface migration | normal/private/channel/topic/branch and child parity | One shared mount for each viewport, no additional mount for child, delete old caller | Completely consistent across surface fingerprints |
| recovery and completion | approval, retry, SSE reconnect, daemon restart, partial fan-in | atomic recovery, latest generation, structured blocked | recovery/fan-in tests + lineage |
| packaged acceptance | real continuous turn of packaged client | only accept macOS packaged app, collect UI/semantic/factual evidence | `simulation=false` + screenshot/state/lineage/log four-piece set |

Implement a fixed order of slices:

```text
contract/fixture -> evidence fold -> projector/batch -> shared Timeline/viewer
                -> surface cutover -> recovery/fan-in -> packaged macOS
```

If any changes require adding item kind, changing Thread mapping, changing `contextSegmentId` ownership, letting
Composer/Popover must first go back to the five design documents and fixture updates before it has historical facts; it must not be directly
Add local exceptions to a surface. Only after the three sets of code, tests, and evidence are complete will the phase be marked as complete.

## 4.13 v3.9.1-final implementation startup package (this design update)

This section is the execution sequence and file-level boundaries when starting work. It does not introduce new phases, nor does it treat old WIP as accepted;
The current code is still implementing the worktree, and the dirty WIP of the main checkout does not participate in this plan.

### 4.13.1 Six work packages

| Work package | Main modules | Failure tests written first | Evidence of completion |
| --- | --- | --- | --- |
| contract gate contract lock | `packages/contracts`, `conversation-ui-core` fixtures | unknown kind, missing lineage, scope mismatch, missing result anchor | closed union, three-layer kind mapping, fingerprint fixture |
| evidence integration evidence fold | `packages/daemon/src/features/runs`, invalidation | out of order/duplicate/low revision/equal conflict/terminal fence late event | Same as `actionId` in situ revision, audit does not reopen |
| canonical projection projector + batch | `packages/conversation-ui-core`, core projection | owner/attempt/retry, split boundary, expand round-trip | atomic rows compared with display rows, batch does not participate in completion |
| shared rendering shared Timeline | `apps/web/src/shared/conversation/timeline`, Host viewer | Markdown/code/path, bounded output, capability invalid | exhaustive registry, dedicated viewer, single scroll owner |
| surface migration surface cutover | normal/private/channel/topic/branch adapters + child scope | Same as fixture parity, duplicate owner, synthetic thread id | Mount every viewport, child uses the root window, old caller is deleted |
| recovery and completion recovery/fan-in | daemon TerminalReport, approval, retry, SSE/restart | partial fan-in, ready-only child, latest generation, deny/expired | atomic evidence settle, single result row |
| packaged macOS | `apps/desktop`, real daemon/Host | continuous turn, live update, approval, retry, reconnect/restart | `simulation=false` screenshot/semantic/lineage/log tuple |

### 4.13.2 File-by-file boundary when starting work

```text
source snapshot     = 读 durable/API/SSE + coverage，不做展示判断
core projector      = scope/owner/attempt/revision/order，不做 I/O
batch projection    = 只压缩相邻安全终态，不落库、不 completion
timeline renderer   = closed union -> Document/Fact/Result/Nested，不读 raw source
surface adapter     = real LingThread + policy/chrome/callbacks，不自建 renderer
composer/popover    = control/ambient hint，不复制历史事实
host viewer         = capability issue/redeem + scope/epoch/TTL/realpath 校验
```

### 4.13.3 Dependencies and parallelizability

```text
contract gate
 ├─ evidence integration evidence fold
 └─ canonical projection projector/batch（纯函数部分可与 evidence integration 的纯测试并行）
       └─ shared rendering shared Timeline/viewer
             └─ surface migration surface cutover
                   └─ recovery and completion recovery/fan-in
                         └─ packaged macOS
```

Only daemon tests of evidence integration and pure projector tests of canonical projection are allowed to run in parallel in independent worktrees; shared rendering will be shared later
Renderer, fixture and surface adapter must be merged serially to prevent two work trees from changing the same owner at the same time. any
No work package should bring the old WorkCell, second summary, or compatibility flag back to the production path.

### 4.13.4 Minimum delivery format for each PR

```text
contract/fixture -> implementation -> unit/component/integration test
                 -> semantic selector -> lineage/action evidence
                 -> 未通过项和下一阶段阻塞原因
```

The completion condition of PR is not "screenshot codex", but the same fixture in normal/private/channel/topic/branch/
`kind/order/status/rendererKey/disclosure/scrollOwner` in child is consistent and real Host evidence
Can pass the recovery/fan-in/TerminalReport gate. The development phase allows direct switching to the new contract without retaining the old rendering compatibility layer.

## 4.14 Surface-level cutover work package (this supplement)

The current shared Timeline can render typed items, but "each row calls the shared renderer" cannot be regarded as
Completed uniformly. The implementation goal of surface migration is that a real `LingThread` corresponds to a Timeline composition; normal,
private, channel/topic/branch no longer re-splice history in their respective MessageRow/activity callers.

### 4.14.1 Change the contract first, then change the caller

The implementation order is fixed as:

```text
Timeline item presentation metadata
  -> typed interaction callbacks
  -> fixture-only mountConversationSurface()
  -> normal/private/channel surface adapter
  -> 删除 route-local MessageRow/WorkCell/activity caller
```

The first step only extends the projection contract, not the production UI:

- The message item carries `presentationRole`, actor, created/edited metadata and typed resources;
- Attachment, web evidence, and memory citation are expressed through message resource/disclosure and are not
Create a second historical evidence card outside the Timeline;
- copy/edit/feedback/reply/create-task provides status and
callback, it is forbidden to pass any `ReactNode`;
- The protocol item exposes the `availableActions` enum verified by the Host, and the renderer passes the typed callback
Execution, action card cannot be redrawn by route;
- protocol status according to approval/decision/handoff/workflow/step/task/run/state-transition respectively
Exhaustive mapping; decision `active` does not pretend to be running, canceled/skipped/pending approval remains correct
Semantics;
- `supersede_decision` Go `BEGIN IMMEDIATE + source-active CAS + single-successor unique
 index`，首次 `201`、等价复用 `200`、不同 payload 或 stale source `409`;
- owning row provides synchronization in-flight guard, disabled and `aria-busy` when mutation pending, but
Correctness is still guaranteed by Store transactions and indexes;
- The approval row only presents status and disclosure, and the decision dialog is the only allow/deny control owner;
- The target input parameter of `mountConversationTimeline` is `ResolvedConversationSurface`, which is responsible for once internally
display projection and registry composition; surface no longer transmits the second message/action/report
array.

### 4.14.2 Real surface cutover

| Sequence | Modules | Old paths that must be deleted | Pass conditions |
| --- | --- | --- | --- |
| 1 | normal conversation | `NormalConversationMessageRow` within per-message Timeline | A feed viewport is only mounted once, and historical message/fact/result is sorted by the same snapshot |
| 2 | teammate private | `TeammatePrivateChatFeed` within per-message Timeline; `private:<teammateId>` fallback | true `LingThread.id`, missing scope only one blocked diagnostic |
| 3 | channel root/topic/branch | `ChannelMessageRenderers`'s turn/message/protocol/workflow/run multiple mounts | one channel surface one snapshot/Timeline; topic/branch does not copy parent |
| 4 | child Agent | child-specific renderer or independent feed | depth=1 reuse registry, child does not own virtualizer/scroll/history loader |
| 5 | shell controls | `renderFactActions`, external duplicate summary/output | typed row control or unique dialog; Composer/Popover/Right Dock does not copy facts |

#### E4a/E4b slice recording and unified windowing of this round

The two slices that have landed only change the surface composition, not the source of fact:

- normal: The entire feed first constructs a `TimelineSnapshot`, and uses `renderMessageChrome` to combine existing authors,
Time, edit, attachment, feedback and retry chrome package returns message item; `NormalConversationMessageRow`
No more per-message Timeline fallback.
- private: The entire private chat feed first constructs a snapshot according to the real `LingThread.id`, and all direct messages
Sorted on the same timeline as its facts. The outer virtualizer that used to only measure a Timeline root is obsolete
Interim implementation of `ConversationTimelineFeed` now works with normal/channel pure shell. message chrome
Provided by surface adapter. Only one is displayed when there is no verified thread
`diagnostic(scope_mismatch)`, `private:<teammateId>` transcript id will not be generated.

The sorting exit conditions of the private adapter also include "each message slice is rebased only once": within the slice
`threadSequence` Starting from scratch, the surface is uniformly added to `baseSequence`; there must be a regression assertion to prevent the message from being
Repeat the offset to fall behind its facts. This is a display projection constraint and does not change the canonical sequence of SQLite.

This round continues to close the surface contract of channel: `ChannelMessageRenderers` is only exported
`renderUnifiedTimeline`, `WorkspaceClientView` no longer passes `renderMessageFeedItem` into the channel
feed; `ConversationTimelineFeed` directly accommodates a mounted Timeline. Only this Timeline is suitable for display
rows calls `useVirtualizer`. Removed `ConversationVirtualFeed`, `renderVirtualRow` and
`virtualRowIdentity` is no longer a production or fixture contract. old channel per-item
protocol/activity/workflow/run fact renderer has been deleted, message chrome adapter is still only responsible for the author,
attachments and typed callbacks without changing durable facts; the topic reply panel has also passed the real
`resolvedThreadId` constructs a `topic_reply` snapshot and cannot directly map `MessageRow`. previously
source-contract/typecheck/Web `137/137` is a historical slice report; the current combined WIP must be rechecked.
These quantities cannot be upgraded to proof of completion for this round of surface migration or packaged.

The `timelineId` of the three feeds only identifies the shell content; the actual scroll anchor uses the stable root display row
`rowKey + offsetTop`. Neither `older-loader`, the first message, nor the entire Timeline root can replace visible rows.
The display model expands the child to `header + child rows`, uniformly measured by the root window. pending message
slice's `threadSequence` is only rebased once like private and must override `feedIndex > 0`.

The source/behavior threshold of this round of surface migration is concentrated in §6.2; the real vision of channel root/topic/branch/child,
Interactive, SSE reconnect, and daemon restart must continue to be accepted in packaged macOS in §6.3.

### 4.14.3 Mechanical Acceptance Assertion

For the same fixture, collect them separately in normal/private/channel/topic/branch/child:

```text
item id + kind + order + status + rendererKey + disclosureCount
+ action owner count + result owner count + timeline owner count + scroll owner count
```

Must meet:

- `mount calls per surface viewport = 1`;
- `timeline owner count = 1`, child only counts the nested rail of parent Timeline;
- `scroll owner count = 1`, `surface shell virtualizer count = 0`;
- Long history `root virtualizer count = 1`, `nested Timeline/virtualizer count = 0`;
- `synthetic transcript thread ids = 0`;
- `route-local ordering/merge/renderFactActions = 0`;
- The fingerprint of message/resource/fact/result is only due to the shell title, roaster, policy hint and
participant rail change;
- virtualizer only crops the visible window, without changing the order, batch, TerminalReport generation or
 stable identity.

Long history and sub-Agents use the same root-window contract: normal, private, and channel all use unique
The feed ref is passed to shared Timeline; the expanded `subAgentActivity.childItems` is first passed to pure display-model
Project to `header + child rows`, and then enter the root virtualizer. Disable child mount second Timeline or
virtualizer. The virtualization enablement criterion uses potential row count to avoid collapsed/expanded switching DOM
model. The CI hard threshold for the 500-child use case is mounted child rows `<=48`, one root virtualizer, zero
nested scroll owner, and can locate the first and last children; expand p95 `<100ms` and record it as native performance evidence.

### 4.14.4 surface migration test files and assertions

The following are the test entrances that have been confirmed to exist in this round; the assertions listed are acceptance requirements and do not mean that each entrance is currently covered.
Entire row. During execution, the coverage is confirmed according to the specific test name, and the gaps are filled in the same module; no duplicate files are created to follow the old plan:

| Tests | Types | Core Assertions |
| --- | --- | --- |
| `packages/conversation-ui-core/test/canonical-transcript-projector.test.ts`, `surface-policy.test.ts` | unit | The kind/order/status/renderer fingerprint of the five surfaces of the fixture are the same; the policy difference does not change the fact |
| `apps/web/test/channel-timeline-renderer-contract.test.mjs`, `conversation-timeline-semantic-contract.test.mjs` | source contract | One mount per surface; only shared shell/root window; no synthetic thread or second fact-action JSX slot |
| `packages/conversation-ui-core/test/message-body.test.ts`, `message-presentation.test.ts` and web content E2E | unit + E2E | paragraph/list/code/path/resource, copy/edit/feedback callback does not destroy item identity |
| `apps/web/test/channel-protocol-timeline-status.test.mjs` and `apps/web/e2e/channel.spec.ts` protocol actions | unit + E2E | kind-specific status; enum + callback only owning row calls; real mutation and pending guard, no external duplicate cards |
| `apps/web/test/conversation-timeline-display-model.test.mjs` | unit | collapsed/expanded flat rows, parent-isolated key, depth=2 diagnostic, collapsed child location |
| `apps/web/e2e/app.spec.ts`, `teammates.spec.ts`, `channel.spec.ts`, `ui2-conversation-work-cell-activity.spec.ts` | E2E | DOM, windowed, anchor, disclosure and single feed scroll owner of normal/private/channel/topic/branch/child |

Failure paths must be asserted individually: missing real Thread, missing message lineage, expired capability, unknown kind,
late event, depth=2, partial fan-in and duplicate summary after execute all show structured blocked/
waiting instead of silently removing or falling back to agentMessage.

### 4.14.5 Relationship to existing WIP

Currently implements worktree's evidence fold, TerminalReport, atomic projector, batch and shared
Renderer changes continue to be taken as input; this section does not require rewriting these modules, nor does it change the SQLite topology. Already
Surface-level mount, real Thread scope and protocol actions are unified with this cycle scroll shell,
child parent-flatten, pending sequence, effective-attempt fold together to accept the combined of §6.2
Verify, and then perform the packaged macOS real experiment in §6.3. Historical tests and screenshots are not a substitute for current evidence.

## 4.15 Codex-parity implementation startup plan (this design is locked)

The following is the shortest closed loop from design to code. At every step, failure tests should be written first, and then the implementation should be written; it is not allowed to change CSS first or
A set of renderers is temporarily connected to a surface. Manpower and Codex time are estimates and are based on the current testing baseline.

| Stages | Code actions | Main modules | Tests that must be passed first | Estimated investment |
| --- | --- | --- | --- | --- |
| contract gate | freeze closed union, content part, lineage, surface fingerprint and fixtures | `packages/contracts`, `packages/conversation-ui-core` | contract/typecheck, reply/execute, unknown-kind blocked | People: 0.5 days / Codex: 20 minutes |
| evidence integration | Fold `tool_start/update/end`, update the same action in place and trigger invalidation | `packages/daemon/src/features/runs` | duplicate/late/equal-revision/terminal-fence | Person: 1 day / Codex: 30 minutes |
| canonical projection | Generate atomic snapshot and reversible command/exploration batch | `packages/conversation-ui-core` | split reason, expand identity, completion isolation | People: 1 day / Codex: 30 minutes |
| shared rendering | Completed `mountConversationTimeline`, three primitives, Host source viewer | `apps/web/src/shared/conversation/timeline` | exhaustive registry, Markdown/code/path, a11y, single scroll owner | People: 1.5 days / Codex: 45 minutes |
| surface migration | normal/private/channel/topic/branch One surface-level mount per viewport; child enters root display rows | `apps/web/src/features/*` | Same fixture fingerprint, no old caller/synthetic thread | People: 1.5 days / Codex: 45 minutes |
| recovery and completion | then approval/retry/SSE reconnect/daemon restart/fan-in/TerminalReport | `packages/daemon`, `packages/core` | latest generation, required evidence, structured blocked | People: 2 days / Codex: 1 hour |
| packaged acceptance | Start packaged macOS, execute real N/P/C/A/R/F/E cases and save evidence tuple | `apps/desktop`, `docs/design/clients/ui/evidence` | `simulation=false`, screenshot+semantic+lineage+desensitization log | People: 1 day / Codex: 30 minutes |

### 4.15.1 File boundaries implemented in the first round

In the first round, only the following directories are allowed to be touched; if it is found that the provider session, SQLite topology or business must be modified
To approve the strategy, first stop at the contract gate to update the design:

```text
contracts       -> item union / source refs / terminal result anchor
daemon          -> evidence fold / revision / snapshot / invalidation
ui-core         -> pure projector / display batch / fingerprint
shared/timeline -> DocumentBlock / FactRow / ResultRow / nested rail
surface adapters-> scope + policy + Host callback（不拥有历史）
desktop         -> packaged shell + real evidence collector
```

### 4.15.2 Split start-up tasks

- [ ] `T0` Create the same parity fixture: normal, private, channel, topic, branch, child respectively
Only change scope/chrome, and record the three-layer kind name and lineage.
- [ ] `T1` creates `actionId/runId/attemptId/participantId/workflowStepId` for each action
Stable selector; `tool_update` only updates revision and does not append rows.
- [ ] `T2` implements `projectDisplayBatches()`/`expandDisplayBatch()`, all cross-boundary condition outputs
`BatchSplitReason`, and completion/fan-in always reads `atomicItems`.
- [ ] `T3` Let `ConversationTimeline` only accept immutable snapshots; implements Markdown AST, fact lines,
Result line and depth-1 nested renderer, remove generic message fallback.
- [ ] `T4` closes the caller of normal/private/channel/topic/branch to each viewport once
`mountConversationTimeline()`, and add `timelineOwnerCount=1` assertion for each surface.
- [ ] `T5` Connect Host capability secondary checksum typed interaction; EnvironmentPopover only displays
The two lines of active action do not copy history.
- [ ] `T6` Complete the atomic regression of recovery/fan-in/TerminalReport, and then do packaged macOS actual testing;
The checkmark must not be completed without complete evidence of `simulation=false`.

### 4.15.3 Conditions for start and stop of construction

If you encounter any of the following situations, stop work immediately and return to the design document. Do not rely on the compatibility layer to continue:

1. Two Timelines or two vertical scroll owners appear in one viewport;
2. Sub-Agents need to create a new session, Thread, virtualizer or dedicated renderer;
3. Facts/completions can only be inferred from model text, plan progress, or batch numbers;
4. `terminalReport` needs to add summary outside the Timeline;
5. The old WorkCell, `renderItem`, `renderFactActions` or synthetic thread are still production entries.

## 5. Regression matrix

| Domain | Must-test scenarios | Evidence |
| --- | --- | --- |
| Content | paragraph/list/fence/inline code/path/link, user avatar right/Agent avatar left, text internal left alignment | screenshot + semantic + component |
| fact | command/live update/file/diff/read/MCP/collab | stable id + source refs |
| result | reply → final agentMessage; execute → single terminalReport; no duplication after report summary | result renderer + semantic owner count + lineage |
| status | pending/running/waiting/succeeded/failed/cancelled/blocked | text + icon + detail |
| batch | 3 reads, 3 commands, mixed kind, non-contiguous, cross-agent/run/attempt | child ids + split reason |
| collaboration | child narration, child command/file, blocked child, depth 2 | nested registry + blocked |
| Approval | pending/allow/deny/expired/cancel | one Composer/dialog control |
| retry | old failed + new success + stale old end | latest lane + audit lineage |
| complete | ready no evidence, partial fan-in, complete fan-in | atomic evidence only |
| Recovery | SSE reconnect, daemon restart, shuffle/duplicate delta | identical fingerprint |
| surface | normal/private/channel/topic/branch/child | same kind/order/geometry |
| shell | environment popover, long cwd, dark, reduced motion, no right square bubble | no duplicate/scroll shift |
| packaging | packaged macOS launch + real interaction | build + screenshots + logs |

### 5.1 Test coverage map and failure modes

The current test framework is Node `node:test` (core/daemon/web) plus Playwright (web/desktop).
Existing basic testing is not the end point of acceptance. The following diagram binds each new link to user-visible errors:

```text
CODE PATHS                                      USER FLOWS / EVIDENCE
Host tool_start/update/end                     N-02 live command
  ├─ [covered] eventId dedupe                  ├─ [covered] same row revision update
  ├─ [covered] lower/equal revision reject     ├─ [gap→E2E] SSE disconnect while running
  ├─ [gap] terminal-fence late event audit     └─ [gap→E2E] daemon restart while running
  └─ [gap] bounded/redacted output tail
Workspace capability issue → callback          N-01/N-02 path and diff click
  ├─ [covered] scope/epoch/symlink reject       ├─ [covered] model path copy-only
  └─ [gap→E2E] expiry + callback re-check       └─ [gap→E2E] trusted file/diff open
Canonical projector → atomic → batch           C-01/F-01 multi-agent
  ├─ [covered] anchor/attempt/owner             ├─ [covered] partial fan-in waits
  ├─ [covered] batch excludes completion       ├─ [gap→E2E] child narration + action
  └─ [gap] all consequential split reasons     └─ [gap] ready-only child is blocked
Renderer registry → one Timeline               P-01/C-01/E-01 parity
  ├─ [covered] semantic selectors/fingerprint  ├─ [gap→E2E] normal/private/channel parity
  ├─ [gap] Markdown AST fallback               ├─ [gap→E2E] no duplicate summary/composer
  └─ [gap] single scroll owner                 └─ [gap→E2E] long output + reduced motion
TerminalReport/fan-in atomic consumers         R-01/A-01
  ├─ [covered] latest committed generation     ├─ [covered] retry latest attempt
  ├─ [gap] approval deny stops old runner      └─ [gap→E2E] failed → retry → settled
```

Coverage requirements are not just about "function being called": each `[gap]` must add the corresponding unit/integration to the same PR
or `[→E2E]` Playwright/packaged case. Production failure must meet the requirements of "testing, error handling, and users can see
"Clear status" three; if there are none of the three, it is regarded as P1 critical gap:

| Failure Mode | Testing | Processing | User Sees |
| --- | --- | --- | --- |
| late event passes through terminal fence | P1 fold test | audit diagnostic | original row is not reopened |
| SSE/daemon interrupt | R-02/R-03 packaged | replay + reconnect hint | original action `Reconnecting` |
| capability expired/cross scope | capability integration + E2E | blocked diagnostic | not navigable, copyable |
| ready no evidence | fan-in integration | structured blocked | `Activity unavailable` |
| partial fan-in | F-01 | remain waiting | identify which participant is missing |
| The old runner continues to send events after deny | daemon integration | terminal fence + stop | does not append the second result |
| channel feed horizontal overflow | desktop visual regression | `overflow-x:hidden` + one scroll owner | horizontal dragging does not occur |

Non-obvious state machines in implementation files need to retain ASCII comments: `packages/daemon` evidence fold/
TerminalReport recovery, `packages/conversation-ui-core` projector/batch, and
nested depth/ of `apps/web/src/shared/conversation/timeline/ConversationTimeline.tsx`
scroll ownership. Comments must be synchronized with the state diagram in this plan to avoid subsequent fixes that only change the code but not the semantics.

### 5.2 Performance and concurrency budget

- projector, attempt selection, and batching are all single linear scans, target `O(n)`; must not be used in each
Query SQLite, sort or request daemon again in row;
- A render cycle only consumes one immutable snapshot to avoid message/action/approval
N+1 reading and asynchronous splicing; SSE only triggers invalidation by `actionId`;
- stdout/stderr only retains bounded tail (default 8KiB/64 chunks), the complete output is provided by artifact ref
Delayed reading; batch expansion must not copy the complete log into the parent row;
- Nested children are at most depth 1; high-density children are converged through safe batching and group disclosure,
Not using local max-height or second scroll owner;
- reconnect/restart uses entity map for idempotent merge, and the old snapshot can be GC; each SSE must not be
delta is appended to the memory array without watermark;
- The capability registry only saves short-term opaque tokens and scopes. The default TTL is no more than 5 minutes. The daemon
Epoch changes are invalidated immediately, avoiding long-term tokens and infinitely growing caches.

Performance acceptance checks using synthetic fixtures of 10, 1,000, 10,000 atomic items projector/batch
Time consumption, peak memory, and number of rendering nodes; this benchmark only verifies the complexity and upper limit, and does not replace the reality of packaged UI.
Interactive testing.

## 6. Packaged macOS evidence contract

```text
/private/tmp/ling-transcript-v3-acceptance-<timestamp>/<case-id>/
  case.json
  build.txt
  screen-01.png
  screen-02.png
  semantic-state.json
  lineage.json
  logs.redacted.txt
```

Minimal real case:

1. Ordinary conversation: Markdown, code, path, command, file diff;
2. Private chat: Same fixture, same renderer fingerprint;
3. Channel: two participants, nested narration, read batch, command, file, blocked child;
4. approval: pending → allow/deny;
5. long command: live update → terminal fence;
6. retry: failed attempt → success retry;
7. Recover while SSE reconnect and daemon restart are being executed;
8. fan-in/TerminalReport lineage;
9. dense history + reduced-motion.

Mock/API screenshots can assist debugging, but cannot replace packaged macOS evidence.

This round uses a new independent evidence directory; previously the conversation evidence directory was part of the existing protected WIP.
Do not read, overwrite, or use historical screenshots as this round of testing. Finally, users can directly open the case index and App
name and session name; the directory's persistence location is noted in the delivery manifest.

### 6.1 Verification command and evidence threshold

In each stage, a narrow range is run first, and then the range is expanded; if the command fails, the original output must be retained and cannot be replaced with a screenshot:

```bash
corepack pnpm --filter @ling-stack/conversation-ui-core test
corepack pnpm --filter @ling-stack/conversation-ui-react test
corepack pnpm --filter @ling-stack/web test
corepack pnpm --filter @ling-stack/web exec playwright test \
  e2e/ui2-conversation-work-cell-activity.spec.ts \
  e2e/ui2-conversation-file-diff.spec.ts \
  e2e/ui2-teammate-conversation-feed-composer.spec.ts
corepack pnpm check:docs
corepack pnpm --filter @ling-stack/desktop package:mac
```

The necessary conditions for exiting the packaged acceptance/ship gate are: the relevant unit/component/E2E is fully green, `git diff --check` passes, and packaged
macOS has completed at least one round of real cases, and the `case.json` of each round of evidence tuple indicates the build hash,
thread/run/attempt, test input and whether it is simulation. If the entire Web E2E fails to include the existing baseline, it must
Listed separately in the report and not mixed with the passing conclusion of the typed transcript.

### 6.2 Current implementation sequence acceptance ledger of combined WIP (2026-09-05)

This section is the only summary entry for current acceptance. The above `[covered]`, `137/137`, `93/93`, etc. only record history
Slicing does not prove that the following combined version is complete. This documentation review has checked the production source and existing
Test file, but there is no re-run test; the following items require the executor to associate the current round of command output, test name and code fingerprint,
can be changed to pass. Old planned test names that do not exist in a file with the same name are not evidence of coverage and should be mapped to existing use cases or gaps.

| Gate | Behavior that must be verified in this round | Current code/existing test entry | Acceptance status in this round |
| --- | --- | --- | --- |
| `G-00` Baseline | Record remote main, implementation HEAD, dirty diff fingerprint after fetch; prove remote main ancestry or list conflicts; package is built with the same source code under test | Git ancestry, build manifest, package manifest | To be associated with this round of evidence |
| `G-01` evidence integration evidence | start/update/end an actionId; accepted update, revision and invalidation; repeated/out of order/equal-conflict/late events do not cross the terminal fence; bounded/redacted tail | daemon `execution-action-command-evidence.test.mjs`, Core/Daemon evidence related tests | to be combined for retest |
| `G-02` evidence integration publication | Dedicated result Item, report, supersession, invalidation atomic commit/rollback; migration round-trip; no longer assistant-message double-write | Core `terminal-report-migration/store/idempotency.test.mjs`; Daemon `terminal-report-publication/recovery.test.mjs` | To be combined for re-inspection |
| `G-03` canonical projection | scope/anchor/owner/attempt/revision/context verification; latest committed generation strict join; reply/execute shunt, repeat summary suppression; all batch hard boundaries and exact child ids | UI-core projector/batching and `terminal-report-transcript.test.mjs` | to be combined re-verification |
| `G-04` canonical projection/surface migration sequence | private and pending channel slice start from local sequence and only add base once; narration/plan/fact sequence is correct when `feedIndex > 0` | Web `channel-timeline-renderer-contract.test.mjs`, normal/private projection test | to be combined retest |
| `G-05` shared rendering render/Host | exhaustive kinds, paragraph/list/code/path, status copy, unique result/action owner; model path copy-only; scope/TTL/epoch/symlink secondary verification of Host capability and viewer | Web semantic/render/source-ref test; Web/Daemon `workspace-file-capability.test.mjs`; file/diff E2E | To be combined Re-inspection |
| `G-06` surface migration single UI | normal/private/channel production call sharing `ConversationTimelineFeed`; shell none `useVirtualizer`; one Timeline and scroll owner per viewport, root-only window; no old VirtualFeed/WorkCell caller | three feed source codes; Web surface contracts; `app.spec.ts`, `teammates.spec.ts`, `channel.spec.ts` | To be combined for re-inspection |
| `G-07` surface migration parent-flatten | encoded parent-scoped row keys do not change with revision; manual disclosure is retained across SSE/virtual uninstall; collapsed child locator is expanded first and then positioned; depth=2 diagnostic; retain key clean bounded | `conversation-timeline-display-model.test.mjs`, `conversation-timeline-sub-agent-disclosure.test.mjs`, `conversation-timeline-view-retain-keys.test.mjs` | To be combined for re-inspection |
| `G-08` surface migration long history/performance | normal 120/private 106/channel 121 The head and tail of the row are reachable, older-load, latest, keyboard/mouse remain normal; dynamic height anchor drift ≤4px; 500-child root virtualizer=1, nested=0, mounted child≤48, head and tail reachable, disclosure after SSE reserved | `app.spec.ts`, `teammates.spec.ts`, `channel.spec.ts`, `ui2-conversation-work-cell-activity.spec.ts`; Native 20 times expansion p95 and 10/1,000/10,000 atomic benchmarks | To be combined for re-examination; Performance figures must be measured |
| `G-09` shared rendering/recovery and completion protocol | Five typed mutations only owning row callable; disabled/in-flight/aria-busy; kind-specific status; supersede 201/equivalent to 200/stale409, reject CAS, illegal status400; Inspector no duplicate entry | `channel-protocol-timeline-status.test.mjs`, Core decision/handoff idempotency tests, API client, Daemon channel tests, `channel.spec.ts` protocol actions | To be combined for re-inspection |
| `G-10` recovery and completion | The same logical step/Turn first selects a valid attempt, and then crosses the required steps severity fold; repair succeeded can replace its failed primary, irrelevant success/validation cannot cover other failures; partial fan-in is unsuccessful, ready-only is explicitly blocked | Daemon `terminal-report-evidence.test.mjs`, channel workflow/fan-in integration, UI-core TerminalReport tests | To be combined Re-inspection |
| `G-11` recovery and completion recovery | SSE interrupt/reconnect and daemon restart when running; durable action/revision/fence/generation convergence; deny/cancel to stop the old runner; late end audit-only; old capability is invalid after restart | Core `continuity-recovery.test.mjs`, Daemon TerminalReport recovery/channel tests, Web reconnect E2E | To be combined Retest; real process/GUI requires packaged acceptance |
| `G-12` Merge quality | Related Core/Daemon/API/UI-core/UI-react/Web tests, typecheck/build; Desktop Node/renderer/a11y; docs/public/licenses/dependency-security/i18n; diff whitespace | Actual scripts and root of each package `check:*`; If necessary, explicitly limit the inspection range for the protected path and record the restrictions | All required gates in this round to be associated |

The severity aggregation of `G-10` cannot degenerate into "any historical failures will always outweigh successes": supersession must be proven
lineage; nor can it degenerate into "the latest completed covering the entire participant". Two of the same participant
In independent required steps, when one fails/blocked and the other is completed, the conclusion still cannot succeed.

### 6.3 Packaged macOS complete case list

All the following are pending acceptance; the use case table provides proof requirements, which does not mean that they have been implemented. Can cover multiple items in the same real session,
But each case id must point to the corresponding screenshot time point, semantic state and SQLite lineage. Run the model using epicycles
User-specified OpenAI-compatible relay; manifest only records provider/base URL, model and
`apiKeyRef=env:OPENAI_API_KEY`, does not record the key. No source code, SQLite, configuration JSON, logs, or screenshots may be written.

| Case | Real client operation | Assertions/evidence that must be retained |
| --- | --- | --- |
| `N-01` Content | Ordinary conversations require multiple paragraphs, titles/lists, inline/fenced code, links and model mention paths | The user track is to the right, the Agent track is to the left, and the text is left aligned; no empty column is occupied when there is no avatar; line breaks/indentation/language/copy are normal; basename+icon+full path tooltip; model path does not automatically obtain navigation permissions |
| `N-02` real task | continuous read
| `N-03` Continuous context | Continuous questioning in the same ordinary conversation, giving key facts/constraints of the project, continuing to complete related tasks across more than 8 messages and reopening the history | Key facts are used correctly and can be traced back to the history/context source; task products are consistent with constraints; selective context boundaries are clear, and memory cannot be proven with a sentence of "remember" |
| `P-01` is consistent with private chat | The content, commands and file tasks equivalent to `N-01/N-02` are actually executed in private chat | Consistent with renderer/status/disclosure/geometry of kind; the difference is only participant chrome; real LingThread, no private chat exclusive card |
| `C-01` Multiple Agent | The channel has at least two required participants, each with narration, read, command/file/tool; expand each child | Each action has description, icon, status, command/file/output; child is the root window depth-1 rows, shared registry; real participant/run/attempt lineage |
| `C-02` Sub-Agent exception | Actual delegated attempt has no executable evidence/returns structured blocked; verify the real triggerable path of depth limit | No evidence does not succeed; description is missing and next step; depth=2 only one diagnostic. If depth=2 can only be injected through fixture, the sub-item is marked as simulation/incomplete and cannot pretend to be a real Agent behavior |
| `C-03` Channel scope | Create new topic/reply and branch from the channel root, continue the task and return to parent respectively | Real LingThread/anchor; do not copy parent transcript; same UI/status/file capabilities, root/topic/branch has only one viewport/Timeline |
| `C-04` Protocol operations | advance/cancel workflow, retry step, supersede/reject decision on real records | Operations are only in owning row; pending disabled/aria-busy; no Inspector duplicate entry; status is consistent with API/SQLite final record, active decision cannot be regarded as working |
| `B-01` batch | Observe adjacent safe reads/commands merge; re-insert narration, failure/approval, retry, different Agent/run/step or consequential action | Only allowed adjacent actions merge; exact child ids/sourceRefs can be restored; failure/approval/consequence actions are not hidden; contextSegmentId and fan-in are not affected by batch |
| `T-01` typed content | Actual trigger plan, reasoning that allows display, MCP/dynamic/collab tools, image view and compaction; record available tools/trigger conditions item by item | Each kind hits shared renderer; tool results are layered with model narrative; compaction can link back to preserve history. Unconfigured/untriggered kind are left for validation and cannot be replaced by static messages or fixtures |
| `A-01` Approval | Pending→allow, deny, expired/cancel respectively on the actual gated action | The only Composer/dialog decision owner; Timeline waiting state can be located; after deny/cancel/expiry, the old runner will no longer perform new actions or append successful results |
| `R-01` retry | Repair and retry success after actual failed attempt; keep old failure history | Main result uses latest effective attempt; old attempts are auditable; irrelevant validation/success does not eliminate another required-step failure; ultimately only one valid result |
| `R-02` SSE | Disconnect the transmission when the long command is still running, and then reconnect | Disconnect the before/middle/post screenshots and the cursor; the same action row/lineage, revision is monotonous, terminal fence does not roll back; disclosure/focus/scroll anchor remains; no "Restore Successful" result card is appended |
| `R-03` daemon | Restart the real QA daemon and reconnect when the long command is still running | Record the old/new PID and epoch; SQLite facts/result generation is restored correctly; the lost process cannot be disguised and still executed or succeeded; the old capability is rejected, the new capability is signed according to the weight; disclosure/anchor recovery |
| `F-01` fan-in | Two required participants completed at different times, observed at least once partial; complete again or explicitly blocked | partial clear Waiting and who is missing; required effective evidence must be settled before settling; TerminalReport, dedicated result Item, generation/fingerprint/sourceRefs strict join; batch/ready text cannot complete the task |
| `V-01` Host viewer | Real click on files, diffs, artifacts, test legal resources and expired/cross-workspace/old references after restart | tooltip full path; Host secondary scope/realpath/permission/TTL/epoch verification; legal resource jump; reject clear and understandable, no sensitive output |
| `H-01` Long history | Three types of session scrolling beginning/end, loading up, returning to the bottom, scrolling streaming, dynamic content expansion, positioning and folding child | Each surface viewport=1, shell virtualizer=0, long history root virtualizer=1, nested Timeline=0; >24px from the bottom, no grabbing position; anchor drift ≤4px; keyboard/focus/selection retention |
| `H-02` Dense child | Check the expansion/collapse, head-to-tail positioning and SSE refresh of a large number of child rows in the packaged window | 500-child's root=1/nested=0/mounted≤48 and p95 data belong to clear scale acceptance. If 500 items are from synthetic fixture, mark simulation=true as a performance supplement; real multi-agent interaction is still independently proven by C-01/F-01 |
| `E-01` Environment/narrow window | active action long cwd, narrow window, light/dark, reduced motion; use keyboard to switch EnvironmentPopover | up to two lines active ambient; close after terminal; do not copy summary/output; no horizontal overflow or second vertical scrolling, Escape returns to the trigger point, the status does not rely solely on color |
| `J-01` Complete small project | In an independent QA project, from requirements → planning → code creation → running tests → failure repair → multi-agent verification → final delivery, continuous completion, and then follow up for modifications | Keep the real project files, command exit/test results, participant evidence and a single TerminalReport; users can restart the client to check the entire process round by round, not only seeing screenshots of preset completion |

Check Composer Below, EnvironmentPopover, Inspector for each case without repeating the text, facts, or summary.
The screenshot contains at least the executing state and the final/expanded state; reconnect/restart/approval/partial fan-in also needs to keep the intermediate state.
state. `semantic-state.json` should take kind/id/status/revision/rendererKey/depth/disclosure and
viewport/root/nested owner count; `lineage.json` with thread/turn/action/run/attempt/participant/
workflowStep/sourceRefs, report/resultItem/generation, non-applicable fields are clearly `null`.

The acceptance records are divided into `pass`, `fail`, `not_run`, `simulation`, and single items that are not executed are not hidden in overall green.
Test input, packaged bundle path, version/build hash, daemon epoch/PID, relay model, log
The time range and screenshot must correspond to the same round. Cannot reuse old builds, manual puzzles, API-only screenshots or directly modify SQLite
The production is successful; screenshots and logs will be delivered after the sensitive fields are scanned and passed.

Pending design decisions: None. Single UI/viewport/root window, child depth and completion authority
What has been identified; what has not yet been completed is the evidence of implementation of the above table and the implementation gaps that may be exposed. If the real tool/model fails to trigger
For a certain item, keep the item `not_run` and explain the missing running capabilities. The overall packaged acceptance is not marked in advance.

### 6.4 Increment of local query capabilities (2026-09-06, not implemented/accepted)

The local IP query blind spots from the task "Locate and confirm problem repair status" are included in the current plan. For details, see
[the capability integration plan](channel-execution-capability-integration-plan.md). This is the execution-entry gap,
It's not a problem that can be fixed by changing the UI renderer, nor by re-implementing Continuity v2.

This increment follows `contract gate → evidence integration → canonical projection → shared rendering/surface migration → recovery and completion → packaged acceptance` and does not require a new set of stage numbers: lock capabilities first
contract/permission/failure fixture, then migrate the shell security module, connect the Host executor, and finally remove the existing atoms
evidence, unified Timeline and TerminalReport. The natural language discovery responsibilities of the old matcher were eventually removed,
The original file will be deleted only after the security check is migrated out and the protection test passes; the second-line fallback will not be retained.

| New case | Acceptance scope | Current status |
| --- | --- | --- |
| `K-01` Semantic entry | Query the local IP/network card's actual ability to call Host; ask about the IP concept or "Don't execute it yet" only reply | not_run |
| `K-02` Host results | IPv4/IPv6, multiple network cards, loopback, empty results, exceptions; no shell/public network/MAC; with collection time and truncation instructions | not_run |
| `K-03` Permissions and input | Unauthorized, across participant/scope, unknown capabilities, illegal fields, missing commands, not supported by runner, give precise reasons | not_run |
| `K-04` shell protection | exact-command, executable policy, quotes/escaping, danger shell structure consistent with approval/evidence; production old matcher import is zero | not_run |
| `K-05` Facts and recovery | action identity, revision, retry/late events, SSE/restart, results are not recollected to pretend to be old facts; required fan-in | not_run |
| `K-06` surface parity | normal/private/channel/child The same tool renderer; no additional Agent for private chat; the result does not appear in Composer or environment pop-up window | not_run |
| `K-07` packaged macOS | New package real natural language query, screenshots before and after execution, API/SQLite lineage, model/Host evidence and permission failure cases | not_run |

The above use case is an increment outside of §6.2 `G-00–G-12`, §6.3 `N/P/C/B/T/A/R/F/V/H/E/J`,
Unfinished items in the original table cannot be overwritten, deleted, or changed to pass. The source code, fixtures and new packages of new capabilities must be accepted separately;
This round only integrates positioning and design, and does not use matcher probe or copy button QA capabilities to pass end-to-end.

### 6.5 Structured questioning and dual-platform sandbox increment (2026-09-07)

Structured question design from "Finding Codex Problem Description" and "Confirming Ling Sandbox and Codex Processing Method"
Native sandboxes T0–T6 are included together. For details, see [Joint Detailed Design](../conversation-user-input-and-sandbox-integration.md)
and [Platform Plan](../../platform/plans/platform-native-sandbox-v1-implementation-plan.md), do not merge the old branch of the source task.

- The same general plan, independent modules: Q&A is a user decision, approval is a permission fact, and tool results are execution facts; the three do not replace each other.
- The contract gate unifies scope/participant/run/attempt, status, N03 new snapshot and approval/policy reference; then evidence integration storage,
recovery and completion safe yield/directed recovery, platform T2–T4 restricted execution, canonical projection–surface migration shared renderer/settings, and finally packaged acceptance joint acceptance.
- normal/private/channel/child shares the Q&A UI; child Agent answers are not broadcast and only dependent work is suspended.
Q&A does not enter the batch, does not add nested Timeline, and does not require Composer/Inspector/Environment floating windows to repeat the text.
- The input to be input does not directly reuse the normal boot queue waiting for terminal run; answer receipt and delivery are separated,
Restarting the re-investment is idempotent. Old problems/cancellation/revocation of permissions cannot wake up the old attempt.
- Both macOS and Windows are delivered in the first version; the actual Windows machine is accepted by colleagues, and UAC is explicitly operated by them.
Explicitly deny when sandbox is unavailable, do not fall back to original Pi/host tools; do not configure true in lieu of quarantine evidence.
- U-01–U-10 and S-01–S-06 all not_run; S group shall override platform plan §10 all assertions.
They are the increments of §6.2, §6.3, and §6.4. The original G-00–G-12, packaged full cases, and K-01–K-07 are not reduced.
- U0 content protocol and U1-A atomic storage have completed local source code slicing: 25 protocol projects, 20 SQLite projects + 1 workflow source guard;
Contracts 75/75, Core 529/529, UI-core 137/137, Web 216/216, Daemon related regression 40/40,
Five packages typecheck passed. Red → green including unknown fields and source snapshot integrity.
The complete U1 delivery/dependency and Runner/UI are not connected, the QA package is not updated, and the complete U use case is not passed.
The core running status consumer audit has been placed on the disk, and the complete status wiring has not yet been completed; see joint design §8.1/§8.2/§8.3
and [Detailed design of operation life cycle](../conversation-user-input-runtime-lifecycle.md).
- U2-P pre-fix: real Pi SDK and memory SSE reappear in 3 red and fixed (requests are still sent after cancellation before startup, Host boundary exception continues after being swallowed).
Life cycle special project 13/13, Runner total 51/51, Runner build/typecheck, Daemon typecheck passed; independent read-only review without blocking items.
U2-P did not add yielded at that time; the subsequent new state and atomic storage of U2-C are as follows. Complete safe give/answer recovery missed,
The question tool is not open, the app is not packaged/launched, and the U2/U3 mark is not required to pass.
- U2-C Core atomic wait slice: migration 132, checkpoint atomic commit, old fence resource/event isolation,
Turn sibling waiting for projection, independent workflow state and lease, dedicated late auditing and de-isolation are implemented.
Core 554/554 (including suspended special 25), Contracts 75/75, UI-core 137/137, Web 219/219;
Daemon cancellation/audit 5/5, approval recovery/supervisor 9/9, related build and status consumer type checks passed.
Handover evidence (`user-input-atomic-wait-u2c-handoff-20260907.md`) lists Host/Runner/U1/U3/U4 that have not yet been connected.
This is a source code slice, and does not reduce G-00–G-12, packaged 20 cases, K-01–K-07, U-01–U-10, S-01–S-06.
- N03 prepared-request, G-08 batch root windowing and Daemon 7 failures remain in their original status;
U2 captured hydration, atomic write access of two execution portals, and first-permit-then-write summary have continued to be implemented. For details, see
 [Lifecycle §8](../conversation-user-input-runtime-lifecycle.md) and
This round of evidence (`user-input-execution-admission-u2-handoff-20260907.md`).
This slice does not complete the full pause, deliver/resume, share Q&A UI, nor clear the original 7 ability failures.
Just because the sandbox plan is added, it cannot be assumed that all execute/fan-in issues will be automatically fixed.

The integration scope has been confirmed this time; the pre-implementation status/Runner boundaries, T0 constructability and external test authorization are shown at the end of the joint design.

U4-B1 (2026-09-08): Shared Q&A DTO merge, request/delivery anti-rollback, same version conflict closure,
No text recall markers, Host cursor paging range, reading epoch and ordinary/private/channel/topic data
Wiring is implemented; see Joint Design §8.13 and Handover (`user-input-u4b1-handoff-20260908.md`) for details.
This is not the complete U4-B: typed rows/registry, child hydration, closeable Q&A window, and all packaged
The Q&A case is not yet complete; the real questioning tool is not open, and data regression is not counted as U-01–U-10 GUI pass.

U4-B2-A (2026-09-08): Independent Q&A typed union/projector, detail/child hydration,
normal/private shared history renderer and hover/focus copy have been implemented; UI-core 153/153,
Web 257/257, Browser Synthetic DTO Case 4/4, 8 Figure Check. Production channel feed wiring, windows,
The actual delivery/receiver ACK and new package real cases have not yet been completed and will continue to be included in this plan, excluding U-01–U-10
Passed end-to-end. See Joint Design §8.14 and Handover (`user-input-u4b2a-handoff-20260908.md`) for details.

### 6.6 evaluation four reliability increments (2026-09-07)

According to the user's latest structured selection, summary failure/budget review, Pi single long run compression, Memory recall and freshness,
Tool results are budgeted into the current master plan; automatic experience extraction and semantic retrieval are post-processed. Complete detailed design, module boundaries, H0–H5
For the execution sequence and H-01–H-06 exit conditions, see [evaluation joint design](../../platform/evaluation-context-reliability-integration.md).
H1-A execution coordination layer has been verified (11 special items, 47 related regressions); the complete H1–H4 has not been completed, and the complete acceptance is still
not_run. See Detailed Design §7.1 for details; old packages or single tests must not be used to replace real cases of the new package.
Reuse Ling/Pi/SQLite, the original G/K/U/S/packaged acceptance is not reduced, and the existing permissions are still independent and valid.

### 6.7 Skills and automatic review complete link (2026-09-08)

Incorporate SK1–SK4 and AR0–AR6 according to new user requirements, detailed design, Codex fixed SHA basis, module boundaries,
Error/recovery path, SK/AR acceptance see [Joint Implementation Increment](../../platform/skills-autoreview-evaluation-integration.md).
The goal of automatic review is to "automatically approve and continue after passing", not just to give suggestions; actually enabling it requires reviewer/provider and policy
Configuration and complete security acceptance. Reuse U/H/N03/T without reducing the original E/G/K/U/S/H/packaged case.
SK/AR currently only completes the design wiring and does not standardize the implementation; Memory has fixed the false interception according to the sharing range confirmed in §5 of the same text.
73 special items were passed, which does not replace full regression and real model/new package acceptance.

## 7. Commit shape

1. `docs(transcript): lock codex-style v3.7 design`
2. `feat(transcript): fold execution evidence and revisions`
3. `feat(transcript): project canonical items and reversible batches`
4. `refactor(web): adopt shared timeline renderer registry`
5. `test(transcript): add parity and recovery matrix`
6. `test(desktop): record packaged macOS transcript evidence`

Each commit can be reviewed/revert independently. Design commits are merged first; when implementing PR, docs, evidence,
renderer and extensive route cleanup mixed into an unreviewable commit.

## 8. Definition of done

- [ ] Five authoritative design documents are linked to each other, and README only retains one current entry point.
- [ ] The surface of normal/private/channel root/topic/branch/child to `LingThread` can be mapped by
fixtures and lineage reproduce; Topic/Branch does not copy parent transcript.
- [ ] `contextSegmentId` is generated by explicit selection/structural rules/restricted model proposals/server-side policy and is not affected by
UI batch impact.
- [ ] All fact lines/batch have complete lineage and are explicitly blocked when missing.
- [ ] `tool_update` Update in place; terminal fence does not fall back.
- [ ] TerminalReport uses dedicated `conversation_item(kind="terminal_report")`; detail API
Explicitly provide generation/resultItemId; no production assistant-message report publication.
- [ ] command/exploration batch is reversible and does not participate in completion judgment.
- [ ] plan/agentMessage only describes the intent; real commands, files, tools and execute `terminalReport`
Each has a unique factual owner, and Composer does not duplicate the summary.
- [ ] Normal/private chat/channel/topic/branch/child uses the same registry and rolling owner.
- [ ] No production WorkCell/message-bubble activity caller, no duplicate summary.
- [ ] TerminalReport/fan-in/retry only reads atomic evidence.
- [ ] SSE reconnect and daemon restart converge to the same fingerprint.
- [ ] channel protocol event using real root/topic/branch `LingThread.id`, synthetic
`channel:<id>` does not enter Timeline snapshot.
- [ ] trusted file/diff/artifact ref has short-term capability, scope secondary checksum daemon
restart invalidation/reissuance behavior.
- [ ] packaged macOS complete evidence tuple for each case.
- [ ] `git diff --check`, related single tests, E2E, typecheck, and build are all green.

Pending designs: None. Implementation deviations must first update the detailed design before changing the code; any "temporary" that conflicts with the Codex style
Compatibility" must be submitted as an explicit blocked decision, rather than silently retaining the old rendering path.

## GSTACK REVIEW REPORT

### N03 subsequent slicing: accepted-input persistent freezing (2026-09-06)

Contract basis: typed transcript Detailed design §22. The currently archived/installed QA package does not contain this slice; the source code is the same as
Package status is reported separately, and old package acceptance conclusions are not reused.

- [x] **N03-A1 red test**: no-Run is the same as key, and the fingerprint remains unchanged after adding historical events; close and reopen DB
The collector is not called afterwards; two connection competitions only produce one source/snapshot; the changed payload is rejected.
- [x] **N03-A2 core**: reuse `conversation_context_snapshots`, distinguish `fork_context` from
`normal_conversation_accepted_input`/version 1; add atom ingest+capture+snapshot facade,
Synchronous transactions with the same connection, no await, attachment ownership is submitted or rolled back together, capture/insert failure is fully rolled back, and snapshot is never overwritten.
- [x] **N03-A3 daemon**: normal/replacement/local-user continuation shared accepted snapshot;
no-Run replay no longer rehydrate; missing, unknown version, tampered, wrong use, cross-scope fail closed;
The two evidences of accepted/Run are consistent. The new Run has an internal snapshot ID, and the old Run only restores the original durable request.
- [x] **N03-A4 verification**: independent red→green, SQLite migration/reopen/rollback/fork compatible, core/daemon
focused/typecheck/build; lists the actual file table and new product status separately. Build using `output/.build-lock`.
Evidence of this slice: `output/n03-accepted-input-handoff-20260906.md`; core full amount 496/496,
accepted Atomic project final 12/12 (including the new COMMIT failure use case after full volume), daemon focus 68/68.
An independent final code review has not yet been completed; the above is implementer verification and does not equate to repackaging or true QA acceptance.
- [ ] **N03-P prepared request**: The final input after persisting materialization/config for the first time according to §22.3;
The current slice must not pretend that this requirement has been fulfilled, nor create a fake Run/WorkUnit ahead of time in place of the context snapshot.
 - [x] **P-store** (2026-09-08): The request/execution two phases are written for the first time, with a complete precursor fingerprint chain.
Synchronous SQLite transactions, read-only serialization protection, reopen/rollback/cross-writer convergence; reuse existing tables.
 - [x] **P-request** (2026-09-08): Normal/New/Edit/local-user intervention/manual resume
Connect one DTO and prepare owner; no-Run does not duplicate configuration/attachment preparation; Run/prepared double evidence verification;
Edit revision idempotent and preserve fileRefs; manually restore references with accepted and prepared; do not write credentials.
Core total score 778/778; latest Daemon entry special score 55/55; build/typecheck passed.
See `output/internal-chain-n03-request-handoff-20260908.md` for details on full and retain failures.
 - [x] **P-execution-Pi** (2026-09-08): The real SDK preparer is connected to Orchestrator, and the execution is in
First written before WorkUnit/Run; no-Run/reopen/concurrency win, current provider/MCP/Memory/Skill/approval review,
New and old Run references are compared; the initial schema is separated from the handler. Added pre-Run SSE must reach the end, see Design §22.3.2.
Runner full volume 125/125, Core full volume 779/779; final normal input/execution/SSE/media/shutdown special
79/79; Daemon's final total is 1646/1653, and the original 7 workflow capability gates still failed.
Daemon's final full results and reserved items are recorded in `output/internal-chain-n03-execution-handoff-20260908.md`.
 - [ ] **P-execution-other-adapters**: External Codex/OpenClaw does not yet have its own prepare/consume contract; new
normal prepared Input is explicitly rejected, no Pi boundaries are disguised, and system/append/MCP fields are not silently discarded.
External Relay run authorization remains to be determined separately; no external models will be called or configuration changes will be made at this time.
- [ ] **N03-T follow-up publication**: canonical terminal assistant publisher/payload/UI, system
The source and the real cross-thread fork seed are accepted separately, and it cannot be completed with A1-A4 all green and all N03.
 - [x] **T-system internal wiring** (2026-09-08): Persistent intervention/parent Run source verification; system input
Independent accepted/request/Pi execution, retain system actor, no-Run/reopen does not reuse the parent prompt;
hydration as context data; details DTO retains system role, deduplicates by intervention ID (including
no-Run/replaced by Turn); the final state report source correspondence relationship is rechecked and the system report reopening uniqueness has been verified.
Core total 780/780, Web 324/324, joint special project 141/141; final Daemon 1655/1662, original 7 items
The workflow failure name remains unchanged. No new tables or real history modifications, no new packages/real models/GUI evidence.
See `output/internal-chain-n03-system-handoff-20260908.md` for details.
 - [x] **T-assistant-publication internal wiring** (2026-09-08): independent typed narration contract,
Fixed Run/Attempt source, message boundary/water level; same as transaction Item/outbox, retry supersession,
Restart recovery, rollback, failure/cancellation and capacity errors; final state calls and independent paged recovery workers, details GET
Read-only canonical records. UI segment multiplexing shared projection, retaining streaming logical ID, single copy ownership,
Suppress old DTO dual display via logical/canonical dual identity; no batch as execution fact.
The text of failed execution is still retained as committed Item, and the deliveryStatus alone indicates failure. The next round of context
Don't lose it. For details on internal verification, see output/internal-chain-n03-narration-handoff-20260908.md.
 - [ ] **T-assistant-publication packaged acceptance**: The above is an internal test, not a new GUI/real model,
Acceptance of SSE disconnection or real daemon restart; needs to be unified with the joint plan and verified in a dedicated macOS package.
 - [x] **T-fork internal wiring** (2026-09-08): Atom normal seed is isolated from purpose, stable fork key,
Parent source grouping/message boundary/water level, shared projector seams and budget omissions, child accepted/request/Pi
execution, no-Run/reopen/Run replay, precise inline origin and desensitization rejection, removal of dependency protection verified.
Core 797/797, Contracts/UI-core/Web 579/579; Daemon 1675/1682, 7 original baselines failed
added=[] / removed=[]. See output/internal-chain-n03-fork-handoff-20260908.md for details.
 - [ ] **T-fork packaged acceptance**: continue input after fork-only, fork-run, nested branches, real
Disconnect/restart and UI cases still need to be accepted in the dedicated macOS package. There are no client updates or launches at this time.

### Follow-up of real cases: Summary and original Markdown (2026-09-06)

This is a round of partial repair/diagnosis and does not replace full acceptance of §6.2–§6.4. currently installed
`child-order-hover-20260906` The QA package does not contain the new synthesis provenance fixes below.

- [x] Read-only verification of `runtime_events` of C02R/C03: C02R first verification return
`terminal_report_unverified_success_claim`, the second synthesis timeout; C03 the first synthesis
45 second timeout. The two are not "unconfigured models", nor can they be considered as passing the model summary.
- [x] Fixed fallback builder/coordinator: `synthesis.attemptCount`, provider, model from real
The synthesis result is passed to report JSON and SQLite, and 1/2 attempts are no longer written as 0.
Fallback mode, Host outcome, fingerprint, checksum and timeout rules remain unchanged; existing history will not be written back.
- [x] 4 new regressions first failed in the old implementation; after repair, tests related to construction, storage, release, idempotence and recovery
80/80 passed, Core/Daemon compilation passed.
- [x] SDK SSE byte-level analysis and Ling event adaptation/narrative replay project 9/9: independent blank delta, Chinese
Subpackaging, Markdown heading, and fenced code indentation are preserved as is; source text is not supplemented via UI regularization.
- [x] Expanded to full local testing of Core and Runner, 536/536 passed (including the above-mentioned new use cases, the numbers do not add up).
- [ ] C03 The generation problem of `。` immediately followed by `###` in the original reply: the persistence event has been confirmed without line breaks,
However, the original HTTP payload of the relay at that time is not retained, and the reason for the generation of the relay and the model side cannot be distinguished.
Local SSE fixtures are not accepted for this real build; new packages and new cases are required to verify valid Markdown output.
- [x] New provenance fix repackaging, installation: installed to dedicated QA App with `report-privacy-20260906`; four package manifest checks passed.
- [ ] Joint SQLite/GUI acceptance of actual generated reports for new packages: startup involves testing Relay credentials, blocked by security audit, pending user confirmation of external endpoint.

The far end of this round `git fetch origin main` is `44f48cf85e6218b1e07213de588222ef9a7719a8`,
Implementation HEAD `284f8c3c05f468a256adb4cee64c4455da834a4b` already contains this baseline; WIP is not committed.
See `output/terminal-report-provenance-handoff-20260906.md` for commands, results, and remainders.
Pending Design Determination: No new design options. Original full matrix and privacy/source-ref, prepared request, recovery and
Unfinished items such as Host local queries remain in their original status, and packaged acceptance is not raised through partial passes in this round.

### Report Privacy Complete Link Increment (2026-09-06)

- [x] **Host enrichment privacy closure**: carried when supplementing participant contribution/artifact refs
Full Host sourceRefs; retain model weak tags for validator rejection, cannot use Host overrides to mask degradation.
Two new tests are 0/2 before repair and 2/2 after repair.
- [x] **Hidden check error retry fix**: Only model-visible checks trigger non-empty verification requirements;
The Host terminal state, evidence verification, and Completion Gate are not changed. The newly added core 2 items and synthesis 1 item are both red → green.
- [x] **Final source code return**: Core/UI-core 637/637; Privacy and synthesis special project 25/25;
The total number of Daemons is 1428/1435, the 7 failure names are exactly the same as before, and there are no new failures; browser fixture 10/10.
Log `output/privacy-final-core-ui-tests-20260906.log` with
`/private/tmp/ling-privacy-final-tests.q38dvb/daemon-loopback.log`;Screenshot
`output/playwright/privacy-host-enrichment-20260906/`. Neither equals true packaged acceptance.
- [x] **Host incremental repackaging**: `/private/tmp/ling-privacy-package-final.90JR0s/package/mac-arm64/Ling Stack.app` generated;
5 manifest checks, strict signature verification passed, but not installed/started. Ad-hoc QA only, not a notarized release package.
Desktop Node 19 file collection 134/134 (not all Nodes), independent preview renderer 28/28, a11y 3/3;
The latter two use simulated IPC, not real channel acceptance. The logs are located in the same temporary directory.
- [x] **Latest display incremental packaging** (2026-09-07): Duplicate file entry repair has been packaged with the latest build,
All 6 checks of `/private/tmp/ling-privacy-display-package.3chGBh/package-manifest.json` are true;
Strict codesign verification exit 0, resource path test 4/4. Web In addition to ASAR, the Web file tree was additionally checked.
- [ ] **Latest package real test harvest**: The new package is not installed/started, and the old manifest/hash or simulated screenshot cannot be used to claim that the packaged GUI is passed.
External Relay still needs to be explicitly confirmed by the user.

- [x] Host verification cannot downgrade visibility/sensitivity; references with the same identity shall be subject to the strictest mark.
- [x] Summary model input filters restricted text and citations by full section, public copies cannot be bypassed; Host original snapshot is not modified.
- [x] Normal/private/channel shares DTO privacy adaptation and content projection. The text, command, path, details and copy execute the same policy.
- [x] Canonical ref removes duplication and retains the strictest mark; restricted outcome retains the Host final state and localized security title, and does not display the model text.
- [x] Red → Green regression; Core/UI-core full scale 635/635, Web full scale 211/211, Daemon report special 85/85; build/type check passed.
- [x] Browser API fixture 10/10: public/restricted outcome, expand details, copy filtering, hover/focus and touch for three surfaces.
For simulation only, not pretending to be a real model or packaged GUI. Screenshot is located at `output/playwright/privacy-20260906/`.
- [x] The previous version of the privacy QA package has been installed; at that time, the source code package fingerprint, ASAR, Daemon bundle, and Web tree passed the four verifications; the old package can be restored and backed up.
This package does not contain the Host enrichment/hidden check increment in this section; it has been measured that two source code hashes are different from the old manifest.
- [ ] New QA package launch with real model case: Security audit rejects credential injection via FIFO and connects to relay.example.com; waits for explicit confirmation from user.
The pending credential delivery process has been stopped. The real history has not been changed, and the new client is not currently launched.
- [ ] Daemon still has 7 failures in total (1425/1432): channel command/open target ability binding, participant execute and callback publication.
Recorded in `output/privacy-daemon-full-tests-20260906.log`, special passages may not be reported in lieu of these gates.

Full fix, evidence, and current client status in `output/terminal-report-privacy-handoff-20260906.md`.
Pending design determination: No new design choices; test endpoint authorization pending. §6.2–§6.4 The full matrix remains unchanged and the whole remains unfinished.

### Report presentation and replication incremental verification (2026-09-06)

- [x] change/artifact fallback and real ref duplicate entry red → green: old implementation browser count=2, after revision count=1.
The helper is executed after privacy filtering and only removes redundant fallbacks, retaining different real refs, original identities, permissions and full path tooltips.
- [x] Web full volume 215/215; three session privacy/replication fixtures 10/10, save default hidden and hover display comparison screenshots.
Details `output/privacy-display-final-handoff-20260906.md`; All browser evidence simulation=true.
- [x] G-08 local long history/virtualization subset 4/4: normal 120/private 106/channel 121, anchor ≤4px,
synthetic 500-child root=1/nested=0/mounted≤48 preserved with keyboard/refresh.
- [x] G-08 local p95 (2026-09-07): 500-child expanded 20 times, final p95=29.5ms, maximum sampling mount 38 lines, root=1/nested=0.10/1,000/10,000 has been added to describe and read the projector/batch, worker RSS, and raw samples; do not treat pure projection row numbers as DOM numbers.
- [x] Performance root cause fix: Serial number lookup is changed from repeated full scan to selected revision index; the serial number of 1,000 entries reads 1,004,999→8,999.
At the same time, red→green completes the conflict verification of the newer revision moved into the occupied sequence number. UI-core 136/136, Web 215/215, long history/performance E2E 4/4.
See `.gstack/benchmark-reports/2026-09-07-benchmark.md` for complete methods, data, and limitations.
- [x] G-08 Actual DOM measurement of various scales (2026-09-07): The number of first/middle/last logical lines of ordinary messages 10/1,000/10,000 is complete,
3/3 Passed, the maximum large-scale mount is 17 lines/351 DOM; 3 scales of reading and command have also been sampled, and the original action ids are complete.
- [x] G-08 batch root window slice (2026-09-08): header/atomic children share root display rows,
Two levels of disclosure positioning, leadingItems, stable identity and revision/recycling retention are switched on. The original six scale red tests
Passed, 10,000 reads/commands. This expansion is 296/232 DOM, 22 fact lines, and the complete 10,003 lines are reachable from beginning to end;
Three scopes: positioning 3/3, original long history/500-child4/4, Web324/324, UI-core167/167. See the new handover for details.
All browser data is synthetic and not macOS model acceptance.
- [ ] G-08 All evidence joins complexity audit, packaged GUI, complete channel batch SSE acceptance is still not completed.
There are 6 existing message/report/reference assertion failures in the extended check, which have been reproduced with read-only source code coverage before modification, and are not eliminated due to batch green testing.
Evidence and itemized remaining list: `output/internal-chain-batch-root-handoff-20260908.md`.
- [x] New performance increment has been repackaged: `/private/tmp/ling-g08-current-package.bErO54/package/mac-arm64/Ling Stack.app`;
All seven manifest content checks are true, and strict codesign is passed; UI-core 136/136, Web 215/215, Desktop resource-paths 4/4.
This time, we only read back the existing build/test logs and did not run the test again. Package is ad-hoc QA, not installed/started, not real model/GUI accepted.
Source code fingerprint `d9b62abfcb532fc0e1988d09bb7db49994645566c53f05756c219818b8136e9f`,
The manifest is located in the same temporary directory; subsequent document integration in this round is not in the historical source code fingerprint, which does not mean that the new Q&A/sandbox has been compiled.

Pending design determination (updated on 2026-09-08): Internal batch/N03/MCP/common private chat complete link range has been authorized,
No longer confirm by number of files. Batch local, N03 request/Pi execution and system continuation are wired,
Internal storage/restore/share display of terminal assistant publication and normal fork
Freeze/standalone acceptance/real Pi SDK preparation hooked up and returned; other Runner boundaries,
Packaged/complete acceptance of the fork and terminal publication is still pending;
External Relay, T2-B and AR scopes continue to be pending separately.

### U3 answer continues: Atomic input seed (2026-09-09)

- [x] The first delivery claim is the same as the transaction frozen structured question/accepted answer/checkpoint, and is bound to the unique successorRunId;
Keep the original WorkUnit/Turn/participant/workflowStep, do not create a new Turn, do not modify the old input, and do not add a new SQLite table.
- [x] Three surfaces, stored Task/workflow ownership, two connection competition, reopen/lease re-acquisition, COMMIT rollback, damage rejection,
Historical assignment freeze and cancel retention audit; error classification and text/Host metadata hierarchical verification both have regressions.
- [x] Seed project 27/27, related questions and answers 174/174, Core 824/824; Daemon 1675/1682, the original 7 fail set remains unchanged.
Core/Daemon build and Web typecheck passed, code and evidence can be found in `output/user-input-continuation-seed-u3-handoff-20260909.md`.
- [ ] prepared request/execution, unique successor Run/Attempt atomic binding, current fence, receiver ACK and crash lookback.
The existing seed is not equal to applied; a normal new run entry still creates a WorkUnit and cannot be directly used as a Q&A continuation entry.
- [ ] U2 Host safe stop, scheduling/resumption offload, U4 API/controller/shared answer window and macOS true model/GUI full matrix.

There are no new pending designs for this slice; the existing external Relay, T2-B and AR selections remain pending and are not answered by the internal link authorization.
The overall goal is not yet complete, and local storage testing is not used as a substitute for actual connection, client or multi-agent acceptance.

### U3 preparation: Atomic Run creation basics (2026-09-09)

- [x] Ordinary Run creation and internal joined primitive share transaction implementation, and Run/Turn/selected skill audits are submitted together.
Fixed audit failure leaving Run's half-commit window, rollback exception coverage, and snapshot reentry to modify the creation identity.
- [x] The internal joined method does not send a model request, does not create an Attempt, does not submit the caller transaction, and does not write the answer applied;
No public continuation interface will be added, orchestrator's duplicate guard will not be released, and SQLite tables will not be added.
- [ ] The subsequent coordinator must still add seed/prepared input, complete fence, unique successor Attempt,
The current pointer to the original WorkUnit/Turn/Task/step is turned on and verified for recovery along with the real receiver ACK.

See `output/user-input-run-creation-transaction-u3-handoff-20260909.md` for complete evidence.
This is the actual creation of link repair and U3's pre-capabilities, not a complete Q&A continuation that has been completed.

### U3 Runner receiving boundary (2026-09-09)

- [x] First supplement the life cycle design §4.2, then add `onPreparedInputAccepted`, and independently receive helper and adapter wiring.
After the SDK input is matched and before the prompt, the return value is immutable Run/Attempt/task/fingerprint; it is not returned during the preparation phase.
- [x] The host does not prompt before returning, and the rejection/cancellation/late callback does not continue to execute; freezing the baseline prevents fingerprints from being rewritten and recalculated during the callback.
Subsequent model failures still fail. Multiple rounds of tools are only received once, and concurrent execution does not pollute each other. After reconstruction, the Host will be given the same idempotent identity.
- [x] Original 12 red tests 1 pass/11 fail; final Runner 148/148, Electron embedded Node special project 37/37;
Runner/Daemon build passed. See the handover document for complete intermediate results, environment failures, and Daemon revalidation.
- [x] Daemon rechecks 1675/1682 using independent temporary configuration/workspace, original 7 failed name sets added=[], removed=[];
Port/database startup errors in restricted environments were not treated as code regressions, and the failure record was not erased.
- [ ] Host unique successor/prepared refs atomic admission, complete fence + durable receipt/ACK, applied/resumed,
Receiver restored and triple surface wiring. The success of the callback does not mean that the model is sent or the task is successful, and the existence of the interface does not mean that the product has been consumed.
- [ ] U2 all executor stop certificates, U4 entry/answer window, original 7 Daemon and 6 Web E2E, macOS true model/GUI are still retained.

Evidence: `output/user-input-runner-receiver-u3-handoff-20260909.md`. The real database has not been submitted, packaged or modified.
There are no new user options for this slice; full descendant ownership/production writeback mechanisms and external Relay/AR remain pending.

### T2-B execution copy and seven channels failed to end (2026-09-09)

- [x] The user has allowed verification of execution copies, controlled writeback and descendant stop; overwriting the verification scope pending record of T2-B above,
It does not represent technical acceptance, nor does it represent external Relay, AR or new system deployment options.
- [x] Seven channels failed and re-run 7/7 fail. It was confirmed that five channels were blocked when starting the access control in the same run_command.
The other two items lack independent Host open capability and natural language command target binding respectively. Assertions may not be deleted or skipped.
- [x] Temporary execution copy/change proposal prototype has been added; real machine hard link protection, source directory write rejection, small Node subcommand and product approval.
Fixture writeback only demonstrates single-file replace, frozen output, and conflict rejection, not product release or multi-file atomic commit.
- [ ] Complete descendant stop: The actual detached descendants are still writing copies after the leader is canceled; the required test remains fail.
- [ ] Native directory FD, input read authorization, dependency and symlink support, concurrent writeback journal, crash recovery and permission wiring.
- [ ] Restore seven forward channel scenarios, full regression, and project/multi-agent acceptance for real macOS Apps.

See `output/native-sandbox-t2b-copy-validation-20260909.md` for the fixed Codex source code, exact results, and limitations.
This verification did not modify the product source code, SQLite, QA App, or Git index; the full federation target continues to be active.

### U3 Host admission/durable ACK (2026-09-09, current increment)

This section updates the previous unfinished items in U3 seed, Run creation, and Runner slices; old test numbers remain only as a historical baseline.

- [x] Immutable persistence, parent reference and claim verification of request/execution; no new tables are added and no credentials are saved.
- [x] Unique successor Run/Attempt, original WorkUnit/Turn/Task/step current pointer, full fence and resuming atomic commit.
- [x] Pi receiver → Atomic ACK of Host receipt / applied / resumed, repeated reception must not request the model again.
- [x] stored Task, workflow step, cancellation/archiving, independent approval, dual connection contention, COMMIT rollback and damage rejection specialization 48/48.
- [x] Final Core 882/882; Daemon 1683/1690, original 7 failed names added=[] / removed=[]; Electron embedded Node special project 48/48.
Core/Daemon build, Web typecheck and diff whitespace all pass. Electron runtime testing is not a GUI.
- [x] Daemon builder that generates real prepared requests from seed: completion status is updated in the next section.
- [ ] Real prepared execution builder; execution configuration/valid options parsing is still not connected, fixture cannot be implemented as a product.
- [ ] Current permissions/resources/start CAS, real orchestrator/scheduler consumption, crash review and lost execution processing.
You cannot just plug the new helper into the old entrance: the old entrance will create a new WorkUnit, and repeated startup failures cannot accidentally damage legal execution.
- [ ] U2 full executor stop, U4 API/shared window, original 7 Daemon/6 Web E2E, T2-B and macOS true model/GUI acceptance.

Evidence: `output/user-input-host-admission-u3-handoff-20260909.md`. No stage/commit/push, no changes to real data or QA App.
No new internal design decisions have been added; the original pending for future full lifecycle/production writeback, external Relay/AR remains. The overall goal was not achieved.

### U3 request build and SDK receive joint verification (2026-09-09, current increment)

- [x] Three surface requests are built from frozen seed with the same Run event; retain WorkUnit/Turn/Task/participant/step,
typed operation ownership, provider identity and original sourcePolicyIntent, old approvals and credentials are not copied.
- [x] Explicit rejection due to lack of source input, history interruption, budget overrun, permission or provider drift, cancellation/lease expiration; ordinary new Run entry
Reject answer continuation to prevent incorrectly creating a WorkUnit.
- [x] Original request for project 29/29; joint SDK received project 14/14, after the real builder reads the SQLite answer,
The first request of the SDK is word-for-word consistent with the frozen content; Markdown, restart, new topic isolation, repeated reception and ACK failure are all covered.
- [x] Merge readiness and directed testing of replica prototypes 65/65; Electron inline Node union 43/43; 0 skip.
- [x] Daemon finally 1718/1725, original 7 fail name added=[] / removed=[]; Web typecheck, Daemon build passed.
- [ ] Real execution builder/current provider+MCP+Skill+Memory+policy Valid Runner options for revalidation and freezing.
The runtime Memory/Skill in the original execution SDK system prompt has not been completely reused, and new history or new recall cannot be used to pretend to be restored.
- [ ] coordinator startup CAS, resource ownership, real scheduler, restart/disconnect recovery;
This round of testing still manually combines the execution plan/startup state, not the implementation of these product links.
- [ ] Original 7 Daemon and 6 Web E2E failed, U2 full executor stopped, U4 API/shared window, T2-B,
H1/H2/H4, SK/AR, external adapter, and macOS packaged full 20 models/real models/screenshots are still retained.

The original seven root causes and the latest full results can be found in `output/user-input-prepared-request-u3-handoff-20260909.md`.
This increment has not been submitted, the QA App has not been changed, and the Agent has not been scheduled; no new internal design decisions have been made, and the overall goal has not yet been completed.

### U3 three surface source input unified capture (2026-09-09, current increment)

- [x] Extract the original normal SDK input capture/read/restore/Memory eligibility into a shared module; normal retains the parent reference/CAS.
- [x] All actual Pi source Run captures real SDK input and persists `runnerExecutionInput` before execution, retaining runtime appends
Memory/Skill text and valid tool definition; normal/private chat/channel share the same connection and do not accept external forged input.
- [x] Recheck the current provider/MCP/Memory/runner after SDK/sandbox await, and then parse the current Host policy; do not restore the old authorization.
- [x] Special project 27/27; Electron embedded Node integration 70/70; Real local Pi SSE creation/collaboration/continuation chat saving 3/3;
Daemon1728/1735 (the original 7fail name remains unchanged), build/Web typecheck/diff check PASS.
- [ ] U3 source snapshot consumption and execution builder: The original request builder still needs to read the actual source SDK task/append text,
Completely freezes the new Run's effective options and ensures that the second Q&A can still continue from the successor's actual input.
- [ ] Dedicated coordinator/startup CAS/resource/fence, U2 full executor, U4 window/API, original 7/6 failure, T2-B,
H1/H2/H4, SK/AR, external adapter, macOS packaged20 case/real model/screenshot remain unfinished.

Evidence: `output/run-source-prepared-input-u3-handoff-20260909.md`. No changes to the Git index, real data or QA App;
There are no new interior design decisions. Descendant lifecycle/production writeback and external Relay/AR original pending remains, and the overall goal remains active.

### Seven closing increments: Structural failure of Host's ability to open (2026-09-09)

- [x] Fixed capability missing being falsely reported as ready/clarify; persistence blocked by source,
The lack of execution capabilities does not require the user to repeatedly fill in the file content, nor does it require downgrading through bash/reading tools.
- [x] Full binding verification before capability determination; retain malformed/source/owner/path/graph rejection.
- [x] failed decision does not enter ordinary reply fallback when writing fails; SQLite reopens to complete the same blocker.
Concurrent replay maintains one item/decision, and subsequent new turns are not contaminated.
- [x] 10/10 New test (including real Pi + native HTTP/SSE); Daemon full 1738/1745, 7 fail, 0 skip; build/diff check PASS.
- [ ] Independent Host opening tools, independent authorization, actual opening receipts and the original positive acceptance of item 2 have not yet been completed.
- [ ] The remaining six items, T2-B, U2/U3, three sessions and macOS packaged/real models/screenshots are still not complete.

Evidence: `output/channel-host-open-blocker-handoff-20260909.md`. Do not regard the error path as having been repaired
Opening the ability has been completed without removing the original seven tests. The safety contract for native descendant stop/production writeback remains unchanged;
Using best-effort to cancel or add a new isolated operating environment is an architectural change to be confirmed and will not be selected in this round.

### Seven closing increments: Independent Host tool bridging (2026-09-09)

- [x] Closed catalog/input validator, independent Pi extension, Host reserved name, gate before and after execution,
durable approval ID, cancellation and failure propagation; actual SDK preparation/tooling lifecycle regression.
- [x] Non-secret Host schema enters actual prepared input; revoke/replace rejected, new capabilities or old grants are not inherited.
- [x] Independent `host_capability` approval/action/target; SQLite approval and recovery payload read back; reuse existing
dynamicToolCall does not forge MCP/Bash facts and does not add renderers or database tables.
- [ ] Host executor/current capability discovery and intersection of three surface permissions, production dispatcher wiring, typed open
operation/effect/evidence, actual viewer receipt. The binder is still blocked, and the original item 2 has not yet passed.
- [ ] Original seven forward scenarios, macOS command cancellation guarantee pending, U2/U3/U4 remaining links and real model/App/screenshots
Keep the original range and cannot be checked because the base layer has passed.

Evidence: `output/host-capability-bridge-handoff-20260909.md`. This is not a reimplementation of Section 9 Error
prompt, but instead fills in the protocol base of the real tool afterwards; schema registration or approval is not treated as an open file.

The following is still a historical review record. It is not the result of re-running gstack this round, nor does it prove that
The current combined WIP is passed. 2026-09-05 The completion determination after this three-document verification will be based on §6.2–§6.3.

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | Not running, this round is the closure of the confirmed engineering design |
| Codex Review | `/codex review` | Independent 2nd opinion | 0 | — | Not running |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | ISSUES_OPEN (PLAN) | 4 P1 implementation gates still open: capability callback, surface cutover, recovery/fan-in, packaged macOS |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | Not running; the Codex-parity visual contract has been written into the v3.7 specification in this round |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | Not running |

**VERDICT:** DESIGN UPDATED — v3.9.1-final has unified five authoritative documents and added component-level component tree,
renderer props, state ownership, source-ref lineage, dedicated viewer, unique surface cutover, atoms
recovery/fan-in and execution board. The implementation is not yet complete,
Codex-parity can only be completed after clearing 4 P1 gates according to evidence integration through packaged acceptance.

**OUTSIDE VOICE:** skipped; no new external architecture suggestions are introduced in this round, Codex is only used as a recorded information architecture
refer to.

NO UNRESOLVED DECISIONS

2026-09-09 Pending verdicts for the current increment: The above English verdict is only a historical review record.
The implementation mechanism of the macOS native descendant stop/writeback contract still needs to be confirmed; it has not been approved to be weakened to best-effort in this round.
No new isolated operating environments have been approved either. Deferring this selection will continue to block the original five command acceptance and strict U2 stop credentials.
