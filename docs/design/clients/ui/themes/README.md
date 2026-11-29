# Ling UI 2.0 official theme system

## Product Model

Ling's smallest appearance unit is the official built-in Theme Pack. There are currently 6 sets in total: `ling-light`, `ling-dark` are classic workspace themes; `ling-breeze`, `ling-ocean`, `ling-night`, `ling-journey` are scene themes. Journey to the Sword uses integrated static master images; the new Core IP and startup animation are paused, and the project retains the original logo. System is the selection strategy, not the third theme.

Theme can change semantic tokens, approved component fillets/borders/local shadows/materials, official scene metadata and performance intensity; control height, hit area, layout, component structure, logo, icon, business copy, keyboard behavior and business state machine remain stable.

## Authoritative Contracts

1. [Official theme product model](01-standalone-theme-package-product-model.md)
2. [Theme Schema and Token](02-theme-package-schema-and-token-contract.md)
3. [Official Theme Resources and Security](05-theme-asset-import-and-security.md)
4. [Theme Registry and Runtime Switching](../architecture/07-theme-registry-and-runtime-switching.md)
5. [Icons and Theme Controls](../components/05-icons-and-theme-controls.md)
6. [Unified design of official scene theme, background and interactive effects](../../theme-background-motion-contract.md)
7. [Ling Yuanxingwenjian UI visual adaptation implementation plan](../../../platform/plans/ling-journey-ui-adaptation-implementation-plan.md)
8. [Reading protection, playback and composition preferences](../../plans/theme-background-hardening-plan.md)
9. [Shared component appearance, theme production and new module access](../../component-theme-presentation.md)

## Development entrance for new themes and new modules

- Make a new theme: Submit the background and component appearance matrix first, then update the typed manifest, registry, managed resources and shared theme CSS parameters; the complete semantic token cannot be defaulted, and the component parameters can use the common default values.
- Develop new components: Prioritize reuse of shared libraries; new appearance capabilities must have component parameters, complete default values, unique consumption entrances and status/accessibility verification, and the theme cannot be used to modify the internal structure of the component.
- Develop new modules: The module design must explain the reuse of shared components, parameter ownership, background surface strategies, and acceptance methods for all built-in themes; Feature only consumes parameters and does not write branches according to specific themes or cover shared appearances.
- The precise parameters and steps are maintained centrally in [Shared Component Contract](../../component-theme-presentation.md). Component appearance parameters are currently in-app CSS contracts and cannot be appended to manifest/JSON arbitrarily, and user-defined CSS is not allowed.

## Current Boundary

- The theme source is only built-in within the application; the product does not provide theme package import, re-import, repair, deletion or Theme Studio generation entrance.
- Historical local-import / local-generated data is preserved but is not available as a continuously extensible product capability; historical selection falls back to the official light or dark theme by color mode.
- The official scene theme consists of tokens, scene metadata, Presentation Profile and in-app scene resources.
- The component appearance of all themes and modules is owned by the [Shared Component Contract](../../component-theme-presentation.md); the specific matrix of Night/Ocean/Journey is maintained in this contract, and the original Journey scheme retains the history and background adaptation boundaries. Business components are not allowed to read the topic ID.
- Customized backgrounds are independent of user preferences: support local static images, MP4/WebM dynamic wallpapers; visibility, horizontal and vertical focus and pause are saved by theme. The homepage and work pages share a continuous background, and the maximum visibility of the work pages is 45%; the main text is solid and the layout is transparent. Playback and composition reading [Current Contract](../../plans/theme-background-hardening-plan.md), import and release reading [Implementation Plan](../../../platform/plans/full-window-theme-background-implementation-plan.md) and [Acceptance Matrix](../../../platform/plans/full-window-theme-background-acceptance-matrix.md).
- Desktop `appData` storage, atomic releases, typed IPC, packaged restart, and cross-platform evidence are still managed by Desktop releases and background acceptance.

## Ownership

- `@ling-stack/ui-react`: types, validator, built-ins, scene renderer, registry, token mapping, Profile registry.
- Web/Desktop adapter: persistence, first-frame bootstrap, system appearance and managed user background resources.
- Feature: Only consumes semantic/component variables and shared view models, is responsible for business layout, does not read manifest or theme ID, and does not obscure shared component appearance parameters.

## Evidence

Theme behavior is verified against the [UI2 Acceptance Specifications](../03-ui-acceptance-standard.md), [Official Scenario Theme and Background Acceptance Matrix](../../../platform/plans/full-window-theme-background-acceptance-matrix.md), and [Desktop Release Checklist](../release/01-desktop-cross-platform-release-acceptance-checklist.md). Screenshots, hashes and test-by-test numbers are not maintained in this directory.
