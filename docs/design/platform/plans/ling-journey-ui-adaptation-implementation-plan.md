# Ling Yuanxingwenjian UI visual adaptation design implementation plan

Status: P0–P6 basic color matching, background and function checks have been completed; on 2026-10-28, the Composer page appearance coverage has been cleaned up, and the native implementation and verification of shared components and Journey refinement have been completed, pending user art review. The [Shared Component Contract](../../clients/component-theme-presentation.md), [Segmented Implementation Plan](../../clients/plans/component-theme-presentation-implementation-plan.md) and [Verification Record](../../clients/plans/component-theme-presentation-validation.md) are used as the basis for the current increment; the old acceptance records below only prove the old version. The real daemon is offline; the Desktop installation package acceptance is still pending.

2026-10-27 Subsequent reinforcement: text reading protection, shared playback strategy, composition preference for each topic and latest acceptance are taken over by [Reinforcement Implementation Contract](../../clients/plans/theme-background-hardening-plan.md). The old screenshots and test numbers of P0–P6 in this article are retained as historical evidence and are not used as acceptance results of the modified source code.

Owner: theme and presentation delivery track\
Last verified: 2026-10-27
Document type: UI visual design contract and staged implementation plan\
Related: [Traveling to Ask the Sword Theme Design Contract](../ling-journey-theme-design.md), [Scene Theme and Background Implementation Plan](full-window-theme-background-implementation-plan.md), [Unified Theme Contract](../../clients/theme-background-motion-contract.md), [Acceptance Matrix](full-window-theme-background-acceptance-matrix.md)

Code and test anchors: `packages/ui-react/src/styles/themes/built-in-themes.css`, `packages/ui-react/src/styles/theme/`, `apps/web/src/styles/theme-background.css`, `apps/web/src/styles/conversation-home.css`, `apps/web/src/styles/shared/conversation-composer-slots.css`, `apps/web/src/app/AppPresentationSurfaceBridge.tsx`, `apps/web/e2e/full-window-background.spec.ts`

## 1. The gap between goals and current situation

`ling-journey` cannot just be expressed as "normal Ling Stack interface plus a background image". Users should be able to feel at the first glance that: the background master image, sidebar material, top bar hierarchy, Composer shape, button accent color, selected state, pop-up layer and settings page belong to the same Yuanxingwenjian visual system.

The current version is complete:

- The static master image serves as the official `SceneArtwork` full-window environment layer;
- The semantic tokens of dark blue, gray blue, and warm gold;
- Transparent materials and readability fallback for sidebars, topbars, and main workspaces;
- Home Composer's theme panel color and drag-and-drop focus border;
- Theme card thumbnail, selected state, protected routing background, environment layer exposure of the automation workspace and user-defined media overlay.

Completed theme recognition goals in this round:

- The sidebar, topbar, compact rail, and right dock have unified ink surfaces, borders, group spacing, and interaction states;
- Composer has used L3 solid background, theme outline, unified tool grouping and warm gold main operation;
- Button, Input, Select, Tabs, Badge, Card, Table and Dialog, Popover, Menu, Toast, Tooltip have consumed shared travel material variables;
- The settings page, theme card and background settings page already use the same set of hierarchy, border, selection and focus state languages;
- Chromium comparison screenshots distinguish Journey from Ling Dark without looking at the DOM/CSS.

This solution only solves the UI visual expression and presentation layer boundaries, and does not change the layout business semantics, permissions, session state, execution state, model binding, logo, icon semantics or data model.

## 2. Visual principles

### 2.1 The four visual words of A Journey to the Sword

| Words | UI Performance | Disabled |
|---|---|---|
| Ink | Deep ink blue solid background, low contrast layering, thin border | Large area of pure black, thick black card, luminous strokes |
| Fog | Low-intensity transparent layer, continuous background show-through, soft shadows | Each panel individually cuts the background, strong blur, glass reflection |
| Sword | Warm gold focus, main operation, short-term emphasis | Large area orange gradient, continuous flashing, game-like explosion light |
| Far | White space in the center, right visual center of gravity, restrained density | Stack controls on characters and sword lights, horizontal decorative stripes |

### 2.2 Material level

All UI surfaces belong to the following five layers, and the transparency cannot be determined by the component itself:

| Layer | Name | Purpose | Background Behavior |
|---|---|---|---|
| L0 | Scene | Static master image environment layer | Only loaded once by `WorkspaceBackgroundLayer` |
| L1 | Ambient | The environment layer of the main workspace and top bar | Allows the master image to show through, is responsible for the atmosphere, and does not carry small text |
| L2 | Shell | Sidebar, navigation, workspace border | Translucent ink surface, interactive state is protected with local solid color |
| L3 | Content | Composer, text, code, tables, settings | Opaque semantic surface to ensure reading and operation |
| L4 | Overlay | Dialog, Popover, Menu, Toast, Tooltip | Opaque or highly opaque overlay, using uniform shadow and border |

### 2.3 First screen perceptibility standards

1440×960 home page screenshot must meet the following requirements:

1. The sidebar and the main workspace are obviously made of the same dark blue material, but they are not a whole blackboard;
2. Composer has separate theme container shapes and warm gold master operations;
3. The sidebar selection, theme card selection and focus state use the same cool blue gray/warm gold language;
4. The top bar, buttons, quick entry and status prompts no longer use the neutral gray appearance of the base theme;
5. The background characters and the red dead zone are still on the right, and the title, Composer, and main actions are in the safe area;
6. When comparing screenshots for the first time, reviewers don't need to zoom in or read CSS to tell that the UI has been themed.

## 3. Token and semantic contract

### 3.1 Existing topic tokens continue to be the only source

The underlying semantic token of `ling-journey` continues to be provided by `built-in-themes.css`. Components must not read the `ling-journey` theme ID, nor write the background image color directly.

| Semantic Group | Current Value | Primary Consumer |
|---|---|---|
| `background.app` | `#0d141c` | L0 fallback, page basic color |
| `background.panel` | `#111c27` | L1, Composer, text container |
| `background.elevated` | `#182531` | L4 floating layer, menu, Toast |
| `background.subtle` | `#1b2a38` | hover, weak grouping, secondary controls |
| `background.pressed` | `#24384b` | Deep state of pressed, selected |
| `background.sidebar` | `#101923` | L2 sidebar, navigation rail |
| `text.strong/default/muted` | `#eef3f5` / `#d2dde2` / `#9babb4` | Title, text, auxiliary description |
| `border.default/strong/focus` | `#2b3c49` / `#48606f` / `#c49a63` | Container, emphasis border, keyboard focus |
| `action.accent` | `#c49a63` | Main button, send, topic selection border |
| `action.selection` | `#304556` | Sidebar selection, list selection, theme card active |
| `status.*` | Grey-blue, turquoise, amber, dark red | Status prompt, do not borrow the red crack in the background |

### 3.2 New display layer variables

If the basic token cannot express the component material, new variables can only be placed in the shared presentation layer and maintain topic-independent semantic naming:

```css
--ling-surface-ambient-alpha
--ling-surface-shell-alpha
--ling-surface-content-alpha
--ling-surface-border-subtle
--ling-surface-border-emphasis
--ling-surface-shadow-shell
--ling-surface-shadow-overlay
--ling-control-radius
--ling-control-height
--ling-focus-ring
```

`ling-journey` can provide values for these variables, but business components can only consume variables, and `data-ui-theme="ling-journey"` selectors or Journey exclusive classes cannot appear.

### 3.3 Contrast and transparency

- Keep text and small text at least 4.5:1; meaningful icons, borders, and focus at least 3:1.
- L1/L2 transparency is calculated by the resolver of `background-material.ts` and is not covered by the screenshot visual manual adjustment.
- L3/L4 is opaque by default; the background image does not participate in the contrast judgment of text, code, input, form, approval and settings.
- `prefers-reduced-transparency`, forced-colors, narrow window or resource exception, L0/L1/L2 fall back to token-only real bottom.

## 4. Component adaptation matrix

### 4.1 Application shell

| Region | Target Effect | Implement Action | Code Boundaries |
|---|---|---|---|
| Left sidebar | The ink color is translucent, the level is clear, and the selected state looks like a partial ink surface | Adjust the sidebar padding, group spacing, line height, active border and hover background color | `apps/web/src/styles/theme-background.css`, sidebar styles |
| Top bar | Continuous with the background, no transverse white lines | Unify the L1 materials and boundaries of titlebar, window controls, and workspace headers | `DesktopWindowChrome`, presentation bridge |
| Workspace boundary | The background naturally enters the main canvas, and the content still has front and rear layers | Use ambient surface to replace the default app background and retain the content frame | `AppPresentationSurfaceBridge`, workspace styles |
| Collapse sidebar rail | Still recognize current area and focus | Use L2 background, warm gold focus ring and cool blue and gray pressed | compact rail styles |

### 4.2 Home page and Composer

| Area | Target Effect | Implement Action |
|---|---|---|
| Home page title | Echoing the distant composition, clear but not suppressing the mountain gate | Maintaining the central safe zone, increasing the theme text level and soft dark protection |
| Composer outline | A theme container that is visible at a glance, instead of the default white/black card | Unified rounded corners, borders, L3 solid background, low-intensity shadow and top and bottom white space |
| Composer input area | Quiet, spacious, supports long text | Cancel meaningless dividing lines, retain clear placeholder, focus and error boundaries |
| Composer bottom tool | Like a set of gathered scabbard tools, unlike scattered default buttons | Unify icon button size, spacing, hover, disabled, drop-down arrow and text color |
| Send button | Nuanjin is the only clear main operation | `action.accent` / hover / pressed / disabled four-state complete definition |
| Attachments and drag-and-drop | Themed without particle noise | Use warm gold short edges and theme focus borders, reduced-motion to retain static borders |

### 4.3 Common controls and content

| Components | Vision Processing |
|---|---|
| Primary / Secondary Button | Primary warm gold solid bottom; Secondary dark blue solid bottom; both share height, rounded corners and focus ring |
| IconButton | Bottomless by default, hover uses `background.subtle`, pressed uses `background.pressed` |
| Badge / Status | Only use semantic status colors; background dead zone red does not enter success, warning or error tokens |
| Tabs / Segmented Control | Select to use a cold blue-gray local bottom, and use a 1px warm gold line for the active indicator |
| List Row / Sidebar Row | Transparent by default, hover has a slight ink surface, selected has a partial solid background, and does not highlight the entire row |
| Card / Table | L3 solid bottom, thin border, short shadow; table header uses `background.subtle` |
| Code / Terminal | `background.code` Solid background, retaining monospaced fonts and scrolling, not blending with the background |
| Alert / Inline Feedback | The semantic color comes from status tokens, the border and icon are unified, and the red color of the picture is not directly taken |

### 4.4 Pop-up layers and settings

- Dialog, Popover, Menu, Tooltip and Toast use `background.elevated`, `shadow.overlay`, `border.default` uniformly.
- The settings page retains the theme background, but the theme card, setting card, range slider, button and description text use solid or partial semantic materials and the same set of warm gold/cold blue and gray status language.
- The theme card retains the master image thumbnail and adds clear active border, selected mark, hover spotlight and keyboard focus.
- The background settings page displays both "current theme default screen" and "user-defined overlay" to avoid users from mistakenly thinking that background settings will change the theme token.

## 5. Interactive state contract

Each interactive control implements at least the following states:

| Status | Performance | Readability Boundaries |
|---|---|---|
| Default | Dark blue/transparent base, weak border | Do not use continuous glow |
| Hover | `background.subtle` + slightly enhanced borders | Does not change text size or layout |
| Focus-visible | Warm gold 2px ring or equivalent high contrast border | The keyboard is visible, not just color |
| Pressed | `background.pressed` + accent reduction | No displacement jitter |
| Selected | Cold blue-gray partial bottom + warm gold thin edge | Can't just show a small color dot |
| Disabled | Reduce contrast but retain structure | Not using full transparency causes the control to disappear |
| Error / Warning | Semantic dark red/amber | Not borrowing the background crack color causing misreading |
| Loading | Only displayed in the control that initiates the action | Do not let the entire page become busy |

## 6. Implementation phase

### P0: Visual baseline and contract freeze

deliver:

- 1440×960 screenshots of the default theme of the home page, normal session, settings page and a pop-up layer;
- Comparison screenshots between the travel theme and `ling-dark`;
- Review records of token, material layer, component matrix and state matrix in this document;
- Make it clear which areas are allowed to show through the background and which areas must be solid.

Completion conditions: Reviewers can indicate the L0–L4 layer corresponding to each UI area, no longer using "looks the same" as an acceptance criterion.

### P1: Presentation token and material layer

Scope of changes:

- `packages/ui-react/src/styles/themes/built-in-themes.css`;
- `packages/ui-react/src/styles/foundation-tokens.css`;
- `packages/ui-react/src/theme/presentation/`;
- `apps/web/src/styles/theme-background.css`;
- `AppPresentationSurfaceBridge` and background material resolver.

Delivery: Added shared material variables, unified borders/shadows/rounded corners/control heights, and all existing themes can still fall back to the original vision.

### P2: Shell adaptation

Scope of changes: sidebar, topbar, compact rail, workspace header, right dock.

Delivery: Sidebar grouping, navigation row, active status, top bar and workspace boundary form the same level; the continuous relationship between the sidebar and the background can be clearly seen in the 1440×960 screenshot.

### P3: Home and Composer adaptation

Scope of changes: `ConversationHome`, `NormalConversationComposer`, composer slots, quick entry, attachments and drag-and-drop feedback.

Delivery: Composer features themed containers, clear tool groupings, warm gold master actions, and complete states; the input area is uninterrupted by background characters, red dead zones, or sword lights.

### P4: Adaptation of general controls and Overlay

Scope of changes: ui-react Button, IconButton, Input, Select, Tabs, Badge, Status, Card, Table, Dialog, Popover, Menu, Toast, Tooltip.

Delivery: After the theme is switched, the control color, level, selected state, focus state and floating layer shadow will be consistent; the business components will not add theme ID branches.

### P5: Settings and theme selector adaptation

Change scope: `InterfaceThemeSettings`, `InterfaceBackgroundSettings`, theme picker, range slider, setting sections.

Delivery: The settings page has a complete theme hierarchy; the theme card and home page use the same static master image; users can distinguish between "theme default background" and "personal overlay background".

### P6: Visual acceptance and regression

Delivery screenshot:

1. 1440×960 travel theme homepage;
2. 1440×960 Ordinary conversation on the theme of traveling;
3. 1440×960 Composer focus / selected / error;
4. Sidebar expands, collapses rail, right dock;
5. Theme settings page and background settings page;
6. Dialog, Popover, Toast, Menu;
7. `prefers-reduced-motion`, forced-colors, narrow window and protected routing.

Each screenshot is bound to theme, viewport, system appearance, background source, transparency and commit SHA; while logging console/page errors and key elements computed style.

## 7. File-level implementation checklist

### 7.1 ui-react

- `packages/ui-react/src/styles/themes/built-in-themes.css`: Complete Journey's material variables and control semantic values.
- `packages/ui-react/src/styles/foundation-tokens.css`: Declare shared radius, height, focus ring and shadow variables.
- `packages/ui-react/src/styles/controls/*.css`: Check the status override of Button, IconButton, Input, Select, Tabs.
- `packages/ui-react/src/styles/overlays/*.css`: Unify L4 floats and shadows.
- `packages/ui-react/src/styles/theme/theme-picker.css`: theme card status and static master image thumbnail.
- `packages/ui-react/src/theme/presentation/`: Extend surface/material profile without passing in any theme CSS.

### 7.2 Web

- `apps/web/src/styles/theme-background.css`: Only responsible for L0–L2 background and protection fallback, and does not carry component business styles.
- `apps/web/src/styles/conversation-home.css`: Home page title, quick entry, Composer frame layout.
- `apps/web/src/styles/shared/conversation-composer-slots.css`: input area, tool area, drag and drop, attachment status.
- `apps/web/src/app/AppPresentationSurfaceBridge.tsx`: Select presentation policy for route/surface.
- `apps/web/src/features/settings/InterfaceThemeSettings.tsx`: Topic card and topic description.
- `apps/web/src/features/settings/InterfaceBackgroundSettings.tsx`: Background default/override relationship and slider.

### 7.3 Verification

- `apps/web/e2e/full-window-background.spec.ts`: Scene background and resource boundary assertions.
- `apps/web/e2e/ling-journey-ui-visual-acceptance.spec.ts`: Journey UI-01–UI-12 visual and state assertions and screenshot evidence.
- `apps/web/e2e/dark-photo-visual-acceptance.spec.ts`: Supplement Journey homepage, Composer and sidebar screenshots.
- `packages/ui-react/test/styles.test.ts`: token integrity, contrast, status, and no-subject-ID branch checks.
- `packages/ui-react/test/theme-registry.test.ts`: Manifest, presentation profile and fallback checks.

## 8. Local implementation checkpoint (2026-10-27)

P1–P6 have completed local implementation and Web Chromium acceptance in the `gansx/theme-background` working tree:

- The presentation token has entered `foundation-tokens.css`, `ling-journey` provides material transparency, border, shadow, control fillet/height and focus ring values; Button, Form Control, Tabs, Menu, Popover, Dialog, Toast, Data Display and Theme Picker all consume shared semantic variables.
- Shell has been connected to the unified border/shadow of the sidebar, workspace, and right panel. Sidebar active items and focus items use local ink surface and warm gold focus; when the background is ready, the material resolver still determines the actual exposure ratio.
- Home page and ordinary session Composer have unified the outline, L3 solid background, tool area grouping, warm gold send button, drag and drop border and shortcut entry; the theme card, background editor, slider and grouping panel of the settings page continue to use the same status language.
- No business components have been branched to `ling-journey` ID, and no sessions, permissions, models, drafts, or upload state machines have been changed.

Local verification results (2026-10-27):

```text
@ling-stack/ui-react test       82/82 passed
@ling-stack/web typecheck:ci    passed
@ling-stack/web lint            passed
@ling-stack/web build           passed
Playwright full-window + pilots 25 passed, 1 skipped
check:docs                      399 Markdown files passed
```

Real Chromium check completed Journey UI-01–UI-12: Covers homepage, normal session, Composer default/focused/selected/error, sidebar expansion with compact rail, right dock, Menu, Dialog, Popover, Toast, set solid bottom, forced-colors, reduced-transparency, narrow window and horizontal overflow; both specifications passed, console/page errors are 0. Journey vs. Ling Dark comparison screenshots, various state screenshots, and computed-style/overflow evidence have been pinned to `.ling-stack/acceptance/ui-browser/2026-10-27/journey-ui/`. Toast acceptance uses the actual Personalization tone save process and confirms that the mock daemon workspace status has been saved as `friendly`.

P6's current closed scope is Web Chromium Visual Acceptance. Desktop installation packages, macOS/Windows signature packages, real Finder/Explorer cross-window drag and drop, long-term media performance, and real model execution still belong to the S4 platform threshold and cannot be replaced by this browser fixture.

## 9. Acceptance threshold

### S1: Visual contract is reviewable

- Tokens, material layers and component matrices are frozen;
- There should be at least one static comparison screenshot of the homepage and settings page;
- Business components do not read topic IDs;
- Protected surfaces and reduced-transparency fallback is explicit.

### S2: The core UI has theme recognition

- The side bar, top bar, Composer, quick entry, buttons and theme cards are all completed;
- Default/Hover/Focus/Pressed/Selected/Disabled/Error status is complete;
- The 1440×960 homepage is no longer judged as "normal UI + background image".

### S3: Full UI returns

- Common conversations, channels, right dock, settings, Dialog, Popover, Menu, and Toast all use the same material;
- console/page errors is 0;
- Chinese/English copy does not overflow, and narrow windows do not scroll horizontally;
- protected surfaces remain solid and readable.

### S4: Platform acceptance

- Web, macOS arm64/x64, and Windows signature packages are verified separately;
- Background layers, window chrome, native drag and drop, and system skins do not change the UI state contract;
- Performance and native/GPU memory evidence are tied to the same version.

## 10. Rollback and Undone Things

- When theme token or material parsing fails, fall back to the token-only surface of `ling-dark`/`ling-light` without blocking the session.
- When the static master image fails to load, it returns to `background.app` and does not generate temporary characters or runtime SVG riders.
- Custom videos are still an independent user capability and do not change the UI contract of the official static theme.
- At this stage, there will be no dynamic scenes, new character animations, remote themes, automatic color selection, or mobile-specific UI.
- Web theme UI acceptance for this document is complete; local Chromium evidence cannot yet be expressed as Desktop installer or cross-platform release acceptance.
