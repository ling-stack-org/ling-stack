# Web adaptation layer and Desktop reuse

## Web Adapter

`apps/web/src/shared/ui` is responsible for:

- re-export `@ling-stack/ui-react`;
- Provide translated default labels such as dismiss and close through `LingUiProvider`;
- Provide ThemeSelection storage, first frame mirror and user-defined background media repository;
- Provide Model Workbench capability and Media/Artwork job adapter;
- Connect ThemeProvider's set `data-ui-theme`, `data-color-scheme` and semantic variables;
- Reserve short-term compatibility exports for existing tests.

It must not copy component JSX, add business state, or define a second set of CSS.

## P3 Foundation Status

As of 2026-07-18, Web adapter foundation has implemented:

- `apps/web/src/shared/ui/index.ts` is the only entry point for App, Domain and Feature to use common primitives;
- `LingUiProvider` Mount a Tooltip Provider and a Toast viewport at the Web root;
- The Tooltip in the package retains standalone compatibility fallback, which only serves independent renderer, fixture and progressive migration.
  Normal entrances to Web/PiP are explicitly linked to Provider;
- `check-ui2-imports.mjs` blocks `app/`, `domains/`, `features/` from direct import
  `@ling-stack/ui-react` or Radix; the current number of direct imports is 0;
- Web build, typecheck and E2E build `@ling-stack/ui-react` before execution to avoid reading stale dist.

This only means that the adapter and guard are available, but does not mean that the migration of the entire product call surface is complete. P3 foundation was known as compatibility
The facade undertakes progressive migration; the canonical current status of T13-P.3-R is: `SelectControl`, `CreateDialogShell`
The component, export and production references to `OperationEmptyState` have been deleted, and the guard of all three is `0/0`.
Channel Create has directly used shared `Dialog` and `Select`; `StatusBadge` is still subject to budget-constrained compatibility
Facade must continue to migrate according to business status semantics;
Non-Sidebar ActionMenu, business Drawer and visual class E2E selector are migrated according to subsequent module slicing; Sidebar
Menu/Tooltip has accessed the shared primitive in P4.1.

## Desktop Renderer

Desktop uses package directly or reuses Web renderer. Desktop adapter only handles windows, system menus,
Notifications, file selection, and keychain callbacks do not change shared component semantics.

In terms of Theme, the Desktop adapter is responsible for official ThemeSelection storage, user-defined background managed directory, first frame bootstrap injection and window material adapter. It does not replicate ThemeRegistry, Presentation Profile, Compiler, or built-in Theme Pack, nor does it no longer include `.ling-theme` persistence, Theme Studio drafting, or build asset staging as a current product capability.

Desktop renderers are divided into two categories:

- main BrowserWindow loads the same Web build and exposes OS capabilities through typed `LingDesktopCapabilities`;
- Computer Use PiP and other utility renderers use a standalone React root that only combines shared compact primitives and
  Focused layout, does not load AppShell, router or feature stores.

The main Web feature can only check whether the capability exists and map the derived summary/actions to the shared component;
Cannot import Electron, IPC channel or platform capture adapter. PiP renderer can also only receive the purified state,
Theme, language and callback cannot directly hold the preload object.

Desktop multiple renderers share client-safe Theme/Locale snapshot with revision. snapshot cannot contain
Original file path, CSS text, artwork bytes or unknown variables; visual switching cannot trigger window, media or business state reconstruction.

## Provider Order

```text
I18nProvider
  ThemeProvider (selection + resolved Theme Pack adapter)
    LingUiProvider
      App
```

Toast and Tooltip viewports are mounted by `LingUiProvider`. The business module only calls hooks and does not create them by itself.
viewport.

PiP does not hang the global Toast viewport. Continuous operation, permissions, connection and Stop failure belong to the object state within the window, use
`CompactWindowStatusOverlay`;Lightweight success is confirmed silently via authoritative state.

## No Fork Rule

Web and Desktop cannot each implement Button, Dialog, Menu, Toast, or Status badge. When platform differences occur
Evaluate token/slot first; only OS capabilities remain in the client adapter.

Web and Desktop also cannot maintain Theme Pack Schema, built-in palette or token mapping independently.
The platform only has persistence, user background file capabilities, model/media task connections, and window material adapter.

Deactivated Theme Studio does not read provider secrets directly. The Web/Desktop adapter only exposes capability-filtered model/media job callbacks; API Key, Base URL and raw header remain in the existing provider domain.

Native recovery Dialog is the only visual exception allowed without going through React primitives, since the renderer may not have
start up. It must still use the typed bilingual catalog, explicit Retry/Quit primary order, and platform keyboard default behavior, and cannot
Temporary copy scattered throughout Electron main.
