# Session-level full access confirmation

## Summary

Full access is "confirm once per conversation," not per message, nor is it a permanent authorization for the workspace. The current conversation started for the first time with
`full_access` displays the confirmation Dialog when initiating real operation; it can also be confirmed in advance when actively selecting in the permission menu. After confirmation, subsequent requests in the same session reuse the confirmation record and continue to follow the request.
Submit to daemon. After the page is refreshed, the renderer is rebuilt, or the client is restarted, the confirmed records are still reused in the same scope.

## Product Contract

- Ordinary conversations use thread as the session; when the thread has not been created yet, the current new conversation draft generation is used as the temporary identity, and the first message is bound
  thread must inherit the same confirmation.
- In a normal conversation, when the user actively selects `full_access` in the permission menu of the current conversation, the confirmation Dialog is first displayed; it is switched after the confirmation is successful.
  is `always + full_access`. If you cancel, the original two choices will be retained. Subsequent sending will no longer superimpose the second confirmation Dialog.
  When inheriting `full_access` from the workspace default, the confirmation Dialog is still displayed on the first real run.
- The channel consists of workspace, actual execution path, channel ID, canonical thread ID and policy version.
  The default session is confirmed independently with each named session. Reuse the session confirmation when returning to the same session and the path/policy has not changed.
  The new session draft will only transfer the same confirmation to the thread returned by the same creation key; the old root/branch scope will not be inherited in batches after upgrade.
- AI teammate private chat uses the current teammate direct conversation as the conversation; reconfirm after switching teammates.
- In the private chat of AI teammates, when the user actively selects `full_access` in the permission menu of the current conversation, the confirmation Dialog is first displayed;
  After the confirmation is successful, the default is switched, and the second confirmation Dialog will no longer be superimposed on subsequent sends.
- When the private chat of AI teammates inherits `full_access` from the default value of the workspace, it is not regarded as the user actively confirming the current conversation; the confirmation Dialog will still be displayed for the first real run.
- Reconfirm after the workspace execution path is changed, the default permission preset is changed, the authorization mode is changed, or the Approval Policy is updated.
- Confirm writes to Web/desktop renderer localStorage with unreadable scope digest, retaining up to the most recent 256 conversations; does not save path plaintext, keys, or permission tokens.
- Does not write to workspace settings, SQLite, or daemon; safely downgrades to reconfirmation if storage is unavailable or corrupted.
- Each full-access request still carries valid `PermissionConfirmation`; the daemon's full-access verification must not be skipped or weakened.
- After the current scope is confirmed, regular local tools such as `read`, `edit`, `write`, `bash` under the default policy will no longer open runtime approval pop-ups item by item.
- Agent/Skill's mandatory Approval Profile, external sending, deployment, credential operations and other independent security boundaries can still require approval; tools with clear `deny` in the workspace are directly blocked and will not be relaxed due to full access.

## UI Contract

- The menu long name is "Full Access" and the button remains "Full Access". The description and confirmation box are clear: after the user confirms, automatic approval and Full Access are enabled for this session; system permissions and Host denial rules are still valid. Configurations that are only `always` and are still restricted by the sandbox cannot be mistakenly marked as full access, nor can global default permissions be changed.
- Displays "Full Access" when not confirmed.
- The three types of sessions use a compact "Full Access" button. When the current scope is confirmed, "Full Access · This conversation has been confirmed" is displayed through the auxiliary name and tooltip.
- All three input boxes reserve only one permission entry; the independent sandbox configuration is located in settings and is saved as the default value of the current workspace. Request approval/help me approve to keep the sandbox, explicitly confirm full access before switching approval and sandbox at the same time; leave full access to restore the previous sandbox, and use the workspace default value when restoring historical sessions without previous values.
- This copy only states that the current session scope has been confirmed and does not represent permanent authorization of the workspace or all conversations.
- Dialog maintains file, network, and tool risk descriptions outside the workspace and explicitly confirms that they only apply to the current conversation.
- Unconfirmation does not send the message, create the run, or clear the draft.
- After actively selecting full access and completing Dialog confirmation, the corresponding confirmation status is updated immediately; when it is inherited only by the default value, it remains in the unconfirmed status.

## Invalidation

Any of the following changes generates a new confirmation scope:

1. Create a new or switch normal conversation.
2. Switch to an unconfirmed channel session; confirmed sessions are still looked up in their original valid scope.
3. Switch AI teammates.
4. The workspace cwd or channel actual execution path changes.
5. Default authorization/access/permission preset changes.
6. Approval Policy `updatedAt` changes.
The binding of the first message of a normal conversation from draft to thread is an identity upgrade of the same session and is not an invalidation condition.
The channel draft binds the canonical thread returned by the same creation key in the same way; for details, see [Multiple Sessions under Channel](channel-sessions-detailed-design.md).
Page refresh, renderer rebuild and application restart are no longer invalid conditions.

## Boundaries

- No changes to daemon route, public API, contracts, SQLite schema or full-access enforcement.
- No addition of "Always allowed", "Remember this workspace" or cross-session reuse.
- Channels, normal conversations, and teammate private messages are not merged into the same authorization scope.
- The three types of sessions complete this scope confirmation when full access is actively selected and reused in subsequent runs; when inheriting the default full access but not yet confirmed, they are still confirmed before the first real run.
- Runtime tool approval only appears if valid policies such as a more restrictive Agent/Skill Approval Profile still require `ask`; external actions and other specialized approvals continue to take effect independently.
