# AI teammate management

## Product Structure

The default navigation is `Profile | Model | Channels | Skills`. Add `Tools and Permissions`
only when the teammate has advanced tools, MCP authorization, or a permission exception.
Independent Tasks, Dynamics, Memory, Permissions, MCP, and Dangerous Operations are not
default tabs for ordinary users.

Protected Ling Agent hides non-editable entries by capability. When closing the page or switching teammates, old requests and old errors must not be written to new objects.

## Profile

- Profile page edits avatar, name, role/description and enabled status; the layout uses a compact identity area and structured forms.
- For infrequent actions such as deactivation and deletion, open `Manage Teammates` at the
  bottom of the profile page and use the shared confirmation dialog.
- `Deactivate` and `Hard Delete` use the same neutral button and border in the default profile
  state. The confirmation dialog communicates the irreversible consequence; the danger color is
  reserved for final confirmation buttons, errors, and blocked states.
- `Advanced Information` is the only infrequent disclosure on the profile page and uses the
  shared `InspectorSection appearance="plain"`. It contains the `System Prompt` field and a
  left-aligned `Import Character Settings` secondary action; do not add a separate `Character
  Settings` heading.
- Advanced fields align with the primary name and description fields without an extra disclosure
  indent. Use `16px` between fields and `24px` before the `Manage Teammates` block.
- The profile form, `Advanced Information`, and `Manage Teammates` do not add section rules above
  or below their headings. The management action itself retains a single-layer border.
- Sibling lists are only separated by a single layer of shared row components, and the parent container and section header must not have the same boundary line repeatedly.
- Character import is a form-filling path, not an independent configuration item or persistence
  entry. `Apply` writes the name, description, and system prompt to the current draft and marks it
  unsaved; only `Save changes` at the top of the page submits the draft to the server.
- Canceling import must leave the current form unchanged. If saving fails, retain the imported
  draft so the user can correct it and retry; do not create a mixed state in which the character is
  saved but the remaining fields are not.
- Deletion must comply with server-side reference verification; protected teammates will not be deleted.
- The private-chat menu in the upper-left corner provides rename, settings, and context actions.
  The settings entry is available whether or not a model has been configured.

## Model

- A model is required. When it is missing or not runnable, show a configuration prompt above the
  Composer, using the same treatment as the channel surface.
- Explicit selections by teammates take precedence over workspace defaults; subsequent changes to the default model will not overwrite existing explicit selections.
- Think mode, model and permission controls use the same Field/Select font size and gray level, without using obtrusive black selection blocks.
- The model selector is the sole display owner for the current model; do not repeat a `Model ID`
  or `Model Service` summary below it. If two routes share a name, show `Model · Address` in the
  option and keep detailed configuration in the Model Workbench.
- The selection is retained if the save fails; references are checked by the model workbench when deleting the model, and unexplained dangling configurations cannot be left.

## Channels

- The list only manages which channels the current teammate joins, and does not cover the Ling Agent model or other member models of the channel here.
- Use compact rows for searches, current membership, and add/remove actions; descriptions are not repeated for list changes after success.
- Archived channels, missing channels, and restricted permissions remain visibly abnormal; do not
  present them as a normal healthy state.

## Skills

```text
[Search skills or purpose] [All skills]
Skill                     Description                  Usage
```

- Only skills that are not archived and currently bindable are displayed; source, Skill ID, checksum, path and technical strategy do not enter the list.
- Search matches the name, description, and user-visible tool name. Healthy skills omit the
  `Executable` label; abnormal entries show only `Needs attention`.
- Switch instantly binds/enables, re-enables or disables and retains configuration; full row opens for details.
- The details only show the name, description, whether the current teammate is using it, exception blocking, and the default collapsed tools/confirmation rules.
- Import, archive, and skill editing belong to the skill library; unbinding is in details. Empty state only provides one "go to skill library".
- The natural height of the list, scrolling internally after exceeding the available window, does not set a fixed maximum height or permanent scrollbar gutter.

## Tools And Permissions

- `Available capabilities` and `Default execution scope` are displayed by default. Status is one
  of `Available`, `Confirm before use`, or `Restricted`.
- Do not display repeated technical information, raw allow/ask/deny, required actions or default permission jump buttons.
- `Go to Settings` appears only when permissions are missing or blocked by the workspace; workspace
  defaults remain managed by Settings.
- Show MCP only when the teammate has a server, authorization, or exception. Integrate it into the
  permission summary rather than creating an empty page for ordinary users.
- If no secure teammate-level write interface exists, keep this section read-only; do not add a
  disabled switch that implies editability.

## Presentation

- The content has a natural height and scrolls internally after it exceeds the window; no gray description is used to fill the page.
- Teammate private chat is the high-frequency entry on the left. Switching is non-blocking: keep
  the current stable page until the destination is ready and continue loading in the background.
  Do not show a transient full-page or message-area loader, and do not show a false "no messages"
  empty state before the request completes.
- The left navigation follows the stable projection contract in [AppShell, Sidebar and Global
  Navigation](01-app-shell-and-global-navigation.md). Loading details, saving settings, and
  background refreshes must not change the sidebar's slot count, list structure, or loading UI.
- Bind message snapshots to both workspace and teammate identity. The first frame after a switch
  must not show the previous teammate's messages under the new title. Keep a stable session shell
  when entering or changing workspace paths, and show only errors attributed to the current
  teammate when a real failure occurs.
- Header, form, list and confirmation dialog maintain the same information level under Light/Dark, `1440x960`, `1280x800`.
