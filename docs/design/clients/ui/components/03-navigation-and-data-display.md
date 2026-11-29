# Navigation and data display

Status: active UI2 component contract
Owner: `@ling-stack/ui-react` navigation and data display
Last verified: 2026-08-03
Code anchors: `packages/ui-react/src/navigation/`, `packages/ui-react/src/data-display/`
Test anchors: `packages/ui-react/test/primitives.test.ts`, `apps/web/e2e/ui2-feedback-data-display.spec.ts`

This contract covers Tabs, SegmentedControl, Badge, StatusIndicator, EmptyState, Spinner, Skeleton, DataRow,
Table and InspectorSection.

## Navigation

- Tabs switches horizontal pages of the same object; SegmentedControl switches a small number of instant views and cannot simulate command buttons.
- The current item is expressed by text, position, and status, not just color.
- Page-level switching, search, and summaries are outside the scroll area; lists and Inspectors each scroll internally when exceeded.
- Persistent Sidebar only consumes navigation targets and collection snapshots, and does not consume the details of the target page loading, mutation busy or lazy chunk
  state. Sidebar root node, partition node, row key, width, scroll position, and focus remain stable during view switching.
- Sidebar section count must not be replaced by Spinner or Loading copy during navigation; background refresh retains current count, only collection members
  Atomic updates occur only after real changes.

## Status

- Badge expresses a short label, and StatusIndicator expresses the real running or health status; the normal status is omitted by default.
- success, warning, danger, and info maintain fixed semantics, and Feature does not invent its own colors.
- Only when drafts, blocks, exceptions, etc. need to be identified, will the status be displayed next to the main information in the list.

## Data

- DataRow The entire row is responsible for selecting or opening details, and the action of leaving the current shell uses an explicit button.
- Table column widths are stably allocated according to information priority; names/descriptions gain flexible space, and operation columns are fixed and not obscured by scroll bars.
- InspectorSection displays user actionable information by default, and technical information such as source, ID, checksum, path, etc. is collapsed or omitted according to product needs.
- EmptyState only describes the current result and a valid next step, without repeating the page title or function introduction.
- Skeleton is only used for the first non-cache load; refresh retains old data, Spinner only appears in the actual busy owner, and the page level must not be
  busy owner promoted to persistent navigation.
- A small amount of content in the list is displayed at a natural height, and a floating scroll bar with a transparent track is used after the available window is exceeded.
