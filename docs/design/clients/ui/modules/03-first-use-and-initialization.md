# First use and initialization

Status: Web implemented; packaged Desktop restart remains a release gate

## Product Decision

Flexible boot is used for the first time: it will automatically appear when the first configuration is not ready, but the user can skip it without locking the product. Boot only helps build available
workspace and the first chat model, the old channel/task/run wizard will not be resurrected, nor will `ViewId` be added.

## Trigger

Only after the status of daemon, workspace and provider is stable for the first time can it be judged whether to open it or not. Any of the following situations require guidance:

- workspace is not available;
- daemon is currently unavailable;
- There is no checked chat model.

Brief loading, background refresh and network jitter must not trigger Dialog flash. Remain silent when there are already runnable workspaces and models.

## Persistence

`ling-first-run:v1` is a versioned client UX preference that only saves `skipped|completed`, optional workspace identity and time,
Does not save secrets or authoritative business state.

- Skip and completion are preserved across page refreshes; this session is still allowed to continue if localStorage is unavailable.
- v1 is globally effective for the current product version and will not be automatically interrupted when switching workspaces.
- Future destructive boot changes use the new version key and do not tamper with old records.

## Flow

1. Workspace: Shows whether the current directory is available and provides existing fixes or processing later if missing.
2. Model: Displays whether a runnable chat model exists; if missing, navigate to the model workbench and do not copy the configuration form.
3. Check: Summary readiness, can be retried, completed or skipped.

There is only one main action per step. Advanced/raw error collapses; failure stops at the current step and retains input. Close, Esc and "Tell you later"
into the same skip handler.

## Stepper Layout

- Under normal Desktop Dialog width, step icons and labels are fixed according to the content width, and the connecting lines only consume the remaining space between labels;
  Connectors must not squeeze the label by a fixed percentage width.
- A step label is an indivisible readable unit. Chinese characters must not be arranged vertically word for word, and other languages should not be caused by connectors occupying space.
  Narrow character-by-character columns.
- When the actual available width is insufficient, switch to a compact vertical step list; each label itself still maintains the normal horizontal word order, and the Dialog and page must not
  Produces horizontal scrolling.
- The step layout must cover all locales supported by the product, but does not write special cases for individual languages or reduce click and icon sizes.

## Acceptance

Verify auto-open, stable loading, skip cross-refresh, silence configured, model workbench repair navigation, Esc/Focus Recovery, Light/Dark,
`1440x960`, `1280x800`, and verify that the step text in Chinese and long label languages will not be pressed into vertical columns. Desktop renderer reusable
Same contract, but packaged restart is still accepted by release manifest.
