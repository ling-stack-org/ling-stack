# Desktop Client Shell

## Goal

Defines the Electron Desktop main window, startup recovery, window chrome, theme first frame, and OS-owned surface
UI 2.0 Contract. Desktop reuses the same web application without creating a second set of page trees, navigation, settings or business states.

Related docs:

- [Desktop Shell](../../desktop-shell.md)
- [Web and Desktop Token Specification](../foundations/05-web-and-desktop-surface-guidelines.md)
- [Desktop multi-window renderer and theme synchronization](../architecture/07-theme-registry-and-runtime-switching.md)
- [Desktop and Computer Use PiP Migration Matrix](../migration/README.md)

## Function IDs

```text
DESKTOP-SHELL-STARTUP-001      Desktop startup and daemon readiness
DESKTOP-SHELL-STARTUP-FAILURE-001 Owned daemon startup failure recovery
DESKTOP-SHELL-MAIN-WINDOW-001 Main BrowserWindow and shared Web UI
DESKTOP-SHELL-RECOVERY-001     Incompatible daemon Retry/Quit dialog
DESKTOP-SHELL-THEME-001        First-paint Theme Pack and Profile sync
DESKTOP-SHELL-WINDOW-001       macOS/Windows chrome and resize behavior
DESKTOP-SHELL-MAIN-WINDOW-DRAG-001 Integrated macOS main-window drag contract
DESKTOP-SHELL-EXTERNAL-001     External links, file picker and OS surfaces
DESKTOP-CUA-NAVIGATION-001     PiP Open task handoff to owner conversation
DESKTOP-CUA-HOST-LAYOUT-001    Main-window obstacle reporting for PiP placement
```

## Current Implementation

Primary owners:

```text
apps/desktop/main/main.ts
apps/desktop/main/window-factory.ts
apps/desktop/main/daemon-lifecycle.ts
apps/desktop/main/daemon-startup-recovery.ts
apps/desktop/main/startup-failure-recovery.ts
apps/desktop/main/resource-startup-recovery.ts
apps/desktop/main/daemon-recovery-dialogs.ts
apps/desktop/main/resource-paths.ts
apps/desktop/preload/main-window.ts
apps/desktop/shared/desktop-capabilities.ts
apps/web/src/app/DesktopWindowChrome.tsx
apps/web/src/app/AppShell.tsx
apps/web/src/app/DesktopComputerUseBridge.tsx
apps/web/src/styles/app/macos-titlebar.css
```

Current main window:

- default `1440x920`; minimum `980x680`;
- macOS `hiddenInset` title bar, and pin the native traffic light to `x=12px, y=17px` so that the center of the circle is aligned with `48px`
  The titles and operations in the Desktop titlebar fall in `y=24px`; Windows uses default chrome;
- loads the built shared Web UI;
- starts or reuses one compatible loopback daemon;
- uses a native warning Dialog for incompatible daemon recovery;
- uses a separate native error recovery for child exit, timeout, missing resources and spawn failure;
- exposes a narrow preload capability bridge;
- blocks renderer navigation and opens approved HTTP(S) links externally.

The pre-implementation `hiddenInset` BrowserWindow had two gaps: its renderer drag contract covered only
the expanded Sidebar top area and three Feature Header class selectors, and its default traffic-light vertical
position did not align with the shared `48px` renderer titlebar. `DESKTOP-SHELL-MAIN-WINDOW-DRAG-001` closes
the drag gap with shared Header markers, Home/Sidebar fallback regions, a traffic-light exclusion and portal
overlay subtraction; the main-window geometry contract sets one native traffic-light position without adding
visible chrome. Detailed ownership, geometry and tests are defined below.

## Ownership

Desktop main process owns:

- BrowserWindow lifecycle and window chrome;
- daemon startup/reuse/restart and native recovery prompt;
- OS file picker, permission settings, notifications, future tray/updater/keychain adapters;
- first-frame client bootstrap injection;
- Desktop-only utility windows.

Shared Web UI owns:

- ViewId, SettingsSectionId, navigation and all feature pages;
- conversation, Settings, model, plugin, media and approval surfaces;
- Ling UI primitives and product copy after the main window opens.

Desktop must not copy AppShell, Settings, conversation or feature JSX into `apps/desktop`.

## Startup Flow

```text
launch Desktop
  -> resolve app data and bundled resources
  -> read validated ThemeSelection/Profile bootstrap
  -> probe loopback daemon
  -> reuse compatible daemon or start Desktop-owned daemon
  -> incompatible external daemon: native Retry/Quit
  -> daemon ready
  -> create main BrowserWindow
  -> load shared Web build
  -> show on ready-to-show
```

- Main window does not appear as an empty black/white frame while daemon startup is unresolved.
- Renderer localization bootstrap uses the resolved first-paint Theme Pack as a text-free full-window
  surface; it must not paint the product name before the translated application tree is ready.
- macOS custom chrome owns the complete visible title row. The BrowserWindow native title stays empty and
  ignores renderer page-title updates, so startup and Sidebar transitions cannot expose a duplicate title.
- Web browser tabs and Windows native chrome continue to use the document title `Ling Stack`; the macOS
  suppression is a Desktop main-process boundary, not a shared HTML change.
- Startup status belongs to the OS launch phase; do not show a fake Web loading dashboard before
  the shared app can function.
- Desktop-owned daemon timeout/exit must fail closed and leave diagnostics in logs; UI 2.0 uses the
  typed startup-failure recovery below rather than an indefinite spinner or silent process exit.
- Retry reruns the compatibility probe; Quit exits without terminating a daemon Desktop does not own.

## Native Recovery Dialog

The incompatible-daemon prompt remains an Electron/OS Dialog, not a custom Web modal:

```text
Title: Ling local service needs an update
Message: another local daemon is incompatible
Detail: preserve active work, stop/update it, then retry
Primary: Retry
Secondary: Quit
```

Rules:

- native language follows the OS locale allowlist, currently `zh-CN` / fallback English;
- Retry is default, Quit is cancel; Esc maps to Quit;
- do not expose bridge token, raw process args or secret paths;
- base URL may appear only as a diagnostic location in detail;
- macOS and Windows use native control order and focus behavior;
- native Dialog is exempt from Ling radius/color tokens but must follow product copy semantics.

### Owned Daemon Startup Failure

`child_exited`, `start_timeout`, bundled resource missing and spawn failure shall not be applied
`bridge_incompatible` copywriting must not imply that another daemon is occupying the port.

```text
Title: Ling local service could not start
Message: Ling cannot open the workspace yet
Detail: product reason + diagnostic location, without token/process args
Primary: Retry
Secondary: Open diagnostics
Cancel: Quit
```

- Retry creates a new startup generation; old child, timer, or probe results cannot complete new requests.
- Open diagnostics only opens the local log directory or approved diagnostic page, and does not fill the raw log into the Dialog.
- Retry is still allowed when the child exits continuously, but multiple native Dialogs are not stacked for the same failure.
- Quit waits for Desktop-owned resources to be cleaned up first; non-Desktop-owned compatible daemons cannot be stopped.
- macOS/Windows uses the platform's native button order, and the text and results are semantically consistent.
- The current four types of failures have been connected to the same typed recovery loop; resource resolution and daemon lifecycle are respectively
  Keep independent owner, `main.ts` only wires. After Node automation passes, the status is `implemented`; still requires macOS/Windows
  Real native Dialog, keyboard, diagnostic directory and evidence of installation corruption scenarios can be marked as `verified`.

## Open Task Navigation

- PiP `Open task` sends an intent with an incrementing request id; the main window only accepts the latest intent.
- The intent is cleared after both the renderer ACK and the target session selection have completed, allowing them to arrive in any order.
- Settings, AI teammates page, blank Home or hiding the main window must all be able to return to the owner conversation.
- When the main window is closed, it is rebuilt first and waits for ready before delivering the intent; when the rebuild fails, PiP remains available and displays a retryable result.
- Stale intent, empty conversation id, target does not exist, workspace authority is not ready and renderer reload are
  fail safe, error sessions must not be opened.
- After successful navigation, the main window shows/focus; whether PiP is hidden continues to be determined by independent preference and Hide actions.

## Host Obstacle Reporting

- Main Web only reports geometry and allowlisted kinds: composer, approval, dock, terminal, modal, popover.
- Dialog automatic tags are only valid within the life cycle of `role=dialog` and `aria-modal=true`, and are released when uninstalled or identity changes.
- Resize, scroll, visual viewport, Drawer/Terminal/Summary animation and window movement trigger reporting of the next frame after merging.
- Unknown kind is normalized to `unknown` and processed according to fail-safe weight; the report must not carry message, approval or path content.
- PiP position changes cannot change the web layout or cause composer, approval, or modal to lose focus.

## Main Window Grammar

```text
Native Window Chrome
  Shared Web App
    LingUiProvider
    ThemeProvider
    AppShell
    Desktop capability adapters
```

- Desktop capability controls enter only through typed slots; they do not alter normal browser UI.
- macOS uses a real `48px` full-width renderer titlebar row; traffic-light inset, Sidebar toggle, and
  The current surface header belongs to this row, and the application body must not be rendered behind it.
- Windows main window uses one frameless renderer titlebar with real minimize, maximize/restore and close
  capabilities; the native titlebar must not remain behind or above it.
- draggable behavior belongs to Desktop titlebar boundary; Feature/shared Header through shared titlebar
  Select `window` or `inline` placement for the surface slot, and continue marking interactive controls with `data-desktop-window-no-drag`.
  Settings no longer has independent traffic-light clearance; Feature does not write platform selector.
- window resize must preserve AppShell responsive constraints and never create horizontal page scroll.

### Main Window Integrated Chrome

- macOS, Windows, and Web Desktop use a real `DesktopWindowChrome` grid row of `48px` instead of
  transparent overlay or workspace top padding. It provides Sidebar control zone, surface slot, Desktop
  window controls slot and remaining drag region; interactive descendants are uniformly carve out as `no-drag`.
- The current surface header is mounted to the titlebar slot on all three Desktop hosts; the page body must be removed and the corresponding inline
  Header row, you cannot leave duplicate headers or `48px` blank.
- Absolutely positioned transparent sibling layers or Feature selectors are not allowed to pass through Header controls.
- The Sidebar is fixed to `292px` when expanded, and the independent `48px` compact rail takes over the navigation column when contracted; the text in the expanded state,
  Object rows and menus must be unloaded and cannot be compressed frame-by-frame into rails. The active Header drag target remains on the shared titlebar.
- compact rail uses the Sidebar theme background, retains the existing icon entrance, tooltip and keyboard access, without duplicating the top bar
  Sidebar switch, nor fake Back, Forward, Search or Notification.
- When the Sidebar is expanded and collapsed, the only navigation switch is held by the titlebar tool slot of `DesktopWindowChrome`. macOS
  The tool slot is located `76px` to the right of traffic-light exclusion `8px`, the button remains `32x32` and the declaration `no-drag`; Web and
  Windows uses the platform-specific left security zone.
- titlebar drag sibling must end before the button and remain after the button `8px` pointer gap; must not rely on the control itself
  z-index penetrates transparent drag layers. Expand/collapse must not create, unmount, or move a second button.
- When the Sidebar is expanded, it starts directly with the existing `New conversation` without adding a static product name or brand line above the navigation;
  Nor do you add nonfunctional Back, Forward, Search, Notification, or branded menu controls.
- When the Sidebar is expanded, the titlebar leading segment uses the same background as the overall column on the left; after shrinking, the titlebar leading segment
  Must be changed to the main top bar background, only `48px` compact rail continues to retain the Sidebar background on the second line.
- Settings fullscreen, Media, Channel, normal conversations, AI teammates private chat/settings and all top-level views must have stable owners.
- Settings fullscreen is located below the shared titlebar row; `Back to app` directly fills the navigation content box.
  No more top safe-area, horizontal offset or widening is allowed.
- Web mounts the same application chrome but does not display the OS window button; Windows main window uses frameless shell and
  renderer-owned minimize, maximize/restore, close; PiP does not mount this chrome.
- Dialog, Drawer, Menu, Popover, Toast, Tooltip and scrim must always be above chrome and maintain pointer/focus ownership.
- Windows window controls only call the typed Desktop capability; Web/macOS does not render these buttons. share chrome
  With AppShell mount/unmount, route/theme/Sidebar state does not rebuild it.

## Theme Bootstrap

- Desktop preload injects validated Theme Pack ID, colorScheme, Presentation Profile ID and
  allowlisted variables before the first visible frame.
- main window `backgroundColor` must be derived from the bootstrap fallback instead of a permanent
  hard-coded dark color; until this migration lands, the current `#0f1115` is legacy debt.
- renderer final state must equal bootstrap sentinel values; mismatch triggers atomic fallback, not a
  full page flash.
- System selection follows OS appearance; fixed selection does not.
- imported Theme Packs currently remain token-only; their isolated Preview never becomes runtime artwork.
- later generated artwork must be verified and ready before display or use token-only fallback.
- native Theme Pack install/reimport/delete/restart persistence remains
  `DESKTOP-THEME-PACK-PERSISTENCE-001` and is not closed by Web IndexedDB or renderer token sync.

## Window Size And Platform Rules

| Client | Chrome | Minimum | Default | Required behavior |
|---|---|---:|---:|---|
| macOS | hidden inset | `980x680` | `1440x920` | traffic lights clear, vibrancy fallback, Retina scale |
| Windows | native title bar | `980x680` | `1440x920` | DPI scale, no fake chrome, high contrast |

- UI font size does not scale continuously with window size; OS accessibility scaling is respected.
- `1280x800` product viewport remains a required content acceptance even when native chrome reduces
  available pixels.
- large displays add workspace room, not oversized cards or artificially tiny fixed content columns.
- changing display scale or moving between monitors must not reset active View, scroll or open overlays.

## External And OS-Owned Surfaces

- HTTP(S) links open through `shell.openExternal` after allowlist validation; renderer navigation stays denied.
- screen permission settings open the platform Settings application; Ling shows the reason and next action
  before leaving the app.
- future file picker uses the native OS picker but validation/results return to Ling Dialog/InlineFeedback.
- installer, DMG, NSIS, Gatekeeper and SmartScreen are release surfaces, not Ling primitives; their
  screenshots and accessibility still belong to release acceptance evidence.

## States

- daemon checking, starting, connected, incompatible, start timeout, child exited, resource missing, spawn failed;
- first launch, cold mounted-DMG launch, renderer reload, main window reopen;
- fixed theme, System theme, invalid bootstrap, artwork missing;
- minimum/default/large window, Retina/DPI scale, multi-display move;
- Sidebar expanded/collapsed, headerless Home, Channel/Normal/Teammate headers, Settings fullscreen, Media canvas;
- drag background, no-drag control, Dialog/Drawer/Popover occlusion, renderer reload;
- external link denied/allowed, permission settings unavailable;
- macOS reduced transparency, Windows high contrast/forced colors;
- main renderer crash and bounded recovery.

## i18n And Accessibility

- Native prompt and Desktop-only window catalogs support `en-US` and `zh-CN` with English fallback.
- Shared Web UI continues using the Web i18n provider; Desktop does not maintain duplicate feature copy.
- native Dialog uses OS screen-reader support; custom utility windows provide explicit names, live regions
  and keyboard access.
- VoiceOver, Narrator and NVDA real-host acceptance remains required before release.

## Module Boundaries

- `apps/desktop/main/main.ts` is over `1500` lines and cannot receive new UI behavior; extract lifecycle
  composition before adding more Desktop surfaces.
- native prompt copy stays in a focused helper/catalog, not inside startup orchestration.
- Theme bootstrap and PiP contracts live outside `main.ts`.
- Web feature code must not import Electron; it only consumes `window.lingDesktop` through a typed adapter.

## Tests And Evidence

- `daemon-startup-recovery.test.mjs`: Retry/Quit, foreign/incompatible daemon, four types of startup failure,
  no unauthorized kill; `resource-startup-recovery.test.mjs` overrides resource retries, diagnostics, and headless fail-closed.
- `window-factory.test` or equivalent: size, title bar, navigation denial, bootstrap background.
- `macos-titlebar.spec.ts`: Home, Conversation, Channel, Settings, Media and representative shared Header
  drag marker, Sidebar expanded/collapsed, no-drag controls, collapse button and traffic lights geometric avoidance,
  compact rail order, true Dialog/Menu overlay ownership and zero layout shift.
- packaged macOS coordinate smoke: `BrowserWindow` bounds before and after drag changes, no-drag action moves without error, and finally resets.
- `app.spec.ts` / `desktop-computer-use-bridge.spec.ts`: shared Web placement and browser/Desktop parity.
- macOS screenshot: minimum/default/large, Ling Light/Dark, traffic-light clearance.
- Windows screenshot: 100/125/150/200% DPI, native title bar, high contrast.
- cold start evidence records first visible frame theme and no black/white flash.

## Acceptance

- Desktop main window contains the same Web product, not a copied page tree.
- `main` BrowserWindow does not flash the wrong theme before React hydration.
- incompatible daemon prompt is understandable, safe and keyboard accessible.
- macOS/Windows platform chrome does not cover navigation or actions.
- macOS Home, collapsed Sidebar, and all top-level headers retain true draggable area; interactive controls remain clickable/enterable.
- Shell-owned drag DOM does not appear on Web/Windows; Windows native title bar behavior remains unchanged.
- fixed/System/generated themes use the same registry contract as Web.
- no feature imports Electron or reads raw IPC channels.
- no new major behavior is appended to the existing oversized `main.ts`.
