# AI teammate management

## Product Structure

The default navigation is: `资料 | 模型 | 频道 | 技能`. Only when there are real advanced tools, MCP authorization or permission exceptions, add
`工具与权限`. The Independent Tasks, Dynamics, Memory, Permissions, MCP and Dangerous Operations tabs do not enter the default navigation for ordinary users.

Protected Ling Agent hides non-editable entries by capability. When closing the page or switching teammates, old requests and old errors must not be written to new objects.

## Profile

- Profile page edits avatar, name, role/description and enabled status; the layout uses a compact identity area and structured forms.
- For low-frequency "deactivate teammates and delete teammates", enter "Manage Teammates" at the bottom of the profile page and use the Sharing Confirmation Dialog.
- "Deactivate" and "Hard Delete" use the same neutral button and border in the default state of the profile page; irreversible semantics confirmed by Dialog
  Bear in mind that the danger color is only used for final confirmation buttons, error and blocking states.
- "Advanced information" is the only low-frequency disclosure on the information page, using shared `InspectorSection appearance="plain"`. The main text only contains the "System Prompt Word" text box and the left-aligned "Import Character Settings" secondary operation below it, and no independent "Character Settings" title will be added.
- The text of the advanced data shares the left line with the main forms such as name and description, and no disclosure indent is added; the spacing between the text content is `16px`, and the spacing between the "Manage Teammates" block below is `24px`.
- The information form, "Advanced Information" and "Manage Teammates" do not use the section top line or the title bottom line; the management operation entity itself retains a single-layer border.
- Sibling lists are only separated by a single layer of shared row components, and the parent container and section header must not have the same boundary line repeatedly.
- Role import is a form filling path, not an independent configuration item or persistence entry. The import pop-up window "Apply" only writes the name, description and system prompt words to the current data draft and enters an unsaved state; only the "Save changes" at the top of the page can be submitted to the server.
- Canceling the import must not change the current data form; if the save fails, the imported draft must be retained, allowing the user to correct and try again, and cannot form a mixed state of "the role has been saved, but other fields have not been saved".
- Deletion must comply with server-side reference verification; protected teammates will not be deleted.
- The menu in the upper left corner of the private chat provides renaming shortcut items, settings and opening context. The setting entry does not depend on whether the model has been configured.

## Model

- Model is a core required configuration. Show a fix prompt above Composer consistent with the channel when not configured or not runnable.
- Explicit selections by teammates take precedence over workspace defaults; subsequent changes to the default model will not overwrite existing explicit selections.
- Think mode, model and permission controls use the same Field/Select font size and gray level, without using obtrusive black selection blocks.
- The model selector with the top binding state is the only display owner of the current model; the "Model ID/Model Service" summary is not repeated below it. When distinguishing routes with the same name, the selection item displays "Model·Address", and the detailed configuration is unified into the model workbench.
- The selection is retained if the save fails; references are checked by the model workbench when deleting the model, and unexplained dangling configurations cannot be left.

## Channels

- The list only manages which channels the current teammate joins, and does not cover the Ling Agent model or other member models of the channel here.
- Use compact rows for searches, current membership, and add/remove actions; descriptions are not repeated for list changes after success.
- Channel archives, missing or restricted permissions continue to show abnormalities and do not display normal healthy nonsense.

## Skills

```text
[搜索技能或用途] [全部技能]
技能                     说明                         使用
```

- Only skills that are not archived and currently bindable are displayed; source, Skill ID, checksum, path and technical strategy do not enter the list.
- Searches for matches on name, description, and user-visible tool name. Normal skills do not display the "executable" label, but only "Need to Process" when abnormal.
- Switch instantly binds/enables, re-enables or disables and retains configuration; full row opens for details.
- The details only show the name, description, whether the current teammate is using it, exception blocking, and the default collapsed tools/confirmation rules.
- Import, archive, and skill editing belong to the skill library; unbinding is in details. Empty state only provides one "go to skill library".
- The natural height of the list, scrolling internally after exceeding the available window, does not set a fixed maximum height or permanent scrollbar gutter.

## Tools And Permissions

- "Available capabilities" and "Default execution scope" are displayed by default, and the status is "Available/Confirm before use/Restricted".
- Do not display repeated technical information, raw allow/ask/deny, required actions or default permission jump buttons.
- "Go to Process" only appears if permissions are missing or blocked by the workspace; workspace defaults are still managed by Settings.
- MCP only appears when the current teammate does have Server, authorization or exception, and is integrated with the permission summary, and does not create an empty page for ordinary users.
- When there is currently no teammate-level secure write interface, it remains read-only and does not require disabled Switch to pretend to be editable.

## Presentation

- The content has a natural height and scrolls internally after it exceeds the window; no gray description is used to fill the page.
- Teammate private chat is the high-frequency core entrance on the left. Navigation to enter teammates uses non-blocking switching, and the current stable page is retained until the module is ready; enter teammates from other pages or in
  When switching between teammates, data continues to load in the background, but short-lived full-page or message area Loading must not be displayed; the "no message yet" false empty state must not be displayed before the request is completed.
- The left navigation also complies with the stable projection contract of [AppShell, Sidebar and Global Navigation](01-app-shell-and-global-navigation.md); teammate details are loaded,
  Setting saves or background refreshes must not change the Sidebar's number of slots, list structure, or loading presentation.
- Message snapshots must be bound to workspaces and teammate identities. The first frame after the switch must not display old teammate messages under the new teammate title; first entry into the workspace or workspace path
  Also maintains a stable session shell when changing, only showing the error status attributed to the current teammate in the event of a real failure.
- Header, form, list and confirmation dialog maintain the same information level under Light/Dark, `1440x960`, `1280x800`.
