# Official theme package product mockup

## Goal

Create an official appearance model that can be switched with one click, extensible to Electron Desktop, and does not require rewriting Feature CSS. The theme provides a complete visual atmosphere, but only changes the product surface and does not change the product semantics.

## Implementation Status

Currently there are classic `ling-light` / `ling-dark`, and four sets of scene themes `ling-breeze`, `ling-ocean`, `ling-night`, `ling-journey`. The scene uses integrated images; the new Core IP and startup animation are paused, and the original logo is retained. The current component rules are subject to the [Shared Component Contract](../../component-theme-presentation.md); implementation, browser verification, art review and native release are recorded separately.

## Theme Pack Is The Unit

The official theme package exists at the same level:

```text
ling-light
ling-dark
ling-breeze
ling-ocean
ling-night
ling-journey
```

`ling-light` and `ling-dark` are classic high-density workspace themes; the four scene themes are complete visual scenes. Family is only used for display grouping and does not produce manifest inheritance, token merging or automatic pairing. Component skins inherit shared defaults and cannot fill in missing required semantic fields from another theme.

## Selection Model

```ts
export type ThemeSelection =
  | { readonly mode: "fixed"; readonly themeId: string }
  | { readonly mode: "system"; readonly lightThemeId: string; readonly darkThemeId: string };
```

Default selection:

```ts
{
  mode: "system",
  lightThemeId: "ling-light",
  darkThemeId: "ling-dark",
}
```

Fixed means that the user selects a specific official theme; System means that it is resolved in the mapping theme according to the system light and dark. System is not a Theme Pack ID, nor is it rendered into a theme card in the theme list.

## Resolved State

```ts
export interface ResolvedThemeState {
  readonly selection: ThemeSelection;
  readonly themeId: string;
  readonly colorScheme: "light" | "dark";
  readonly source: "built-in" | "fallback";
}
```

Theme resolution does not depend on the current ViewId, Settings section, workspace, channel or business status. History local-import / local-generated selection no longer resolves to available themes, falling back to official light or dark themes by color mode.

## Display Rules

- The settings page displays "Following System" and "Theme" separately.
- When the following system is turned off, the selected item in the topic list is the only actual topic.
- When the follow system is enabled, the topic list displays the current parsing results, but does not render `System` into a topic card.
- The scene theme displays scene thumbnails that are consistent with the full window; the classic theme displays the color palette.
- Theme name, author, source, and license are metadata and cannot override product copy.
- Import, create, repair, re-import, delete or preview theme package operations are not shown.

## Allowed Visual Changes

- App, panel, elevated, subtle, pressed, sidebar, composer and other surfaces.
- text, borders, focus, selection, scrollbar and accent.
- Semantic color groups for success, warning, danger, and info.
- Shadow intensity, Desktop material and official scene metadata.
- Shared component contract-approved rounded corners, borders, partial shadows, toolbar materials, and navigation markup; parameters are provided in shared theme layer sets and theme-specific components cannot be copied.
- Native `color-scheme`, code surface and chart semantic colors.
- Choose Ling's built-in, versioned, and accepted Presentation Profile.
- Adjust surface/artwork intensity and fixed decoration switches allowed by Profile.

## Forbidden Visual Changes

- Control height, font size, line height, spacing, grid, page width and responsive breakpoints.
- Structure of Button, Dialog, Drawer, Menu, Toast and Composer.
- Lucide icon mapping, logo, favicon, teammate avatars and content assets.
- z-index, focus order, keyboard behavior, loading scope and business status.
- Hide errors, diagnostics, approvals, dangerous actions, or disabled reasons via themes.
- Upload Profile CSS, DOM, selector, page JSX, arbitrary coordinates or unregistered decoration slots.
- Third-party theme packages, remote theme resources, in-package CSS/JS/shader or executable content.

## Scene Boundary

Scene metadata is part of the official manifest, but the scene implementation is owned by the application code. Theme Pack only declares scene IDs and fixed switches, and does not save SVG, CSS, scripts, paths or coordinates.

The current scene ID remains stable and the asset is owned by the application:

- `forest-breeze`: Morning light in the forest.
- `ocean-drift`: Summer Beach Comics.
- `midnight-aurora`: Valley mecha overlook, old project ID retained.
- `farbound-journey`: Yuanxingwenjian integrates the static master image.

Scene can be exposed in Home, Sidebar, Conversation, Channel and general management workspaces; common modules such as plug-ins, automation and teammates are accessed through shared policies. Settings, approvals, diagnostics, and overlays remain clear and solid; the media-canvas allows the environment background to show through, but text, code, table content, input areas, selected details, and cards are still read-protected, and empty status inspectors can remain transparent. "Management routing" cannot always be used as a reason for background occlusion.

## Custom Background Boundary

User background is an independent personal preference and does not belong to Theme Pack. After uploading local pictures or MP4/WebM dynamic wallpapers, the media will overwrite the theme's default screen; after clearing, it will return to the current theme's default scene or solid color. Switching themes preserves user media and only recalculates masks and materials.

## Accessibility

- Theme Pack must pass body, muted text, focus, danger and disabled contrast checks.
- Semantics must not rely solely on color; icons, text, and ARIA remain unchanged.
- Scenes and user media must have readable masks and close/rewind capabilities.
- Fallback to a clear token-only surface when forced-colors, reduced transparency, narrow windows, or resources fail.

## Non-Goals

- It does not import theme stores, remote theme markets, online execution packages or third-party theme packages.
- Themes are not allowed to modify navigation IA, page JSX, or business capabilities.
- The advanced System topic map editor is not available in this issue.
- Model output is not allowed to directly become runtime CSS, Theme Pack manifest or business copy.
