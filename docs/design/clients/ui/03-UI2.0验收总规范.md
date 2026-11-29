# Ling UI 2.0 Acceptance Specification

## Status Levels

- `designed`: the contract is defined but a reachable implementation does not exist yet.
- `implemented`: code is connected, but real browser or target-platform evidence is
  incomplete.
- `verified`: the current Web feature passes this specification.
- `release-ready`: the target packaged Desktop platform passes the release checklist. Web
  `verified` cannot establish this level.

## Definition Of Done

A feature may be marked Web `verified` only when all of the following are true:

1. It uses a shared primitive or has explicit ownership in a domain component.
2. Default, loading, empty/no-result, success, warning, error, stale, long-content, and
   destructive states are reachable.
3. `zh-CN` and `en-US` have equivalent semantics without leaking raw IDs, paths, or internal
   errors.
4. All built-in themes pass readability and layout checks. Themes change only approved
   component appearance and do not change control height, hit areas, or business semantics.
   New components and modules satisfy the [theme integration contract](../component-theme-presentation.md).
5. At `1440x960` and `1280x800` there is no horizontal overflow, occlusion, or truncated
   action.
6. Keyboard behavior, focus restoration, ARIA, Esc, and reduced motion follow the contract.
7. Relevant unit and E2E tests pass, with no new real-browser console or pageerror issue.
8. UI changes receive browser interaction checks and screenshot review. Evidence belongs in
   CI or Release artifacts instead of the design directory.

## Visual And Content

- The first screen identifies the current object, the state requiring attention, and the
  single primary action.
- Do not use repeated headings, walls of explanation, nested cards, stacked color states, or
  refresh controls without a task value.
- Hide normal states and zero counts by default. Keep errors, approvals, and blocks visible.
- Buttons, icons, text, and inputs at the same level share a baseline. An IconButton hit area
  is at least `32x32px`.
- Tables, lists, Canvas, Inspector, and Dialog each have one scroll owner. Do not create a
  fixed empty gutter or document-level horizontal scroll.
- Dark themes use layered dark gray instead of broad pure black surfaces over panels, tables,
  inputs, or Settings pages.
- Truncated long text provides complete accessible information. Text is not vertical, does
  not overlap, and does not push actions outside the container.

## Interaction And Feedback

- Dialogs and Drawers lock focus and restore the trigger on close. Busy destructive actions
  block duplicate submissions.
- Menu, Tabs, SegmentedControl, and list selection have correct keyboard semantics.
- A Tooltip does not carry the only information needed to complete a task.
- Toasts are for brief results. Fields, objects, blocks, and failures use scoped
  InlineFeedback.
- Loading affects only the initiating action. Refresh keeps old data visible, and late
  responses cannot overwrite a newer object or request.
- Disabled states explain their reason. Save, conflict, and network failures must not clear
  user input.
- Hover does not change the background of ordinary AI text. Warnings, approvals, and status
  cards do not require hover to remain visible.

## Motion And CSS

- Use motion tokens. Do not use `transition: all`, shakes, bounces, list stagger, or
  decorative loops.
- Fast reversals use the last input. Expand and collapse do not cause a second animation or
  layout jump.
- Reduced motion removes translation, scale, pulse, shimmer, and smooth scroll.
- Features do not target `.ling-ui-*` internals or branch on a concrete theme or Profile ID.
- New colors come from semantic tokens. Do not add escape-hatch z-index values, unlayered
  global CSS, or duplicate dark overrides.
- A production CSS file is limited to 800 lines. Split it by responsibility when it grows
  beyond that size.
- Shared component default and interaction appearance has one owner. Page overrides,
  hard-coded radii or shadows, and variable masking do not count as theme adaptation. New
  parameters need a general default and a real consuming component.

## Theme And Desktop

- Themes may change semantic tokens, approved component radii/borders/shadows/materials,
  Desktop surfaces, and artwork. They do not change layout, copy, logos, icons, or state
  machines.
- The first-frame theme dataset, computed tokens, and native color scheme agree. Failure
  falls back atomically.
- Only official built-in themes are currently reachable. Quick, Generate, Advanced, and
  imported themes are not product capabilities. Historical security tests do not reopen
  those entry points.
- Custom image and video backgrounds are an independent preference validated by the
  [background contract](../plans/theme-background-hardening-plan.md). Ordinary workspace
  backgrounds may be visible while text and protected surfaces remain readable.
- Check Light, Dark, Breeze, Night, Ocean, and Journey with and without backgrounds for new
  modules. Switching must not retain styles from the previous theme or lose draft, focus, or
  scroll state. Compare computed styles for affected conversations, channels, and private
  chats.
- Record token integration, feature acceptance, and user art approval separately. The
  contract does not imply that lint covers every page. Add the required interaction and
  screenshot evidence.
- Mark native Desktop publication only for capabilities that are actually complete.
- Packaged Desktop also verifies restart persistence, signing, DPI/high contrast, reduced
  transparency, window chrome, PiP geometry, IPC failure recovery, and native assistive
  technology.

## Hard Stops

- Adding or changing API, database, permission, approval, security, provider authority, or
  runtime state-machine behavior for a visual migration.
- Storing authoritative business state in localStorage.
- Restoring imperative overlays, browser `confirm()`, remote Iconfont, or ordinary-operation
  PNG/emoji icons.
- Using a Web screenshot to claim Windows/macOS packaging, signing, or real Computer Use
  acceptance.
