# Official theme Schema and Token contract

## Goal

Express the official theme with a manifest that is verifiable, versionable, and cannot execute arbitrary code. All available themes are compiled into `@ling-stack/ui-react` and do not come from user import packages or remote resources.

## Implementation Status

The schema, complete token map and runtime validator of the classic theme and four sets of official scene themes have been implemented. The current component parameter contract can be found in [Shared Component Appearance](../../component-theme-presentation.md), and background and native releases are subject to layered acceptance in [Background Contract](../../plans/theme-background-hardening-plan.md).

## Package Shape

The official theme is compiled into the product with a TypeScript manifest:

```ts
export interface LingThemePackManifest {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly familyId?: string;
  readonly description?: string;
  readonly author?: string;
  readonly homepage?: string;
  readonly license?: string;
  readonly colorScheme: "light" | "dark";
  readonly source: "built-in";
  readonly tokens: LingThemeTokens;
  readonly desktop?: LingDesktopThemeTokens;
  readonly presentation?: LingThemePresentationSelection;
  readonly scene?: LingThemeScene;
}
```

The `ling-*` namespace is reserved for official themes. The validator does not accept scenes, Presentation Profile custom definitions, or any executable resources that are not built-in sources.

## Identity Rules

- `schemaVersion` must be supported accurately, and no guessing and compatibility with unknown versions are allowed.
- `id` Use lowercase ASCII kebab-case, up to 64 characters.
- `name` Maximum of 80 Unicode characters, no control characters or multi-line text allowed.
- `familyId` is only used for ThemePicker grouping, not for token inheritance.
- `homepage` can only be a `https` URL and can be opened with explicit user action.

## Color Scheme

`colorScheme` is theme package inherent metadata: used for official light/dark fallback after `document.documentElement.style.colorScheme`, native controls and fixed themes expire. Another set of tokens will not be automatically generated for the current topic.

## Required Semantic Tokens

```ts
export interface LingThemeTokens {
  readonly background: {
    readonly app: string;
    readonly panel: string;
    readonly elevated: string;
    readonly subtle: string;
    readonly pressed: string;
    readonly overlay: string;
    readonly code: string;
    readonly sidebar: string;
    readonly composer: string;
  };
  readonly text: {
    readonly strong: string;
    readonly default: string;
    readonly muted: string;
    readonly soft: string;
    readonly inverse: string;
    readonly link: string;
  };
  readonly border: {
    readonly default: string;
    readonly strong: string;
    readonly focus: string;
  };
  readonly action: {
    readonly accent: string;
    readonly accentHover: string;
    readonly accentPressed: string;
    readonly accentForeground: string;
    readonly selection: string;
  };
  readonly status: {
    readonly success: LingSemanticTone;
    readonly warning: LingSemanticTone;
    readonly danger: LingSemanticTone;
    readonly info: LingSemanticTone;
  };
  readonly shadow: {
    readonly low: string;
    readonly medium: string;
    readonly overlay: string;
  };
  readonly native: {
    readonly selection: string;
    readonly scrollbar: string;
    readonly scrollbarHover: string;
  };
}
```

The theme package must provide the complete token set. The registrar does not fill in missing fields from another subject. Body, muted text, focus, status, and accentForeground must pass contrast checks.

## Component Appearance Parameters

`component-tokens.css` provides component default values, and the official `built-in-themes.css` centrally overrides parameters such as rounded corners, borders, local shadows, toolbars, and messages. Shared components only consume these values; component parameters that are not overridden inherit the shared default values.

They are presentation contracts owned by the application code, not new JSON fields in `LingThemeTokens` / `LING_THEME_CSS_VARIABLES`. Theme authors cannot append manifest fields or inject CSS arbitrarily. If you need to persist/import configurable component parameters in the future, you must separately design and synchronize types, verification, mapping, bootstrap and fallback testing; this capability is not currently available.

## Desktop Tokens

```ts
export interface LingDesktopThemeTokens {
  readonly windowBackground?: string;
  readonly sidebarMaterial?: string;
  readonly overlayMaterial?: string;
  readonly titlebarForeground?: string;
  readonly shadowStrength?: number;
  readonly blurStrength?: number;
}
```

Desktop tokens are optional surface enhancements and cannot replicate Button/Dialog/Menu styles. Use the proven opacity fallback when blur is not supported or when the user turns off transparency. macOS and Windows read the same token, the platform adapter only interprets the window material.

## Scene Metadata

```ts
export type LingBuiltInSceneId =
  | "forest-breeze"
  | "ocean-drift"
  | "midnight-aurora"
  | "farbound-journey";

export interface LingThemeScene {
  readonly id: LingBuiltInSceneId;
  readonly mascot: boolean;
  readonly corners: boolean;
}
```

- `scene` can only appear in the official built-in manifest.
- The scene ID must exist in the renderer registered by the application.
- The manifest cannot save SVG, CSS, image paths, scripts, coordinates, opacity, selectors, or remote URLs.
- The scene renderer is responsible for integrating the background and the corresponding thumbnail; the new Core IP and startup animation are paused, and the characters are not superimposed separately or the original logo is replaced.
- Classic `ling-light` / `ling-dark` does not declare scene.

## Presentation Selection

```ts
export type LingPresentationProfileId =
  | "ling-standard"
  | "ling-glass"
  | "ling-immersive"
  | "ling-illustrated";

export interface LingThemePresentationSelection {
  readonly profileId: LingPresentationProfileId;
  readonly surfaceIntensity?: "subtle" | "balanced" | "strong";
  readonly artworkIntensity?: "subtle" | "balanced" | "strong";
  readonly decorationSet?: "none" | "home-corners";
}
```

Theme Pack can only select Profiles that exist in the registry and cannot provide a Profile definition. Feature must not write style branches based on Profile ID, only the AppShell presentation layer can consume it.

## Theme Bootstrap

Built-in themes serve the first frame directly from the compiled manifest and CSS layer, eliminating the need for localStorage to hold large variable snapshots. History local-import/local-generated bootstrap snapshot is no longer authorized for the first frame to avoid old imported theme flashbacks.

## Variable Map

```text
tokens.background.app              -> --ling-bg-app
tokens.background.elevated         -> --ling-bg-elevated
tokens.text.default                -> --ling-text-default
tokens.border.focus                -> --ling-border-focus
tokens.action.accent               -> --ling-action-accent
tokens.status.danger.foreground    -> --ling-status-danger
tokens.status.danger.background    -> --ling-status-danger-bg
tokens.status.danger.border        -> --ling-status-danger-border
```

Variable mapping is applied by a single runtime style owner. Feature does not read the manifest or assemble variable names directly.

## Validation Boundary

- Color must be a safe hex, rgb(a), hsl(a), or restricted color-mix value.
- shadow cannot contain executable CSS.
- The integrity of scene, profile, identity and token is uniformly checked by validator.
- User-defined backgrounds do not enter the Theme Pack schema, nor do they change theme tokens.
