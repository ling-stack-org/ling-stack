# i18n and product copywriting

## Ownership

`@ling-stack/ui-react` does not import Web i18n. All visible labels, close/dismiss labels, errors and empty states are controlled by
Passed in by the caller. The web adapter provides common translation defaults.

## Product Copy

- Prioritize results, impact and next steps.
- Do not display internal enumeration, transport, adapter, slice or raw provider responses.
- Technical details go into the fold, and the default copy should still be understandable.
- Success feedback is short-lived; blocking errors persist until fixed or closed.
- Danger acknowledgments specify what is removed, what is retained, and the consequences of irrecoverability.

## Runtime Error Localization

Runtime errors must be converted to structured product errors at the web call boundary. Daemon, browser, or vendor
Dynamic `Error.message` is displayed directly as the main copy:

- Strictly follow the three-stage matching of stable error code, HTTP status and transport type, and limited message characteristics; subsequent stages must not overwrite the judgment of the previous stage.
- The main copy uses the current language to describe the results, impact, and next steps; unknown errors use the localized copy of the current operation.
- The original response is saved in `technicalMessage`, only goes into the default collapsed "Technical Details", not as an i18n key.
- `DomainError` and local operation results must carry product copy and technical details separately and cannot be mixed through one `message` field.
- Only one feedback owner is retained for the same error; pages, dialog boxes, inline feedback, and toasts must not be displayed repeatedly.
- In-dialog operations return locally structured errors, and a new failure must not be identified by comparing localized text.
- When the remote operation is successful and the subsequent local cleanup fails, a partial success warning must be displayed, and the completed operation must not be mistakenly reported as a failure.

Web uniformly uses `toProductError(error, t, context)` to complete the above conversion. New features are not allowed to be added and directly displayed
The path of `error.message`; when maintaining existing modules, gradually migrate according to its feedback owner.

## Consistency

- Chinese and English are not allowed to be mixed on the same page, except for product names and model names.
- Chinese and English must express the same action and consequences, not just the number of keys.
- Unreferenced keys will be cleared synchronously when deleting the UI.
- Tooltip and ARIA names must also pass i18n.

## Terminology

Unified use: model workbench, AI teammates, Council Workspace, automation, media tasks, media production,
Work Board, Run Diagnostics, Skill Library, Archived Projects. Old terms can only appear in historical documents or diagnostic details.
