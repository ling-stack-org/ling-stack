# Official scene theme and custom media background implementation plan

Status: active implementation plan\
Owner: theme and presentation delivery track\
Last verified: 2026-10-26\
Document type: implementation plan and task split\
Supersedes: Old "Whole Window Static Background P2" implementation plan; long term behavior jointly owned by [Unified Contract](../../clients/theme-background-motion-contract.md), [Ling Core IP Design Contract](../ling-core-ip-design.md) and [UI Visual Adaptation Implementation Plan](ling-journey-ui-adaptation-implementation-plan.md)\
Code and test anchors: `packages/ui-react/src/theme/built-ins/`, `packages/ui-react/src/theme-scene/`, `packages/ui-react/src/theme-picker/`, `apps/web/src/shared/ui/background/`, `apps/desktop/main/backgrounds/`, `apps/web/e2e/full-window-background.spec.ts`

## 1. The goal of this period

Upgrade the theme from "Color theme + user-assigned background" to "Official scene theme + optional personal media overlay":

1. Ling only provides official built-in themes and does not provide theme package import or Theme Studio generation entrance.
2. First establish the Ling Core IP, and then provide four complete sets of scene themes: `ling-breeze`, `ling-ocean`, `ling-night`, and `ling-journey`.
3. The theme list directly displays scene thumbnails, and the user chooses the complete atmosphere; the four scenes share the same Core IP, and only the materials, props, postures and scenes are changed.
4. Custom upload background supports static images and local MP4/WebM dynamic wallpapers.
5. Background visibility changed from three levels to a continuous slider, and is compatible with old preference migration.
6. After the background layer is stable, press [UI Visual Adaptation Implementation Plan](ling-journey-ui-adaptation-implementation-plan.md) to complete the complete theme expression of the side bar, top bar, Composer, common controls, pop-up layer and settings page.

This issue does not include theme stores, remote themes, third-party theme package artwork, automatic color picking, program-generated backgrounds, video transcoding, cloud synchronization or mobile terminal acceptance.

## 2. Product baseline

| Project | Decision |
|---|---|
| Theme source | Only use official built-in manifests compiled into `@ling-stack/ui-react` |
| Import/generate theme | Product entrance removed; historical data is retained but not displayed as available themes, historical selection falls back to official light/dark colors |
| Scene theme | manifest provides tokens, scene metadata, and Presentation Profile; scene renderer is owned by application code |
| Core IP | Silhouettes, faces, proportions, material variants and scene usage rules are owned by [Ling Core IP Design Contract](../ling-core-ip-design.md) |
| Default background | The classic theme is a solid color; the scene theme is an in-app managed scene resource |
| Custom background | Overwrite the theme default screen after the user explicitly uploads local pictures or videos |
| Clear background | Only remove user media and return to the default screen of the current theme; do not reset the theme |
| Visibility | Continuous `opacity`, 20%–100%, default 60%; old three-level mapping is 45% / 60% / 75% |
| Page material border | Chat-related pages allow the background to show through; first-level management pages such as media production, plug-in management, and automation and their top bars use opaque canvas; dense pages such as settings, diagnostics, approvals, etc. also use solid-color canvas |
| Settings entrance | Keep the theme area and background area in "Settings → Interface Preferences" as one destination |
| UI visual adaptation | The independent UI solution has component level, material, status and screenshot threshold; this plan only has the background layer and route surface policy |

## 3. The first batch of scene themes

| ID | Name | Color Direction | Scene Content |
|---|---|---|---|
| `ling-breeze` | Ling Breeze | Green, light beige, natural and clear | Sky, branches, distant and near tree layers, paths, Ling characters, corner branches and leaves |
| `ling-ocean` | Ling Ocean | Blue, white sky, sea surface | Clouds, horizon, waves, boat, Ling character |
| `ling-night` | Ling Night | Dark blue, purple, cyan aurora | Starry sky, aurora, mountains, moon, Ling character |
| `ling-journey` | Ling Journey | Dark blue, warm gold, Far Journey to Ask for the Sword | Managed static master map, valley, sea of clouds and distant light and shadow |

Each set of themes must pass existing token integrity and contrast verification. Scene illustrations can only be registered by application code and cannot come from user paths or remote resources; they do not contain readable text, third-party IP, pseudo-controls, or brand substitutions. The characters in all scenes must comply with the Ling Core IP contract and cannot be transformed into different characters.

## 4. Module responsibilities

| Module | Placement | Responsibilities |
|---|---|---|
| Subject type and verification | `packages/ui-react/src/theme/types.ts`, `validate-theme.ts` | Add optional `scene` metadata; only allow known built-in scenes; keep token integrity and contrast verification |
| Core IP | `docs/design/platform/ling-core-ip-design.md`, subsequent managed visual assets | Complete character setting and review of four theme variations before entering scene production |
| Built-in theme | `packages/ui-react/src/theme/built-ins/` | Provides four sets of official scene manifests; classic light/dark remains sceneless |
| Scene rendering | `packages/ui-react/src/theme-scene/` | `SceneArtwork` serves static scene thumbnails and full-window images; `farbound-journey` loads managed static WebP master images by default |
| Theme selector | `packages/ui-react/src/theme-picker/` | scene theme renders large thumbnails; classic theme retains color palette |
| Theme settings | `apps/web/src/features/settings/InterfaceThemeSettings.tsx` | Only display built-in themes; remove import, create, repair, delete and preview entries |
| Background model | `packages/ui-react/src/theme/background/` | preference v2: selection + opacity; compatible with v1 strength migration; supports image/video asset metadata |
| Web background repository | `apps/web/src/shared/ui/background/` | Pictures continue to be standardized; videos are verified for format/size/duration and saved as-is; IndexedDB transactions, revisions and receipts remain unchanged |
| Desktop background repository | `apps/desktop/main/backgrounds/` | Image continues codec; Video only accepts bounded MP4/WebM bytes and is managed and saved as is; main process re-validates digest and size |
| Shared background layer | `apps/web/src/shared/ui/background/WorkspaceBackgroundLayer.tsx` | Prioritize display of custom media; without customization, all scenes (including `farbound-journey`) display static `SceneArtwork`; only user-defined videos are responsible for playback, pause and reduced-motion |
| Setting operations | `apps/web/src/features/settings/InterfaceBackgroundSettings.tsx` | File selection, drag and drop, preview, continuous slider, apply, cancel, restore default background |
| UI visual adaptation | See [`ling-journey-ui-adaptation-implementation-plan.md`](ling-journey-ui-adaptation-implementation-plan.md) | The theme material and interaction state of sidebar, topbar, Composer, control, pop-up layer, and settings page; do not change the business state machine |

## 5. Data model

### 5.1 theme scene

```ts
type LingBuiltInSceneId = "forest-breeze" | "ocean-drift" | "midnight-aurora" | "farbound-journey";

interface LingThemeScene {
  readonly id: LingBuiltInSceneId;
  readonly mascot: boolean;
  readonly corners: boolean;
}
```

`scene` is an optional field and is only allowed for built-in manifest. The underlying validator rejects non-built-in scenes.

### 5.2 Background preference v2

```ts
type BackgroundSelection =
  | { readonly kind: "none" }
  | { readonly kind: "local-image"; readonly assetId: string }
  | { readonly kind: "local-video"; readonly assetId: string };

interface BackgroundPreference {
  readonly schemaVersion: 2;
  readonly revision: number;
  readonly selection: BackgroundSelection;
  readonly opacity: number; // 0.2–1
}
```

`none` means following the theme's default screen, not closing the theme's own scene. v1 `{ strength: "subtle" | "balanced" | "strong" }` is mapped to `opacity: 0.45 / 0.60 / 0.75` when read; the next commit writes v2. payload digest overrides expectedRevision, selection and opacity. The Web IndexedDB version is not upgraded immediately; record-level migration is performed when the repository is read.

### 5.3 Background asset

```ts
type BackgroundAsset =
  | { readonly kind: "image"; readonly assetId: string; readonly mimeType: "image/png"; readonly byteLength: number; readonly width: number; readonly height: number }
  | { readonly kind: "video"; readonly assetId: string; readonly mimeType: "video/mp4" | "video/webm"; readonly byteLength: number; readonly width: number; readonly height: number; readonly duration: number };
```

Add `kind: "image"` when reading old PNG assets. Videos are saved in original MP4/WebM bytes without transcoding; size and duration are used for verification and display. The security root is still the byte size, container signature, digest, managed path and browser decoding results.

## 6. Key implementation

### 6.1 Core IP and scene themes

First complete the Ling Core IP turnaround and the four-theme variant table, and then redo the formal scene. The four background images must share the same character outline and face rules, and only change the material, color, props, posture, and light and shadow.

`SceneArtwork` Use inline SVG, designed in 16:9 and with full window coverage via `preserveAspectRatio="xMidYMid slice"`. Breeze, Ocean, and Night continue to be drawn by SVG; Journey's SVG only loads the managed static master image and does not render rider, sword light or other additional character nodes; the scene definition is registered by the application and does not allow the theme package to be passed into SVG.

`ThemePickerOption` Add optional scene. The scene theme card displays a large thumbnail of about 84px, and the classic theme maintains a 44px color palette. `WorkspaceBackgroundLayer` Give priority to displaying customized media; display the theme scene when there is no customization and the manifest has scene; otherwise, keep the solid color.

`data-user-background="ready"` indicates that shared background resources are available, `data-ui-background-visible` indicates whether the current route displays the background, and `data-background-source` distinguishes between `theme-scene`, `local-image`, `local-video` and `theme-solid`. Only chat-related pages are allowed to see through the background by the presentation policy; first-level management pages and top bars such as media production, plug-in management, and automation use opaque canvases. Intensive pages such as settings, diagnostics, approvals, etc. also use solid backgrounds. Pop-up windows, cards, forms, and detail inspectors are always kept solid by their own policies.

### 6.2 Continuous visibility

`InterfaceBackgroundSettings` Replaces the three-level Select with a range slider. Slider values are integer percentages from 20–100; 0.2–1 are stored internally. Preview and full window use the same opacity. `backgroundRecipe(opacity)` Output `scrim = 1 - opacity`; Panel and sidebar alpha continues to be tightened by the contrast resolver. 1180–1280px Convergs visibility above 60% to 60%.

### 6.2A UI visual adaptation boundary

The background layer only has the scene, environment and route-aware surface policy of L0–L2. The component-level vision of Composer, buttons, lists, cards, Tabs, status, Dialog, Popover, Menu, Toast, Tooltip and settings pages must be implemented according to [UI Visual Adaptation Implementation Plan](ling-journey-ui-adaptation-implementation-plan.md). The `ling-journey` topic ID branch must not be added to the business component during implementation; the component only consumes shared semantic variables and presentation profile.

### 6.3 Live wallpaper

File entry accepts MP4/WebM. Video max 64 MiB, 4096 per side, 120 seconds. First check MP4 `ftyp` or WebM EBML signature, then use temporary object URL in renderer to verify decodability, width, height and duration.

Desktop prepare does not transcode. The main process only accepts candidates that have been verified by the renderer, rechecks the bytes, signature, size and digest, and stores the metadata as presentation information. The renderer must not be submitted if it cannot decode it.

Use `muted`, `loop`, `playsInline`, `preload="auto"` to share video; the page is hidden and paused, and resumes after being visible; reduced-motion does not play automatically; decoding errors fall back to the theme's default screen. Replace, cancel, clear, and unmount all release the object URL and candidate lease.

### 6.4 Remove import/generate theme entry

`InterfaceThemeSettings` Only renders built-in theme cards, not Theme Studio, Import, Reimport, Delete, Repair or Preview operations. `PersonalInterfaceSettingsPanel` Remove quick-studio surface. `ThemeProvider` No longer installs local import/generated manifests into the runtime registry; historical fixed selection falls back to the official theme by color mode after the registry is ready. Historical bootstrap snapshots are no longer authorized for non-built-in first frames.

The underlying package repository, IPC and historical data will not be deleted yet; subsequent cleanup will be handled by separate migration and rollback plans.

## 7. Task splitting

| Task | Dependencies | Completion Conditions |
|---|---|---|
| S0-T1 Core IP Design | This document and IP contract | V1.2 Ink Lingtai Heart Seal component, Samsung peak-shifting animation and Web homepage screenshots have been implemented; after the final visual of the product is confirmed, four more theme variations will be added and passed manual review |
| S1-T1 Documentation and Product Boundaries | None | Unified contracts, implementation plans, acceptance matrices, and topic docs consistent with new boundaries |
| S1-T2 scene types and built-in themes | S0-T1, S1-T1 | Four manifests passed validator; built-in list and fallback correct |
| S1-T3 SceneArtwork | S1-T2 | Four scenes available for thumbnail and full window; no external resources; reduced-motion no animation |
| S1-T4 theme selector and setting entrance | S1-T3 | scene thumbnails, keyboard/selection status are normal; import/generation entrance is not visible |
| S1-T5 full-window scene wiring | S1-T3 | The scene continuously reveals when there is no custom background; the theme switching/protection routing/narrow window behavior is correct |
| S1-T6 UI visual contract and token | S1-T1 | L0–L4 material, component matrix, state contract and 1440×960 baseline screenshot passed review |
| S1-T7 Shell is compatible with Composer | S1-T6 | Sidebar, top bar, homepage, Composer, quick entry and drag-and-drop status have clear Journey vision |
| S1-T8 general control and Overlay adaptation | S1-T6 | Button, IconButton, Tabs, List, Card, Dialog, Popover, Menu, Toast, Tooltip status consistent |
| S1-T9 settings are adapted to the theme selector | S1-T6 | The level and status of theme cards, background settings, slider, and protection settings pages are consistent |
| S2-T1 preference v2 and slider | S1-T1 | v1 migration, opacity digest, Web/Desktop commit/read passed |
| S3-T1 video model with web validation | S2-T1 | MP4/WebM size, signature, metadata, candidate release and error path pass |
| S3-T2 video rendering and Desktop storage | S3-T1 | Shared video play/pause/reduced-motion; Desktop original save and restore via |
| S4-T1 regression and visual acceptance | S1–S3 | typecheck, lint, model tests, focused E2E, real browser screenshots and console error-free |
| S4-T2 platform release | S4-T1 | Signature macOS/Windows, native drag and drop, performance, memory and readability matrix closed |

Execution sequence: S0-T1 → S1-T1 → S1-T2/S1-T3 → S1-T4/S1-T5 → S1-T6 → S1-T7/S1-T8/S1-T9 → S2-T1 → S3-T1 → S3-T2 → S4-T1 → S4-T2.

## 8. Fallback and verification boundaries

When the code is rolled back, the scene renderer, dynamic wallpaper and new settings entrance are closed, and the background data and theme selection submitted by the user are retained. When the old code of v2 preference cannot be read, compatible fallback versions should ignore background capabilities and fall back to official solid colors/scenes without deleting user data. The historical imported theme only goes back to the official theme and does not automatically delete the package data.

This plan defines the current source code implementation path. Any "done" conclusion must be based on this round of builds, model testing, focused Playwright, real browser screenshots, and platform acceptance; the old static background report only certifies the old P2, not that the scene theme, video wallpaper, or continuous visibility has been accepted.
