# Ling Typed Transcript: Codex style unified session detailed design

Status: normative design v3.9.1-final (extends the v3.9 contract); implementation in progress. The historical implementation sequence pass record does not prove the current combined WIP; single root window, pending ordering and effective-attempt modifications still need to be re-inspected this round, and the real cases and evidence of packaged macOS have not yet been accepted
Date: 2026-09-01
Design revision: unified viewport and root display model 2026-09-05 (component, scope, depth-1 child rows and non-compatible entries are locked)
Design baseline: `origin/main` @ `ebfadd1b` (historical design baseline; current implementation/test SHA is subject to this round of build manifest)
Scope: normal conversation, teammate private chat, channel root/topic/branch, depth-1 sub-Agent, macOS client
Owner: Conversation UI, conversation-ui-core, daemon runtime maintainers

Execution-entry increment (2026-09-06): [Native query capability integration solution](plans/channel-execution-capability-integration-plan.md)
Incorporated into current implementation plan, has not yet been implemented. It supplements the execution entry and does not replace the factual, contextual and complete authority of this document.

This file is the only data and semantic specification for typed transcript. For visual details see
[Conversation Codex-Parity Visual Specification](conversation-codex-parity-visual-spec.md),
See component tree, renderer props, state ownership and migration boundaries
[Conversation Codex-Parity Component Detailed Design](conversation-codex-parity-component-detailed-design.md),
See engineering steps
[Codex-style Typed Transcript Implementation Plan](plans/conversation-codex-style-transcript-implementation-plan.md).
For the persistence topology of channel/Topic/Branch, see
[Channel Conversation Continuity v2](channel-conversation-continuity-v2.md); surface vocabulary is defined by
[Conversation Surface Taxonomy](conversation-surface-taxonomy.md). These documents define storage and routing
Boundaries; this document only defines how they are projected into the same typed transcript.
The old version of the solution remains in Git history and is no longer used as an implementation entry point. Component-level snapshot boundaries, exhaustive renderer
For the implementation interfaces of registry, EvidenceFold algorithm and surface adapter, see Component Detailed Design §5.1–§5.2, §10.1,
§15 and §25; these interfaces do not change the fact, lineage, completion, or recovery authority defined in this document.

## 1. Goal

Ling's sessions should be as quiet, clear, and resumable as Codex, while preserving Ling's SQLite history,
Multi-agent collaboration and approval boundaries. Users can answer three things right from the first screen:

1. What was said (Markdown narrative);
2. What actually happened (Host facts);
3. Do I need to process the next step (approval, failure, blocking or retry).

### 1.1 One sentence design

A vertical timeline carries all content; the model only writes document narratives, and the Host only writes fact lines with lineage;
The same action is updated in place during `start → update → end`. After completion, it will converge to one line by default. Only when needed
Expand details only after processing status. Ordinary conversations, teammate private chats, channels and depth-1 sub-Agents are just the same timeline
Different scope/chrome, not different rendering systems.

### 1.2 Observable results of Codex-parity

After the implementation is completed, any user action should be able to form the following minimum closed loop on the first screen:

```text
Narrative: I will inspect parser.ts first, then run the tests.
Fact:      ▣ Run pnpm test · Working
Fact:      ▣ Ran pnpm test                         [⌄]
Result:    An execute turn closes with a structured `terminalReport`; it must not copy the command line,
           and an optional final `agentMessage` may only add narrative rather than repeat the facts.
```

"Simple and beautiful" is not a screenshot style, but four testable invariants:

1. The document lane does not contain fact cards; the fact rail only displays `icon + action + target + non-success status + optional disclosure`.
2. The same `actionId` has only one owning row; the update only changes `revision` and does not append the second row.
3. Success history is folded by default, `running/waiting/failed/blocked` is used to increase visual weight.
4. The three surfaces are the same as the `rendererKey/kind/status/order` of the sub-Agent. The difference only comes from chrome,
policy and participant rail.

Target information flow:

```text
SQLite durable records + Host events + SSE deltas
             │
             ▼
       scoped canonical snapshot
             │
             ▼
  pure projector (ordering, lineage, attempt, owner)
             │
             ▼
       atomic typed items
             │
             ▼
 reversible display batches (optional)
             │
             ▼
 ConversationTimeline + one renderer registry
             │
  normal / private / channel / topic / branch / child
```

### 1.3 Implementation definition of "simple and beautiful"

v3.7 translates aesthetic requirements into three acceptable levels to prevent implementers from using different cards and copywriting to explain each one.
"Like Codex":

```text
document lane  = narration and Markdown, preserving paragraphs, lists, code, and path structure
fact rail      = real actions, one line expressed as icon + action + status + one disclosure
shell chrome   = header / EnvironmentPopover / Composer，does not own historical facts
```

When implemented, it must simultaneously satisfy:

1. A surface has only one `ConversationFeedViewport` scroll owner; document lane, fact
rail and nested rail are just semantic groupings of the same DOM flow and cannot be turned into left and right columns or a second history panel.
2. The same `actionId` has only one owning row. `tool_update`, SSE reconnection and daemon restart
Only update the `revision/status/detail` of this row and do not create the "Start/Finish" cards.
3. The success history converges by default, and details or operation controls are added only when in progress, waiting, failed, canceled and blocked;
Color is only an auxiliary, text and icon always fully express the state.
4. Normal, private chat, channel and sub-Agent use the same item union, projector, batch function and
renderer registry. surface can only change shell chrome, policy and participant rail.

Therefore, "square message on the right", "repeated summary under Composer" and "sub-Agent garbled code or only ready text" all belong to
Contract violations, not visual preferences that can be patched locally by CSS.

### 1.4 v3.9.1-final implements lock (one-page contract for starters)

This set of rules is the first input for implementation and code review. Later chapters provide derivation and bounds but may not be reinterpreted
Owner, sequence or completion authority below. The development phase allows one-time destruction of old unreleased rendering contracts: old unreleased rendering contracts are not retained
WorkCell renderer, double writing, feature flag or the second path of "compatibility first".

#### 1.4.1 Unique data flow

```text
SQLite conversation_items + RunEvent/ExecutionAction + Approval/Artifact
                              + SSE delta
                                      │
                                      ▼
                         TimelineSourceSnapshot
                                      │  scoped coverage/cursor
                                      ▼
                               EvidenceFold
                         actionId/revision/fence
                                      │
                                      ▼
                     CanonicalTranscriptProjector
                  owner/attempt/order/lineage/result join
                                      │
                                      ▼
                         atomic TimelineSnapshot
                                      │
                                      ▼
                      reversible display projection
                         (command/exploration batch)
                                      │
                                      ▼
                    ConversationTimeline + registry
```

Each layer only does one thing: source reads facts, fold folds the life cycle, and projector generates atomic items and batches.
It only does display compression, and Timeline only renders. React does not read raw source; surface does not sort, splice or judge
Completion; batch does not participate in completion, retry, fan-in or context; Composer/Popover/Right Dock
Not owning historical facts.

#### 1.4.2 Three levels of naming and an owning row

```text
wire kind（snake_case）
  -> contract adapter
projection kind（camelCase closed union）
  -> renderer registry
stable rendererKey（dotted key）
```

All fact items must have `actionId + runId + attemptId + participantId + workflowStepId`
(`workflowStepId=null` means that the Host explicitly has no step) and `sourceRefs`. Same `actionId` in
There is only one owning row in `tool_start → tool_update → tool_end`, SSE reconnection and daemon restart;
Only update `revision/status/detail`. Late, duplicate, or conflicting events enter audit/diagnostic,
The final state must not be reopened or a second line appended.

#### 1.4.3 Unify timeline and visual recipes

```text
ConversationSurfaceShell
├─ Header（title, participant, policy hint）
├─ ConversationFeedViewport       only overflow-y/scroll owner
│  └─ ConversationTimeline         normal document flow
│     ├─ document lane：user/agent/reasoning/plan/Markdown
│     ├─ fact rail：command/file/tool/approval/protocol
│     ├─ result：the only terminalReport for the execute turn
│     └─ nested rail：depth=1 sub-Agent, same registry
├─ EnvironmentPopover              displays only two lines for the active action
└─ Composer                        input, stop, retry, and approval controls
```

The text of the document is left-aligned and has no bubble cards; the user message track is on the right, the avatar is on the right side of the text, and the Agent avatar is on the right side of the text.
The narrative/factual track is on the left. The three conversations are laid out according to the same sender rules, and no empty columns are retained when there is no avatar; with independent authors
The user row of the column retains three lines: author/text/action. Sharing a component does not mean canceling the left and right position of the sender. fact row
Use `icon + action verb + text status + a
disclosure`; successful history converges by default, while `Working/Waiting/Failed/Blocked` increases visual weight but does not
Change row type. The code retains line breaks and indentation; the model path only displays basename + icon + tooltip/copy, only
A source ref with Host capability is required to open a file, diff or artifact. Any row/detail must not
Create a second vertical scroll container.

The display positioning of historical `missing_anchor` is separate from the canonical sequence: the adapter can only parse authenticated
Run/Turn/user message relationship, output `diagnosticId → afterItemId`; by shared snapshot projection
Place them uniformly before batching, and cannot be sorted by private chat or channel. Stay in place when there is no single reliable relationship.
This positioning does not fill in the Item, change the fact sequence/sourceRefs, or turn the diagnosis into a success action.

#### 1.4.4 Reply, execute and multi-Agent

```text
reply turn
  └─ agentMessage(presentationRole=reply_result)

execute turn
  ├─ narration（may contain multiple agentMessage/reasoning/plan items）
  ├─ atomic Host facts（command/file/tool/approval）
  └─ outcome slot：Finalizing → terminalReport | diagnostic(blocked)
```

`execution_summary`, plan progress, batch number and "I will execute/ready/done" are all narrative or auxiliary
Information that does not prove completion of an action or task. `terminalReport` Only read by Completion Gate atomic
Publish once after evidence; fan-in only has all required participant evidence present, or missing ones.
Settlement is allowed only if it is structurally blocked.

The sub-Agent is `subAgentActivity` participant span, not another set of chat products. child narration
Yes `agentMessage`, child command/file/tool reuses exactly the same renderer; only adds participant
label, 1px rail and 8px inset. The maximum visible depth is 1, depth=2 output
`diagnostic(nested_depth_exceeded)`, does not create a third Timeline or scroll area.

#### 1.4.5 The only difference between the three surfaces

normal, teammate-private, channel root/topic/branch resolve to their respective real
`LingThread.id`; depth-1 child does not create a new visible Thread, but reuses the parent's real
`LingThread.id`, and then use `participantId + parentItemId` to form the child scope. Both load the same
`TimelineSnapshot`, call `mountConversationTimeline` once.
The only differences allowed are title,roster,topic/branch chrome,participant rail,permissions and callback
Availability; `itemKinds/order/status/rendererKey/disclosure/row geometry/scroll owner` required
same. Topic/Branch does not copy parent transcript; may not use `channel:<id>`, `topic:<id>` or
The message id acts as a transcript thread.

#### 1.4.6 Implementing gates

```text
contract gate contract + fixture
  → evidence integration evidence fold + invalidation
  → canonical projection atomic projector + reversible batch
  → shared rendering shared Timeline + Host viewer
  → surface migration normal/private/channel/topic/branch/child cutover
  → recovery and completion approval/retry/reconnect/restart/fan-in recovery
  → packaged macOS real UI evidence
```

The gates are closed sequentially, any layer failure is returned to that layer for repair, and cannot be masked with CSS, screenshots, or model text. packaged acceptance
Only if each case also has `simulation=false`, build hash, screenshot, semantic-state, lineage
and desensitization log. Windows is not included in this round of acceptance.

#### 1.4.7 Codex parity start-up lock (2026-09-01)

This is the final short contract for implementers: Ling draws on Codex's item layering and renderer division of labor, but does not copy it.
Codex provider session, TUI or storage table. All surfaces and children follow the same chain:

```text
Host/SQLite facts
  -> typed adapter (wire kind converted once)
  -> EvidenceFold（actionId + revision + terminal fence）
  -> CanonicalTranscriptProjector（scope/owner/attempt/order）
  -> atomic typed items
  -> optional reversible display batch
  -> ConversationTimeline + exhaustive renderer registry
```

Must meet both:

1. `userMessage/agentMessage/reasoning/plan` only enters document lane; paragraph, list, fenced
Code, paths, and links retain Markdown structure and are not flattened onto one line.
2. `commandExecution/fileChange/exploration/typed tool/approval/protocol` Host-only
evidence generates fact rows; the first screen is fixed to `icon + action + text status + one disclosure`.
3. `execute` There is only one turn `terminalReport`; `reply` There is only one turn
 `agentMessage(presentationRole=reply_result)`. Composer, EnvironmentPopover, Right
Neither outcome owner can be copied by the Dock.
4. normal/private/channel/topic/branch uses real Thread; child uses parent Thread + participant
span, depth only allowed is 1. The child's narration, command, file, and tool reuse the same registry and cannot
Create a child feed, child virtualizer, or second scroll owner.
5. batch only changes the display density, does not drop SQLite, does not change `contextSegmentId`, and does not participate in completion/
 fan-in/retry/approval.
6. Switch directly to the new contract during the development phase: legacy renderer, dual-write, feature flag or fallback are not retained
JSX. Old lines that cannot be completed by lineage only become `diagnostic(blocked)` through the strict adapter.

If the implementation proposal violates any of the clauses, this document, detailed component design, and visual specifications must be changed before changing the code; it cannot be done in a certain
Temporarily add a second set of renderers to the surface.

#### 1.4.8 Codex-style content contract (directly refer to the table when implementing)

`agentMessage` is not a string that must be rendered as a whole, but a document part that maintains order.
sequence. This way ordinary text, lists, code and paths can be formatted correctly without "looking like
command" without crossing the Host fact boundary:

```ts
type DocumentPart =
  | { readonly kind: "paragraph"; readonly markdown: string }
  | { readonly kind: "list"; readonly ordered: boolean; readonly items: readonly string[] }
  | { readonly kind: "quote"; readonly markdown: string }
  | { readonly kind: "code"; readonly language: string | null; readonly code: string }
  | { readonly kind: "pathCandidate"; readonly basename: string; readonly fullPath: string };

type AgentMessageItem = {
  readonly kind: "agentMessage";
  readonly presentationRole: "narration" | "reply_result" | "execution_summary";
  readonly parts: readonly DocumentPart[];
};
```

Fixed conversion rules:

1. The Markdown parser only produces `DocumentPart`; it cannot create `commandExecution`, `fileChange`,
`mcpToolCall` or `terminalReport`.
2. fenced code preserves original newlines and indentation, unclosed fence uses safe plain-mono during streaming
renderer; upgrade in place after receiving the closed fence without generating a second message.
3. The path candidate is non-executable by default `pathCandidate`, only basename, file icon, tooltip and
copy; only `trustedSourceRef` signed by Host can trigger `open_file/open_diff/open_artifact`.
4. `commandExecution`, `fileChange`, `exploration`, typed tool and approval must be provided by
`RunEvent`/`ExecutionAction`/Approval/Artifact is generated and carries complete lineage; the model description only
Can be used as an adjacent document description.

The target output of the same turn is as follows, subsequent implementations and UI fixtures must be based on this:

```text
DocumentBlock  I will inspect parser.ts first, then run the tests.
FactRow        ▣ Run pnpm test · Working                         [⌄]
FactRow        ▣ Ran pnpm test                                  [⌄]
ResultRow      ✓ Result · Succeeded · 2 files changed · 3 checks  [⌄]
```

The sub-Agent only adds a layer of participant rail, and the content is still rendered by the same registry:

```text
NestedRail  QA
  DocumentBlock  I will review the test output.
  FactRow        ▣ Ran pnpm test                                 [⌄]
```

If the child only has "I will execute" or `ready` text but no Host evidence, it cannot be rendered as a success fact.
Only enter `diagnostic(blocked)` and leave the fan-in waiting/blocked. This rule simultaneously constrains normal,
private and channel to prevent the sub-Agent from having another set of chat semantics.

## 2. Make it clear what not to do

- Does not copy the Codex's provider runtime, session schema, TUI, or color palette.
- Do not add `session`, `batch`, `activity_summary` SQLite tables.
- Do not write summary, batch membership or UI disclosure back to `conversation_items`.
- Don't use a model's "ready/done/I'll do it" to prove that a command, file, teammate, or task has been completed.
- Compatible renderers for unreleased old clients are no longer maintained. Old SQLite rows are still readable; shown if fields are missing
`diagnostic(blocked)`, the default value must not be guessed.
- Each surface is not allowed to classify text, sort SSE, spell command logs, or judge completion on its own.
- The target of this round of acceptance is packaged macOS; Windows is not within the scope of this design.

## 3. Codex reference boundary

| Codex principles | Ling implementation | No copying |
| --- | --- | --- |
| typed turn items | closed `ConversationTimelineItem` union | Codex protocol/session table |
| item-specific renderer | exhaustive renderer registry | Codex TUI/keyboard layout |
| active cell in-place update | `actionId` + monotonic `revision` | provider private event protocol |
| Markdown and command cell separation | document lane + factual rail | Single-Agent assumption of Codex |
| completed history collapsible | reversible command/exploration batch | persistent batch line |
| child activity can be nested | `depth=1` of the same registry | second set of child chat/session |

The only ling-specific increments are participant span, fan-in, approval, trusted file/diff
Host action and environment popover; they still use the same item grammar.

## 4. Four hard borders

### 4.1 Factual authority

```text
agentMessage / reasoning = model narration
RunEvent / ExecutionAction = actions observed by the Host
Artifact / Approval / ParticipantSpan = traceable facts
TerminalReport / fan-in = conclusions from atomic facts
```

Models can say "I've run tests", but only with full lineage
`commandExecution(status=succeeded)` can prove that the test is successful. In the absence of evidence, it must be
`diagnostic(blocked)`, cannot add a line of success summary.

### 4.2 Projecting authority

`CanonicalTranscriptProjector` is a pure function. The input is a snapshot that has been merged by scope, and the output is
Atomic typed items. It can verify scope, anchor, order, attempt, owner and revision,
But it cannot read SQLite, make network requests, call providers or modify status.

#### 4.2.1 Anchor envelope deduplication

`tool_call`, `tool_result`, `approval_request`, `approval_decision`, `artifact_ref` and
`operation_state` etc. durable lines are just canonical anchors, not second visible facts. As long as the same
`conversation_item` already has owning `ExecutionAction` or supplemental typed evidence,
The projector must suppress the second rendering of the original envelope; only one owning row remains in the main timeline. If envelope
There is no verifiable owner and cannot be discarded silently. Instead, a `diagnostic(blocked)` is output to clearly indicate the missing
action, approval or artifact lineage. In this way, "request/result/summary" will not be stuck into three duplicate records, nor will
Cover up missing facts with hidden CSS.

```text
unmatched envelope
  -> diagnostic(blocked)
matched by action/supplemental evidence
  -> suppress envelope + render one typed owning row
```

Deduplication only targets the owner relationship of the same canonical item, not text, timestamp, command string or
display batch guess; SSE reconnection, retry and daemon restart are still merged according to `actionId + revision`.

### 4.3 Rendering authority

Normal, private chat, channel root/topic/branch and sub-Agent all call the same
`ConversationTimeline` and registry. surface adapter only provides scope, policy, shell
chrome and Host callbacks, may not re-register renderers, reorder, or add a second completion card.

### 4.4 Demonstrate optimization authority

`commandBatch`, `explorationBatch` are reversible wrappers in memory. They do not change atomic facts,
context semantics, approval results, retry selection, TerminalReport or fan-in.

## 5. Canonical item contract

### 5.1 Discriminant

```text
userMessage | agentMessage | reasoning | plan
commandExecution | exploration | fileChange
mcpToolCall | dynamicToolCall | collabAgentToolCall
approval | imageView | contextCompaction | protocolEvent | subAgentActivity
terminalReport | commandBatch | explorationBatch | diagnostic
```

New kind must be added in the same change: contract, registry entry, semantic selector,
component test, E2E fixture and document mapping. Unknown kind can only fall into blocked diagnostic.

The implementation layer first defines the closed kind union; the renderer does not accept any string:

```ts
type ConversationTimelineItemKind =
  | "userMessage" | "agentMessage" | "reasoning" | "plan"
  | "commandExecution" | "exploration" | "fileChange"
  | "mcpToolCall" | "dynamicToolCall" | "collabAgentToolCall"
  | "approval" | "imageView" | "contextCompaction" | "terminalReport"
  | "protocolEvent" | "subAgentActivity"
  | "commandBatch" | "explorationBatch" | "diagnostic";
```

### 5.1.1 Codex item comparison table

Ling only draws on Codex's item layering and dedicated renderer, and does not reuse Codex's sessions or providers.
protocol. The following lookup table is the only naming mapping implemented; `source of truth` represents where the facts come from,
`completion authority` represents what proves completion.

| Codex item | Ling kind | renderer lane | source of truth | completion authority |
| --- | --- | --- | --- | --- |
| `userMessage` | `userMessage` | document | `conversation_item` | item durable accepted |
| `agentMessage` | `agentMessage` | document | `conversation_item`/stream | Only expresses narrative, does not prove actions |
| `reasoning` | `reasoning` | document | safe summary | Does not prove action or completion |
| `plan` | `plan` | structured document | durable plan step | Only update plan nodes |
| `commandExecution` | `commandExecution` | fact rail | `RunEvent`/`ExecutionAction` | exit/status/evidence |
| `fileChange` | `fileChange` | fact rail | `ExecutionAction` + artifact/diff | file/diff evidence |
| `mcpToolCall` | `mcpToolCall` | fact rail | typed tool event/result | tool result evidence |
| `dynamicToolCall` | `dynamicToolCall` | fact rail | Host dynamic-tool event | Host result evidence |
| `collabAgentToolCall` | `collabAgentToolCall` | fact rail | delegation event + participant span | participant evidence |
| `subAgentActivity` | `subAgentActivity` | nested rail | participant span + child items | child atomic evidence |
| `imageView` | `imageView` | fact/document | image/artifact ref | artifact existence |
| `contextCompaction` | `contextCompaction` | document marker | context snapshot | snapshot persisted |
| Ling `TerminalReport` | `terminalReport` | result document | committed TerminalReport + final-result Item | Completion Gate + publication barrier |

Ling-specific `exploration`, `approval`, `protocolEvent`, `commandBatch`,
`explorationBatch` and `diagnostic` still enter the same registry; they express read, control, and
Channel protocols, reversible display optimizations, and failure diagnostics must not masquerade as Codex's `agentMessage` or
`commandExecution`.

### 5.1.2 Naming boundaries for wire kind, projection kind and renderer key

To realize that there are three sets of names at the same time, they must be converted at one time at the adapter, and each surface cannot be guessed by itself:

```text
SQLite / API wire kind（snake_case）
        -> contract adapter (validate and complete source/lineage)
Timeline projection kind（camelCase）
        -> renderer registry key (stable dotted key)
```

| Layers | Examples | Responsibilities | Prohibitions |
| --- | --- | --- | --- |
| durable wire | `assistant_message`, `terminal_report`, `tool_call` | Persistence contracts for SQLite and daemon/API | Handed directly to React renderer |
| timeline projection | `agentMessage`, `terminalReport`, `mcpToolCall` | closed union of `CanonicalTranscriptProjector` | surface adds its own string kind |
| renderer key | `message.document`, `result.terminal`, `fact.tool` | registry, fingerprint, visual regression selector | using wire kind as CSS/DOM semantics |

The minimum set of current mappings is as follows:

| Durable `ConversationItemKindV1` | Timeline `ConversationTimelineItemKind` | renderer key |
| --- | --- | --- |
| `user_message` | `userMessage` | `message.document` |
| `assistant_message` | `agentMessage` | `message.document` |
| `tool_call` / `tool_result` | `mcpToolCall`, `dynamicToolCall` or corresponding typed tool | `fact.tool` |
| `approval_request` / `approval_decision` | `approval` | `fact.approval` |
| `artifact_ref` | `fileChange`, `imageView` or artifact detail ref | `fact.file` / `fact.artifact` |
| `operation_state` | `protocolEvent` or supplemental evidence of action status | `fact.protocol` |
| `system_event` | `protocolEvent`, `contextCompaction` or `diagnostic` | `fact.protocol` / `document.compaction` / `fact.diagnostic` |
| `terminal_report` | `terminalReport` | `result.terminal` |

This boundary solves two confusing problems:

1. `terminal_report` is a persistent fact type and `terminalReport` is a UI projection type; the latter cannot be
As a new SQLite kind, `conversation_items` cannot be written back.
2. `assistant_message` of `presentationRole` determines what it is in the document lane
`narration`, `reply_result` or `execution_summary`, but it will not be promoted to
`commandExecution` or `terminalReport`. Only Host evidence and publication barrier
Ability to create fact/result rows.

Contract adapter must complete the following verification before entering the projector: wire kind belongs to
`conversationItemKindsV1`, payload matches kind, `terminal_report` can be joined to
`generation + resultItemId`, operation item has complete lineage. any unknown wire kind, snake/
Mixed use of camel or missing join will generate `diagnostic(unknown_item|owner_conflict)`, which cannot be used
Guess a renderer near `as any`, text title or time. The test needs to assert three layers of names at the same time to ensure the same fixture
Get the same projection kind and renderer key in normal/private/channel/topic/branch/child.

### 5.2 Location and common fields

```ts
type TimelinePosition = {
  readonly conversationItemId: string;
  readonly sequence: number;       // durable order cursor
  readonly partIndex: number;      // projection-only, 0 for persisted item
};

type ConversationOperationSourceRef = {
  readonly kind:
    | "conversation_item" | "run_event" | "execution_action" | "run" | "attempt"
    | "participant" | "workflow_step" | "work_unit" | "approval" | "artifact"
    | "file" | "path" | "diff" | "image" | "context_snapshot" | "context_view"
    | "tool_call";
  readonly id: string;
  readonly label?: string;
  readonly path?: string;
  readonly hostTarget?: "open_file" | "open_diff" | "open_artifact" | "open_run";
  readonly capabilityId?: string;
  readonly workspaceId?: string;
  readonly visibility?: "conversation" | "private" | "audit";
};

type ConversationTimelineItemBase = {
  readonly id: string;
  readonly kind: ConversationTimelineItemKind;
  readonly position: TimelinePosition;
  readonly revision: number;
  readonly sourceRefs: readonly ConversationOperationSourceRef[];
};

type OperationLineageEnvelope = {
  readonly actionId: string;
  readonly runId: string;
  readonly attemptId: string;
  readonly participantId: string;
  readonly workflowStepId: string | null;
  /** Operation adapters must carry the same refs exposed by the base item. */
  readonly sourceRefs: readonly ConversationOperationSourceRef[];
};
```

Each execution fact line and batch must retain `actionId`, `runId`, `attemptId`, `participantId`,
`workflowStepId`, `sourceRefs`. `approval` is an independent control fact and is always retained
`approvalId`; fill in `actionId/runId/attemptId` only if it is really associated with an execution action, not allowed
Create actions to satisfy the UI. The execution fact in the main feed has at least one thread on the same thread
`conversation_item` anchor. When anchor is missing, cross-thread or required lineage is missing, the fact can still be
appears in audit/detail, but the main feed only shows `diagnostic(blocked)`.

### 5.3 Describe item

```ts
type MessageItem = ConversationTimelineItemBase & {
  readonly kind: "userMessage" | "agentMessage";
  readonly authorId?: string;
  readonly content: readonly ConversationContentPart[];
  readonly editable?: boolean;
};

type ConversationContentPart =
  | { readonly kind: "paragraph"; readonly markdown: string }
  | { readonly kind: "list"; readonly ordered: boolean; readonly items: readonly string[] }
  | { readonly kind: "code"; readonly language?: string; readonly code: string }
  | { readonly kind: "pathCandidate"; readonly raw: string; readonly displayName: string }
  | { readonly kind: "fileRef"; readonly ref: ConversationOperationSourceRef; readonly label: string }
  | { readonly kind: "link"; readonly href: string; readonly label: string };

type ReasoningItem = ConversationTimelineItemBase & {
  readonly kind: "reasoning";
  readonly summary: string; // explicit safe summary only
};

type PlanItem = ConversationTimelineItemBase & {
  readonly kind: "plan";
  readonly title: string;
  readonly steps: readonly {
    readonly id: string;
    readonly label: string;
    readonly status: "pending" | "running" | "completed" | "blocked";
  }[];
};
```

Implementing DTO currently retains `ConversationTimelineMessageItem.markdown` original text; above
`ConversationContentPart[]` is the projection obtained by renderer in the Markdown AST stage and does not require new additions.
Persistent columns. `pathCandidate` only represents display candidates identified in the model text: display basename, file icon
and full path tooltip, which can be copied but not navigated; only the Host `sourceRefs` of the same item can upgrade it
for `fileRef`. This preserves the structure of paragraphs, lists, fenced code, and local paths without typing each
Split into a new historical item on a new line. `completed` of `plan` only indicates that the plan node is completed and cannot be mapped to a fact
OK `Succeeded`.

`reasoning` is not chain-of-thought. prompt, hidden reasoning, selector score, token statistics and
Provider internal events never enter transcript.

### 5.4 Fact item

```ts
type TimelineWaitingReason =
  | "approval" | "dependency" | "fan_in" | "reconnect" | "evidence";

type CommandExecutionItem = ConversationTimelineItemBase & OperationLineageEnvelope & {
  readonly kind: "commandExecution";
  readonly command: string;
  readonly cwd?: string;
  readonly status: "pending" | "running" | "waiting" | "succeeded" | "failed" | "cancelled" | "blocked";
  readonly waitingReason?: TimelineWaitingReason;
  readonly outputTail?: readonly { readonly stream: "stdout" | "stderr"; readonly text: string }[];
  readonly exitCode?: number;
  readonly durationMs?: number;
  readonly detailRef?: ConversationOperationSourceRef;
};

type ExplorationItem = ConversationTimelineItemBase & OperationLineageEnvelope & {
  readonly kind: "exploration";
  readonly operation: "read" | "grep" | "find" | "ls" | "search";
  readonly title: string;
  readonly targets: readonly ConversationOperationSourceRef[];
  readonly resultSummary?: string;
};

type FileChangeItem = ConversationTimelineItemBase & OperationLineageEnvelope & {
  readonly kind: "fileChange";
  readonly change: "created" | "edited" | "deleted" | "renamed";
  readonly displayName: string;
  readonly additions?: number;
  readonly deletions?: number;
  readonly fileRef?: ConversationOperationSourceRef;
  readonly diffRef?: ConversationOperationSourceRef;
};

type ToolCallItem = ConversationTimelineItemBase & OperationLineageEnvelope & {
  readonly kind: "mcpToolCall" | "dynamicToolCall" | "collabAgentToolCall";
  readonly toolName: string;
  readonly providerLabel?: string;
  readonly inputSummary?: string;
  readonly resultSummary?: string;
  readonly detailRef?: ConversationOperationSourceRef;
};

type ApprovalItem = ConversationTimelineItemBase & {
  readonly kind: "approval";
  readonly approvalId: string;
  readonly actionId?: string;
  readonly runId?: string;
  readonly attemptId?: string;
  readonly participantId?: string;
  readonly workflowStepId?: string | null;
  readonly title: string;
  readonly decision?: "allowed" | "denied" | "expired" | "cancelled";
};
```

`imageView`, `contextCompaction`, and `diagnostic` must also retain source refs; they do not own
Completion semantics for a command, file, or TerminalReport.

### 5.5 Sub-Agent item

```ts
type SubAgentActivityItem = ConversationTimelineItemBase & {
  readonly kind: "subAgentActivity";
  readonly actionId: string;
  readonly runId: string | null;
  readonly attemptId: string | null;
  readonly participantId: string;
  readonly workflowStepId: string | null;
  readonly label: string;
  readonly lifecycle: "started" | "running" | "waiting" | "interrupted"
    | "completed" | "blocked" | "errored";
  readonly childItems: readonly ConversationTimelineItem[];
};
```

Allow `runId/attemptId=null` before starting the child agent; both must exist once the fact is generated.
The child timeline uses the same registry, `depth=1`; `depth=2` becomes
`diagnostic(nested_depth_exceeded)`. Parent delegation anchors are not copied into the child timeline.

### 5.5.1 TerminalReport item: the only final result of execute turn

`TerminalReport` is the result item added by Ling relative to the Codex item model. it's not the second
activity panel, nor summary outside Timeline; daemon combines it with the final result publishing transaction
final-result `conversation_item` binding, projector only generates one `terminalReport` owning
row:

```ts
type TerminalReportItem = ConversationTimelineItemBase & {
  readonly kind: "terminalReport";
  readonly reportId: string;
  readonly generation: number;
  readonly outcome: "succeeded" | "failed" | "cancelled" | "blocked";
  readonly title: string;
  readonly summary: string;
  readonly changeRefs: readonly ConversationOperationSourceRef[];
  readonly verificationRefs: readonly ConversationOperationSourceRef[];
  readonly artifactRefs: readonly ConversationOperationSourceRef[];
  readonly participantRefs: readonly ConversationOperationSourceRef[];
  readonly sourceRefs: readonly ConversationOperationSourceRef[];
};
```

Display rules:

- When `reply` turn does not execute the fact, the final `agentMessage` is the result; no additional generation
 `terminalReport`.
- After `execute` turn passes the Completion Gate, `terminalReport` is the only final result; provider's
The final text can only be used as its `summary` input or audit evidence, and a duplicate final text cannot be generated.
assistant card.
- The `agentMessage`, plan and participant narration of the progress period can be retained, but must not be
`ready/done/Completed` is treated as final, and the report's changes, verification, or artifacts must not be copied.
- The report only displays sources of bounded summary, changes, verification, artifacts and risks
refs;Full command output is still opened on demand by the owning fact row/artifact viewer.

`terminalReport` of `generation`, `reportId` and `sourceRefs` must appear in semantic state
with lineage evidence. Repeated callbacks, SSE replay or daemon restart can only update the same report row
revision, cannot produce a second result.

The projection interface must explicitly receive TerminalReport records and cannot be used by surface rows from the old WorkCell or
The assistant text temporarily spells out the result:

```ts
type CanonicalTerminalReportRecord = {
  readonly id: string;
  readonly generation: number;
  readonly revision: number;
  readonly workspaceId: string;
  readonly threadId: string;
  readonly turnId: string;
  readonly runId: string;
  readonly attemptId: string;
  readonly anchorItemId: string; // durable final-result conversation_item
  readonly committedAt: string;
  readonly outcome: TerminalReportItem["outcome"];
  readonly title: string;
  readonly summary: string;
  readonly changeRefs: readonly ConversationOperationSourceRef[];
  readonly verificationRefs: readonly ConversationOperationSourceRef[];
  readonly artifactRefs: readonly ConversationOperationSourceRef[];
  readonly participantRefs: readonly ConversationOperationSourceRef[];
  readonly sourceRefs: readonly ConversationOperationSourceRef[];
};
```

Projector first press `source kind + source id` to select the highest committed generation, and then verify
`workspaceId/threadId/turnId/runId/attemptId/anchorItemId`. Conflict with payload of generation
Generate `diagnostic(owner_conflict)` and fail closed; the lower generation enters audit and does not enter the main
Timeline. This selection occurs before display batch, renderer and surface must not select report again.

### 5.6 Batch and diagnostic items

```ts
/**
 * A batch has a display identity, while its childActionIds keep the durable
 * Host identities. Do not alias this to OperationLineageEnvelope: the latter's
 * actionId names one real execution action.
 */
type ActivityBatchLineageEnvelope = {
  readonly actionId: string;
  readonly runId: string;
  readonly attemptId: string;
  readonly participantId: string;
  readonly workflowStepId: string | null;
  readonly sourceRefs: readonly ConversationOperationSourceRef[];
};

type ActivityBatchItem = ConversationTimelineItemBase & ActivityBatchLineageEnvelope & {
  readonly kind: "commandBatch" | "explorationBatch";
  readonly actionIds: readonly string[];
  readonly childActionIds: readonly string[];
  readonly childItemIds: readonly string[];
  /** Display-only payload; children remain atomic facts and are never nested batches. */
  readonly batch: CommandBatchPayload | ExplorationBatchPayload;
};

type DiagnosticItem = ConversationTimelineItemBase & {
  readonly kind: "diagnostic";
  /** Closed UI reason; provider-specific codes stay behind diagnosticRef. */
  readonly code:
    | "missing_lineage"
    | "missing_anchor"
    | "scope_mismatch"
    | "revision_conflict"
    | "event_conflict"
    | "stale_revision"
    | "stale_or_duplicate"
    | "markdown_parse_failed"
    | "missing_context_source"
    | "owner_conflict"
    | "attempt_order_unknown"
    | "nested_depth_exceeded"
    | "unknown_item";
  readonly title: string;
  readonly detail?: string;
};

type ImageViewItem = ConversationTimelineItemBase & {
  readonly kind: "imageView";
  readonly artifactRef: ConversationOperationSourceRef;
  readonly alt: string;
};

type ContextCompactionItem = ConversationTimelineItemBase & {
  readonly kind: "contextCompaction";
  readonly summary: string;
  readonly snapshotRef?: ConversationOperationSourceRef;
};

/**
 * Channel/workflow lifecycle records use the factual row grammar but are not
 * execution evidence. They must never claim command/file/tool completion or
 * invent an operation lineage envelope.
 */
type ProtocolEventItem = ConversationTimelineItemBase & {
  readonly kind: "protocolEvent";
  readonly protocolKind: "decision" | "handoff" | "summary" | "workflow"
    | "workflow-step" | "task" | "run" | "state-transition";
  readonly title: string;
  readonly meta?: string;
  readonly description?: string;
};

type ConversationTimelineItem =
  | MessageItem | ReasoningItem | PlanItem
  | CommandExecutionItem | ExplorationItem | FileChangeItem | ToolCallItem
  | ApprovalItem | ImageViewItem | ContextCompactionItem | TerminalReportItem | ProtocolEventItem
  | SubAgentActivityItem | ActivityBatchItem | DiagnosticItem;
```

`ActivityBatchItem.batch` can only refer to projected atomic children and cannot nest batches; implementation layer
`ConversationTimelineCommandBatchItem`/`ConversationTimelineExplorationBatchItem` respectively
Provides `batch.commands`/`batch.children`, while retaining `childActionIds`, `childItemIds`.

#### 5.6.1 Protocol lifecycle projection and mutation boundary

`ProtocolEventItem.status` is to display the life cycle, not the string copy of domain status. approval,
decision, handoff, workflow, workflow-step, task, run and state-transition are used exhaustively
mapper; for example, decision `active` does not set execution status, approval `pending` is mapped to
`waiting`, workflow-step `skipped` maps to `succeeded`, all `cancelled` remains
`cancelled`. The original value of domain is placed in `meta`, and the unknown value of fail closed is no Timeline status.

The replacement decision must be owned by the Store's atomic API: single-successor partial unique index,
source-active CAS, equivalent request idempotent reuse, conflicting request structured `409`. renderer can only trigger
Typed action and display pending state, cannot infer successor, optimistically declare success or rewrite after failure
canonical timeline.

### 5.7 Renderer input contract and stable semantic interface

The renderer only receives items that have completed scope, lineage, attempt and revision verification. it does not receive
raw SSE, SQLite handle or provider payload. The input and output of each renderer must satisfy:

```ts
type TimelineRendererProps<T extends ConversationTimelineItem = ConversationTimelineItem> = {
  readonly item: T;
  readonly depth: 0 | 1;
  readonly expanded: boolean;
  readonly policy: ConversationInteractionPolicy;
  readonly callbacks: ConversationTimelineCallbacks;
};

type ConversationTimelineItemStatus =
  | "pending" | "running" | "waiting" | "succeeded"
  | "failed" | "cancelled" | "blocked";

type TimelineStatusKey = ConversationTimelineItemStatus | "reconnecting";

type TimelineSemanticAttrs = {
  readonly id: `conversation-timeline-${string}`;
  readonly kind: ConversationTimelineItemKind;
  /** Stable dotted key used by the exhaustive renderer registry/fingerprint. */
  readonly rendererKey: string;
  /** Stable machine value used by selectors; never localized. */
  readonly status?: TimelineStatusKey;
  /** Localized copy is derived once by the shared renderer. */
  readonly statusText?: string;
  readonly revision: number;
  readonly depth: 0 | 1;
  readonly sourceRefs: readonly ConversationOperationSourceRef[];
};
```

Each item row must expose `data-conversation-timeline-id`,
`data-conversation-timeline-kind`, `data-conversation-timeline-renderer-key`,
`data-conversation-timeline-status`, `data-conversation-timeline-revision` and
`data-conversation-timeline-depth`; Timeline root also exposes the entire stream
`data-conversation-timeline-renderer-keys`. `data-status` uses stable machine value, what the user sees
`Queued/Working/...` is localized by the same renderer; tests should check both machine value and
Visible text. These properties are test and diagnostic interfaces, not permission inputs. renderer must not start from `item.content`
Infer action state, nor switch to another set of visual components based on the surface name.

## 6. Persistence, context and session boundaries

Ling adopts a "full history persistence, on-demand projection" model instead of the last 8 tiled messages:

```text
LingThread
  └── LingTurn
      └── ConversationItem (complete order)
          ├── Run / Attempt
          ├── RunEvent / ExecutionAction
          ├── Artifact / Approval
          └── ParticipantSpan / ContextSnapshot
```

- SQLite is the source of truth; SSE is only an incremental transfer, not a sorting authority.
- reload, resume, SSE reconnect, daemon restart all rebuild the same from durable snapshot
 projection fingerprint.
- `contextSegmentId` only belongs to context snapshot/running snapshot. It cannot be guessed by the model, nor can it
This changes because the UI merges several reads into batches.
- Selective memory is the input strategy of the projector: retaining the full traceable history while selecting for the current turn
Related segments, recent summaries, and source refs. Summaries can help models but are not a substitute for atomic facts.
- New run/attempt must explicitly associate `threadId`, `turnId`, `runId`, `attemptId`; no longer used by
The UI splices sessions based on time or text.

### 6.1 Deterministic mapping of Surface to `LingThread`

"General conversation, private chat, channel" is the product entrance, not three sets of historical storage. Before entering Timeline, surface
The adapter must first parse out a canonical `LingThread.id`, and then read the same turn/item/evidence
Snapshot. The mapping rules are as follows:

| Surface | `LingThread` mapping | Allowed parents/anchors | Not allowed |
| --- | --- | --- | --- |
| Ordinary session | A workspace-scoped `surfaceKind="work"` thread | None; follow-up turn continues the thread | Temporarily spell session with the latest N messages |
| Teammate private chat | A user + teammate scoped `surfaceKind="direct"` thread | None; the same pair continues the thread | Create a new session for each send, reuse the channel history, or use `private:<teammateId>`, etc. synthetic thread |
| channel root | a `surfaceKind="channel_root"` thread | channel is the implicit owner of the outer container | `thread_id = NULL` |
| Topic | `surfaceKind="topic"` sub-thread | `parentThreadId + parentTurnId + anchorItemId` | Copy parent message into Topic transcript |
| Branch/fork | `surfaceKind="branch"` child thread | `parentThreadId + parentTurnId + forkContextSnapshotId` | Let parent write subsequent writes to rewrite branch history |
| depth-1 child Agent | `ParticipantSpan`/`subAgentActivity` in parent thread | parent item + participant/run/attempt | Create a second visible scroll area or child-specific session |

Topics and Branches must be explicitly created by users or authenticated product actions; semantic topic changes within the root thread only
Change `contextSegmentId` to not automatically create visible child threads. Branch records are immutable at the point of creation
`forkContextSnapshotId`, and then append turns/items independently. Topic's anchor is still only in the parent timeline
Shown, the child timeline is linked back via `sourceRefs` instead of rendering a copy.

The minimal output of the surface adapter is:

```ts
type ResolvedConversationSurface = {
  readonly threadId: string;
  readonly kind: "normal" | "private" | "channel_root" | "topic" | "branch" | "child";
  readonly parentThreadId: string | null;
  readonly anchorItemId: string | null;
  readonly workspaceId: string;
  readonly depth: 0 | 1;
  readonly policy: ConversationInteractionPolicy;
};

/**
 * A child Agent is a participant span inside the parent's Thread, not a new
 * user-visible Thread. Keeping this distinction explicit prevents a surface
 * adapter from inventing `child:<id>` or `private:<id>` transcript identities.
 */
type ConversationScopeIdentity =
  | {
      readonly kind: "thread";
      readonly threadId: string; // real LingThread.id
      readonly parentThreadId: string | null;
      readonly anchorItemId: string | null;
    }
  | {
      readonly kind: "child";
      readonly threadId: string; // parent's real LingThread.id
      readonly parentThreadId: string;
      readonly anchorItemId: string;
      readonly participantId: string;
      readonly depth: 1;
    };
```

If the private chat cannot be parsed and persisted, `LingThread.id` must fail closed: display
`diagnostic(scope_mismatch)` and provides the entrance to reload/create private chat thread. Teammate id,
The route parameter or the current time is combined into a temporary thread; otherwise reload, resume and lineage will fork again.

`ConversationTimeline` does not receive `channelId`, the target or synthetic id guessed by the model; it only receives
The parsed `ConversationScopeIdentity` (still points to the parent's real Thread when it is a child) and canonical items.
In this way, three sessions and nested children can share the renderer without leaking routing semantics to the rendering layer.

### 6.2 Authoritative assignment of `contextSegmentId`

`contextSegmentId` is the context projection field of turn, not the message, batch or renderer field.
The allocation adopts a one-way process of "explicit first, structure second, model proposal, and server submission":

```text
user explicit segment/topic/branch
            │ no
            ▼
structural relation (reply, quote, retry, approval, active run)
            │ no
            ▼
permission-filtered model proposal (candidate ids only)
            ▼
ContextSegmentationPolicy validates + commits TurnContextAssignment
```

1. When the user explicitly selects an existing segment, or explicitly creates a Topic/Branch, the selection is final.
2. reply, citation, approval, steward, retry, resume, tool result and explicit domain correlation
Deterministically inherited by rules, no model calls are made.
3. When the rule cannot be determined, the model can only be returned in the candidate ids provided by the server.
`continue`, `switch_existing`, `propose_new` or `uncertain`; the model cannot be written to segment,
The id cannot be found, nor can the unprivileged segment be read.
4. `ContextSegmentationPolicy` After verifying scope, permissions, confidence and evidence item ids, the atom
Write `TurnContextAssignment`. When rejected or uncertain, the last valid segment will be used; if the current thread
If there is no previous valid segment, a `provisional` segment is created and a traceable diagnostic is generated. no way
Change assignments as the UI merges several reads.

### 6.3 Full history and selective context

SQLite saved intact `LingThread → LingTurn → ConversationItem → RunEvent/ExecutionAction`
history. The UI can use a cursor to load only visible windows, but paging boundaries must be determined by durable `sequence` and
Coverage watermark definition, facts cannot be truncated by "last 8". Model context is selective to the complete history
Projection: summary of the current segment, recent relevant turns, explicit source refs, and permissioned memory
facts; read back atomic items when the summary is missing, and do not treat the summary as a command or file fact.

Therefore, the answer to "Will you lose your memory after chatting for a long time?" is divided into two levels:

- **The storage layer will not lose its memory**: history, attempt, revision, artifact and source refs are all recoverable;
reload, resume, SSE reconnect, daemon restart are all rebuilt from the same durable snapshot.
- **The context layer will not be blindly expanded**: only the relevant segments will be projected for each turn, but any selection will
`contextSegmentId`, coverage watermark and source refs, auditable, readable, and correctable.

### 6.4 Session boundary is not provider session

`LingThread` is the product and persistence continuity; the provider's temporary session, Pi loop, or adapter
An instance is just the execution resource of a certain Run. Provider restart, switch or failure does not create a new user session and cannot
Lost old turns. The recovery process is always: read thread/turn → fold durable evidence → recreate provider
Execution context (if needed) → continue appending new attempts for the same thread.

## 7. Life cycle, identity and evidence fold

### 7.1 State machine

```text
pending -> running -> succeeded | failed | cancelled
                 \-> waiting -> running | blocked
```

### 7.2 `tool_start/update/end`

1. `tool_start` creates stable `actionId`/`toolCallId` and `revision=1`.
2. `tool_update` is only appended to bounded evidence of the same action and promoted to revision.
3. The first `tool_end` accepted by the durable store is terminal fence; subsequent update/end
It can only be recorded as stale/duplicate diagnostic and cannot be reopened.
4. Live invalidation is issued for each accepted revision; the UI is updated in place by id, and no message is appended.
5. stdout/stderr only keeps bounded tail, full output is accessed via trusted artifact ref.

Sorting uses `ConversationItem.sequence + partIndex`; revision is only used for updates of the same entity.
May not be substituted for canonical sequence.

### 7.3 Retry, reconnect and restart

- retry creates a new `attemptId`; the latest valid attempt enters the main lane, and the old attempt only remains for audit.
- SSE reconnects according to entity id + revision idempotent merge, reordering will not change the result.
- daemon restart re-folds from SQLite and cannot rely on the memory batch or the last SSE.
- Different equal-revision payloads are conflict diagnostics; lower revisions are stale and do not cover the current value.

### 7.4 Executable invariants of Evidence fold

All entries (initial snapshot, SSE delta, reconnect replay, daemon restart replay) call the same
Pure fold. Implementations may use Maps, but must satisfy the following pseudocode and invariants:

```text
fold(snapshot, delta):
  for entity in delta ordered by (sequence, revision, entityId):
    current = state[entity.entityId]
    if current is terminal:
      append diagnostic(stale_or_duplicate, source=entity)
      continue
    if entity.revision < current.revision:
      append diagnostic(stale_revision, source=entity)
      continue
    if entity.revision == current.revision and entity.payload != current.payload:
      append diagnostic(revision_conflict, source=entity)
      continue
    state[entity.entityId] = mergeEvidence(current, entity)
    if entity.kind == tool_end:
      state[entity.entityId].terminalFence = entity.revision
    emitInvalidation(entity.entityId, entity.revision)
  return state
```

Hard invariants:

- The same `actionId` has at most one visible fact item and one terminal fence in all input orders;
- `revision` monotonically increases, equal-revision conflicts do not cover the current value;
- Late events after terminal fence can only go to audit/diagnostic;
- fold does not rely on memory batch, number of visible rows, last SSE or model ready text;
- If the same durable snapshot is replayed twice, the obtained item fingerprint must be exactly the same.

### 7.5 Event idempotent keys and conflict handling

Each Host event must be accompanied by stable `eventId`, `entityId`, `actionId`, `revision`,
`sequence` and `emittedAt`. `eventId` is used for deduplication, `entityId + revision` is used for the same action
Version merge; `emittedAt` can only be used for diagnosis and cannot participate in sorting.

```ts
type RunEvidenceEnvelope = {
  readonly eventId: string;
  readonly entityId: string;
  readonly actionId: string;
  readonly runId: string;
  readonly attemptId: string;
  readonly participantId: string;
  readonly workflowStepId: string | null;
  readonly sequence: number;
  readonly revision: number;
  readonly kind: "tool_start" | "tool_update" | "tool_end";
  readonly payload: unknown; // decoded and validated before fold
  readonly emittedAt: string;
};
```

The processing sequence is fixed as: first press `eventId` to remove duplicates, then press `entityId + revision` to do idempotent merge, and finally
Projected by `sequence`. The payload of the same `eventId` is inconsistent with `diagnostic(event_conflict)`;
The equal revision payload for the same entity is `diagnostic(revision_conflict)`. These two categories
Conflicts cannot override accepted facts or cause the UI to generate a second action row. `payload` is entering
The discriminated-union check of the provider/daemon adapter must be passed before folding. Unidentified events only
Can enter audit diagnostic.

### 7.6 Event Acceptance Matrix

Implementations must not let each SSE handler decide for itself whether to "append or update". All entries are processed from the same table:

| Input | Durable Behavior | Main Timeline | Audit/diagnostic |
| --- | --- | --- | --- |
| First `tool_start` | Create entity/action, `revision=1` | Create a pending/running row | None |
| New `tool_update` | Add bounded evidence, revision increase | Update original row in place | Complete output only artifact |
| The first valid `tool_end` | Write terminal fence | The original row changes to the final state | None |
| Repeat `eventId` | Idempotent and ignored | Unchanged | Countable, no second row generated |
| low revision | not overridden | unchanged | `stale_revision` |
| equal revision different payload | not overwritten | unchanged | `revision_conflict` |
| terminal after update/end | not reopen | unchanged | `stale_or_duplicate` |
| SSE reconnect replay | fold by id/revision | keep same row, focus, disclosure | only real conflicts visible |
| daemon restart replay | Rebuild from SQLite | Fingerprint is the same as before restart | Old Host capability expired |

This table binds normal, private chat, channel and child at the same time. The surface adapter can only provide scope and cannot change it.
Event acceptance rules.

## 8. Sorting, lineage, owner and completion

### 8.1 Single owner

A logical fact has only one owner:

| Semantics | Unique owner |
| --- | --- |
| normal `reply` result | final `agentMessage` |
| Command Facts | `commandExecution` |
| document fact | `fileChange` + trusted diff/artifact |
| tool fact | corresponds to typed tool item |
| Pending Approval Control | Composer/dialog gate |
| `execute` final status report | unique `terminalReport` item |
| UI collapse | Timeline local view state |

Prevent the same action from appearing in assistant bubble, WorkCell, `terminalReport` summary and
Composer below. Routes can combine messages and timelines, but fact lists must have only one owner;
`TerminalReport` itself can only enter the Timeline through the `terminalReport` item, and cannot be entered from outside the Timeline
Render the independent summary component again.

### 8.2 TerminalReport / fan-in

To complete the judgment, only read atomic evidence:

```text
required participant ids
  ├─ terminal action evidence
  ├─ explicit structured blocked result
  └─ durable approval/lease outcome
             │
             ▼
       TerminalReport / fan-in
```

The "ready" text, the batch number, the number of visible rows, and the last SSE event alone do not make the task successful.
When required participant evidence is missing, the status can only be `waiting` or structured `blocked`.

State aggregation must first select valid attempts for each logical step/Turn along the durable attempt/run lineage,
Aggregated across independent required workflow steps. A successful repair that explicitly replaces failed primary can be completed
This item; unrelated run succeeded, independent validation or other step completed cannot overwrite the unresolved
failed/blocked. Neither historical failures can be permanently allowed to overwhelm successful retry, nor can the last completed
Change the entire participant to success. The old attempt still retains the audit lineage and is not inferred based on UI batch/time ordering.
supersession. Current implementation acceptance is provided in implementation plans `G-10`, `R-01` and `F-01`.

### 8.3 Layering of plan layer and fact layer

The plan (`plan`) and the actual execution (`commandExecution`, `fileChange`, typed tool item) are all in one
in the canonical timeline, but they are never the same item, nor can they "complement" each other:

```text
agentMessage / plan       narration: what to do and which steps to take
        │
        ▼
ExecutionAction evidence  fact: command, cwd, stdout/stderr, exit, diff, and tool result
        │
        ▼
Completion Gate + publication barrier
        │
        ▼
terminalReport item       execute result: computed only from required atomic evidence
```

rule:

1. The step status of `plan` is only mapped by the corresponding atomic evidence; writing "completed" to the model will not change the step.
2. An action can only have one fact owner; the same command no longer appears in the assistant bubble, old
WorkCell, TerminalReport summary and Composer footer.
3. ready/completion text without evidence is still rendered as `agentMessage` and appended if needed
`diagnostic(blocked)`; must not generate a green success line.
4. `execute` turn's `terminalReport` is the only visible owner of the factual conclusion; it references source refs,
But the command output is not copied. Composer only owns approval control, not completion summary.
5. Sorting uses durable `sequence + partIndex`. Plans can occur before execution; final of `reply`
message or `execute` of `terminalReport` appears after completion; must not be dismissed because "summary appears later"
The facts are moved elsewhere.

## 9. Display-only batching

### 9.1 Uniform rules

The batch is executed once after the canonical atomic projection and before the Timeline. they:

- Don't fall behind SQLite;
- Keep all child items, `actionIds`, lineage and source refs;
- Can be expanded to recover precise atomic order;
- Does not participate in completion, fan-in, retry, approval, or context segments;
- running/waiting/failed/blocked/consequential action does not hide key evidence.

### 9.2 commandBatch

Only merge adjacent, successful, low risk, identical `agent/participant + run + attempt + workflowStep`
command; batch will be displayed only if there are at least 3 children. The following boundaries must be flushed:

- Agent, run, attempt, retry/resume/repair/validation, workflow step or work unit changes;
- approval, failure, cancel, timeout, blocked or active action;
- edit/write, git commit/push, deploy, external send, credential/provider change;
- message, plan, file, exploration, MCP, browser, artifact or handoff;
- Missing action identity, anchor, attempt, or source refs.

### 9.3 explorationBatch

Only merge adjacent, successful, and `read/grep/find/ls` of the same lineage. Default is at least 3 children; search
and external MCP remain standalone first. UI merge does not change `contextSegmentId`.

### 9.4 Batch identity

```text
commandBatch:{participantId}:{runId}:{attemptId}:{firstActionId}
explorationBatch:{participantId}:{runId}:{attemptId}:{firstActionId}
```

`batch.actionId` uses the stable display identity above; it is not persistent
`ExecutionAction.actionId`, also cannot be treated as a new command fact. `actionIds`/`childActionIds`
The action identity of each real child is still saved, and `sourceRefs` still saves the traceable reference of each child.
The same batch is only allowed from the same participant, run, attempt and workflow step, so
`runId/attemptId/participantId/workflowStepId` is a common lineage for this batch; commonality cannot be proven
No batch is generated during lineage. batch revision is the maximum value of child revision; completion/fan-in
Read child actions forever.

To avoid confusion between batch identity and Host action identity, the UI and tests must use different fields:

```text
data-conversation-timeline-id = batch.actionId       // display wrapper identity
data-child-action-ids        = actionIds.join(",")   // durable child identities
sourceRefs                   = union(child.sourceRefs)
```

Batch display identity can only be calculated by projector and cannot be written to SQLite, nor can it be used in retry, approval,
TerminalReport or fan-in as the basis for action/run completion.

### 9.5 Deterministic algorithms for batch splitting

Batch projection uses a single linear scan, and any boundaries are flushed before processing the current item. Boundary determination is not read
Copywriting, does not read the number of visible lines, and returns auditable `splitReason`:

```ts
type BatchSplitReason =
  | "narration"
  | "kind"
  | "participant"
  | "run"
  | "attempt"
  | "workflow_step"
  | "context_scope"
  | "approval"
  | "retry"
  | "non_adjacent"
  | "non_terminal"
  | "consequential"
  | "missing_lineage";
```

```text
for item in atomic:
  if item is not eligible: flush(splitReason(item))
  else if lineage(item) != lineage(openBatch): flush(splitReason(left, item))
  else if item.sequence != previous.sequence + 1: flush("non_adjacent")
  else if consequential(item): flush("consequential")
  append(item)
flush("end")
```

`splitReason` only exists projection/debug results, does not fall into SQLite, and is not displayed to ordinary users.
It must override agent/run/attempt/workflow step, approval, failure,
Cancel, retry, resume, repair, validation, write/edit, commit/push, deploy, MCP,
Boundaries such as browser, artifact, handoff, and missing source ref. active item is always displayed alone and cannot
Absorbed by an already open batch.

The implementation-level diagnostic results and reversible expansion interface are fixed as follows:

```ts
type BatchSplitBoundary = {
  readonly beforeItemId: string;
  readonly afterItemId: string | null;
  readonly reason: BatchSplitReason;
};

type DisplayBatchProjection = {
  readonly items: readonly ConversationTimelineItem[];
  readonly boundaries: readonly BatchSplitBoundary[];
};

projectDisplayBatches(atomic, context) -> DisplayBatchProjection
expandDisplayBatch(item) -> readonly ConversationTimelineItem[]
```

`batchCanonicalTranscriptItems` only returns `DisplayBatchProjection.items`. If there is no submitted
`contextSegmentIdByItemId`, must keep all candidates as atomic rows and record between adjacent candidates
`context_scope`; You cannot guess that they can be merged just because the run/participant metadata is the same. Expansion results must be preserved
The canonical order of the original child, `actionId` and `sourceRefs`, must not read the batch number or rebuild another
fact model.

## 10. Unified rendering architecture

```text
ConversationSurfaceShell（policy + chrome）
└── ConversationTimelineFeed（three session types share the shell；does not create a virtualizer）
    └── ConversationFeedViewport (only vertical overflow/scroll owner)
        └── ConversationTimeline（only root display model/virtualizer）
            ├── MessageRenderer（user/agent Markdown）
            ├── FactRenderer（command/file/tool/approval/...）
            ├── BatchRenderer（reversible disclosure）
            └── subAgentHeader + subAgentChild(depth=1, same registry/window)
```

`ConversationTimelineFeed` provides shared viewport and loading/empty/history chrome. Root Timeline
Has display model, disclosure, focus, stable rowKey and the only display-row virtualizer,
Use the outer viewport ref for dynamic measurement and positioning; the surface shell no longer virtualizes the entire Timeline root:

```ts
type ConversationTimelineProps = {
  /** One immutable, already-scoped snapshot per render. */
  readonly snapshot: TimelineSnapshot;
  /** Surface interaction policy; never inferred by a renderer from the route. */
  readonly policy: ConversationInteractionPolicy;
  readonly depth: 0 | 1;
  readonly className?: string;
  readonly ariaLabel?: string;
  readonly cwd?: string;
  readonly callbacks: ConversationTimelineCallbacks;
};

// `ConversationTimelineCallbacks` is the canonical type defined in §10. It is
// referenced here rather than re-declared, so a surface cannot grow a second
// callback contract by accident.
```

Timeline does not accept SQLite handle, raw SSE, provider payload or daemon client; Host action
Injected by the surface shell and complete trusted path/permission checks before entering callbacks. Approval,
Stop and retry controls are uniquely owned by Composer/approval gate; Timeline only shows status and details and does not accept
`renderFactActions` callback that will refork control.

### 10.1 Exhaustive registry and nested rules

Registry is the only mapping from kind to renderer. New kinds must be filled in during compilation:

```ts
type TimelineRenderer = (props: TimelineRendererProps) => React.ReactNode;

const RENDERERS: Record<ConversationTimelineItemKind, TimelineRenderer> = {
  userMessage: renderMessage,
  agentMessage: renderMessage,
  reasoning: renderReasoning,
  plan: renderPlan,
  commandExecution: renderCommand,
  exploration: renderExploration,
  fileChange: renderFileChange,
  mcpToolCall: renderToolCall,
  dynamicToolCall: renderToolCall,
  collabAgentToolCall: renderToolCall,
  approval: renderApproval,
  imageView: renderImage,
  contextCompaction: renderCompaction,
  terminalReport: renderTerminalReport,
  protocolEvent: renderProtocolEvent,
  subAgentActivity: renderSubAgent,
  commandBatch: renderCommandBatch,
  explorationBatch: renderExplorationBatch,
  diagnostic: renderDiagnostic,
};
```

TypeScript does not allow adding union members but missing registry entries. Runtime from old data or unknown
The provider's kind can only pass `diagnostic(unknown_item)`, and cannot fall back to the message bubble through `as any`.
`subAgentActivity` is expanded from the root display model to header and `depth=1` child rows; child directly
Handed to the same registry, no recursive mount timeline. depth=2 generated
`diagnostic(nested_depth_exceeded)`. child shares a root window, scroll owner,
disclosure state model and stable selectors.

### 10.2 Minimum fingerprint for unified rendering

To prove that the three sessions are not secretly forked, the component/E2E fixture must record:

```ts
type TimelineFingerprint = {
  readonly kinds: readonly ConversationTimelineItemKind[];
  readonly ids: readonly string[];
  readonly rendererKeys: readonly string[];
  readonly statusTexts: readonly string[];
  readonly depth: readonly number[];
};
```

The fingerprints of the same fixture in normal/private/channel/topic/branch/child must be consistent; allowed
The only things that changed were the surface chrome (title, roster, mention policy) and the depth-1 participant rail.

### 10.3 Scroll, focus and disclosure invariants

`ConversationFeedViewport` is the only vertical scroll owner of surface; root `ConversationTimeline`
Measure shared display rows using their refs, maintaining stable rowKey, disclosure/focus state and windows:

1. When the user is more than 24px from the bottom, the new agentMessage or tool_update must not grab the scroll position;
2. When the user is at the bottom, the new content can only be posted to the bottom through one `requestAnimationFrame`, and cannot be posted by multiple
`useEffect` Duplicate `scrollTo`;
3. Resize, font loading or batch expansion only correct the relative offset of the current anchor and do not jump to the top of the history;
4. SSE reconnect, daemon restart and retry can only update the row with the same id and must not trigger the second one.
 scroll container;
5. focus remains visible after disclosure, trusted file action and retry, `Escape` is closed
Return to owning row after detail/popover.

These rules belong to the shared feed viewport + Timeline combination and do not allow normal/private/channel
Each implements a copy of the scrolling logic. `ConversationTimeline`, batch, fact detail, and depth-1 child are not allowed
Set portrait `overflow:auto|scroll` or your own scroll anchor.

### 10.4 Unified renderer composition contract

The "unified session component" does not allow each surface to pass a different JSX, but fixes a combination chain:

```text
ResolvedConversationSurface
  -> TimelineSnapshot + policy + Host callbacks
  -> ConversationTimeline(snapshot, callbacks)
      -> renderTimelineItem(item, depth)
          -> document renderer / fact renderer / result renderer / batch renderer / nested renderer
```

There are only three types of inputs in the composite contract:

1. `snapshot`: immutable items that have completed scope, owner, attempt, revision verification, and
`activeRun`, `canonicalRevision`, `sseCursor` and context lookup;
2. `policy`: Visibility, whether retry/open-file/approval is allowed, and the peripheral chrome of the surface;
3. `callbacks`: Action entry injected by Host. The renderer cannot read routes, SQLite, SSE or
provider status.

Each item can only be consumed once by the combination chain, and can only produce one owning row. `agentMessage`,
`reasoning`, `plan` and sub-Agent narration enter document lane; `commandExecution`,
`fileChange`, tool, approval, protocol and diagnostic enter fact rail; `terminalReport`
Enter the result lane; `subAgentActivity` only adds participant rail and puts the expanded child rows in
Same root display model and registry. MUST NOT wrap another layer of old `MessageRow`/`WorkCell`, nor may it be used by surface in
Append summary, TerminalReport or a second activity panel to the Timeline.

To avoid "looking unified but actually forking", implementations must provide a surface-agnostic factory:

```ts
type ConversationTimelineMount = {
  readonly node: React.ReactNode;
  readonly fingerprint: TimelineFingerprint;
};

function mountConversationTimeline(
  input: ConversationTimelineMountInput, // canonical shape defined in §17.5
): ConversationTimelineMount {
  // I/O, scope validation, canonical projection, and optional batching happen
  // before this composition boundary. The mount itself is deliberately pure.
  return {
    node: <ConversationTimeline {...input} />,
    fingerprint: fingerprintTimeline(input.snapshot.items),
  };
}
```

`mountConversationTimeline` is only responsible for handing over the parsed `TimelineSnapshot` to the only
`ConversationTimeline`. It does not receive `channelId`, raw events, or multiple copies of rows; the surface adapter
Map `ResolvedConversationSurface.policy/depth` into the same copy before mounting
`ConversationTimelineMountInput`. This can completely separate "parsing scope" and "rendering timeline".
Avoid callers duplicating a set of JSX just to pass in channel/private chat differences.

The above pseudocode expresses ownership rather than requiring duplication of function names: projection, batch and registry
There can only be one implementation of each. normal/private/channel/topic/branch/child is only responsible for construction
`ResolvedConversationSurface`, cannot be rendered by its own branch according to kind. of the same fixture
`fingerprint` must be consistent; any differences must be attributable to `policy` or shell chrome and tested
Listed explicitly.

### 10.5 The visible life cycle of an action

In order to allow users to always see "action description → in progress → result", the visible life cycle of the same action is fixed as:

```text
agentMessage（optional narration）
  -> commandExecution/tool/file row（Queued/Working）
      -> revision update on the same row（output, status, and duration）
          -> Succeeded/Failed/Cancelled/Blocked
```

`agentMessage` only explains the intention and cannot occupy the factual position of the action. without `ExecutionAction` or
Host evidence's "I will execute/have completed" is still a narrative; if the narrative claims completion and required evidence
Missing, projector appends `diagnostic(blocked)` but does not generate a success fact line. `tool_update`, retry
and reconnect both update the semantic id of the original row, and new "executing" or "summary completed" rows must not be inserted.

This life cycle also applies to the depth-1 sub-Agent: the sub-Agent can output the narration first and then generate its own
command/file/tool rows, and finally the parent fan-in concludes based on atomic evidence. Sub-Agent is not allowed to be used
A ready text, a plan step, or a batch quantity substitution fact.

### 10.6 Shared surface adapter contract (implementation interface)

The difference between the three sessions is only allowed to exist in the adapter input and cannot enter the renderer. Each surface first constructs the same
`ResolvedConversationSurface` of shape, and call `mountConversationTimeline` again. The following
`kind=child/depth=1` only expresses the parent-scoped projection range and does not authorize additional mounts; child rows are at the parent level
Rendered within the root display model. The following interfaces constrain boundaries and do not require types to be placed in the same file:

```ts
type ResolvedConversationSurface = {
  readonly kind: "normal" | "private" | "channel_root" | "topic" | "branch" | "child";
  readonly threadId: string;
  readonly parentThreadId: string | null;
  readonly anchorItemId: string | null;
  readonly workspaceId: string;
  readonly depth: 0 | 1;
  readonly policy: ConversationInteractionPolicy;
};

type ConversationTimelineCallbacks = {
  /** Focus/open controls only; approval, stop and retry stay in Composer. */
  readonly onFocusItem?: (itemId: string) => void;
  readonly onOpenSourceRef?: (
    ref: ConversationTrustedSourceRef,
    lineage: ConversationTimelineItemLineage,
  ) => void | Promise<void>;
  readonly loadPreview?: (ref: ConversationOperationSourceRef) => Promise<unknown>;
  readonly renderSubAgentAvatar?: (item: ConversationTimelineSubAgentItem) => ReactNode;
};

type ConversationTimelineMount = {
  readonly node: ReactNode;
  /** Stable semantic keys, not a pixel hash. Used for surface parity tests. */
  readonly fingerprint: {
    readonly rendererKeys: readonly string[];
    readonly itemKinds: readonly ConversationTimelineItemKind[];
    readonly itemIds: readonly string[];
    readonly disclosureCount: number;
  };
};
```

The implementation order of `mountConversationTimeline` is fixed as:

1. The surface adapter verifies the scope and rejects snapshots that are missing `threadId`/`workspaceId`;
2. The adapter generates canonical atomic items from the same durable snapshot;
3. The adapter calls `batchCanonicalTranscriptItems` at most once to generate a reversible display wrapper;
4. mount hands over the verified snapshot, policy and canonical callbacks of §10
`ConversationTimeline`, by
exhaustive registry rendering;
5. mount also calculates fingerprint for parity of normal/private/channel/topic/branch/child
Test use. mount does not perform I/O, sorting, completion determination, or capability issuance.

Normal, private chat, and channel all use the unique viewport of `ConversationTimelineFeed` and the same Timeline.
Old `ConversationVirtualFeed`, `renderVirtualRow` and `virtualRowIdentity` are part of the deleted transition
Contract; outer virtualizer that only measures one Timeline root is no longer retained. root Timeline to its own flat
Display rows are windowed, and the child only occupies depth-1 rows. If fixture needs to be asserted line by line, directly call pure projector/
registry, does not retain the second per-item JSX entry.

The adapter must not export renderers, sorters, batch functions, or second scroll owners. it can only provide
scope, policy, peripheral chrome and Host callback. summary, TerminalReport, other than `node`
Neither approval control nor environment status can be used as a by-product of mount.

#### 10.6.1 Source-ref upgrade boundary

File referencing is divided into three non-conflictable stages:

```text
model text / persisted fileRefs
  -> display-only path ref（basename + tooltip + copy）
  -> Host adapter validates workspace/thread/run/action/permission
  -> minted trusted ref（open_file/open_diff/open_artifact）
```

The upgrade function must be a pure, testable adapter, and the input includes the current surface scope and the value returned by the Host.
capability; `hostTarget` cannot be added by itself based on the path string. renderer only allows
`ConversationTrustedSourceRef` returns Host, the button of ordinary `path` ref must be disabled or changed to
Copy action. normal, private, channel and child all call the same upgrade function and cannot be implemented separately.
`file://`, cwd splicing or callback parameter conversion.

In particular, the action lineage helper must not be prefilled because of `file target` or string suffix
`hostTarget="open_file"`; only the opaque `capabilityId` returned by capability registry can
Upgrade display-only ref to trusted ref. This avoids "looking like a file" being mistaken for the Host fact.

#### 10.6.2 Surface parity invariant

The same fixture must satisfy the following conditions in four surfaces:

```text
fingerprint.rendererKeys  ==
fingerprint.itemKinds     ==
fingerprint.itemIds       ==
fingerprint.disclosureCount
```

The only changes allowed are shell title, roster, participant rail, and policy hints. Any new differences
This section and the corresponding parity fixture must be updated first; you cannot add temporary `MessageBubble` to a route
Or `WorkCell` to "fix" the screenshot.

### 10.7 UI state ownership

In order to avoid the same result appearing repeatedly in Timeline, Composer, floating window and right dock, the UI status is changed by owner
Split:

| Status | Unique owner | Whether to persist | Whether completion can be proven |
| --- | --- | --- | --- |
| item kind/status/revision/lineage | canonical snapshot | Yes | Yes, only factual item |
| batch membership | pure display projector | no | no |
| scroll position/anchor measurement | `ConversationFeedViewport` view state | No | No |
| disclosure/focus/anchor id | `ConversationTimeline` view state | No | No |
| Enter draft/attachment/stop/approval control | Composer | Draft according to existing policy | No, except approval decision |
| Current active run prompt | `EnvironmentPopover` | No | No |
| Complete details of file/command | owning row or trusted detail dock | durable ref | Only quoted, no other judgment |

`terminalReport` is the only final result item of atomic evidence, not the second action list;
Ordinary `reply`'s final `agentMessage` interprets the result, while `execute`'s provider final text can only
As input to a report summary or audit evidence, a duplicate result cannot be drawn after the report.
Neither replicates command output, file statistics, or approval controls.
Any new UI area that needs to display existing facts must focus/open its owning row instead of copying the text.

## 11. Content and visual semantics

### 11.1 Markdown, plain text and code

- Use allowlisted Markdown AST; paragraphs, blank lines, lists, blockquotes, and fences must not be flattened.
- The code block retains indentation and line breaks, and displays language label and copy; when highlighting fails, it falls back to plain monospace.
- For streaming unclosed fences, use plain monospace first, and then highlight it after commit; do not use half of the code as an action.
- External URLs only allow `http/https`; local paths in model text are recognized as display-only
`pathCandidate`, but it must go through the Host ref/capability of the same item before it can be clicked.

### 11.2 File paths and diff

- The first screen displays `[file icon] parser.ts`, and the absolute path is not allowed to widen the layout.
- hover/focus shows full path and can be copied; only `hostTarget=open_file/open_diff` can be navigated.
- `fileChange` displays `+18 -4`; expanded is structured diff, malformed diff displays diagnostic.

#### 11.2.1 Trusted Host ref constraints

`hostTarget` is not a normal string that the model can fill in, but is issued by the Host/daemon during the fact folding phase
ability mark. Model text, model tool parameters, and unvalidated `fileRefs` can only be generated
`{ kind: "path", label, path, visibility: "conversation" }`, cannot generate clickable ref.
Only when the following conditions are met, the adapter can upgrade it to an operational `file`/`diff` ref:

1. Paths are normalized by the daemon within the current workspace root, rejecting `..`, symlink escapes, and
Path outside workspace; artifact/diff id must exist in the durable records of the current `runId`.
2. ref's `threadId`, `runId`, `attemptId`, `participantId` and the current snapshot scope
Consistent and has the same thread's `conversation_item` anchor.
3. `open_file` only allows files that already exist or have been created by this action; `open_diff` only allows
`fileChange` Structured diff of action; `open_artifact` only allows registered artifacts.
4. Host callback checks workspace, thread, run, action and permission again before execution;
The path, label, and `data-*` attributes in the front-end DOM cannot be used as authorization input.

The normalized ref shape is as follows:

```ts
type TrustedHostRef = ConversationOperationSourceRef & {
  readonly kind: "file" | "diff" | "artifact";
  readonly hostTarget: "open_file" | "open_diff" | "open_artifact";
  readonly capabilityId: string; // Host/daemon minted; never model supplied
  readonly workspaceId: string;
};
```

Non-upgradeable model path still shows basename, file icon and full path tooltip, supports copying but not
Navigation actions. `diagnostic(blocked)`/audit source ref is retained when the upgrade fails or the scope is inconsistent.
Must not silently turn into a guessed clickable link. This boundary must be composed of normal, private, and channel.
The surface shares the same adapter and test and does not allow route-local `file://` processing.

### 11.3 Fact row

Each line only has: `icon(16px) + action + basename/real command + attention state + optional disclosure`.
Non-successful status must have text (Working, Blocked, etc.), not just color. Details are expanded in the same line and are not created
A second bubble, a second WorkCell, or a second scroll area.

#### 11.3.1 Default fact row and unique details display rules (refined for this acceptance)

This is an acceptance refinement of a confirmed UI rule that does not add a new design version or change the fact state or execution semantics:

1. The default fact line has only one line, `icon + action + file basename / real command + optional disclosure`.
The full path is displayed through the hover/focus tooltip; whether it can be clicked is still determined by the Host trusted ref.
2. Success is expressed by the completion state of the action, without additional repetitions of `Succeeded/Completed`, `exit 0` or time consumption. status remains at
typed model and accessibility semantics; other state enumerations and diagrams in this article do not require another success label to be displayed.
3. The exit code and elapsed time only appear once each in the expanded details, and do not appear in the summary, title, and details at the same time.
4. Expands only add real output, errors, diffs, or unshown evidence fields; do not copy titles, action summaries, or identical
output. Do not fill in details with a summary because the tool has no additional results; do not provide an empty disclosure when there is no new content.
5. Failure, timeout, cancel and approval must be shown explicitly, cannot be hidden for "brevity", and cannot be merged
to the successful batch. The state of execution must also be identifiable.
6. normal, private, channel and child use the same renderer, batch/disclosure rules.
The child only adds the participant identifier and depth=1 indentation, and does not maintain its own tool UI or scroll container.

Both component testing and packaged macOS acceptance check: folding line, full path tooltip, no duplication of success status
Metadata; after expansion, exit/time consumption is once each, and there is no duplication of title, summary, and output. Three surface and child
Use the same fixture to verify the same renderer behavior.

### 11.4 EnvironmentPopover

Only display the ambient status of active run, up to two lines, for example:

```text
Working · Engineer editing parser.ts
ling-stack · feature/transcript
```

Disappears after run settled; does not repeat final answer, TerminalReport, command output, summary or
memory footer. Click the source icon to focus only the owning timeline row.

## 12. Unification of multiple agents and three types of sessions

Three conversations are not three sets of transcript:

| Surface | Share | Allow Differences |
| --- | --- | --- |
| Normal | `ConversationTimelineFeed`, viewport, root display model/virtualizer, Timeline, registry, row geometry, composer primitives | shell title, model policy |
| Private chat | Same as above | Single participant, no roster/mention |
| Channel | Same as above | roster, topic/branch, multi-agent policy |
| Child Agent | The same root window of parent with atomic renderer, `depth=1` rows | participant label + 1px rail; does not create surface/feed/Timeline |

The multi-Agent of the channel just adds participant spans and fan-in; the sub-Agent's narration, plan,
Command, file, and tool are still the same renderer registry. surface policy must not change item
meaning, sequence, status or disclosure semantics.

### 12.1 Sub-Agent is the expandable interval of the root Timeline

The child Agent reuses the outer session UI, which does not mean mounting a session again in the parent row. The projection layer will each
`subAgentActivity` is represented as a stable header and zero to more depth-1 child display rows; when expanded,
child rows go directly into the same windowed sequence of the root `ConversationTimeline`, using the shared viewport.
They continue to use sharing
renderer registry, source ref, action identity, Markdown/command/file/tool UI, and more
participant rail and depth metadata.

```text
canonical root items + disclosure view state
  -> pure TimelineDisplayModel(rows, segments, locations, potentialRowCount)
  -> one root virtualizer
  -> shared renderer(depth=0|1)
```

`segments` ARIA/participant rail for Agent group only; must not create height containers, overflow or new
Judgment completed. Each mounted child row draws its own connectable rail to avoid a long absolutely positioned line covering hundreds of rows.
Dislocation after dynamic measurement. The collapsed child does not enter `rows`, but the location must be retained. It supports expanding the parent first.
Then locate the real child. Any batch, TerminalReport or fan-in consumer still reads atomic evidence,
The number of display rows cannot be regarded as an execution fact.

Normal, private, and channel all pass their unique feed ref to the same Timeline; window threshold and dynamic height
The anchor contract is completely consistent. Only channels can contain multiple participant spans, but this cannot change messages, code,
Renderer fingerprint of commands, files, tools, and final results.

The three surface shells must not call `useVirtualizer`, nor must they create separate
virtual feed. Short history can be rendered by the root Timeline normal document stream; after reaching `potentialRowCount >= 80`,
Still windowed by the same root Timeline. potential count contains collapsed children to avoid switching windowing when expanded
Mode; display row key contains encoded parent/item identity and stable sequence/partIndex,
Does not contain revision or array index. For the 500-child gate, anchor and current round acceptance list, see detailed component design.
§28.5 and Implementation Plan §6.2–§6.3.

## 13. Module boundaries

```text
packages/contracts
  typed item / lineage / source ref / revision DTO
packages/conversation-ui-core
  canonical projector / batching / surface policy / pure view models
packages/daemon
  evidence fold / snapshot-delta / TerminalReport / fan-in atomic consumers
apps/web/src/shared/conversation/timeline
  ConversationTimeline / registry / row renderers / a11y selectors
apps/web/src/features/*
  surface adapters / scope / callbacks / composer wiring
apps/desktop
  packaged shell / daemon lifecycle / trusted Host file actions
```

Shared UI is prohibited from reading SQLite, parsing raw SSE, calling providers, doing approval or completing judgments. prohibit
The surface route maintains `WorkCell`, `MessageBubble` or a second renderer map by itself.

### 13.1 Migration strategy: keep facts, replace projections

This round is not about rewriting SQLite, Run, or provider sessions. Migration uses adapter-first cutover:

```text
existing ConversationItem / RunEvent / ExecutionAction
  -> strict snapshot adapter（add and test first）
  -> shared projector + Timeline（compare fingerprints in parallel with old callers）
  -> normal/private/channel/child switch mounts one by one
  -> remove production callers of the old WorkCell/activity renderer
  -> remove compatibility selectors/state serving only the old renderer
```

What allows short-term coexistence is "test comparison of the old caller and the new Timeline", which does not allow the user interface to be rendered at the same time
Two results. Because the product has not yet been open sourced and released, the runtime feature flag of the old renderer is not retained; the old
SQLite lines are read through the strict adapter and fail closed when lineage is missing. Each surface cutover
You must first have a parity fixture and then delete the old caller to avoid being unable to locate semantic regression after a one-time major change.

## 14. Acceptance criteria

- The same fixture in normal/private/channel/topic/branch/child gets the same item kind, order,
lineage and renderer fingerprint; the difference is only in shell policy and depth-1 rail.
- start/update/end, SSE reconnect, daemon restart, retry all maintain the same action identity and
 terminal fence.
- Ordinary narratives retain paragraphs, lists, codes, and paths; fact lines include action descriptions, status, icons, and details.
- `reply` turn ends with the final `agentMessage`; `execute` turn ends with the only `terminalReport` result
item is closed, and neither can be re-rendered outside the Timeline.
- No more old workflow skeletons, duplicate summaries, duplicate results below Composer, or square bubbles.
- Any scene with missing evidence, missing anchor, cross-scope, or incomplete fan-in will clearly show blocked/waiting.
- Batches can be expanded to restore atomic children; completion, fan-in, or context semantics are not changed.
- packaged macOS real client completes commands, files, approvals, failures, cancellations, retry, SSE reconnect,
Daemon restart, multi-Agent fan-in and nested narration acceptance.

### 14.1 Evidence traceability

Any UI screenshot must be accessible via `semantic-state.json → item.id → sourceRefs → SQLite/Host
record` reverse check. The acceptance script outputs the following fingerprint:

```text
surface, threadId, turnId, itemId, kind, actionId, runId, attemptId,
participantId, workflowStepId, revision, status, rendererKey, sourceRefIds
```

Execution facts that lack any of the required lineage must not be marked as succeeded by the test; they can only be marked as
`blocked`/`diagnostic`, and retain the fixable source ref. Approval for executing actions is not associated with
`approvalId`, as its own authority, cannot be forcibly filled in as command evidence.

## 14.2 Implementation-level contracts (v3.7 incremental)

This section condenses "Codex style, simple and beautiful" into a boundary that implementers can directly follow. it does not add
The SQLite table does not introduce a second set of sessions; it just combines the existing durable records and daemon evidence
The handover format with shared Timeline is fixed. If the implementation conflicts with this section, update this section first and then change the code.

### 14.2.1 Snapshot, identity and refresh

The history input for `ConversationTimeline` only accepts an immutable `TimelineSnapshot`; `policy` and
Host callbacks are control dependencies, not a second history. The surface adapter must be provided within a rendering cycle
For the same snapshot, it is prohibited to read message, action, and approval separately and then splice them in JSX:

```ts
type TimelineSnapshot = {
  readonly scope: {
    readonly kind: "normal" | "private" | "channel_root" | "topic" | "branch" | "child";
    readonly workspaceId: string;
    readonly threadId: string;
    readonly parentThreadId: string | null;
    readonly anchorItemId: string | null;
    readonly depth: 0 | 1;
  };
  readonly items: readonly ConversationTimelineItem[];
  readonly activeRun: ActiveRunSnapshot | null;
  readonly canonicalRevision: number;
  readonly sseCursor: string | null;
  readonly contextSegmentIdByItemId: ReadonlyMap<string, string>;
};
```

#### Snapshot layering (the only two allowed)

`TimelineSnapshot` only indicates that scope, owner, attempt, revision and display projection have been completed
rendering input. The daemon/API can use another read-only structure to host the original durable records, but it cannot directly
If it is handed over to React, it cannot use the same type name as `TimelineSnapshot`:

```ts
type TimelineSourceSnapshot = {
  readonly workspaceId: string;
  readonly threadId: string;
  readonly coverage: {
    readonly firstSequence: number;
    readonly lastSequence: number;
    readonly completeBefore: boolean;
    readonly completeAfter: boolean;
  };
  readonly conversationItems: readonly ConversationItemSnapshot[];
  readonly executionActions: readonly ExecutionActionSnapshot[];
  readonly approvals: readonly ApprovalSnapshot[];
  readonly artifacts: readonly ArtifactSnapshot[];
  readonly participantSpans: readonly ParticipantSpanSnapshot[];
  readonly terminalReports: readonly TerminalReportSnapshot[];
  readonly revisionWatermark: number;
};

function projectTimelineSnapshot(
  source: TimelineSourceSnapshot,
  surface: ResolvedConversationSurface,
): TimelineSnapshot {
  // Pure adapter: validate scope/coverage, fold evidence, select latest attempt,
  // project atomic items, then optionally add display-only batches.
}
```

The fixed data flow is:

```text
TimelineSourceSnapshot（durable source records）
  -> evidence fold / scope / owner / attempt validation
  -> atomic typed items
  -> reversible display batch (optional)
  -> TimelineSnapshot (only React input)
  -> mountConversationTimeline
```

`coverage` is only used for paging and reconnection continuity, without changing the item order; `contextSegmentId` is only used from submitted
The context assignment goes into the final snapshot. No surface may bypass this link and put
`conversationItems`, `executionActions` or `terminalReports` passed into JSX alone.

`workspaceId` Same as `ConversationTimelineScope`, `ResolvedConversationSurface` and Host
Required field for capability scope; renderer only uses it as lineage authority, never from cwd or path
guess. Surface adapter completes workspace/thread consistency check before creating snapshot. The field names in the implementation package maintain the following correspondence to avoid designing fields
Forms a second set of semantics with TypeScript DTO: `TimelinePosition.sequence` corresponds
`ConversationTimelineItemBase.threadSequence`, `TimelinePosition.conversationItemId`
Corresponds to `itemId`, while `partIndex` remains unchanged. `ConversationSurfacePolicy` in the history chapter is just
For terminology during the migration period, v3.7 code will always use `ConversationInteractionPolicy`, and the old name must not be re-exported.

The minimum shape of `ActiveRunSnapshot` is fixed as follows; it only drives the EnvironmentPopover and does not prove the action
Finish:

```ts
type ActiveRunSnapshot = {
  readonly runId: string;
  readonly status: "pending" | "working" | "waiting" | "reconnecting";
  readonly workspaceLabel: string;
  readonly cwd: string | null;
  readonly branch: string | null;
  readonly modelLabel: string | null;
  readonly sourceRefs: readonly ConversationOperationSourceRef[];
};
```

`ActiveRunSnapshot.status="working"` is ambient chrome copywriting; it is still used in practice
`ConversationTimelineItemStatus="running"` and display `Working`. Both point to the same run, but
Popover does not own action status and cannot complete TerminalReport based on it.

The rules for stable identity are:

```text
conversation item  -> item.id
execution fact     -> actionId（the DOM id for the same action never changes）
participant span   -> participantSpan.id
display batch      -> batch kind + participantId + runId + firstActionId
```

`revision` only indicates content updates of the same identity and must not be used to generate new rows. accepted
`tool_update` must trigger the invalidation of the identity; React key, `data-conversation-timeline-id`
and expanded/focus state remain unchanged. reconnect or daemon restart only replaces the snapshot and cannot append it.
"Restore Complete" bubble.

### 14.2.2 Host capability life cycle

Whether a local path is clickable is not determined by Markdown, `file://` string, or `hostTarget` copy, but by
Short-term capability decisions issued by the Host/daemon. The process is fixed as:

```text
model/history path (read-only)
        │
        ▼
display ref：basename + tooltip + copy
        │  Host validates durable artifact/file/diff before issuing
        ▼
trusted ref：capabilityId + scope + expiresAt
        │  user clicks; Host validates again before the callback
        ▼
open_file / open_diff / open_artifact
```

Ability Contract:

```ts
type ConversationHostCapability = {
  readonly capabilityId: string;       // opaque random id; never model supplied
  readonly capabilityTarget: "open_file" | "open_diff" | "open_artifact";
  readonly refId: string;
  readonly scope: {
    readonly workspaceId: string;
    readonly threadId: string;
    readonly runId: string;
    readonly actionId: string;
    readonly participantId: string;
  };
  readonly issuedAt: string;
  readonly expiresAt: string;          // default <= 5 minutes
  readonly daemonEpoch: string;        // restart invalidates old capabilities
};
```

Issuance conditions: The path is verified by workspace realpath/symlink, and the ref is the same as the current thread/run/action/
participant is consistent, and artifact/diff already exists in durable records. Callback condition: reread
Current scope, permission and realpath, and check that capability has not expired, `daemonEpoch` has not changed,
`refId` still belongs to action. `attemptId` continues to be tracked by the canonical item/source lineage; it is not
Independent authorization field for workspace-file callback because `actionId` is already unique within the current `runId`.
If any check fails, `diagnostic(blocked)` will be displayed and will not be downgraded to a path jump.
After the daemon is restarted, all old capabilities become invalid; Timeline can still restore the fact that when the user clicks again,
adapter reapplies for capability. This neither persists the token nor allows historical screenshots to become authorization credentials.

### 14.2.3 Channel scope and protocol event

Channel protocol events must be bound to the real root `LingThread.id`. `channel:<channelId>` can only be used as a log
or temporary diagnostic string, not allowed as Timeline scope, `threadId` or source ref:

```text
channel root  -> resolved rootThreadId (persisted LingThread.id)
topic         -> resolved topicThreadId + parentThreadId + anchorItemId
branch        -> resolved branchThreadId + forkContextSnapshotId
protocol row  -> owning threadId + anchorItemId + sourceRefs
```

`ChannelMessageRenderersInput` must provide `channelDiscussionRootThreadId`, or call one that returns the equivalent
Information's `resolveChannelThread` adapter. When the real id cannot be parsed:

1. Do not render successful protocol facts;
2. Generate `diagnostic(scope_mismatch)`, retain channel/activity source ref;
3. UI provides "reload channel" instead of silently using synthetic id.

The adapter of the channel root/topic/branch is only responsible for getting `ResolvedConversationSurface`, and then doing the same
`mountConversationTimeline`. In this way, decision, handoff, summary, workflow/task/run life cycle
Although it is `protocolEvent`, it is still possible to link back from the UI row to the actual SQLite thread and anchor.

### 14.2.4 Recovery and completion fence

All input paths (initial snapshot, SSE delta, reconnect replay, daemon restart replay) are
Go through the same evidence fold. The verification sequence is fixed as:

```text
deduplicate eventId
  -> merge entityId + revision
  -> check terminal fence
  -> update durable snapshot
  -> live invalidation
  -> pure projector
  -> display batch (optional)
```

The following states are always computed by atomic evidence, not visible rows:

| Conclusion | Must exist | When missing |
| --- | --- | --- |
| command succeeded | `commandExecution` + exit/status + source ref | `blocked` |
| participant completed | required participant terminal evidence | `waiting` |
| participant blocked | structured blocked result + source ref | `blocked` |
| TerminalReport/fan-in settled | All required participant Conclusions | Not published settled |
| retry latest | new attempt terminal fence | old attempt audit only |

Neither `ready`, `done`, plan step, batch size, last SSE or Composer copy can cross the fence.
Late end/update for old attempts write-only audit diagnostic; main lane continues to show latest attempts.

### 14.2.5 Minimal combination of visual components

The implementation only allows the following tree to avoid the recurrence of "one set of outer layers, one set of channels, and one set of sub-Agents":

```text
ConversationSurfaceShell
├─ Header / roster（surface chrome）
├─ ConversationFeedViewport（only vertical scroll owner）
│  └─ ConversationTimeline（no vertical overflow）
│     ├─ document renderer：user/agent/reasoning/plan
│     ├─ fact renderer：command/exploration/file/tool/approval/protocol/diagnostic
│     ├─ result renderer：terminalReport（execute turn only）
│     ├─ batch renderer：display-only disclosure
│     └─ sub-agent renderer：participant rail + Timeline(depth=1)
├─ EnvironmentPopover（binds only to the active action）
└─ Composer (input, stop, retry, approval control)
```

Only three visual weights are retained above the fold: natural layout of the text, light lines of facts, and status tint that needs to be processed. Facts work
Fixed to `icon + action verb + text status + one disclosure`; success history converges by default, active/
Expand bounded detail only after failed/waiting/blocked. Composer, EnvironmentPopover and
No region outside the Timeline may copy fact text or output; `terminalReport` result row only
Appears once within Timeline. The child Agent only adds participant label and 1px
Rail, cannot change renderer key, row height, font or scroll owner.

### 14.2.6 Implement completion determination

"The code is written" must pass four layers of evidence at the same time. If any layer is missing, it cannot be declared complete:

1. **Contract**: closed union, strict lineage, true `LingThread.id`, Host capability and
exhaustive registry typecheck passed.
2. **Semantic**: The same fixture is in the kind, private/channel/topic/branch/child of normal/private/channel/topic/branch/child
order, status, renderer key, disclosure count and stable id are consistent.
3. **Recovery**: retry, SSE reconnect, daemon restart, approval and fan-in from durable
atomic evidence converges to the same fingerprint.
4. **Packaged UI**: Real macOS client save screenshot, semantic-state, lineage,
redacted logs four-piece set; mocks or browser screenshots can only be marked as simulation.

Visual review only checks whether it conforms to the simple level of document/fact/nested, and cannot cover the failure of the previous three levels.

## 15. v3.7 Codex-parity implementation refinement

Previously v3.5/v3.6 had locked the direction of facts, lineage and unified renderer; v3.7 only tightened the implementation boundaries to avoid
"Looks like Codex" but reforks at runtime. It does not add a new persistence table, does not change the provider session, and does not
Product permissions for the three sessions are not changed. Any code implementation must be uniquely found in the following four pictures and three tables.

### 15.1 Unique conversion of events to visible rows

The model text is just the narrative, and the Host event is the action fact. An action can only be entered along one link from its origin to its end.
Timeline:

```text
agentMessage（optional intent）
       │
       ▼
tool_start ──┐
tool_update ─┼─> durable RunEvent/ExecutionAction
tool_end   ──┘             │
                           ▼
                 evidence fold（deduplication, revision, and terminal fence）
                           │
                           ▼
                 canonical command/file/tool item
                           │
             ┌─────────────┴─────────────┐
             ▼                           ▼
       standalone fact row                   reversible display batch
       （active/attention）          （adjacent safe terminal states only）
```

| input | unique fact owner | required above the fold | prohibited alternatives |
| --- | --- | --- | --- |
| `agentMessage` / `reasoning` | document item | Markdown document flow | "Executed" success badge |
| `tool_start/update/end` | `commandExecution`/typed tool | Verb, status, icon | Add two lines start/finish |
| file write or diff | `fileChange` + artifact/diff ref | basename, statistics, status | model path becomes link |
| approval | `approval` + Composer gate | `Waiting for approval` | Timeline and Composer two buttons |
| child participant | `subAgentActivity` + child items | participant + lifecycle | ready text when completed |
| `terminalReport` / fan-in | atomic evidence projection | conclusion or waiting/blocked | batch number or second result card outside plan step and Timeline |

Each `tool_update` only accepts updates for `revision > currentRevision`; issue a button after acceptance
`actionId` positioned invalidation. React key, DOM id, expanded state and focus are unchanged. terminal
Late events after fence can only write audit diagnostic, and the fact row cannot be reopened.

### 15.2 Scope mapping of three types of sessions and sub-Agents

Surface only parses scope and cannot write another renderer for the same canonical item:

| Surface | `ResolvedConversationSurface.threadId` | Extra chrome allowed | Don'ts |
| --- | --- | --- | --- |
| Normal session | Normal `LingThread.id` | Title, model prompt | Right message bubble, second WorkCell |
| Teammate private chat | Private chat `LingThread.id` | Teammate avatar/name | Private chat exclusive fact card, `@` routing |
| channel root | persistence root `LingThread.id` | roster, channel operations | `channel:<id>` synthetic scope |
| topic | topic `LingThread.id` + parent/anchor | topic title, return parent | copy parent transcript |
| branch | branch `LingThread.id` + fork snapshot | branch identification | use channel id instead of branch thread |
| depth-1 child | parent thread + participant span | 1px rail, participant label | child-specific bubble/scroll owner |

When the real thread cannot be resolved, `diagnostic(scope_mismatch)` must be output. `channel:<channelId>` only
Appears in logs or diagnostics, never enters Timeline snapshot, source ref or completion input.

### 15.3 Dual-objective contracts for document capabilities

"Host target for opening file" and "Editor target selected by user" are two fields and cannot be reused.
`target` string:

```ts
type WorkspaceFileCapabilityTarget = "open_file" | "open_diff" | "open_artifact";
type WorkspaceFileAppTarget = "vscode" | "cursor" | "zed" | "system";

type WorkspaceFileCapabilityRequest = {
  readonly capabilityTarget: WorkspaceFileCapabilityTarget;
  readonly refId: string;
  readonly scope: { readonly workspaceId: string; readonly threadId: string;
    readonly runId: string; readonly actionId: string; readonly participantId: string };
};

type WorkspaceFileOpenRequest = {
  /** Existing API field; semantically the user-selected app target. */
  readonly target: WorkspaceFileAppTarget;
  readonly capabilityId: string;
};
```

The front end first uses `capabilityTarget` to request the short-term opaque capability, and then combines `capabilityId` with the user selection
The `appTarget` is given to the Host. Host rechecks realpath, workspace/thread/run/action/ before callback
participant, permission, TTL and daemon epoch. Any failure preserves the copyable display-only path,
And display `diagnostic(blocked)`; must not silently process diff/artifact by `open_file`.

### 15.4 Simple visual state machine

The first-screen status of each factual row has only one set of vocabulary, and the status transfer does not change the row identity:

```text
Queued ──> Working ──> Succeeded
   │          │  ├──> Failed
   │          │  ├──> Cancelled
   │          │  └──> Waiting for approval ──> Working | Blocked
   └────────────────────────────────────────> Blocked
```

- `Queued`/`Succeeded` converges to one line by default; `Working` expands bounded tail by default;
`Waiting`/`Failed`/`Blocked` Expands one layer by default to restore details.
- row is fixed to `icon + action verb + text status + one disclosure`. The color is only tint, not
Responsible for state semantics alone.
- Narratives, commands, files, tools, and TerminalReport do not copy each other's text. Composer only has input,
stop/retry and approval action; EnvironmentPopover only has the current ambient state.
- child only adds participant rail and label, reusing the parent renderer key, font, line height, and disclosure
And the only scrolling container; depth=2 displays `diagnostic(nested_depth_exceeded)` uniformly.

### 15.5 Evidence that must be locked before starting work

Before implementing the PR and entering the code, first generate the following four expectations for the same fixture as failed tests and UI selectors
The benchmark:

```text
fixture.json        canonical item + lineage + scope
semantic-state.json kind/status/revision/depth/rendererKey
lineage.json        item/action/run/attempt/participant/source refs
visual-contract.md  first-screen examples for document/fact/nested/attention
```

The same fixture is in normal/private/channel/topic/branch/child `itemKinds`, order,
stable ids, `rendererKeys`, status copy and disclosure number must be the same; differences are only written to shell chrome,
policy hints and participant rails. When this parity fixture is not passed, the old caller must not be deleted, nor
Screenshots are not allowed to be used to determine "uniform completion".

### 15.6 Actual renderer binding and simple layout

To avoid "the same kind being drawn as different things on different pages", the following table is the only binding implemented. `lane`
Describes the semantic location, `rendererKey` describes the code registry; both must be in the fingerprint fixture
Appear.

| kind | lane | rendererKey | first screen status | default disclosure |
| --- | --- | --- | --- | --- |
| `userMessage` / `agentMessage` | document | `message.document` | no status badge | no |
| `reasoning` | document | `message.reasoning` | `Thinking` (security summary) | no |
| `plan` | structured document | `document.plan` | `Plan · {step summary}` | When there are only unfinished steps |
| `commandExecution` | fact rail | `fact.command` | `Run {command} · {status}` | active/attention time |
| `exploration` | fact rail | `fact.exploration` | `Read/Search {target} · {status}` | active/attention time |
| `fileChange` | fact rail | `fact.file` | `Edited/Created {basename} · {status}` | When there are diff/multiple files |
| typed tool | fact rail | `fact.tool` | `{verb} {target} · {status}` | When there is input/result |
| `approval` | fact rail | `fact.approval` | `Waiting for approval` or decision result | waiting/attention time |
| `protocolEvent` | fact rail | `fact.protocol` | verb + agreement status | when described |
| `subAgentActivity` | nested rail | `agent.nested` | participant + lifecycle | when there are child items |
| batch | display rail | `batch.command` / `batch.exploration` | `Ran N commands` / `Read N items` | Reversible expansion |
| `diagnostic` | attention rail | `diagnostic.blocked` | `Activity unavailable · Blocked` | Default layer |

The layout rules are fixed to:

```text
document:  max-width 760px；paragraphs/lists/code retain their original structure; no message bubble
fact:      lightweight single line at 100% width; 16px icon on the left, action/status in the center, one disclosure on the right
detail:    expand within the same row; stdout/stderr show only a bounded tail, with no inner scroll container
nested:    1px participant rail under the parent row; the child reuses the same font, line height, and renderer registry
```

The status words of the fact row are closed sets: `Queued`, `Working`, `Waiting`, `Waiting for approval`,
`Succeeded`, `Failed`, `Cancelled`, `Blocked`. Among them `Waiting for approval` only means approval
Wait, dependency/fan-in/insufficient evidence uses `Waiting` and shows the reason. `Done`, `Ready`, `Processed` can only
As a model statement or legacy data diagnostic, not as a completion status of a fact line. Colors are only available in tint; icon, text and
`aria-label` must independently express the same state. When the output exceeds the fold limit, display a truncation prompt and trusted artifact action instead of
Terminal content is crammed into a second scrollable panel.

The `Queued` here is the copy seen by the user; the internal state enumeration can still use the existing `pending`, only in shared
The renderer's state mapping layer transition avoids mistaking display copy changes for SQLite/API schema migration.

### 15.7 State Ownership Matrix

The same fact can only be owned by one area, and other areas can provide at most positioning entrances:

| Zone | Possession Allowed | Explicitly Prohibited |
| --- | --- | --- |
| `ConversationFeedViewport` | The only vertical overflow, bottom and historical anchor | Only carries projected DOM; reading SQLite/SSE, sorting items, and judging fan-in are prohibited |
| `ConversationTimeline` | item, revision, disclosure, focus | Create a second vertical overflow, read SQLite/SSE, determine fan-in, and issue capability |
| `EnvironmentPopover` | Two lines of ambient hint for the current `activeRunId/actionId` | Historical action, TerminalReport, completion summary |
| `Composer` / approval dialog | input, stop, retry, approval decision | copy command/output/status, second approval row |
| `terminalReport` result row | Final state conclusion of atomic evidence | Read batch number, copy command output, and repeat rendering outside Timeline |
| right dock / artifact preview | preview of source ref | recreate timeline row or change completion |

If a UI requirement cannot be classified into the above table, add typed item or update owner first, and then write JSX; it must not be included in a certain
Temporarily append summary to surface. This can directly block the "still waiting above, completed below" and "edited files"
Then a red summary" and other repeated statuses appeared.

### 15.8 Minimum implementation contract for starting construction

The following contracts are convertible directly to TypeScript types, DOM selectors, and component tests by implementers
Minimal closed loop. It's not a new persistence model; all fields come from `TimelineSnapshot` or its pure projection.

```ts
type TimelineRenderModel = {
  readonly item: ConversationTimelineItem;
  readonly lane: "document" | "fact" | "nested" | "attention";
  readonly rendererKey: string;
  readonly statusText?:
    | "Queued"
    | "Working"
    | "Waiting"
    | "Waiting for approval"
    | "Succeeded"
    | "Failed"
    | "Cancelled"
    | "Blocked";
  readonly defaultExpanded: boolean;
  readonly hasDisclosure: boolean;
};

function projectRenderModel(item: ConversationTimelineItem, depth: 0 | 1): TimelineRenderModel {
  // Pure: no route, I/O, provider payload, or Host authorization.
  // The registry is exhaustive over item.kind.
}
```

The DOM structure of each item is fixed to one layer of owning row. The test only relies on semantic attributes and does not rely on pixels or copywriting translation:

```text
ConversationTimeline[data-conversation-timeline]
├─ article[data-kind=userMessage|agentMessage]              document lane
├─ article[data-kind=commandExecution][data-action-id]     fact rail
│  ├─ header: icon + verb + status
│  └─ details: optional bounded tail/diff/tool result
├─ header[data-kind=subAgentActivity][data-depth="0"]       participant disclosure
└─ article[data-depth="1"][data-conversation-row-key]        atomic child rows in root window
```

Must meet:

1. A `actionId` only has a `article` and a React key; `revision` only changes attributes and details;
start/update/end, reconnect, restart do not append the second article.
2. `document` item does not have a fact-row border, status tint, disclosure, or command output; code,
List and path structures are preserved by `ConversationContentPart`/Markdown AST.
3. `fact`/`attention` The first screen title of item comes from typed payload, which is fixed to action verb + status;
When payload, anchor or lineage are missing, it can only be `Activity unavailable · Blocked`.
4. Details are only expanded within the owning row. When the bounded tail exceeds 240px, a truncation prompt and trusted
Artifact entry, partial vertical `overflow` container cannot be created.
5. `subAgentActivity` only adds participant rail and `depth=1`; child item reuses the same
`rendererKey`, status copy, line height, disclosure and scroll owner. `depth=2` directly generated
 `diagnostic(nested_depth_exceeded)`.

The state copy is only mapped once in the renderer to prevent the surface from inventing its own copywriting:

```text
pending   -> Queued
running   -> Working
waiting + approval   -> Waiting for approval
waiting + other      -> Waiting
succeeded -> Succeeded
failed    -> Failed
cancelled -> Cancelled
blocked   -> Blocked
```

`Done`, `Ready`, `Processed` can only be used as model narratives or old data diagnostics, and can never enter facts
The success status of the row. This mapping should have a separate pure function test and be in normal/private/channel/child
Comparison results in parity fixture.

### 15.9 Target output of a real turn

This is a minimal visual example of implementation sharing with real-world collections on macOS; it illustrates hierarchy and ownership and does not specify specific colors:

```text
I will inspect parser.ts first, then run the tests.

⌁ Read src/parser.ts · Succeeded                         [Details]
▣ Run pnpm test · Working                              [Details]
  packages/ui › test/unit …
▱ Edited parser.ts · Succeeded · +18 -4                 [Details]

Engineer
  I reviewed the empty-token boundary condition.
  ▣ Run pnpm test -- --filter parser · Failed · exit 1   [Details]
```

Expand/collapse, SSE updates, daemon restarts or retry only change `revision/status/detail` on the same line.
`reply` turn the final `agentMessage` interpretation result; `execute` turn appends the unique
`terminalReport` result row. Neither replicates commands, file statistics, or approval controls.
Composer only displays the input and current control actions, EnvironmentPopover only displays the two lines of active run ambient
hint. This example must have the same item order and renderer fingerprint in normal, private chat, and channel.
The channel only additionally shows roster/participant rail.

## 16. Frozen Decisions

1. A canonical timeline + a renderer registry, three sessions and sub-agents are unified.
2. Markdown is the narrative; Host evidence is the fact.
3. Full SQLite history persistence; `contextSegmentId` only comes from submitted
   `TurnContextAssignment`/`ContextSnapshot`. Explicit choices, structural rules, and
   restricted model proposals can become an assignment only after `ContextSegmentationPolicy`
   verifies them; UI batches and original model text can never write it directly.
4. Batch only performs reversible UI projection and does not add new SQLite tables or summary records.
5. Switch directly during the unreleased development stage and the old renderer compatibility layer will not be retained.
6. The child timeline is at most one level; if evidence is missing, the structured blocked is returned.
7. TerminalReport/fan-in only reads atomic evidence and never reads the batch number or ready text.
8. All surface and depth-1 sub-Agents pass the same timeline mount/renderer registry;
Surface only provides scope, policy, chrome and Host callbacks.
9. Use document lane for normal messages; fact rail for actions; any old workflow skeleton,
   second summary owner, or route-local renderer is not part of v3.7.
10. Channel protocol events must use the true `LingThread.id`; disallow `channel:<channelId>` as
    the Timeline scope. If it cannot be parsed, fail closed with `diagnostic(scope_mismatch)`.
11. trusted file/diff/artifact ref uses short-term Host capability; daemon restart makes old token
Invalidated, the fact is still restored from SQLite and re-issued on click.
12. All surface and depth-1 sub-Agents must pass the same `mountConversationTimeline` and end with
Semantic fingerprint, lineage, and true packaged macOS evidence acceptance.
13. v3.7 only replaces transcript projection and renderer, and does not rewrite durable SQLite/Run data;
The old WorkCell can only be used as a comparison during the migration period and cannot be used as the second owner of production.
14. "Simple and good-looking" is fixed to three levels of visual weight: document lane, fact rail, and attention state; not allowed
Added surface-specific row grammar for normal/private/channel/child.

No unresolved design decisions for v3.7. Implementation deviations must update this
document before code changes.

## 17. v3.7 implementation refinement: Host authority, dedicated viewer and single surface cutover

This section implements the principles that have been frozen in the previous version into three boundaries that are easily bypassed by "temporary implementation". they are
Achieve a hard threshold before entering packaged macOS acceptance.

### 17.1 Two-stage trust of Source ref

Paths in the model body are always display-only. Files, diffs, and artifact refs in the Host fact cannot be
Only the `scope` passed from the front end is trusted. The opening process is fixed as:

```text
atomic item sourceRef
       │
       ├─ issue: daemon validates workspace/thread/run/action/participant/step/ref from SQLite
       │        + realpath + permission, issuing a short-lived opaque capability
       ▼
trusted ref（carries only capabilityId and never writes the token back to history）
       │
       ├─ preview: POST /workspace-files/preview（body carries capabilityId + transcriptScope）
       │          daemon revalidates capability, realpath, TTL, daemonEpoch, and permission
       └─ click: daemon revalidates capability, realpath, TTL, daemonEpoch, and permission
       ▼
dedicated Host viewer: open_file / open_diff / open_artifact
```

The file preview in the Dock on the right belongs to the same trusted source ref and cannot be returned without capability.
`GET /workspace-files/preview`. Only available for normal workspace browsing without transcript scope
GET adapter; once the Timeline item carries capability, both preview and external opening must go through capability-bound
POST and retain the same `displayPath`/line focus in the response. capability and transcript scope are not included
URL to avoid entering access logs.

Issuing authorization must verify the following relationships and cannot just compare path strings:

| Relationship | Verification Source | Failure Result |
| --- | --- | --- |
| workspace → cwd | `LingThread.workspaceId` with registered workspace root | `scope_mismatch` |
| thread → run/turn | `RunSession.threadId`, `LingTurn.threadId` | `scope_mismatch` |
| action → run | durable `ExecutionAction`/RunEvent fold | `missing_lineage` |
| participant/step → action | action lineage or participant span | `owner_conflict` |
| ref → action/artifact | action `sourceRefs/targetRefs`, `RunArtifact` | `missing_context_source` |
| permission → target | current Host permission snapshot | `blocked` |

`open_file` only allows file viewing/editing targets; `open_diff` must enter the review/diff viewer;
`open_artifact` must enter the artifact preview/review viewer. Dedicated viewers can reuse the same
Right Dock, but it cannot silently downgrade diff/artifact to a normal file, nor can it create a new line in the Timeline.

### 17.2 The only output of Surface cutover

Each surface adapter can only hand over the following objects to `mountConversationTimeline`:

```ts
type ResolvedConversationSurface = {
  readonly kind: "normal" | "private" | "channel_root" | "topic" | "branch" | "child";
  readonly workspaceId: string;
  readonly threadId: string;
  readonly parentThreadId: string | null;
  readonly anchorItemId: string | null;
  readonly depth: 0 | 1;
  readonly policy: ConversationInteractionPolicy;
  readonly chrome: { readonly title: string; readonly participantIds: readonly string[] };
};
```

The adapter must not export renderers, sorters, Markdown parsers, batch functions, or second scroll owners.
A canonical turn can only generate one Timeline snapshot; the channel is old `turn.blocks`, WorkCell
operation block, TerminalReport summary and Composer summary must be normalized into snapshot first.
Then drawn by a unique registry. When retaining the old block as a migration adapter, it cannot be mounted to production at the same time
DOM; history lines lacking strict lineage are converted to `diagnostic(blocked)`.

### 17.3 Recovering and completing atomic reads of decisions

`TerminalReport` and multi-agent fan-in only read atomic in canonical projector output
operation evidence:

```text
required participant evidence
  ├─ all terminal succeeded          → settled/succeeded
  ├─ any terminal failed/cancelled   → failed/cancelled
  ├─ structured blocked              → blocked
  └─ missing/active participant      → waiting
```

`ready`, `done`, plan step, batch number, and natural language of sub-Agents cannot change the above results. SSE
Reconnect and daemon restart first rebuild the action map from SQLite, and then update the same with `actionId + revision`
DOM row; late events after terminal fence can only enter audit. The new capability is only available after recovery
Re-issue when a click occurs, and the tokens of the old daemon epoch will be invalid.

### 17.4 Codex-parity visual acceptance criteria

The point of reference for Codex is information layering, rather than duplicating internal sessions:

```text
document lane   Markdown / agentMessage / reasoning
fact rail       command / file / tool / approval / protocol
nested rail     participant + depth-1 child using the same registry
ambient shell   EnvironmentPopover / Composer / Right Dock
```

document lane does not use square message bubbles; fact rail only displays `icon + action + goal + non-success status + optional
disclosure`; Successful history converges by default; active/attention only expands bounded detail. Successfully passed perfect verb
and accessible semantic expression. Other states are expressed by text, icon and `aria-label` at the same time. You cannot rely only on color. This caliber is suitable for ordinary, private chat, and channel
root/topic/branch and sub-Agents, surface only change chrome, participant rail and permission prompt.

### 17.5 Runtime interface of Source snapshot and surface mount

The implementation no longer passes "message list, operation rows, protocol blocks, TerminalReport" separately to React.
daemon/API adapter first constructs `TimelineSourceSnapshot`, and then generates it by pure projector
`TimelineSnapshot`; The Web only consumes the latter:

```ts
// `TimelineSourceSnapshot` is defined once in §14.2.1.
type ConversationTimelineMountInput = {
  readonly snapshot: TimelineSnapshot;
  readonly policy: ConversationInteractionPolicy;
  readonly depth: 0 | 1;
  readonly className?: string;
  readonly ariaLabel?: string;
  readonly cwd?: string;
  readonly callbacks: ConversationTimelineCallbacks;
};
```

`TimelineSourceSnapshot` only contains durable records and accepted live revisions; it does not include route JSX,
display batch, expanded state, ambient floating window copy, or Composer state. `projectTimelineSnapshot()` fixed
implement:

```text
validate scope/coverage
  -> canonical atomic projection
  -> latest-attempt/owner resolution
  -> display-only batching
  -> renderer registry
  -> semantic fingerprint
```

The surface adapter must not splice historical content before and after mount. Paged loading only extends snapshot coverage;
It cannot use the first row of the current page as the new starting point for sorting, nor can it form a batch across coverage gaps. Page missing at boundary
Keep the stable continuation marker and recalculate adjacent batches after loading is complete.

`mountConversationTimeline()` only performs the last step: combine canonical `TimelineSnapshot` with the
The renderer callbacks determined by the surface policy are handed over to the registry and the semantic fingerprint is returned. it
Do not sort, project, read durable records, or create batches again.

### 17.6 Lineage shape of Source-ref callback

Every time a file, diff, or artifact is opened, the lineage of the owning item must be bound. callback cannot only receive
a trusted path:

```ts
type ConversationTimelineItemLineage = {
  readonly workspaceId: string;
  readonly threadId: string;
  readonly conversationItemId: string;
  readonly runId: string | null;
  readonly attemptId: string | null;
  readonly actionId: string | null;
  readonly participantId: string | null;
  readonly workflowStepId: string | null;
  readonly sourceRefs: readonly ConversationOperationSourceRef[];
};
```

Callbacks are not redefined here; use canonical `ConversationTimelineCallbacks` from §10.

The renderer only hands the lineage of the current item to the callback as is; it does not issue tokens or fill in the default values.
The daemon's issue endpoint uses SQLite to re-verify the lineage/ref relationship, and the redeem endpoint re-verifies
capability, TTL, daemon epoch, permission and realpath. Failure in any step only affects the navigation and does not change it.
Timeline facts that have been persisted.

### 17.7 Channels and unique projections of nested Agents

The old channel `turn.blocks`, workflow skeleton, operation transcript block can continue to be read as old
The data is input to the adapter, but the production DOM only allows the following one outlet:

```text
channel turn + protocol records + participant spans + actions
  -> one TimelineSnapshot
  -> one mountConversationTimeline()
```

You must not render `turn.blocks` before appending the Timeline, nor must it be a run activity, workflow step or
TerminalReport mounts Timeline once each. The interactive control of proposal/approval enters its owning row
disclosure; coordinator narration enter `agentMessage`; workflow/handoff/decision enter
`protocolEvent`; sub-Agent narration and facts into a `subAgentActivity.childItems`.

The depth-1 child does not have independent fetch, scroll, batch, status-copy or source-ref callbacks. it
Inherit the registry, view store and callbacks of the parent Timeline, and only add participant rail. depth-2
The request becomes `diagnostic(nested_depth_exceeded)` in the projector stage and cannot continue recursively in React.

### 17.8 End states, restoration and completion generations

In order to prevent "the top is still waiting and the bottom has started the next task", each attempt has a durable
completion generation. TerminalReport/fan-in only reads the highest committed generation:

```text
generation g atomic evidence
  -> all required participants terminal or structured blocked
  -> commit TerminalReport(g)
  -> terminal fence(g)
  -> later events only audit
```

retry creates `g+1`/new attempt; the main Timeline only projects the latest valid generation, and the old generation enters
audit. SSE reconnect and daemon restart rebuild action map and generation from SQLite, disallowing
Request count, fixed sleep, visible batch number or "done/ready" inference in agentMessage done.

### 17.9 Construction start fixture and acceptance evidence format

The implementation starts from the same canonical fixture to avoid making up inputs for normal/private/channel respectively. fixture
is test data, not new runtime storage; it must be obtainable by SQLite/Host record playback and does not contain real
token, absolute user path, or provider secret.

```json
{
  "fixtureId": "codex-parity-basic-01",
  "simulation": true,
  "scope": {
    "workspaceId": "workspace:test",
    "threadId": "thread:root",
    "kind": "normal",
    "parentThreadId": null,
    "anchorItemId": null,
    "depth": 0
  },
  "items": [
    {
      "id": "item:assistant:1",
      "kind": "agentMessage",
      "sequence": 1,
      "parts": ["paragraph", "code", "fileRef"]
    },
    {
      "id": "action:read:1",
      "kind": "exploration",
      "sequence": 2,
      "actionId": "action:read:1",
      "runId": "run:1",
      "attemptId": "attempt:1",
      "participantId": "participant:ling",
      "workflowStepId": null,
      "status": "succeeded",
      "sourceRefIds": ["ref:file:parser"]
    }
  ]
}
```

Each surface's `semantic-state.json` contains at least the following fields; the field names are test interfaces and cannot be localized
Copywriting alternative:

```json
{
  "surface": "channel_root",
  "threadId": "thread:root",
  "canonicalRevision": 7,
  "sseCursor": "cursor:7",
  "timeline": {
    "itemKinds": ["agentMessage", "exploration", "commandExecution"],
    "itemIds": ["item:assistant:1", "action:read:1", "action:cmd:1"],
    "rendererKeys": ["message.document", "fact.exploration", "fact.command"],
    "statusValues": ["none", "succeeded", "running"],
    "statusTexts": ["", "Succeeded", "Working"],
    "disclosureCount": 2,
    "scrollOwnerCount": 1
  }
}
```

`lineage.json` must be able to link back from each fact line to `threadId → turnId → itemId → actionId →
runId/attemptId → participantId/workflowStepId → sourceRefs`. The packaged macOS `case.json`
Also indicate `simulation=false`, client bundle/version/hash, real input, start and end time and daemon
epoch; `logs.redacted.txt` can only retain status, id, revision, event type and error code, token, must be removed
Cookies, user home directories, secrets and file contents in full command parameters.

An acceptance record is only valid when the following relationships are established at the same time:

```text
screen row data-*  -> semantic-state.itemIds
semantic-state.itemIds -> lineage.json
lineage.sourceRefs -> durable SQLite / Host evidence
run/attempt terminal fence -> TerminalReport / fan-in conclusion
```

Any missing screenshots, semantic state, lineage and desensitization logs, or `simulation=true`, can only be marked as debug
Evidence, cannot be marked as packaged acceptance. Such a "simple and beautiful" visual result and the "really happened" Host
Facts are clearly separated and can be reproduced on a case-by-case basis with subsequent implementation and review.

## 18. Final Checklist for Implementers

Before you start modifying any surface, you must establish each item:

- The input is one `TimelineSnapshot`, not multiple message/action/block lists;
- The output is one `mountConversationTimeline()`, not multiple local Timelines/WorkCells;
- `actionId + revision` corresponds to a DOM row and does not reopen after terminal fence;
- Files, diffs, and artifacts use different capability targets and dedicated viewers;
- source-ref callback with complete owning lineage, Host issue/redeem are all re-verified;
- batch only acts on the display copy of atomic items and does not participate in context, TerminalReport or fan-in;
- The renderer fingerprint of normal/private/channel/topic/branch/child is consistent;
- The packaged macOS case also saves screenshots, semantic state, lineage and desensitization logs.

When any of the above items is missing, the status must be recorded as implementation incomplete; it does not matter if the single test passes or the partial screenshot looks good.
It cannot replace this closed loop.

## 19. contract gate current code to v3.7 breaking contract

This section is the contract delta that must be completed before starting construction. It comes from an item-by-item review of current code and is not new
Product Scope: Currently `ConversationItemV1` No dedicated `terminal_report` kind, TerminalReport
The publisher will write the report Markdown as `assistant_message`; internal `LingTerminalReportRecord`
Although there are `generation` and `publishedMessageId`, the `TerminalReportDto` used by the Web does not
generation or final-result item identity. Such an API cannot allow the projector to use retry, SSE
After reconnection and daemon restart, the highest committed generation is reliably selected, and it is impossible to distinguish between model description and
Host result. Reliance on `committedAt`, array order, or text content guessing is not allowed.

The project is still under development, so v3.7 adopts a one-time contract/schema migration and does not retain the old
`assistant_message` TerminalReport renderer, dual-write or runtime feature flag. Migrate old development data
It is not equal to being compatible with the old renderer: after the migration is completed, the production path will only read the new contract.

### 19.1 Canonical final-result item

The closed union of `conversation_items` adds a persistent anchor:

```ts
const conversationItemKindsV1 = [
  "user_message",
  "assistant_message",
  "tool_call",
  "tool_result",
  "approval_request",
  "approval_decision",
  "handoff",
  "operation_state",
  "artifact_ref",
  "terminal_report",
  "system_event",
] as const;

type ConversationTerminalReportPayloadV1 = {
  readonly reportId: string;
  readonly generation: number;
  readonly sourceKind: "workflow" | "run" | "turn";
  readonly sourceId: string;
  readonly evidenceFingerprint: string;
  readonly outcomeStatus:
    | "succeeded" | "partially_succeeded" | "blocked" | "failed" | "cancelled";
};
```

This Item uses `actorType="system"` because it is Host committed result, not Agent readme;
`domainRefs` contains at least `terminal_report`, `turn`, the original source, and the applicable `run/workflow`.
Its payload only saves the fields required for join/verification and does not copy report Markdown, command output or artifact content.
Visible headers, summary, changes, verification and risks are read from the corresponding committed report DTO.

`resultItemId` uses the stable id derived from `reportId`; replay of the same report can only hit the same Item.
The new generation creates a new report and a new result Item, and points to the previous generation result through `supersedesItemId`
Item. The main Timeline only projects the highest committed generation; older generations are still traceable in audit.

### 19.2 Conversation detail projection

generation belongs to publication metadata of `LingTerminalReportRecord` and should not be forced back
`TerminalReport` Content model. The Conversation detail API returns an explicit join view instead:

```ts
type ConversationTerminalReportProjectionDto = {
  readonly report: TerminalReportDto;
  readonly generation: number;
  readonly resultItemId: string;
};

type ConversationDetailResponse = {
  // other canonical records omitted
  readonly conversationItems: readonly ConversationItemV1[];
  readonly terminalReports: readonly ConversationTerminalReportProjectionDto[];
};
```

The join key of projector is fixed to
`terminal_report.payload.reportId == terminalReports[].report.id`, and verify generation,
thread, turn, source, evidence fingerprint and `resultItemId` are all consistent. The following situations will always be output
`diagnostic(blocked)`, Markdown assistant message must not be returned:

- result Item report cannot be found, or report does not have committed/fallback status;
- Item/report generation is inconsistent;
- `resultItemId`, thread, turn or evidence fingerprint are inconsistent;
- There are two committed result Items in the same source/generation;
- The highest generation has no final-result Item anchor.

Internal field `publishedMessageId` is renamed to `resultItemId`; SQLite migration can
Old columns are mapped to new columns, but daemon/core/Web does not preserve double fields, double reads, or double renderers after migration. Channel needs
It can be seen that `ChannelMessage` grouping is derived from result Item by adapter, no longer allowing "message publishing" to become
Fact owner of TerminalReport.

### 19.3 Assistant text segmentation

The key to the Codex style is not the Markdown style, but that the provider text and Host Item are not aggregated into one
Vague message. Each provider text segment is submitted as independent at the tool/action boundary
`assistant_message` Item; streaming only updates the revision of the current segment:

```text
agent text segment A -> assistant_message(narration)
tool call/result      -> canonical tool/action anchors
agent text segment B -> assistant_message(narration or terminal text)
TerminalReport commit -> terminal_report result Item
```

`ConversationAssistantMessagePayloadV1` Added Host-assigned `presentationRole`:

```ts
type ConversationAssistantPresentationRoleV1 =
  | "narration"
  | "reply_result"
  | "execution_summary";
```

- `narration`: Tool context used to explain what is being done, always visible as `agentMessage`;
- `reply_result`: A normal answer without executed-work report, which is the only result of reply turn;
- `execution_summary`: The final text of the provider after actual execution, which can be used for TerminalReport synthesis
Or audit; once the same turn's `terminal_report` is committed, the default Timeline will no longer render it.

The role is written by the daemon based on the accepted atomic evidence and turn finalization, and the label is not output by the model.
It is also not classified by keywords in the text. If the executed work has finalized but the report has not yet been committed, the Timeline is
The same turn outcome slot shows lightweight `Finalizing result` protocol state; after report committed
Replaced in place with `terminalReport` row. If the report fails, it will be replaced by the recoverable blocked diagnostic. It cannot
Redisplays an unvalidated model success summary.

### 19.4 Atomic publication transaction

The publication barrier of TerminalReport must submit the following four results at once:

```text
validate highest generation + Completion Gate
  -> commit LingTerminalReportRecord(g)
  -> append terminal_report ConversationItem(resultItemId, g)
  -> link supersedesItemId / resultItemId
  -> append outbox + invalidation
  -> COMMIT
```

If any step fails, the entire process will be rolled back; report committed but no result Item cannot appear, or Item is visible but report
Still a draft. Uniqueness constraints cover at least `(source_kind, source_id, generation)` and
`result_item_id`. After the transaction is submitted, the projector only needs a pure join and does not need to wait for the second endpoint or use fixed
sleep guesses whether publication is completed.

When migrating old development data at one time, only conversion can pass `terminal_report` domain ref uniquely associated report,
assistant Item for turn and source; old rows that cannot prove the relationship remain in audit and are added to the main Timeline
Generate blocked diagnostic. Don't infer reports based on Markdown titles, temporal proximity, or text similarity.

### 19.5 Contract gate slice in implementation (unaccepted baseline)

The current implementation of worktree is connecting the above contract to the following boundaries. The following describes the target implementation shape and current
WIP does not indicate full typecheck, integration testing, or packaged macOS acceptance; subsequent phases must be based on these
Incremental implementation on the edge, can't reintroduce the "report as assistant Markdown" bypass:

1. contracts closed union contains `terminal_report`, assistant payload contains written by Host
`presentationRole`; old development callers are normalized to `narration` at write boundaries and will not generate the second
renderer or second history.
2. `ling_terminal_reports.result_item_id` is the only publication identity; migration 127
Rename the `published_message_id` atom of the existing development database and create a unique index for the result item.
3. workflow/run publisher generates system Item and payload of `result_terminal_report:{reportId}`
Only the report join verification fields are saved; the text, changes, verification, and artifacts are still only retrieved from the report
DTO read.
4. A pure projector of `conversation-ui-core` selects the highest committed generation on the same source,
Strictly verify the generation, source, turn, and fingerprint of the result Item; only output if there is a missing anchor or conflict
diagnostic, does not fall back to assistant text.
5. The renderer registry will fixedly map the projection kind `terminalReport` to `result.terminal`;
execute turn's `execution_summary` is suppressed after result commit, reply turn's
`reply_result` still appears as the only text result.

This WIP can only be generated after the contract gate executable gate, Web typecheck and directed daemon/API tests all pass.
It can be called completed contract gate contract/result-anchor gate; it does not represent evidence integration evidence fold, surface migration full surface
Switch or packaged macOS acceptance has been completed.

### 19.6 contract gate executable gate

The contract gate must first lock the following facts with failure testing before starting the evidence integration business implementation:

1. `conversationItemKindsV1` and payload validator accept `terminal_report`;
2. conversation detail projection exposed `generation + resultItemId`;
3. reply fixture only displays `reply_result`, execute fixture only displays one
 `result.terminal` outcome owner;
4. `narration` continues to be visible in child/parent, `execution_summary` is suppressed after report commit;
5. highest committed generation, missing join, duplicate generation and fingerprint mismatch
All have deterministic results;
6. The semantic fingerprint contains `result.terminal/reportId/generation/resultItemId`;
7. normal/private/channel/topic/branch/child uses the same fixture to get the same result.

After this set of contracts is completed, TerminalReport truly becomes a Ling equivalent to the Codex typed result item.
Result layer instead of restyled assistant Markdown.

## 20. v3.8 Codex-parity implementation blueprint

This section is direct input from the implementer. It breaks "as simple and beautiful as Codex" into compilable types, unique
Data flow, stable DOM structure, and reproducible proof of acceptance. v3.8 does not change v3.7 frozen SQLite
Topology, Thread mapping, `contextSegmentId` rule or completion authority; it just implements the rest
Boundaries are written as unguessable engineering contracts.

### 20.1 The unique data flow of a turn

```text
Host event / SQLite row / SSE delta
        │
        ▼
TimelineSourceSnapshot（source facts + coverage + watermark）
        │  daemon：scope、redaction、dedupe、revision、terminal fence
        ▼
EvidenceFold (one current revision per actionId)
        │
        ▼
CanonicalTranscriptProjector (pure function)
        │  owner、attempt、context、lineage、order、result anchor
        ▼
TimelineSnapshot（contains only validated atomic typed items）
        │
        ├─ optional display-only batching (not persisted)
        ▼
ConversationTimeline（only history owner）
        │
        ├─ document lane：Markdown / code / path
        ├─ fact rail：command / file / tool / approval / protocol
        ├─ result lane: terminalReport for the execute turn
        └─ nested rail：depth=1 child，reuse the same registry
```

`TimelineSourceSnapshot` must not be passed directly to React; `TimelineSnapshot` must no longer perform I/O, sorting,
Complete a judgment or factual guess. Any surface, Composer, EnvironmentPopover or Right Dock can only
Consume an already projected snapshot or its stable source ref.

### 20.2 Minimum type shape (implementation contract)

The following fields are a minimum set, with fixed field names and semantics; extended fields unrelated to products can be added, but cannot be deleted.
Rename or demote fact fields to optional guesses:

```ts
type TimelineSourceSnapshot = {
  scope: ResolvedConversationSurface;
  conversationItems: readonly CanonicalConversationItem[];
  actions: readonly CanonicalExecutionAction[];
  approvals: readonly CanonicalApprovalRecord[];
  artifacts: readonly CanonicalArtifactRecord[];
  participantSpans: readonly CanonicalParticipantSpan[];
  terminalReports: readonly CanonicalTerminalReportProjection[];
  sourceRevision: string;
  sourceSequence: number;
  sseCursor: string | null;
};

type TimelineSnapshot = {
  scope: ConversationTimelineScope;
  items: readonly ConversationTimelineItem[];
  activeRun: ActiveRunSnapshot | null;
  canonicalRevision: number;
  sseCursor: string | null;
  contextSegmentIdByItemId: ReadonlyMap<string, string>;
};

type OperationLineage = {
  actionId: string;
  runId: string;
  attemptId: string;
  participantId: string;
  workflowStepId: string | null;
  sourceRefs: readonly ConversationOperationSourceRef[];
};
```

`userMessage`, `agentMessage`, `reasoning`, `plan` You can only bring your own
`conversation_item` anchor; all command/file/tool/exploration/child actions must carry
Complete `OperationLineage`. When any item is missing, projector outputs `diagnostic(blocked)` and must not generate
Green success line.

### 20.3 EvidenceFold: start/update/end converge in place

```text
key = actionId
revision = monotonic integer
terminalFence = first accepted terminal end

tool_start  -> create {status: running, revision: r}
tool_update -> replace same key when r > current.revision
tool_end    -> replace same key and set terminalFence when first terminal end arrives
late event  -> audit diagnostic; never reopen the row
equal-conflict / stale -> reject + audit; never append a second row
```

Each accepted update must first write durable `RunEvent/ExecutionAction` before sending the button
`actionId + revision` positioned invalidation. What the UI reads is the atomic action after fold, not SSE
Arrival order. The output only retains the desensitized bounded tail (40 lines, 8KiB, 64 chunks); the full log is used
trusted artifact ref delayed opening.

### 20.4 Canonical projector: seven-step pure function algorithm

Implementations must maintain a single linear scan, executed in the following order:

1. Verify `workspaceId + real LingThread.id`, filter records outside the scope;
2. Sort by `ConversationItem.sequence + partIndex + stable id` and reject duplicate sequences;
3. Use `actionId` to select the highest revision and verify the action and conversation item owner;
4. Press `turnId/attemptId/attemptNumber` to select the latest valid attempt, old attempts remain in audit;
5. Fold tool envelope, approval, artifact and participant span, missing owner will generate blocked;
6. Bind the highest committed TerminalReport and `resultItemId`, execute turn suppression
`execution_summary`; reply turn only retains `reply_result`;
7. After getting the atomic items, call display-only batching for the last time and generate a fingerprint.

It is prohibited to infer owner, results, etc. based on text similarity, temporal proximity, array position, batch number, or SSE arrival order.
context segment or completion status.

### 20.5 Renderer combination: one timeline, three types of visual lines

The input and output of `mountConversationTimeline` are fixed to:

```ts
type ConversationTimelineMountProps = {
  snapshot: TimelineSnapshot;
  policy: ConversationInteractionPolicy;
  callbacks: ConversationSurfaceCallbacks;
  renderSubAgentAvatar?: (item: ConversationTimelineSubAgentItem) => ReactNode;
};

// pure composition: no DB, network, sorting, batching or completion logic
function mountConversationTimeline(props: ConversationTimelineMountProps): ReactNode;
```

The rendering layer only does three things: select exhaustive renderer based on closed union and write stable fields
`data-conversation-timeline-*` selector, pass the only disclosure/focus callback to owning
row. It cannot create actions, change state, assemble summaries, or determine approval.

```text
ConversationTimeline
├─ DocumentItem       user / agent / reasoning / plan / compaction
│  ├─ MarkdownBody
│  ├─ CodeBlock        preserve fence, language, indentation, and copy
│  └─ LocalPathRef     basename + icon; only a trusted ref can open
├─ TimelineFactRow    command / exploration / file / tool / approval / protocol / diagnostic
├─ TerminalReportRow  only outcome slot for the execute turn
├─ TimelineBatchRow   wraps exact atomic children only
└─ SubAgent rows      participant header + 1px rail + depth=1 atomic rows in root window
```

The document item has no background, no bubble on the right, and a maximum width of 760px; the fact row is a single-column lightweight row with a minimum size of 28px.
The first screen is fixed to `icon + action verb + target + non-success status + optional disclosure`. Successful default folding, active,
Waiting, failed, and blocked will expand one layer of bounded detail by default; any status must not be expressed only by color.

### 20.6 Three surfaces and sub-Agents only change scope/chrome

```text
normal       -> ResolvedConversationSurface(kind=normal)
private      -> ResolvedConversationSurface(kind=private)
channel      -> ResolvedConversationSurface(kind=channel_root|topic|branch)
child        -> ResolvedConversationSurface(kind=child, depth=1)
                         │
                         └── same projector → same batch → same registry
```

The surface adapter only provides `threadId/policy/chrome/callbacks`. normal/private/channel/child in the same
The fixture must get the same `kind/order/rendererKey/status/disclosure`; only the title,
roster, participant rail, and permission prompts. Topic/Branch must pass the true `LingThread.id` and anchor,
You cannot use `channel:<id>`, `topic:<id>` or message id as a transcript thread.

The narration of the child Agent is ordinary `agentMessage`; the actual commands, files, and tools continue to be the same fact as the parent
renderer. `subAgentActivity` is only responsible for participant label, lifecycle and rail. depth=2 only show
`diagnostic(nested_depth_exceeded)`, no longer adds indentation or a second scroll container.

### 20.7 Codex-parity content rules

| Content | Above the fold | Expand/click | Fact boundaries |
| --- | --- | --- | --- |
| paragraph/list/quote | Markdown document flow | No need to expand | Just model description |
| fenced code | fixed width, preserve line breaks/indents, language tags | copy + bounded horizontal scroll | not a command fact |
| Model path | basename + file icon | tooltip/copy full path | Not navigable, not generated `file://` |
| trusted file/diff/artifact | basename + icon + accessible name | Host capability viewer | callback recheck scope/realpath/epoch |
| command/tool | action verb + status | same row disclosure | must have Host evidence |
| terminalReport | `Result · status · counters` | summary/changes/verification/artifacts | Completion Gate + atomic publication |

Unclosed code fence uses plain monospace in the streaming stage; after the parsing is completed, it switches within the same message id.
No second message is appended. Markdown parsing fails, retaining plain text and generating diagnostic.

### 20.8 Batching, scrolling and EnvironmentPopover

The batch is only run after the atomic projection has completed:

```text
1–2 adjacent safe terminal states read/command -> ordinary fact rows
≥3 adjacent safe terminal states with the same lineage   -> one reversible batch header
active / waiting / failed / blocked / approval / consequential -> always remain independent
```

The batch header only displays the exact number of children (such as `Read 8 items`, `Ran 3 commands`), and is restored after expansion
exact child order. It has no completion state, does not write SQLite, does not change `contextSegmentId`, nor
Join the fan-in/TerminalReport. The page has only one `ConversationFeedViewport` vertical scroll owner;
The maximum preview size of detail is 240px, which exceeds `Show more` or artifact viewer of the same row. Inline cannot be created.
terminal scroll.

2026-09-08 Internal implementation supplement: batch header and its atomic children all enter the same root display
range; folding children still has a stable location/disclosurePath, and expands Agent/batch in sequence when positioning.
The registry's batch renderer only renders controlled headers and does not directly map atomic children. ARIA group
Does not generate a second scroll/virtualizer, batch membership does not enter row identity; command's
leadingItems retain the exact original order. See partial verification and unfinished items
Batch root window handover (`internal-chain-batch-root-handoff-20260908.md`) does not represent packaged acceptance.

EnvironmentPopover only binds the current `activeRunId/actionId`, up to two lines:

```text
Working · Engineer editing parser.ts
ling-stack · feature/transcript
```

active revision updates in place; run enters terminal fence and then closes; reconnect only displays briefly
`Reconnecting` shell hint. Floating windows, Composer, and Right Dock are not allowed to copy Timeline's actions, output,
summary, TerminalReport, or approval control; click source to focus only on the owning row.

### 20.9 Completion, recovery and fan-in

There is only one outcome slot per turn:

```text
reply turn   -> agentMessage(role=reply_result)
execute turn -> Finalizing result | terminalReport | diagnostic(blocked)
```

`terminalReport` must submit report, result Item,
supersession link and invalidation. Only the highest committed generation is shown. fan-in only at all
Only when the required participant evidence is complete, or each missing participant has a structured blocked
settle;`ready` text, plan step number, batch count and model summary do not complete the task.

Both SSE reconnect and daemon restart rebuild the same `actionId + revision + from durable snapshot
terminalFence`; The old attempt only enters audit, the later end only enters diagnostic. Any recovery path cannot
Append a second action row, a second TerminalReport, or repeat the final summary.

### 20.10 Implement submission and acceptance evidence

Each implementation commit must specify the following mapping and submit corresponding tests at the same time:

```text
typed kind
  -> source of truth
  -> projector / fold function
  -> rendererKey + data-* selector
  -> owning callback/viewer
  -> unit/component/integration/packaged evidence
```

packaged macOS Per-case fixed save:

```text
case.json             simulation=false、build、thread/turn/run/attempt、input
screen-01.png         active/initial
screen-02.png         expanded/final/recovery
semantic-state.json   kind、id、status、revision、rendererKey、scrollOwnerCount
lineage.json          item/action/run/attempt/participant/workflow/sourceRefs
logs.redacted.txt     event type, status, revision, and error code; no token, cookie, secret, or file content
```

At least cover normal/private/channel, child narration+command, read batch, file diff, approval,
failed→retry, SSE reconnect, daemon restart, partial→complete fan-in, and depth-2 blocked.
Screenshots with `simulation=true` or missing lineage can only be considered debugging evidence.

### 20.11 Migration and definition completed

Switch directly to v3.9 contract during the development phase: the old WorkCell/activity renderer and old
TerminalReport-as-assistant-message path, doublewrite, or feature flag. Old SQLite rows only pass strict
Adapter read; records that cannot prove lineage show blocked diagnostic. To be completed, the following must be met at the same time:

- The five authoritative designs are linked to each other, using the same terminology and stage numbers;
- The fingerprints of the three surfaces are consistent with the depth-1 child;
- Each fact row has a complete lineage, and action updates converge in place;
- The execute turn has only one `terminalReport` outcome, and the reply turn has only one `reply_result`;
- Batch is reversible, does not fall into the inventory, and does not participate in completion;
- Single scroll owner, no right square bubble, no Composer/Popover repeated summary;
- Achieve all-green sequence correlation testing, with four complete sets of packaged macOS evidence.

Pending designs: None. Any implementation deviation must first modify this section and the corresponding visual/planning documents before changing the code; it must not be
Add temporary exceptions to the surface.

## 21. v3.9.1-final starts supplementary design (2026-09-01)

This section is the shortest and most concrete input the implementer has when starting to change the code. It combines Codex's "typed item + special
renderer" principle falls on Ling's durable facts, multi-Agent and Host capability; if this section
For conflicts with older historical paragraphs, this section and §1.4 Implementing Locks shall prevail. It does not add a new SQLite table, nor does it add a new provider
session.

### 21.1 Four visible channels and unique owner

```text
document lane  = model/user narration (readable, but not factual)
fact rail      = real Host actions (auditable, with required lineage)
result lane    = the only terminalReport for the execute turn
shell chrome   = Composer / EnvironmentPopover / viewer（controls or locates only）
```

| Visible content | Only source | Only renderer | What can be proven | Explicitly prohibited |
| --- | --- | --- | --- | --- |
| `userMessage`, `agentMessage`, `reasoning`, `plan` | `conversation_items`/safe summary/plan snapshot | `document.*` | A change in narrative, plan, or context | Demonstrating completion of a command, document, or task |
| `commandExecution`, `exploration`, `fileChange`, typed tool, `approval` | `RunEvent`, `ExecutionAction`, Approval, Artifact | `fact.*` | Corresponding action Status and evidence | Guess success from model copy or batch number |
| `terminalReport` | Completion Gate + committed report + final-result item | `result.terminal` | The final outcome of the execute turn | Add assistant summary or result card |
| `subAgentActivity` | participant span + child atomic items | `agent.nested` + same registry | participant lifecycle and child facts | treat `ready/done` as fan-in completion |
| `Composer`, `EnvironmentPopover`, Right Dock | Current active action / trusted source ref | shell/viewer | Control, ambient hint, preview | Copy history action/output/report |

No fact can be given `actionId/runId/attemptId/participantId/workflowStepId/sourceRefs`
The main Timeline can only display `diagnostic(blocked)` when the relationship is complete; it must not degrade to a green success line.

### 21.2 Closed mapping from Codex item to Ling

The implementation must be completed through the contract adapter `wire kind → projection kind → rendererKey` once,
Prohibit surface from consuming wire kind directly or set unknown kind fallback to `agentMessage`:

```text
user_message             -> userMessage          -> message.document
assistant_message        -> agentMessage         -> message.document
reasoning_summary        -> reasoning            -> document.reasoning
plan_snapshot            -> plan                 -> document.plan
command_execution        -> commandExecution     -> fact.command
exploration              -> exploration          -> fact.exploration
file_change              -> fileChange           -> fact.file
mcp_tool_call            -> mcpToolCall          -> fact.tool
dynamic_tool_call        -> dynamicToolCall      -> fact.tool
collab_agent_tool_call   -> collabAgentToolCall  -> fact.tool
approval_*               -> approval             -> fact.approval
image/artifact           -> imageView             -> document.image
context_compaction       -> contextCompaction     -> document.compaction
participant_span         -> subAgentActivity     -> agent.nested
terminal_report          -> terminalReport       -> result.terminal
unknown/missing lineage  -> diagnostic(blocked)  -> fact.diagnostic
```

`agentMessage` can have multiple content parts (paragraph, list, quote, fenced code, path candidate,
trusted file ref). The Markdown AST only determines document formatting; it can never create `commandExecution`,
`fileChange` or `terminalReport`.

### 21.3 Deterministic algorithm for one render cycle

```text
TimelineSourceSnapshot（possibly partial）
  1. validate thread/scope/cursor coverage
  2. EvidenceFold：fold start/update/end by actionId, rejecting stale revisions and events after the terminal fence
  3. CanonicalTranscriptProjector：sort by durable sequence/partIndex, binding owner/attempt/lineage
  4. Completion join：select the terminalReport from the highest committed generation by turnId
  5. Display projection：compute reversible batches only for adjacent items with the same lineage and safe terminal states
  6. renderer registry：map each visible item to exactly one rendererKey
  7. output semantic DOM + lineage snapshot
```

This chain is a pure function boundary. React does not read SQLite/SSE, does not sort, deduplicate, or judge fan-in; batch
Does not change `contextSegmentId`, completion, retry, or approval. The same input snapshot must be obtained
Same as `kind/order/status/rendererKey/disclosureCount`, otherwise the fixture fails.

### 21.4 Deterministic mapping of Surface, Thread and child

| surface | `LingThread` binding | extra chrome allowed | implementation not allowed |
| --- | --- | --- | --- |
| normal | The current normal session is true `LingThread.id` | Title, model/permission prompt | Right bubble, independent WorkCell |
| private | The real private chat between the user and teammate `LingThread.id` | teammate avatar/name, private chat policy | Private chat special fact card, second renderer |
| channel root | channel root's real `LingThread.id` | roster, channel controls | `channel:<id>` synthetic thread |
| topic | durable topic child `LingThread.id` + `parentThreadId` + `anchorItemId` | topic header/reply control | Use message id or parent feed instead of topic thread |
| branch | real after fork `LingThread.id` + immutable fork snapshot | branch header | copy parent transcript to branch |
| child | scoped childItems of participant span, `depth=1` of root display rows | participant label + 1px rail | any nested Timeline, child-specific renderer |

All entries construct `ResolvedConversationSurface` first, and then call `mountConversationTimeline`.
When the real thread or scope cannot be resolved, `diagnostic(scope_mismatch)` is returned, and the default value is not guessed.

### 21.5 Selection order of `contextSegmentId`

```text
explicit user selection
  > structured rules (topic/branch/turn boundary)
  > model candidates constrained by permissions and scope
  > server-side ContextSegmentationPolicy submission
```

Only `TurnContextAssignment`/`ContextSnapshot` submitted by the server can be written
`contextSegmentIdByItemId`. Keep `null` and display it when the model candidate fails the scope, permission or conflict check
Atomic items; UI batch, summary, adjacent text similarity, and renderer cannot create or overwrite segments.

### 21.6 Unique expressions of status and failure

The closed set of fact states is `Queued/Working/Waiting/Waiting for approval/Succeeded/Failed/Cancelled/Blocked`.
Model text such as `ready`, `done`, `Completed`, `Running` can only fall in document lane or diagnostic
detail. The following situations fail closed uniformly:

- Partial source coverage: Keep known facts, the missing part is `Waiting`, do not settle in advance;
- missing/cross-scope lineage: `Activity unavailable · Blocked`, retain sourceRefs for auditing;
- Same generation payload conflict: the original row remains in its original state, and `owner_conflict` diagnostic is added;
- Late event after terminal fence: only write audit diagnostic, do not reopen row or result;
- depth=2 child: `nested_depth_exceeded`, does not create any additional Timeline.

Implementation, component testing, E2E and packaged evidence must verify these fail-closed results and cannot just accept them
Screenshot successfully.

### 21.7 The semantic boundaries of "call Timeline once"

The "once" of `normal/private/channel/topic/branch` is calculated by surface viewport, not by message, turn,
workflow, run, or activity row design. Currently, shared `ConversationTimeline` is embedded into multiple items respectively.
The transition implementation of `MessageRow`/activity caller still has multiple transcript owners, which does not meet this design.

The target data flow is:

```text
one real LingThread
  -> one TimelineSourceSnapshot
  -> one atomic/display projection
  -> shared ConversationTimelineFeed + one ConversationFeedViewport
  -> one ConversationTimeline composition + root display model/virtualizer
       -> many document/fact/result rows
       -> depth-1 child rail (same registry, not another surface)
```

Message actors, created/edited metadata, attachment/path/web/memory resources, and copy/edit/
feedback/reply/create-task affordance must enter shared message presentation/typed interaction
contract. The protocol action must be an enum + typed callback verified by the Host. None of them can ask for
The surface continues to be covered with a layer of route-local `MessageRow`, evidence card or any `ReactNode` action slot.

Surface migration can only occur when each viewport satisfies `timelineOwnerCount=1`, `scrollOwnerCount=1`,
`surfaceShellVirtualizerCount=0`, long history `rootVirtualizerCount=1`, `nestedTimelineCount=0`,
`syntheticThreadCount=0`, `actionOwnerCount(actionId)=1`, `resultOwnerCount(turnId)<=1` later
Finish. For the detailed interface and deletion sequence, see Component Detailed Design §28, and for implementation tasks and test files, see Implementation Plan §4.14.

## 22. N03 accepted-input permanently frozen (2026-09-06, slices after QA package is archived)

The archived QA package only proves its manifest corresponding product; this section and subsequent source code do not belong to the package, and the old package cannot be quoted as
Acceptance of new behavior. N03 as a whole still includes accepted input, prepared request, final state publication and
System/fork wiring, slicing implementation is not a reduction requirement.

### 22.1 Only accepting transactions

The acceptance boundary for normal input must be synchronized `BEGIN IMMEDIATE` on the same SQLite connection:

```text
validate input and all attachment references
  -> appendUserTurnWithinTransaction（Turn + user Item + assignment）
  -> revalidate and bind pending attachment ownership in the same transaction
  -> same-connection synchronous read-only collector (shared projector + typed hydrator)
  -> accepted snapshot insert
  -> COMMIT
  -> only then await attachment materialization/configuration
```

The collector must not write to the database, call I/O, or return a Promise; the read-only window within a transaction cannot open another transaction, nor can
Across await. If any step of capture, snapshot verification or insert fails, you must roll back Turn, Item, sequence,
segment, assignment, attachment ownership and snapshot, restore the original query_only connection. Different keys compete for the same pending
Attachments are serialized by the same write transaction; the failure must not leave the committed source behind. replacement can only explicitly reference its original source
There is an attachment and the historical owner is retained. A normal sourceTurnId cannot grant reuse permission to any attachment. canonical authority of context
Still Item/Turn/assignment/real Run events; snapshots are just immutable projected evidence of accepted input.

### 22.2 Storage and replay

Reuse `conversation_context_snapshots` and add an internal payload with clear purpose and version: existing
`fork_context` retains the old shape; payload version of new `normal_conversation_accepted_input`
Fixed to `1`, binding workspace, thread, turn, source item, text budget, event watermarks and
Desensitized fingerprint. Purposes cannot read each other; normal fork getter/list must not return accepted rows.
There is only one immutable row per source item/use, and overwriting or picking by "latest" is prohibited.

Same as idempotency key, first strictly verify actor/kind/body/attachments/source/intervention by existing ingest
consistency. If the accepted snapshot already exists, regardless of Run or not, the original snapshot will be returned and the collector will not be called.
It will not be recalculated due to subsequent event, summary or assignment activities. Missing, tampered, unknown version, incorrect use or
Existing accepted input across scopes must be explicitly rejected, and the current history cannot be used to forge the frozen result at that time.
An existing Run continues to verify its requestSnapshot and original source identity; if accepted A and Run context B are each valid,
The fingerprint must still be exactly the same, and the existing Run cannot be used to bypass A. The new Run writes the internal acceptedSnapshotId,
The pointed row is missing or the ID is inconsistent and must be rejected. Old Runs without markers before the upgrade can only restore the original durable request.
Do not re-collect or rewrite accepted; if there is already an accepted row, the consistency must still be compared. Old no-Run missing snapshot rejected.
External RunRequest parser does not accept
accepted/internal context injection. The same key across processes must determine a result by SQLite transactions/unique constraints.
Records will not be accepted as in-process Maps or unlisted Promises.

### 22.3 prepared-request two-phase complete contract

2026-09-08 Seam verification: After route, orchestrator still appends Memory, Skill, MCP, provider and
Runner is ready. Only persistent route RunRequest does not meet the final input freeze requirements of this section; execution/resumption must still be revalidated
Current permissions and backend readiness do not treat frozen snapshots as long-term grants and do not persist credentials.
Internal full implementation scope is authorized without re-questioning by number of documents. Current Core two-stage storage and normal input
The consumer in the request and Pi execution stages has been connected; other Runner boundaries and overall acceptance have not yet been completed, and will not be tested with local green
Declare N03 complete. For evidence of entry, exception, reopening and credential isolation, see
This transfer (`internal-chain-n03-request-handoff-20260908.md`).

- `request` stage binding accepted ID/fingerprint, first writing attachment materialization and session configuration
The final input DTO; `execution` stage binding wins request ID/fingerprint, covering subsequent Memory, Skill,
MCP/provider/Runner preparation. The addition of Runner resource-loader/session is also part of the final preparation boundary.
- Two-stage reuse `conversation_context_snapshots`, the uses are respectively
`normal_conversation_prepared_request` / `normal_conversation_prepared_execution`; No new table will be added.
Concurrent writes are arbitrated by synchronous SQLite transactions, and reads must verify the complete predecessor chain and stage DTO whitelist.
- Normal/New/Edit Replace/local-user intervention/manual resume reuse the same request owner.
Edits use submitted revision IDs as idempotent sources; previews do not create accepted or prepared evidence.
- The new Run holds internal `normalConversationPreparedRequestRef` (ID/fingerprint). Restore without Run
Original prepared request; if there is already a Run, first verify the task/context/source of the original Run, and then compare it with the prepared reference.
Do not mask corrupted Runs with prepared rows. External parsers do not accept internal references.
- request DTO does not persist inline `apiKey` or any header value. Already have inline continuation retention capabilities,
Freeze the non-credential configuration and bind the credential source of the real parent Run in the same thread; re-read the source when restoring,
If the configuration does not match, the source is missing, or there is only a desensitized placeholder credential, it will be explicitly rejected and the placeholder value will not be regarded as a valid key.
The preset only saves the preset ID, and the execution phase handles configuration freezing and current activation, revocation, key rotation, and preflight.
- The stage snapshot is only the input fact, not the long-term grant of the tool/directory/MCP; the execution still goes through the current permission and readiness verification.

The current slice has implemented the accepted and request phases and does not claim that the final provider request has been in no-Run
Window bytes freeze. prepared request must be written for the first time after materialization/config is completed and bound accepted
snapshot fingerprint; retry reading the first write result without rematerializing or changing the prompt with configuration drift.
Concurrent preparation can only allow one persistent prepared request to win; an SQL transaction must not be held across awaits for this, nor
Create fake run, batch/session tables or override canonical input. This contract is related to terminal publisher/payload/UI,
System actor/fork lineage wiring is retained as N03 residual implementation and cannot be eliminated with this slice green test.

#### 22.3.1 Runner preparation and sending boundary (2026-09-08, Pi link is wired)

The preparation API of Pi Runner reuses the same SDK session factory as the run. It only assembles models and tools and does not send them.
Model request, tool not executed, RunEvent not emitted, persistent session not created, or fake Run. Result saved SDK actual
Generated systemPrompt, formatted user prompt, active tool schemas, parsed non-credential model configuration
and thinking level, and give an independent fingerprint. Media schema registration is separate from actual execution; execution still requires
Valid Run ID and Host callback.

The runtime sends the same snapshot for boundary verification after session initialization and the first provider context. Text, tools
Schema/sequence or model changes will close execution access and explicitly fail, and "SDK is roughly the same" will not be used as evidence of passing;
Snapshot verification does not replace the current Host permissions. Dynamic tool discovery/subsequent conversations are new running facts and do not overwrite the initial snapshot.
The boundary here is the Pi model context, not each transmitted byte after HTTP serialization (authentication header, session
Logo, etc. do not enter the snapshot). Other runners must declare their own verifiable preparation boundaries and cannot pretend to control external engines.
Internal prompt. Currently `RunnerAdapter.prepareTaskInput` only supports preparation boundaries with real Pi model-context
adapter; an adapter without this capability returns normal prepared input to the new
`runner_input_preparation_unavailable`, does not create execution row/Run. External Codex/OpenClaw adapter
Still require independent external-request contract and consumption verification; their old send DTO does not contain system/append/MCP input,
You must not fake Pi snapshots, silently drop these fields, or bypass this gate through generalization fallbacks.

#### 22.3.2 Daemon execution winning snapshot and current authorization (2026-09-08)

`normal-conversation-prepared-execution` is independently responsible for request parent reference verification, stage DTO, and winning read
Compare with current configuration. After the SDK is assembled and before the WorkUnit/Run is created, write the execution snapshot; new Run
Save `normalConversationPreparedExecutionRef`. This reference must be verified when restoring an existing Run and cannot be used.
A valid stage snapshot masks missing or incorrect references on Run. This field is not accepted by external parsers.

- no-Run restarts the read execution first, and then selects subsequent input; reuses the written Skill source/compiled view,
Memory fragments, core tools, MCP schema, media target schema, initial hydration capabilities and SDK snapshots.
Concurrent preparations allow SQLite to choose only one winner; the non-winner may not send its own input or create a second Run.
Failed/repeated schedules that do not create a Run must not clear the winning Run's activeRunId or mark its thread as failed.
- `initialToolSurface` represents schema preparation capability, not handler or authorization. Prepare without false Run or false
callback; media/hydration execution must still have the real Run, Host handler and current permissions.
- Current provider enablement, preflight, non-credential configuration and origin consistency, Runner allowlist, MCP binding/schema,
Media targets, skill enforceability and approval policies must be reviewed. Credential rotation and rebinding; endpoint/model/config
If there is no match, a new turn is required and the current key is not sent to the old endpoint. The initial MCP new tools will not add old snapshots;
The current approval/side-effect risk of existing tools is read from the current Host policy, and the old authorization in the snapshot is not inherited.
- Memory retest only takes the selected ID, reuses the scope/health SQL conditions of recall, and does not read the text or reorder.
Explicitly refuse to continue if revoked, expired, superseded, foreign/private scope, or secret-adjacent is unqualified.
- Both SDK and sandbox initialization span await. Final run admission verifies dynamic capabilities and approval rules after them;
Daemon shutdown intercepts both at the beginning and end of preparation, and does not cause incomplete execution or creation of Run.
- Any pre-Run preparation failure must be followed by `writeError` in finally `sink.end()`. Opened normal conversation flow
`error`, `blocked` is received and ended; it cannot stay waiting, nor can it issue `done` or run successfully.

These verifications are implementer proof of isolated SQLite/SDK/mock receivers and are not equivalent to macOS packaged or real models
Acceptance; N03 system/fork/publication and other projects of the joint plan will still be retained according to the original access control.

#### 22.3.3 System connection sources and preparation boundaries (2026-09-08)

System continuation seam (N03-T, 2026-09-08): normal local users and system intervention are verified first
Persistent intervention/parent Run/same as thread Turn, then accepts new canonical source. Item of
`actorType=system` must be consistent with `createdByActor=system` of Turn/Run request; do not impersonate
local-user, do not reuse the parent source, and do not use the system prompt as a new user authorization. Core accepted, Daemon
Request and Pi execution reuse the existing owner; with the same key, no-Run, and restart, the original winning snapshot is read.
The system input is `context` data in the historical hydration. The current prompt clearly indicates the Host source; no promotion is required.
For provider system prompt, tool/approval is not extended. Source does not match Reject before accepting; write or
If the preparation fails, the existing transaction will be rolled back/SSE and no false Run will be generated. The forked seed/final state publication still needs to be wired independently.
Details DTO retains `system` role, reuses existing system message display; has bound continuation Turn
intervention (including no Run/replaced Turn) no longer appends an unbound guidance with the old string ID.
Deduplication only uses persistent intervention ID, not by text or batch number; system messages do not have access to edit user instructions.
The reading benchmark of the final state report and the atomic publication recheck the same Item/Turn source correspondence relationship, and the error actor
Unable to enter result attribution. `terminal_report` is still a fact item and not an assistant narration; this does not replace
N03-T Canonical terminal assistant publisher not yet implemented. Original report release/reopen link from system source
A separate regression is required to prove that there is only one result, and a second summary will not be generated due to one more system item.

#### 22.3.4 Final state narrative release and stable message identity (2026-09-08)

Ordinary final state narration and terminal_report layering: the former is only derived from the assistant event that has been dropped,
Only the latter determines the tool facts/completion results. Each Run assistant Item has an independent persistent ID.
payload.runNarration holds fixed Run/Turn/Attempt/source Item, message boundaries and freeze event water levels.
messageId maintains the logical ID during the streaming period and does not change due to submission; retry must use supersedesItemId to point to
The record of the previous Run, without overwriting the text. The shared projection is interspersed according to the original event position of the message, without redrawing the aggregate body.

Host re-verifies the source, reads events, writes Item and outbox in BEGIN IMMEDIATE; synchronizes the entire chain,
If any step fails, sequence/Item/outbox will be rolled back without changing the actual result of the completed Run. Repeat the release to verify the original record and
Freezing the prefix, later pure audit events do not extend the water level; source conflicts or new late arrival narratives are explicitly rejected and are not silently overwritten.
Executing, empty body, success status but not receiving last message_end, body exceeds existing 128000 character budget
Returns unambiguous results respectively; does not truncate or patch success text. Failure/cancellation leaves unfinished segments and displays a non-successful status.
The UI reads the corresponding relationship between canonicalItemId and stable messageId, and the copy is only owned by one logical reply;
The description Item's status is fixed committed, indicating that the text has been successfully persisted, and the Run's failure/cancellation
Only enter deliveryStatus and original Run state. You must not use item.status=failed to indicate execution failure:
Failed writes are not included in canonical history queries and cannot be the source of retry supersession.
Restore the independent startup worker, do not rely on the terminal_report function switch, and do not write history in the details GET.
Only normal runs with canonical sources are enumerated, and keyset paging does not borrow the 200-line UI limit of the list.
Yield execution between pages/mini-batches; each published transaction remains fully synchronized. Single Run fails and writes an error code that has nothing to do with the content.
Go to existing outbox, do not log original exception or text; scan failure retains candidate and gives static diagnosis. The reconnection dependency has been dropped into the library
outbox replay, does not revoke submission due to temporary SSE callback failure. Internal affairs/recovery/shared projection wired,
macOS packaged and real network disconnection/restart still need final acceptance, and memory mocks cannot be used as client evidence.

#### 22.3.5 Freezing and acceptance boundaries of ordinary session forks (2026-09-08)

Normal fork does not only create a parent-child relationship, nor can it rewrite the threadId of the parent accepted snapshot.
Verify parent Thread/final state Turn/selected Run/canonical source, call within synchronization BEGIN IMMEDIATE
Read-only capture, save independent normal_conversation_fork_seed, and finally create child Thread; any step
Failure is rolled back along with COMMIT failure. Reuse conversation_context_snapshots without adding a new table.
The seed is bound to the child ID, but projection.threadId/database thread_id is still the parent source; source_item_id
Leave the column blank to prevent confusion with the only source index on accepted/request/execution. Semantic source Item, message
The revision and run event water levels are stored in the seed envelope/payload with version and fingerprint.

Return the first winning seed with the same key, without re-reading the parent text; damaged/missing/unknown versions must be explicitly rejected.
There is no way to go back to the current parent history. Subsequent chat, retry, editing and archiving of the parent thread will not overwrite the frozen content. only
Only existing canonical sources can create new normal forks; old shells without sources will not be rebuilt.
Normal fork and channel fork snapshot are parsed according to their respective uses and cannot interact with each other as accepted input.

Daemon capture reuses the normal historical projection and adds the selected source user/system and the true value of the Run
assistant narration; retain message boundaries and sources, and do not treat TerminalReport or tool output as model narration.
When the child thread accepts each new input, it adds the historical context through the seed reference, its own Item/Turn/segment
and accepted/request/Pi execution are still generated independently. After fork-only, input must also go through the same chain.
Seed is historical data, not system prompt, tool access or credential authorization; execution still re-verifies the current permissions.
The no-Run/reopen/repeated request of fork-run must reuse the winning prepared request of the child and cannot be combined with the parent Run.
This section is accepted layer by layer based on storage, freezing/consumption and routing; real macOS fork cases are still included in the final packaged matrix.

2026-09-08 Internal implementation and boundary supplement:

- Shared projector distinguishes channel fork refs and normal frozen seed according to thread kind; normal
The anchorItemId is used only for lineage and does not re-read the current parent Item to act as a child input. projection of
sourceRefs refers to the seed, and fingerprint is included in its fixed fingerprint; the child projection still only belongs to the child thread.
- The seed payload retains the complete message group according to the original thread/turn, and the canonical runNarration uses the original segments.
and freeze the event water level instead of combining all messages into one body. execution_summary beyond model narrative
Does not mix in normal history or selected answers; hidden/conflicting canonical narration does not fall back to the event body.
- The source answer group has a maximum length of 32,768 text characters. If it exceeds the limit, the fork will be explicitly rejected and Markdown will not be truncated. When frozen it is
The selected group retains the budget; subsequent input by the child thread first retains the local recent complete group, and then uses the same total budget to accommodate the inherited group.
Complete groups that are omitted are credited to omittedGroups, and budget_exceeded where the source projection has occurred also retains diagnostic flags.
- The normal fork key is bound to the parent thread, but does not include the latest anchor for each re-parse. Repeat key
Return the first anchor; explicitly passing in different turn/run returns conflicts. Subsequent archives of the parent do not change existing forks.
- fork-run is the same as normal input accepted → prepared request → Pi execution, no-Run/reopen/existing
Run retries reuse the first winner. New executions do not inherit parent permissionConfirmation. inline provider
Only same-threaded parent Runs or cross-threaded Runs with valid seed exact bindings are allowed; explicitly denied with desensitized credentials.
- The existing snapshot table has the source thread/segment as a foreign key, so permanently deleting the source will cascade destroy the seed.
Within a delete transaction, return normal_fork_source_in_use (HTTP 409) when there is a frozen child branch, parent thread
Still archiveable; leaf branches are deleted in the same transaction that cleans up their exact seed. This protection does not extend the real deletion authorization, nor does it add new tables.
- Internal regression passed, see `output/internal-chain-n03-fork-handoff-20260908.md` for details. real model,
macOS GUI and reconnection/restart acceptance are still independent unfinished items and will not be replaced by SDK synthesized receivers.

### 22.4 Fixed Run source of normal/private chat narrative interleaved with Q&A (2026-09-08)

Ordinary/private chat public narration segment uses Host read-only verified source, binding
workspace/thread/turn/run/workUnit/attempt/participant. Source fixed Attempt from run_created
Validates with canonical Run–Turn link; does not push backwards from problem source or current WorkUnit.activeAttemptId.
The private chat first verifies the native private chat owner, and the direct Thread ID is not regarded as the canonical Thread ID.

Historical and real-time reuse attribution helper; live ready captures the creation fact, and withdraws all segment sources in subsequent conflicts with Run.
Recall sourceRevision with projection so that events without new text can update the UI; this field is not a RunEvent sequence.
Normal/private chat uses shared Q&A interleaving after the final narration merge, and then enters batch. Incomplete source or boundary conflict
Only a diagnosis without text is shown; neither narrative nor Q&A becomes a tool or completes the facts. The channel child uses its authenticated outer envelope.
There are no new SQLite tables, renderers or sessions. internal regression see
This handover (`internal-chain-results-lineage-handoff-20260908.md`); real macOS acceptance is still pending.

## 23. The connection between Host execution capability and transcript (2026-09-06, to be implemented)

`host.local_network_info` is a named read-only capability executed by the daemon, not a short-term authorization for the file viewer
token, nor a shell or MCP call. Capability candidates, host compilation and real call layering; model description
and selector output do not constitute evidence of execution. For contract and failure use cases, see [Integration Solution](plans/channel-execution-capability-integration-plan.md).

When implemented, the closed set complement of operation/action/target explicitly `host_capability` contract and validator, cannot be borrowed
`mcp_tool_call` or forge command/exitCode to bypass classification. The actual call of Host follows Run/Attempt and
ExecutionAction life cycle, after writing the atomic evidence, it is projected to the existing `dynamicToolCall`; no new addition
transcript item kind, SQLite batch/session table or second result owner. Permission and scope verification failed
Preserve structured reasons and do not fake success tool results.

All evidence remains action/run/attempt/participant/workflowStep/sourceRefs; retry is new
attempt, resumes reading the submitted sampling results, and cannot query the current network card again to rewrite the original time evidence. TerminalReport
It can still only be closed from the currently valid required atomic evidence. IP address by thread visibility and existing masking rules
Processing; no additional data access is gained from sharing renderers across surfaces, private messages, or forks.
