# Ling UI 2.0 Product And Architecture Contract

Status: active UI2 product and architecture contract
Owner: UI platform maintainers
Last verified: 2026-10-28 (theme and component appearance boundaries synchronized)

## Objective

UI 2.0 upgrades Ling from pages that implement their own controls and styles into a shared
product interface system for Web and Electron Desktop. The goal is a consistent visual
hierarchy, interaction model, state feedback, and accessibility contract across every page.

The contract covers the reachable Web main surface, Settings, the Desktop main window,
native startup recovery, current-session Computer Use controls, and the independent PiP
renderer. Historical view counts, CSS line counts, selector counts, and per-file migration
statistics belong in Git history and are not long-lived contract content.

## Product Principles

- **Quiet**: avoid marketing heroes, card walls, decorative gradients, and large headings
  without task value.
- **Compact**: controls, lists, and inspectors support sustained work without excessive
  empty space.
- **Scannable**: objects, state, primary actions, and items requiring attention use a
  stable grid.
- **Semantic first**: state what happened and what the user can do before exposing
  technical causes in details.
- **Collapsed diagnostics**: raw IDs, paths, hashes, metadata, transport, adapter, and
  checksum details are hidden by default.
- **Truthful feedback**: loading, disabled, failure, queued, and approval states reflect
  the real state.
- **Two surfaces**: Web remains clear and restrained. Desktop may add limited material
  treatment while shared components and semantics stay aligned.
- **Multi-window consistency**: the Desktop main window, PiP, and future utility windows
  use the same Theme Pack, icons, status, feedback, and keyboard contracts without a
  second visual implementation.
- **Continuous interaction**: clicks, expansion, switching, and dragging explain state
  changes and support reversal, interruption, and graceful degradation.
- **Independent theme packs**: Light and Dark are peer Theme Packs. System only resolves
  the selection.
- **Token-based theming**: themes change semantic colors, component radii, borders,
  limited shadows, and material treatment. Control height, hit areas, type size, layout,
  and business behavior remain stable.
- **Controlled presentation profiles**: a theme can select a Ling-built Presentation
  Profile for full-window backgrounds, blur, and fixed decoration slots. It cannot upload
  CSS or DOM or change business layout.
- **Official themes**: only built-in themes are product entry points. Historical Theme
  Compiler and generation implementations are not new product entry points. Theme work
  defines component appearance and backgrounds together.

## Visual Baseline

- Classic themes use neutral colors. Scene themes use approved semantic colors and
  component parameters. Success, warning, danger, and info always retain their meanings.
- Page sections do not use card borders by default. Repeated objects and actual tool frames
  may use containers.
- Cards, Dialogs, Drawers, Popovers, and Composers consume shared component parameters.
  Classic defaults and official-theme overrides belong to the
  [component theme contract](../component-theme-presentation.md), with no global `8px`
  maximum.
- Each task area has at most one primary action. Low-frequency actions belong in a Menu,
  Details view, or Inspector.
- Familiar operations may use icon-only controls when they provide a Tooltip, title, or
  accessible name.
- Ordinary UI icons use Lucide SVG. Brand, language, and content images follow the
  iconography document.
- The current Ling logo and favicon are not replaced, redrawn, recolored, or rescaled.
- Growing lists have a scroll boundary. Long titles truncate without squeezing actions.
- Gray explanatory copy adds a consequence, limitation, or recovery path. It does not
  repeat a title or field.
- Type size does not scale continuously with the viewport. Letter spacing stays at `0`.
- Motion uses the shared `120/180/240ms` tokens. Shakes, bounces, and decorative loops are
  not used.
- Themes may replace semantic tokens, approved in-app component appearance parameters,
  Desktop surfaces, and bounded local background resources. Arbitrary package CSS is not
  allowed.
- Presentation Profiles are implemented by shared packages. Theme Packs select approved
  Profiles and an intensity.
- `LingStackLogo`, the favicon, Lucide mappings, type size, spacing, control height, and
  hit areas do not change with a theme. Component radii are an allowed appearance parameter.

## Shared Architecture

```text
apps/web features ──> apps/web/src/shared/ui ──┐
                                               ├─> @ling-stack/ui-react
Electron renderer ─────────────────────────────┘            │
                                                             └─> Radix + Ling CSS

Desktop utility renderer ───────────────────────> @ling-stack/ui-react compact-window primitives
```

- `@ling-stack/ui-react` owns presentation, interaction, and styles. It does not own API,
  routing, i18n, or business state.
- `apps/web/src/shared/ui` handles translation, Provider wiring, and Web defaults. It does
  not duplicate component JSX.
- `conversation-ui-react` may depend on `ui-react`; `ui-react` must not depend on the
  conversation package.
- Radix appears only inside shared packages. Feature pages do not assemble Radix primitives
  directly.
- Desktop reuses components, tokens, and state semantics. Only window chrome and surface
  tokens vary.
- `@ling-stack/ui-react` owns the Theme Pack schema, built-in themes, registry, token
  mapping, and Presentation Profiles. Web/Desktop adapters own preference persistence,
  custom background storage, and media-task connections. Historical Theme Compiler,
  generation, and import implementations are not current product entry points.
- CSS uses explicit cascade layers. Legacy compatibility and removal rules belong to the
  [migration and compatibility contract](migration/README.md).
- Overlays, Tabs, Disclosure, Sidebar, Dock, and Terminal use unified interruptible state
  transitions.
- Every new component and module follows the
  [shared component theme integration contract](../component-theme-presentation.md), with
  shared defaults, theme parameters, component consumption, and page layout. Design docs
  must state theme adaptation and acceptance.

## Standard Page Grammar

```text
PageShell
  PageHeader
    Object identity
    Primary action
    Secondary actions
  PageToolbar
    Search / filter / view controls
  PageContent
    List / workspace / canvas
  Optional Inspector
  Overlay layer
```

Settings uses a separate Settings shell. Conversations use a fixed Header, Feed, Composer,
Bottom Panel, and Right Dock. Business pages must not create a new page grammar without
stating the reason in the module document.

Desktop utility windows use the CompactDesktopWindow grammar with a captured/content layer,
compact header, status overlay, and action menu. It is not PageShell and must not duplicate
AppShell.

## State Model

Every control and page must design for:

- default, hover, focus-visible, active, and selected;
- disabled with a clear reason;
- loading, queued, saving, and refreshing;
- empty, no-result, and stale;
- success, warning, error, and blocked;
- destructive confirmation;
- long content, overflow, and scroll;
- `ling-light`, `ling-dark`, official scene themes, System resolution, and Desktop surfaces;
- keyboard, screen reader, and reduced motion;
- Desktop native prompts, window resize and drag, DPI/Retina, forced colors, and reduced
  transparency.

## Scope Boundary

UI 2.0 does not modify daemon APIs, contracts, databases, routes, permissions, or state
machines, and does not change the main navigation IA. If migration reveals that existing
capabilities cannot support the product state, record a blocker and open a separate product
design. Do not bypass the boundary with fake state or frontend-local state.

## Current Delivery Boundary

The reachable Web UI2 main migration is closed. Work Board, Startup/Diagnostics, Workspace
Tools embedded mode, and native Desktop Theme publication remain tracked by the
[Implementation Status index](../../governance/implementation-status.md). Packaged Desktop, Computer Use
PiP, signing, and real-platform acceptance are governed by the release checklist.

Never treat a page that looks close enough as complete. Completion must satisfy the
[UI2 Acceptance Specification](03-ui-acceptance-standard.md), with runtime evidence stored in CI or
Release artifacts.
