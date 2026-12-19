# Conversation Media Generation Tools Implementation Plan

Status: source implementation complete for the recorded batches; real Provider, browser and packaged acceptance remain open
Date: 2026-11-17
Owning contract: [Conversation Media Generation Tools](../conversation-media-generation-tools.md)

## Scope

Integrate natural language picture/video generation into Ling's existing RunSession, Runner Pi, MediaJob, WorkUnit, and Artifact
and Conversation Surface. Advances in four independently verifiable batches: Runner Tool, Generate Routes, Background Projection, and Three Session Access.

The design contract must be implemented first; the implementation must not invent a different selection order, persistence owner, or error semantics in the code than the contract.

## Conversation playback and tables

1. Add audio metadata and bounded format checks to the existing attachment
   and verified Run export paths. Reuse byte-range serving and reply ownership.
2. Render the same audio card and media actions across all three feeds. Retain
   native playback and the generated video links. Add table actions in the
   shared Markdown renderer and pass localized labels from Web.
3. Verify malformed and stale files, history, seeking, downloads, playback rate,
   optional picture in picture, clipboard errors, table alignment and keyboard
   return. Check theme switching with the shared Web surface. Treat packaged
   Desktop acceptance separately.

## Baseline

- `@ling-stack/core` already has Provider generation resolver, MediaJob, MediaExecutionSource, WorkUnit
  with artifact store.
- `@ling-stack/daemon` Existing Provider/ComfyUI background execution, recovery, poll, cancellation and artifact collection.
- `@ling-stack/runner-pi` already has a first-party ExtensionFactory registration point and daemon callback mode.
- Normal conversations, channels, and teammate private chats all end up in `executeRunRequest`.
- The Conversation API currently does not have a MediaJob projection; the artifact map for a normal conversation WorkCell does not include a MediaJob artifact either.
- Workspace settings are saved in JSON, and adding a generated default reference does not require database migration.

## Module Boundaries

```text
packages/core
  media-generation-routing-types.ts
  media-generation-routing.ts
  workspace settings persistence
  conversation generated-media projection types

packages/contracts
  workspace settings DTOs
  conversation generated-media DTOs

packages/runner-pi
  extensions/media-generation.ts
  typed tool definitions, requests and callback results

packages/daemon
  features/media/conversation-targets.ts
  features/media/conversation-tool-handler.ts
  features/media/conversation-projection.ts
  orchestrator conditional injection
  conversation/channel/private API projection
  control-plane invalidation

apps/web
  shared ConversationGeneratedMediaBlock
  surface adapters only
  always-visible default-purpose controls in Model Workbench
```

Runner does not resolve Provider; Web does not resolve target readiness; Media executor does not read chat messages; three session adapters
MediaJob is not created.

## Shared Types

New and consistent in Core/Contracts:

- `MediaGenerationKind = "image" | "video"`
- `MediaGenerationTargetRef`
- `WorkspaceMediaGenerationDefaults`
- `MediaGenerationTargetSummary`
- `MediaGenerationTargetResolution`
- `ConversationGeneratedMedia`

Runner Pi adds:

- `PiRunnerMediaGenerationToolName`
- `PiRunnerMediaGenerationToolDefinition`
- `PiRunnerMediaGenerationRequest`
- `PiRunnerMediaGenerationResult`
- `onMediaGenerationToolCall`

`PiRunnerMediaGenerationResult` only contains product security fields; does not directly reuse the complete `MediaJob` or Provider Preset.

## Batch 1: Runner Tool

### Files

- `packages/runner-pi/src/types.ts`
- `packages/runner-pi/src/extensions/media-generation.ts`
- `packages/runner-pi/src/resource-loader.ts`
- `packages/runner-pi/src/index.ts`
- `packages/runner-pi/test/media-generation-extension.test.mjs`

### Changes

1. Register `image_generate`, `video_generate` typed tools.
2. The schema only accepts prompt, optional target, and controlled media parameters.
3. The tool definition is built from the runnable target summary provided by the daemon and lists the ratio, duration, and count capabilities per target; no registration is performed when there are no targets.
4. execute calls `onMediaGenerationToolCall`, passing in `toolCallId`, `runId`, task, cwd, signal.
5. Failed to close if callback is missing, argument is invalid, or run was canceled.
6. Short text is returned for the model to continue the conversation, and the complete task status is handled by the background projection.
7. The session prompt can disable workspaces, MCP, and other side effects, but it must not combine the two first-party media tools injected in this batch
   Disabled; this exception must be retained for the channel's first reply and queue continuation.

### Tests

- If there is a picture target, only the picture tool is registered; if there is a video target, only the video tool is registered.
- The parameter schema, callback parameter and cancellation are correct.
- The tool description only states the scale, duration, and quantity capabilities that the target actually supports.
- The callback error holds `isError`, without leaking details.
- The tool is not registered when there is no handler.
- Channel prompt explicitly allows registered `image_generate` / `video_generate` when other tools are disabled.

## Batch 2: Generation Routing

### Files

- `packages/core/src/media-generation-routing-types.ts`
- `packages/core/src/media-generation-routing.ts`
- `packages/core/src/workspace-types.ts`
- `packages/core/src/storage/sqlite/workspace-settings-store.ts`
- `packages/contracts/src/settings.ts`
- `packages/daemon/src/features/settings/effective-config.ts`
- `packages/daemon/src/features/media/conversation-targets.ts`
- `packages/daemon/src/features/media/conversation-tool-handler.ts`
- `packages/daemon/src/features/runs/orchestrator.ts`

### Changes

1. Workspace settings add image/video default TargetRef and support null clearing.
   The daemon only accepts new defaults that exist, have matching types, and are currently runnable; old stale references that have not been changed are allowed to remain to support piecemeal repairs.
2. Core pure functions implement fixed resolution ladder and stable error code.
3. The daemon builds a secure target inventory from the Provider resolver, the latest check result and the ready workflow; Provider
   Both runtime `canRun=true` and recent check must be met.
4. Workflow target locks the current Version from Definition when called, and maps semantic fields such as prompt, ratio, and duration.
5. The RunRequest of ordinary conversations, channels and private messages must carry the real `createdByActor` of the visible Turn/message;
   `executeRunRequest` only injects target definitions and callback in the user-visible session Run initiated by `local-user`,
   No injection is done when running by non-users. Clients must not pass in daemon-owned tool definitions or callbacks.
6. callback Find or create child WorkUnit/MediaJob with `media_tool:${runId}:${toolCallId}`.
7. MediaJob creation and idempotent owner checking are completed within the same store transaction boundary; if there is an existing Store API
   It cannot be expressed atomically, so first add the focused store method instead of splicing the race check in the orchestrator.
8. Dispatch the existing executor immediately after successful creation, without waiting for completion.
9. Provider and Workflow executor merge concurrent calls in the same process according to `cwd + mediaJobId` respectively; concurrent callers share the same
   Promise, only the owner can execute submit/poll/collect, and release the key after the promise is settled.
10. Session creation does not add or remove `approvalGate` on its own; MediaJob continues to be used by existing executors when it has declared `media_cost`
    The approval route performs waiting and decision making. This batch does not change fee approval enforcement.

### Workflow input mapping

- `prompt` writes prompt semantic field;
- `aspectRatio` writes ratio semantic field;
- `durationSeconds` writes duration semantic field;
- `count` Only writes Providers that explicitly support batch image output; Workflow does not support count in this round;
- Other required fields must already have default;
- `negative_prompt`, seed and custom fields are not filled in arbitrarily by the chat tool in this round;
- When required input is missing, `generation_input_invalid` is returned and the task is not created.
- When the ratio, duration or count provided by the user does not correspond to the target capability, `generation_input_invalid` will also be returned. The parameters must not be ignored and the generation continues.

### Tests

- There is no default four-level selection order for explicit unique target, default target, unique target, and multiple targets.
- Name ambiguity, deactivation, capability incompatibility and invalidation are not rolled back by default.
- Provider and Workflow target readiness.
- Pictures/videos do not cover each other by default.
- The same `runId + toolCallId` only creates a MediaJob and a child WorkUnit.
- Two concurrent dispatches of the same MediaJob only produce one Provider/Workflow submit.
- Provider is still bound to the original execution source when retrying after submission.
- There is no generation tool for Observer/summary run.

## Batch 3: Background Projection

### Files

- `packages/contracts/src/conversations.ts`
- `packages/daemon/src/features/media/executor.ts`
- `packages/daemon/src/features/media/provider-executor.ts`
- `packages/daemon/src/features/media/workflows/workflow-executor.ts`
- `packages/daemon/src/features/media/conversation-projection.ts`
- conversation/channel/private detail route builders
- `packages/daemon/src/features/control-plane/*`

### Changes

1. `startRuntimeWorkUnit` supports `linkedRunId` and `linkedMessageId` of the child media WorkUnit.
2. The Media executor's hook publishes WorkUnit state and artifact failure events, maintaining the existing execution state machine.
3. `buildConversationGeneratedMediaProjection` Assembles DTOs only from child WorkUnits, MediaJobs, and their artifacts.
4. Normal conversation detail, channel conversation detail and teammate direct detail return isomorphic projections.
5. The target display snapshot is persisted in MediaJob/WorkUnit request, and subsequent renaming will not overwrite the historical display.
6. The API is rebuilt from the database when reconnecting; SSE/Control Plane only triggers a refresh and does not become authoritative.
7. The session DTO only projects the child WorkUnit's limited `failureCode`; the MediaJob's raw `errorMessage` remains in the media task
   The diagnostic interface does not enter the third type of session response.
8. After the executor takes over the pre-created child WorkUnit, success, failure, and cancellation must close the same WorkUnit and attempt.
   A second media WorkUnit must not be created, and a running final state must not be left to drift.
9. To start the recovery, first mark the old active child attempt corresponding to the pending MediaJob as `lost`, and then change the same WorkUnit from
   `stale` is rearranged to `queued`. Existing Provider/Workflow execution handle retains external operation and recovery data,
   But the new attempt must be re-bound; the queued task without handle will be re-executed for the first time.
10. Autorecover only scans `queued/running` MediaJob and never uses `retryTerminal`. Explicit POST `/run` is the only way to request
    The entry point for retrying the final MediaJob; reordering and reusing the original conversation child is only allowed when there is no external operation handle
    WorkUnit. The final task with handle can only close the original operation and cannot resubmit; the external operation handle is used as
    Durable idempotent credentials are retained, just clear the poll time, WorkUnit and attempt runtime bindings. Only local placeholders that have not yet been submitted
    handle can be deleted. Existing `POST /media-jobs/:id/run` returns HTTP 200 for such tasks with the original failed snapshot to maintain media production
    API compatible, but attempts must not be created or redistributed.
11. Provider and Workflow scheduled polls must explicitly handle Promise rejection and must not generate process-level unhandled rejections.
12. Provider image optional parameters are derived from Core model-level verified capabilities; shared by Runner schema, daemon check, and provider requests
    Same proportion to size mapping. DALL-E 3 does not expose multi-image parameters, and unprovable proportions or number of images remain hidden.

### Tests

- queued/running/succeeded/failed/canceled projection.
- failureCode production mapping, raw URL, secret, HTTP body and ComfyUI graph do not enter the session DTO.
- The artifact only retains the `mediaJobId` owner and is not repeated as a Run artifact.
- The executor takes over the only child WorkUnit, and synchronization of MediaJob, WorkUnit and attempt fails when the target expires after acceptance.
- Historical projection still uses snapshot after renaming/deleting target.
- Both pending jobs and session projections can be restored after the daemon is restarted.
- The daemon exits when the child WorkUnit is started but the execution handle has not yet been written, and the same WorkUnit is still reused after restart; old attempt
  is lost, the new attempt continues execution.
- The daemon exits after Provider/Workflow has persisted the recoverable handle. After restarting, new attempts of the same WorkUnit continue to poll.
  Submit is not repeated; failed/cancelled tasks will not be started and resumed automatically.
- A final task with an external operation cannot be resubmitted even if it is continuously clicked to retry; the handle stops polling but continues to exist as an idempotent credential.
- DALL-E 3 does not expose `count`, GPT Image and DALL-E 3 only expose their respective verified proportions, and convert the proportions to the corresponding dimensions of the model.
- Provider/Workflow poll triggered by timer does not generate `unhandledRejection`.
- The event data does not contain sensitive configuration, secret, URL, raw response or graph other than prompt.

## Batch 4: Three Conversation Surfaces

### Files

- `apps/web/src/shared/conversation/ConversationGeneratedMediaBlock.tsx`
- shared conversation view-model helpers
- normal conversation adapter
- channel adapter
- teammate private adapter
- focused shared CSS and i18n
- Model Workbench default-purpose controls

### Changes

1. Add a new shared media block that accepts `ConversationGeneratedMedia` DTO.
2. queued/running uses a fixed size placeholder; success only uses the existing artifact preview/open/download and aligns it with the left edge of the text.
   Success titles, target sources, or artifact internal titles are not displayed repeatedly; failures continue to display the productization reason.
   queued/running must use the true infinite rotation animation of shared `Spinner` and cannot rely on the local `.spin` class or static loading icon.
3. The three surfaces are only attached to the same component based on the run/message id, and do not implement their own polling or state transitions.
4. AppShell's existing Control Plane subscription invalidates the current normal conversation, channel message page, and teammate private chat query at the same time, and updates in the background
   No user refresh required; no new independent SSE or polling for any surface.
5. The model workbench always displays a compact purpose bar above the list, without displaying additional general titles; labels and drop-downs are on the same line to directly display and edit chat,
   Picture and video use; picture/video candidates include Provider and active Workflow. Models with the same name only append the minimum source when there is ambiguity
   Information, do not repeat the entry name.
6. The generation Provider's model row master status, summary count, and "ready" filter reuse the default target's checked runtime readiness;
   Models that fail the latest checks show "Check Required" and must not show "Ready" based solely on the key and runtime configuration.
6. Removes status ownership from model row default star, row continues to display inspection, editing and more; Workflow Library continues to manage
   Workflow life cycle, but no longer has a separate default selection entry.
7. Explicit default, single runnable target, unconfigured, and invalidated states are all derived from authoritative settings and target inventory, without using a front-end
   Guess; the name is displayed when the invalid record still exists, and the dangling reference only displays "Original default target is unavailable".
8. When multi-objective is disabled, the tool results drive model interrogation by default, and no permanent model selector is added to Composer.
9. When the parent Run succeeds and `ConversationGeneratedMedia` already exists, the empty assistant body remains successful and only renders the media block;
   Entering existing `empty_response` fails when there is no text and no media projection. This determination comes from the shared daemon projection helper,
   Three surfaces are not allowed to each guess whether the tool will execute.
10. Ordinary channel `channel_ai_reply` does not belong to the Terminal Report publishing object regardless of whether tool events are generated or not. real-time scheduling,
    Direct processing, startup recovery, reporting API and channel timeline use the same qualification helper; errors persisted and published before upgrade
    Terminal Report is only hidden from the public projection, the underlying records are not deleted.
11. When the Provider returns HTTP successfully but no image/video data is available, the adapter is stable.
    `media_result_unavailable`, session projection mapped to `generation_result_unavailable`. When compatible with old tasks, it is also desensitized
    The old error category identifies empty results and can no longer be mapped to "Target needs to complete configuration".

### Tests

- The three surfaces generate the same DOM state and copy for the same DTO.
- Ordinary conversations, channel first replies, channel queue continuation, and teammate private chats all cover tool-only success: the text is empty, the message is successful,
  Media block is visible; truly empty response without tools still fails.
- When updating to artifact during generation, no forged messages will be inserted and the rolling identity will not be changed.
- Picture, video preview, left alignment, open, download and error status; no duplicate title, source or artifact caption in success status;
  Opening and downloading are hidden in the upper right corner of the media by default, hover/focus is displayed and the height below the preview is not increased.
- The upstream content policy deny map is `generation_content_policy_blocked` and must not be falsely reported as a configuration error or leaking raw body.
- The upstream responds successfully but lacks the target media data mapped to `generation_result_unavailable`, displaying accurate desensitization repair prompts;
  The raw response, request id, key and Provider URL remain only on the controlled diagnostic side.
- The queued/running shared spinner has `ling-ui-spinner-rotate` infinite animation that doesn't just assert that the icon exists.
- Construct a normal `channel_ai_reply` Terminal Report that was committed/published before the upgrade: SQLite records continue to exist,
  However, channel items, channel reports collection, and single report API are not visible; legitimate workflow reports are still visible.
- Multitasking sequence, long prompt, Light/Dark, keyboard focus.
- The default purpose bar is consistent with the workspace settings and the Provider/Workflow source is recognized.

## API And Compatibility

- Workspace settings updates remain additive; old JSON with missing fields is treated as having no media by default.
- Conversation detail only adds fields and can be ignored by old clients.
- The MediaJob schema is unchanged; the Tool-created job uses the existing execution source field.
- The WorkUnit table already has associated columns, so no new database migration is required.
- API client obtains new types from Contracts and does not copy DTO.
- Old media tasks, media production projects, scenes, and workflows will not be migrated, deleted, or rewritten.

## Current implementation evidence

The recorded Core, Daemon and Runner-Pi batches are implemented on
`codex/remaining-work-implementation`. The source provides one target inventory
and tool-registration path, explicit and workspace-default target resolution,
durable display snapshots, one child WorkUnit per conversation tool call,
paid-task idempotency, cancellation, explicit retry, provider/workflow submission
coalescing, and restart-safe projection/recovery.

Focused validation on 2026-11-17:

```text
Core media-generation-routing: 3/3 passed
Daemon conversation-media-generation: 25/25 passed
Runner-Pi media-generation-extension: 6/6 passed
```

These results are local source and fixture evidence. Real paid Provider behavior,
browser rendering across the three surfaces, cost/approval review, signed package
acceptance and clean-host recovery remain release gates. They do not authorize a
paid Provider call or imply that the branch is merged or deployed.

## Validation Order

1. `corepack pnpm --filter @ling-stack/contracts test`
2. `corepack pnpm --filter @ling-stack/core test`
3. `corepack pnpm --filter @ling-stack/runner-pi test`
4. `corepack pnpm --filter @ling-stack/daemon test`
5. `corepack pnpm --filter @ling-stack/api-client test`
6. `corepack pnpm --filter @ling-stack/web typecheck`
7. `corepack pnpm --filter @ling-stack/web lint`
8. `corepack pnpm --filter @ling-stack/web run check:i18n`
9. focused conversation/media/model-workbench Playwright
10. `corepack pnpm check:docs`
11. `git diff --check`

## Browser Acceptance

- Use the current dev source to start daemon and Web, and record the real URL.
- Chinese Light `1440x960`: Generate images for normal conversations, images for channels, and images for private chats.
- Dark `1280x800`: Video generation, failed, successful preview status.
- The verification model is asked when there are multiple targets and no default; no selection is required for verification after setting the default.
- Verify single override when explicitly stating the target name, subsequent normal requests still use the default.
- The default usage bar validates chat/image/video tags, single runnable target, unconfigured and "requires processing" status, and minimal disambiguation of models with the same name.
- The same unchecked generation Provider remains consistent across model rows, summaries, readiness filters, and default targets; checks are synchronized everywhere
  becomes available.
- Verify that the projection is restored after refreshing the page and restarting the daemon.
- Check scrolling, horizontal overflow, focus, console and `pageerror`.

## Acceptance Criteria

- The design contract is consistent with the implementation, and five adjacent authoritative documents have been synchronized.
- Both tools are only registered if a real runnable target exists and the Run source allows it.
- Target selection never depends on creation order.
- All MediaJobs go through existing resolver/executor and recovery paths.
- Tool replay cannot re-create paid tasks.
- Three sessions show the same shared media block.
- When the model does not add text after the tool is called successfully, none of the four reply termination paths must produce empty response errors or receipts.
- Ordinary channel replies are not allowed to add a second "Task Completed" report after real-time execution or daemon startup and recovery; historical error reports do not delete the database,
  No projection.
- The spinner actually rotates during generation; the upstream empty results use accurate desensitization reasons to avoid false positives that the target is not configured.
- The status is not lost after refresh and restart.
- No new tables, no artifact double-writes, and no secret/raw response leaks.

## Hard Stops

- If you need to add keyword intent routing, a second set of media queues, or a session-specific MediaJob table, stop.
- If atomic idempotent creation requires changes to the MediaJob schema, re-examine it first; front-end deduplication must not be used instead.
- If you need to bypass Provider resolvers, Workflow readiness, approval enforcement, or network policies, stop.
- If the three sessions must implement state machines separately, stop and complement the shared projection boundary.
- If the test can only be done by removing, skipping, or weakening existing MediaJob/Run/approval assertions, stop.
- No commit or push unless the user explicitly requests it later.
