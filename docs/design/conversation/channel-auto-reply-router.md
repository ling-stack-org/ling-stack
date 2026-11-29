# Channel Auto Reply Router

Status: internal module under Ling Agent Session; legacy auto-route terminology kept only for storage, diagnostics, and rollback
Date: 2026-06-09

2026-06-26 update: the broader team observation, Attention Graph, Specialist Notes,
Risk Review Gate, and folded Experts UI direction lives in
[Channel Team Operating System](channel-team-operating-system.md). This document remains
only the internal ordinary-answer router contract.

Related docs:

- [Conversation Surface Contract](conversation-surface-contract.md)
- [Ling Agent Session Control Plane](../agents/ling-agent-session.md)
- [Channel Conversation Continuity v2](channel-conversation-continuity-v2.md)
- [Channel Team Operating System](channel-team-operating-system.md)
- [Multi-Agent Orchestrator](../agents/multi-agent-orchestrator.md)
- [Multi-Agent Orchestration Experience](../agents/multi-agent-orchestration-experience.md)
- [AI Teammates and Skills](../agents/ai-teammates-and-skills.md)
- [AI Teammate Private Workspace](../agents/ai-teammate-private-workspace.md)

## Purpose

This document now describes an internal ordinary-chat routing module under the Ling Agent
session model. The public product owner is
[Ling Agent Session Control Plane](../agents/ling-agent-session.md). Users should see Ling Agent
answers, task confirmations, progress, approvals, and final reports, not auto-route
mechanics.

This module is not a top-level product layer. It must never be the fallback that catches
an executable user request and turns it into a generic "I cannot execute" chat answer.
The Ling Agent Session coordinator owns the turn. This module is called only for the
ordinary `answer` outcome after active-session handling, executable intent detection,
auto-start eligibility, confirmation gating, approval handling, and clarification have
all declined the message. It consumes the same Ling Agent turn envelope as the selector;
it is not allowed to re-interpret the turn as text-only.

Channel discussion used to reply only when the user explicitly mentioned an AI teammate.
That was safe, but it made root channel turns feel silent. Under the Ling Agent session
model, ordinary root turns are owned by Ling Agent; specialist teammates are visible only
when explicitly mentioned or explicitly requested as visible participants.

```text
What does v0.1 Smoke acceptance mean?
```

This design preserves a narrow ordinary-answer router:

```text
user channel message
  -> Ling Agent Session builds TurnEnvelope
  -> Ling Agent Session decides this is ordinary answer mode
  -> decide answer or no_answer
  -> choose Ling Agent as the visible ordinary responder
  -> optionally record preferred specialist evidence
  -> create normal ai_reply message from ling_agent
```

It does not replace workflow orchestration and does not create a shared long-context
multi-agent chatroom.

Under Ling Agent Session, ordinary answer mode runs after active-session handling,
executable intent detection, auto-start/confirmation decision, and clarification. It
consumes the protected built-in `ling_agent` teammate identity as the visible ordinary
responder; it does not select or create a separate default speaker. It must not claim
messages that should become a task, run, continuation, approval response, or
clarification. It may mention attachment/link metadata that is present in the envelope,
but it must not claim to have read attachment bodies unless preview or extraction content
was explicitly materialized into the envelope.

## Current P0 Behavior

The Web composer sends every ordinary channel Composer submission through the existing Ling
reply decision path:

```ts
const shouldRequestAi = true;
```

Then it sends:

```ts
requestAiReply: shouldRequestAi
```

Under Ling Agent Session, `requestAiReply` is an explicit responder signal meaning
"resolve a channel reply for this accepted Turn." Mentions remain the target authority:
none selects `ling_agent`, one selects that teammate, and multiple return to `ling_agent` for
coordination. Web does not submit another teammate selector. The flag is not an instruction to bypass
executable intent detection. The daemon must persist the user message, build the
TurnEnvelope, run active-session and executable/collaboration handling first, and call
this router only when the coordinator returns the ordinary `answer` outcome.

The resolved target id is canonical across route evidence, pending message, WorkUnit, Run,
and pending dispatch lane. `ai-teammate` is an author type only and is never a valid fallback
executor id.

- `@ProductStrategy hello` can create an explicit AI reply and record route evidence with
  `createdBy: "explicit_mention"` after the coordinator classifies the turn as
  `answer`;
- `@Ling Agent 在工作区创建 login.html` ("Ling Agent, create login.html in the workspace") must not
  be swallowed by this router. It should become `execute`, a workflow proposal, structured
  clarification, or blocked work before ordinary answer routing;
- `可以直接在工作区帮我做好吗？` ("Can you do it for me directly in the workspace?") after a
  prior reply naming one file target, such as `login.html`, should resolve that target through
  TargetResolver before this router is considered;
- `hello`, short acknowledgements, and punctuation fragments create a visible Ling reply
  or a visible blocked Ling reply if the channel has no runnable provider;
- `What is the acceptance scope?` creates one ordinary `ai_reply` even in legacy
  `mentions_only`; the storage enum no longer means root user turns are ignored;
- the same question creates one ordinary `ai_reply` from `ling_agent` in
  `default_teammate`; `defaultTeammateId` remains only a preferred specialist hint;
- the same question creates one ordinary `ai_reply` from `ling_agent` in `auto_route`,
  while the model-selected teammate is retained as internal routing evidence.

Ordinary answer-mode replies pass `proposalMode: "disabled"` and must not create
`ChannelExecutionProposal`, tasks, runs, workflows, branches, or approvals. Executable
requests must be handled before this module by Ling Agent Session and may create
proposal evidence that is either auto-started or shown as a confirmation card.

## Product Boundary

The old "auto reply" product concept is retired. The remaining router is an internal
ordinary-answer module.

It may:

- answer ordinary channel questions;
- create ordinary visible replies from the protected built-in `ling_agent` identity;
- use `defaultTeammateId` as preferred specialist evidence;
- use model routing to decide specialist context in `auto_route` mode;
- produce explainable routing evidence;
- reuse the existing `createAiChannelReply` path for ordinary reply generation, with
  proposal extraction explicitly disabled for auto-routed messages.
- answer attachment-only or link-only turns by acknowledging available metadata and asking
  what the user wants, when no executable/clarification outcome already handled the turn.

It must not:

- create tasks;
- start runs;
- start or mutate workflows;
- grant tools, approvals, provider access, secrets, deploy authority, or external-send
  authority;
- activate memory;
- inject hidden prompts into a running Pi session;
- edit, delete, disable, or remove the Ling Agent system teammate profile;
- override Ling Agent's built-in instructions, user-instruction layering, approval policy,
  or audit requirements;
- let every teammate speak by default;
- turn ordinary channel discussion into a multi-agent transcript.
- create `ChannelExecutionProposal`, tasks, runs, branches, or workflow steps from an
  ordinary answer.
- decide whether a proposal should auto-start; that belongs to Ling Agent Session.

## Relationship To Workflow Selector

Workflow/executable selectors and the ordinary-answer router are related helper patterns
but different internal modules.

| Concern | Workflow selector | Channel auto reply router |
| --- | --- | --- |
| Input | workflow graph, packets, step state | one channel message plus recent channel context |
| Output | selected workflow step, branch, handoff, proposal, or teammate evidence | ordinary answer or no answer evidence |
| Authority | unlock/start existing workflow step through orchestrator | create one ordinary `ai_reply` |
| Side effects | workflow state transition through state machines | channel message only |
| Default implementation | deterministic selector | deterministic channel rules |
| Future model use | model-assisted selector behind policy | model-assisted message route behind policy |

Do not reuse the workflow selector runtime directly for ordinary chat. Reuse only the
pattern: structured decision, validation, durable evidence, and safe fallback.

The channel-to-workflow entry is specified in
[Channel Conversation Continuity v2](channel-conversation-continuity-v2.md) and is owned
by [Ling Agent Session Control Plane](../agents/ling-agent-session.md). That layer decides whether
a message should become a clarification, an auto-started executable run, a confirmation
card, collaboration work, or an ordinary answer. This router handles only the ordinary
answer case.

## Terms

- `defaultTeammateId`: preferred specialist hint for assignment, workflow participation,
  and routing evidence. It is not the visible default speaker for ordinary root chat.
- `ling_agent`: protected built-in system teammate and visible ordinary responder. Its
  display name/avatar may be personalized, but route, message, workflow, approval, and
  evidence records keep the stable `ling_agent` id.
- `defaultProviderPresetId`: which provider/model preset should be used when the
  visible Ling Agent or selected explicit teammate does not have a provider preset.
- `autoReplyMode`: how a channel decides whether ordinary non-mention messages should
  trigger an AI reply.

Provider resolution stays separate from teammate routing:

```text
explicitly selected teammate providerPresetId, when the user mentioned a teammate
-> current explicit run provider, if applicable
-> channel.defaultProviderPresetId
-> workspace selected provider
-> first ready provider
```

## Channel Setting

Add a channel-level mode:

```ts
export type ChannelAutoReplyMode =
  | "mentions_only"
  | "default_teammate"
  | "auto_route";
```

Semantics:

| Mode | Behavior |
| --- | --- |
| `mentions_only` | Explicit mentions win. Otherwise ordinary root messages may still receive a visible Ling reply under Ling Agent Session. |
| `default_teammate` | Explicit mentions win. Otherwise ordinary root messages receive a visible Ling Agent reply; `channel.defaultTeammateId` is specialist evidence only. |
| `auto_route` | Explicit mentions win. Otherwise the router decides specialist context, but the visible ordinary reply author remains Ling Agent. |

Default must be `mentions_only` for existing channels and new channels unless the user
changes the setting.

These enum names are storage/API names, not product copy. The ordinary channel settings
UI should not expose this mode. If a developer diagnostic or evidence detail needs to
render the value, describe it through the Ling Agent model:

| Storage value | User-facing copy |
| --- | --- |
| `mentions_only` | Only when mentioned / handed to Ling only when @ |
| `default_teammate` | Preferred specialist context / Preferred professional teammate reference |
| `auto_route` | Ling Agent decides / Ling Agent automatic judgment |

Do not show "auto route", "selector", "router", "not auto-replied", "why no reply",
"direct workflow proposal", or "why this handling" as ordinary user-facing configuration
or message chrome. Those terms are allowed only in developer diagnostics and evidence
details.

Implementation priority:

- implement `auto_route` first because it is the desired channel behavior;
- keep `mentions_only` as the default and rollback-safe mode;
- keep `default_teammate` in the contract as a deterministic fallback mode, but do not
  block `auto_route` on a separate default-teammate-only release;
- gate `auto_route` until routing evidence, validation, and spam protection are in place.

## P0 Target: Auto Route First

P0 should implement the smallest safe `auto_route` path:

```text
channel autoReplyMode = auto_route
user sends ordinary channel question
-> deterministic suppression and candidate building
-> model-assisted route decision
-> Ling validates selected teammate/provider/policy
-> create one normal ai_reply
-> persist route decision evidence
```

The P0 target is not a free-form agent group chat. It is a message-level model-assisted
selector with one allowed side effect: creating a normal `ai_reply`.

P0 must treat `auto_route` as the first implementation target. `default_teammate` stays
in the contract because it is useful as deterministic fallback and future product mode,
but the implementation should not ship a default-teammate-only behavior and call that the
auto-routing milestone.

### P0 Compatibility Constraints

The current channel reply path can extract a hidden task proposal block and create a
`ChannelExecutionProposal`. That behavior is acceptable for explicit mention replies,
but not for auto-routed ordinary channel replies.

P0 should therefore add an explicit reply option such as:

```ts
type ChannelAiReplyProposalMode = "allow" | "disabled";
```

Rules:

- explicit AI mention keeps the existing proposal behavior unless a later design changes
  it;
- `auto_route` replies must pass `proposalMode: "disabled"`;
- `default_teammate` replies, if implemented in P0, should also default to
  `proposalMode: "disabled"` unless the user explicitly requested an actionable task;
- the AI reply system prompt for auto-routed replies must not ask the model to include
  the hidden `<ling_task_proposal>` block;
- the daemon must not create a `ChannelExecutionProposal` from an auto-routed reply body
  even if the model emits a proposal block anyway.

## Deterministic Default Teammate Mode

`default_teammate` is the deterministic subset of the router. It does not call a routing
model and does not choose the visible speaker. Ling Agent remains the visible ordinary
responder; `channel.defaultTeammateId` is retained as preferred specialist context.

Flow:

```text
channel autoReplyMode = default_teammate
user sends ordinary root channel question
-> deterministic suppression
-> validate a runnable Ling Agent provider path
-> include channel.defaultTeammateId as specialist evidence when valid
-> create one normal ai_reply from ling_agent
-> persist route decision evidence
```

Rules:

- explicit AI teammate mentions still win in every mode;
- no explicit mention plus `mentions_only` uses the same visible Ling reply contract as
  ordinary root channel messages;
- no explicit mention plus `default_teammate` creates a visible Ling Agent reply, not a
  specialist-authored reply;
- if no runnable provider is available for Ling Agent, show a visible blocked Ling reply;
- do not use reply-worthiness heuristics to suppress root local-user messages;
- suppress only AI/system messages, thread replies outside P0 scope, empty messages with
  no assets, and non-active channels;
- create at most one AI reply for the source message;
- use `proposalMode: "disabled"` unless the user explicitly mentioned a teammate and the
  existing explicit-reply path owns the behavior;
- do not create tasks, runs, workflow steps, channel branches, approvals, memory
  activation, or `ChannelExecutionProposal`.

Evidence:

```ts
{
  mode: "default_teammate",
  action: "reply" | "no_reply",
  selectedTeammateId: "ling_agent",
  createdBy: "deterministic",
  status: "accepted" | "suppressed" | "failed",
  reason: "Ling Agent answered a root channel message."
}
```

`default_teammate` does not need the `channels.autoRoute` feature gate because it does
not spend selector-model tokens. It should still be rollback-safe because the default
channel mode remains `mentions_only`, and changing the setting back immediately disables
ordinary-message replies.

### Trigger Rules

Always reply:

- the message explicitly mentions an AI teammate;
- the message has `requestAiReply: true` from an existing client path.

Run `auto_route` when all are true:

- message is authored by `local-user`;
- message kind is `message`;
- message intent is `discuss`;
- message has no explicit AI teammate mention;
- channel `autoReplyMode` is `auto_route`;
- channel has at least one active AI teammate candidate;
- message looks reply-worthy.

Never reply:

- message is authored by `ai-teammate` or `system`;
- message kind is `ai_reply`, `system`, or `task_link`;
- message is in a thread reply panel unless P0 explicitly supports thread replies;
- turn envelope has no text, attachments, links, file refs, or guidance payload;
- message is a short acknowledgement;
- message is a repeated greeting or repeated short prompt in the recent window;
- channel status is not `active`;
- no active teammate candidate remains after validation;
- provider preflight cannot resolve a runnable provider.

### Reply-Worthy Heuristic

P0 should run deterministic suppression before calling a model. The model should not be
called for obvious no-reply cases.

Reply-worthy:

- contains `?` or `？`;
- starts with common ask verbs such as `what`, `how`, `why`, `can`, `should`, `is`,
  `do`, `help`, `explain`, `define`, `summarize`;
- Chinese question markers such as `什么` (what), `怎么` (how), `为什么` (why), `是否` (whether),
  `能不能` (can or cannot), `可以吗` (is it possible), `是什么` (what is it), and `怎么做`
  (how to do it);
- message has attachments or links plus a question marker;
- message has attachments or links with no text and no executable intent; Ling should ask
  one concise "what should I do with this?" style question rather than no-op;
- message length is above a small threshold and is not a status fragment.

Legacy not-reply-worthy examples are no longer valid for root local-user messages:

- `ok`, `okay`, `k`, `yes`, `no`, `thanks`, `done`, `收到` (received), `好的` (okay), `嗯`
  (mm-hm), `好` (okay), `可以` (can do), `行` (all right), and `谢谢` (thanks) should
  receive a concise visible Ling reply;
- greetings shorter than a threshold, such as `hi`, `hello`, `你好` (hello), or `你好?` (hello?),
  when the same user has sent a similar greeting recently, should receive a concise visible Ling
  reply;
- messages that are only file paths, raw ids, or status fragments should receive a
  clarification or a concise visible Ling reply.

The goal is not perfect natural language understanding. It is to avoid silence for clear
questions while preventing noisy bot behavior.

### Candidate Builder

Candidate selection must be deterministic before the model sees options.

Inputs:

- Ling Agent as the visible coordinator candidate;
- active teammates in the channel;
- `channel.defaultTeammateId`;
- teammate role, display name, description, and skill summaries;
- provider readiness;
- channel allowed tools and approval profile summaries;
- recent channel activity only as bounded summary, not raw long context.

Candidate rules:

- explicit AI mention bypasses `auto_route` and chooses that teammate;
- disabled, paused, hidden, or non-member teammates are excluded;
- teammates without a runnable provider are excluded;
- Ling Agent is included and marked as the preferred visible coordinator when runnable;
- the default teammate is included as specialist evidence when valid;
- no more than a small bounded candidate set should be sent to the model;
- if the selector fails, returns `no_reply`, or has low confidence, the router falls back
  to the Ling Agent visible reply path.

### Model Route Prompt

The model call must be narrow and JSON-only. It should not receive tool authority,
approval authority, or full run logs.

Prompt ingredients:

```text
System:
You are Ling's channel message router. Decide whether one AI teammate should reply to
the latest user channel message. Return strict JSON only. You cannot create tasks,
start workflows, grant permissions, or ask multiple teammates to speak.

Context:
- channel name and brief
- latest user message
- concise recent-message summary
- candidates with id, label, role, description, skill summary, provider readiness
- policy notes and suppression rules

Return:
ChannelAutoRouteModelOutput JSON
```

Output schema:

```ts
interface ChannelAutoRouteModelOutput {
  readonly action: "reply" | "no_reply";
  readonly teammateId?: string;
  readonly confidence: number;
  readonly reason: string;
  readonly alternativesConsidered: readonly ChannelMessageRouteAlternative[];
}
```

Required behavior:

- choose `reply` for root local-user acknowledgements, repeated greetings, punctuation
  fragments, and ambiguous status fragments; keep the reply concise;
- choose `no_reply` only for inputs that are not eligible user turns;
- choose exactly one teammate when replying;
- explain the reason in one short sentence;
- include alternatives considered without chain-of-thought;
- never include hidden prompts, raw reasoning, or permission claims.

### Validation

Ling validates the model output before creating an AI reply:

- JSON must parse and match schema;
- `action=reply` requires a valid `teammateId`;
- model-selected teammate must be in the candidate set;
- model-selected teammate must still be active in the channel when it is a specialist;
- Ling Agent provider resolution must still pass preflight before creating the visible
  ordinary reply;
- confidence below threshold becomes `no_reply`;
- invalid output becomes `no_reply` by default;
- fallback goes to Ling Agent, not to the channel default teammate;
- model output cannot create tasks, workflows, approvals, tools, credentials, external
  sends, or memory authority.

### Loop And Spam Protection

P0 needs simple guardrails:

- do not auto-reply to AI-authored messages;
- at most one auto reply per source message;
- idempotency key should include `sourceMessage.id` and visible author id;
- if a pending or ready AI reply already exists for the source message, do not create a
  second one;
- repeated short greetings and acknowledgements should receive concise Ling replies
  rather than silent suppression;
- do not auto-reply when Ling Agent has an active pending reply in the same
  channel if runtime semaphore budget is exhausted.

## P0 Evidence Requirement

Because `auto_route` is implemented first, routing evidence is part of P0 rather than a
later polish slice.

Add durable route decisions:

```ts
export type ChannelMessageRouteDecisionStatus =
  | "accepted"
  | "suppressed"
  | "failed";

export type ChannelMessageRouteDecisionCreatedBy =
  | "explicit_mention"
  | "deterministic"
  | "model";

export interface ChannelMessageRouteDecision {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly workspaceId: string;
  readonly channelId: string;
  readonly sourceMessageId: string;
  readonly mode: ChannelAutoReplyMode;
  readonly action: "reply" | "no_reply";
  readonly selectedTeammateId?: string;
  readonly selectedProviderPresetId?: string;
  readonly confidence?: number;
  readonly reason: string;
  readonly alternativesConsidered: readonly ChannelMessageRouteAlternative[];
  readonly status: ChannelMessageRouteDecisionStatus;
  readonly createdBy: ChannelMessageRouteDecisionCreatedBy;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ChannelMessageRouteAlternative {
  readonly teammateId?: string;
  readonly label: string;
  readonly score?: number;
  readonly reason: string;
}
```

Developer route explanation should stay in evidence details, not in the ordinary feed:

```text
Ling Agent · preferred specialist: Product Strategy
```

For `auto_route`, show a compact provenance label:

```text
Ling Agent · specialist evidence: QA
```

For suppressed or failed source messages, keep the default feed clean. Evidence details
may expose a diagnostic entry point only when the user opens debugging context:

```text
Route evidence available
```

Clicking the entry point may open a small popover anchored to the source message. Do not
send route explanations into the default timeline and do not put ordinary route
explanations in the right drawer. The explanation should translate durable route decision
fields into user-readable copy:

- `accepted`: Ling Agent created a visible ordinary reply; specialist selection, if any,
  is evidence only.
- `suppressed`: Ling decided the message looked like an acknowledgement, note, repeat, or
  otherwise not a request for an AI reply.
- `failed`: Ling could not safely create an auto reply, for example because no runnable
  teammate/provider exists or selector output failed validation.

Keep `confidence`, `alternativesConsidered`, raw selector JSON, prompts, and scoring
payloads as backend/debug evidence only. They are useful for tests and diagnostics, but
they are not ordinary channel UI copy.

`auto_route` should remain feature-flagged until route decisions and suppression behavior
are proven in E2E and daemon tests.

## Data Contract

P0 foundation contract:

```ts
interface Channel {
  readonly autoReplyMode?: ChannelAutoReplyMode;
}

interface CreateChannelInput {
  readonly autoReplyMode?: ChannelAutoReplyMode;
}

interface UpdateChannelInput {
  readonly autoReplyMode?: ChannelAutoReplyMode | null;
}
```

Storage:

```text
channels.auto_reply_mode TEXT NOT NULL DEFAULT 'mentions_only'
```

P0 route decision contract:

```text
channel_message_route_decisions
```

Use a separate table rather than overloading `ChannelMessage` because suppressed
decisions have no AI reply message.

Minimum table shape:

```text
id TEXT PRIMARY KEY
workspace_id TEXT NOT NULL
channel_id TEXT NOT NULL
source_message_id TEXT NOT NULL
reply_message_id TEXT
mode TEXT NOT NULL
action TEXT NOT NULL
selected_teammate_id TEXT
selected_provider_preset_id TEXT
confidence REAL
reason TEXT NOT NULL
alternatives_json TEXT NOT NULL
status TEXT NOT NULL
created_by TEXT NOT NULL
error_message TEXT
created_at TEXT NOT NULL
updated_at TEXT NOT NULL
```

Indexes:

```text
idx_channel_message_route_decisions_source(source_message_id, created_at)
idx_channel_message_route_decisions_channel(channel_id, created_at)
```

Core store API should add:

```ts
createChannelMessageRouteDecision(input, now)
updateChannelMessageRouteDecision(id, input, now)
listChannelMessageRouteDecisions(options)
getChannelMessageRouteDecision(id)
```

`reply_message_id` is optional because suppressed and failed decisions have no reply. If
the AI reply is created after the decision, update the decision once the pending reply
message exists.

## API Contract

Channel create/update:

```text
POST /channels?cwd=...
PATCH /channels/:channelId?cwd=...
```

Accept `autoReplyMode`.

Channel Turn create:

```text
POST /channels/:channelId/turns?cwd=...
POST /channels/:channelId/turns/stream?cwd=...
```

The Turn request uses the explicit `ChannelConversationSurface` union. It has no
top-level `threadId` compatibility alias. `requestAiReply` remains a responder hint; the
daemon still runs Continuity v2 intent selection before ordinary reply routing.

P0 evidence route:

```text
GET /channels/:channelId/message-route-decisions?cwd=...&sourceMessageId=...
```

or include decision refs in an existing channel message evidence endpoint if that exists
when implementation starts.

## Feature Gate Contract

`auto_route` needs a real gate because it can spend model tokens and create replies
without an explicit mention.

Daemon config should add:

```ts
interface ChannelFeatureConfig {
  readonly autoRoute?: boolean;
}

interface DaemonConfig {
  readonly channels?: ChannelFeatureConfig;
}
```

Resolved default:

```text
channels.autoRoute = false
```

Behavior:

- when disabled, channel create/update should reject or normalize `autoReplyMode:
  "auto_route"` to avoid persisted settings that appear enabled but never run;
- the Web settings surface should hide `auto_route` or show it disabled when daemon
  capabilities say the feature is unavailable;
- test config and local dogfood config may enable it explicitly;
- `mentions_only` behavior must be identical whether the feature flag is enabled or
  disabled.

The daemon health response exposes `features.channels.autoRoute`. Web must use that
runtime capability instead of a build-time-only Vite flag so local dogfood can enable
`auto_route` by restarting the daemon with `LING_STACK_CHANNEL_AUTO_ROUTE=1`.

## Current Code Entry Points

Current implementation facts to preserve:

- Web root composer currently sets `requestAiReply` from explicit AI teammate mentions in
  `apps/web/src/features/workspace/WorkspaceClientView.tsx`.
- Web thread replies use the same mention-derived `requestAiReply`; P0 should keep thread
  replies out of auto-routing unless explicitly included.
- The daemon creates a local-user `ChannelMessage` first in
  `packages/daemon/src/features/channels/messages.ts`, then calls `createAiReply` only
  when `requestAiReply` is true.
- `createAiChannelReply` in `packages/daemon/src/features/channels/ai-replies.ts` already
  resolves teammate/provider and starts a `channel_ai_reply` work unit.
- `createAiChannelReply` also currently asks for and extracts hidden task proposals; this
  must become opt-in for auto-routed replies as described above.
- Channel create/update parsing lives in
  `packages/daemon/src/features/channels/schemas.ts`.
- Channel storage mapping lives in `packages/core/src/storage/sqlite-run-store.ts`; adding
  `auto_reply_mode` must update insert, update, select, mapping, and migrations together.
- Web form defaults and payload shaping live in `apps/web/src/lib/channels.ts` and
  `apps/web/src/api/channel-payloads.ts`.
- Web contract types are re-exported from `apps/web/src/types.ts`, so the source of truth
  remains `packages/contracts/src/channels.ts`.

The first implementation should add a new channel router module instead of pushing route
logic into the React composer. The Web should continue to send `requestAiReply` only for
explicit mentions; the daemon derives `auto_route` after persisting the user message.

## Daemon Design

Add a narrow module:

```text
packages/daemon/src/features/channels/channel-message-router.ts
```

Suggested API:

```ts
export interface ChannelMessageRouteInput {
  readonly store: RunStore;
  readonly channel: Channel;
  readonly sourceMessage: ChannelMessage;
  readonly runnerRegistry: RunnerRegistry;
  readonly secretResolver: SecretResolver;
  readonly config: ResolvedDaemonConfig;
  readonly requestedProviderPresetId?: string;
  readonly requestedTeammateId?: string;
}

export type ChannelMessageRouteResult =
  | {
      readonly action: "no_reply";
      readonly reason: string;
      readonly confidence?: number;
      readonly alternativesConsidered: readonly ChannelMessageRouteAlternative[];
      readonly createdBy: "deterministic" | "model";
    }
  | {
      readonly action: "reply";
      readonly teammateId: string;
      readonly providerPresetId?: string;
      readonly reason: string;
      readonly confidence: number;
      readonly alternativesConsidered: readonly ChannelMessageRouteAlternative[];
      readonly createdBy: "explicit_mention" | "deterministic" | "model";
    };
```

Legacy pre-session flow, no longer valid as the product contract:

```text
create local-user message
-> if explicit requestAiReply, route as explicit mention and call createAiReply(proposalMode=allow)
-> else routeChannelMessageReply(...)
-> if route.action == reply, call createAiReply(proposalMode=disabled)
-> return { message, aiReply? }
```

Current coordinator contract:

```text
create local-user message
-> build LingAgentTurnEnvelope
-> Ling Agent Coordinator resolves active-session state and target
-> executable/collaboration/approval/clarification paths run first
-> if and only if coordinator returns answer:
   -> routeChannelMessageReply(...)
   -> createAiReply(proposalMode=disabled unless explicit answer needs proposal extraction)
-> return { message, aiReply?, proposal?, autoStartedWorkflow?, intervention? }
```

Provider resolution should stay in or near the existing reply path. The router chooses a
teammate; the reply path chooses the runnable provider from teammate/channel/workspace
policy.

Router model calls:

- should not call workflow selector code;
- should not create a task/run/workflow work unit for the route decision itself;
- may reuse the registered runner adapter with `tools: []` and a router-only prompt if
  that is the smallest current integration path;
- must persist route evidence before returning, whether the model accepts, suppresses, or
  fails;
- must bound prompt context to the latest source message, compact recent message summary,
  channel brief, and candidate summaries.

The reply work unit remains `channel_ai_reply`. The router decision is evidence, not a
runtime execution unit, unless a later observability design introduces a dedicated
`channel_auto_route_decision` work unit kind.

## Web Design

Channel Settings should not show auto-route or default-teammate mode controls in the
ordinary product UI. Developer diagnostics may still expose storage values:

```text
mentions_only
default_teammate
auto_route
```

Diagnostic labels:

- `mentions_only`: explicit mentions remain specialist-visible; root turns still enter
  Ling Agent.
- `default_teammate`: root turns produce Ling Agent replies with preferred specialist
  evidence.
- `auto_route`: Ling Agent uses model-assisted specialist context, but remains the
  visible ordinary responder.

UX rules:

- if `default_teammate` is selected with no default teammate, show an inline blocker;
- if `auto_route` is feature-disabled, show it as unavailable or hidden;
- do not add a composer mode switch;
- do not add visible instructional text to the main channel feed;
- route explanation is message-level and lightweight, not a right-drawer drilldown;
- do not expose confidence numbers, raw selector JSON, or candidate scoring in ordinary
  channel UI.

## Implementation Slices

P0 implementation shipped in this order:

1. Contract/storage for `autoReplyMode` and route decisions.
2. Deterministic router and evidence persistence with no model call.
3. Proposal-disabled AI reply path and idempotency guard.
4. Model-assisted route call behind `channels.autoRoute`.
5. Web settings and mock daemon support.
6. E2E and daemon tests.

The composer remains mention-driven. Ordinary-message routing is daemon-side policy after
message persistence, which keeps rollback simple and keeps explicit mention behavior
separate from auto-routing behavior.

### P0-A Contract And Storage

Files:

- `packages/core/src/workspace-types.ts`
- `packages/core/src/run-types.ts`
- `packages/contracts/src/channels.ts`
- `packages/core/src/storage/sqlite-run-store.ts`
- `packages/daemon/src/features/channels/schemas.ts`
- `packages/api-client/src/client.ts`

Implemented:

- add `ChannelAutoReplyMode`;
- add `autoReplyMode` to channel types;
- add SQLite column and migration defaulting to `mentions_only`;
- parse create/update payloads;
- return `autoReplyMode` in channel responses.
- add route decision types and store method contracts, even if the evidence API is wired
  in P0-C.

Validation:

- create/update rejects unknown modes;
- existing channels read as `mentions_only`;
- clearing mode returns to `mentions_only`.

### P0-B Deterministic Router

Files:

- `packages/daemon/src/features/channels/channel-message-router.ts`
- `packages/daemon/src/features/channels/messages.ts`
- `packages/daemon/src/features/channels/ai-replies.ts` if idempotency needs tightening
- daemon route/store tests under the existing daemon/core test pattern

Implemented:

- keep explicit mentions behavior unchanged;
- do not suppress root local-user messages before model calls merely because they are
  short, confirmatory, or repeated greetings;
- build and validate teammate candidates for `auto_route`;
- route non-mention questions to `defaultTeammateId` when mode is `default_teammate`,
  if that mode is included in the same slice;
- suppress AI/system messages and invalid teammates only; root local-user messages still
  need a visible Ling outcome;
- avoid duplicate replies for the same source message.
- return a route result without calling the model while P0-C evidence storage is being
  wired; this makes the deterministic layer independently testable.

Validation:

- explicit mention still replies;
- ordinary root user message replies in `mentions_only`;
- ordinary question enters auto-route only in `auto_route`;
- ordinary question replies through `default_teammate` only when that mode is enabled;
- short acknowledgement creates a concise visible Ling reply;
- repeated greeting creates a concise visible Ling reply;
- AI reply message does not trigger another reply.

### P0-C Route Decision Store

Files:

- `packages/core/src/workspace-types.ts`
- `packages/core/src/run-types.ts`
- `packages/contracts/src/channels.ts`
- `packages/core/src/storage/sqlite-run-store.ts`
- `packages/daemon/src/features/channels/channel-message-router.ts`
- `packages/daemon/src/features/channels/routes.ts` or a dedicated evidence route module
- `packages/daemon/src/server/router.ts`
- `packages/api-client/src/client.ts` if the Web consumes the evidence route in P0

Implemented:

- add `channel_message_route_decisions`;
- persist explicit mention, deterministic suppression, deterministic route, model route,
  model suppression, and failure decisions;
- include selected teammate, selected provider, confidence, reason, and alternatives;
- keep raw model payload out of the main feed.

Validation:

- a suppressed message still has inspectable decision evidence;
- an accepted route links to the source message and selected AI reply;
- invalid model output is recorded as failed or suppressed.

### P0-D Model-Assisted Auto Route

Files:

- `packages/daemon/src/config.ts`
- `packages/daemon/src/context.ts` only if route dependencies need a new context shape
- `packages/daemon/src/features/channels/channel-message-router.ts`
- `packages/daemon/src/features/channels/messages.ts`
- `packages/daemon/src/features/channels/ai-replies.ts`

Implemented:

- feature-flag `auto_route`;
- add `proposalMode` or equivalent to `createAiChannelReply` and disable proposal
  extraction for auto-routed replies;
- build bounded prompt context from the source message, recent summary, channel brief,
  teammate candidates, and policy notes;
- request strict JSON output;
- validate structured output;
- create one AI reply only after validation;
- fall back to a visible Ling Agent reply or visible blocked Ling reply on invalid output
  instead of silently ending a root user turn.

Validation:

- model-selected specialist context creates one Ling Agent AI reply;
- `no_reply` model output falls back to an ordinary visible Ling reply;
- invalid JSON falls back to an ordinary visible Ling reply and records evidence;
- low confidence falls back to an ordinary visible Ling reply;
- unknown teammate falls back to an ordinary visible Ling reply;
- no runnable Ling Agent provider creates a visible blocked Ling reply.
- auto-routed reply body containing a proposal block does not create a
  `ChannelExecutionProposal`.

### P0-E Web Settings

Files:

- `apps/web/src/features/workspace/WorkspaceClientView.tsx`
- `apps/web/src/types.ts`
- `apps/web/src/lib/channels.ts`
- `apps/web/src/api/channel-payloads.ts`
- `apps/web/src/i18n.tsx`
- API/client channel form helpers as needed
- `apps/web/e2e/support/mock-daemon.ts`

Implemented:

- add `autoReplyMode` to channel form state;
- render setting in right drawer channel settings;
- allow `auto_route` when feature flag is enabled;
- keep default `mentions_only`;
- show route mode as channel-level behavior, not composer mode.

Validation:

- changing mode persists after refresh;
- `auto_route` unavailable state is clear when feature-disabled;
- composer behavior remains unchanged for explicit mentions.

### P0-F E2E

Add coverage around the screenshot scenario:

- channel with default teammate and `mentions_only`: ordinary root user message creates
  a visible Ling reply;
- channel with multiple active teammates and `auto_route`: ordinary question creates one
  AI reply from Ling Agent and records the model-selected specialist as evidence;
- model `no_reply` creates a fallback visible Ling reply;
- invalid model output creates a fallback visible Ling reply and records evidence;
- repeated `hello?` creates a concise visible Ling reply;
- explicit `@teammate` still replies in every mode.
- auto-routed reply does not create a channel execution proposal, task, run, workflow step,
  or channel branch.

### P1 Default Teammate Mode Polish

The `default_teammate` design is defined above as a deterministic router mode. It may be
implemented with P0 if cheap, but it is not the first product target. If deferred, keep
the remaining work as a follow-up:

- ordinary root user message replies in both `default_teammate` and legacy
  `mentions_only`;
- show a blocker when `default_teammate` has no default teammate;
- changing mode persists after refresh;
- channel with default teammate and `default_teammate`: ordinary question creates one AI
  reply from Ling Agent;

### P2 Message-Level Route Explanation And Local Auto Route Validation

Implemented behavior:

- expose a compact route explanation entry from the source message or AI reply footer;
- keep ordinary route labels out of the default feed; evidence drawers may show storage
  mode and route reason for debugging;
- open a small anchored popover for the human-readable reason when the user asks why;
- do not use the right drawer for ordinary route explanation;
- do not display selector confidence numbers or raw JSON in ordinary UI;
- while a just-sent user message is still waiting for the daemon route/reply response,
  Web may show a local-only conversation preview with a compact `Thinking...` status;
  this preview must be replaced by the daemon message, pending AI reply, or route
  explanation once the request resolves and must not be persisted as route evidence;
- validate the local product flow with `LING_STACK_CHANNEL_AUTO_ROUTE=1`: setting becomes
  selectable, a normal message reaches the selector, one teammate replies, and failure
  cases explain themselves at the message level.

Regression coverage should stay pragmatic. Do not build a separate tuning product or
sample dashboard in this slice. When a real message is misclassified, add the minimal
daemon regression test that preserves the corrected boundary.

## Suggested Verification

P0:

```bash
git diff --check
corepack pnpm --filter @ling-stack/contracts build
corepack pnpm --filter @ling-stack/core test
corepack pnpm --filter @ling-stack/daemon build
corepack pnpm --filter @ling-stack/web typecheck
corepack pnpm --filter @ling-stack/web exec playwright test e2e/runtime.spec.ts --grep "auto reply"
```

P0 should add daemon route/store tests for route decisions and model-output validation.

## Open Questions

- Should `default_teammate` reply to topic replies in the first slice, or only root
  channel messages?
- Should repeated greetings receive a deterministic canned Ling reply or always call the
  provider?
- Should `auto_route` keep the channel default teammate as specialist evidence when model
  output is invalid, or should it always fail closed?
- Should route decisions be attached to message drilldown or conversation work-cell
  evidence first?
