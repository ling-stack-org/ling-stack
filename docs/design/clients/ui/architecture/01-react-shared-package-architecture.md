# @ling-stack/ui-react shared package architecture

## Package Shape

```text
packages/ui-react/
  src/
    controls/
    overlays/
    navigation/
    feedback/
    data-display/
    desktop/
      capability-control/
      compact-window/
    theme/
      built-ins/
      presentation/
      compiler/
      generation/
      theme-registry.ts
      validate-theme.ts
      token-map.ts
    styles/
    index.ts
  scripts/copy-styles.mjs
  package.json
  tsconfig.json
```

Exports:

```text
@ling-stack/ui-react
@ling-stack/ui-react/styles.css
@ling-stack/ui-react/theme
```

## Dependency Direction

- peer: React, React DOM.
- direct: Lucide and approved Radix packages.
- Forbidden: API Client, Core, contracts, Web feature, i18n, router, localStorage, IndexedDB, Electron API.
- `conversation-ui-react -> ui-react` allowed; reverse prohibited.

## Component Rules

- Presentational props and callbacks do not read the business store.
- Use `forwardRef` to support focus and Radix triggers.
- variant, size, tone use union types and map to `data-*`.
- `className` is only used for layout access and does not provide unstyled or theme-bypassing APIs.
- Visible copy is provided by props.
- Theme submodule has Schema, built-in Theme Pack, registry, validation, semantic variable mapping and
  Presentation Profile registry, does not own Web/Desktop persistence or provider calls.
  Historical Compiler and generation contracts are reserved for implementation/security testing and are not used as entry points to the current product.
- Theme Pack is not an unstyled API; themes can only change allowed semantic tokens and app-approved component appearance parameters.
- New shared components must provide appearance parameters and complete default values that can be consumed by the theme, using a unique appearance entry according to the [Component Theme Contract](../../component-theme-presentation.md). Feature's className cannot override component background, borders, rounded corners, shadow, or focus.
- `desktop/` only contains browser-safe React display components. It cannot import Electron, preload API, IPC channel,
  Computer Use contracts, MediaStream controller or OS platform judgment.
- `CurrentSessionCapabilityControl`, `CompactDesktopWindow`, `CompactWindowHeader`,
  `CompactWindowStatusOverlay` and `CompactWindowActionMenu` receive view model and callback, but do not read
  Desktop capability object.
- compact components use the same Button, IconButton, Menu, Tooltip, Spinner, StatusIndicator and
  InlineFeedback implementation, does not create private primitive family.

## Build

TypeScript outputs declaration and ESM; the build script copies focused CSS to dist. Web build,
typecheck and E2E build packages before compiling for the web.

## Test

- SSR tests tag, ARIA, variant and loading output.
- Playwright fixture tests Radix interaction, focus, keyboard, all built-in themes and reduced motion;
  Historical custom Theme Pack fixtures only prove compatibility/security boundaries and do not open product entry.
- Theme validator tests for missing tokens, illegal CSS values, reserved IDs, unknown schema and contrast blockers.
- Theme Compiler tests image analysis, token derivation, Profile allowlist, stable output and generated content guard.
- import guard verifies that the package does not have reverse dependencies on the application.
- compact-window fixture covers `320x200`, long title, all action state, keyboard, forced colors,
  reduced motion and custom Theme Pack.
- import guard additionally rejects `electron`, Desktop preload, Computer Use, and browser media lifecycle dependencies.
