# Shared component theme appearance contract

Status: Long-term component appearance and development access contract; applies to all new or modified themes, shared components, and Web/Desktop modules. Codex created and supplemented the development specifications on 2026-10-28; please see [Implementation Plan](plans/component-theme-presentation-implementation-plan.md) for the implementation sequence of this round.

## Problems and goals

Before this transformation, the components had shared structures, but the page was still written in Composer with rounded corners and overlay shadows; the small buttons and the large Shell shared shadows, and the background material calculation did not use all theme benchmarks. Previously, "completion" only proved the background, basic color matching and functional inspection, and did not mean that the components were refined.

Unified into "Basic default values → Official theme parameters → Shared component consumption → Page layout". Pages may not redefine the Composer appearance; normal conversations, channels, and private messages use the same set of appearance and status rules.

## Ownership and Parameters

| Owner | Responsibilities |
|---|---|
| ui-react default value/official theme CSS | `--ling-control-*`, `--ling-composer-*`, `--ling-navigation-*`, `--ling-card-*`, `--ling-overlay-*`, `--ling-message-*`; the default value ensures that other official themes are available, and the three themes only override parameters |
| ui-react component | Button/Input, Menu/Popover/Dialog/Toast, and DataRow/Table consume their own rounded corners, borders, and shadows; small controls no longer use Shell shadows |
| conversation-ui-react | Only Composer default/focus appearance and toolbar material; shared messages, quotes, code reading theme parameters |
| Web page | Position, width, spacing and density; navigation and management pages consume parameters at the existing entrance, and there are no business components forked by theme ID |
| Background resolver | The open canvas is dyed by ambient × (1 − effective visibility); the panel carrying text is protected by local contrast; the preview is set to share calculations with the real background |

Parameters are application-controlled CSS presentation variables only and do not extend the theme package, API, storage schema, or user-executable CSS.

## The new component must be usable by the theme

1. Priority is given to reusing controls such as Button/Input/Menu/Dialog/Table of `ui-react`; session reuse of `conversation-ui-react` is not allowed to copy a set of basic controls or Composer for a new module.
2. New common interactions/appearances are put into shared packages; business requests, permissions, routes, and data are still owned by the Feature. The component receives semantic `variant`, `tone`, `size` and callbacks, does not receive `themeId`, and does not read the theme selection or business store.
3. Component appearance consumes existing parameters first. When it is really necessary to add a new one, provide a complete default value and semantic fallback in `component-tokens.css`, establish a unique consumption entry in the shared component CSS, and update the parameter table of this contract. The theme must be readable and operable even if it does not declare new parameters.
4. Theme parameters allow control of color, border, rounded corners, partial shadow, toolbar material and check mark; control height, hit area, font, layout, navigation, icon, logo, interaction and business status remain stable. You cannot use "all geometry fixed" to disable rounded corners for approved components, nor can you change the layout size through themes.
5. Default, hover, pressed, selected, focus-visible, disabled, loading, and error are implemented using the same component. Semantic errors/warnings do not change into theme decoration colors; disabled does not generate clickable feedback, and focus is still visible under forced-colors.

| Component purpose | Appearance parameters that should be consumed | Implementation entrance |
|---|---|---|
| Basic operations such as Button/Input | `--ling-control-bg/border/radius/shadow`, semantic action/status and focus | `ui-react/styles/controls/` |
| Session input area and toolbar | `--ling-composer-*`, `--ling-bg-composer`, `--ling-border-focus` | `conversation-ui-react/styles/composer/` |
| Navigation/Quick Entry | `--ling-navigation-*`, `--ling-shortcut-*` | Shared navigation appearance and home page layout slot |
| Lists/Cards/Tables | `--ling-card-*`, `--ling-row-*`, `--ling-table-header-bg` | `ui-react/styles/feedback/data-display.css` and domain containers |
| Menu/Popover/Dialog/Toast | `--ling-overlay-*`, `--ling-dialog-radius`, `--ling-menu-item-radius` | `ui-react/styles/overlays/` and `feedback/toast.css` |
| Message/Quote/Code | `--ling-message-*`, `--ling-code-radius`, semantic code color | `conversation-ui-react/styles/blocks/` |

The exact spelling and default values of parameters are subject to `packages/ui-react/src/styles/component-tokens.css` and foundation tokens. New parameters do not require all themes to copy the default values; they inherit the shared default values and cannot inherit another theme's manifest.

## New module development and access

The module design and implementation plan must include the "Theme Adaptation" subsection and at least answer:

- **Which components are reused**: List the actual entrances to basic controls, lists/tables, overlays, feedback and session components; domain components explain why independent ownership is needed.
- **Which parameters to consume**: List the existing components/semantic parameters; add new parameters to indicate the default values, consuming components and themes that need to be overridden. Disallows hardcoding of in-page colors, rounded corners, shadows, and patching shared appearance by theme ID or dark/light.
- **What surface is the background**: Classified via `AppPresentationSurfaceBridge` with shared surface policy. Common home/channel/session/admin workspaces allow ambient context; protected workflows such as setup, diagnostics, approvals, and media canvas remain solid. The layout, feed, and message alignment tracks are transparent, and the text/code/input/table content/floating layer provides reading protection; ordinary workspaces that allow backgrounds are not allowed to directly lay an opaque background for the page root element, nor are they allowed to create their own background player in Feature.
- **How to verify**: List the reachable status, theme switching, background switch/rewind and screenshot location; the evidence must be bound to the current source code, and historical screenshots cannot be quoted to claim that the new module adaptation is completed.

Pages can define grid, width, spacing, density, and scrolling boundaries; shared component backgrounds, borders, rounded corners, shadows, and focus cannot be regained by passing in className or overriding CSS variables. Missing capabilities found should be supplemented by shared semantic parameters or variants, rather than adding a higher priority selector or `!important`.

## New theme production

1. First determine the color, shape, material, level, and interaction state matrix of the background and components; the delivered content includes navigation, Composer, primary and secondary operations, messages/codes, lists/cards, and floating layers, and cannot just provide wallpapers.
2. Completely defined in `ui-react/src/theme/built-ins/`, the semantic manifest passes the validator and is connected to the built-in registry; official resources and thumbnails are registered according to the [theme system](ui/themes/README.md).
3. Centrally declare component parameters in the theme selector of `styles/themes/built-in-themes.css`, and the values should be consistent with the semantic color of the manifest. Only the shared theme layer can match the official theme ID, and Features and components do not appear in specific theme branches.
4. The current component parameter is an application-controlled CSS contract, and the serialization fields of `LingThemePackManifest` / `LING_THEME_CSS_VARIABLES` are not added. You cannot put any CSS or component parameters into JSON and claim that the runtime will automatically support it; if you really need to extend the data protocol, you must synchronize types, validators, mapping, bootstrap/fallback and testing separately.
5. The new theme does not change existing user data, model configurations, media preferences or business capabilities; the current product still only provides built-in themes, and does not open the entrance to import or generate theme packages.

## Acceptance threshold for new modules and themes

- The new module performs basic readability and layout checks on the six built-in themes; visual component modifications cover Light/Dark, Breeze and Night/Ocean/Journey, and cannot only test the theme selected by the current developer.
- All newly added operable controls cover keyboard focus, hover/pressed/selected, disabled/loading/error; indicate the reason for unreachable status, and do not fake business success.
- Use the same content and viewport to verify that there are no old style residues and draft/focus/scroll retention after theme switching; shared controls across normal sessions, channels, and private messages compare to actual computed style.
- The background is readable both when shown and hidden, and the protected surface does not show through the background; checks force color, reduce animation/transparency and narrow window fallback. The platform, language and viewport follow the [General Acceptance Specification](ui/03-ui-acceptance-standard.md), and native package acceptance is not deduced from web screenshots.
- "Parameters have been connected", "Function/Readability Acceptance Passed" and "Theme Art Confirmation" are recorded separately; source code or automatic testing cannot replace visual review. Screenshots should cover at least the module's main state and changed interaction states.

The above are development and review requirements. Existing lint/test only covers its clearly defined rules and does not automatically prove that all new modules are compliant; new components or modules must provide corresponding interaction/visual evidence.

### Style effective order

`styles/index.css` uses CSS layers: `ling.tokens.base` provides base and component defaults, and `ling.tokens.theme` provides official theme parameters. Shared components read variables and do not copy component CSS for each theme. `applyResolvedTheme` switches the root element `data-ui-theme`; matching theme parameters override the default values, and undefined parameters automatically use the default values. After switching to another theme, the previous theme selector no longer matches; when returning to the official theme, the runtime semantic variables left by historical import/generated themes will also be removed, which does not open the import or generation entrance.

For example, Composer's default rounded corners are 14px, Night is overridden to 10px, Ocean is 18px, and Journey is 14px; the same component reads the corresponding background, border, shadow, and focus parameters at the same time. Pages retain position/width/spacing; overriding these parameters with hard-coded appearance within the page is prohibited. The background itself is displayed by a separate continuous media layer, and the material resolver performs partial reading protection based on the theme value, prohibiting reverse thickening of the entire screen mask to protect the homepage title. The title is protected with a semantic background glyph halo, and the original image is retained when opening the canvas at 100%.

## Three sets of visual rules

### Breeze: A refreshing forest driven by reference pictures (2026-10-28)

The user rejected the real-shot forest and the yellowish-olive color scheme, and requested something close to the provided WorkBuddy forest reference: a light blue sky in the center with white space, edge branches and leaves, and grass slopes and flowers below. This requirement replaces the old "Morning in the Forest Real Shot" direction; it does not copy the brand, robot or business layout.

- The background uses the forest clear sky image `forest-clearing-v1.webp` (1672×941) generated by self-research in this project on 2026-10-29 to replace the previously unknown user-provided image; the old image has been deleted from the repository, see [v7 list](../../../apps/web/public/themes/scene-themes-v7.sources.json). Export WebP and same-origin thumbnails in full, without cropping the master image, enlarging it, or newly generating or superimposing trees/characters. The page continues to adapt to the window according to the shared cover/focus rules, and the user-provided image, actual size and hash are registered. The rights source does not apply the CC0 of the previous image.
- The semantic tone is light sky blue `#edf8fb`, sage sidebar `#e3eee5`, creamy white Composer `#fffefb`, soft green selection surface `#c7dfc8`, dark green main action/focus `#347b44`. The text is in dark forest green, and the status colors still independently express success, warning, and error.
- Composer 20px soft rounded corners, light green thin edges and short soft shadow; light sage base for toolbar. Navigation 10px rounded corners and the entire soft green selection surface, disable additional vertical bars, four-corner engravings and bottom decorative lines. The quick entry is milky white capsule, the control is 10px, the card is 14px, the menu is 14px, and the Dialog is 20px.
- Messages use a solid light green background; references, code titles, table headers and floating layer titles use a uniform light green partition. The text, menus, and settings remain read-protected, the sidebars remain clear with a 0.94 material benchmark, and the open workspace retains sky transparency.
- The value only belongs to the theme manifest and official CSS parameters; existing shared consumers are reused, and Breeze parameters must not remain after the six sets of themes are switched. The theme/scene/profile ID, preference schema, user media, model, data, original logo and other themes remain unchanged.

The background material is implemented as specified by the user; the green parameters of the supporting UI are maintained. The implementation sequence and stop conditions are shown in B0-B5 of the implementation plan. The overall UI art and native release acceptance are still recorded independently.

### Round 2: Shape, material and detail recognition (2026-10-28)

The user has approved further development; the goal of this round is that the hidden wallpaper can still distinguish three sets of UI under the same layout and content. The confirmed background and color matching are maintained, and the newly added material and decoration parameters are consumed by shared components, without adding DOM or business logic that is forked by theme.

| Area | Valley Mecha Night | Summer Beach Ocean | Journey |
|---|---|---|---|
| Composer | Graphite hard edge, top metal highlight, clear toolbar partition; no four-corner engraved lines | Milky white upper highlight, light cyan bottom edge, soft round toolbar and cyan short shadow | Flat ink blue, cold blue thin edge, weak three-dimensional effect; no top short gold line, retaining the warm gold focus border |
| Navigation/Quick Entry | Founder base plate, copper and gold vertical engraved lines, embossed buttons | Rounded coral selection surface, light green background and milky white buttons | Thin ink surface, short gold underline marks, thin-edged flat buttons |
| Message/Quote/Code | Short-angle graphite surface, clear separation, thin inner edge | Light coral message, rounded quote base, light cyan code title layer | Ink message, light ink quote base and gold line, light code title layer |
| Card/Overlay/Details | Inner highlight, clear header and border, square label | Milky white overlay, rounded label, light green title partition | Dark blue overlay, light and thin border, low shadow and short line level |

The new parameters are concentrated in `component-tokens.css`, providing unadorned default values, and the official values are overridden in `built-in-themes.css`. The parameter family includes surface finish, Composer static corner/focus decoration, navigation mark and selection material, shortcut entry shape, message/reference/code title, floating layer title and footer, label and empty status icon bottom. They still don't go into the manifest/JSON; they don't change size, spacing, hit area, or schema.

Decoration does not carry state and text, does not intercept pointers, and does not add animation; forced-colors disables gradient/corner decoration and retains system focus, reduces transparency and continues to use solid background. Errors/warnings maintain semantic coloring, and ghost/danger buttons do not have decorative materials. The acceptance covers six sets of built-in themes, four types of Composer consistency, menu/Dialog, message/form, disabled/focus/error and narrow window; actual model calls and native publishing are still reported independently.

| Components | Valley Mecha Night | Beach Ocean | Journey |
|---|---|---|---|
| Composer | 10px; graphite surface, metallic gray thin edge, inner highlight, copper-gold focus | 18px; warm white surface, light cyan toolbar, soft short shadow, coral focus | 14px; dark blue surface, gray-blue thin edge, soft shadow, warm gold focus |
| Controls and primary and secondary operations | 6px; copper gold primary operation, dark gray secondary operation | 10px; coral primary operation, light blue secondary operation | 10px; warm gold primary operation, dark blue secondary operation |
| Navigation and quick entry | Copper gray selection surface, short copper gold markers, compact tool feel | Light coral rounded corner selection surface, warm white light panel | Cold blue-gray ink surface, short warm gold markers, light and thin ink surface |
| Message/Quote/Code | Warm gray user message, graphite text, dark code surface | Light coral user message, warm white text, light cyan code surface | Blue-gray user message, dark blue text, dark code surface, thin gold quote line |
| List/Card | Metallic gray border, clear header and hover layer | Warm white card, light cyan short shadow, coral selection layer | Dark and light ink surface, gray-blue selection layer, restrained gold mark |
| Menu/pop-up window/prompt | Dark gray solid background, short concentrated shadow | Warm white solid background, soft rounded corners, cyan short shadow | Dark blue solid background, gray-blue thin edge, soft shadow |

hover/pressed/selected/focus/disabled/loading/error must be identifiable; business status retains semantic color; disabled does not appear clickable pressed feedback. Force color to retain system Highlight, no animation added when reducing dynamic effects.

## Boundaries and Acceptance

- The confirmed background, original logo, layout operation position, control height, model/session/workspace data and background preferences are retained; no materials are generated, no click effects are added, and no remote submission is performed.
- The text, code, settings, and floating layers remain readable; the layout track remains transparent. The content material baseline can be read by increasing the opacity of the resolver to protect reading; ambient is only used for open canvas dyeing, which decreases with visibility, and cannot be used for full-screen contrast protection.
- The three types of Composer default/focus have the same rounded corners, background, border and shadow, and the homepage only retains the layout difference.
- Screenshots of the same fixtures, content, and viewports; cover up the background to still recognize the three sets of styles from Composer, Navigation, Buttons, and Menus.
- Covers home page, general/channel/private chat, management page, settings and pop-up layers, returns to Light/Dark and other official themes, and checks narrow windows, forced colors, reduced transparency and switching without residue.
- After package inspection and isolation browser passes, reuse actual 5173 browser inspection interactions, screenshots, and console; fixture passes do not equate to real inference, signed desktop, or user art finalization.
