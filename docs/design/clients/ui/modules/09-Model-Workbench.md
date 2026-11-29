# Model workbench

## Product Boundary

The Model Workbench is the single configuration entry point for chat, media, and advanced model capabilities. It manages providers, models, inspection results, and default chat models
and true generation capability, which does not change the running state machine of chat, channel, teammate or media areas.

## Provider And Model Lifecycle

- After the user adds provider/model, it must pass the check before it can be used as a runnable model.
- The first chat model that passes the check automatically becomes the default in the workspace; subsequent new models do not automatically change the default, and users can actively switch.
- New channels and teammates are pre-selected for the current default model, but are explicitly selected after creation when saving as an object. Replacement defaults do not override explicit selections.
- Checks channel, teammates, normal dialogue, media scene and default mapping references before deleting, deactivating or invalidating models; prevents deletion and gives if references exist
Understandable repair paths.
- Server responses for provider, model, and default mappings are authoritative; the frontend has no ability to guess from names or JSON.

## List

### CPA-style presentation contract

The workbench follows the proven supplier-management pattern used by the local CPA reference (`chatgpt-price-board`): a concise summary first, explicit primary action, and progressive disclosure for configuration and diagnostics. The Web surface keeps semantic table roles for keyboard and screen-reader stability, but populated rows are presented as separated surface cards rather than a dense spreadsheet. Each row shows only model, route, capability, one primary state, and the next useful action; endpoint, response, and raw checks stay behind existing details disclosures.

- The first viewport answers "what model is this, where does it route, can I use it, and what should I do next?"
- Add/edit remains one focused flow. Advanced fields and model discovery are secondary, not competing with the model identity and save action.
- Empty, filtered, loading, and stale states use one compact owner with one next action. Do not add summary cards or duplicate banners for the same state.
- Keep the three default-purpose controls visible above the list, but keep their labels and options compact (`聊天`, `图片`, `视频`) and do not repeat provider metadata in every option.

A compact purpose configuration bar without a card frame is always displayed above the model list, directly displaying the current selection of chat models, image generation targets, and video generation targets.
Do not display a separate "Default Purpose" header; each label is on the same line as its dropdown, which remains approximately `220px` and does not stretch to the available width.
The default columns are Model, Purpose, Status, and Action. The model name gets elastic width; the operation column is fixed to `184px`, and the table header and button group are right-aligned.

- The order of inline operations is check, edit, and more, all maintaining the `32px` hit area. Default selections are uniformly managed by the "Default Purpose" bar at the top;
Deactivate and delete to enter the more menu.
- The operation column does not expand by percentage and does not use excessive vertical separators.
- The normal model does not display multiple health tags; only one main state is displayed. Raw endpoint, model ID, checksum, and provider response belong in the technical details view.
- By default, the first column of the list only displays the model name, and does not display the Provider avatar, resident source subtitle, Base URL, host, port or protocol.
Only when a model with the same name does exist in the current list, the minimum source name is displayed under the conflict line for differentiation; connection information is still only displayed in the editor or technical details.
- Generation models only show "ready" if the generation runtime is available and the latest check passes; list status, top generation model
The available count, "ready" filter and default purpose candidate must be of the same caliber, there cannot be a list that is "ready" but the default target is "requires processing".
Unchecked build models display "Requires Check" and "Not for Chat" must not be used to explain the build status.
- Use independent capability classification: `All models | Video | Image | Chat` next to status filters such as "All Defaults". Video matches `video_generate`, image matches `image_generate / image_edit`, and chat matches `chat` but not `media-job`; a multi-capability model can appear in multiple categories.
- The search matches user-visible names, providers, and capabilities; the search, status, and capability categories intersect, and clearing the filter restores all three at the same time. Long lists are internally scrolled and refreshed to retain existing data.

## Editor And Checks

- The editor only displays fields that are actually supported by this provider/model; keys are entered securely and full values are not echoed.
- Separation of saving and checking: saving the configuration does not pretend to be runnable, and checking successfully does not change the user's unconfirmed default selection.
- Generation metadata such as scale, duration, image reference, etc. only come from resolver and dedicated adapter. Unknown models cannot be filled in JSON by hand
Enable unverified capabilities.
- If the check fails, the input and the last authoritative model are retained. The productization reason and next step are displayed by default, and raw health is collapsed.
- Chat model checks must parse displayable text from successful responses; HTTP 2xx but only reasoning or empty content returns `empty_response` and prompts to check the protocol and response format.
- scoped busy only affects the initiating line or Dialog; late check responses cannot overwrite newer edit results.
- Add/Edit Model Dialog uses a clear header, scrollable body, and footer three-stage vertical layout; no matter how long the model discovery list is and how many options there are,
Neither the header nor the footer must enter the scroll area or leave an empty track below the footer.
- Model discovery source details use the existing Inspector to display the supplier endpoint, acquisition time, Ling catalog version and update time; catalog
When expired, only a compact warning will be displayed, and no statistics card or permanent description will be added. The model row still shows only one source of capability.
- The ability of upstream to return explicitly takes precedence over Ling catalog; catalog only fills in missing fields. Unknown models maintain conservative capabilities but allow the user to continue importing and
Explicitly override via advanced settings. The remote catalog must not enable local generation or workspace modification capabilities without an adapter.

## Batch Import Checks

- Batch import only completes configuration verification, secure key storage, and model preset persistence within the request, without waiting for the end of real model inference.
- The Dialog is closed immediately after the import is successful; chat models that require real preflight are persisted as "Checking", and the model list can still restore this status after refreshing or reopening.
- The daemon uses a global bounded background queue to perform import pre-checking, checking up to 3 models at the same time; a single upstream timeout does not block the saving of other imported models.
- After each check, the authoritative result is written back and published as `provider.preflight_checked`; the Web refreshes the corresponding row through the existing control-plane event.
- Background late results must not overwrite user edits, manual checks, deactivations, or deletions after import; ongoing network requests are canceled when the daemon is shut down.

## Default Model Semantics

- The default model is preselection for new objects and fallback for objects not explicitly bound, not a global force override.
- Built-in teammates can use the workspace default; after the user explicitly selects a model for teammates, the selection remains valid.
- The channel's field name is "Ling Agent Model", which only controls the channel's built-in coordination/narrative agent; channel members continue to use their respective models.

The chat default model, default image generation target, and default video generation target are three separate settings:

- The purpose column always displays the current value with three compact drop-down boxes: `聊天 [下拉] | 图片 [下拉] | 视频 [下拉]`, which does not require the user to enter.
More menus or open the drop-down box to view.
- The Provider option only displays the specific model name; the Workflow only displays its own name. Provider is not added in the collapsed state.
Base URL, host, port, protocol, "model ·" or "ComfyUI ·" prefix.
- The newly imported custom compatible model also uses the specific model name as `displayName` in the registry; existing registration records will not be destructively rewritten.
The display layer and the generated target inventory are normalized according to the same rules, and they will naturally converge when the user imports or edits them again.
- The chat drop-down only contains runnable chat models; images and videos contain both runnable generation Provider and active
ComfyUI Workflow does not repeatedly mark the source type before the name.
- The default image and default video can point to different Providers, or they can point to the same multi-capability Provider.
- The Model Workbench only saves Workflow references and does not manage Workflow versions, connections, or run states; these are still managed by the Workflow Library
Responsible.
- When there is only one runnable media target and there is no explicit default, the target name is directly displayed in the collapsed state; when there are multiple or no targets, it is displayed.
"Not configured". The invalid default only retains the original name and displays "Needs Processing" when the target record still exists; dangling references are displayed
"Original default target is unavailable · Needs processing", no fictitious name.
- Needing processing is displayed when a target is deleted, deactivated or expired, and another target is silently selected without creation time.
- If the user explicitly specifies a build target in a single session, it only overrides that task and does not change the default value here.

## Model Label Semantics

- The model list, default usage, channel members, teammate creation summary, and runtime exception prompts only show the actual `provider.model` used.
These surfaces do not duplicate model sources and do not splice `displayName`.
- Only when the model names actually appear in the same selection surface and cannot be distinguished, the expand option can add minimum route identification information;
In the collapsed state, only the model name is still displayed. Do not use IP, port, or full Base URL as regular subcopy.
- Provider names are only displayed separately in model workbench details, fields explicitly marked as Providers, or source details, and are not combined with the model name.
`displayName / model`, `displayName · model` and other non-standard tags.
- All product surfaces must use shared model label functions. Even if `displayName` in the history already contains the model name, the model name must not be spliced again.

## Acceptance

Override the automatic default of the first model, subsequent models will not grab the default, explicit binding will not be overwritten by default switching, deletion of references will block, check failure, key
Desensitization, generation capability, default use always visible, Provider/Workflow hybrid candidate, image/video default target independence, long name, Light/Dark,
`1440x960`, `1280x800` and packaged Desktop. Model label regression must contain `displayName`, which contains the history of the model name, and the verification is compact.
The model name is only displayed once on the surface; the default purpose and model row do not display the Provider subtitle, avatar, IP, port, and routing prefix.
And there are no duplicates of `displayName / model` or `displayName · model`. Editors can still view and modify connection details.
