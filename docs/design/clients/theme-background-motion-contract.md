# Unified design plan for official scene themes, backgrounds and interactive effects

Status: Product and technology contract; built-in scene themes and custom media backgrounds are being implemented; platform release is still based on independent thresholds. \
Owner: theme and presentation delivery track\
Last verified: 2026-10-28 (Current scene and component ownership are synchronized)
Document type: product and interaction contract\
Code and test anchors: `packages/ui-react/src/theme/built-ins/`, `packages/ui-react/src/theme-scene/`, `apps/web/src/shared/ui/background/`, `apps/web/e2e/full-window-background.spec.ts`\
Related: [UI Visual Adaptation Implementation Plan](../platform/plans/ling-journey-ui-adaptation-implementation-plan.md), [Implementation Plan](../platform/plans/full-window-theme-background-implementation-plan.md), [Acceptance Matrix](../platform/plans/full-window-theme-background-acceptance-matrix.md), [Theme System](ui/themes/README.md), [Ling Core IP Design Contract](../platform/ling-core-ip-design.md).

## 1. Product direction

Ling's subjects are officially curated complete visual scenes. The default theme list offers Classic Light, Classic Dark and four official scene themes. The current scene uses the confirmed integration image, the new Core IP and startup animation are paused, and the original logo is retained. Each scene theme is also defined:

- Background images and thumbnails from the same source;
- Left sidebar, button, selected state, focus and status color;
- Panel materials, masking, and readability strategies;
- Scene thumbnail in the theme list.

Users choose a theme and get the complete atmosphere. Custom uploaded backgrounds are explicitly personal overlays and do not replace the official scene theme, nor do they require the user to take on color design work.

## 2. Topic source boundaries

Ling does not provide a theme package import entrance, nor does it provide a Theme Studio/Quick Theme generation entrance. Theme sources are only official themes built into the application and approved by product design and engineering.

Existing locally imported or generated theme data will not continue to be displayed, repaired, imported, re-imported or generated as new capabilities; when a historical selection is encountered during runtime, it will fall back to the official light or dark theme according to the color mode. Existing stored data will not be deleted due to rollback, and can be cleaned up later by a separate migration task.

## 3. The first batch of official themes

| Theme | Light and Dark | Atmosphere | Essential Visual Elements |
|---|---|---|---|
| `ling-light` | Light | High-density classic light-colored workspace | Solid color surface, no scene illustrations |
| `ling-dark` | Dark | High-density classic dark workspace | Solid color surface, no scene illustrations |
| `ling-breeze` | Light | Morning light in the forest | Integrate natural real photos and corresponding thumbnails |
| `ling-ocean` | Light | Summer Beach Comics | Integrated beach illustrations, warm white light blue surface and coral accent |
| `ling-night` | Dark | View of the valley mecha | Confirmed valley map, graphite surface and copper-gold accent |
| `ling-journey` | Dark | Traveling to Ask for the Sword | Integrating static master image, dark blue surface and warm gold emphasis |

The topic ID is the project identifier, not the presentation branch. Feature does not write styles based on theme ID; the shared presentation layer only consumes scenes, tokens and profiles in the manifest.

## 4. Visual structure

| Layers | Owner | Content | Borders |
|---|---|---|---|
| Theme Pack and component appearance | `ui-react` built-ins / shared CSS | Complete semantic token, approved component parameters, scene metadata, profile selection | Does not change control height, hit area, layout, structure, logo, icon, copywriting or state machine |
| Core IP | Original design contract and historical assets | New IP solution currently suspended | Not required for new themes and does not replace the original Logo |
| Scene artwork | Application code | A shared full window integrates image/video layers and same-origin thumbnails | Does not read any user path, does not execute package resources, does not overlay characters separately, does not copy the player for each panel |
| Presentation Profile | Application code | Panel transparency, masking, safe areas, and readability | No arbitrary CSS, coordinates, opacity, or selectors passed in by the theme |
| Custom background | User preferences and managed repositories | Local static image or video wallpaper | Explicitly override official scenes; clear to return to theme default screen |
| Partial feedback | `ui-react` and business status | Card soft glow, drag-and-drop border, one-time edge shimmer | No claims of successful verification, saving or uploading |

The component-level visual of all themes and new modules is owned by the [Shared Component Theme Contract](component-theme-presentation.md), including parameter default values, extension methods, Shell, Composer, common controls, Overlay, status and acceptance. Journey's original plan retained specific themes and historical boundaries; this contract has context, transparency, protective surfaces, and fallback rules.

The official scene uses in-app managed images or vector resources to register sources, licenses and distribution boundaries; it does not contain pseudo controls, watermarks, logo replacement or runtime remote resources, and does not use background characters to express business status. Material boundaries are managed by asset contracts and provenance records.

## 5. Theme Selector

The topic list directly displays "scene thumbnails":

- The scene theme uses thumbnails with the same origin as the full-window background;
- Classic light/dark colors continue to use simple color palettes;
- Selected, hover, keyboard focus, and disabled states inherit existing semantics;
- Operations such as import, re-import, deletion, repair, and theme creation are not displayed;
- Theme names, shading, and "Built-in" sources remain accessible text.

Theme selector is still single selection. System is the parsing strategy, not the third topic.

## 6. Customize the background

Users can upload a local media file in "Settings → Interface Preferences → Background" to overwrite the current theme's default screen.

| Type | Format | First Issue Rules |
|---|---|---|
| Static images | PNG, JPEG, static WebP | Maximum 16 MiB, 8192 per side, 16 million pixels; direction/color normalized and saved in equal proportions to within 2560 per side and 4 million pixels |
| Dynamic wallpaper | MP4, WebM | Maximum 64 MiB, 4096 single side, 120 seconds; save original file locally, no transcoding; mute loop playback |

Reject GIF, APNG, animated WebP, SVG, remote URLs, folders, multiple files, and unknown formats. If you want to add formats later, you must also update the verification, performance budget, and platform acceptance.

The custom background and theme color matching remain independent: switching themes retains user media and only recalculates masks and materials; "Restore default background" only clears user media and returns to the current theme's own scene or solid color.

## 7. Continuous background visibility

Background visibility uses a continuous slider instead of three levels of subtle / balanced / strong.

- The stored value is `opacity`, range 20%–100%, default 60%.
- UI copy uses "background visibility"; the internal mask is `1 - opacity`.
- The old three levels of data migration are: subtle 45%, balanced 60%, and strong 75%.
- Hide decorative background below 1180px; 1180–1280px converge visibility above 60% to 60%.
- Open main canvas dyeing alpha = current theme ambient baseline × (1 − effective visibility), the total exposure of the picture strictly increases with visibility; when the wide window homepage is 100%, the main canvas mask will no longer be superimposed. Disables the full-screen contrast solver from inversely darkening when increasing visibility. The exposed title on the homepage is protected with a partial glyph halo with a semantic background, and the background remains transparent; body text, code, inputs, tables, approvals, window controls, and protected routes continue to use their own read-protected surfaces.
- Set the 20%–100% visibility of the small preview display draft request, without applying the 60% upper limit of the current window; the central scene remains transparent, indicating that the content bar and side panels retain the material, to avoid the entire protective layer without text from canceling the slider effect. The actual application page is still subject to the above window/surface policy, and read protection is limited to the component carrying text. When adjusting parameters, it will prompt that they are not applied and will be persisted after application; canceling will restore the saved parameters.
- Background operations share the horizontal button area and wrap when there is insufficient space. "Use recommended settings" is hidden when the current parameters are consistent with the recommended profile; visibility, focus, or pause will only be displayed when they deviate from the recommended values, and restoration of recommendations still needs to be applied and saved.
- Save/restore default success is briefly confirmed by the only global success Toast, and the shared default of 3 seconds, hover/focus pause, and stable scope deduplication are used; the background area does not retain the resident "background saved" state or independent timer. Failure will continue to be displayed in the original operation area.

The slider only changes the visual intensity and does not change the theme token, execution business status or background file.

## 8. Live wallpaper life cycle

Live wallpapers are only enabled if explicitly uploaded and applied by the user:

- Use a shared `<video muted loop playsinline>` layer and do not create a panelized player;
- Pause when the page is hidden, and resume according to current preferences when it becomes visible again;
- `prefers-reduced-motion: reduce` does not play automatically, retains the static first frame or the theme solid color fallback;
- forced-colors or hides decorative media when reducing transparency, preserving clear surfaces;
- When decoding fails, resources are damaged or capabilities are unavailable, the theme will return to the default screen without overwriting submitted preferences;
- Release object URLs, candidate tasks, and old resources when replacing, canceling, cleaning, and uninstalling;
- Does not automatically extract video color and does not change UI color matching frame by frame.

Official `farbound-journey` uses a managed, static WebP master image; characters, sword light, black smoke, red cracks, embers, clouds and fog have been composited in the same frame, and no character SVGs are overlaid at runtime, nor is an official video player created. Custom dynamic wallpapers are enabled after the user uploads MP4/WebM.

## 9. Interactive effects

Follow the restrained feedback principle of P1:

- The theme card retains low intensity and follows soft light;
- The file enters a valid target and displays a focus color border and a 5% accent color base;
- After dropping the non-empty file, a 56px × 2px shimmer appears on the nearest edge, moves about 13px along the edge, and fades out within 180ms;
- Cancel following and moving shimmer when reducing dynamic effects, retaining static boundaries, focus and business status;
- Circular ripples, global fluid cursors, button snaps, text refraction, continuous lightning, or decorative high-frequency loops are not used by default; the only exception is the theme-scoped sword light trail of `ling-journey`, see 9.1.

### 9.1 Topic-scoped sword light traces (`ling-journey` only exception)

`ling-journey` (scenario `farbound-journey`) allows a global pointer light trail as a "sword across the page" theme language. This light trail is a theme asset, not a product-level animation: other themes, default themes, and no-scene themes are not enabled, and no switch is provided.

- Implementation: `apps/web/src/shared/ui/background/sword-light/`'s self-developed WebGL2 light trace, using the standard GPU stable-fluids pipeline (force and dye spreading along the pointer segment, velocity self-convection, divergence, Jacobi pressure iteration, pressure gradient projection, MacCormack dye convection, six-level mip bloom, exponential tone mapping synthesis), without introducing third-party component code;
- Morphological constraints: The core is a slender bright line with an independent wide and thin halo. The head is close to the pointer and closes to a small dot, and the tail end is naturally tapered; the dye injection is saturated according to the channel, and any hand feeling parameters do not allow the head to pile up into a white wedge or allow the bright spot to cross the cursor; the pointer follows the critical damping spring analytical solution to ensure that the frame rate is independent and does not overshoot;
- Mount point: shared background layer `WorkspaceBackgroundLayer`, conditional `scene === "farbound-journey"`, located above scrim and below the application surface, `pointer-events: none`, `aria-hidden`, not involved in hit testing and focus order;
- Color matching: main light `#c49a63` (`action.accent`), secondary light `#9a7448` (`action.accentPressed`); the actual measurement in the development environment is alpha overlay (`mix-blend-mode: screen` is eaten by the ancestor isolation layer, declared to be retained but not used as a semantic dependency), canvas alpha Following the brightness, unlit pixels are completely transparent; the warm gold only acts as a thin line light trace, does not form a large area of orange gradient, and does not enter the business state color;
- Reduce dynamic effects: `prefers-reduced-motion: reduce` does not mount the component (not disable launch after mounting), which is synonymous with "no automatic playback" of the video wallpaper;
- Life cycle: `motion.visible` is uninstalled when the page is hidden; when the window is narrower than 1180px, forced-colors, and the transparency is reduced, it is `display: none` as a whole as the background layer; the component only starts RAF on demand after the pointer enters, moves, or is clicked, and `linger` clears the screen and stops the animation cycle after being silent;
- Capability fallback: When WebGL2 or `EXT_color_buffer_float` is unavailable, the component exits silently, retains the static master image, does not write error status, and does not change preferences;
- Performance: `devicePixelRatio` caps at 2, `IntersectionObserver` pauses when invisible;
- Boundary: Light traces do not read page content, do not write business status, and do not modify tokens; cards, buttons, text, and pop-up layers do not superimpose the second set of light effects; the theme still takes effect when the user uploads a custom picture or video wallpaper, but the official static master image is replaced.

## 10. Readability and fallback

Backgrounds should never sacrifice work readability:

- At least 4.5:1 between main text and small text, and at least 3:1 between large text and meaningful non-text boundaries;
- Use solid-color canvas for intensive pages such as settings, diagnosis, and approval; pop-up windows, text, code blocks, input boxes, tables, cards, and selected details inspectors maintain read-protected surfaces. Ordinary workspace, dialogue and management first-level pages allow the background to show through; media-canvas retains the environment background but protects its content panel. The new module is classified by shared policy and cannot block the full window background by itself;
- Pictures/videos are only for the environment and atmosphere and do not bear responsibility for business status;
- Fallback to a clear token-only surface when colors cannot be reliably parsed, resources are not ready, forced-colors, transparency is reduced, or the window is too narrow;
- Theme switching preserves page, focus, scrolling, draft, and execution binding and does not trigger a new Run.

## 11. Delivery Phase

| Stages | Delivery | Release Conditions |
|---|---|---|
| S0 | New Core IP and startup animation | Currently paused, retain the original logo; do not block theme access |
| S1 | Six sets of built-in themes, four sets of scenes, thumbnails and component parameters; removal of import/generation entrance | Built-in verification, adaptation of shared components to all themes/states, passing of homepage/session/management page/overlay screenshots; separate record of art confirmation |
| S2 | Custom static image background migration to continuous visibility | Legacy data migration, Web/Desktop storage, preview, purge and restore via |
| S3 | Local MP4/WebM live wallpaper | Format/size/duration verification, play/pause/reduced-motion, resource release and performance budget passed |
| S4 | Platform Acceptance | macOS arm64/x64, Windows signed packages, native drag and drop, performance and readability acceptance closure |

P1 local feedback and old P2 static background historical evidence only serve as a basis for regression and do not close S1–S4.
