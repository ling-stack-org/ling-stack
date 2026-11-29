# Shared component unification and three-theme refinement implementation plan

Status: The native implementation and scope verification of the first and second rounds of component recognition deepening are completed, pending user art review. Codex was created and updated on 2026-10-28; according to the [Shared Component Contract](../component-theme-presentation.md), the results of the two rounds and the environment boundaries are respectively in the [Verification Record](component-theme-presentation-validation.md). No commits or releases.

## Files and borders

### Remove the short gold wire at the top of Journey Composer (2026-10-28)

The short gold line at the top of the input box and the focused longer version are removed according to user requirements. Directly delete the two decoration parameter overrides of Journey and inherit and share `none`; the homepage, normal conversations, channels and private chats maintain the same implementation, retaining normal borders and focus highlighting. Update existing component browser assertions, rebuild the ui-react style used by the actual page, verify the four-entry default/focused state and six-theme switching, and review the existing 5173 page screenshots. The results are recorded in [Verification Record](component-theme-presentation-validation.md) and will not be submitted in this round.

Native implementation and verification completed: ui-react build, existing component browser 11/11 use case passed, 5173 real page default/focus has no short lines, normal focus border is retained; native evidence number `2026-10-28/journey-composer-decoration-removal`.

### Breeze user-specified master image replacement (2026-10-28)

The user rejected the previous StockCake candidate and provided the 5708×3212 Forest PNG directly. B5 only replaces Breeze default resources and origin thumbnails, updates `SceneArtwork.tsx` with existing resource assertions, v6 source manifests and documentation; retains the implemented green sharing UI. The master image is fully exported without enlarging, generating, or changing user media priority/focus/visibility. First verify the PNG/size/hash, then build the ui-react dist for actual service consumption, perform Breeze scene regression and view the homepage/settings card and console in the existing 5173, and save the real screenshot. This round will not be submitted; previous pictures and source lists are retained as history, and the evidence number of this round is `2026-10-28/breeze-user-forest`.

B5 completed: 5708×3212 lossless main image and 640×360 thumbnail, v6 source record has been accessed. ui-react build, 85 single tests, 4 Breeze browser use cases and document/repository checks passed; real 5173 new pictures and settings cards have been checked, and the new console error is empty, staying on the Breeze homepage. Only local implementation, does not represent the real model or native release acceptance.

### History Breeze candidates and UI revision slicing (2026-10-28, native implementation and verification completed)

Codex updates contract based on user WorkBuddy reference; only Breeze resource and shared topic parameters are adjusted. The local evidence `2026-10-28/breeze-illustrated-forest` saves the working tree status, file hash and file backup to be modified before this round.

| Stages | Documentation and Delivery | Exit Conditions |
|---|---|---|
| B0 | This contract, detailed direction and this plan | Changed to a fresh forest illustration, retaining the original layout and logo; no longer calling the actual shot a confirmed direction |
| B1 | `SceneArtwork.tsx`, versioned WebP/thumbnails, v5 source list and notices | Ready-made materials are manually reviewed; real pixels, sources, crops, licenses and hashes are recorded; old images are retained and rolled back |
| B2 | `ling-breeze.ts` and `built-in-themes.css` | Synchronize sky blue/sage/milk white/green operations; Composer, navigation, controls, messages, cards and overlays all use shared parameters |
| B3 | Resource/theme package testing, regression of two existing browsers | Verify consistency of four Composers, menu/table/focus/error, six-theme switching, set protection and contrast, and do not relax existing assertions |
| B4 | Verification documents, real 5173 page screenshots and console | Manual inspection of actual effects; recovery of user pages/themes/drafts; separate reports of fixtures and offline real daemons |

B0–B4 have completed the local scope: 85 UI package tests, 23 different browser use cases, Web lint/build and documentation/license/repository checks passed; the actual 5173 screenshots have been reviewed, and the daemon is still offline. The material is a ready-made 1024px illustration. Please see [Current Verification Record](component-theme-presentation-validation.md) for definition limitations, user art review and native release scope.

No changes to APIs, types, preferences, or databases; no dependencies introduced. Do not change other themes, do not submit/push, do not modify model configuration, and do not start empty database services. If the material requires payment or login, contains watermarks, or the license is unclear, change the source; if the decoration causes dislocation, interferes with the text, or hits the content, remove the decoration. Materials that are insufficiently sharp must be clearly restricted and cannot be enlarged to bypass native resolution checks.

- ui-react `styles/`: default value of component token; `themes/built-in-themes.css` provides three sets of parameters; controls/overlays/feedback consumes corresponding component parameters.
- conversation-ui-react `styles/composer/` and `blocks/`: unique Composer skins and states, and message/reference/code parameters.
- Web Category Three `*-feed-composer.css`, `conversation-home.css`, `base.css`: Remove duplicate appearance and dark shadow overlay, leaving only page layout and capability slots.
- Web sidebar and management list have existing styles: access navigation and card parameters, without adding business components branched by topic.
- `theme/background/background-material.ts`, Web `WorkspaceBackgroundLayer.tsx`: Read subject benchmarks, share previews and actual calculations, preserve contrast protection.

No backend, API, type protocol, database or preference schema migration. Existing selections, user media, and per-theme configurations continue to be compatible.

## Implementation in stages

| Stages | Delivery and Exit Conditions | Status |
|---|---|---|
| C0 | Back up the existing working tree differences; correct the old completion diameter | Backed up, the document has been created |
| C1 | Component parameters and unique consumption entry; remove three types of Composer page appearance, Shell shadow misuse and dark coverage | Completed, shared package and cross-surface computed style verification passed |
| C2 | Background material reads theme benchmark, retains contrast protection | Completed, benchmark/invalid value/contrast protection single test passed |
| C3 | Three sets of parameters implemented: input box/operation/navigation/quick entry/message/list/floating layer | Completed, three theme screenshots and management page parameter verification passed |
| C4 | Package testing, Web build/lint; three types of session consistency, theme switching and status/accessibility browser regression | Completed; 85+26 package testing, Web build/lint, 46 different browser use cases passed; demo screen recording skipped 1 item; Web full set of another environment blocking |
| C5 | Reuse connection browser acceptance 5173, record screenshots, console and real service boundaries | The executable scope has been completed; actual three-topic switching/focus/menu/pop-up/settings and screenshots, no current error in the console; daemon is offline, real data/model calls are not accepted |

## Verification and stopping conditions

### Second round of component recognition deepening

1. **I0 Design and Documentation**: Retain existing source code, assets and document differences; update this contract and implementation plan. The first round of screenshots are only for comparison and cannot be used as the second round of acceptance.
2. **I1 resident components**: Default parameters and official three-theme materials; Composer's static details/focus, shared navigation selections and marks, buttons and shortcut entries. The page only accesses new parameters and does not copy theme components.
3. **I2 content and overlay**: Shared materials and layers for message/quote/code title, card/table, Menu/Dialog/Toast, Badge/EmptyState; maintain status color and read protection.
4. **I3 verification**: Shared package testing and construction, Web lint/build; reuse existing browser regression fixtures, add actual rendering, decorate without blocking clicks, forced-colors cleaning, all theme rollbacks and blocked background comparison. Reuse 5173 real page inspection interaction with the console.
5. **I4 Delivery**: Manually check the screenshots of the three themes with/without background under the same content, and correct the inconsistencies; record the source code hash, actual testing and non-acceptance boundaries. This round will not be submitted, pushed, model/user data will not be modified, and the empty database service will not be enabled.

I0–I4 has been completed on this machine: the three-theme materials and static details have entered the shared parameters, the "New Dialogue" button at the top has access to the shared navigation appearance, and the forced-colors clear decoration in `ling.utilities`; the measured text contrast of the reference/code title is not less than 4.5.85+26 package tests, Web lint/build and 23 different browser use cases passed; Journey's two supplementary source tags were retested and passed without repeated accumulation. The three themes have been manually checked with/without background, narrow window and floating layer screenshots, and the theme switching, focus, menu/pop-up window and settings inspection have been completed on the existing 5173 page, and the original Night, compact sidebar and unsent draft have been restored. The real daemon is still offline, and model calling and native release have not been accepted; see the second round of verification records for details.

No API, state, type protocol or storage migration, no dependencies or click animations are introduced. New CSS parameters keep common defaults; only shared theme layers recognize theme IDs. If the decoration interferes with the main text, focus, floating layer positioning or hit area, remove or converge the decoration first, and do not relax the test.

### Follow-up collaboration specification maintenance (2026-10-28)

Upgrade the implemented component parameter mechanism to long-term access rules for all new themes, components and modules: complete product design, Design System, UI2 general contract/acceptance, token/CSS ownership, theme entrance and contribution guide; correct conflicts such as the upper limit of rounded corners of the old `8px`, the old five scenes/Core IP and page coverage. The detailed steps and verification collection are maintained in the [Shared Component Contract](../component-theme-presentation.md) to avoid redefinition of each module.

A total of 19 documents were modified this time, including cleaning up the personal absolute paths in two existing acceptance records; the local evidence number and original file were retained. `check:docs`, `check:licenses`, `check:public` and `git diff --check` all passed, and the newly added relative links and title anchors were reviewed and passed. The hashes of the 68 out-of-scope files in the previous round of source code inventory verification are consistent, and the Git status outside the scope has not changed; the runtime, resources, schema, user data or services will not be changed, and UI tests will not be repeated. The evidence number is `2026-10-28/theme-authoring-docs`, and the local backup, document increment, check log and hash list are not released with the repository.

### Runtime acceptance boundaries

The browser compares the computed styles of the home page/normal/channel/private chat of the same theme; the three sets of design parameters must be clearly different. Overrides the Ocean→Night→Journey→Light/Dark switch, buttons, menus, Dialogs, messages/references/code, errors and disabled/loading states of real components. The background single test covers the baseline, invalid input and protection lower limit; existing media and playback regression are used.

You can't just snapshot CSS text or relax readability assertions to pass a test. The real daemon is currently unavailable, and the model must not be modified or an empty data directory started to create a usable state; fixtures and real services are reported separately. Do not change the business structure, permissions, storage or existing background, do not reset existing differences, and do not automatically submit/PR/merge. After the implementation and verification of this machine are completed, it will be handed over to the user for art review.
