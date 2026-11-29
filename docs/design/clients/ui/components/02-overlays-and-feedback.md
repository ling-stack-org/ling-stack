# Floating layer and feedback

Status: active UI2 component contract
Owner: `@ling-stack/ui-react` overlays and feedback
Last verified: 2026-10-28
Code anchors: `packages/ui-react/src/overlays/`, `packages/ui-react/src/feedback/`
Test anchors: `packages/ui-react/test/primitives.test.ts`, `apps/web/e2e/ui2-dialog-controls.spec.ts`, `apps/web/e2e/theme-background-hardening.spec.ts`

This contract covers Dialog, Drawer, Popover, Tooltip, Menu, Toast and InlineFeedback.

## Overlay

- Dialog handles blocking confirmation or short process; Drawer handles details that can be switched with list selection; Popover/Menu handles anchored options.
- Only one primary overlay is opened by the same user action. Close restores trigger focus, Esc closes non-destructive surfaces.
- Portal uses shared hierarchy and collision detection; when the content exceeds the view window, the body scrolls internally and the header/footer is fixed.
- Closure can be prevented during destructive busy, but progress and failure recovery must be shown; browser `confirm()` is prohibited.
- Tooltips only supplement icon or thumbnail information and do not carry the unique instructions needed to complete a task.

## Feedback

- Toast is used for results that are short-lived, cross-local, but do not need to stay; if the sharing is successfully used, it will automatically disappear in 3 seconds by default, and will be paused according to the sharing rules when hovering/focusing. Setting operations such as background saving and restoring defaults reuse the unique global Toast and stable scope deduplication. You cannot create a permanent success status or feedback timer in the Feature.
- InlineFeedback belongs to a specific object, field, or operation, and the failure and blocking persist until resolved or retried.
- There are no permanent reminders for normal health status; warnings, approvals, blocks, and statuses requiring user action are continuously visible.
- The raw error, request ID, provider payload and path enter the collapsed technical details and do not enter the default prompt.
- The same action owner uses stable keys to remove duplicates; old requests must not overwrite new request results.

## Accessibility

Dialog/Drawer locks the focus, Menu uses the direction keys, Toast/Feedback uses appropriate `status` or `alert` to avoid repeated broadcast of the same status.
