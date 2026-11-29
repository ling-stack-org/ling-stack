# Whole window static background implementation and native verification record (history)

> Has been taken over by subsequent implementations. The branch SHA, remote commit gap, three-level settings and test numbers on this page are historical snapshots; current behavior and verification read [Read and Play Hardened Contract](../../clients/plans/theme-background-hardening-plan.md) and [Current Verification Record](scene-theme-background-validation.md).

Status: historical local implementation evidence for the superseded static-image P2; not evidence for official scene themes, MP4/WebM wallpapers, continuous opacity, or the official-only theme boundary\
Owner: theme and presentation delivery track\
Last verified: 2026-10-21; From 2026-10-23, [Official scene theme and custom media background implementation plan](full-window-theme-background-implementation-plan.md) will take over subsequent delivery\
Document type: implementation evidence and remaining acceptance gates\
Source: `gansx/theme-background`, `912e3e8e835f68a0d62161e3d5694ce9f9f7c6cb` + No changes are currently committed; the complete file summary of this round is saved locally in `.ling-stack/acceptance/theme-background-photo-refinement/source-snapshot.json`, and the front wheel P2 with circular corrugation evidence is retained as history. The current `origin/main` is `9be62fed`. This report only proves the source code snapshot listed and does not mean that these 67 commits have been resynchronized. \
Related: Current [Contract](../../clients/theme-background-motion-contract.md), [Task](full-window-theme-background-implementation-plan.md), [Matrix](full-window-theme-background-acceptance-matrix.md); this file only retains old P2 evidence

## delivered behavior

"Settings → Interface Preferences → Background" allows you to select or drag in a single local image, preview it first, and then apply it; it supports three levels of visibility, replacement, cancellation and restoration of the default background. Changing the theme retains the picture, and the material reads the new theme semantic color; clearing the background does not reset the theme.

Shared header check limits input before decoding: PNG, JPEG, static WebP; 16 MiB, 8192 per side, 16 Megapixels. APNG, animated WebP, other formats, pseudo-extensions, and out-of-bounds header rejections. After direction/color normalization, the image is scaled down to within 25.6 and 4 million pixels on one side without enlarging or cropping; there is still a hard limit of 16 MiB when saving PNG. Web uses high-quality sRGB Canvas scaling, and output size is checked before array allocation; Desktop calls the explicit `--background` mode of the existing Rust helper, and the artifact original call retains original size semantics. The same normalized PNG is used for preview and submission. The interface tells you the saving size and the source file remains unchanged. Existing persistent descriptions can still read the larger context that was previously valid. Theme packages D1=A and Quick D3=A maintain the original boundaries.

Web added two independent stores in `ling-stack-ui2` v4. The same transaction publishes pictures, revisions, references and current receipts. Old topics and drafts are retained, connections respond to versionchange, blocked is resumable, late connections are closed. Desktop is saved under `userData/backgrounds`, and is recycled after serialization of the main process, temporary storage in the same volume, synchronization of files, and atomic replacement of configuration; the configuration is the restoration authority. Both ends prevent stale revision, duplicate ID change payload and resurrection of old requests after clear.

There is only one decorative image at the root of the app, using the same `cover center`; the common workspace, the top bar of the desktop window, and the expanded dock reveal the same coordinates. The leading area on the left side of the top bar reuses the sidebar material. The middle title area has the same material as the workspace. The text, code, input, and pop-up layers continue to use opaque surfaces. Protect routing, forced colors, reduce transparency and narrow window priority fallback; strong limits below 1280 are balanced. The material is relatively black/white and has the worst background color, increase coverage if necessary; it is opaque when the color cannot be reliably resolved. Background changes do not rehang AppShell, nor do they change execution engine selection.

The home page shares 0.55 / 0.40 / 0.25 three-level full window masking with the normal workspace. The main canvas uses theme-resolved stable and lightweight materials to allow three levels of real change in photo visibility. The top bar of the desktop window is also connected to the same material: the left title bar leading area and side bar use 0.68 structural background color, and the middle title bar and window control area use the same transparent material as the work area; the background mode does not draw the bottom divider that runs through the entire window, and protection routes such as settings and approval continue to use the opaque title bar and the original structural separation. Both light and dark colors of the sidebar use the 0.68 structural background color. The default menu row, group title and ordinary list row remain transparent; only hover, selection and keyboard focus use the theme `action.selection` surface. When the background is enabled, the weakened text uses `text.default`. Therefore, the balanced lower sidebar continuously reveals the photo without forming a line-by-line horizontal frame, and the menu content and focus remain clear; the unknown color syntax falls back to the opaque sidebar. The title and logo do not add a partial black background. The title only uses the theme background color vignetting that is close to the text; the shortcut buttons, text, code, input and pop-up layers continue to maintain clear and solid backgrounds. When no background is set, the title and logo remain centered.

The file displays a 1px theme focus color border and a 5% accent color base when it is in a valid drop zone. After dropping the file, a 56px × 2px focus color shimmer appears on the edge closest to the drop point, moves about 13px along the edge, and fades out within 180ms; the background import also changes the business status to "Received, Processing...". Reduce dynamic effects and force color mode do not render moving shimmer, leaving only static borders and status text. Circular ripples have been removed from implementation, testing, and current evidence.

Drafts, persistent preferences, and renderable resources each have state. Candidates are processed serially, late decodes are discarded after updating the generation; drafts are left set to clean up, and issued persistent commits are checked by the global controller. Flushes are merged into a single processing queue; ImageBitmap, Canvas, candidates and object URLs are released. Static backgrounds have no ongoing animation or timer. Reread authority after a submission receipt is lost; confirmed submissions retain their preferences and fall back to solid color even if subsequent image reading fails.

## native evidence

The execution machine is macOS arm64; Chromium's device configuration uses Desktop Chrome UA, which does not represent Windows native acceptance. Web is the Vite source code of the current working tree and the latest workspace dependency dist; the daemon uses controlled fixtures and does not run models or real Runs. This round of interaction and screen recording was completed by Playwright driving the actual Chromium, and the old IAB screenshots were not used as evidence of the current material.

| Inspection | Results and scope of proof of this round |
|---|---|
| UI pure test | 7 passes: background model, worst background color of content material, main canvas balanced contrast and three levels of monotone visibility, sidebar translucency across light and dark themes and menu/focus contrast, resource limits and output size |
| Localization | 55/55 catalog, 6806 keys passed; 25 `background.*` keys in this round were incrementally translated in 53 target languages, and Chinese and English sources maintained manual copywriting |
| Desktop focused tests | 7 passes: background repository, IPC, real photo codec, crash checkpoints and fault cleanup; irrelevant handlers retained |
| Chromium E2E | 14 items P2 + 7 items P1 passed; 2026-10-21 After the adjustment of the top continuous material and side bar, `full-window-background` is 14 passed, 1 independent screen recording use case is skipped as designed, and `dark-photo-visual-acceptance` is 1 passed. Covering real photos, unified three-level mask, no top through divider, default transparent rows and interactive states in the sidebar, untitled black background, 56px × 2px / 180ms theme focus color edge shimmer, reduced-motion, IndexedDB, upgrade blocking, cross-tab page, transaction failure, damage, 20 rounds of resource recycling, late decoding and native selection five states |
| Actual Electron | Actual 4K photos produced preload + IPC + main process repository + native codec reduced to 2560×1150; save → full exit process → restore → clear → full exit again → no picture; temporary userData isolation, unsigned development run |
| Crash recovery | Directly exit the independent Node sub-process at asset-staged, asset-published, config-staged, config-published checkpoints; after re-creating the repository, there are no pictures before the submission point, but there are pictures after; temporary storage recycling |
| Current visual evidence | Two real photos with permission from Fronalpstock and Dark mountain panorama; the dark photo covers three levels of light and dark balanced, the top photo is continuous without dividing lines, the title has no partial bottom plate, and the text/input solid bottom; there is also a light balanced sidebar and top bar default, hover, keyboard focus and selected state screenshots, the calculation style confirms that the main area of the title bar is consistent with the workspace, the leading area is consistent with the sidebar, the structural layer is 0.68, the default menu and grouping layer are transparent, and the browser console/page error monitoring is zero |
| Dynamic Evidence | Original speed WebM records card soft light, green drag-in border and 180ms edge shimmer with real CSS duration; save local clips marked with 4x slow playback. Synthetic file drag and drop events cannot replace Finder/Explorer cross-window acceptance |
| Compilation and specification | Web / Desktop TypeScript, Web production build, lint, Web check: i18n, complete 55 language catalog approved; document link, license, public safety, diff whitespace see this round of final inspection |

The current evidence of this round is located at `.ling-stack/acceptance/theme-background-photo-refinement/unified-material-edge-glint/`: `video.webm` is a complete screen recording at original speed, `edge-glint-4x.webm` is a partial review clip marked with 4x slow playback, `green-photo-home.png` and `opaque-conversation.png` Proving the uniform material of the home page and the real session background respectively, `motion-markers.json` records 0.18s of shimmer, theme focus color and nearest edge. The old `.ling-stack/acceptance/theme-background-p2/` and other circular corrugated files in this directory are for historical evidence only.

Light/dark photo visibility evidence at `.ling-stack/acceptance/theme-background-photo-refinement/light-dark-photo/`: Input as [Dark mountain panorama](https://commons.wikimedia.org/wiki/File:Dark_mountain_panorama.jpg) 3840×2051 thumbnail from Wikimedia Commons (Dreamy Pixel / Ales Krivec, CC BY 4.0, SHA-256 `36cfa069101785df232908458551dacf7c333d1398c03ddb3c913926dd907701`); `ling-light-*-dark-photo-home.png` records the light third level, `ling-dark-balanced-dark-photo-home.png` records the dark equalization level, `browser-evidence.json` records the actual CSS, image summary, and zero console/page errors. The pictures and screenshots are only used as evidence of local acceptance and are not used as product built-in wallpapers.

Evidence of sidebar and topbar layering is in `.ling-stack/acceptance/theme-background-photo-refinement/sidebar-material/`: `ling-light-balanced-dark-photo-home.png` and `ling-dark-balanced-dark-photo-home.png` record the same 0.68 light and dark theme effect on the structural background, and the photo continuously covers the title bar; `ling-light-balanced-sidebar-hover.png`, `ling-light-balanced-sidebar-focus.png` and `ling-light-balanced-sidebar-selected.png` records the local interaction surface; `browser-evidence.json` binds the input image, title bar/sidebar calculation style, viewport and zero console/page error. 2026-10-20 Use the existing IAB tab to re-import and apply the same photo through the visible system file selector, confirm that the mountain is continuously displayed in the white space of the light sidebar, and the menu and input card remain clear; this manual review uses the current Vite source code and does not replace the installation package acceptance.

Main retest commands:

```sh
corepack pnpm --filter @ling-stack/ui-react build
corepack pnpm --filter @ling-stack/ui-react exec node --test test/background-model.test.ts
corepack pnpm --filter @ling-stack/localization test
corepack pnpm --filter @ling-stack/web typecheck
corepack pnpm --filter @ling-stack/web lint
corepack pnpm --filter @ling-stack/web check:i18n
corepack pnpm --filter @ling-stack/web build
corepack pnpm --filter @ling-stack/web exec playwright test theme-motion-pilots.spec.ts full-window-background.spec.ts
corepack pnpm --filter @ling-stack/desktop typecheck
corepack pnpm --filter @ling-stack/desktop exec node --test tests/background-repository.test.mjs tests/background-ipc.test.mjs tests/background-codec.test.mjs
corepack pnpm --filter @ling-stack/desktop exec node tests/background-electron-smoke.mjs
```

The Desktop codec test first runs the daemon's `scripts/build-image-sanitizer.mjs`; the resource path test first builds the Web. Electron smoke uses Electron installed in the current project on native macOS and does not replace full product startup and verification of in-package resources. Other platforms must use its actual helpers and Electron executable.

## Performance starting point

This round uses real photos with details, and does not use solid colors or gradient images as visual/performance basis; micro-synthetic input is only used for protocol and boundary testing.

| Photo | Input → Save size | Approximate time for native processing |
|---|---|---|
| Snow mountain photos provided by users | 4096×2304 → 2560×1440 | 306ms |
| Fronalpstock by Hannes Röst | 3840×1725 → 2560×1150 | 118ms |
| Lake Mapourika by Richard Palmer | 2048×1536 → 2048×1536, no zoom | 48ms |

Two web photos are from Wikimedia Commons, both using CC BY-SA 3.0; Fronalpstock is used as a test fixture, its source/license can be found in [fixture description](../../../../apps/web/e2e/fixtures/README.md), and only the local acceptance directory exists for Lakeview. It is not a built-in background of the product.

Fronalpstock measurements for native Chromium: 1440×960 / DPR 1, ~315ms processed, ~160ms applied, PNG 6,348,908 bytes. The fixed budget is still less than 2 seconds each for processing and application. After 20 rounds of replacement/cancel/clear, the object URL is 0. After forcing GC, the renderer JS heap increment is 1,014,732 bytes, and the budget is 16 MiB. The accurate reading is based on the current round `performance.json` / `resource-cycles.json` / `native-photos.json`. Front wheel gradient chart readings are historical only and are not a substitute for photographic evidence of this wheel.

The dynamic demonstration of `video.webm` maintains the actual duration; `edge-glint-4x.webm` is a local 4x slow playback, and the product animation is still 180ms. `motion-markers.json` records the theme focus color, nearest edge and duration. Static backgrounds themselves are not animated; video/procedural backgrounds are not implemented.

These budgets only cover specified fixtures, executors, and measurement calibers; the JS heap does not include image decoding memory, GPU, and entire process RSS. There is no idle animation for static images; input pixel limits and candidate sequences are hard upper bounds. Each platform still needs to record the native RSS, DPR, idle trace and response latency of the 4K/upper bound map before turning off BG-22.

## Matrix status and release boundaries

The following is the existing evidence for this machine; "partially passed" means that the entire matrix requirement cannot be closed. All target installation packages are kept pending acceptance.

| ID | Native Conclusion | Unclosed Parts |
|---|---|---|
| BG-01/02 | Shared headers, browser processing, actual codec format/direction/color and restrictions passed | Complete set of target package formats and platform color display recheck |
| BG-03/04 | Single picture, theme preservation, color preservation only when changing pictures, dock and status automation passed | Screenshots of the native form and expansion combination of each platform |
| BG-05/06 | Pure test of the worst background color; real photo three levels, light/dark/green homepage and workspace unified mask; sidebar structure fixed across light and dark themes 0.68, default row transparency, hover/focus/selected semantic solid bottom; no penetrating divider at the top of the background mode; no partial black bottom for the title; session/input solid bottom; uncertain color opacity | Human readability check of the complete collection of extreme pictures and custom themes |
| BG-07/08 | Pure test of central strategy to protect all surfaces, setting/forced color/narrow window running test | OS reduced transparency preference, various protection service routing and elastic layer set |
| BG-09 | Preview/Cancel/Apply/Clear and Hard Refresh Pass | Same operations for each target package |
| BG-10/11/12 | Atomicity, duplicate receipts, stale writer, clearing old requests, failure recovery, late decoding, leaving during submission settings passed | The same failure was measured in the target package |
| BG-13 | Main-frame sender, exact payload, byte limits, managed paths/symbolic links and handlers coexist and pass | Same-user permission boundary measurement of target package |
| BG-14 | Exit/restart of four submission checkpoints of an independent process | Interruption re-examination during forced exit and cleanup of target package |
| BG-15/16 | Missing/corrupted retained references, solid color recovery; Web reload and actual Electron complete process restart passed | Delayed start screen recording, first frame of signature package and system recovery |
| BG-17 | 20 rounds of URL/heap, leave settings, serial candidates and release passes | Upper bound graph long-term native/GPU memory and window hidden traces |
| BG-18 | Chinese and English catalogs, English automation, keyboard apply/cancel, single status broadcast passed; no movement shimmer when reducing dynamics | Full screen reader and OS selector keyboard acceptance |
| BG-19 | 7 items of P1 regression passed, Quick still only generates tokens; theme focus color, 56px × 2px and 180ms have automated assertions | Complete set of installation/import of each target package |
| BG-20 | native ready/blocked/pending/error and Pi's draft, focus, and send permissions remain unchanged, no additional Run | Each package's real engine profile, text selection, scrolling, and workspace switching combinations |
| BG-21 | The previous round of IAB real file selection is still applicable; this round of Chromium synthetic drop passed | Finder/Explorer cross-window real drag and drop, multi-file/cancel native selector complete set |
| BG-22 | Real 4K photo reduction, processing/commit latency and JS heap starting point fixed, partial pass | native RSS / GPU / high DPR and target machine budget |
| BG-23 | Lack of ability to write Web background store; codec actual call, exit/timeout/cancellation; actual Electron IPC pass | final package resources/wrong architecture/missing, post-signing summary and auxiliary window check |
| BG-24 | v3→v4 retains themes/drafts, recovery after blocked, and cross-tab conflicts; retains the compatible read pass of v4 opener | Actual rollback of the installation package and re-upgrade; cannot use the old v3 opener to roll back or delete DB |

The implementation of T1–T6 has been implemented, and native operational verification has been performed; the 55 language catalog threshold has been closed. T7 still has labor/performance items on full matrix release, T8 is not closed. Signed installation packages for macOS arm64/x64, Windows, Finder/Explorer native drag-and-drop, native memory, and fallback installation packages have no current evidence, and the product cannot be marked as cross-platform completed. Video, program background, automatic color selection and theme pack runtime artwork will continue to be unavailable.
