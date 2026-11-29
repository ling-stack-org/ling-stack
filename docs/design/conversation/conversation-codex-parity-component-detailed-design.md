# Conversation Codex-Parity Component Detailed Design

Status: normative component implementation contract v3.9.1-final; source implementation is
in progress. Historical implementation-sequence passes do not certify the current combined WIP. The single-root
windowing, pending ordering and effective-attempt changes require current validation; packaged acceptance
packaged macOS normal/private/channel/topic/branch/child and recovery acceptance remains open.
Date: 2026-09-01
Design revision: unified viewport and root display model 2026-09-05 (component tree, row contract, child span and EnvironmentPopover locked)
Design baseline: `origin/main` @ `ebfadd1b` (historical design baseline; current implementation/test SHA is subject to this round of build manifest)
Scope: normal conversation, teammate private chat, channel root/topic/branch, depth-1
sub-Agent activity, packaged macOS
Owner: Conversation UI, conversation-ui-core, daemon runtime, Desktop maintainers

Related authority:

- [Conversation Typed Transcript - Detailed Design](conversation-typed-transcript-detailed-design.md)
  owns durable facts, item semantics, lineage, completion and recovery;
- [Conversation Codex-Parity Visual Specification](conversation-codex-parity-visual-spec.md)
  owns geometry, density, disclosure and accessibility;
- [Conversation Surface Contract](conversation-surface-contract.md)
  owns scope, shell chrome, policy and Host callbacks;
- [Codex-style Typed Transcript Implementation Plan](plans/conversation-codex-style-transcript-implementation-plan.md)
  owns phase order, tests and packaged macOS evidence.

This document is the component-level bridge between those contracts and code. It does not
create a fifth fact authority. If it conflicts with typed transcript semantics, the typed
transcript design wins. If it conflicts with visual geometry, the visual specification wins.

2026-09-06 execution-entry increment: [Host capability integration](plans/channel-execution-capability-integration-plan.md)
is planned, not implemented. A real `host_capability` action projects to the existing
`dynamicToolCall` renderer with one fact row and one disclosure. No IP-specific card,
route-local renderer, second timeline, or compiler/OS call belongs in a React component.
The Host adapter owns bounded result formatting and typed failure diagnostics. Root and
child reuse the same renderer; terminal copy reads only the selected visible result.

## 1. Outcome

Ling adopts the useful part of Codex's conversation design:

```text
typed item -> one purpose-built renderer -> one owning row -> optional inline detail
```

Ling does not copy Codex storage, provider sessions, TUI controls or colors. Ling keeps its
own SQLite durable facts, `LingThread`/`LingTurn`, approvals, multi-Agent orchestration and
recovery rules.

The user-visible result is deliberately simple:

```text
User / Agent narration     document flow, no bubble card
Run / file / tool          icon + verb + text status + one disclosure
Turn outcome               one result row for execute, one final message for reply
Child Agent                the same renderers inside one shallow participant rail
Environment                two ambient lines for the active action only
```

The design is successful only when a user can answer, without opening a second panel:

1. what Ling said;
2. what the Host actually did;
3. whether anything is running, waiting, failed or blocked;
4. where the fact came from and how to inspect it.

## 2. Non-goals

- Do not add `session`, `batch`, `activity_summary` or UI-state SQLite tables.
- Do not turn model narration into command, file, tool or completion evidence.
- Do not preserve the unpublished legacy WorkCell/activity renderer behind a feature flag.
- Do not introduce a surface-specific Markdown parser, action row, status vocabulary or
  scroll container.
- Do not infer file-opening authority from a path string.
- Do not use batch counts, plan progress or a child Agent's `ready/done` text for fan-in.
- Do not rewrite the provider runtime or map provider sessions one-to-one to `LingThread`.

## 3. One-way data flow

```text
SQLite records / Host events / SSE deltas
                  |
                  v
        TimelineSourceSnapshot
      raw facts + coverage + cursor
                  |
                  v
             EvidenceFold
       actionId + monotonic revision
                  |
                  v
      CanonicalTranscriptProjector
 scope -> order -> owner -> attempt -> result
                  |
                  v
           atomic TimelineSnapshot
                  |
                  v
      display-only batching projection
                  |
                  v
           ConversationTimeline
      one registry, no I/O or inference
                  |
       +----------+-----------+
       |          |           |
    normal     private     channel/topic/branch
                              |
                         depth-1 child
```

The arrows are one-way. React never reads raw RunEvent/SQLite rows. Surface adapters never
sort or join items. The daemon never writes UI disclosure or batch membership.

## 4. Authority and state ownership

| State | Owner | Rebuildable | May prove completion |
| --- | --- | --- | --- |
| conversation item, run event, approval, artifact, TerminalReport | SQLite/Host | no | yes, through the completion gate |
| accepted action revision and terminal fence | EvidenceFold | yes from durable events | yes |
| atomic typed items and lineage | canonical projector | yes | consumers may read atomic facts |
| command/exploration batch | display projection | yes | no |
| disclosure, focus, local expanded state | Timeline view state | yes/resettable | no |
| active ambient hint | shell/EnvironmentPopover | yes | no |
| composer draft and controls | Composer | user state | no |

No state may have two owners. In particular, Composer, EnvironmentPopover, Right Dock and
TerminalReport must not repeat the Timeline's action rows or output.

## 5. Canonical component input

`ConversationTimeline` receives one immutable, already-scoped snapshot. It does not accept
separate message, operation, approval or report arrays.

Common, private chats and channels use `ConversationTimelineFeed`, which provides the only feed viewport;
Each surface is mounted only once with `mountConversationTimeline -> ConversationTimeline`. The shell
Only handle loading/empty/history chrome and input events, do not call `useVirtualizer`. old
`ConversationVirtualFeed`, `renderVirtualRow` and `virtualRowIdentity` have exited the production contract,
A second layer of virtualizer cannot be reserved for measuring a Timeline root.

The unique root `ConversationTimeline` is obtained from the shared display model `rows/segments/locations`,
Long History Press Stable `rowKey` to select the visible window. depth-1 child enters the same rows sequence after expansion, no other
mount Timeline. `timelineId` only identifies the overall shell; the scroll anchor must identify the real display row,
You cannot use `older-loader`, the first message, or the entire Timeline root in place of the currently visible line. fixture if needed
Line-by-line assertions call pure projector/registry directly, without retaining the second legacy JSX entry.

```ts
type ConversationTimelineProps = {
  readonly snapshot: TimelineSnapshot;
  readonly depth: 0 | 1;
  readonly callbacks: ConversationTimelineCallbacks;
  readonly presentation: {
    readonly density: "default" | "dense";
    readonly renderParticipantAvatar?: (
      participantId: string,
    ) => React.ReactNode;
  };
};

type ConversationTimelineCallbacks = {
  readonly onFocusItem: (itemId: string) => void;
  readonly onOpenSourceRef: (
    ref: ConversationTrustedSourceRef,
    lineage: ConversationTimelineItemLineage,
  ) => Promise<void>;
};
```

The target contract does not expose an arbitrary `renderFactActions` React slot. Such a
slot lets a surface inject a second approval, retry, completion or summary owner. It is forbidden
in production and in parity fixtures; typed shell actions remain owned by Composer/approval
controls and may only focus the owning Timeline item.

### 5.1 Snapshot boundary and implementation types

The implementation has exactly two snapshot layers. Keeping them separate prevents a React
component from treating a partially loaded stream as canonical history.

```ts
type TimelineSourceSnapshot = {
  readonly threadId: string;
  readonly scope: ConversationTimelineScope;
  readonly cursor: string | null;
  readonly sourceRevision: number;
  readonly coverage: {
    readonly items: "complete" | "partial";
    readonly actions: "complete" | "partial";
    readonly reports: "complete" | "partial";
    readonly participants: "complete" | "partial";
  };
  readonly items: readonly CanonicalConversationItem[];
  readonly runEvents: readonly RunEventEnvelope[];
  readonly terminalReports: readonly CanonicalTerminalReportProjection[];
  readonly activeRun: ActiveRunSnapshot | null;
  readonly contextSegmentIdByItemId: ReadonlyMap<string, string>;
};

type TimelineSnapshot = {
  readonly scope: ConversationTimelineScope;
  readonly items: readonly ConversationTimelineItem[];
  readonly activeRun: ActiveRunSnapshot | null;
  readonly canonicalRevision: number;
  readonly sseCursor: string | null;
  readonly contextSegmentIdByItemId: ReadonlyMap<string, string>;
};
```

The only legal conversion is:

```text
TimelineSourceSnapshot
  -> EvidenceFold
  -> CanonicalTranscriptProjector
  -> TimelineSnapshot.atomic items
  -> display-only batch projection
  -> TimelineSnapshot.displayRows
```

`ConversationTimeline` accepts the immutable `TimelineSnapshot` only. It never receives raw source arrays,
per-surface message lists, provider JSON or a pre-grouped batch. A snapshot is rejected when
`threadId`, scope, cursor coverage or lineage does not agree; the adapter emits a blocked
diagnostic instead of guessing a default scope.

### 5.2 Renderer registry contract

The registry is a closed, exhaustive map. Adding a projection kind requires adding its item
type, renderer key, semantic fixture and renderer before the code can typecheck.

```ts
type ConversationTimelineRendererContext = {
  readonly depth: 0 | 1;
  readonly density: "default" | "dense";
  readonly callbacks: ConversationTimelineCallbacks;
  readonly focusItem: (itemId: string) => void;
};

type ConversationTimelineRenderer<K extends ConversationTimelineItemKind> = (
  item: Extract<ConversationTimelineItem, { readonly kind: K }>,
  context: ConversationTimelineRendererContext,
) => React.ReactNode;

const rendererRegistry: {
  readonly [K in ConversationTimelineItemKind]:
    ConversationTimelineRenderer<K>;
};
```

The renderer may derive labels, bounded details and accessibility attributes from its typed
payload. It may not sort items, fetch data, call a Host mutation, infer a missing action or
decide whether a turn/fan-in is complete. A Host mutation is initiated only by a callback that
contains the owning item's lineage.

## 6. Closed item and renderer contract

The projection kind is a closed union:

```text
document
  userMessage
  agentMessage
  reasoning
  plan
  contextCompaction

fact
  commandExecution
  exploration
  fileChange
  mcpToolCall
  dynamicToolCall
  collabAgentToolCall
  approval
  imageView
  protocolEvent
  diagnostic

result
  terminalReport

container/display
  subAgentActivity
  commandBatch
  explorationBatch
```

Each kind maps to exactly one stable renderer key:

| Projection kind | Renderer key | Visible owner |
| --- | --- | --- |
| `userMessage`, `agentMessage` | `message.document` | document item |
| `reasoning` | `document.reasoning` | structured document item |
| `plan` | `document.plan` | structured document item |
| `commandExecution` | `fact.command` | command action |
| `exploration` | `fact.exploration` | read/search action |
| `fileChange` | `fact.file` | file action |
| `mcpToolCall` | `fact.mcp` | MCP action |
| `dynamicToolCall` | `fact.tool` | dynamic Host action |
| `collabAgentToolCall` | `fact.collab` | delegation action |
| `approval` | `fact.approval` | approval status |
| `imageView` | `fact.image` | image/artifact action |
| `contextCompaction` | `document.compaction` | context lifecycle item |
| `protocolEvent` | `fact.protocol` | protocol fact |
| `diagnostic` | `fact.diagnostic` | blocked/unsupported fact |
| `terminalReport` | `result.terminal` | execute turn outcome |
| `commandBatch` | `batch.command` | display batch header |
| `explorationBatch` | `batch.exploration` | display batch header |
| `subAgentActivity` | `agent.nested` | participant span |

The registry is exhaustive at compile time. An unknown wire/projection kind becomes a
blocked diagnostic in the adapter. It never falls back to `agentMessage` or a generic
WorkCell card.

## 7. Component tree

```text
ConversationSurfaceShell
|- Header
|- ConversationTimelineFeed              shared shell; no virtualizer
|  `- ConversationFeedViewport            only vertical scroll owner
|     `- ConversationTimeline             only root display-row virtualizer
|        |- ConversationDocumentItem
|        |  `- ConversationMarkdownBody
|        |- TimelineFactRow
|        |  `- TimelineInlineDetail
|        |- TerminalReportRow
|        |- TimelineBatchRow
|        |  `- exact atomic child renderers
|        `- SubAgentActivity header + depth-1 child rows
|           `- same root display model and registry; no child Timeline
|- EnvironmentPopover                    active ambient state only
|- Composer                              input and shell controls only
`- RightDock / HostViewer                selected source preview only
```

`ConversationFeedViewport` is the only vertical scroll element. Its shared shell carries
history paging, anchor and sticky-to-bottom interactions; the root `ConversationTimeline`
alone owns display-row windowing and dynamic measurement against that element. Child rows,
batches and inline details never create another Timeline, virtualizer or `overflow-y`.

## 8. Document renderer

The durable message item may continue to carry Markdown text. The renderer parses it into
ephemeral content parts; those parts are not new conversation items and are not persisted.

```ts
type ConversationRenderPart =
  | { readonly kind: "paragraph"; readonly node: MarkdownAstNode }
  | { readonly kind: "list"; readonly node: MarkdownAstNode }
  | { readonly kind: "quote"; readonly node: MarkdownAstNode }
  | { readonly kind: "inlineCode"; readonly text: string }
  | { readonly kind: "codeBlock"; readonly language?: string; readonly text: string }
  | { readonly kind: "link"; readonly href: string; readonly label: string }
  | { readonly kind: "pathCandidate"; readonly path: string; readonly basename: string }
  | { readonly kind: "trustedFileRef"; readonly ref: ConversationTrustedSourceRef }
  | { readonly kind: "image"; readonly ref: ConversationTrustedSourceRef }
  | { readonly kind: "fallbackText"; readonly text: string };
```

Rules:

- CommonMark/GFM structure decides paragraph, list, quote, link and fenced code. Do not
  flatten message text into one line.
- Fenced code preserves newlines, indentation and optional language. It is not a command
  fact unless a separate Host action exists.
- An unfinished streaming fence uses safe monospace text in the same message item; after
  completion the item revises in place.
- A path candidate displays file icon + basename, with full path on hover/focus and copy.
  It remains non-clickable.
- Only a trusted Host ref exposes open-file/open-diff/open-artifact behavior.
- Terminal report details reuse an existing evidence ref for a matching full path
  instead of adding a second section-path fallback. The original kind/id/privacy and
  capability remain unchanged; full paths may enrich tooltips but never grant access.
  Distinct evidence refs (including real file and diff targets) remain separate.
  Never join by basename, label similarity, or across report sections/lineage.
- Parse failure keeps safe plain text and emits `diagnostic(markdown_parse_failed)` without
  losing the message.

## 9. Fact row anatomy

Every action renderer composes the same `TimelineFactRow`:

```text
[kind icon]  Verb basename / actual command  [attention state] [Disclosure]
```

The row contract is:

```ts
type TimelineFactRowModel = {
  readonly itemId: string;
  readonly rendererKey: string;
  readonly icon: TimelineIcon;
  readonly title: string;          // Host-derived verb + safe target
  readonly status: TimelineStatus;
  readonly statusLabel: string;
  readonly meta?: string;
  readonly detail?: TimelineDetailModel;
  readonly defaultExpanded: boolean;
  readonly lineage: ConversationTimelineItemLineage;
};
```

Title templates are deterministic:

| Kind | Template | Example |
| --- | --- | --- |
| command | `Run {commandSummary}` | `Run pnpm test` |
| read | `Read {target}` | `Read parser.ts` |
| search | `Search {query}` | `Search "terminal fence"` |
| create/edit/delete | `{Created|Edited|Deleted} {basename}` | `Edited parser.ts` |
| MCP/tool | `{toolVerb} {target}` | `Search GitHub issues` |
| delegation | `Delegated to {participant}` | `Delegated to QA` |

Missing safe payload produces `Activity unavailable - Blocked`. The renderer never shows
only `Running`, `Done`, raw provider JSON or the model's description of the action.

### 9.1 Default fact rows and unique details display rules (refined for this acceptance)

This is an acceptance refinement of a confirmed UI rule that does not add a new design version or change the fact state or execution semantics:

1. The default fact line is only one line, `icon + action + file basename / real command + optional disclosure`.
   The full path is displayed through the hover/focus tooltip; whether it can be clicked is still determined by the Host trusted ref.
2. Success is expressed by the completion state of the action, without additional repetitions of `Succeeded/已完成` (`已完成` is the localized label), `exit 0` or time consumption. Status remains at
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

## 10. Status and action lifecycle

The item status vocabulary is closed:

```text
pending -> Queued
running -> Working
waiting -> Waiting
waiting + approval kind -> Waiting for approval
succeeded -> Succeeded
failed -> Failed
cancelled -> Cancelled
blocked -> Blocked
```

One `actionId` owns one row for its whole lifetime:

```text
tool_start    action:r3  Working
tool_update   action:r4  Working + updated bounded tail
tool_end      action:r5  Succeeded / Failed / Cancelled
late update   audit diagnostic only; terminal row does not reopen
```

The DOM id, action id and disclosure state remain stable across revision updates, SSE
reconnect and daemon restart. A terminal fence accepts one terminal result and rejects
stale/equal-conflict/late events from the visible projection.

### 10.1 Evidence fold algorithm

`EvidenceFold` is the only place that turns lifecycle events into a live action revision. It is
deterministic for a given event sequence and can be rebuilt after reconnect or daemon restart.

```text
for event in events ordered by durable sequence:
  if event.actionId is absent or lineage is incomplete:
    append audit diagnostic; do not create a successful row
  else if event.revision <= current.revision:
    append duplicate/stale audit; keep current row
  else if current.terminalFence exists:
    append late-event audit; keep terminal row closed
  else:
    accept event into action state
    current.revision = event.revision
    if event.kind == tool_end:
      current.terminalFence = event.sequence
```

The fold preserves the first accepted terminal result. An equal-revision event with a different
payload is a conflict diagnostic, not a last-write-wins update. An accepted `tool_update`
invalidates by `{threadId, runId, actionId, revision}` so a UI refresh cannot fall back to a
coarse run key and show stale output.

## 11. Command output and file diff

- Active command detail is open by default and updates in the same row.
- Completed success is collapsed by default. Failure/blocked remains open one level.
- The bounded command tail is at most 40 lines, 8 KiB and 64 chunks before the renderer's
  smaller first-screen clamp. Full logs open through an artifact ref.
- A detail preview is at most 240 px in normal document flow. `Show more` expands the same
  row or opens the trusted artifact; it does not create a nested vertical terminal.
- File rows show basename, icon, change kind, additions/deletions and one disclosure.
- Structured diff opens in the Host review viewer. Parse failure shows safe text plus a
  diagnostic; it does not silently become a successful file row.

## 12. Reversible batching

Batching runs after atomic projection and before rendering. It is a pure O(n) display
projection.

An eligible batch contains at least three adjacent, succeeded, low-risk commands or at
least three adjacent succeeded read-family actions. Every child must share:

```text
participantId + runId + attemptId + turnRunRole
+ workUnitId + workflowStepId + source lineage scope
```

The batch is flushed at narration, kind change, participant/run/attempt/step change,
approval, retry/resume/repair, active/failure/cancelled/blocked state, missing lineage or a
consequential action. Commit, push, deploy, credential change and external send always
remain standalone.

Batch identity is stable and display-only:

```text
{kind}:{participantId}:{runId}:{attemptId}:{firstActionId}
```

Expanding restores the exact child order and child source refs. Batch count, status and
visibility never participate in TerminalReport, retry or fan-in.

The implementation returns a split reason for every boundary. This is test/debug data only;
it is never persisted or shown as a second activity row.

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

The implementation exposes the diagnostic result without making it part of the rendered
timeline contract:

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

function projectDisplayBatches(
  atomic: readonly ConversationTimelineItem[],
  context: DisplayProjectionContext | undefined,
): DisplayBatchProjection;

function expandDisplayBatch(
  item: ConversationTimelineItem,
): readonly ConversationTimelineItem[];
```

`batchCanonicalTranscriptItems()` remains the compatibility-free convenience wrapper and
returns only `projectDisplayBatches(...).items`. If `context` is absent, the projector emits
no batch and records a `context_scope` boundary between adjacent eligible candidates. The
expansion function returns the original child item objects in canonical order; it never reads
batch counts or rehydrates a second fact model. Tests must assert both the visible wrapper list
and exact child ids/source refs after expansion.

The pure projection walks atomic items once. It starts a candidate at the first eligible item,
flushes on the first split reason, and emits a batch header only when the candidate has at least
three children. Expanding a header maps directly to the stored atomic item ids, so the operation
is reversible even if a later source update changes the visible status of a neighboring action.

## 13. Reply and execute outcome

Each turn has exactly one outcome slot:

```text
reply turn
  `- agentMessage(presentationRole=reply_result)

execute turn
  |- narration and atomic fact rows
  `- Finalizing result
       -> terminalReport(highest committed generation)
       -> diagnostic(blocked) when publication cannot settle
```

The provider's `execution_summary` is audit/synthesis input, not a second visible result.
TerminalReport is anchored by a dedicated `conversation_item(kind="terminal_report")` and
contains `reportId + generation + resultItemId`. It is rendered once inside the Timeline,
never again below Composer or in EnvironmentPopover/Right Dock.

## 14. Nested multi-Agent composition

`subAgentActivity` is a participant span, not a special chat product:

```text
Engineer -- I will inspect parser.ts.              agentMessage
            Read parser.ts - Succeeded             fact.exploration
            Run parser tests - Failed - exit 1     fact.command
```

Implementation rules:

- The parent renderer adds only participant label, lifecycle, 1 px rail and 8 px inset.
- Child narration is `agentMessage`. Child plan, command, file and tool use the exact same
  registry and row components as depth 0.
- The root display model receives scoped `childItems`, not copied parent arrays. Expanded
  child rows join its root window and use the same registry with `depth=1`.
- Depth 1 is the maximum visible nesting. Depth 2 projects
  `diagnostic(nested_depth_exceeded)` instead of another indent or scroll area.
- `started/running/waiting/blocked/errored` groups remain open. Completed safe history may
  collapse after reload, while a user's touched disclosure state remains stable.
- Parent fan-in waits for atomic evidence from every required participant or a structured
  blocked result. Child narration, plan completion and `ready/done` text do not settle it.

## 15. Surface adapters

Normal, private and channel root/topic/branch adapters have one job; child scope is a
participant span projected inside that root, never a separately mounted surface:

```text
route/domain selection
  -> resolve real LingThread id and scope
  -> load one canonical snapshot
  -> resolve shell policy and Host callbacks
  -> shared ConversationTimelineFeed viewport
  -> mount ConversationTimeline once (including its child display rows)
```

Allowed differences:

- title and participant roster;
- topic/branch navigation;
- participant rail;
- permission and model hints;
- availability of typed Host callbacks.

Forbidden differences:

- message geometry or left/right alignment;
- Markdown parsing;
- action renderer or status labels;
- batching thresholds;
- outcome selection;
- history scroll ownership.

The adapter boundary is intentionally small:

```ts
type ResolvedConversationSurface = {
  /** Real LingThread.id; for a child this is the parent's thread. */
  readonly threadId: string;
  readonly scope: ConversationTimelineScope;
  readonly policy: ConversationSurfacePolicy;
  readonly chrome: ConversationSurfaceChrome;
  readonly snapshot: TimelineSnapshot;
  readonly callbacks: ConversationTimelineCallbacks;
};

type ConversationChildScope = {
  readonly kind: "child";
  readonly threadId: string; // parent LingThread.id; never a synthetic child thread
  readonly participantId: string;
  readonly parentItemId: string;
  readonly depth: 1;
};

function mountConversationTimeline(
  surface: ResolvedConversationSurface,
): React.ReactElement;
```

Normal, private and channel/topic/branch callers must all invoke this function once. The caller
may choose a title, roster, permission policy and Host callback availability; it may not provide
another item array, row renderer, batch function, status mapper or scroll container. This is the
mechanical check that turns "unified components" from a visual intention into a code-level boundary.

The parity fixture compares `kind/order/status/rendererKey/disclosureCount/geometry`. A
surface that passes only a screenshot but produces a different fingerprint fails cutover.

## 16. Shell ownership

| Component | Owns | Must not own |
| --- | --- | --- |
| `ConversationFeedViewport` | history paging, anchor, sticky-bottom, vertical scroll | item semantics or completion |
| `ConversationTimeline` | row composition, disclosure, focus, semantic selectors | I/O, sorting, batching, completion |
| `Composer` | draft, send, stop, retry, allow/deny controls | summary, output, result row |
| `EnvironmentPopover` | current active action + workspace/branch, at most two lines | history, TerminalReport, approval |
| Right Dock/Host viewer | selected file/diff/artifact preview | second action/result list |

EnvironmentPopover closes at the active run's terminal fence. During reconnect it may show
`Reconnecting` as shell state, then returns to the same owning action. It never appends a
"recovered" message.

## 17. Trusted local resources

Path presentation and permission are separate:

```text
model path string
  -> display basename + tooltip + copy
  -> no navigation

Host source ref + lineage
  -> issue short-lived capability
  -> user click
  -> redeem with workspace/thread/run/action/epoch/TTL/realpath checks
  -> open file/diff/artifact viewer
```

Daemon restart invalidates old capabilities but not durable Timeline facts. The next click
may issue a new capability after the same checks. A denied/expired ref remains copyable and
shows a blocked diagnostic.

## 18. Accessibility and responsive behavior

- Text inside document and fact rows stays left aligned on all surfaces and widths.
  User message lanes are end-aligned with the avatar to the right of the body; Agent
  avatars and narrative/fact lanes remain on the left. This sender rule is shared across
  surfaces, not a route-specific bubble style. An absent avatar reserves no empty column;
  the explicit own-author header variant retains its header/body/actions rows.
- Fact row minimum hit target is 28 px; pointer and keyboard focus use the same affordance.
- Each disclosure is a native button with an accessible name and `aria-expanded`.
- Status is always icon + text + `aria-label`; color is secondary.
- A single polite live region announces semantic status transitions. Raw stdout chunks are
  not announced individually.
- `prefers-reduced-motion` disables insertion/spinner/disclosure transitions without
  changing status or order.
- Narrow layouts keep one column. Code/diff may scroll horizontally inside their own block;
  no child component creates vertical overflow.

## 19. Semantic selectors

Every owning row exposes stable, testable semantics:

```text
data-conversation-timeline-id
data-conversation-timeline-kind
data-conversation-timeline-renderer-key
data-conversation-timeline-status
data-conversation-timeline-revision
data-conversation-thread-id
data-conversation-run-id
data-conversation-attempt-id
data-conversation-participant-id
data-conversation-workflow-step-id
data-conversation-source-refs
```

The outer Timeline also exposes canonical revision, SSE cursor, depth, renderer fingerprint,
disclosure count and scroll-owner count. Tests use these fields instead of CSS class names or
translated copy.

## 20. Failure behavior

| Failure | Visible result | Forbidden fallback |
| --- | --- | --- |
| missing operation lineage | `Activity unavailable - Blocked` | guessed success/action owner |
| unknown item kind | `Unsupported activity - Blocked` | generic agent message |
| Markdown parse failure | safe plain text + diagnostic | flatten/drop content |
| capability denied/expired | copy-only ref + blocked detail | `file://` navigation |
| late event after terminal | unchanged terminal row + audit | reopen/duplicate row |
| SSE reconnect | same row/revision replay + shell hint | append reconnect message |
| daemon restart | rebuild same fingerprint from SQLite | use in-memory transcript as history |
| depth greater than one | blocked diagnostic | deeper nested UI |
| required participant lacks evidence | `Waiting` or structured `Blocked` | fan-in success from ready text |
| TerminalReport join fails | turn outcome diagnostic | duplicate assistant summary |

## 21. Migration map

Keep and harden:

- `packages/conversation-ui-core/src/transcript-item.ts` closed union;
- `canonical-transcript-projector.ts` and deterministic batching;
- `apps/web/src/shared/conversation/timeline/ConversationTimeline.tsx`;
- the exhaustive `renderer-registry.tsx` and dedicated renderers;
- Host source-ref/capability validation;
- durable RunEvent/ExecutionAction/TerminalReport stores.

Migrate:

- normal, teammate-private and channel/topic/branch adapters to one snapshot/mount;
- old WorkCell rows through a strict adapter until every durable source produces typed items;
- route-local Markdown/path handling to the shared document renderer;
- workflow plan skeletons to `plan`/`protocolEvent`, with execution state only from facts.

Remove from production after the surface migration parity gate:

- `ConversationWorkCell` as an activity renderer;
- route-local operation transcript blocks;
- right-side user/assistant square bubble geometry;
- standalone completed activity-summary rows;
- TerminalReport-as-assistant-message publication/rendering;
- Composer/EnvironmentPopover/Right Dock duplicate summary or output;
- arbitrary `renderFactActions` injection and legacy surface status copies.

The project is in development, so no runtime compatibility renderer or dual write remains.
Old SQLite rows use the strict adapter; insufficient lineage produces a diagnostic.

## 22. Implementation order

```text
contract gate contract/fixture lock
  -> evidence integration evidence fold and live invalidation
  -> canonical projection atomic projector and reversible batching
  -> shared rendering shared renderer and Host viewers
  -> surface migration all-surface cutover and legacy caller removal
  -> recovery and completion approval/retry/reconnect/restart/fan-in recovery
  -> packaged macOS real UI acceptance
```

Each phase exits only with code, semantic tests and traceable evidence. A later phase cannot
hide an earlier failure with CSS or screenshots.

## 23. Test and evidence matrix

| Layer | Required proof |
| --- | --- |
| contract | closed union, wire/projection/renderer mapping, stable ids |
| evidence | start/update/end, revision, terminal fence, dedupe, bounded/redacted tail |
| projector | scope, order, owner, attempt, result generation, blocked fallback |
| renderer | Markdown/code/path, fact row, batch, result, nested Agent, a11y |
| parity | same fixture on normal/private/channel/topic/branch/child |
| recovery | approval allow/deny/expired, retry, SSE reconnect, daemon restart, fan-in |
| packaged macOS | real app screenshots + semantic state + lineage + redacted logs |

The original real-client cases are `N-01`, `N-02`, `P-01`, `C-01`, `C-02`, `A-01`,
`R-01`, `R-02`, `R-03`, `F-01` and `E-01`. The implementation plan §6.3 is the current
complete checklist, also covering follow-up memory, topic/branch, protocol actions, typed
kinds, long history and a complete small project. Every real case stores:

```text
case.json             simulation=false, build hash, thread/turn/run/attempt
screen-01.png         active or initial state
screen-02.png         expanded, terminal or recovered state
semantic-state.json   kind/status/revision/renderer/scroll owners
lineage.json          item/action/run/attempt/participant/step/source refs
logs.redacted.txt     event and error evidence without secrets
```

## 24. Definition of done

- One `ConversationTimeline` is the only production transcript renderer.
- Normal, private, channel/topic/branch and depth-1 child share one registry and fingerprint.
- Narrative is Markdown document flow; code and line breaks remain intact.
- Every factual row has Host evidence and complete lineage or a blocked diagnostic.
- Action revisions update one row; reconnect/restart do not duplicate it.
- Command/exploration batches are reversible and never affect completion.
- Reply and execute turns each have exactly one outcome owner.
- Child Agents reuse the parent renderer and cannot settle fan-in from narration.
- Local paths are simple to read and only trusted refs are navigable.
- Composer, EnvironmentPopover and Right Dock do not duplicate history or results.
- The feed has exactly one vertical scroll owner.
- Implementation-sequence tests pass and packaged macOS evidence is complete.

Unresolved product or architecture decisions: none. Implementation findings that require a
different kind, owner, completion rule, Thread mapping or Host permission boundary must update
the typed transcript design and this document before code diverges.

## 25. v3.9.1 implementation lock

This addendum is the handoff from design to implementation. It does not change the v3.9 data
model or introduce compatibility behavior.

### 25.1 First implementation slice

Implement in this order and stop after each gate:

1. `ConversationTimelineItemKind` and renderer registry compile exhaustively;
2. `EvidenceFold` accepts/rejects lifecycle events with stable action identity;
3. canonical projector produces atomic items and terminal-result join;
4. display batching consumes atomic items and returns split reasons;
5. one shared Timeline mounts in a fixture-only surface;
6. only after fixture parity passes, cut over normal/private/channel/child surfaces.

No CSS change is an acceptable substitute for a failed earlier gate. A phase is complete only
when its semantic tests and the relevant `data-conversation-timeline-*` selectors pass.

### 25.2 Required fixture shape

The fixture must include one reply turn, one execute turn, a live command update, a file diff,
an approval, a nested child narration/action, a failed attempt followed by retry, a partial
fan-in and a depth-2 blocked child. The same fixture is projected for normal, private, channel,
topic, branch and depth-1 child scopes. The expected fingerprint differs only in the explicitly
allowed shell/participant fields.

### 25.3 Explicit stop conditions

Stop and update the design before coding when any implementation proposal would:

- add a second SQLite session/batch/summary table;
- let model text create a fact or completion result;
- render the same `actionId` outside its owning Timeline row;
- let batch count, plan progress or `ready/done` text settle fan-in;
- add a surface-specific renderer, Markdown parser or vertical scroll owner;
- navigate a path without a Host capability and lineage check.

## 26. v3.9.1-final starts detailed design

This section compresses the above component contract into interfaces and stopping conditions that the implementer can check one by one. it does not add new facts
source, nor is copying Timeline within a route allowed.

### 26.1 The only mount entry

All surfaces first parse their routing status into `ResolvedConversationSurface` and then call it again:

```ts
type ResolvedConversationSurface = {
  readonly kind: "normal" | "private" | "channel_root" | "topic" | "branch" | "child";
  /** Real LingThread.id; child uses the parent's id and a participant span. */
  readonly threadId: string;
  readonly parentThreadId: string | null;
  readonly anchorItemId: string | null;
  readonly depth: 0 | 1;
  readonly snapshot: TimelineSnapshot;
  readonly policy: ConversationInteractionPolicy;
  readonly chrome: ConversationSurfaceChrome;
  readonly callbacks: ConversationTimelineCallbacks;
};

/** Child Agent scope is a span in the parent Thread, not a new visible Thread. */
type ConversationChildSurface = {
  readonly kind: "child";
  readonly threadId: string;
  readonly parentThreadId: string;
  readonly anchorItemId: string;
  readonly participantId: string;
  readonly depth: 1;
};

function mountConversationTimeline(
  surface: ResolvedConversationSurface,
): React.ReactElement;
```

`mountConversationTimeline` internally only does `snapshot → display projection → registry render`.
caller cannot pass in the second message/action/report array, nor can it pass in its own sorter, state mapping,
batch function, Markdown parser, scroll container or completion callback. Topic/Branch of
The adapter must provide the real topic/branch child `LingThread.id` and anchor; depth-1 Agent child
Reuse parent `LingThread.id` and only carry participant span. If any scope fails to parse, it will be returned.
`diagnostic(scope_mismatch)`, disable fallback to parent feed or synthetic id.

### 26.2 Registry and row renderer

The registry must be exhaustive; the React layer only accepts projection kind, not wire kind:

```ts
type RendererContext = {
  readonly depth: 0 | 1;
  readonly density: "default" | "dense";
  readonly focusItem: (itemId: string) => void;
  readonly onOpenSourceRef: (
    ref: ConversationTrustedSourceRef,
    lineage: ConversationTimelineItemLineage,
  ) => Promise<void>;
};

const rendererRegistry: {
  readonly [K in ConversationTimelineItemKind]: (
    item: Extract<ConversationTimelineItem, { readonly kind: K }>,
    context: RendererContext,
  ) => React.ReactNode;
};
```

Each renderer only constructs its own `DocumentBlock`, `FactRow` or `ResultRow`; it cannot call daemon,
Read SQLite, determine fan-in, or create side effects. The title and status of `FactRow` can only be typed Host
Payload generation; returns `Activity unavailable · Blocked` when action/lineage/source ref is missing.
The old `renderFactActions` injection slot has been removed from the current implementation; approval, stop, retry only pass
The typed row action and the only Composer/approval gate appear once and can no longer be injected by the surface.
`ReactNode`.

### 26.3 Deterministic algorithm for one render cycle

```text
source snapshot (immutable)
  -> fold event map by actionId
  -> project canonical items in threadSequence/partIndex order
  -> attach highest committed terminalReport by turnId
  -> project reversible batches (optional)
  -> map each visible item to exactly one renderer key
  -> emit semantic DOM selectors
```

N+1 reading or deduplication based on copywriting similarity is not allowed in the renderer. `fingerprint` contains only
`kind/order/status/rendererKey/disclosureCount/lineage ids/scrollOwnerCount`; not included
Color, translation, title or shell. This way normal/private/channel/topic/branch/child can be in the same
Directly compare semantics on fixtures without being interfered by superficial copywriting.

### 26.4 Interactive state machine

```text
Queued ──start──> Working ──update──> Working
   │                         │
   ├─approval──> Waiting for approval ──allow──> Working
   │                                      ├─deny/expired──> Blocked
   ├─end(0)──> Succeeded
   ├─end(non-zero)──> Failed ──retry──> new attempt / old audit
   └─cancel──> Cancelled
```

A row's DOM id and `actionId` do not change with revision. Only accept the same final state after terminal fence
Idempotent replay; late events only produce audit diagnostics. SSE reconnect/daemon restart refold
durable events, restore the same id/revision/fence without appending a "restored" message.

### 26.5 Sub-Agent combination

```text
root display model
  ├─ subAgentHeader(participant label + lifecycle)
  └─ subAgentChild(depth=1, same root window and registry)
       ├─ agentMessage / reasoning / plan
       ├─ command/file/tool fact rows
       └─ terminalReport (if the child execute turn has its own result)
```

The parent is only responsible for participant span and fan-in; the child can have normal `agentMessage` description, but it cannot be used
`ready/done` Text instead of fact. When there is no required evidence, the parent displays `Waiting`; depth=2 displays
Structured `diagnostic(nested_depth_exceeded)`, may not continue to nest or create a second scroll owner.

### 26.6 Host viewer callback

```text
display-only path -> basename/icon + tooltip/copy
trusted source ref -> issue capability -> click -> redeem
  -> workspace/thread/run/action/participant/step/epoch/TTL/realpath validation
  -> file/diff/artifact viewer
```

The callback must carry the complete lineage of the current item of the renderer and cannot just pass the string path. daemon restart
Will invalidate the old capability, but will not delete the Timeline fact; click re-issue next time. Failure remains
copy affordance and display blocked detail in the owning row.

### 26.7 Mechanical exit conditions for shared rendering/surface migration

The old caller can be deleted only if the following conditions are met at the same time:

1. registry is blocked diagnostic for closed union exhaustive, unknown kind and missing lineage;
2. The three surfaces have the same fingerprint as the child fixture, and Feed `scrollOwnerCount=1`;
3. `tool_update` Update in place, batch can be expanded to restore exact child ids/source refs;
4. Composer, Popover, and Right Dock have no action/result/summary duplicate owner;
5. Host viewer's capability issue/redeem passes scope/epoch/TTL/realpath on the real callback;
6. The current implementation has removed the `renderFactActions` injection capability; component/semantic tests are only responsible for proof
   This entry and `ConversationWorkCell` activity caller will not reappear, and the remaining production caller
   Still close according to the completion conditions of surface migration surface cutover.

Fix for stopping at shared rendering/surface migration if either condition is not met, not hiding or retaining a second set of compatible renderers via CSS.

### 26.8 v3.9.1-final file-level construction contract

This section compresses the above component tree into boundaries that can be checked one by one during implementation. It does not allow surfaces to splice themselves
message, action, approval or report, nor does it allow the child agent to reinvent a set of chat components.

```text
surface adapter
  -> ResolvedConversationSurface { threadId, scope, snapshot, policy, callbacks }
  -> mountConversationTimeline(surface)
       -> ConversationFeedViewport      (sole overflow-y owner)
            -> ConversationTimeline     (accepts only TimelineSnapshot)
                 -> registry[item.kind](item, context)
```

| Files/Modules | What's allowed | What's explicitly prohibited |
| --- | --- | --- |
| `canonical-transcript-snapshot.ts` | Assemble source snapshot with coverage from API/SQLite/SSE | Return partial source as full history |
| `conversation-ui-core` projector/batch | Verify scope, owner, attempt, revision, generate atomic item and reversible display rows | I/O, permission side effects, completion/fan-in judgment |
| `shared/conversation/timeline/*` | exhaustive registry, row/detail, disclosure, semantic selectors | Read raw source, remove duplication according to copy, create second scroll owner |
| normal/private/channel/topic/branch adapter | Parse real `LingThread.id`, shell/policy, Host callback | Self-built `MessageBubble`, `WorkCell`, activity renderer or summary |
| `SubAgentActivity` | participant label, lifecycle, depth=1 scoped child rows, fan-in focus | child-specific renderer, any nested Timeline, ready copywriting fake completion |
| Composer/approval/EnvironmentPopover/Right Dock | Input/Control, currently active ambient, selected source preview | Copy action/output/TerminalReport history |

There can only be one owning row in a render cycle:

```text
same actionId + new revision -> update existing DOM row
same actionId + SSE replay   -> idempotent no-op
terminal fence + late event  -> audit diagnostic, never reopen
missing lineage              -> diagnostic(blocked), never guessed success
```

Component tests must render normal, private, channel and child from the same fixture and compare
`kind/order/status/rendererKey/disclosureCount/scrollOwnerCount`. Differences are only allowed from shell
Title, roster, participant rail, policy hint, and callback availability; if a surface requires additional
renderer, extra state mapping or extra scrolling container, indicating that the adapter is out of bounds and should be returned to surface migration for repair.

## 27. v3.9.1-final component start-up list

This section converts the component contract into implementation tasks that can be accepted on an item-by-item basis. Tasks share the same snapshot and
fixture; do not reverse-engineer protocols from any JSX file of normal, private, or channel.

### 27.1 Required module boundaries

| module | input | output | on failure |
| --- | --- | --- | --- |
| `canonical-transcript-snapshot` | API/SQLite/SSE, scope, cursor | `TimelineSourceSnapshot` + coverage | partial, not forged complete |
| `execution-actions` / `EvidenceFold` | `tool_start/update/end` | action map, revision, terminal fence | audit diagnostic, the original row will not be rolled back |
| `conversation-ui-core` projector | source snapshot + fold | atomic `TimelineSnapshot` | `diagnostic(blocked)` |
| `typed-transcript-batching` | atomic items | display rows + split reasons | Atomic items are not lost |
| `shared/conversation/timeline` | immutable `TimelineSnapshot` | Document/Fact/Result/Nested DOM | unknown kind explicitly blocked |
| surface adapter | route state + real `LingThread.id` | `ResolvedConversationSurface` | `scope_mismatch`, do not use synthetic id |
| Host viewer adapter | trusted source ref + lineage | issue/redeem/open | scope/epoch/TTL/realpath Any failure is blocked |

### 27.2 The only render entry and callback

```ts
function mountConversationTimeline(
  surface: ResolvedConversationSurface,
): React.ReactElement;

type ConversationTimelineCallbacks = {
  onFocusItem(itemId: string): void;
  onOpenSourceRef(
    ref: ConversationTrustedSourceRef,
    lineage: ConversationTimelineItemLineage,
  ): Promise<void>;
};
```

`renderFactActions?: ReactNode` is not a target API, and the current implementation does not retain this runtime compatibility entry.
Approval, stop, and retry are owned by typed row action and unique Composer/approval gate respectively; if
A surface lacks capabilities and returns the policy status of missing callback or `diagnostic(blocked)`, which cannot
Restore any ReactNode injection.

### 27.3 Expansion boundaries of sub-Agents

```text
root Timeline display rows
  -> subAgentHeader(participant label + lifecycle)
  -> subAgentChild(depth=1, same registry)
       -> agentMessage/reasoning/plan
       -> command/exploration/file/tool/approval
       -> terminalReport (if the child execute turn has a result)
```

child can write normal `agentMessage`, but child's `ready/done` is only used as a narrative. Parent fan-in read-only
Atomic evidence of required participant; missing evidence is displayed as `Waiting`, and is displayed when it is clear that it is not recoverable.
structured `Blocked`. depth=2 displays only one `nested_depth_exceeded` diagnostic.

### 27.4 Component acceptance sequence

1. closed union + exhaustive registry + unknown-kind blocked;
2. The start/update/end, SSE replay, and restart replay of the same `actionId` are converged in place;
3. `terminalReport`/reply outcome slot is single and not repeated by Composer/Popover;
4. Batch is reversible, split reason is readable, expansion restores exact child ids;
5. normal/private/channel/topic/branch/child fingerprint is consistent and `scrollOwnerCount=1`;
6. Host capability issue/redeem, approval, retry, fan-in acceptance in real packaged macOS.

Any failure will stop at the current stage and cannot be solved by hiding the DOM, retaining the old WorkCell, or adding a new surface-specific
renderer goes over the gate.

## 28. Surface-level single Timeline cutover

The previous "one mount" means that a session surface only creates transcript composition once, not for each transcript composition.
`mountConversationTimeline()` is called once each for message, workflow, run or protocol activity.
The latter can only unify the appearance of local rows, leaving multiple sort owners, multiple fingerprints, and cross-row
Possibility of replicating results.

### 28.1 2026-09-01 caller audit (historical migration background)

The following table records the caller issues and goals of the first cutover, not the current acceptance results on 2026-09-05. The current code has
Unify the `ConversationTimelineFeed` of the three types of sessions; the exit evidence for this round of surface migration shall be subject to Implementation Plan §6.2:

| current caller | current behavior | target behavior |
| --- | --- | --- |
| `NormalConversationFeed.tsx` | Switched to feed-level snapshot/mount; message row only available in chrome | Continue to keep the entire real `LingThread` a surface snapshot and a Timeline owner |
| `TeammatePrivateChatFeed.tsx` | Switched to feed-level snapshot/mount; no more fallback `private:<teammateId>` | Continue to only accept true `LingThread.id`; missing scope displays a `scope_mismatch` diagnostic |
| `ChannelMessageRenderers.tsx` | The old per-item protocol/activity/workflow/run fact renderer has been cut off/deleted; the message chrome adapter is still only responsible for authors, attachments and typed callbacks | channel root/branch is first merged into a canonical snapshot, and then rendered by a Timeline owner |
| `ThreadReplyPanel.tsx` | topic root/replies Construct a `topic_reply` snapshot through the real `resolvedThreadId`; message chrome only includes author, editor, memory and retry | Item-by-item `MessageRow` list must not be restored or use parent item id as transcript thread |
| `MessageRow`/attachments/evidence/action bar | surface respectively combines message chrome, attachments, references and operations | message renderer reads typed presentation; interacts through typed callback, does not inject any React node |

So the following assertion is a mechanical gate for surface migration:

```text
mount calls per surface viewport = 1
timeline DOM owners per real LingThread = 1
synthetic transcript thread ids = 0
route-local item ordering/merge functions = 0
arbitrary renderer ReactNode action slots = 0
```

depth-1 child expands to the display rows of this unique Timeline, renders through the same registry, and does not create
A second Timeline owner; it must not own a standalone feed, virtualizer, history loader, or scroll container.

### 28.1.1 E4a/E4b implements slice recording

The first batch of switching between normal and private is adopted: surface first constructs a complete snapshot, and then
`renderMessageChrome` wraps author, time, edit, attachment, feedback, retry, etc. chrome; message row itself
No second Timeline is created. The private outer virtualizer that used to measure only one root row is obsolete
The transitional implementation has been replaced by `ConversationTimelineFeed` pure shell; ordinary, private chat, and channels are only implemented by
The root Timeline measures actual display rows. private scope only accepts the truth returned by the API
`LingThread.id`, if missing, generate one from `buildSurfaceTimelineSnapshot()`
`scope_mismatch` diagnostic.

If the private legacy adapter needs to merge a message and its facts into a surface snapshot, it must first
The message internally uses local `threadSequence` from scratch, and then the owning surface uses stable
`baseSequence + localSequence` rebasing once. You cannot pass `baseSequence` into the message helper at the same time;
Otherwise, the message will be offset twice, and facts will fall before the corresponding message. This rule only constrains the display adapter,
The canonical durable sequence is still provided by `ConversationItemStore`.

Already source cutover will channel root/branch/topic's messages, facts,
protocol, workflow and run projection all enter the same Timeline, the production code does not
`ConversationWorkCell` or the standalone `TerminalReportBlock` renderer caller. Historical automation passes only proof
Slicing at that time; this round also needs to review the merged changes of a single root virtualizer, pending sequence and state folding.
And follow 28.5 and Implementation Plan §6.2–§6.3 to replay real interactions, reconnect and restart.

### 28.2 Target composition API

The target portal combines feed viewport, Timeline, typed interaction and shell chrome simultaneously. The caller is no longer
Message/activity mount one by one:

```ts
type ResolvedConversationSurface = {
  readonly id: string;
  readonly kind: "normal" | "private" | "channel_root" | "topic" | "branch";
  readonly workspaceId: string;
  readonly threadId: string; // verified LingThread.id
  readonly parentThreadId: string | null;
  readonly anchorItemId: string | null;
  readonly source: TimelineSourceSnapshot;
  readonly policy: ConversationInteractionPolicy;
  readonly chrome: ConversationSurfaceChrome;
  readonly interaction: ConversationTimelineInteraction;
};

type ConversationTimelineInteraction = {
  readonly message: {
    readonly editingItemId: string | null;
    readonly feedbackByItemId: ReadonlyMap<string, "up" | "down">;
    readonly onCopy: (itemId: string) => void;
    readonly onEdit?: (itemId: string) => void;
    readonly onFeedback?: (itemId: string, value: "up" | "down") => void;
    readonly onReplyTopic?: (itemId: string) => void;
    readonly onCreateTask?: (itemId: string) => void;
  };
  readonly source: {
    readonly onOpen: (
      ref: ConversationTrustedSourceRef,
      lineage: ConversationTimelineItemLineage,
    ) => Promise<void>;
    readonly onCopyPath: (ref: ConversationSourceRef) => void;
  };
  readonly protocol?: {
    readonly onInvoke: (
      itemId: string,
      action: ConversationProtocolAction,
    ) => Promise<void>;
  };
};

function mountConversationSurface(
  surface: ResolvedConversationSurface,
): React.ReactElement;
```

`mountConversationSurface()` is only allowed to call `mountConversationTimeline()` once internally. typed
interaction only carries status and callback, not `ReactNode`, the second item array or completion
result. The absence of callback means that the surface/policy does not allow the corresponding operation; the renderer does not guess the default permissions.

### 28.3 Message presentation contract

In order to remove the outer `MessageRow` caller, the message item must have a stable presentation required by the renderer
metadata. They are derived from canonical item/actor/resource refs, not a second history:

```ts
type ConversationTimelineMessageItem = ConversationTimelineItemBase & {
  readonly kind: "userMessage" | "agentMessage";
  readonly markdown: string;
  readonly presentationRole: "prompt" | "commentary" | "reply_result";
  readonly actor: {
    readonly kind: "local_user" | "ling_agent" | "teammate" | "system";
    readonly id: string | null;
    readonly label: string;
  };
  readonly createdAt: string;
  readonly editedAt: string | null;
  readonly resources: readonly ConversationMessageResource[];
};

type ConversationMessageResource =
  | { readonly kind: "attachment"; readonly ref: ConversationSourceRef }
  | { readonly kind: "path"; readonly ref: ConversationSourceRef }
  | { readonly kind: "web"; readonly ref: ConversationSourceRef }
  | { readonly kind: "memory"; readonly ref: ConversationSourceRef };
```

rule:

- author label/avatar, time, and edited status are handled by shared message renderer; normal/private/
  Channel can no longer set its own message geometry;
- attachment, web evidence and memory citation are message resources/disclosure and are not
  Create a second evidence card outside the Timeline;
- The image/media generated by the Host is still projected as `imageView`; the accepted plan is still projected as `plan`; running error
  The projection is `diagnostic`, without inserting the message footer;
- `presentationRole="reply_result"` is the final text of reply turn; execute turn
  `execution_summary` does not enter the visible result slot;
- copy/edit/feedback/reply/create-task is interaction affordance, does not fall behind SQLite, and does not change
  fingerprint's canonical item identity.

### 28.4 Typed actions instead of renderer injection

After `renderFactActions` is deleted, approval/protocol still needs executable entry, but cannot fall back to route-local
Button JSX. The goal is that item gives the action enum verified by Host, and renderer passes typed callback
implement:

```ts
type ConversationProtocolAction =
  | "open_source"
  | "open_task"
  | "open_run"
  | "open_approval"
  | "start_workflow"
  | "advance_workflow"
  | "cancel_workflow"
  | "retry_step"
  | "supersede_decision"
  | "reject_decision";

type ConversationTimelineProtocolEventItem = {
  // existing lineage and protocol payload
  readonly availableActions: readonly ConversationProtocolAction[];
};
```

The button or menu is still displayed in the disclosure/control slot of the owning row, but the registry only consumes enum and
callback. It cannot accept any React node, nor can it let the surface render another one for the same protocol fact
external card. active approval only displays `Waiting for approval` in the approval row, click to open the only
decision dialog; Composer no longer copies approval content or summary.

#### 28.4.1 Protocol status is kind-specific

The protocol domain state cannot go through a general mapper that "guess the lifetime by string". projection must be
`protocolKind` uses exhaustive mapping and allows no execution status:

| domain fact | domain status | Timeline status | description |
| --- | --- | --- | --- |
| decision | `active` | `undefined` | The fact that the agreement is currently in effect, not a pretense that it is still in effect; `meta` reserved `active` |
| decision | `superseded` | `cancelled` | Replaced by a subsequent decision, still auditable |
| decision | `rejected` | `failed` | explicit rejection |
| approval | `pending` | `waiting` | renderer displays only `Waiting for approval` |
| workflow step | `skipped` | `succeeded` | Skip normally, failure must not be displayed |
| any cancellable kind | `cancelled` | `cancelled` | must not be collapsed into failed |

Unknown domain status returns `undefined` and retains original meta/source ref; cannot guess `running` or
`failed`. Each protocol row writes the mapping results to text, icon, `data-*` and `aria-label` at the same time, test
The complete domain enum must be covered. If the new enumeration value is not mapped, it should fail in TypeScript or unit test.

#### 28.4.2 Decision supersession is an atomic single-successor mutation

`supersede_decision` is not two requests to first change the old row and then casually insert the new row. Store in the same
`BEGIN IMMEDIATE` in:

1. Query the existing successor of the source decision; the equivalent payload is reused and returns `200`;
2. When there is no successor, CAS updates `status='active'` of source;
3. After CAS is successful, the only active successor is inserted and submitted, and `201` is returned for the first time;
4. Different payload, stale source or competition failure returns `409 decision_supersession_conflict`.

SQLite uses partial unique index to ensure that there is only one claimant for each `supersedes_decision_id`. history
Duplicate data migration uses first-writer-wins: the earliest successor retains the claim; subsequent duplicate rows clear the claim and
Flag `rejected`, leaving auditing but no longer active. UI row-level in-flight guard, disabled and
`aria-busy` just avoids double-click noise; database transactions, unique indexes, and CAS are correctness boundaries.

### 28.5 Virtualization and scroll ownership

A single Timeline does not require the entire DOM to be created at once. `ConversationTimelineFeed` provides a unique viewport;
The long history is virtualized by the root `ConversationTimeline` by the display model's stable `rowKey`.
The surface shell must no longer virtualize a single Timeline root. sort, batch and owner before virtualizer
Completed:

```text
atomic TimelineSnapshot
  -> projectDisplayBatches()
  -> TimelineDisplaySnapshot
  -> root TimelineDisplayModel (header + expanded child rows)
  -> root ConversationTimeline window/measure against shared viewport
  -> registry renderer for visible display rows (depth=0|1)
```

The virtualizer can only select visible windows and measure heights, not:

- Change item order, merge adjacent rows or select TerminalReport generation;
- Select different renderer pipelines with message/workflow/run type;
- Let batch/detail/child create a second vertical overflow;
- Use array index instead of stable item/batch identity.

After the history is loaded upward, the source snapshot must be merged with durable sequence/cursor, and then the same snapshot must be regenerated.
display projection; visible anchor press stable `rowKey + offsetTop` to restore.

#### 28.5.1 Expanded sub-Agent rows belong to the root window

`subAgentActivity` is a semantic group, not a second feed. The root Timeline must be projected as
Windowable display rows:

```text
subAgentActivity(collapsed)
  -> subAgentHeader

subAgentActivity(expanded)
  -> subAgentHeader
  -> subAgentChild(parentId, childItem, depth=1)
  -> subAgentChild(parentId, childItem, depth=1)
```

display row only changes the display structure, but does not change canonical item, SQLite lineage, TerminalReport or
fan-in. Stable identity uses `timeline-row:<depth>:<encoded-parentId>:<encoded-itemId>:
<threadSequence>:<partIndex>`; string fields must be encoded, revision and array index do not enter virtual
key. `data-feed-item-id` Continue to save the canonical item id,
Also use `data-conversation-row-key` to save the window/anchor identity.

The expansion state is subscribed to `ConversationViewStore` by a root-level hook, first according to the revision-aware default rule
The display model is generated synchronously and then reconciled and stored in the effect. Disabled in `.map()`, recursive projector
Or call `useConversationBlockView` in the virtual row renderer, otherwise the change in the number of rows after expansion will destroy the Hook
order. Manual expansion/collapse belongs to view state; must be retained after SSE revision, retry projection and virtual uninstall,
Unless the owning span has been removed from retain keys.

The virtualizer's enablement criterion uses `potentialRowCount`, which is the number of potential rows containing expandable children instead of
Currently collapsed `rows.length`. In this way, when expanding from 5 headers to 505 lines, there will be no confusion between non-virtual and
Switch between virtual DOM and cause focus/remount. Root virtualizer uniformly consumes flat display rows;
child no longer creates `ConversationTimeline(depth=1)`, a second virtualizer, or a second scroll owner,
But the child item is still rendered with `depth=1` through the same registry.

The locator must cover the collapsed child: first find the parent span through `locationByItemId`, expand the parent, and wait
The latest display model, and then locate according to the latest `rowKey -> index`. Visible anchor record `rowKey + offsetTop`; if
The user collapses the current child anchor, and the anchor explicitly falls back to the parent header. depth=2
`subAgentActivity` only projects a `nested_depth_exceeded` diagnostic and never continues the recursion.

The hard threshold for 500-child is: exactly one root virtualizer, zero nested virtualizer/scroll owner,
The number of mounted child focus rows does not exceed 48, and both the first and last children can be reached through scrolling or locator. 20 local expansions
p95 `<100ms` As performance evidence, not as jitter-prone CI gate; DOM upper limit, reachability, ARIA and anchor stability
is a CI hard assertion.

### 28.6 surface migration deletion and verification order

Surface migration uses strangler cutover, but the runtime compatibility path is not retained during the development phase:

1. First expand shared message presentation and typed interaction contract;
2. Create fixture-only `mountConversationSurface()`, prove message/resource/protocol action
   Does not rely on route JSX;
3. Change normal to surface-level snapshot/mount and delete per-message Timeline caller;
4. private Use the same adapter and delete `private:<id>` synthetic fallback;
5. Channel root/topic/branch connects all turn/message/protocol/workflow/run to a snapshot.
   Delete route-local Timeline caller;
6. child span reuses the same registry, retaining depth=1;
7. After passing parity, single-owner, scroll, and interaction, delete the old MessageRow/WorkCell/
   activity production callers.

Each step must be compared to the same fixture fingerprint below:

```text
item ids + kind + order + status + rendererKey + disclosureCount
+ action owner count + result owner count + Timeline owner count + scroll owner count
```

The screenshot is similar but `Timeline owner count > 1`, synthetic thread or protocol action is still used
The route-local card is owned, and surface migration is not completed.

## 29. Codex parity construction-level component lock (2026-09-01)

This section condenses the component tree, inputs, status, and acceptance into a set of interfaces that cannot be forked during implementation. The goal is not to re-implement a set of
Codex TUI, instead, lets Ling's durable facts present the same information level after passing through a set of renderers: text
Like the text, the action is like the action, the result only appears once, and multiple Agents are only shallowly nested.

### 29.1 Unique production component tree

```text
ConversationSurfaceShell
├─ ConversationSurfaceHeader           surface chrome only
├─ ConversationTimelineFeed             same shell for normal/private/channel; no virtualizer
│  └─ ConversationFeedViewport           only vertical scroll owner
│     └─ ConversationTimeline           one root display model and virtualizer
│        ├─ ConversationDocumentRenderer   message/reasoning/plan/compaction
│        ├─ ConversationFactRenderer       command/read/file/tool/approval/protocol
│        ├─ ConversationResultRenderer     terminalReport only
│        ├─ ConversationBatchRenderer      reversible display wrapper
│        └─ SubAgent header/child rows     same root window + registry(depth=1)
├─ EnvironmentPopover                   active ambient state only
└─ ConversationComposer                 draft/stop/retry/approval controls
```

Production code may no longer export `MessageBubble`, `ConversationWorkCell`, route-local `CommandRow`,
`renderFactActions` or the deleted `ConversationVirtualFeed` as transcript entry. Fixture
Call pure projector, fingerprint, or registry directly; don't reserve a second set of JSX for testing.

### 29.2 Display snapshot and row contract

```ts
type ConversationDisplaySnapshot = {
  readonly scope: ConversationScopeIdentity;
  readonly atomicItems: readonly ConversationTimelineItem[];
  readonly displayRows: readonly ConversationTimelineDisplayRow[];
  readonly activeRun: ActiveRunSnapshot | null;
  readonly canonicalRevision: number;
  readonly sseCursor: string | null;
};

type ConversationTimelineDisplayRow =
  | { readonly kind: "atomic"; readonly item: ConversationTimelineItem }
  | { readonly kind: "batch"; readonly item: ActivityBatchItem };
```

`atomicItems` is input for completion, fan-in, retry, and TerminalReport; `displayRows` is for
Timeline drawing. React does not allow inference of completion from `displayRows.length`, batch child count, or copywriting. each
Atomic action can only be mapped to a stable row id; `tool_update` only updates the revision/status/ of the row
detail, start/end lines cannot be inserted.

### 29.3 Scope contract: surface Thread is separated from child span

```ts
type ConversationScopeIdentity =
  | {
      readonly kind: "thread";
      readonly surfaceKind: "normal" | "private" | "channel_root" | "topic" | "branch";
      readonly threadId: string; // real LingThread.id
      readonly parentThreadId: string | null;
      readonly anchorItemId: string | null;
    }
  | {
      readonly kind: "child";
      readonly threadId: string; // parent's real LingThread.id
      readonly parentThreadId: string;
      readonly parentItemId: string;
      readonly participantId: string;
      readonly depth: 1;
    };
```

Topic/Branch is a real child Thread; Agent child is not. Neither can use `channel:<id>`,
`private:<id>`, `child:<id>` or message id as transcript id. depth-1 child only filters the parent
atomic items belonging to the participant span in the snapshot, and then call the same registry recursively.

### 29.4 Stable renderer interface for Document, fact, and result

```ts
type ConversationTimelineRendererContext = {
  readonly depth: 0 | 1;
  readonly policy: ConversationInteractionPolicy;
  readonly disclosure: ConversationDisclosureStore;
  readonly callbacks: ConversationTimelineCallbacks;
};

type ConversationTimelineRenderer<K extends ConversationTimelineItemKind> = (
  item: Extract<ConversationTimelineItem, { readonly kind: K }>,
  context: ConversationTimelineRendererContext,
) => React.ReactNode;
```

renderer only consumes typed items:

- Document renderer parses allowlisted Markdown AST, retaining paragraph/list/quote/fence/path;
- fact renderer fixed output `icon + verb title + status text + one disclosure`;
- The result renderer only accepts `terminalReport` and cannot output the command list or the second final summary;
- The nested renderer only adds participant label, 1px rail, and 8px inset; the child item still returns to the same
  registry;
- Unknown kind, missing lineage, and scope mismatch will all be converted to typed diagnostic before entering
  registry, does not use generic message fallback.

### 29.5 The precise status of EnvironmentPopover

```ts
type EnvironmentPopoverState =
  | { readonly phase: "hidden" }
  | {
      readonly phase: "active" | "reconnecting";
      readonly runId: string;
      readonly actionId: string;
      readonly revision: number;
      readonly primary: string;   // Working · Engineer editing parser.ts
      readonly secondary: string; // ling-stack · feature/transcript
    };
```

`EnvironmentPopover` Up to two lines, bound to an active action. Update in place when revision arrives; terminal
Enter `hidden` immediately after fence or run settled; reconnect only changes `phase`, and returns to the same value after recovery
action. Clicking only focuses on the owning row. It does not receive message, output, TerminalReport, memory or
approval payload, nor create historical items.

### 29.6 Component-level stopping conditions

Implementations must stop and return to the design when encountering any of the following conditions, and may not be bypassed with CSS or compatibility layers:

- A viewport requires two Timeline/scroll owners to work;
- Child Agent needs to create a new visible Thread or dedicated renderer;
- Surface must pass any `ReactNode` to execute approval/protocol action;
- The model path needs to be clickable when there is no Host capability;
- execute turn requires a second result owner other than `terminalReport`;
- Fixtures can only be compiled or accepted through the legacy renderer fallback.

### 29.7 Interaction and state transfer (implementation level)

The interaction state also has only one owner: Timeline saves disclosure/focus, Composer saves input and control,
Host saves action status. Clicking on the disclosure of a fact row can only change the local expansion status, and cannot re-query or re-
Sort or create new items:

```text
pointer/keyboard
      │
      ├─ disclosure -> DisclosureStore(itemId, expanded)
      ├─ source ref -> Host callback(ref, full lineage)
      ├─ retry/stop/approval -> Composer typed action
      └─ row focus -> ConversationTimeline focus(itemId)

Host event/revision
      -> source snapshot watermark
      -> EvidenceFold
      -> canonical projector
      -> same stable row id, new revision/status/detail
```

All callbacks must be closed commands, not arbitrary `ReactNode` or string events:

```ts
type ConversationTimelineAction =
  | { readonly kind: "open_source_ref"; readonly ref: ConversationTrustedSourceRef }
  | { readonly kind: "copy_text"; readonly itemId: string }
  | { readonly kind: "focus_item"; readonly itemId: string };

type ConversationHostAction =
  | { readonly kind: "stop_run"; readonly runId: string }
  | { readonly kind: "retry_turn"; readonly turnId: string }
  | { readonly kind: "approval_decision"; readonly approvalId: string; readonly decision: "allow" | "deny" };
```

`open_source_ref` Verify workspace, scope, realpath, capability TTL and
daemon epoch; returns `diagnostic(source_ref_blocked)` on failure, and the UI does not render the path into an executable link.
   `approval_decision`, `retry_turn` and `stop_run` are only initiated by the Composer/approval gate and result
   It is still echoed through the Timeline's owning fact/result row, and the status card cannot be appended below the input box.

### 29.8 Component Acceptance Snapshot

Each renderer's component test must output the same minimum snapshot for normal/private/channel/child
Do fingerprint comparison:

```json
{
  "timelineOwnerCount": 1,
  "scrollOwnerCount": 1,
  "rows": [
    {"id": "item-msg-1", "kind": "agentMessage", "rendererKey": "message.document"},
    {"id": "action-1", "kind": "commandExecution", "status": "succeeded", "rendererKey": "fact.command", "disclosureCount": 1},
    {"id": "result-1", "kind": "terminalReport", "rendererKey": "result.terminal", "disclosureCount": 1}
  ]
}
```

The acceptance must also assert: there is only one `id` for start/update/end of the same action; there is no ordinary reply
`result.terminal`; execute turn does not have a second summary; child only adds participant rail; unknown
Kind, missing lineage, and depth=2 all generate typed diagnostic. Screenshots are only used as a geometric aid and cannot replace the snapshot or
`lineage.json`.
