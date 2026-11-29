# Ling's Journey to the Sword Theme Design Contract

Status: The first set of official static scene themes; the static master image has been connected to the real browser, and the dynamic wallpaper is only reserved for user customization.

Owner: theme and presentation delivery track\
Related: [UI Visual Adaptation Implementation Plan](plans/ling-journey-ui-adaptation-implementation-plan.md), [Official Scene Theme and Customized Media Background Implementation Plan](plans/full-window-theme-background-implementation-plan.md), [Unified Contract](../clients/theme-background-motion-contract.md), [Theme System](../clients/ui/themes/README.md)

## 1. Topic positioning

`ling-journey` is Ling's first set of themes for cultivating immortals. It shows a group of anonymous sword immortals running through mountains, seas, clouds and mists with different body movements, sword power and sword light, rushing towards the dead land in the distance that has not yet calmed down. The theme expresses the determination, loneliness and sense of responsibility of "going forward only from now on", emphasizing the distance, depth, blank space and aftertaste. Every long-distance traveler only moves towards the dangerous destination, and the composition does not arrange a turnaround path.

"Sword comes" is only used as an emotional reference: far journey, mountains and rivers, sword light, silence after slaying the demon. The theme does not reuse its characters, costumes, locations, props, lines, compositions or identifiable art assets, nor does it use any ready-made wallpapers directly as Ling built-in resources.

This topic does not rely on Ling Core IP and homepage startup animation for the time being. The Far Traveler is an anonymous silhouette in the scene; after the IP is confirmed in the future, it can be accessed as an independent optional narrative layer without modifying the theme token, material and background life cycle.

## 2. Visual Motif

### 2.1 Composition

- The frame is designed in 16:9, adapting to the full-window background and theme card thumbnails.
- About 55% of the area on the left and center is kept low-detail and low-contrast, leaving a safe area for the sidebar, main text, and input box.
- Four to five travelers, with their different sword lights and demon tides, are concentrated in the right perspective, forming a clear rightward travel direction; characters, black smoke, red cracks, embers, sea of clouds and fog bands appear uniformly in the same entire picture.
- Only thin inky ridges or fog edges remain in the foreground, without the use of a black base plate that covers most of the screen.
- The dangerous end point is represented by a broken mountain gate, a black dead zone, a narrow dark red crack, falling sword light and a small amount of embers; no recognizable monster face, body, blood or explosion is drawn.

### 2.2 Color

The theme adopts a dark blue scene with priority on dark colors, and only a restrained warm sword light is retained as the accent color.

| Token | Value | Purpose |
|---|---|---|
| `background.app` | `#0d141c` | Full window basic color |
| `background.panel` | `#111c27` | Main workspace material background color |
| `background.sidebar` | `#101923` | Left column material background color |
| `background.subtle` | `#1b2a38` | hover, weak level |
| `background.pressed` | `#24384b` | pressed status |
| `text.strong` | `#eef3f5` | Headings and strong text |
| `text.default` | `#d2dde2` | Text |
| `text.muted` | `#9babb4` | Auxiliary text |
| `border.default` | `#2b3c49` | Regular border |
| `border.strong` | `#48606f` | Strong border |
| `border.focus` | `#c49a63` | Focus and effective drop boundaries |
| `action.accent` | `#c49a63` | Main button, sword light corresponding accent color |
| `action.accentHover` | `#d5b47d` | hover |
| `action.accentPressed` | `#9a7448` | pressed |
| `action.selection` | `#304556` | Selected |
| `status.info` | `#83b8c8` | Message status |
| `status.success` | `#8fb89b` | Success status |
| `status.warning` | `#d2ab68` | Warning status |
| `status.danger` | `#d48779` | Error status |

The warm golden color of the sword light is only used for a small amount of emphasis and does not spread into a large orange gradient. The dark red color of Yaochao is only a background asset and does not enter the business status color.

## 3. Material and interface adaptation

- The background is a continuous environment layer for the entire window and is responsible for a shared background layer. It is not loaded repeatedly according to the side bar, top bar, and main canvas.
- The default background visibility is 60%, which can still be adjusted by the user with the 20%–100% continuous slider.
- The left column uses about 68% dark ink material; the top column and the main work area use the same low-intensity transparent material to allow the mountain fog to continuously shine through.
- The environment layer of the main workspace remains light and transparent, while Composer, text, code, input boxes, tables, approvals, settings, and pop-up layers maintain opaque semantic surfaces.
- Use a cool blue-gray background color for the selected state and warm gold for the focus border; do not use full row highlights or horizontal stripes for decoration.
- The protected page falls back to the token-only background, and the background does not participate in readability judgment.

Theme switching only updates the manifest, scene resources, and material parameters, and does not change the layout, fonts, icons, logo, business state machine, or current session. The first frame theme script must identify all built-in scene themes and their color schemes to prevent dark scenes from drawing light backgrounds first when refreshing.

Visual reshaping of UI components is owned solely by the [UI Visual Adaptation Implementation](plans/ling-journey-ui-adaptation-implementation-plan.md). This plan splits the sidebar, topbar, Composer, buttons, list rows, pop-up layers, and settings pages into L0–L4 material layers, defines the Default/Hover/Focus/Pressed/Selected/Disabled/Error status, and uses 1440×960 homepage and ordinary session screenshots as the acceptance threshold of "not just a background image".

## 4. Static background design

### 4.1 Static master image

`farbound-journey` uses a complete static WebP master image as the official scene. The characters, sword light, distant black smoke, dark red cracks, embers, sea of clouds and fog belts have all been synthesized in the same picture. The characters are fixed in the right perspective, and the central blank space continues to provide a safe area for the homepage title, Composer and workspace content. Only a shared scene layer is created at runtime, no rider SVG is overlaid, and no additional characters are generated in the center of the screen.

Theme switching, refreshing and decoding failure all point to the same `ling-journey-v4-depth-dark.webp`, ensuring that the first frame is consistent with the page screenshot. Background visibility only affects the environment layer and UI material transparency, and does not change the image color.

### 4.2 Interaction and status

- The theme card hover only displays low-intensity warm golden soft light and does not play additional sword light events.
- File drag in uses existing 1px theme focus border and short edge shimmer, without using circular ripple.
- `prefers-reduced-motion: reduce`, forced-colors, when the window is hidden or performance is degraded, retain the static master image and turn off decorative displacement.
- The custom dynamic wallpaper is enabled after the user uploads local MP4/WebM; after restoring the default background, the user returns to this static master image.

### 4.3 Technical form

Official `farbound-journey` loaded from `SceneArtwork` `ling-journey-v4-depth-dark.webp`. Static resources serve as the sole source for theme thumbnails and full-window backgrounds; no runtime compositing of characters, no official `<video>` is created, and no frame-by-frame color extraction.

- The left column, top column, workspace, Composer, buttons and pop-up layers share the same set of dark blue, cold blue gray and warm gold tokens;
- The main workspace allows the environment layer to show through, while the text, code, input, settings, and pop-up layers retain opaque semantic surfaces;
- Custom live wallpapers still only accept MP4/WebM, and official themes do not include GIF, APNG, or animated WebP as default resources.

### 4.4 Glow Cursor

The theme superimposes a warm golden sword light trail following the pointer on the static master image, making the matter of "a far traveler passing by the paper" true on the big screen. This is the only global animation for this theme and is a theme-scoped exception allowed by [Uniform Contract 9.1](../clients/theme-background-motion-contract.md).

- Implementation: Self-developed WebGL2 light trace, located at `apps/web/src/shared/ui/background/sword-light/`. The pipeline is standard stable-fluids: forces along pointer segments with warm gold dye spreading → velocity self-convection → divergence → Jacobi pressure 20 times → pressure gradient projection → dye convection (MacCormack) → six-level mip bloom → exponential tone mapping composition; visual goals are consistent with the feel described in Unity Contract 9.1 (slender sword light, warm white core, ~1 second aftertaste, click six-way burst), and no third-party component code is introduced.
- Key points for the look and feel (guaranteed by parameters and not allowed to be increased at will): The dye is saturated according to the channel, and the overlapping frames converge towards the upper limit, so when stopping or moving slowly, the head is a small dot instead of an open white wedge; the core profile is peak-shaped rather than flat-top, and the tail end naturally narrows into a needle with the brightness; the pointer follows the analytical solution of critical damping spring, which will not leave a bright spot on the other side after crossing the cursor.
- Color matching: main light `#c49a63`, secondary light `#9a7448`, `mix-blend-mode: screen`. Only thin lines of warm gold remain, without introducing a secondary accent color or spreading the light trail into an orange haze.
- Hierarchy: Hangs above the scrim of the shared background layer and below the application surface; `pointer-events: none`, `aria-hidden`, does not intercept clicks, drag-and-drop, scrolling, selection, or keyboard focus.
- Switch conditions: Do not mount when `prefers-reduced-motion: reduce` is present; uninstall when the page is hidden; hide the window as a whole with the background layer when it is narrower than 1180px, forced-colors, and reduce transparency; silently fall back to the static master image when WebGL2 or `EXT_color_buffer_float` is missing.
- Performance: `devicePixelRatio` Upper limit 2; the component only starts RAF on demand after the pointer is active, clears the screen and stops the loop after being silent; `IntersectionObserver` pauses when the background layer is invisible.
- Boundary: The light trace does not read the page content, does not write the business status, and does not change the token; it does not replace the static master image of `SceneArtwork`, nor does it enter the theme card thumbnail; after the custom picture or video wallpaper takes effect, the light trace is still mounted according to the theme, but the master image is replaced by the user media.

## 5. Asset specifications

- Master: 3840×2160 PNG, retaining paper texture and full composition.
- Product static assets: 2560×1440 WebP, target 300–800KB; theme card cropped from the same master image.
- Official runtime resource: `apps/web/public/themes/ling-journey/ling-journey-v4-depth-dark.webp`; does not use remote URLs. WebM from the previous round of integration remains in the resource directory as historical exploration material, but is not loaded by default by `ling-journey`.
- Does not include text, watermarks, logo replacement, third-party IP, identifiable faces and brand clothing.
- Current candidates: `.ling-stack/acceptance/theme-scene-candidates/ling-journey/ling-journey-v3-multiraid-sunset.png`, `ling-journey-v4-multiraid-ui-safe.png`, `ling-journey-v5-multiraid-night.png`, `ling-journey-v6-depth-dark.png`; runtime uses `ling-journey-v6-depth-dark.png` compressed `ling-journey-v4-depth-dark.webp`.
- The candidate master image is a visual review asset; `ling-journey-v4-depth-dark.webp` serves as the official static resource for theme cards and full-window backgrounds. The official release is still pending acceptance of cross-platform clarity, readability and signed installation packages.

## 6. Implement the split

| Stages | Work | Acceptance |
|---|---|---|
| J0 | Select the direction of the master image, confirm the blank space, Far Traveler proportion and the intensity of the demon tide | The theme card and full-window static screenshot pass the visual review |
| J1 | Connect theme manifest, tokens, scene metadata to built-in registry | validator, theme selector and fallback through |
| J2 | Cut the master image into product resources and connect to the unified background layer and material resolver | The side bar, top bar, and main canvas are continuously exposed and the text is clear |
| J3 | Solidify the high-detail static master image and connect the entire window material | Check that there is no interference in the center, the characters are only in the right perspective, the scene and UI are natural, and the text and input remain clear |
| J4 | Real browser and Electron preview acceptance | Multi-state screenshots, static calculation styles, console, performance and resource release evidence are complete |

## 7. Public reference and selection

- Rive's state machine and parallax cases are suitable for reference to the implementation of "multi-layer independent motion + state triggering" without directly introducing its materials: [Rive state machines](https://github.com/rive-app/help-center/blob/master/runtimes/state-machines.md), [Rive parallax example](https://rive.app/community/files/299-648-the-balloonist/).
- `shan-shui-wallpaper` shows how landscapes, moonlight, fog, and day and night changes form low-frequency dynamic wallpapers; its author explicitly limits reuse, so it is only for research reference and does not copy the material or training style: [shan-shui-wallpaper](https://www.int80h.de/wallpaper/lingdong/?lang=zh-Hans).
- The sword light trail should draw on the layered logic of "blade trail + short hit flash", but converge to a thin line event in Ling without using gamified explosion effects: [Stride trail tutorial](https://doc.stride3d.net/4.0/en/Manual/particles/tutorials/create-a-trail.html).

## 8. Current conclusions

The current direction of this theme is "long ink scroll + group portraits of sword immortals + black smoke, red dead zone, and clouds frozen in the same static master image", not a highlight battle wallpaper. Use `ling-journey-v4-depth-dark.webp` as the theme card and the entire window background at runtime; the old scenery-only + SVG rider path has been removed to avoid central clutter and delamination of characters and background. The sword light trail of 4.4 is the only global animation effect of this theme. It should be implemented as it is in the upstream and wait for the visual review. If it fails, it will not enter the theme card and publish screenshots.
