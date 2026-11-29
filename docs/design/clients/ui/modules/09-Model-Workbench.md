# Model Workbench

## Product Boundary

The Model Workbench is the single configuration entry point for chat, media, and
advanced model capabilities. It manages providers, model presets, check results, and
default targets without changing the runtime state machines for conversations, channels,
teammates, or media jobs.

## Provider and Model Lifecycle

- A provider/model entry must pass its check before it can be used as a runnable model.
- The first checked chat model becomes the workspace default. Later models do not replace
  that default automatically; users can switch it explicitly.
- New channels and teammates are initially associated with the current default, but their
  saved objects retain explicit selections. Changing the workspace default never rewrites
  an explicit selection.
- Before a model is deleted, deactivated, or invalidated, the server checks references
  from channels, teammates, normal conversations, media scenes, and default mappings. A
  referenced model is protected and the UI provides a concrete repair path.
- Server responses for providers, models, and default mappings are authoritative. The
  client does not infer capabilities from names or arbitrary JSON.

## List

### CPA-style presentation contract

The workbench follows the proven supplier-management pattern used by the local CPA
reference (`chatgpt-price-board`): a concise summary first, an explicit primary action,
and progressive disclosure for configuration and diagnostics. The Web surface keeps
semantic table roles for keyboard and screen-reader stability, while populated rows are
presented as separated surface cards rather than a dense spreadsheet. Each row shows only
the model, route, capability, one primary state, and the next useful action; endpoint,
response, and raw check details stay behind the existing details disclosure.

- The first viewport answers: what model is this, where does it route, can it be used, and
  what should happen next?
- Add/edit remains one focused flow. Advanced fields and model discovery are secondary to
  the model identity and save action.
- Empty, filtered, loading, and stale states use one compact owner and one next action.
  Do not add summary cards or duplicate banners for the same state.
- Keep the three default-purpose controls visible above the list. Their English labels are
  `Chat`, `Image`, and `Video` (localized labels may be `聊天`, `图片`, and `视频`), and
  provider metadata is not repeated in every option.

The purpose bar has no card frame and always appears above the model list. It shows the
current chat model, image-generation target, and video-generation target. Do not add a
separate “Default Purpose” heading: each label shares a row with its dropdown, whose width
is about `220px` and does not stretch to fill the viewport.

The default columns are Model, Purpose, Status, and Action. The model column is elastic;
the action column is fixed at `184px`; headers and action groups are right-aligned.

- Inline actions appear in the order check, edit, and more, each with a `32px` hit area.
  Deactivation and deletion are in the more menu.
- The action column does not expand by percentage and does not use heavy vertical rules.
- A healthy model has one primary status, not a collection of health badges. Raw endpoint,
  model ID, checksum, and provider response belong in technical details.
- The first column normally shows only the model name. It does not show a provider avatar,
  persistent source subtitle, Base URL, host, port, or protocol. If duplicate names exist
  in the current list, show the smallest source label needed to distinguish the rows; keep
  connection details in the editor or technical details.
- A generation model is `Ready` only when its generation runtime is available and its
  latest check passed. The list status, available-count summary, `Ready` filter, and
  default-purpose candidates use the same definition, so a row cannot be `Ready` while
  its default target is `Needs processing`.
- An unchecked generation model is `Requires check`; do not explain generation readiness
  with the unrelated `Not for Chat` label.
- Capability filters are independent from status filters: `All models | Video | Image |
  Chat` can appear beside `All defaults`. Video matches `video_generate`, image matches
  `image_generate` or `image_edit`, and chat matches `chat` but not `media-job`. A
  multi-capability model may appear in more than one capability category.
- Search matches user-visible names, providers, and capabilities. Search, status, and
  capability filters intersect; clearing filters restores all three. Long lists scroll
  internally and refresh without losing the existing data.

## Editor and Checks

- The editor displays only fields actually supported by the selected provider/model. Keys
  use secure inputs and are never echoed in full.
- Saving and checking are separate operations. Saving does not claim that a model is
  runnable, and a successful check does not change an unconfirmed default selection.
- Generation metadata such as scale, duration, and image references comes only from the
  resolver and dedicated adapter. An unknown model cannot gain unverified capabilities by
  filling in JSON manually.
- When a check fails, retain the user's input and the last authoritative model. Show a
  product-facing reason and next step by default; keep raw health details collapsed.
- A chat check must parse displayable text from a successful response. An HTTP 2xx response
  containing only reasoning or empty content returns `empty_response` and prompts the user
  to verify the protocol and response format.
- Scoped busy state affects only the initiating row or dialog. A late check response cannot
  overwrite a newer edit result.
- The Add/Edit Model dialog has a clear header, scrollable body, and three-stage footer.
  The header and footer stay outside the scroll area, and no empty track is left below the
  footer regardless of discovery-list length.
- Source details use the existing Inspector for provider endpoint, acquisition time, Ling
  catalog version, and update time. An expired catalog shows one compact warning, not a
  statistics card or permanent description; the model row still shows one capability
  source.
- Explicit upstream capabilities take precedence over the Ling catalog; the catalog only
  fills missing fields. Unknown models keep conservative capabilities and may be imported
  or explicitly overridden through advanced settings. A remote catalog cannot enable local
  generation or workspace modification without a matching adapter.

## Batch Import Checks

- Batch import completes configuration validation, secure key storage, and model-preset
  persistence within the request. It does not wait for real inference.
- Close the dialog immediately after a successful import. A chat model that needs real
  preflight is persisted as `Checking`, and the list restores that state after refresh or
  reopening.
- The daemon uses a global bounded background queue and checks at most three imported
  models concurrently. One upstream timeout does not block saving the others.
- After each check, write back the authoritative result and publish
  `provider.preflight_checked`; the Web client refreshes the corresponding row through
  the existing control-plane event.
- A late background result cannot overwrite an edit, manual check, deactivation, or
  deletion made after import. The daemon cancels in-flight network requests during
  shutdown.

## Default Model Semantics

- The default model is a preselection for new objects and a fallback for objects without
  an explicit binding; it is not a global force override.
- Built-in teammates may use the workspace default. Once a user explicitly selects a
  teammate model, that selection remains valid.
- The channel field `Ling Agent Model` controls only the channel's built-in coordination
  and narrative agent. Channel members continue to use their own models.

The chat default, default image-generation target, and default video-generation target are
three independent settings:

- The purpose bar always shows three compact dropdowns:
  `Chat [Dropdown] | Image [Dropdown] | Video [Dropdown]` (localized labels may be
  `聊天 [下拉] | 图片 [下拉] | 视频 [下拉]`). The user should not have to open a more menu
  just to see the current values.
- A provider option shows only the concrete model name; a workflow option shows only its
  workflow name. In the collapsed state, do not add Provider, Base URL, host, port,
  protocol, `model ·`, or `ComfyUI ·` prefixes.
- A newly imported compatible model uses its concrete model name as `displayName`; existing
  registry records are not rewritten destructively. The display layer and generation-target
  inventory normalize through the same rules and converge naturally on the next import or
  edit.
- The chat dropdown contains only runnable chat models. Image and video dropdowns contain
  runnable generation providers and active ComfyUI workflows, without repeating the source
  type before the name.
- Default image and video targets may point to different providers or to one provider with
  multiple capabilities.
- The Model Workbench stores workflow references but does not manage workflow versions,
  connections, or run state; the Workflow Library owns those concerns.
- If there is one runnable media target and no explicit default, show its name in the
  collapsed state. With zero or multiple targets, show `Not configured`. If an invalid
  default still has a target record, retain its name and show `Needs processing`; for a
  dangling reference show `Original default target is unavailable · Needs processing`
  without inventing a name.
- When a target is deleted, deactivated, or expired, show the repair-needed state rather
  than silently selecting another target by creation time.
- A target explicitly chosen for one conversation affects only that task and does not
  change the defaults here.

## Model Label Semantics

- The model list, default-purpose bar, channel members, teammate creation summary, and
  runtime-error prompts show only the actual `provider.model` in use. These surfaces do
  not repeat the model source or splice `displayName` into the label.
- If duplicate model names appear in one selection surface, an expanded option may add the
  smallest route identifier needed to distinguish them. The collapsed state still shows
  only the model name; IP, port, and the full Base URL are not regular subcopy.
- Provider names appear separately only in Model Workbench details, fields explicitly marked
  Provider, or source details. Do not combine them into non-standard labels such as
  `displayName / model` or `displayName · model`.
- All product surfaces use the shared model-label functions. Even when a historical
  `displayName` already contains the model name, do not append that name a second time.

## Acceptance

Acceptance covers first-model automatic defaulting; later models not stealing the default;
explicit bindings surviving default changes; deletion blocked by references; check failure;
key redaction; generation capability; always-visible default-purpose controls;
provider/workflow hybrid candidates; independent image/video defaults; long names;
Light/Dark at `1440x960` and `1280x800`; and packaged Desktop.

The model-label regression includes historical records whose `displayName` already contains
the model name. The compact surfaces show the name exactly once: the default-purpose bar
and model row do not show a provider subtitle, avatar, IP, port, or routing prefix, and do
not produce duplicate `displayName / model` or `displayName · model` labels. Editors still
expose connection details for inspection and editing.
