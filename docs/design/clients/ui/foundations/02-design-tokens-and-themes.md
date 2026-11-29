# Design Tokens and independent theme packages

## Related Docs

- [Theme system entrance](../themes/README.md)
- [Theme package Schema and Token contract](../themes/02-theme-package-schema-and-token-contract.md)
- [Immersive Theme and Presentation Profile](../themes/01-standalone-theme-package-product-model.md)
- [AI generated theme product process (historical deactivation)](../themes/07-ai-generated-theme-product-flow.md)
- [CSS target directory and loading order](../architecture/03-css-ownership-and-migration-rules.md)
- [Theme Registry and Runtime Switching](../architecture/07-theme-registry-and-runtime-switching.md)
- [Shared component parameters and new module access](../../component-theme-presentation.md)

## Ownership

Tokens and built-in Theme Packs are defined by `@ling-stack/ui-react`. Web Existing `base.css`
During the migration period, only reset, AppShell necessary layouts and old variable alias will be retained, and no new visual tokens will be added.

Theme Packs are complete, self-contained units of appearance. `ling-light`, `ling-dark` are classic built-in themes.
`ling-breeze`, `ling-ocean`, `ling-night`, `ling-journey` are official scene themes. They are not within the same theme
Light/Dark dual mode. `System` just parses the Theme Pack selection strategy based on the OS appearance.

## Token Layers

```text
Foundation tokens
  size / typography / spacing / radius / motion / z-index

Theme Pack tokens
  background / text / border / action / status / shadow / native

Shared component defaults + official appearance overrides
  control / composer / navigation / shortcut / card / row / overlay / message / code

Client surface tokens
  Web / Desktop window material and chrome

Presentation Profile recipes
  route artwork / approved surface composition / fixed decoration slots
```

- Foundation's font size, spacing, control height, hit area, icon, motion, and z-index remain fixed.
- Component rounded corners, borders, local shadows and materials are allowed appearance parameters; the default value is in `component-tokens.css`, and the official theme is overridden in `built-in-themes.css` without changing the foundation scale itself.
- Theme Pack must provide a complete set of semantic tokens and not inherit from other themes.
- Undeclared component parameters use shared default values; this is not the same thing as missing a required semantic manifest field.
- Client surface only enhances the window material and does not change the visual semantics of business components.
- Presentation Profile only combines approved surface/artwork recipes and does not override foundation geometry.

## Foundation Scale

| Category | Tokens |
|---|---|
| Space | `2, 4, 6, 8, 12, 16, 20, 24, 32px` |
| Radius | foundation scale is `4, 6, 8px`; component parameters can choose approved theme fillets and are not subject to the unified `8px` upper limit |
| Font | `12, 13, 14, 16, 20px` |
| Line height | `18, 20, 22, 24, 28px` |
| Control height | `32, 36, 40px` |
| Icon | `14, 16, 18, 20px` |
| Motion | `120, 180, 240ms` |
| Z-index | sticky 20, menu 40, popover 50, dialog 60, toast 80, tooltip 90 |

The complete duration, easing, properties and reduced-motion contracts are available in
[Motion and state transitions](04-motion-and-accessibility.md). Features must not introduce raw duration/easing values.

## Theme Pack Tokens

Semantic groups covered by Theme Pack:

| Group | Examples |
|---|---|
| Background | app, panel, elevated, subtle, pressed, overlay, code, sidebar, composer |
| Text | strong, default, muted, soft, inverse, link |
| Border | default, strong, focus |
| Action | accent, hover, pressed, foreground, selection |
| Status | success, warning, danger, info foreground/background/border |
| Shadow | low, medium, overlay |
| Native | selection, scrollbar, scrollbar hover |

Built-in token values are given by
[Theme Pack Schema and Token Contract](../themes/02-theme-package-schema-and-token-contract.md) manages these values centrally.

## Root Contract

```html
<html
  data-ui-theme="ling-light"
  data-color-scheme="light"
  data-theme-selection="system"
  data-ui-presentation="ling-standard"
  data-client="web"
>
```

- `data-ui-theme` is the current actual Theme Pack ID.
- `data-color-scheme` comes from Theme Pack manifest and does not represent Theme Pack family.
- `data-theme-selection` is `fixed` or `system`.
- `data-ui-presentation` is the app-owned Profile selected by Theme Pack and verified by Registry.
- `data-client` is `web` or `desktop`.
- Legacy `data-theme="light|dark"` was only used as a compatible alias before U13 and cannot be used by new code.

## CSS Variables

- Shared components read-only `--ling-*` semantic/component variables.
- Feature CSS does not read the manifest and does not recognize the Theme Pack ID.
- Feature CSS does not recognize Presentation Profile IDs; only shared presentation layers can be consumed.
- When encountering a field surface that requires appearance differences, first define the semantic token and do not write the theme selector.
- Themes may not override foundation space, font, radius scale, motion, z-index, and icon dimensions; component-level radius is controlled by approved component parameters.
- The theme color literal target in Feature CSS is `0`.

See [Shared Component Contract](../../component-theme-presentation.md) for precise parameters, ownership, and extension steps. Component parameters are currently application-controlled CSS variables, not fields that can be appended arbitrarily in the manifest; extending the serialization protocol must modify types, validators, mappings, and bootstrap tests at the same time.

## Built-In Themes

### Built-In

- Compile into package with typed manifest.
- Use the `ling.tokens.theme` layer to generate token-only selectors.
- Synchronous available on startup, no waiting for asynchronous storage.

### Historical import/generated data

- The current product does not provide entrance to import or generate themes.
- Historical local-import/local-generated data does not enter the available registry.
- History selection falls back to the official light or dark theme by color mode without automatically deleting local data.

## Semantic Status

Each success, warning, danger, and info must provide foreground, soft background, and border.
Feature only specifies semantic tone, not color. Color cannot be the only status signal.

## Client Surface

- Web defaults to clear, opaque, and low shadow.
- Desktop can use limited materials based on the Theme Pack's optional Desktop tokens.
- macOS/Windows does not support falling back to opaque semantic surface when corresponding to blur/transparency.
- Desktop surface must not override Button, Dialog, Menu, Toast, or session control styles.

## Bootstrap

- The first frame parses ThemeSelection and built-in themes simultaneously; non-built-in historical snapshots are no longer authorized for the first frame.
- The first frame must be consistent with the Theme Pack ID, colorScheme and sentinel token finally parsed by React.
- Shared UI does not directly read localStorage, IndexedDB or Desktop store, it is injected by the client adapter.
- Invalid selection falls back to the built-in theme and does not wait for the daemon or render a blank page.

## Hard Stops

- Each Theme Pack is required to provide two sets of Light/Dark tokens.
- Feature Patches components using `data-ui-theme="<id>"` or `data-color-scheme`.
- The theme changes the layout, font size, spacing, control size, icon or logo.
- Feature writes page style branches based on Presentation Profile ID.
- Import CSS/JS, remote theme resources or unvalidated CSS values.
- Model output bypasses Theme Compiler and directly becomes manifest, token or artwork layer.
- Theme switching refreshes the page, loses focus, resets scrolling, or turns off the overlay.
