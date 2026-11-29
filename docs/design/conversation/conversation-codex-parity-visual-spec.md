# Conversation Codex-Parity Visual Specification

Status: normative visual contract v3.9.1-final (extends v3.9); source implementation has passed the automation gate, packaged macOS screenshots must still be accompanied by semantic/lineage evidence
Date: 2026-09-01
Design revision: Codex parity handoff 2026-09-01 (Document/Fact/Result primitive and unified surface geometry locked)
Base: `origin/main` @ `ebfadd1b`
Related: [Conversation Typed Transcript — Detailed Design](conversation-typed-transcript-detailed-design.md)
Component implementation: [Conversation Codex-Parity Component Detailed Design](conversation-codex-parity-component-detailed-design.md)

Cross-surface ownership and implementation sequencing are defined in
[Conversation Surface Contract](conversation-surface-contract.md) and
[Codex-style Typed Transcript Implementation Plan](plans/conversation-codex-style-transcript-implementation-plan.md).

This specification only answers "what users see, what they click, and how to keep it simple and beautiful." Data authority, lineage,
completion and recovery are subject to detailed design.

2026-09-06 Increment to be realized: [Native query capability integration plan](plans/channel-execution-capability-integration-plan.md).
The first screen uses `icon + Query local network information` + a non-success
status + disclosure; after success, use "Local network information has been queried".
Do not display non-existent `exit 0`, do not display tool names repeatedly, and do not create new scorecards for IPs. Expand to display the collection time,
Interface/IP list, empty result or truncated description; IP is the result text and cannot be automatically turned into a URL or local file jump.
Use the main color for the main text, the default secondary color for the fact row, and the main color for hover/focus; failure/approval cannot be hidden in the batch.
Composer and EnvironmentPopover do not duplicate results. This rule does not represent that the new capability has been implemented or passed real QA.

The reference point of Codex is the division of labor between renderers rather than copying skins: message/Markdown, command execution, patch,
MCP and local paths each have clear renderers; Ling additionally adds participant rail and approval
status, but still fall into the same row grammar. Reference entrance (only refer to the information architecture; the link is fixed to the corresponding renderer of the Codex open source repository):

- [`history_cell/messages.rs`](https://github.com/openai/codex/blob/main/codex-rs/tui/src/history_cell/messages.rs): user/agent/reasoning document flow;
- [`history_cell/exec.rs`](https://github.com/openai/codex/blob/main/codex-rs/tui/src/history_cell/exec.rs): command and stdout/stderr;
- [`history_cell/patches.rs`](https://github.com/openai/codex/blob/main/codex-rs/tui/src/history_cell/patches.rs): File changes and diff;
- [`history_cell/mcp.rs`](https://github.com/openai/codex/blob/main/codex-rs/tui/src/history_cell/mcp.rs): MCP call;
- [`markdown_render.rs`](https://github.com/openai/codex/blob/main/codex-rs/tui/src/markdown_render.rs): Markdown, link, local path.

Ling does not copy TUI's keyboard layout, colors or provider session; Web/desktop only reuses "typed items"
→ Dedicated renderer → Collapsible details" principle.

## 1. Visual rules

```text
one page
├── document lane: user/Agent Markdown, paragraphs, lists, code, paths
├── fact rail: real command/file/tool/approval/participant actions
└── shell chrome: header, Composer, EnvironmentPopover, optional detail dock
```

Don't put square cards on everything. The narrative is like a document, the facts are like a small activity row, and the details unfold in place.
Visual weight is only increased in the waiting/failed/blocked/approval states that require user action.

### 1.1 Simple and beautiful baseline

The default state retains only three visual weights:

```text
document lane   = document typography (no frame, natural whitespace)
fact rail       = lightweight row (icon + action + status)
attention       = same-row tint/border + recoverable control
```

Implement constraints:

- Do not set cards for each paragraph of text; do not stack message, command, and summary into multi-layered boxes;
- There can be at most one disclosure in the same line, and the active/attention line can be expanded to one level by default;
- Success history converges to one line, failure/wait adds contrast and detail;
- All colors have text states and icons as redundancy, and cannot be distinguished by red and green;
- Row, batch, and nested row use the same 8px spacing scale to avoid each surface adjusting its own spacing.

### 1.2 Codex style visual token (Ling skin)

Borrow Codex's information density and "facts near the action" layout, but don't copy Codex's colors or TUI skin.
All surfaces use only this set of tokens:

| Token | Value | Purpose |
| --- | --- | --- |
| `space-1..6` | `4/8/12/16/24/32px` | row, paragraph, section spacing |
| `fact-icon` | `16px` | command/file/tool/approval kind |
| `nested-icon` | `14px` | depth-1 child |
| `row-min-height` | `28px` | pointer/keyboard hit target |
| `row-radius` | `6px` | Only hover/attention tint, no heavy cards |
| `detail-radius` | `8px` | inline detail/pre block |
| `body-size` | `14px / 1.55` | document lane |
| `fact-size` | `13px / 1.4` | factual rail |
| `mono-size` | `12px / 1.5` | command/output/code |
| `content-max` | `760px` | Text readable width; fact lines can fill up |
| `detail-max-height` | `240px` | inline bounded preview; expand/complete artifact entry beyond display |

The body text only uses natural white space and typography hierarchy; the fact lines only use icon, verb, status and a disclosure.
Any new component that needs its own spacing, radius or status color must first prove the shared token
Unable to express, otherwise it is regarded as surface bifurcation.

### 1.3 Page-level combination

The three surfaces use the same page skeleton. `document lane` and `fact rail` are in the same DOM stream
Semantic grouping, not two left and right columns, nor two scrolling containers:

```text
ConversationSurfaceShell
├─ Header (title, participant/model hint)
├─ ConversationFeedViewport  ← sole vertical overflow/scroll owner
│  └─ ConversationTimeline   ← ordinary document flow, no vertical overflow
│     ├─ document item: natural width, up to 760px
│     ├─ fact row: one column, verb + status + disclosure
│     └─ depth=1 child: 1px left rail + 8px inset
├─ EnvironmentPopover (bound only to the active action)
└─ Composer (sole owner of input and approval controls)
```

Page-level hard rules:

- Header, Timeline, and Composer can be three areas of the shell, but there can only be one history scrolling container;
  EnvironmentPopover uses floating layer positioning and cannot create a second history list.
- Document items and fact rows appear staggered in the same vertical order, and all facts cannot be moved to the right or bottom.
- The maximum content width of a fact row is not limited to 760px; commands/output can fill the timeline column, but not the window.
- Composer is fixed behind the timeline; it is only responsible for input, stop, retry and approval, and does not display action summary.
- child rail only adds hierarchical hints and does not change fonts, row height, disclosure or status copy.

Therefore, "normal sessions are displayed on the right" and "channels use another set of cards" are layout regressions and not acceptable
surface difference.

### 1.4 Alignment, width and visual weight

The focus of Codex style is reading order, not making everything into bubbles:

| Content | Alignment | Above the fold container | Allowed emphasis |
| --- | --- | --- | --- |
| `userMessage` | Left-aligned, shared with Agent document column | Lightweight author identification + document flow, maximum `760px` | hover/edit status |
| `agentMessage` / `reasoning` / `plan` | Left-justified | Document flow, no card chrome | Title/list/code itself level |
| command/file/tool/approval | Left aligned, full timeline column | 28px+ fact row | active/attention tint |
| depth-1 child | left aligned, add rail + inset | reuse the above two types of containers | participant label |

User messages express identity through lightweight author identification and do not rely on the square bubble on the right to express identity; Agent narrative and fact lines are the same
Keep reading order on the left. No surface must pass `justify-end`, independent max-width or route CSS
Change the renderer geometry of the same item.

## 2. Row grammar

### 2.1 Fact row

```text
[16px icon]  Verb title · status                         [⌄]
             optional one-line detail / bounded tail
```

- icon only expresses kind and does not replace status copywriting;
- Title uses action verbs: `Run pnpm test`, `Edited parser.ts`, `Read 8 items`;
- status is readable text: `Queued`, `Working`, `Waiting`, `Waiting for approval`,
  `Succeeded`, `Failed`, `Cancelled`, `Blocked`; `Waiting for approval` is only used for approval,
  For other waiting reasons, use `Waiting` and add a line of reason description;
- There is at most one disclosure per line; no button will be displayed without detail;
- row hit target ≥28px, focus ring is consistent with hover rules;
- Active/blocked expands one layer of bounded detail by default, and the success history is collapsed by default.

### 2.2 Document flow

- `userMessage`, `agentMessage`, sub-Agent narration do not enter the fact-row shell;
- Leave blank lines between paragraphs and use real list markers for lists;
- fenced code retains newlines, indents and language labels, and defaults to a fixed-width font;
- Streaming content updates the same message id without creating a second "typing" bubble;
- Local files first display basename + file icon, then hover/focus displays the full path.

### 2.3 Text / code / path determination

The body type is not guessed by the "looks like code" keyword, but by content part or Markdown AST
Decide:

| Input | Preferred renderer | Key rules |
| --- | --- | --- |
| Normal plain text/paragraph | `paragraph` | Preserve paragraph boundaries and blank lines, allow natural line breaks |
| Markdown list/quote/link | Corresponds to AST renderer | Preserves markers, indents and accessible names |
| fenced code | `code` | Preserve newlines/indents, display language label + copy |
| Streaming clip of unclosed fence | plain monospace | Show safety first, then highlight after completion |
| Verified local file ref | `fileRef` | basename + icon; hover/focus full path; can be opened |
| path written casually by the model | display-only `pathCandidate` (parser's `local_file` token) | basename + icon + full path tooltip/copy; does not generate `file://` or Host action |

The same `agentMessage` can contain multiple content parts; they cannot be flattened for rendering convenience.
In one line, the code part cannot be mistakenly classified as `commandExecution`.

### 2.4 Typesetting rules of document lane

- Two consecutive line breaks are retained as one paragraph spacing, and a single line break naturally breaks the line on a narrow screen, without forcing each line to generate an item;
- list/quote uses semantic HTML (`ol`/`ul`/`blockquote`), prohibiting the use of spaces to fake indentation;
- Inline code and fenced code use the same mono token, but fenced code only displays language
  label, copy and bounded horizontal scroll;
- Empty text does not render empty bubbles; streaming empty fragments only retain one `agentMessage` placeholder, and the first one is received
  Replace in place after part;
- When markdown parsing fails, secure plain text is retained and `diagnostic(markdown_parse_failed)` is generated, no
  Send the entire message to fact rail.

### 2.5 Result row

Turn-level identity, final actions and edited-file summary now follow
[Conversation Turn Response Ownership](conversation-turn-response-ownership.md).
The result Item remains an authoritative fact, not a second reply or copy owner.

`terminalReport` is the result document of execute turn, not another wrapper for the command list:

```text
[✓] Result · Succeeded · 2 files changed · 3 checks passed       [⌄]
```

- Only projected by submitted Completion Gate, TerminalReport and final-result Item;
- By default, one row of outcome + key count is displayed. After expansion, bounded summary, changes, verification,
  source refs for artifacts and risks; full stdout/stderr still goes back to owning fact row or artifact
  viewer;
- `reply` turn uses the final `agentMessage` and does not generate result row; `execute` turn is not in the result row
  Then render the repeated final assistant summary;
- The status uses the same machine/value copy and accessibility label as the fact row, and the color is only used as an auxiliary.

### 2.6 Render-once boundary

The same canonical item can only generate owning row once in Timeline. The following areas only provide control or
Positioning, historical content can no longer be copied:

| Region | Allow display | Disable copying |
| --- | --- | --- |
| `ConversationTimeline` | item, status, details, disclosure | — |
| `Composer` / approval gate | input, stop, retry, allow/deny | command/output/summary |
| `EnvironmentPopover` | Two lines of ambient hint for the currently active run | Historical actions, TerminalReport |
| Right Dock / viewer | Full preview of the current source ref | Second action row or completion |
| `terminalReport` row / fan-in | atomic evidence conclusion | batch count, full text of command output, second result card outside Timeline |

If the same `actionId` appears in two areas, visual acceptance must be determined as a duplicate-owner regression, even if
The content in both places is exactly the same. Fix entry should go back to the projector/owner mapping instead of hiding one of them in CSS.

## 3. Typed renderer map

| Kind | icon | Above the fold title example | Default details |
| --- | --- | --- | --- |
| `userMessage` | user | Document flow | Markdown |
| `agentMessage` | agent | document flow | Markdown |
| `reasoning` | spark | `Reasoning` | safe summary |
| `plan` | checklist | `Plan · 2/4 complete` | step list |
| `commandExecution` | terminal | `Run pnpm test` | command/cwd/tail/exit |
| `exploration` | search | `Read src/` | targets/result |
| `fileChange` | file | `Edited parser.ts` | stats/diff |
| `mcpToolCall` | plug | `Search docs` | redacted input/result |
| `dynamicToolCall` | bolt | tool label | bounded Host result |
| `collabAgentToolCall` | people | `Delegated to QA` | participant/status |
| `approval` | shield | `Waiting for approval` | decision |
| `imageView` | image | caption/basename | bounded preview |
| `contextCompaction` | layers | `Context compacted` | snapshot/range |
| `terminalReport` | checkmark/alert | `Result · Succeeded` | bounded summary, changes, verification, artifacts |
| `protocolEvent` | protocol | lifecycle/decision title | structured protocol detail |
| `subAgentActivity` | participant | `Engineer · working` | nested timeline |
| `commandBatch` | terminal-stack | `Ran 4 commands` | exact children |
| `explorationBatch` | search-stack | `Read 8 items` | exact children |
| `diagnostic` | alert | `Activity unavailable` | repair/source refs |

The renderer key must be stable, such as `message.document`, `fact.command`, `fact.file`,
`fact.tool`, `fact.approval`, `result.terminal`, `batch.command`, `batch.exploration`,
`agent.nested`. `terminalReport` is the only result row of execute turn; reply turn does not generate
The kind.
The key is part of the fingerprint; surface can only change policy/chrome, but not the key.

The visual layer never displays the SQLite/API wire kind. `terminal_report` only in durable payload and
 Appears in lineage and displays as `Result · Succeeded` after entering Timeline. Its DOM uses
`data-conversation-timeline-kind="terminalReport"`,
`data-conversation-timeline-renderer-key="result.terminal"`. In the same way,
`assistant_message` is projected into document row through `presentationRole` instead of snake_case
The name or provider raw JSON leaked to the user. This visual simplification does not sacrifice auditability or make different
The surface renderer is different due to differences in wire fields.

### 3.1 Combination example: one timeline, four rows

A real turn only allows the following combinations to appear in the UI, and the old workflow cards will no longer be superimposed:

```text
document lane
  Agent: I will inspect the parser first, then run the tests.

fact rail
  ⌁ Read src/parser.ts · Succeeded                 [⌄]
  ▣ Run pnpm test · Working                         [⌄]
  ▱ Edited parser.ts · +18 -4 · Succeeded          [⌄]

result lane
  Result · Succeeded · 2 files changed · tests passed                 [⌄]

nested rail (depth=1, same registry)
  Engineer  I will review the failing case.
            ▣ Run pnpm test -- --filter parser · Failed · exit 1  [⌄]
```

The constraints are as follows:

- Document lane does not display the `message-bubble` outline; paragraphs, lists, fences and paths are generated by Markdown/content
  part retains the structure;
- The above-the-fold text of fact rail must contain verbs and status, and cannot only display "Executing" or "Completed";
- nested rail only adds participant label/rail, sub-Agent's narration, command, file,
  The tool still reuses the same renderer key, row height, disclosure and a11y attributes;
- `agentMessage` can be adjacent to the fact row, but an action cannot be repeated in two places;
- Summary, Composer footer, and EnvironmentPopover can no longer copy the body or output of a fact row;
  `terminalReport` itself is the only execute result row in Timeline and cannot be added outside Timeline.
  A TerminalReport card with the same content.

This is the smallest unit of visual acceptance: the same canonical fixture in normal/private/channel/child
Must get the same row combination and renderer fingerprint, only peripheral headers, roter, participant are allowed
Rail and permission prompts are different.

## 4. Command and output

At least the real command summary should be displayed on the first screen, and only "executing" is not allowed:

```text
▣  Run pnpm test · Working                         [⌄]
   packages/ui › test/unit …
```

Expand to display exact command, cwd, original newline of stdout/stderr, exit code, duration, truncation
Tags and trusted artifact refs. The bounded tail limit of daemon is 40 lines/8KiB/64 chunks; first screen
Display up to 5 lines/800 characters on success, 12 lines/1600 characters on failure. When the upper limit of the first screen is exceeded, the same row
`Show more` Expand bounded tail, complete output is opened through trusted artifact, no second vertical is created
Rolling container.

`tool_update` updates the same `data-conversation-timeline-id`, and cannot append stdout bubbles. active
row remains visible; completed batch does not contain active command.

The above-the-fold copy of each command row must answer "what was done":

```text
▣  Run node scripts/check.mjs · Succeeded                 [⌄]
   exit 0 · 2.4s · apps/web
```

`Running node …`, `I will run …` can only be narrative or pending status, and cannot replace the real command
evidence. Use `Activity unavailable` when there is no command, exit or Host source ref, do not forge
success.

Action titles are generated from the typed payload and are not copied from the model narrative. The title template is fixed to:

| Kind | Verb Template | Example |
| --- | --- | --- |
| command | `Run {commandSummary}` | `Run pnpm test` |
| read | `Read {targetSummary}` | `Read src/parser.ts` |
| search | `Search {querySummary}` | `Search "terminal fence"` |
| file create/edit/delete | `{Created|Edited|Deleted} {basename}` | `Edited parser.ts` |
| MCP/dynamic tool | `{toolVerb} {target}` | `Search GitHub issues` |
| delegation | `Delegated to {participant}` | `Delegated to QA` |

Use tool labels when templates lack parameters that are safe to display; must not degenerate into only `Running…`, `Done`, or
provider Row of raw JSON.

## 5. Files, paths and diff

```text
▱  Edited parser.ts · +18 -4 · Succeeded        [⌄]
```

- Long absolute paths are not displayed on the first screen;
- hover/focus tooltip displays the full path and supports copying;
- Only `open_file`/`open_diff` ref authorized by Host can be clicked;
- Unverified path can only be used as text and cannot be `file://` to jump;
- diff uses structured gutter/hunk, retains safe text and displays diagnostic if parsing fails.

The click capability comes from the capability ref issued by the Host, not from the path string itself. model written
`/workspace/src/app.ts` and `fileRef` verified by Host must have different semantic states: the former
Copyable, non-navigable; only the latter has `data-conversation-timeline-host-target="open_file"`,
And the Host callback still needs to redo the workspace/scope/permission verification during execution. three surfaces
And depth-1 child can only call this set of trust adapters.

## 6. Batches and disclosures

```text
▣  Ran 4 commands · 28s                      [Expand]
   └─ pnpm lint                 exit 0 · 4.1s
   └─ pnpm test                 exit 0 · 9.8s
```

Here `[Expand]` is the localized expansion control label.

Batch is collapsed by default, and exact child order is restored after expansion. It has no independent completion state; batch number
Not participating in fan-in. Cross Agent, run, attempt, retry, workflow step, approval, failed action or
consequential action splits immediately. 1–2 children keep normal rows to avoid adding controls for short lists.

## 7. Nested Agent

```text
Engineer ─┐
          ├─ I will inspect the parser.       (agentMessage)
          ├─ ⌁ Read src/parser.ts             (exploration)
          └─ ▣ Run pnpm test · Succeeded       (commandExecution)
QA       ─┘
```

The child Agent is the same `ConversationTimeline(depth=1)`, only participant label and 1px rail
Add layering. Cannot generate child-specific bubbles, independent WorkCells, or secondary scroll areas.

`subAgentActivity` has only one group disclosure and no longer includes cards: it will be expanded when running in real time for the first time;
`waiting/blocked/errored` remains expanded; when reloading history, only all children are safe final states and no
The completed group of user focus is collapsed by default. After the user manually expands/collapses, maintain the state with stable `item.id`,
Subsequent revisions must not force switching. After the group is expanded, the fact rows of the children still use the original disclosure.

The child Agent's narratives, plans, commands, files, and tools are rendered in the same order as the parent; for example:

```text
Engineer  I will inspect parser.ts.                 (agentMessage)
          ⌁ Read src/parser.ts · Succeeded          (exploration)
          ▣ Run pnpm test · Failed · exit 1         (commandExecution)
          ⚠ Activity blocked · missing artifact     (diagnostic)
```

Only the `subAgentActivity` layer is responsible for participant label, lifecycle and rail; child item is not
Add another layer of "Teammate Message Bubbles". When the depth exceeds 1, structural blocked is displayed instead of continuing to indent and causing garbled characters.

The participant rail only occupies 1px + 8px inset and does not change the font, row height and disclosure of the child item.
rule. The participant label is displayed once in the first row of the span; subsequent child rows do not repeat the avatar or
"Team Message" bubble. child narration can be ordinary Markdown, or it can contain code,
paths and links.

### 7.1 Nested Agent's state and fact boundaries

The lifecycle of the child Agent (started/running/waiting/completed/blocked/errored) is only displayed in
`subAgentActivity`'s participant rail. Each real action of the child agent is still rendered separately as
`commandExecution`, `fileChange`, typed tool or `diagnostic`, and bring your own
`actionId/runId/attemptId`. A parent can only be present if required child evidence is present or received structured
Display fan-in conclusion after blocked; "Sub-Agent is ready" is not completion evidence.

The child Agent's narration is a plain `agentMessage`, not a system state, nor a summary of facts. For example:

```text
Engineer  I found that parser.ts may mishandle the empty-token boundary.
          ▣ Run pnpm test -- --filter parser · Succeeded · exit 0
          ▱ Edited parser.ts · +6 -1
```

If the sub-Agent does not generate any Host evidence, only narration plus
`Activity unavailable · blocked`, cannot render green successfully or promote ready text to action.

## 8. EnvironmentPopover

The floating window only expresses the current ambient state:

```text
Working · Engineer editing parser.ts
ling-stack · feature/transcript
```

Maximum of two lines; active revision updates in place; disappears after run settled. It cannot repeat final answer,
TerminalReport, summary, command output or memory footer. The source icon only corresponds to the focus row.

The layout of Popover is shell chrome, not history cards:

```text
┌ Working · Engineer editing parser.ts ┐
│ ling-stack · feature/transcript       │
└───────────────────────────────────────┘
```

It only binds the currently active `runId/actionId`. Update in place when active action changes; terminal fence or
Close after run settled. Any historical facts, summary or approval control must be returned to the Timeline
The only owner prevents the floating window, right dock, and Composer from duplicating results at the same time.

## 9. Surface parity

| Surface | Allowed chrome | Not allowed differences |
| --- | --- | --- |
| Normal | header, model hint, environment | Independent message bubble/activity renderer |
| Private chat | teammate avatar/name | Private chat exclusive fact card or second summary |
| channel | roster, topic/branch controls | channel-specific item grammar |
| Child Agent | participant label, depth rail | child-specific renderer/scroll owner |

The same fixture must have the same kind, row geometry, state text, and disclosure behavior. surface policy
Only permissions, visibility and peripheral chrome can be controlled.

The lowest unit of comparison for visual regression is the renderer fingerprint, not the exact same screenshot pixels:

```text
same fixture
  -> kinds / order / stable ids / status text / disclosure count  (must match)
  -> shell title / roster / participant rail / policy hints         (may differ)
```

### 9.1 State and interaction matrix

| Status | First screen | Default detail | Executable actions |
| --- | --- | --- | --- |
| pending | Action + `Queued` | No | Cancel (if supported by Host) |
| running | action + `Working` | bounded live tail | stop/expand |
| waiting (approval) | action + `Waiting for approval` | yes | allow/deny (Composer sole owner) |
| waiting (dependency/fan-in) | Action + `Waiting` | Yes | View only missing evidence |
| succeeded | action + `Succeeded` | no | expand/copy/open trusted ref |
| failed | action + `Failed` | yes | retry/view full artifact |
| canceled | action + `Cancelled` | no | view reason |
| blocked | `Activity unavailable`/`Blocked` | yes | fix source/retry |

State must be expressed by both text, icon, and accessible name; color is just a tint. row when active status is updated
The identity remains unchanged and hover/focus is not lost.

The `Queued` of visual copy corresponds to the existing internal `pending` status; `Waiting`/`Waiting for approval`
All come from internal `waiting`, and `waitingReason` determines the copy and executable actions. This is just shared renderer
Display mapping does not require adding or rewriting persistent state values.

## 10. Responsiveness, density and a11y

| Token | Value/Rule |
| --- | --- |
| fact row hit target | ≥28px |
| icon | 16px; nested icon 14px |
| detail max height | 240px bounded preview; use `Show more`/complete artifact beyond that, without increasing vertical scrolling owner |
| inline command tail | ≤40 lines, 8KiB, 64 chunks |
| dense activity | Converged through safe final state batching and `subAgentActivity` group disclosure; does not set local max-height/`overflow-y` |
| mobile/narrow | Hide secondary cwd/time, keep verb/status |
| reduced motion | Turn off insert/expand animation, retain state changes |

All disclosures use native button + `aria-expanded`; status must have text and not just color;
`data-conversation-timeline-id`, `data-conversation-timeline-kind`,
`data-conversation-timeline-renderer-key`,
`data-conversation-timeline-status`, `data-conversation-timeline-revision`,
The `data-conversation-timeline-depth` and source ref attributes are stable test interfaces.

The keyboard path must be the same as the mouse: Tab to enter the row, Enter/Space to toggle only disclosure, Escape to close
detail/popover, Enter activates the authorized file/diff ref. There is only one rolling container; nested rail must not
Create a second `overflow:auto` container. Output truncated to show `truncated` text and full artifact
Accessible name.

### 10.1 Empty state, loaded state and unknown data

- First load: Timeline retains a non-factual skeleton and does not create fake command/file rows;
- Incremental wait: use `agentMessage` lightweight placeholder, do not display "command executed";
- No history: Display document-style empty state, and cannot display empty WorkCell or summary cards;
- Unknown kind/Missing lineage: Display `diagnostic`, titled `Activity unavailable`, and provide
  copyable source id;
- reconnect/restart: retain the status of the original row and display the temporary `Reconnecting` shell hint after recovery.
  Clear the hint in place without appending a second action.

### 10.2 Implementation-Level Visual Contract

In order to use the same language for implementation and screenshot acceptance, the DOM structure of Timeline is fixed to the following minimum shape.
The class name can be named according to the existing code, but the semantic attributes and hierarchy cannot be changed:

```html
<div data-conversation-timeline="true">
  <article data-conversation-timeline-kind="agentMessage" class="document-item">
    <div class="markdown-body">…</div>
  </article>
  <article data-conversation-timeline-kind="commandExecution"
           data-conversation-timeline-status="running"
           data-conversation-timeline-revision="3"
           class="fact-row">
    <span class="fact-icon" aria-hidden="true">▣</span>
    <span class="fact-title">Run pnpm test</span>
    <span class="fact-status">Working</span>
    <button aria-expanded="true">Details</button>
    <div class="fact-detail">…bounded output…</div>
  </article>
</div>
```

Implement constraints:

1. `document-item` does not use the fact-row border, background or right action area; the maximum text width is
   `760px`, paragraph/list/code/path is typed according to Markdown semantics.
2. `fact-row` is a single-column, full-width, minimum-height lightweight row of `28px`; both the action verb and the action verb must appear above the fold
   text status. The only disclosure uses native `button`, and the details are still child nodes of that row.
3. The active/attention line only adds tint, left status mark and bounded detail, but does not add another card;
   The success history is folded by default, and 1–2 safety actions are not forcibly applied to the batch control.
4. `subAgentActivity` only adds `participant rail (1px)`, label and `8px` inset; child
   The row's icon, font, status text, and disclosure are exactly the same as the parent timeline's.
5. `EnvironmentPopover` and Composer must not appear in the history of `[data-conversation-timeline]`
   In the DOM, their text must not be copied; they only focus owning rows via stable ids.

### 10.3 Concise visual status table

Only the following status expressions are allowed in the same fact line, to avoid creating separate copywriting for channels, private chats, and ordinary conversations:

| Status | icon semantics | First screen copy | Default expansion |
| --- | --- | --- | --- |
| queued | clock | `Queued` | no |
| working | spinner/terminal | `Working` | is (bounded tail) |
| waiting (approval) | shield | `Waiting for approval` | yes |
| waiting (dependency/fan-in) | clock/people | `Waiting` | yes |
| succeeded | check | `Succeeded` | no |
| failed | alert | `Failed` | yes |
| canceled | stop | `Cancelled` | no |
| blocked | lock/alert | `Activity unavailable` | yes |

Status color only acts as a tint; text, icon, `aria-label` and `data-*` must all express the same semantics.
When the same action changes from `working` to the final state, only status/revision is updated, and the DOM id, row position or
The user's current expansion state.

### 10.4 Split rendering components

Implementing components should be split by semantics, not by surface:

```text
ConversationTimeline
├─ DocumentItem
│  ├─ MarkdownBody
│  ├─ CodeBlock
│  └─ LocalPathRef
├─ TimelineFactRow
│  ├─ FactIcon / FactTitle / FactStatus
│  └─ FactDisclosure -> CommandDetail | DiffDetail | ToolDetail | ApprovalStatusDetail
├─ TimelineBatchRow -> exact atomic children
└─ SubAgentActivity -> participant rail + ConversationTimeline(depth=1)

Composer / approval gate
└─ allow / deny / stop / retry controls (one owner each; Timeline does not duplicate buttons)
```

`NormalConversationFeed`, `TeammatePrivateChatFeed` and channel components can only pass items, policy,
callbacks and shell chrome, must not each have `CommandRow`, `FileRow`, Markdown parser, or
status copy. CSS tokens are also only exported from shared timeline; surface stylesheet can only adjust header,
roster, Composer, and page margins.

## 11. Forbidden visual return

- The narrative is rewrapped into the square WorkCell/bubble;
- Multiple messages, lists, or code fences are flattened onto one line;
- Commands have no real action description or stdout is squeezed into one line;
- An action appears twice (assistant, WorkCell, TerminalReport, Composer);
- After completion, a second red box summary appears;
- The sub-Agent has garbled characters, no action description, or treats the ready text as success;
- Activity rail, Composer, and right dock all have the same approval control at the same time;
- The environment popup becomes a secondary history panel or persistent summary.

## 12. Visual review checklist

Each renderer must answer:

1. Whether the first screen can use an action verb and a status to describe "what has been done/what is happening now";
2. whether narrative and fact can be distinguished without unfolding;
3. Whether the expansion remains within the same row and does not copy summary, output, or approval;
4. Whether dark/light, keyboard, reduced-motion, and narrow windows retain the same semantic level;
5. Whether the renderer key and geometry of the same fixture in normal/private/channel/child are consistent.

## 13. v3.7 visual implementation refinement

This version turns "simple and beautiful" into an interaction contract that implementers can check item by item. The point of reference for Codex is the information hierarchy
And the item-specific renderer does not make all content into the same card. The visual implementation must first satisfy the semantics and then
Adjust colors and spacing.

### 13.1 Four moments, only one historical owner

```text
Initial load       -> document skeleton (no fabricated action)
Action in progress -> same fact row: verb + Working + bounded tail
Action completed   -> same fact row: Succeeded/Failed/Cancelled + disclosure
Reconnect/restart  -> same fact row: brief Reconnecting, cleared in place after recovery
```

`ConversationTimeline` is the only historical owner of the four moments. Composer, EnvironmentPopover,
Right dock and Timeline outer areas can focus or open owning row, but row copywriting, output,
File statistics or completion status. `terminalReport` as the result row of execute turn can only be used in Timeline
Appears once within. Any second historical list is considered a visual return.

### 13.2 Single-line anatomy and copywriting rules

The fact row is fixed to:

```text
[kind icon]  [verb title] · [text status]                 [Details]
             [optional one-line detail / bounded tail]
```

Verbs are generated from typed payloads, rather than taken from model sentences:

| kind | title template | example |
| --- | --- | --- |
| command | `Run {commandSummary}` | `Run pnpm test` |
| exploration | `{Read\|Search} {targetSummary}` | `Read src/parser.ts` |
| fileChange | `{Created\|Edited\|Deleted} {basename}` | `Edited parser.ts` |
| tool | `{toolVerb} {target}` | `Search GitHub issues` |
| delegation | `Delegated to {participant}` | `Delegated to QA` |

When the security payload is missing, the `Activity unavailable` + blocked status is displayed and is not downgraded to only
`Running…`, `Done`, or provider JSON. The start/update/end of an action always only occupy
One line, revision updates must not change the DOM id, sorting, focus, or user-expanded detail.

### 13.3 The only difference in unifying surfaces

```text
ResolvedConversationSurface
  -> canonical snapshot
  -> one projector + optional display batch
  -> ConversationTimeline（same registry）
  -> surface shell/policy/chrome
```

`rendererKeys`, item of normal conversation, teammate private chat, channel root/topic/branch and depth-1 child
The order, status copy, line height, and number of disclosures must be consistent. Only title,roster,participant rail,
The permission prompts are different. It is prohibited to add `MessageBubble`, `WorkCell`, `CommandRow`, to any surface.
Markdown parser or second scroll owner.

### 13.4 EnvironmentPopover interaction contract

The floating window is an environmental reminder of "what's happening now", not a historical summary:

```text
Working · Engineer editing parser.ts
ling-stack · feature/transcript
```

- Only bind one `activeRunId` and its current `actionId`, and update it in place when the active revision arrives;
- Maximum two lines, long cwd is truncated using basename/branch, hover/focus will display the complete value;
- Run enters the terminal fence and then closes it, without retaining the "just completed" summary;
- Clicking the source in the floating window only focuses on the Timeline owning row and does not copy the details;
- When there is no active run, the empty box will not be rendered, nor will the old run, TerminalReport or memory footer be displayed;
- `reconnecting` Only displays a brief shell hint, clears it after recovery, and does not append a "recovery complete" message.

### 13.5 Disclosure and folding rules

By default, only content that requires user processing is expanded:

| Status/Quantity | Above the Fold Behavior | Description |
| --- | --- | --- |
| 1–2 safe final actions | Keep normal rows | Don't make batch controls for short lists |
| ≥3 adjacent safe final states read/command | One batch header | Expand recovery exact child order |
| active action | independent row, default bounded detail | cannot be absorbed by completed batch |
| failed/waiting/blocked | Independent attention row, expanded one level by default | Details and recovery actions are still in owning row |
| consequential action | always independent row | not allowed to be hidden by "Ran N" |

Expansion only changes the local disclosure state, not canonical item, context segment, completion,
fan-in or retry selection. The collapse of successful history is a reversible display optimization, not a data merge.

### 13.6 Visual Acceptance of Content Types

The same `agentMessage` can contain multiple content parts, and the semantic structure must be maintained:

```text
paragraph -> natural wrapping and paragraph spacing
list      -> real ul/ol marker
code      -> fenced code, language tag, copy, preserved indentation and line breaks
fileRef   -> basename + icon; full path on hover/focus; opens only after Host capability
link      -> safe http/https link
```

Unclosed code fence uses plain monospace first in the streaming stage and then highlights it after parsing is completed; it will be retained if parsing fails.
Plain text and generates `diagnostic(markdown_parse_failed)`. No path string can upgrade itself to
`file://`, to avoid confusion between model statements and Host facts.

### 13.7 Implementation boundaries for scrolling, folding, and height

"Simple and beautiful" is most easily broken by partial scrolling and repeated folding, so the implementation only allows the following ownership relationships:

| Area | Permitted Behavior | Prohibited Behavior |
| --- | --- | --- |
| `ConversationFeedViewport` | The only vertical scrolling, bottom-sticking, history anchor | surface creates a second history viewport |
| `ConversationTimeline` | Ordinary document flow, item/disclosure/focus | Created by yourself or sub-row, batch, child `overflow-y` |
| fact detail | bounded tail in normal document flow; if necessary `Show more` | inline vertical terminal viewport |
| batch | a disclosure, expand exact children | wrap another layer of WorkCell/card yourself or change the sorting |
| code/diff | Only allow horizontal scrolling | Horizontal scrolling breaks the page or generates a second history column |
| EnvironmentPopover | Floating layer positioning, up to two lines ambient hint | Turn into history summary, results panel or third activity list |

The height rules are fixed as follows: there is no fixed height for ordinary text; the minimum of fact lines is 28px; active/attention detail
The maximum bounded preview is 240px; exceeding the upper limit is passed through `Show more` or trusted in the same owning row
artifact opens. High-density history via secure batching, completed child group disclosure, and outer layer
Feed viewport browsing does not add vertical max-height to Timeline, batch, child or command detail.

The folded state only exists in the Timeline view state, and uses `item.id`/stable batch id as the key. snapshot
Refresh, revision update, SSE reconnect, daemon restart and retry must not replace rows that have been expanded by the user.
Reset to another line, and do not copy the header because the batch becomes longer. This allows for Codex-like quietness at the same time
Full traceability required above the fold and Ling.

### 13.8 Migration rules for old bubble classes

`MessageRow` currently still outputs `message-bubble-own`, `message-bubble-peer` and other historical classes.
Because they are used as identity markers by existing tests and external surface selectors. They no longer represent bubble outlines; when
When row belongs to `tone="document"`, shared CSS enforces the following rules by sender:

- own uses content-column + trailing-avatar grid, content `justify-self:end`; peer uses
  leading-avatar + content-column grid, content `justify-self:start`; both texts are left aligned internally;
- `message-content` is transparent, has no border/radius/shadow, and the width fills the document column;
- The avatar (if allowed by the policy) is on the right side of the user body, the left side of the Agent body, and aligned with the top of the body; normal
  When surface hides avatar, the content returns to the only first column, and the empty avatar column is not retained; the independent author column remains
  Three lines of author/text/action;
- Surface stylesheets must not override shared sender orientation, background, or independent max-width via `.message-bubble-own`.

Therefore selector migration can be completed in two steps: first change the assertion from "own bubble appearance" to
`message-bubble-document + data-has-avatar + sender-specific geometry`, then delete it in surface migration.
Required legacy class. You cannot turn the document row back into a bubble just to let the old screenshot pass.

### 13.9 Color Hierarchy for Narrative, Identity, and Interactive Facts

- Ordinary conversations, teammate private chats, channels and expanded sub-Agents use the same color contract: `userMessage`, `agentMessage` Text
  Always use theme `conversation-text-strong`, which cannot be grayed out when the run ends; white must not be hard-coded.
- Titles and general icons for read, command, file change, and tool batches are used by default
  `conversation-text-muted`; Only true interactive, non-disabled disclosures on hover / focus-visible
  Shisheng is the main text color. Static rows without details do not create clickable feedback.
- Failed, blocked and pending approval status icon, text and accessible name are not covered by universal highlighting; successful normal
  The operation does not require a per-line green icon or `exit 0`. The avatar itself retains the identity vision and is not treated as a tool status color.
- The Agent's name is displayed once in the identity column next to the avatar, and the action and conclusion are directly stated in the text. The producer should not require each segment
  Self-reported names; duplicate names may not be hidden through unsourced regex clipping of historical text, code, or quotes.

### 13.10 Answer closing and copying (2026-09-06)

- Segmented narratives and instrumental events still retain the causal sequence and do not represent multiple rounds of independent answers. single narration segment
  The end button of the whole round cannot be displayed when completed; the host's running final state is used, and model copy such as "completed" is not read.
- The copying/editing of user messages belongs to the user message itself and can be used while the Agent is running; they cannot be misjudged as
  Agent finished ahead of schedule. The answers to normal/private chats are copied using the complete logical message Markdown, and the last displayed paragraph is not taken.
- The only result of execute owner is valid TerminalReport: summary is visible by default, and the evidence details are collapsed.
  The lower left corner reuses the copy icon, tooltip and copied feedback of MessageActionBar. summary not in details
  appears again within; expanding/collapsing does not affect the copied content.
- Result replication only serializes the user-visible result fields of the current report (including changes, validations, deliverables, risks),
  Do not scan the DOM, do not fight the front wheel/old attempt/other participants, do not export the internal source id or original log.
- The full round of replication of the child must first prove the precise attribution of the message to run/attempt/participant; it cannot be used if it is missing.
  Because they are in the same child container, they are automatically spliced. This is an independent acceptance item and cannot be declared passed just because the parent result has a button.

## 14. Visual acceptance

Every real packaged macOS case provides at least:

```text
screen-01.png       active/initial
screen-02.png       expanded/final/recovery
semantic-state.json stable selectors + accessibility
lineage.json        item/action/run/attempt/participant/source refs
logs.redacted.txt   app + daemon logs without secrets
```

Screenshots only prove vision; semantic state proves item kind/status; lineage proves the source of fact. One of the three is missing
It cannot be called "Codex style implementation complete".

Acceptance screenshots contain at least four perspectives: normal conversation document + fact, private chat with fixture, channel multi-Agent
nested rail, active/failed/approval attention state. Just showing a successful command row is not enough
Proven that shared components, Markdown, batches, recovery, and multi-agent are all correct.

## 15. v3.7 component-level visual blueprint

### 15.1 Page composition

All conversation surfaces use the same vertical reading structure; "lane" is semantic, not side-by-side columns:

```text
ConversationShell
├─ Header / environment trigger                         shell chrome
├─ ConversationFeedViewport                             only vertical scroll owner
│  └─ ConversationTimeline                              no vertical overflow
│     ├─ User document                                  no bubble card
│     ├─ Agent document                                 Markdown
│     ├─ Fact row                                       icon + verb + status
│     │  └─ disclosure                                  bounded detail
│     ├─ Result row                                      execute terminalReport only
│     │  └─ disclosure                                  summary/changes/verification refs
│     ├─ Nested participant rail                        depth=1
│     │  ├─ child Agent document                        same renderer
│     │  └─ child fact row                              same renderer
│     └─ Final Agent document                           reply only; no duplicate report
├─ EnvironmentPopover                                   active ambient only
├─ Composer / approval gate                             controls only
└─ Right Dock                                           source viewer only
```

Document is unified with the left edge of fact row; nested rail only adds `8px` inset. Normal, private chat and channel
Do not change body width, fact row anatomy, status copy or disclosure position.

### 15.2 Visual tokens and density

The first round of implementation uses existing Ling design tokens and does not add new color palettes:

| Element | Constraint |
| --- | --- |
| Timeline column | `max-width: 760px`; narrow window `width: 100%` |
| document gap | paragraph `8px`; item gap `12px` |
| fact row | minimum height `28px`; horizontal gap `8px`; radius `6px` attention tint only |
| icon | depth 0 is `16px`; depth 1 is `14px` |
| participant rail | `1px`, low contrast; label only appears once |
| code/diff | `12px/1.5` monospace; only horizontal overflow allowed |
| detail | The maximum first screen is `240px`; exceeds the usage of `Show more`/artifact, and does not create a vertical viewport |

The `Succeeded` line defaults to no background; `Working` has only a slight active tint; `Waiting/Failed/Blocked` is used
attention tint and text state. It is prohibited to use cards with large rounded corners, whole red frames or strong saturated backgrounds to express the final state.

### 15.3 Text, Markdown, code, and paths

The content is rendered according to the structure output by the parser, and is roughly spliced without newline characters:

| content part | renderer | fallback |
| --- | --- | --- |
| paragraph | Markdown paragraph | original text, retain line breaks |
| list | true `ul/ol/li` | raw Markdown, not glued to one line |
| fenced code | code block + language/copy | plain monospace, keep indentation |
| inline code | inline code token | plain text |
| local path | basename + file icon + tooltip/copy | display-only, not navigable |
| trusted file ref | Same as above + Host action | Can still be copied when blocked |
| diff ref | file row → review viewer | Do not downgrade to normal file |

If the fence is not closed during the streaming phase, use plain monospace; after the fence is completed, it will be switched within the same message item.
renderer, does not create the second message. Markdown parse fails to preserve readable text and generate diagnostic for
Audit; do not press the text into one line or treat the code as an ordinary paragraph.

### 15.4 Fact row and batch first screen rules

```text
⌁ Read src/parser.ts · Succeeded                         Details
▣ Run pnpm test · Working                               Details
▱ Edited parser.ts · +18 -4 · Succeeded                 Review
◇ Search GitHub issues · Succeeded                      Details
```

- Verb and target come from typed payload; status comes from shared status mapper;
- row has only one disclosure/action area; `Review` still belongs to the same owning row;
- 1–2 adjacent successful actions remain independent; batches will appear only if ≥3 qualified actions;
- active, waiting, failed, blocked, approval, retry boundary and consequential action never
  absorbed by batch;
- After the batch is expanded, the child still uses the original renderer, but does not add cards, avatars, or vertical scrolling.

### 15.5 Nested Agent Display

```text
Engineer ─┐  I will inspect the parser token boundary.
          ├─ ⌁ Read parser.ts · Succeeded
          ├─ ▣ Run parser test · Failed · exit 1
          └─ I located the empty-token branch.
```

participant lifecycle is only displayed once; sub-Agent narration uses normal `agentMessage`, real action
Use the same fact renderer as the parent. Keep `Waiting` when parent fan-in is not satisfied; child ready text will not
Make the parent show success. depth=2 displays a lightweight `Blocked` diagnostic instead of continuing to indent.

### 15.6 EnvironmentPopover

Popover only appears when active action exists, up to two lines:

```text
Working · Engineer editing parser.ts
ling-stack · feature/transcript
```

It does not display the history list, final summary, file statistics, approval controls, or memory footer. active action
Update in place when switching; close after terminal fence; `Reconnecting` can be displayed briefly when reconnecting, and after recovery
Clear. Clicking only focuses on the Timeline owning row and does not copy the row.

### 15.7 Visual acceptance screenshot combination

The final check for packaged macOS can't just take a success result. Save at least:

1. Ordinary conversation: paragraph/list/fenced code/display-only path/trusted path; final of reply
   `agentMessage` with execute's single `terminalReport` result row;
2. Ordinary sessions: read batch, active command update, file diff;
3. Private chat: reuse the same fixture to verify geometry/fingerprint parity;
4. Channel: two participants, each containing narration, command/file/tool;
5. Channel: partial fan-in, structured blocked, depth-2 blocked;
6. approval: waiting, deny, expired;
7. recovery: retry, SSE reconnect, daemon restart;
8. shell: EnvironmentPopover, dark/light, reduced motion, narrow window.

Each screenshot must be associated with `semantic-state.json` and `lineage.json` in the same directory; the beauty of the fact that it cannot be linked back
Screenshots are considered mocks and will not count towards completion.

### 15.8 Turn outcome slot

Each turn has only one result position to avoid "the red box summary appears again after editing the file, and the input box is repeated again":

```text
reply turn
  └─ agentMessage(role=reply_result)

execute turn
  ├─ agentMessage(role=narration)          may have multiple entries, explains the process
  ├─ fact rows                             real command/file/tool evidence
  └─ outcome slot
      ├─ Finalizing result                 report publication is not complete
      ├─ terminalReport                    highest committed generation
      └─ diagnostic(blocked)               publication/join failed
```

`execution_summary` is the final text of the provider and does not have a second visible result. TerminalReport
After committed it remains only as synthesis/audit input; Timeline, Composer, EnvironmentPopover and
Right Dock doesn't render it either. The identity of the outcome slot is bound to `turnId`, switched from finalizing to result
Or when blocked, it updates in place, does not add a new card at the bottom, and does not change the user's current scroll anchor.

The result row still adheres to the Codex-style low-weight expression: success is a row without background, and failure/blocked uses lightweight expression.
attention tint; expand to show structured changes, verification, artifacts and risks without copying each
command output. This way the "final description" and "actual execution facts" are semantically layered, while visually maintaining a continuous document flow.

### 15.9 v3.8 Codex-parity visual implementation table

This table is designed to be the final translation layer into CSS/React. The implementer first satisfies the geometry and semantics in the table and then adjusts
Brand colors; cannot restore the old WorkCell or right bubble for the purpose of reproducing screenshots.

| Regions | Default Geometry | Above the Fold Content | Interactions/Status | Explicitly Prohibited |
| --- | --- | --- | --- | --- |
| document lane | Left aligned, maximum 760px, no background | Markdown paragraph, list, code, path | Streaming update in place of the same item | bubble, `justify-end`, line wrap flatten |
| fact rail | single column, minimum 28px, 16px icon | verb + target + text status | a disclosure; active/attention is on by default | only displays "running/completed", multi-layer cards |
| result lane | same column as fact rail, low weight | `Result · status · counters` | one disclosure; execute turn only | second summary, Composer result card |
| nested rail | 1px rail + 8px inset | participant label once + same item renderer | group disclosure; depth=1 | child bubble, second scroll container |
| EnvironmentPopover | Floating layer, up to two lines | active action + workspace/branch | active revision update in place, close after terminal fence | History list, TerminalReport, approval control |
| Composer | After the timeline, fixed input area | Input, stop, retry, approval | Control actions, do not own historical facts | action summary, stdout, result repetition |

The visual state only uses the closed set of shared mappers: `Queued`, `Working`, `Waiting`, `Waiting for
approval`, `Succeeded`, `Failed`, `Cancelled`, and `Blocked`. Icons, text, `aria-label`, and
`data-conversation-timeline-status` must express the same state; the color is just a tint.

#### 15.9.1 First screen information density and folding threshold

```text
1–2 adjacent safe-final actions -> show a fact row directly, at most two lines
≥3 adjacent safe-final read/command items with the same lineage -> one batch header
active/failed/waiting/approval/consequential -> independent row + bounded detail
```

The success history does not set a fixed height; a single detail preview can be up to 240px, and stdout/stderr can be up to 40 lines/8KiB.
Use the `Show more` or trusted artifact of the same row for the excess part, and never generate a second vertical
`overflow-y`. The expanded state is only saved in the Timeline view state, with the stable item/batch id as the key, refresh,
Reconnection and retry must not lose the user's current disclosure.

#### 15.9.2 Visible mapping of Codex item to Ling renderer

```text
userMessage / agentMessage / reasoning / plan -> document.*
command / exploration / file / tool / approval -> fact.*
terminalReport                              -> result.terminal
subAgentActivity                            -> agent.nested
commandBatch / explorationBatch             -> batch.*
unknown / missing lineage                   -> fact.diagnostic (Blocked)
```

wire kind, projection kind and `rendererKey` are converted only once at the adapter. DOM not exposed
`assistant_message`, `terminal_report` and other SQLite names; acceptance passed
`data-conversation-timeline-kind`, `data-conversation-timeline-renderer-key`, stable id,
status, revision and source ref check semantics.

#### 15.9.3 Visual equivalence of three surfaces

The same canonical fixture must have the same value in normal, private, channel/topic/branch and child
of `kind/order/status/rendererKey/disclosureCount/row geometry`. Only the shell is allowed to change
Title, roster, participant rail, permission prompts, and available Host callback. any surface redefinition
`CommandRow`, Markdown parser, status copy, batch function or scroll owner are all regarded as parity failures.

## 16. v3.9.1-final visual implementation lock

This section is the default answer when starting UI work, to avoid misunderstanding Codex's "clear" as copying colors or making everything
card. Implementers only need to combine the following three visual primitives: `DocumentBlock`, `FactRow`, `ResultRow`.
`NestedRail` is just a layout wrapper, not the fourth message component.

### 16.1 Three primitives

```text
DocumentBlock
  optional author/meta
  Markdown body (paragraph, list, quote, code, link, path)

FactRow
  16px icon · Host-derived verb + safe target · text status · one disclosure
  optional bounded detail (expanded in place)

ResultRow
  check/alert icon · Result · status · counters · one disclosure
  execute turn only; reply turn never creates it
```

`FactRow` does not display model statements, `DocumentBlock` does not disguise command facts. A `actionId` can only be hung on one
`FactRow` (or a reversible batch header); the same child rows are restored after batch expansion and no new ones are generated
owner. `ResultRow` is the only outcome owner of the execute turn.

### 16.2 Detailed geometry and states

| Project | Fixed Rules |
| --- | --- |
| Column layout | Single column; document and fact are staggered; all surfaces are left aligned |
| Text width | `max-width: 760px`, ultra-wide windows maintain readable line lengths |
| fact line | `min-height: 28px`, 16px icon, 8px spacing, at most one disclosure |
| Success status | Lightweight, no background row, folded by default |
| active/waiting | The same line displays `Working`/`Waiting`, bounded detail is turned on by default |
| failed/blocked | same line attention tint + text reason + recoverable control (if any) |
| command output | first screen bounded tail; complete content on the same line Show more or artifact viewer |
| Nested child | 1px left rail + 8px inset; maximum depth=1; does not change font size and row height |
| Scrolling | Only `ConversationFeedViewport` has `overflow-y`; Timeline/detail/batch prohibits the creation of vertical scrolling |

The status copy is a closed set: `Queued`, `Working`, `Waiting`, `Waiting for approval`, `Succeeded`,
`Failed`, `Cancelled`, `Blocked`. icon, text, `aria-label` and `data-*` must be consistent; color
It is only used as an auxiliary, and cannot rely on red, green or spinner to let users guess the status.

### 16.3 Documentation, Code and Local Paths

- Continuous blank lines are reserved for paragraph spacing; list uses real `ul/ol`, and spaces cannot be used to fake indentation.
- fenced code preserves line breaks, indentation, and language tags; unclosed fences are updated in-place with safe fixed-width text during the streaming phase.
- Local paths in normal text show `file icon + basename`, hover/focus shows the full path and provides copying.
- Path candidates cannot be jumped directly; only Host capability with workspace/thread/run/action lineage is available
  source ref to open file/diff/artifact viewer.
- When Markdown parsing fails, the safe plain text is retained and a line of `Blocked` diagnostic is added, without compressing the full text into a fact line.

### 16.4 Floating windows, input areas and completion results

```text
EnvironmentPopover (present while an action is active, at most two lines)
  Working · Engineer editing parser.ts
  ling-stack · feature/transcript

Composer (fixed after the feed)
  draft / send / stop / retry / approval controls
```

Popover only displays the ambient hint of active run and closes after terminal fence; reconnect can only be displayed briefly.
`Reconnecting`. Composer only has control and does not display action summary, stdout, file statistics or
TerminalReport. execute's `ResultRow` must remain in the Timeline and cannot be added below the input box.
"Complete summary".

### 16.5 Minimum DOM evidence of visual acceptance

Each owning row must be exposed simultaneously:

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
```

The feed root node must be able to prove `scrollOwnerCount=1`. in normal/private/channel/topic/branch/child
When using the same fixture, the DOM fingerprint except shell/roster/participant rail must be consistent.
Results that only provide screenshots without semantics and lineage cannot be used as evidence of passing v3.9.1-final.

## 17. v3.9.1-final Codex-style concise formula (starting version)

The point of reference for Codex is information layering and renderer boundaries, not copying TUI colors. When implemented, only the following are allowed
There are three visible primitives; `NestedRail` is the layout wrapper, not the fourth set of message components:

```text
DocumentBlock = optional author/meta + Markdown AST
FactRow       = 16px icon + Host verb/target + text status + one disclosure
ResultRow     = check/alert + Result + outcome/counters + one disclosure
```

### 17.1 First screen and folding algorithm

```text
1–2 adjacent safe-final read/command items with the same lineage -> ordinary fact row (at most two lines)
≥3 adjacent safe-final read/command items with the same lineage -> one reversible batch header
active / waiting / approval / failed / cancelled / blocked / consequential -> never hidden
```

The bounded preview of a single detail is ≤240px by default; command stdout/stderr can be up to 5 lines/800 on the first screen
characters, fails up to 12 rows/1600 characters, full tail by `Show more` or trusted artifact for same row
Open. No detail, batch, or nested child can create a second `overflow-y`.

### 17.2 Unify copywriting and icon

| kind | icon | title template | status source |
| --- | --- | --- | --- |
| command | terminal | `Run {commandSummary}` | Host action/exit |
| exploration | search | `Read/Search {targetSummary}` | Host read/search |
| file | file | `{Created/Edited/Deleted} {basename}` | file/diff evidence |
| tool | plug/bolt/people | `{verb} {target}` / `Delegated to {participant}` | typed tool result |
| approval | shield | `Waiting for approval` | approval state |
| terminalReport | check/alert | `Result · {status} · {counters}` | Completion Gate |

Provider/tool label is used when the title lacks a security target and cannot be reduced to only `Running…`, `Done` or
`I will run …`. Color, spinner and icon are auxiliary information, `aria-label`, visible status and
`data-conversation-timeline-status` must express the same machine value.

### 17.3 Visual equivalence of three surfaces and children

normal, private, channel/topic/branch and depth-1 child use the same document/fact/result
row grammar. The only differences allowed are shell title,roster,participant rail,policy hint and
callback availability. The following content will all return to the same Timeline owning row:

- action start/update/end and command output;
- file/diff/artifact changes;
- child Agent narration, command, tool and terminalReport;
- The status and results of approval, retry, and stop.

Composer only puts input and control, EnvironmentPopover only puts up to two lines of the current active action ambient
hint, the Right Dock only displays the full preview of the clicked source ref. They must not each copy summary, output,
TerminalReport or historical activity.

### 17.4 Minimum evidence of visual acceptance

Using the same fixture for each surface, compare the following fields rather than requiring pixels to be exactly the same:

```text
kind / order / stable id / status / revision / rendererKey
lineage ids / disclosureCount / scrollOwnerCount
```

Screenshots only prove geometry; `semantic-state.json` proves typed rows; `lineage.json` proves factual sources;
Desensitized logs prove the actual events of reconnect/restart/approval. "Looks like Codex" can't be made without either one
Mark as complete.

### 17.5 Surface-level document composition

Visually "a document flow" must correspond to a real DOM/state owner. The following structures do not satisfy the specification, even though each
Local rows all use the same renderer:

```text
MessageRow -> Timeline(message + facts)
MessageRow -> Timeline(message + facts)
ProtocolCard -> Timeline(protocol fact)
RunCard -> Timeline(run facts)
```

The target structure is:

```text
ConversationFeedViewport
  -> ConversationTimeline (one real LingThread)
       -> DocumentBlock
       -> FactRow
       -> DocumentBlock
       -> NestedRail (depth=1, same registry)
       -> ResultRow
```

author, time, edited, attachments, references and message actions are all shared
The metadata/resource/interaction of `DocumentBlock`, not the outer bubble or the second card. protocol
Actions must also fall in owning `FactRow`'s typed control slot or unique dialog; cannot be in Timeline
Next hang the route-local button strip. Visual acceptance must also assert `timelineOwnerCount=1`, otherwise it cannot
Called normal/private/channel unified.

### 17.6 Startup lock: simple, unified and traceable

This round of implementation only allows three visible primitives: `DocumentBlock`, `FactRow`, `ResultRow`. all surfaces
(normal/private/channel/topic/branch) and depth-1 child share the same primitive, the same status copy,
Same row geometry; child only adds participant rail. Topic/Branch uses real child Thread,
Agent child reuses parent Thread + participant span, and cannot implement both as independent chat windows.

```text
Host evidence -> atomic item -> optional reversible batch -> one Timeline row
model text   -> DocumentBlock only
active run   -> EnvironmentPopover (at most two lines, excluded from history)
```

It is forbidden to retain `renderItem`, old WorkCell, right square bubble, second scroll area or outer summary in the implementation.
Compatible with entrance. Unknown kind, missing lineage or unauthorized path only displays `Blocked` diagnostic; this is better than "display one first"
"OK, add facts later" is closer to Codex's fact-first behavior, and also allows screenshots, semantic-state and lineage to
Compare item by item.

### 17.7 Real-life visual examples for start-up

The following examples are common benchmarks for component and packaged macOS acceptance. Three surfaces use the same row of geometry; channels and
The sub-Agent only adds a title, participant label and 1px rail to the outer layer:

```text
Ling / normal                         Ling / channel · 2 participants
──────────────────────────────       ──────────────────────────────
I will inspect parser.ts.              Engineer
                                      I will inspect parser.ts.
▣ Read parser.ts · Succeeded [⌄]       ▣ Read parser.ts · Succeeded [⌄]
                                      QA
Then I will run the tests.             I will review the test output.
▣ Run pnpm test · Working [⌄]          ▣ Run pnpm test · Succeeded · exit 0 [⌄]
✓ Result · Succeeded · 1 check [⌄]      ✓ Result · Succeeded · 1 check [⌄]
──────────────────────────────       ──────────────────────────────
EnvironmentPopover (while running)    EnvironmentPopover (while running)
Working · Engineer editing parser.ts   Working · Engineer editing parser.ts
ling-stack · feature/transcript         ling-stack · feature/transcript
```

In this localized example, the parenthetical label means "while running."

Visually it must meet:

- Document lines do not use square bubbles or right alignment; paragraphs, lists, codes, and paths maintain natural reading order;
- Fact rows show action verbs and states in the same column, light on success and higher contrast on wait/failed/blocked;
- `Result` appears only once and is within the owning Timeline; repeated summaries no longer appear below the input box;
- The text, commands, files and tools of the sub-Agent use the same icon, status copy, line height and disclosure as the outer layer.
  Only the participant rail changes;
- The floating window has a maximum of two lines, is updated in place with the revision of the active action, and disappears immediately after run settle.

### 17.8 Visual states and responsive boundaries

| Status | Above the fold | Actionable items | Prohibited behaviors |
| --- | --- | --- | --- |
| `Queued` | Light icon + action + `Queued` | None | Show "Nearly Complete" or green success |
| `Working` | spinner + action + `Working` | Stop (initiated by Composer) | Append each update as a new line |
| `Waiting` | amber tint + reason | None or Retry | Hide wait reason |
| `Waiting for approval` | shield + clear approval object | Allow/Deny (only gate) | Copy approval card outside row |
| `Succeeded` | Normal icon + one line of status | disclosure/copy | Expand the complete log by default |
| `Failed`/`Blocked` | alert tint + status and reason | Retry, Open source (when capability is available) | Only displayed in red, no text reason provided |

Narrow windows (<640px) only compress horizontal spacing, without changing row order or renderer; code/output only allows horizontal
Scroll, history still has only one vertical scroll owner. Remove the spinner animation when `prefers-reduced-motion`,
Keep the static icon and the same status text to ensure that the semantic snapshot remains unchanged.
