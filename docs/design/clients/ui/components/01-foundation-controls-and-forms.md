# Basic controls and forms

Status: active UI2 component contract
Owner: `@ling-stack/ui-react` controls
Last verified: 2026-08-03
Code anchors: `packages/ui-react/src/controls/`, `packages/ui-react/src/styles/controls/`
Test anchors: `packages/ui-react/test/primitives.test.ts`, `apps/web/e2e/ui2-form-controls.spec.ts`

This contract covers Button, IconButton, Input, Textarea, Select, Field, Checkbox, Radio, Switch and
Numeric controls. The specific TypeScript API is handled by `@ling-stack/ui-react` types and tests, and the document only retains cross-page semantics.

## Commands

- Button only expresses clear commands; primary, secondary, danger, silent and text buttons use the same variant.
- The familiar single action prioritizes IconButton and provides Tooltip and accessible label; the icon button does not add a decorative frame.
- loading automatically prevents repeated submissions, but retains the original width and label; the busy scope only covers the control that initiated the action.
- The reason for disabled must be available, it cannot just reduce the transparency.
- The default hit area is no smaller than `32x32px`, and the main command can use `36px` or `40px` height.

## Fields

- Field has label, description, error, required and control associations uniformly; the gray description of no value can be omitted.
- Input/Select does not leak raw IDs; options display user-understandable names and necessary auxiliary copy.
- Textarea can grow but is constrained by the maximum height of the page; long content scrolls inside the control without pushing away the fixed footer.
- Checkbox/Radio/Switch uses stable control cell. Switch/Checkbox is used for binary settings, and a small number of mutually exclusive options are used.
  SegmentedControl, use Select for long option sets.
- Error using copy, border, and `aria-invalid` at the same time. User input must not be cleared on failure to save.

## Ownership

Feature only combines controls, provides field data and verification, does not hit the `.ling-ui-*` internal class, and does not copy focus, disabled,
loading or portal behavior.
