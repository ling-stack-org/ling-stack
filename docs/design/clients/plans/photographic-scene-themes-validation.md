# Special verification of three sets of scene themes: Forest Clear Sky, Summer Comics and Valley Mecha

Status: 2026-10-27 Ocean Summer Comic Version has implemented and completed native inspection; the image of Nami in the reference image has been replaced. User art finalization and Desktop release acceptance are still pending. This article has been updated by Codex to review the current subject and distinguish front wheel photographic evidence.

Related: [Design and Implementation Split](../../platform/scene-theme-refinement-directions.md), [Shared Reading and Playback Contract](theme-background-hardening-plan.md), [Existing Release Threshold](../../platform/plans/full-window-theme-background-acceptance-matrix.md).

## Current Breeze clear sky verification (2026-10-28)

(Replaced on 2026-10-29: The source of the image provided by this user is unknown and has been deleted. Breeze now uses self-research to generate `forest-clearing-v1.webp`, see [v7 Manifest](../../../../apps/web/public/themes/scene-themes-v7.sources.json). The following is the historical record.)

Breeze used the 5708×3212 clear forest sky PNG directly uploaded and specified by the user at that time, and exported WebP and 640×360 same-origin thumbnails completely and losslessly, without new generation/character overlay/enlargement. The previous StockCake candidate was rejected by the user; the current source, processing and hashing are shown in [v6 manifest](../../../../apps/web/public/themes/scene-themes-v6.sources.json), and the old candidate CC0 will not be carried over to the user's image. The original actual photos are retained and their CC BY-SA 4.0 ownership remains unchanged.

The shared parameters of light sky blue, sage sidebar, creamy white Composer/overlay, soft green selection and message, and green action/focus remain unchanged. The previous round of 85 UI package tests, 11 components and 12 scenario browser use cases only corresponded to the old candidate images and the UI at that time; the construction of the new background, Breeze browser inspection and real screenshots of this round were separately recorded in [Current Component Verification Record](component-theme-presentation-validation.md), evidence number `2026-10-28/breeze-user-forest`. Not submitted or published, real models and native releases are not within the scope of this round.

## Current Night Valley View Verification (2026-10-28)

The user explicitly selected "Valley View · Titanfall 2". Night uses the complete download image, without generating, mirroring, or overlaying characters; WebP retains the download pixel size of 3840×2160, 724910 bytes, and the same-origin thumbnail image of 640×360, 46522 bytes. CDN output size is not certified as native 4K; game graphics public distribution license is still open, theme code MIT cannot be applied. See [v4 manifest](../../../../apps/web/public/themes/scene-themes-v4.sources.json) for origin, processing, and SHA-256. Old rain window resources and provenance retained.

UI synchronization is warm steel graphite (app `#1e1c20`, text/input box `#29262a`), warm gray text, sunset copper gold operation/focus `#e7b38b`, copper gray selection `#514039`, homologous borders/scroll bars/desktop background. The transparent layout, solid text, settings and pop-up protection follow the sharing rules; the stable theme/scene ID remains unchanged from other themes. The setting card takes the upper part of the picture, retains the driver and mecha heads, and does not change the original full-window picture.

| Check | Results and Boundaries |
|---|---|
| UI React | 84/84 passed, including main text/auxiliary text, operation status and picture extreme material contrast; theme registration special 7/7 passed |
| Web Build | `build:ci` via (TypeScript + Vite), retain existing chunk size hints |
| Night Chromium Special Project | 4/4 of Isolated Vite `:4196` passed: home page, input focus, menu/Dialog, plug-in/automation, setting protection, reloading the first frame, forced-colors, narrow window and normal/channel/private chat text; actual image decoding and color matching/input box solid assertion passed, console/page errors=0. Execute again after fine-tuning the thumbnail framing |
| First test environment | Default `:4174` is disconnected after returning to other topics for the first time, 4 items failed; error-context is retained, changed to an independent port, reuse is disabled, and the rerun passes, without relaxing assertions |
| Connected to IAB | `http://127.0.0.1:5173/` is this working tree Vite + UI dist. Select Ling Night through real settings and switch to the built-in diagram, save the screenshot of the homepage/settings/management page; the backend is not running, and no model request or real task acceptance is performed. The original custom flower video is first downloaded through the page and saved as local evidence, and then the background selection is switched without modifying the model/channel/workspace database |

Local evidence number: `2026-10-28/ling-night-valley`, not released with the repository. `connected-*.png` is an existing IAB page; `ling-night-*.png` is a real component + isolated daemon data item and does not represent a user session. The original video is saved in `previous-custom-background.mp4` and can be uploaded and restored again. The pre-increment state of the source code, original downloaded images, resources and screenshot summaries are saved in the corresponding local evidence directory. There are no PRs pushed or merged, no Desktop signed packages, cross-platform/high DPR, long-term performance or mobile acceptance.

## Current Ocean Summer Comic Verification (2026-10-27)

Choose the ready-made [StockCake · Anime Beach Sunset](https://stockcake.com/i/anime-beach-sunset_4306699_1909957/), the long-haired floral swimsuit character, the waves and the sky form a complete picture. The source site declares CC0/public domain and marks AI creation; no new images are generated in this round. Native 1344×768 cropped to 1344×756, unamplified; same source 640×360 thumbnail. Set the upper part of the card to keep the character's head, and the full window focus and image remain unchanged. See [v3 manifest](../../../../apps/web/public/themes/scene-themes-v3.sources.json) for the source and hash.

The UI is synchronized into light blue sidebar, warm white Composer/content layer, coral main operation/selection/focus, deep sea text and unified floating layer. The original logo, theme/scene ID, user media and model data remain unchanged.

| Check | Results vs. Actual Range |
|---|---|
| UI React | 84/84 passed; passed again after modifying the card view, including text/auxiliary text color, operation status and extreme contrast of the picture |
| Scene Theme Chromium Special Project | 12/12 Passed; Breeze/Ocean/Night homepage, menu/Dialog, input focus, plug-in/automation, settings, first frame, forced-colors, narrow window and normal/channel/private chat text. Ocean 4/4 passed again after card framing modification |
| Browser-specific errors | 12 final console/page errors were 0; Ocean re-run 4 items were also 0. Actual decoding 1344×756, verify versioned path and same-origin thumbnail |
| Build and static check | Web `build:ci`, UI package build, Web lint passed; production build retains existing chunk hints. The final summary is subject to the current round of evidence list |
| Connected browser | IAB `http://127.0.0.1:5173/` consumes the current Vite source code and UI dist; the measured theme card, color matching after switching, and original custom media are retained. The original global video is displayed first and the media is not cleared; the actual daemon connection is abnormal, resulting in a service unavailability prompt, and it cannot be claimed that the real model or session has been accepted |
| Artificial Vision | Viewed screenshots of the current homepage, normal conversations, menus, and real settings cards; there is no independent character layer. The text remains solid and the layout is transparent; art preferences are still confirmed by the user |

Local evidence number: `2026-10-27/scene-theme-refinement/summer-ocean`, not released with the repository. `ling-ocean-*.png` is a browser screenshot of the real production component under isolated daemon data, `connected-settings.png` is the real settings page of the connected IAB; `source-manifest.json` records the source code/resource/evidence summary and operation boundary. Isolated data screenshots do not represent user model configurations and do not run real models.

The delivery and performance form below retains photographic evidence of the front wheel; the current status of the Ocean is subject to this section.

## Front wheel photo delivery range (historical)

- Breeze Morning light in the forest: Actual photo of "Forest path to the sun" from Wikimedia Commons, warm paper white content layer, sage sidebar, pine green operation/selection/focus.
- Ocean Sea Salt Clear Sky: Actual photo of "Borkum, Reede, Blick auf das Wattenmeer" currently temporarily using Wikimedia Commons; open sea and sky, low horizon, white space in the center, details of the pier on the right. Porcelain white content layer, cool blue-gray sidebar, deep sea blue operation/selection/focus. The photo does not meet the user's detailed cartoon requirements and cannot be considered delivered in the WorkBuddy style.
- Night Rainy night book window: Actual photo of rainy night in "Rainy night in Tallinn" from Wikimedia Commons; graphite content layer, amber manipulation and focus. The theme ID is retained to maintain saved theme selections; resource paths can be updated from version to version.
- Old geometric trees, waves, aurora and independent robot drawings have been removed. Stable theme/scene ID is retained, mascot/corner decoration is turned off; no scene layering, runtime video or independent characters are added.
- At the same time, the color aliases of old components are adapted to solve the problem that some text, code, and operations still use the default color under the previous light theme. Common controls, menus, Dialogs, input boxes, errors/warnings, etc. continue to consume shared semantic variables.
- Journey, Ling Dark, Ling Light as a return to baseline. The original logo, custom media priority, and per-topic visibility/focus/pause policies are retained; no user settings or model configurations are migrated.

The current resource no longer uses imagegen and does not rely on generative models. All three photos are from Wikimedia Commons, and the original page, author, license, download summary, and export SHA-256 are documented in [Public Photo Source List](../../../../apps/web/public/themes/photographic-scenes-v2.sources.json) and [Source List Compatible Aliases](../../../../apps/web/public/themes/photographic-scenes-v1.provenance.json). The export process only does RGB 16:9 center cropping and static WebP compression. The thumbnails are from the same exported master image. There are no overlay characters, text, gradients or runtime compositing. The old [Generate Prompt Word](../../../../apps/web/public/themes/photographic-scenes-v1.prompts.json) is only used as a historical candidate record and does not represent the current resource source.

## Source code and evidence attribution

This round starts with `gansx/theme-background`'s `790eb2d37a787ca52cf7511edf1d9fa9d45e9c83` plus existing uncommitted work. The original `d096/ling-stack` was removed from the archive during the work; the archived snapshot `e97fdca53742bf8242effc0488fbc141eaf9e34e` already contains photography assets, compatibility variable fixes, and testing. A subsequent independent working tree `photo-themes/ling-stack` was created from this snapshot to complete the auxiliary text contrast and fixture corrections; the changes were not copied into the session error repair branch.

This archive snapshot is not a remote publishing commit. The current precise source code, assets and delta summaries are recorded in the native evidence directory `source-manifest.json`, and the complete runtime content cannot be inferred from the baseline SHA alone. Old staged patches are checked for consistency before archiving. Git snapshots cannot prove that ignored databases or media directories have been retained, and recovery of source code is not considered recovery of user data.

Local evidence number: `2026-10-27/scene-theme-refinement`, not released with the repository; the specific location is maintained by the executor's local evidence index.

## Front wheel photo execution results (history)

| Check | Current results and boundaries |
|---|---|
| UI React | 84/84 passed. Added 4.5:1 check for auxiliary text in each state of panel/code/composer and main operation; the existing image extreme material check has been expanded to six sets of built-in themes |
| Photography theme Chromium special project | 12/12 Passed; three sets of homepage/control/menu/Dialog/plug-in/automation/setting protection/first frame/forced color/narrow window, and three sets of ×normal/channel/private chat text protection |
| Browser-specific errors | The final 12 console/page errors are 0; the actual decoded width and height of the background image are 1672×941, and the theme card uses the same source thumbnail |
| Web build | The restored work-tree production build passes; existing large chunk/dynamic import prompts are retained and are not counted as functional failures |
| Web static check | lint, typecheck, i18n have been executed in this round; the production build overwrites TypeScript again; after recovery, lint passes again |
| Production preview returns | 6/6 passed; real pages of three photography themes, official thumbnails/custom overlays, Journey and Ling Dark comparison and protection rollback, production Vite preview: 4175, console/page errors=0 |
| Artificial Vision | Viewed master image and homepage/session screenshots; originally worked in a connected IAB and viewed Breeze. After the original directory is archived, CUA cannot write the running file. Subsequent checks are performed by the repository Playwright. The screenshot indicates the source |

Failure logs are retained during the process: the first round of fixtures does not return cwd, and the sending permission is correctly changed to blocked; then the plug-in entry positioning name is corrected to Plugin Manager; the management page 404 from the basic fixture is missing four automation list interfaces. Complete rerun after fixing the fixture without filtering console errors. The original light soft text color was below 4.5:1 on the code background, which has been darkened and regression checks added.

## Not executed or still needs user confirmation

The user has not yet confirmed the final art of the three sets. The implementation and results of Ocean Summer Comics can be found in the current chapter of this article and the [Latest Design Direction](../../platform/scene-theme-refinement-directions.md). Ocean's native 1344-wide large-screen definition, Windows/macOS signed installation package, high DPR/ultra-large screen, cross-platform decoding, long-term CPU/GPU/RSS, complete screen reader and system drag-and-drop and other thresholds have not been closed; there is no mobile terminal acceptance, no model calling or real task execution, and no PR push or merge in this round.
