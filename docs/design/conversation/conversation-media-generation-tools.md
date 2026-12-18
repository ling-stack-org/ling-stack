# Conversation Media Generation Tools

Status: active product and architecture contract
Date: 2026-08-13
Owner: Runner tools, media generation routing, Media Job projection, and conversation surfaces

Related docs:

- [Implementation Plan](plans/conversation-media-generation-tools-implementation-plan.md)
- [Conversation Surface Contract](conversation-surface-contract.md)
- [Provider Generation Runtime Resolver](../providers/provider-generation-runtime.md)
- [Model Workbench](../clients/ui/modules/09-Model-Workbench.md)
- [Media Jobs And Production](../clients/ui/modules/12-media-production.md)

## Problem

Ling can already use Provider Preset or ComfyUI Workflow on the media tasks and media production pages.
Images and videos are generated, but there are no controlled native generation tools for normal conversations, channels, and private chats with teammates. The chat model can only
"Generate a picture for me" is interpreted as a text request, or incorrectly suggests that users open the media page themselves.

This capability cannot rely on fixed keywords, nor can it expose vendor addresses, keys, or raw configurations to the chat model.
When there are multiple image or video targets in the workspace, uninterpretable rules such as "earliest configured model" cannot be used.

## Goals

- Users can express generated intentions in natural language and are not required to speak fixed commands or "call the media model."
- The chat model is semantically called via the native `image_generate` and `video_generate` facilities.
- Pictures and videos have default workspace generation targets respectively.
- Provider Preset and ComfyUI Workflow can both be build targets.
- Regular conversations, channels, and private chats with teammates share the same tools, routing, background tasks, and result projections.
- Long tasks run in the background; the session first displays the stable task status, and then displays the real artifact after success.
- Paid task creation is idempotent, and replay tool events must not be submitted to the supplier repeatedly.

## Non-goals

- Does not add keyword matching, regular intent recognition, or independent LLM classifiers.
- Do not let the chat model read the API Key, Base URL, Provider raw health, or ComfyUI graph.
- Don't give chat models the freedom to pick vendors that haven't been configured, checked, and enabled by users.
- No new media tasks, approvals or product business sheets will be added.
- Media artifacts are not copied into Run artifacts.
- Image editing, timeline editing, splicing, subtitles, dubbing or video post-processing are not supported in this round.
- The scene approval and batch running semantics of Media Production are not changed.
- Do not inject paid generators into Observers, summaries, audits, or other non-user-visible runs.
- The mobile terminal is not considered as the scope of acceptance in this round.

## Vocabulary

| Term | Meaning |
| --- | --- |
| Generation target | User-recognizable, runnable image or video backend |
| Target reference | A stable reference saved in the workspace settings; Provider points to Preset, Workflow points to Definition |
| Resolved target | `MediaExecutionSource` locked and displayed snapshot after a tool call |
| Conversation media | Build tasks initiated by the parent Run, executed by the MediaJob and projected back into the session |
| Explicit target | A target name or id explicitly specified by the user in the current message and written by the model as a tool parameter |

## First-party Runner Tools

Runner only registers two first-party tools:

```text
image_generate({ prompt, target?, aspectRatio?, count? })
video_generate({ prompt, target?, aspectRatio?, durationSeconds? })
```

rule:

1. The tool description lists the target display names and supported capabilities that are actually available for the current run.
2. The model decides whether to call based on the user's natural language and tool description, without using the Ling side keyword table.
3. `target` is optional for the current calling preference, is not a Provider configuration, and cannot carry a URL or key.
4. When the user explicitly speaks a target, the model should pass in the closest unique target name or stable id unchanged.
5. When the user does not specify a target, the model omits `target`, and the daemon makes authoritative routing decisions.
6. The tool results only return the task id, production status, target display name and retryable prompt, and do not return the raw Provider response.
7. The completion of the tool means that the MediaJob has been persisted and executed in the background without waiting for the end of long video generation.

The target capability description and runtime verification use the same authoritative list: not declaring the ratio/duration/count capability means that the parameter is not supported.
Declaring a capability without limited options accepts the target's own free values, while declaring limited options only uses the listed values. The proportion required by users,
Duration or quantity cannot be silently ignored by Provider/Workflow; if the goal cannot be fulfilled, `generation_input_invalid` is returned and no task is created.

`image_generate` and `video_generate` are daemon-handled first-party tools that do not enter MCP and are not reused.
File write approval. Waiting, approval, rejection and expiration of existing executors when MediaJob has declared `approvalGate: media_cost`
The semantics continue to take effect; no fee approval policies will be added, removed, or automatically enabled for sessions or media production portals in this round.

## Conditional Registration

The Run registration corresponding tool will be visible to the user only if all the following conditions are met:

- RunRequest is clearly created by `local-user`, and this time the WorkUnit owner is `conversation_run`,
  `channel_ai_reply` or `teammate_direct_reply`; tools cannot be obtained just because a user turn is reused;
- There is at least one runnable target of the corresponding type in the workspace;
- Currently Runner supports Ling first-party extension tools;
- The run is not an Observer, summary, background learning, automated audit, or system maintenance run.

Do not register when there is no executable picture target `image_generate`; do not register when there is no executable video target
`video_generate`. Failure is closed when capabilities are unknown, without presenting the model with a tool that is bound to fail.

## Generation Target Model

Workspace settings save two default values that do not affect each other:

```ts
interface WorkspaceMediaGenerationDefaults {
  readonly image?: MediaGenerationTargetRef;
  readonly video?: MediaGenerationTargetRef;
}

type MediaGenerationTargetRef =
  | { readonly kind: "provider"; readonly providerPresetId: string }
  | { readonly kind: "workflow"; readonly workflowDefinitionId: string };
```

- Provider references Preset because Preset is a stable user configuration object in the model workbench.
- Workflow refers to Definition, not Version; each run parses and locks the current active version, history
  MediaJob continues to save immutable `workflowVersionId`.
- Default references must be checked before deleting, deactivating, or archiving a target. Stale references are not silently migrated to other targets.
- When adding a new client or switching the default, the daemon must verify that the target exists, the type matches, and is currently executable; the client cannot directly write
  Any Provider/Workflow id. By default, the original reference is allowed to remain when it expires, so that users can repair or clear it one by one.
- Pictures and videos can point to different targets by default; a target that supports both types of capabilities can also become two defaults at the same time.
- Changing the default only affects subsequent tool calls without explicitly specifying a target, and does not rewrite existing MediaJobs.

## Runnable Target Inventory

The daemon builds a unique authoritative manifest:

### Provider target

- Preset is enabled;
- The declaration corresponds to the generation capability;
- `Provider Generation Runtime Resolver` returns `canRun=true`;
- The most recent model check passed; targets that were not checked or that failed the most recent check can still be used to repair presentations, but cannot be registered as session generation tools;
- The user-visible name of the Provider/Model is uniquely resolvable.

### Workflow target

- Definition status is `ready`, and `currentVersionId` exists;
- The current Version verification passed;
- The corresponding Connection is enabled and the status is `ready`;
- Version output rules contain at least the target type;
- Required inputs must have a default value except prompt, or this tool parameter can provide this semantic value.

The target list contains the stable id, display name, source type, supported operations and limited input metadata, but does not include the connection address,
Key, graph, checksum or raw health.

## Target Resolution Ladder

Each tool call is parsed strictly in the following order:

1. **The current message is explicitly specified.** `target` must uniquely match a currently runnable target with matching capabilities.
2. **Workspace type default.** Use the image or video corresponding default value when there is no explicit target.
3. **Only runnable target.** Used directly when there is no default and only one runnable target.
4. **Requires user selection.** When there is no default and there are multiple targets, the tool returns the structured
   `target_selection_required`, the model asks the user for the target display name.
5. **There are no runnable targets.** Returns `generation_target_unavailable` and the production fix path.

Creation time, list order, Provider id lexicographic order, or chat model guessing may not be used to break ties.

Explicitly specifying only overrides the current tool invocation and does not change the workspace default. If the specified name is ambiguous, the target is disabled, the check fails, or the capabilities do not match,
The current call fails with a reason; you must not silently switch to the default or another model.

## Tool Call And Media Job Lifecycle

```mermaid
sequenceDiagram
  participant U as User
  participant C as Chat model
  participant R as Runner tool
  participant D as Daemon router
  participant M as Media executor
  participant V as Conversation view

  U->>C: Natural-language generation request
  C->>R: image_generate/video_generate
  R->>D: runId + toolCallId + safe arguments
  D->>D: Resolve target and check idempotency
  D->>M: Persist MediaJob and child WorkUnit
  D-->>R: Accepted job snapshot
  D-->>V: Projection invalidation/event
  M->>M: Submit, poll, recover, collect artifact
  M-->>V: Status/artifact projection updates
```

- The idempotent key is `media_tool:${runId}:${toolCallId}`.
- When replaying the same idempotent key, the existing MediaJob will be returned and a second paid task will not be created.
- Concurrent dispatch of the same MediaJob within the same daemon must reuse an in-flight execution promise; background timer,
  Manual running and repeated callbacks cannot cross the submit boundary at the same time. Cross-process is still guaranteed by the workspace runtime authority to have only one daemon.
- After Provider accepts a paid task, poll/recovery is always bound to the original target; retry across models is not allowed.
- The tool calls the created MediaJob immediately into the existing background executor.
- The parent Run can complete the text reply while the media task is still running; the MediaJob life cycle resumes independently.
- Stopping the parent Run only cancels tool calls that have not yet been created. MediaJobs that have been accepted by the vendor use existing media cancellation capabilities,
  Can't pretend to be cancelled.
- Restarting the daemon will only automatically restore MediaJobs with status `queued` or `running`. `failed`, `cancelled` and
  `succeeded` The task must not be restored and resurrected by the background; only the user explicitly executes the existing "retry task" action, and the task has no external
  Operation handle, and the existing executor recovery/cancellation boundary allows, the final task can be requeued. With external handle
  The final task can only close the original operation and cannot resubmit. After an external operation has been accepted, its handle must be
  durable Idempotent credentials are preserved and polling is stopped; handles must not be removed to clean up runtime bindings, causing subsequent explicit retries to be resubmitted.
  At this time, the existing `POST /media-jobs/:id/run` is called repeatedly to return the persistence failure snapshot with HTTP 200, which is compatible with the original media production client.
  However, new attempts, poll resumes, or provider calls cannot be made again.
- The child WorkUnit that was started before restarting must mark the old attempt as `lost` when restoring, and then pass the existing
  `stale -> retry -> queued` transformation reuses the same WorkUnit and creates a new attempt. Whether the task is submitted before or
  Provider/Workflow must not create a second child WorkUnit after it has returned a resumable handle and is interrupted; persisted external
  The operation handle must rebind the new attempt and continue polling.

## Durable Ownership And Projection

Persistent ownership remains single:

- `RunSession` is the parent run of user-visible session replies;
- `MediaJob` is the authoritative owner of the build task and its artifacts;
- `media_job` WorkUnit also saves `linkedRunId`, `linkedMessageId` and
  `linkedMediaJobId`, expresses the parent-child relationship;
- `RunArtifact.mediaJobId` maintains the original ownership and does not write additional `runId`;
- The Conversation API builds a shared read-only projection from these authoritative records.

```ts
interface ConversationGeneratedMedia {
  readonly mediaJobId: string;
  readonly runId: string;
  readonly messageId?: string;
  readonly operation: "image_generate" | "video_generate";
  readonly target: {
    readonly kind: "provider" | "workflow";
    readonly id: string;
    readonly displayName: string;
  };
  readonly prompt: string;
  readonly status: MediaJobStatus;
  readonly artifacts: readonly RunArtifact[];
  readonly failureCode?:
    | "generation_target_unavailable"
    | "generation_configuration_required"
    | "generation_content_policy_blocked"
    | "generation_authorization_required"
    | "generation_timed_out"
    | "generation_result_unavailable"
    | "generation_failed";
  readonly createdAt: string;
  readonly updatedAt: string;
}
```

The API does not rely on the web to guess correlations based on running events. The normal conversation, channel and private chat adapter only attaches the shared projection to the corresponding
assistant turn/message, does not query and assemble MediaJob separately.

Session projection only generates `failureCode` based on the child WorkUnit's stable error code. Provider/ComfyUI raw error, URL,
HTTP responses, node information, and graph are retained only in the controlled media task diagnostic side and may not be copied directly into session `errorMessage`.
Product copy must accurately differentiate between target not configured, credential failure, content policy denial, timeout, and "upstream responded but did not return target media data."
The latter uses `generation_result_unavailable` and must not fall back to `generation_configuration_required`. Conversation can show the progress of
Desensitized, executable upstream failure category and next step, but must not display the raw response body, request id, key, or Provider URL.
After the child WorkUnit is taken over by the executor, it must enter the succeeded, failed or canceled final state synchronously with the MediaJob. It cannot be in
Continues to show running when the MediaJob has been terminated.
The generic RuntimeSupervisor must not determine success or failure for a media child WorkUnit based on the final state of the parent Run. Parent Run completion only means
This round of dialogue ends; the MediaJob and its child WorkUnit must continue to be closed independently by the media execution state machine.

## Background Events

Control Plane uses the existing domain and does not add a new `media` domain:

- Child WorkUnit creation and state changes continue to be issued `work_units`;
- Media artifact creation continues publishing `artifacts`;
- MediaJob status changes additionally publish product events to the existing `work_units` owner projection. The event data only contains id, status and association id;
- Web uses `linkedRunId` or the current thread owner to determine whether to refresh the session projection. The same Control Plane for AppShell
  Subscription also invalidates the current normal conversation, current channel message page, and current teammate private chat snapshot; no independent SSE or polling can be added to the media block.

Background events are only used for invalidation and timely refresh; the Conversation API is still the authoritative snapshot after reconnection, refresh and application restart.

## Conversation Surface Contract

Three sessions use one `ConversationGeneratedMediaBlock`:

- Queued and generated image tasks display square lattice placeholders. The bottom status bar displays the task status, target name, and share `Spinner`.
  When the system's Reduce Motion option is turned on, the dot matrix remains stationary.
- Queued and building video tasks and media tasks awaiting confirmation use a compact status bar that displays the task status, target name, and share `Spinner`.
  The original polling information remains at the media execution layer.
- The preview of succeeded is aligned with the left edge of the assistant text. A single picture displays a picture preview, and the video uses a preview with built-in playback control.
  When the same picture task returns multiple pictures, they will be displayed as a playable frame sequence in the output order saved by the task. The topic title is taken from the task's build request,
  The cover takes the first frame, and the thumbnail and frame count correspond to the actual number of pictures. Playback starts looping from the first frame and stops returning to the first frame.
  Thumbnails and progress bars support frame-by-frame positioning. Open and download act on the current preview, on media hover or when the action gets keyboard focus
  Displayed in the upper right corner of the preview.
- Only `image` or `video` artifacts matching operation enter the media preview; logs, JSON, and other ancillary artifacts
  Remain in media assignment details and may not be disguised as pictures;
- failed/cancelled: Persistent display of localized reasons and executable repair paths based on limited `failureCode`;
- Multiple tool calls are attached to the same assistant turn in the order of creation;
- The cards, layout, loading and error status of ordinary conversations, channels and private messages are exactly the same;
- The channel only retains the existing speaker/mention differences and does not add a separate media generation UI;
- Results updates must not insert a fake assistant text message or expose the model's thought process.

### Conversation playback and table actions

Use the shared message surface for ordinary, channel and private replies. Audio
attachments and exported WAV, MP3, Ogg and WebM audio use native controls with
metadata preload and user-initiated playback. The media menu copies the stored
artifact path or the attachment content link and saves a copy. Video retains
its player and adds explicit quarter-step rates from 0.25× to 2× and picture
in picture when supported. Use the shared menu and dialog surfaces, theme
colors and localized action labels. Keep errors and retry local to the player.

Each Markdown table offers a tab-separated copy of the cell text and a larger
scrollable dialog with the same alignment and formatting. Closing restores
focus without moving the conversation. Neither action changes message content.

### Workspace video and audio exports

Ordinary conversations, channel replies and teammate direct messages display inline players
for workspace MP4s and supported audio files attached to the successful reply Run. The player loads metadata, starts
on user action and uses HTTP byte ranges for seeking. Each player reads a stored artifact
so moving the original export does not break playback.

For local user conversations, the daemon tracks media file arguments of top-level `bash`, `write`
and `edit` calls during the current execution. It compares file metadata before and after a
successful call. A script may also report a new file in captured standard output if the file
was created during that call. The assistant must then reference the same path in its reply.
Absolute paths inside the execution directory, relative paths, inline code and Markdown
destinations are supported. Duplicate references share a player. The daemon checks up to
32 candidates per command and automatically saves up to eight distinct media files per reply. Video is limited to 512 MiB and audio to 25 MiB per file.

Only regular files in the trusted execution directory qualify. Unchanged inputs, links,
reserved directories, paths replaced after export and remote URLs are excluded. A failed
copy leaves the reply available. The client never submits model text as a file request.
History reads use already saved artifacts and do not scan old messages for files.

**Add video to response** lets the user explicitly enter a workspace MP4 path, including
an existing video or an export without tool evidence. It is available on successful ordinary
replies and on verified channel and teammate replies that mention an MP4. The same revision
of a file is saved only once per Run.

The `channel_ai_reply` of the ordinary channel reply is a conversation reply, not an independent executed task. Even if the Run calls a media tool or produces
execution evidence, no more Terminal Report or "Task Completed" messages must be generated; the media task status is entirely determined by the shared
Media block expression. This eligibility rule must be used for both real-time scheduling, direct processing, daemon startup recovery, Terminal Report API, and channels
Message projection. Error reports that have been persisted before the upgrade are retained in the database for auditing, but are hidden in the reporting API and channel message list and will not be deleted.
User data. Legal workflow, explicit tasks and real executed-work reports continue to be displayed according to the Terminal Report contract.

The chat model can reply "Build started" after the tool is accepted, but the product UI does not rely on this sentence to express the task status.

If the successful parent Run has persisted at least one projectable session media task, the media block itself is the displayable result of that round.
At this time, even if the chat model does not output the text after the tool is called, the assistant message must remain successful and remain blank silently; it must not be synthesized
"Generation started", `AI reply completed without text`, or "Model returned no displayable content". Only successful Run at the same time
When there is no displayable text and no media projection, the message-level failure semantics of `empty_response` will be used. Normal conversation, channel first time
Replies, channel queue continuation and teammate private chat must follow the same rules.

Channel discussions continue to ban workspace tools, MCP, and other side effects, but this restriction must not override daemon-injected
`image_generate` / `video_generate`. If and only if this Run actually registers the corresponding first-party tool and the user requests to generate
When media is generated, the channel model can be called; target selection, approval, idempotence, and background execution are still the responsibility of the existing generated route.

## Default Selection UI

- The model workbench always displays a usage configuration bar without a card frame above the filter and model list, and does not display the redundant "Default Usage" title:
  `Chat [dropdown] | Image [dropdown] | Video [dropdown]`. Labels remain on the same line as the compact dropdown; the three controls directly display the current target, not hidden in more menus or tooltips.
  When not configured, the productized empty state is displayed, and the user can know the current status without opening the drop-down box.
- Models imported in batches by custom compatible portals use specific model names in the target inventory, Runner tool, session snapshot and usage drop-down.
  Do not spell the entry name repeatedly into each option; the model with the same name only appends the minimum source information when there is ambiguity, and Workflow directly displays its name.
- Chat only lists runnable chat models; pictures and videos list both runnable generation Provider and active
  ComfyUI Workflow, and distinguished by model/ComfyUI source icon and text.
- A single star button in a model table no longer assumes multiple default semantics. The default usage can be modified in the configuration bar; the model row will continue to be displayed.
  Check, edit and more.
- The generation Provider's list main status, top summary, and "ready" filter must reuse the runnable caliber of the default target: Provider
  The generation runtime is available and the latest check passes. Only enabled, key present, or basic configuration complete does not show "Ready"; same model
  Do not display "Ready" in the list and "Needing Processing" in the raw image/raw video target. The repair prompt when not checked must point to "Check",
  It must not be misinterpreted as "not available for chatting".
- When the explicit media default is not saved and there is only one runnable target, the selector uses the target name as the current automatic target; when there are multiple targets or no target, "Not configured" is displayed.
- When the default value is invalid but the target record still exists, the target name is retained and "Needs Processing" is displayed; when the reference is left vacant, "Original default target is not available·" is displayed.
  Needs processing". The current setting only saves stable references, does not forge historical names that cannot be recovered from authoritative data, and does not automatically replace explicit references by users.
- The chat default model and the media default target are three independent concepts, and UI copywriting must not both be referred to as "default model".
- Per-session build results discreetly show the actual usage target, such as "Built by Seedream 4.0", making a single explicit override and
  Automatic selections are all verifiable.

## Security And Cost Boundaries

- Tool schema, prompt, and results go into the existing redaction path.
- Does not save or post back the Provider raw response, ComfyUI graph, connection URL, or key.
- prompt and generation input provided by the user are saved as MediaJob input audit; platform security policy and user-created
  ComfyUI content responsibility boundaries remain unchanged.
- Standalone session generation follows existing MediaJob execution boundaries; does not bypass Provider readiness, network policy,
  artifact download check or MediaJob declared expense approval gate.
- Once a paid task is accepted by the target, it cannot be re-created due to chat retries, SSE reconnects, or Runner replays.
- Image proportions, dimensions, and number of images must come from model-level, verified execution capability mappings in Core. By model family or upstream only
  `supportedParameters` Inference is not sufficient to form a running promise; unprovable optional parameters must be hidden from the Tool schema.
- DALL-E 3 can only request one image and cannot expose `count`; the proportions of different OpenAI Images models must be mapped to their actual
  `size`, a set of fixed dimensions must not be applied to an entire image model family. ComfyUI continues to be based on the current active workflow input definition.

## Failure Contract

| Code | Meaning | Required behavior |
| --- | --- | --- |
| `generation_target_unavailable` | No runnable target | Does not call the supplier, prompts to go to the model workbench or workflow library configuration |
| `target_selection_required` | Multiple targets and no default | Returns a candidate display name for the model to ask the user for |
| `generation_target_ambiguous` | Explicit name matches multiple targets | No guessing, no fallback |
| `generation_target_not_found` | Explicit target does not exist | No fallback, list available targets |
| `generation_target_not_runnable` | Target deactivation, failure or inconsistent capabilities | No rollback, repair path given |
| `generation_content_policy_blocked` | The supplier content security policy rejects this request | Prompt to adjust the description and try again. It will not be falsely reported as a model configuration problem and the raw response will not be displayed |
| `generation_input_invalid` | Illegal prompt or controlled input | MediaJob not created |
| `media_job_execution_failed` | Background execution failed | Retain the task and error projection, which can be viewed from the media task |

## Open-source Design References

- [OpenAI Codex tool system](https://github.com/openai/codex/tree/41ece455/codex-rs/core/src/tools)
  supports model-selected native tools with typed calls and tool lifecycle events.
- [OpenClaw media/provider routing](https://github.com/openclaw/openclaw/tree/df72781e/src)
  demonstrates conditional capability registration and explicit provider/default resolution.
- [Hermes Agent tool runtime](https://github.com/NousResearch/hermes-agent/tree/c0106e50/hermes_cli)
  keeps user-configured model/provider authority outside free-form agent choice.

These references inform the shape, but Ling's existing RunSession, WorkUnit, MediaJob,
approval, artifact and recovery authorities remain the implementation source of truth.

## Hard Stops

- No keyword routing or independent intent classifiers may be added.
- "Earliest configuration" must not be used as the multi-target default.
- Chat models must not be allowed to select or construct keys, URLs, Provider payloads, or ComfyUI graphs.
- Must not bypass generation runtime resolver, Workflow readiness, or existing Media executor.
- The MediaJob artifact must not be copied into a second Run artifact.
- You may not implement tool state machines or media cards for each of the three sessions.
- Don't let Observer, summary, or backend system Run create paid media tasks.
- If you must change approval enforcement, Provider state machines, MediaJob schema, or provider recovery semantics, stop and redesign.

## Acceptance

- Users can trigger the tool by saying "generate a sunset picture for me", and there is no fixed phrase requirement.
- When the user explicitly specifies a unique target, this target is used this time, and the default value does not change.
- When there is no default for multiple targets, it will ask for selection and the earliest configuration item will not be selected.
- Pictures and videos take effect separately by default; the default chat model is not affected.
- Both Provider and ready ComfyUI Workflow can create standard MediaJobs.
- Runner Tool Replay does not re-create or submit paid tasks.
- Sessions can still resume generating, successful, or failed projections after refreshes, SSE reconnects, and application restarts.
- Normal conversations, channels, and teammate private messages display the same media block and status text.
- Queued and generated image tasks display a square placeholder, and after success, an image preview is displayed in the same media block.
- Multiple image results for the same image task show their respective requested topics, first frame cover, and actual frame number. After selecting any frame, playback starts from the first frame.
  Stop returning to the first frame, open and download the corresponding current preview frame.
- The queued/running share `Spinner` keeps spinning.
- Normal `channel_ai_reply` will not append duplicate Terminal Report in the live path and after startup recovery; error report before upgrade
  Remains in storage but is no longer projected to the session or reporting API.
- When the upstream responds successfully but lacks picture or video data, a desensitized upstream empty result prompt is displayed, and no false positives are reported. The model is not configured.
- Keys, URLs, raw response, reasoning, and ComfyUI graph do not enter session or Runner events.
