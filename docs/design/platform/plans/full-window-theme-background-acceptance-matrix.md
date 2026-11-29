# Official scene theme and custom media background acceptance matrix

Status: acceptance specification; see the subsequent verification report for the execution status of this machine\
Owner: theme and presentation delivery track\
Last verified: 2026-10-27\
Document type: acceptance and platform gate specification\
Code and test anchors: [Implementation Plan](full-window-theme-background-implementation-plan.md), [UI Visual Adaptation Implementation Plan](ling-journey-ui-adaptation-implementation-plan.md), [Unified Contract](../../clients/theme-background-motion-contract.md)

## 1. Test layer

| Tags | Environment | Provable Scope |
|---|---|---|
| U | `ui-react` / shared model pure testing | manifest, scene, preference, asset, digest, migration and contrast |
| W | Web repository / IndexedDB | Web candidates, transactions, revision, recovery, cross-tab and compatible |
| N | Desktop main/native fixture | Managed paths, IPC, digest, size, crash recovery and codec/media boundaries |
| B | Chromium E2E / real browser | Setting process, theme switching, screenshots, keyboard, console, resource release |
| D | Target Desktop installation package | Native file interaction, signature resources, first frame, performance, platform media decoding |

Low-level passes cannot replace high-level passes; Web or fixture passes cannot mark Desktop installation packages as passes.

## 2. Function acceptance

| ID | Scenario | Pass Criteria | Layer |
|---|---|---|---|
| BG-01 Theme source boundary | Open interface preferences | Only built-in themes are displayed; there is no import, create, repair, re-import, delete or preview theme package entry | B |
| BG-02 Historical theme rollback | History fixed selection points to local-import/local-generated | The first frame will not flash back to the old theme; after the registry is ready, the official light/dark color mode will be rolled back; the data will not be deleted | U, W, B |
| BG-03 built-in scene manifests | four scene manifests | tokens complete, contrast passed, scene ID known, non-built-in scene rejected | U |
| BG-03A Core IP consistency | Core turnaround with four-theme variant sheet | Four variants share the same silhouette, face and proportions; only material, props, poses and light and shadow changes; no text/watermarks/third-party IP | Manual design review, B |
| BG-04 scene thumbnail | theme list | scene theme displays the same source thumbnail as the full window; the classic theme retains the color palette; selected/focused/disabled normal | B |
| BG-05 full window scene | Select breeze/ocean/night/journey when there is no custom background | One continuous scene reveals the homepage, sidebar, and work area; no independent panel cropping; characters and corner decorations are visible but do not block the operation | B, D |
| BG-06 scene color matching | Four scene themes | The left column, button, selected state, focus, link and status colors are the same color as the scene; the text/input remains readable | U, B, D |
| BG-07 Protect routing | settings, diagnostics, approvals, overlay | Solid color canvas; scene/media does not penetrate the text, code, input, form and approval | B, D |
| BG-07A Management first-level page | media-canvas, plugin-manager, automation | The right canvas and top bar of media production, plug-in management, and automation do not reveal the environment background; chat-related pages still display backgrounds according to themes; cards, inputs, and pop-up layers remain solid | B, D |
| BG-08 Topic switching status | Switch topics when there is draft, focus, scrolling, dock, native pending/ready/blocked/error | Status is retained, Run is not triggered; scenes and tokens are updated synchronously | B, D |
| BG-09 Customize static pictures | Select/drag into PNG, JPEG, static WebP | Preview, apply, replace, cancel, restore default background successfully; image normalization; fail to retain old configuration | U, W, N, B, D |
| BG-10 continuous visibility | Drag the slider 20%–100% | The preview is consistent with the full window; the default value is 60%; the old three-level migration is 45%/60%/75%; 1180–1280 high values converge to 60% | U, W, N, B |
| BG-11 Live Wallpaper Format | MP4, WebM; GIF/APNG/Animation WebP/SVG/Remote URL/Multiple Files | MP4/WebM can be previewed and applied; other formats are explicitly rejected; files are opened without navigation | U, W, N, B, D |
| BG-12 video playback | Apply local video wallpaper | A shared muted loop playsInline video; no split-panel player; no sound; no clear draft/focus | B, D |
| BG-13 Video pause and resume | Page hide/show, window out of focus/focus | Hide pause, visible resume according to preference; no repeated decoding or creation of new URL | B, D |
| BG-14 reduced-motion / forced-colors | OS turns on corresponding preferences | Video does not play automatically or hide decorations; borders, focus, and business text remain visible | B, D |
| BG-15 Damage and Failure | Damaged pictures/videos, missing resources, failed to save, failed to decode | Theme default screen rollback; old committed will not be overwritten; errors can be recovered | U, W, N, B, D |
| BG-16 Storage race | Cross-tab, fast replacement, lost receipt, stale revision, retry after clear | No half-commit, old image resurrection or duplicate assets; authoritative revision convergence | W, N |
| BG-17 crash recovery | Desktop interrupted at asset staged/published, config staged/published | old state before submission point, new state after submission point; temporary storage recycling | N, D |
| BG-18 Resource Lifecycle | Replace/Cancel/Purge 20 rounds | Zeroing of object URLs, candidate tasks, and old resources; no persistent rAF/timers; no leaky growth | W, B, D |
| BG-19 Native file interaction | File selection, single file drag-in, multiple files, non-files, cancel | macOS Finder / Windows Explorer real cross-window available; synthetic drag is listed separately | D |
| BG-20 performance budget | 4K pictures, 64 MiB video, three themes, continuous switching | Operation does not block the main process; video idle CPU/GPU/memory reaches fixed budget; no background continuous decoration animation | B, D |
| BG-21 Accessibility | Keyboard complete theme, background selection, slider, apply, cancel and restore | Focus is visible; results are broadcast once; decoration `aria-hidden`; Chinese/English copy is readable | B, D |
| BG-22 First frame and restart | Web hard refresh, Desktop complete exit and restart | First frame with correct theme and default screen; displayed after the media is ready; no white flash, wrong theme or broken image | B, D |
| BG-23 Desktop capability | Missing preload/background capability, codec/video helper unavailable | Setting display unavailable or controlled rejection; do not write Web store pretending to be Desktop save | N, D |
| BG-24 Return of existing work | Normal conversation, channel, theme card soft light, file drag and drop edge shimmer, Quick/Theme old page deep entry | Existing business will not return; old deep entry will not be displayed as new product capabilities | B, D |

## 2A. Ling Journey UI visual acceptance

The following entries specifically verify "Full Theme UI" and cannot be replaced by the fact that the background image is visible or the token is present. Each needs to be verified under `ling-journey` and generate at least one side-by-side comparison screenshot with `ling-dark`.

| ID | Scenario | Pass Criteria | Layer |
|---|---|---|---|
| UI-01 Material layer | Home page, normal session, settings page | L0–L4 levels are clear; the areas that are allowed to show through and the areas that must be solid are consistent with the UI plan; no components overlay the background image by themselves | B |
| UI-02 Shell | Side bar, top bar, collapse rail, right dock | Unified ink surface, border, group spacing and shadow; no longer display the white/grey shell of the base theme | B, D |
| UI-03 Sidebar states | Navigation row, channel, teammates, recent conversations | Default/Hover/Focus/Pressed/Selected/Disabled states are complete; the selected item uses a cold blue-gray local bottom and a warm gold border | B |
| UI-04 Home composition | Home page title, quick entry, characters on the right side of the background | The title and quick entry are in the safe area; the characters and the red dead space are still the visual center of gravity on the right side; there are no controls pressed on the main body | B |
| UI-05 Composer shell | Input box, attachment, permissions, model, send | Composer has clear theme container, unified rounded corners, L3 solid bottom, theme boundary and warm gold main operation; no longer stacked on the diagram like the default components | B, D |
| UI-06 Composer states | focus, drag, attachment, error, disabled | States use unified focus/selection/status tokens; drag and drop has no persistent particles or layout jumps; errors do not cover the draft | B |
| UI-07 Controls | Button, IconButton, Input, Select, Tabs, Badge | Height, rounded corners, hover, focus, pressed, disabled and icon are aligned uniformly; business components do not read the theme ID | U, B |
| UI-08 Content surfaces | List, Card, Table, Code, Terminal | L3 solid bottom, thin border, short shadow and scrolling behavior are consistent; the background does not affect text and code reading | B, D |
| UI-09 Overlays | Dialog, Popover, Menu, Toast, Tooltip | L4 overlay uses the same source as elevated surface, overlay shadow and focus; the default white overlay does not appear | B |
| UI-10 Settings | Theme settings, background settings, slider, protection settings page | The settings page remains solid but uses the same set of borders, selections, focus and description text levels; the theme default background and personal overlays can be distinguished | B |
| UI-11 Visual delta | Journey side-by-side with Ling Dark | Reviewers were able to identify that Journey's sidebar, Composer, buttons, and popups were rethemed without looking at the DOM or CSS | Human design review, B |
| UI-12 Regression | Normal session, channel, right dock, narrow window, forced-colors | Does not change business state machine, permissions, draft, scrolling and execution status; no horizontal overflow; still readable after rollback | B, D |

## 3. Visual evidence requirements

Each scene theme retains at least:

- Thumbnail screenshot of theme settings page;
- 1440×960 home page screenshot;
- 1440×960 normal session screenshot;
- Fallback screenshots in light/dark system skins (when applicable);
- One comparison screenshot each of custom pictures and video wallpapers;
- Reduced-motion, forced-colors or corresponding simulation state screenshots;
- console/page errors logging.

UI-01–UI-12 must also retain:

- Journey / Ling Dark 1440×960 side-by-side homepage screenshots;
- Journey ordinary session Composer's four status screenshots of default, focus, selected, and error;
- Sidebar expansion and collapse rail screenshot;
- One screenshot each of Dialog, Popover, Menu, Toast, and Settings;
- Theme ID, background source, opacity, system appearance, viewport and commit SHA for each screenshot.

## 4. Release rules

S1 release requirements BG-01–BG-08, UI-01–UI-06, UI-10–UI-11, BG-21, and BG-24 passed. \
S2 release requirements BG-09–BG-10, BG-15–BG-18, UI-07–UI-09, UI-12, BG-21–BG-22 pass. \
S3 release requires BG-11–BG-20 and BG-23 to pass. \
S4 only closes after the target signed installation package completes the applicable line; native Chromium and fixtures cannot be released in place of macOS/Windows.
