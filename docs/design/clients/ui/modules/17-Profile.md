# Profile

## Scope

Profile only handles user identity and usage summaries and does not show static previews or duplicate titles. The username is read-only and is not disguised as an input box.

## Surface

- The identity area is organized into a compact visual grouping of avatar, display name, and read-only username.
- Camera IconButton opens the local picture selection and cropping Dialog; the name uses a low-presence editing portal and inline Input.
- Use the summary to directly display real data; when there is no data, a compact empty state is displayed and no statistical card wall is generated.
- Use a stable Skeleton for initial loading, and cannot flash out the default user or false empty state first.

## State And Feedback

- Name editing, saving, failure, avatar upload, cropping, cropping save and using data loading have scoped state respectively.
- If the save is successful, use the only global Toast and disappear automatically; if failed, use Profile InlineFeedback and retain the input and old avatar.
- crop Dialog uses shared focus locking, Esc, outside dismiss and focus restore; prevents duplicate submissions on save.
- After the native file chooser is closed, the focus returns to the avatar entrance.

## Boundaries

- Profile does not change account identities, permissions, models, workspaces, or synchronization protocols.
- Chinese/English time, month and singular and plural numbers must be formatted by i18n and not spliced in JSX.
- Settings Profiles share data and component semantics with independent Profiles, but do not share fragile visual selectors.

## Acceptance

Override loading/empty/error/long data, name saving, avatar format failure, cropping cancellation/failure, Toast, keyboard, Light/Dark,
`1440x960`, `1280x800` and no document overflow.
