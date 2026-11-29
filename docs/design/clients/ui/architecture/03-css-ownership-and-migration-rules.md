# CSS ownership and migration rules

This document is the only long-term contract for CSS directory, cascading, compatibility, and removal rules. Historical file-by-file migration numbers by Git
Reserved, independent matrices are no longer maintained.

## Layers

- UI package: tokens and basic component vision.
- App shell: global grid, window, Sidebar container.
- Feature CSS: Domain layout, such as Canvas, Timeline, Conversation Feed.
- Feature CSS is prohibited from overriding the `.ling-ui-*` internal structure.

The order of layers declared by the shared style entry `packages/ui-react/src/styles/index.css` is:

```text
ling.reset -> ling.tokens.base -> ling.tokens.theme -> ling.tokens.client
-> ling.primitives -> ling.conversation -> ling.shell
-> ling.features -> ling.utilities
```

Foundation and component default parameters are in `ling.tokens.base`, and official theme overrides are in `ling.tokens.theme`.
Historical web styles have completed semantic token migration and no longer add compatible aliases or escape overrides; new rules must clarify ownership and layers.
Portal uses shared z-index token, and escape through local values such as `9999` is prohibited.

## File Rules

- The new component CSS is divided into files according to controls, overlays, navigation, feedback, and data-display.
- New feature visually enters focused CSS and does not append to `components.css`.
- `components.css`, `teammates.css`, `settings.css`, `sidebar.css` only decrease but not increase starting from UI 2.0.
- It is recommended that the production CSS file should not exceed 500 lines, with a hard upper limit of 800 lines; exceeding the upper limit is split by component or domain responsibility.
- When deleting a component, delete the referenceless selector and dark override from the same slice.
- Package, conversation, shell and feature CSS are only loaded once by their respective entrances; page components must not be imported dynamically
  The second set of global styles.

## Tokens

Color, rounded corners, spacing, shadow, z-index, and motion all reference shared tokens. Feature can define field size
token, but cannot redefine theme color or control height.

Component appearance adheres to [Shared Component Theme Contract](../../component-theme-presentation.md): Universal Default →
Official theme parameters → Unique shared component consumption → Page layout. New component parameters must have shared default values;
Feature does not write branches according to specific themes or dark/light, and does not redefine the background, rounded corners, borders, shadows and focus of shared components.
This ownership is also not bypassed through local variable shadowing, postloading, extra specificity, or `!important`.
Themes can adjust approved component fillets and local materials, but cannot change control height, hit area, or foundation scale.

## Legacy Compatibility

Compatible with the wrapper, the test class can be temporarily retained; the final appearance must be owned by the shared components and parameters, and you cannot just rely on "post-loading" to override the old rules.
Compatible classes must not become new code APIs. Immediately delete the corresponding old appearance selector after completing the page migration.

Compatible components can only forward properties, events, and test selectors; they cannot copy JSX, state, or CSS. There is no facade referenced in production,
selector, hard-coded color and old animation effects are directly deleted; pending compatibility items are registered in
[Migration and legacy compatibility](../migration/README.md).

## Verification

- `rg` Check for direct colors, legacy classes and Radix imports.
- Structural changes record CSS line count, selector removal, color literal, `!important` and compatibility class changes.
- Theme adaptation is a deliverable of new components/modules; covering all built-in themes, background switches and related states, and providing evidence according to [Component Acceptance Threshold](../../component-theme-presentation.md#acceptance-threshold-for-new-modules-and-themes).
