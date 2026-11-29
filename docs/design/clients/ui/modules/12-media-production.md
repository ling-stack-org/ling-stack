# Media tasks and media production

Status: active UI2 product contract
Owner: Media Jobs and Media Production surfaces
Last verified: 2026-08-21
Image-to-video extension locally verified: 2026-08-21
Code anchors: `apps/web/src/features/media/`, `apps/web/src/features/media-production/`
Test anchors: `apps/web/e2e/ui2-media-jobs.spec.ts`, `apps/web/e2e/ui2-media-production-project-scene.spec.ts`

## Product Boundary

The existing Media Job is a single generation task; the media production platform adds projects, scenes and scene running associations to it, and does not replace tasks, products,
Audit or model workbench. It is currently a storyboard canvas, not a timeline editor, and does not offer splicing, transitions, subtitles, dubbing, or FFmpeg export.

## Generation Jobs

- The task list displays operations, models, status, creation time and products; details display input summary, results, failures and downloads.
- Image/video previews use real artifacts. After the user clicks on the video preview, it enters the playable state and automatically attempts to play; when blocked by the browser
  Show clear playback controls and don't pretend to be playing.
- running, waiting, failed, canceled, completed are determined by the backend authoritative status; refresh and polling retain old data.
- Cancel/retry is only displayed when adapter/route supports it; failure does not clear task and product history.

## Production Studio

- Enter canvas-first layout by default. The Project List and Scene Inspector are floating, expandable/collapse panels that do not permanently compress the canvas.
- The scene is generated in order determined by `sortOrder`, and the node coordinates are only responsible for canvas layout.
- The scene supports title, prompt word, model, scale, duration and image input as allowed by real capabilities; unknown models cannot be enabled through hand-filled fields.
  Picture ability.
- Pictures are uploaded from the scene or imported from existing picture products, saved to the current media project material library, and can be reused by multiple scenes of the same project.
- When there is no picture, it is implicitly a text-to-video; when there is a picture, the "reference picture/starting picture" purpose is displayed. The specific options and number are determined by the model capabilities.
- The material area is located below the prompt word, using stable single-line thumbnails and internal scrolling, without pushing the inspector or page out of horizontal scrolling.
- Uploads, imports and bindings must retain the project/scene identity when initiated; incomplete or failed image input blocks both single scene and batch runs.
- Creating, copying, deleting, arranging and selecting materials does not trigger paid generation. Creates a new standard Media Job and history for each run.
- The single-scenario run button remains clickable; when the prompt word is empty, clicking will prompt you on the spot and no task will be issued. Click Run to submit the draft in the current focus first.
  Don't require the user to click additionally on empty space.
- "Build in order" only submits runnable scenarios and continues to respect the concurrency limits of each model.

## Canvas And Panels

- Canvas uses stable grid background, MiniMap, zoom, and fit-view; pure white background must not swallow nodes, connectors, or MiniMap.
- The expansion/contraction of the left and right panels only occurs once and is driven by a single state owner; CSS and React do not superimpose a second set of width animations.
- Project deletion and scene deletion use visible buttons and sharing confirmation Dialog; select adjacent valid objects after success.
- Panels and lists scroll internally, but page shells do not scroll; arrow sorting uses compact IconButtons and does not use wide text buttons.

## Model And Runtime Boundary

- The model workbench is the only model entrance. `video_generate` maintains the existing operation; capabilities are declared by resolver and dedicated adapter.
- The image entry is only displayed after the real Adapter declares `first_frame` or `reference_image`; it is not displayed when the model only supports one purpose.
  Meaningless two-choice control.
- Model switching does not silently rewrite image characters; preserves input, displays repair prompts, and prevents generation when incompatible.
- Long tasks use persistent execution handles to resume poll/cancel/collect; browser requests do not wait for full video generation.
- Leave the old Media Job, artifacts, keys, security policies, and provider state machines unchanged.

## Conversation Generation

- Normal conversations, channels and private chats with teammates are created through the native `image_generate / video_generate` Runner Tool.
  Standard Media Job, no new session-specific task list is added.
- Natural language intent is understood by the chat model based on tool descriptions; Ling does not maintain keyword tables or additional intent classifiers.
- Both Provider Preset and active ComfyUI Workflow can be targets. Pictures and videos are saved separately in the workspace by default;
  When there is no default for multiple targets, the user is required to select it, and the earliest configuration item will never be used.
- active Workflow can be selected as a target in the Image/Video dropdown in the Model Workbench's "Default Usage"; Workflow Library continues
  Manage its connections, versions, testing and activation. Definition is saved by default, the current Version is locked during runtime, and historical tasks are still referenced.
  Immutable Version.
- The session only shows the shared read-only projection of the MediaJob. Media artifact is not copied as Run artifact, background recovery, poll,
  cancel and collect continue to be managed by existing executors.
- Explicitly specifying a goal only affects the current task; no silent rollback when the goal is ambiguous, deactivated, fails a check, or does not match capabilities.

## Acceptance

Covers project/scenario CRUD, project material upload and reuse, image usage, canvas drag, sequence, capability-driven fields, empty prompt words,
Single scene/batch run, cancellation, failure recovery, video preview, session generation Provider/Workflow routing, background projection recovery,
Light/Dark, `1440x1000`, `1280x800` and packaged Desktop.
