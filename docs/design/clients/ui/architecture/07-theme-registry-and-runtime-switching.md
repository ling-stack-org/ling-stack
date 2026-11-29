# Official theme registry and runtime switching

## Goal

Create an official Theme Pack registry and switching pipeline for Web and Electron Desktop. Theme switching only changes the root node semantic token, scene metadata and presentation policy, without uninstalling the React tree, refreshing the page, or modifying the business status.

## Implementation Status

The classic built-in runtime is implemented. Official scene themes, scene renderers and "official theme only" registry boundaries are entered into the current delivery as per [implementation](../../../platform/plans/full-window-theme-background-implementation-plan.md). The final status is subject to the current verification report.

Acceptance follows [Ling UI 2.0 General Acceptance Specification](../03-ui-acceptance-standard.md) and [Official Scene Theme and Background Acceptance Matrix](../../../platform/plans/full-window-theme-background-acceptance-matrix.md).

Related docs:

- [Theme system entrance](../themes/README.md)
- [Official theme Schema and Token contract](../themes/02-theme-package-schema-and-token-contract.md)
- [CSS Ownership and Migration Rules](03-css-ownership-and-migration-rules.md)
- [Icons and Theme Controls](../components/05-icons-and-theme-controls.md)
- [Official theme product model](../themes/01-standalone-theme-package-product-model.md)

## Module Boundary

```text
packages/ui-react/src/theme/
  types.ts
  token-map.ts
  validate-theme.ts
  theme-registry.ts
  apply-theme.ts
  built-ins/
    ling-light.ts
    ling-dark.ts
    ling-breeze.ts
    ling-ocean.ts
    ling-night.ts
    ling-journey.ts

packages/ui-react/src/theme-scene/
  SceneArtwork.tsx
  scene definitions

apps/web/src/
  theme.tsx
  index.html
  app/DesktopThemeBridge.tsx
  shared/ui/background/

apps/desktop/
  main/renderer-theme-store.ts
  main/backgrounds/
  shared/renderer-theme.ts
  renderer/computer-use-preview/preview-theme-controller.ts
```

- `ui-react` has types, built-in themes, scene renderers, validation, parsing, and CSS variable mapping.
- Web adapter owns selection/bootstrap persistence, i18n, system appearance events and user background storage.
- Desktop main owns validated revision stores; renderers receive narrow typed snapshots.
- The Feature page does not import registry, manifest or storage adapter, and only consumes semantic tokens.
- The Theme module does not import the API Client, Core, routing, workspace domain, or Settings feature.

## Registry Contract

```ts
export class ThemeRegistry {
  list(): readonly RegisteredTheme[];
  get(themeId: string): RegisteredTheme | undefined;
  resolve(selection: ThemeSelection, systemScheme: LingColorScheme): ResolvedThemeState;
}
```

```ts
export interface RegisteredTheme {
  readonly manifest: LingThemePackManifest;
  readonly source: "built-in";
  readonly state: "ready" | "incompatible" | "invalid";
  readonly validationIssue?: string;
}
```

Built-in registry is available synchronously when package is initialized. Local-import/local-generated manifests are not installed when the product is run; historical fixed selection falls back to the official light or dark theme by color mode on registry resolve.

Historical topic data may still exist in the underlying storage, but it does not enter the available registry. Cleaning historical data is a separate migration task and is not performed in the theme switching path.

## Root Attributes

```html
<html
  data-ui-theme="ling-breeze"
  data-color-scheme="light"
  data-theme-selection="fixed"
  data-ui-presentation="ling-illustrated"
  data-client="desktop"
  data-background-source="theme-scene"
>
```

| Attribute | Meaning |
|---|---|
| `data-ui-theme` | The current official Theme Pack ID after actual analysis |
| `data-color-scheme` | `light` / `dark` declared by Theme Pack |
| `data-theme-selection` | `fixed` / `system` selection strategy |
| `data-ui-presentation` | The currently verified app-owned Presentation Profile ID |
| `data-client` | `web` / `desktop` surface adapter |
| `data-background-source` | `theme-solid` / `theme-scene` / `local-image` / `local-video` |

`data-theme="light|dark"` is only retained as alias during the legacy migration period and will be deleted later.

## Resolution Algorithm

```text
read ThemeSelection
  -> if fixed: resolve themeId
  -> if system: read OS scheme, resolve mapped themeId
  -> validate registered built-in theme state
  -> if invalid/missing/non-built-in: choose ling-light or ling-dark by expected scheme
  -> produce ResolvedThemeState
```

- System event only triggers topic switching when `selection.mode === "system"`.
- Fixed The theme does not change with the OS, even if its `colorScheme` is different from the OS's current appearance.
- The Registry does not generate inverted color versions of themes.
- When any theme in System mapping is unavailable, only the currently needed official theme will be rolled back.

## First-Paint Bootstrap

The first frame cannot wait for React effects, daemon requests, or IndexedDB asynchronous queries.

- HTML/renderer bootstrap synchronously reads the small ThemeSelection mirror.
- The CSS variables of the built-in Theme Pack have been compiled into package CSS and will take effect by setting `data-ui-theme`.
- Set `data-color-scheme`, `data-theme-selection` and native `color-scheme` in the same step.
- Non-built-in historical bootstrap snapshots are no longer authorized for the first frame to avoid flashbacks of old imported themes.
- The official theme mapped by the system is used when it cannot be parsed, the version is not supported, or the verification fails.

## Runtime Apply Transaction

```text
validate target theme
  -> resolve registered Presentation Profile
  -> prepare variable map, route policy and scene metadata
  -> mark root data-theme-transition="preparing"
  -> apply theme id, scheme, Profile and variables in one animation frame
  -> update native color-scheme
  -> confirm computed sentinel tokens
  -> persist selection and bootstrap mirror
  -> remove preparing state
```

- Persistence only occurs after successful validation of the computed sentinel token.
- If any step fails, the previous ResolvedThemeState will be restored and the page will not stop in the mixed token state.
- Toggles not using full-page opacity animation and adding white/black transitions.
- Color can use shared `180ms` transition, but layout, size, transform and scroll do not transition.
- The scene switches directly with the theme; no transition is used in reduced motion.

## Scene Rendering

Scene renderer is a shared application component, not a Theme Pack input:

- `WorkspaceBackgroundLayer` reads `resolved.manifest.scene` when there is no custom media and renders the corresponding `SceneArtwork`.
- The theme list uses the same scene renderer to generate thumbnails.
- Scene resources do not go through IndexedDB, user paths, networks or compressed packages.
- The protection route falls back to the real background by the presentation policy and does not display the scene; the exception is media-canvas, which allows the scene to show through and protect the main text and selected details by the media page itself.

## CSS Application

Built-in themes are compiled as token-only selectors:

```css
@layer ling.tokens.theme {
  :root[data-ui-theme="ling-light"] { /* semantic variables */ }
  :root[data-ui-theme="ling-dark"] { /* semantic variables */ }
  :root[data-ui-theme="ling-breeze"] { /* semantic variables */ }
}
```

- Feature CSS disallows `data-ui-theme="<id>"`.
- Feature CSS disallows `data-ui-presentation="<id>"`; only shared presentation layers can be consumed.
- Feature CSS prohibits relying on `data-color-scheme` to patch specific components; requirements must be promoted to tokens.
- Desktop uses the `ling.tokens.client` layer to cover the surface token and does not copy the theme selector.
- Theme Pack cannot modify cascade order, z-index, or component state selector.

## Storage Adapters

### Web

- Selection uses client local storage.
- User background media uses independent IndexedDB stores, separate from the theme registry.
- When writing to localStorage fails, it rolls back to the previous topic and displays a non-blocking warning; you cannot just change the visual and lose persistence.
- The daemon's legacy `system/light/dark` is only applied when there is no explicit ThemeSelection, and only updates the legacy first-paint mirror.

### Desktop

- Selection uses the Desktop settings store.
- User background media uses the managed `backgrounds/` directory under app data and atomic publish.
- The Renderer does not get arbitrary file system access; it reads, prepares, commits, and releases the background via the narrow preload API.
- macOS/Windows use the same manifest and registry, only the storage path and window material adapter are different.

## Current Context API

```ts
export interface ThemeContextValue {
  readonly selection: ThemeSelection;
  readonly resolved: ResolvedThemeState;
  readonly themes: readonly RegisteredTheme[];
  readonly setFixedTheme: (themeId: string) => Promise<void>;
  readonly setFollowSystem: (enabled: boolean) => Promise<void>;
}
```

The product no longer exposes the import/create/delete/repair theme package entry. The underlying legacy repository and IPC may exist temporarily for compatibility diagnostics, but cannot be demonstrated as new capabilities.

Feature If you need the current color matching of the code editor/canvas, you can only read `resolved.colorScheme` or share the derived token, and do not write branches based on the Theme Pack ID.

## Failure Model

| Failure | Required behavior |
|---|---|
| Unknown or non-built-in theme ID | fallback by expected colorScheme, preserve invalid selection for diagnostics |
| Invalid built-in manifest | fail package startup in development; release validation must prevent shipping |
| Runtime variable application fails | restore previous resolved state, error feedback + diagnostic details |
| Presentation Profile unknown/unsupported | reject apply; do not guess fallback silently |
| Scene renderer missing | keep tokens, fall back to theme solid surface |
| User background decode fails | keep preference, show theme default surface and repair entry |
| OS scheme event during fixed mode | no theme change |
| OS scheme event during system mode | resolve mapped theme atomically |

## Tests

- Registry duplicate ID, unknown schema, missing tokens, invalid colors, fallback.
- Fixed/System resolution and OS event behavior.
- Non-built-in history selections do not enter the registry and fall back in color mode.
- First frame dataset and computed token match final state.
- Theme switch while Dialog, Menu, Composer, Terminal and Right Dock are open.
- Scene manifests, scene renderers, theme thumbnails, and protected routes.
- Apply failure restores previous theme without unmounting page or losing focus.
- Web local storage failure and Desktop adapter failure produce productized feedback.
- macOS/Windows representative renderer uses the same Theme Pack ID and semantic tokens.

Cross-platform signed package, Windows DPI/high contrast and Desktop native user-background acceptance remain separate release gates.
