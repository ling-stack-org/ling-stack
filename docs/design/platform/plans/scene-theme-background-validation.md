# Official scene themes and custom media backgrounds native verification records

Status: S1–S3 implemented locally; reading/playback/profile hardening tracked in the current contract; Desktop release gates open
Owner: theme and presentation delivery track\
Last verified: 2026-10-27
Document type: implementation evidence and remaining acceptance gates\
Source: `gansx/theme-background`, `790eb2d37a787ca52cf7511edf1d9fa9d45e9c83` + No changes are currently committed; the code and screenshots only prove their respective local source code snapshots and do not infer the remote synchronization status\
Related: [Current round of reading/playing/composition contract and latest evidence](../../clients/plans/theme-background-hardening-plan.md), [Unified contract](../../clients/theme-background-motion-contract.md), [Implementation plan](full-window-theme-background-implementation-plan.md), [UI visual adaptation implementation plan](ling-journey-ui-adaptation-implementation-plan.md), [Acceptance matrix](full-window-theme-background-acceptance-matrix.md)

> 2026-10-26 Product revision: `ling-journey` Temporarily return to the static theme. Characters, sword light, distant black smoke, red cracks/embers, sea of clouds and fog belts use the same `ling-journey-v4-depth-dark.webp` master image, no official video is created during runtime, and no SVG rider is superimposed; Ling Core IP and startup animation are still suspended. User-defined MP4/WebM capabilities are retained, but are not part of the official theme default behavior.

## delivered behavior

Theme settings now only display official built-in themes and no longer display theme package import, creation, repair, re-import, deletion or preview operations. History local-import / local-generated manifests do not enter the runtime registry; history fixed selection falls back to the official light or dark theme according to color mode, and existing local data is not deleted.

The theme list contains 6 sets of official themes: `ling-light`, `ling-dark`, `ling-breeze`, `ling-ocean`, `ling-night`, `ling-journey`. Breeze uses real shots of morning light in the forest; Night uses the user-selected Titanfall 2 valley overlooking the entire image (3840×2160 download pixels) on 2026-10-28, synchronizing warm graphite and sunset bronze gold UI; Ocean changes to complete summer comic illustrations on 2026-10-27, and changes the reference characters, adapting to light cyan sidebars, warm white input boxes, and coral operation colors. Full window, same-origin thumbnails and UI have completed native special verification, Night background has been confirmed by the user, and the final visual review and release threshold of the overall UI are still open, see [Latest Design Direction](../scene-theme-refinement-directions.md), [Special Verification Record](../../clients/plans/photographic-scene-themes-validation.md) and [v4 Scene Source List](../../../../apps/web/public/themes/scene-themes-v4.sources.json). The thumbnail and full window of `ling-journey` use the same integrated static master image; the characters, black smoke, red area, sea of clouds and fog belts are all within the image, and there is no official video or rider SVG overlay at runtime. The light/dark first frame mapping of the built-in scene theme covers all built-in IDs, and the light base will not be drawn first after refreshing.

When there is no custom media, the scene theme is continuously exposed in the top bar, left column and main canvas of the ordinary workspace, dialogue and management first-level pages; the setting, diagnosis and approval pages use solid-color canvas. The media production page retains the environment background, the empty state inspector is transparent, and the semantic surfaces such as selected details, cards, inputs, text, and pop-ups are opaque. The accent, focus, selection, sidebar, buttons and status colors of the scene theme use the same color tokens.

Custom backgrounds support native PNG, JPEG, static WebP, MP4 and WebM. Images continue to be normalized according to existing rules; videos retain their original bytes and are not transcoded. Background visibility 20%–100% continuous slider, default 60%; old subtle / balanced / strong reads shifted to 45% / 60% / 75%. The current preference v3 saves visibility, horizontal and vertical focus, and pause status by theme, and v1/v2 reads losslessly; media selection is still globally shared, and the upper limit of background visibility of the work page is 45%.

Live wallpapers and settings preview using shared player and display strategies. Hide pages, narrow windows, forced-colors, reduce transparency and pause when leaving the viewport; settings page no longer stops playing just because of route identity. The reduced dynamic effect defaults to static, and the user can temporarily restore it manually. If playback fails, the decoded static frames or theme backgrounds will be retained and retries will be provided. There is an upper limit on the number of stalled recovery times. Uploading media takes priority over official scenes, and returns to the current theme scene or solid color after restoring the default background.

## 2026-11-16 Convergence of full-window roof rail and protective routing materials

The middle area of the top bar and window control area of ordinary workspace, dialogue and management first-level pages are changed to share the workspace material with the main canvas; the left leading area continues to follow the sidebar material. Setup, diagnostics, and approval routes use a solid canvas; media production pages retain the environment background but protect the content panel. Background visibility is controlled by a separate `data-ui-background-visible`.

Native Chromium acceptance uses 1440×960, real 4K photos and three sets of themes `ling-light`, `ling-breeze`, `ling-night` to verify top bar material, side bar material, settings page transparent canvas, solid bottom settings card, forced-colors fallback and window top continuity. The screenshot is located at `output/theme-full-window-p0/` and the directed use case is `apps/web/e2e/theme-full-window-p0.spec.ts`.

## Front wheel S1–S3 Native evidence (historical numbers)

The following numbers and old screenshots prove the front wheel source code. The current evidence of execution results and source code summary after reading protection, shared player and per-topic preference updates can be found in [Reinforcement Contract](../../clients/plans/theme-background-hardening-plan.md).

The execution machine is macOS arm64; Chromium uses Desktop Chrome 1440×960 configuration. Web is the current working tree Vite source code and the latest workspace dependency dist; the daemon uses controlled fixtures and does not run the real model or Run.

| Check | Results of this round |
|---|---|
| Documentation and Specifications | `check:docs` 399 Markdown file links passed; `git diff --check` passed |
| UI React | 82/82 tests passed, including scene manifests, non-built-in scene rejection, background v2 migration, video signature, material contrast, ThemePicker and style guard |
| Localization | 55/55 catalogs, 6806 keys, 15/15 localization tests passed; Chinese and English source copy updated to image/video media semantics, and the remaining 53 target languages were re-translated |
| Web static check | typecheck, lint, check:i18n, production build all pass; build only has existing chunk-size / ineffective dynamic import warnings |
| Desktop static check | main / preload / renderer typecheck passed |
| Desktop focused tests | codec 3, IPC 1, background repository 4 all passed; overlay image codec, exact IPC, revision/receipt, crash recovery, symlink, MP4/WebM, save as is and restart recovery |
| Actual Electron | `background-electron-smoke.mjs` Passed: production preload + IPC + native codec prepare/commit, complete process exit after recovery, cleanup, after exit again GC |
| Full-window Chromium E2E | 18 passed, 1 screen recording use case skipped by design; covers official scene themes, thumbnails, custom overlays, first frame theme mapping, MP4/WebM play/pause/reduced-motion, pictures, storage, migration, race state, native session state and protected routing |
| Theme motion E2E | 7 passed; covers theme card soft light/keyboard, light/dark/breeze background drag and drop, edge shimmer, forced-colors, normal session attachment upload and blocked reset |
| Journey E2E | 2/2 passed; check single static `SceneArtwork`, `ling-journey-v4-depth-dark.webp`, no official video, no rider SVG, the dark first frame is consistent after refresh; cover Journey UI-01–UI-12, Composer/sidebar/right dock/Overlay/set protection fallback, forced-colors, reduced-transparency, narrow window and console/page errors=0; user-defined videos are still covered by independent use cases |
| Dark real-life photos | 1 passed; the light third level and the dark balanced level keep the photo visible, there is no through line at the top, the default line of the sidebar is transparent, and the console/page errors are 0 |
| Visual review | Theme settings, Breeze/Ocean/Night homepage, MP4/WebM wallpaper screenshots and Journey UI status screenshots have all been manually reviewed; there are obvious visual differences between Journey and Ling Dark, and the original `LingStackLogo` is retained |

Journey UI evidence directory: `.ling-stack/acceptance/ui-browser/2026-10-27/journey-ui/`. Two JSONs record theme ID, surface, background source, transparency, viewport, computed styles, overflow and console/page errors; screenshots cover homepage, compact rail, Composer focus/selected/error, normal session, right dock, Popover, Menu, Dialog, Toast, set solid background, forced-colors, reduced-transparency, narrow window and Ling Dark contrast.

The following is visual evidence of a historical first edition and cannot be relied upon as proof of finalized art for the current photo/comic edition. The current version is subject to [Special Record](../../clients/plans/photographic-scene-themes-validation.md). History directory `.ling-stack/acceptance/scene-theme-background/`:

- `official-scene-theme-picker.png`: Official 5 sets of themes, three sets of scene thumbnails, no import/creation entrance;
- `ling-breeze-home.png`: green plant scenes, characters, paths and tree layers;
- `ling-ocean-home.png`: blue sea, clouds, waves, boats and characters;
- `ling-night-home.png`: starry night, aurora, mountains, moon and characters;
- `dynamic-wallpaper.mp4-wallpaper.png` / `dynamic-wallpaper.webm-wallpaper.png`: local video as shared live wallpaper;
- `.ling-stack/acceptance/theme-scene-candidates/ling-journey/ling-journey-depth-dark-home.png`: Dark integrated master image; the previous round `output/ling-journey-integrated-motion/v2-contact.png` is only for historical exploration records and does not represent the current default behavior.

Early scene screenshots only prove background resources and basic materials. Component-level P0–P6 has been implemented, and the independent browser acceptance of UI-01–UI-12 continues to cover the sidebar, topbar, Composer, controls, Overlay, settings and protection fallback; the results of this round of source code are subject to the [Reinforcement Contract](../../clients/plans/theme-background-hardening-plan.md).

## Threshold not closed

This report does not certify the completion of a cross-platform product release. The following items still need to be implemented according to the [Acceptance Matrix](full-window-theme-background-acceptance-matrix.md):

- macOS arm64/x64 and Windows signed installation packages;
- Finder / Explorer real cross-window drag and drop and system file selector complete set;
- MP4/WebM decoding, pausing, first frame, performance and high DPR acceptance within Desktop installation package;
- Long Term Video Wallpaper CPU/GPU/native RSS Budget;
- Extreme images/videos, custom theme boundaries, full screen reader and full language human copywriting QA;
- The remote synchronization status should be checked separately before the topic branch is submitted and delivered. There is no fetch, commit or merge in this round;
- Historical theme package repository / IPC / data cleaning migration (currently only hidden as product capabilities, does not mean that the old code has been deleted).

The old [Whole window static background verification record](full-window-theme-background-validation.md) only proves the superseded P2 static picture implementation and does not close this round of S1–S3.
