# Media production experience closing

Status: active contract; Web production platform experience closure has been implemented

Date: 2026-07-14

Scope: Media production desk for desktop web, generation task embedded view, video result preview, confirmation before batch generation of scenes

Related documents:

- [Model workbench video production bench](model-workbench-video-production-studio.md)
- [Media and Automation Workbench Closure](media-automations-workbench-refinement.md)
- [Detailed design of media production graphic video](media-production-image-to-video-detailed-design.md)

## 1. Product issues and goals

The current implementation includes scenario readiness, pre-generation review, `sceneIds` selective batch submission, zero side-effect creation after all server-side verification,
Project/scene sequence management, real video preview and result selection. Subsequent regressions will be directly subject to this contract and media production testing, and the implementation flow will no longer be maintained.

Ling has been able to truly generate videos from the model workbench, but the current production bench is still like a set of newly connected engineering controls: project selections and names are repeated, the empty canvas is too empty, the scene has no scannable sequence list, batch generation lacks readiness checks, and the video results are also displayed as ordinary files.

The goal of this round is not to increase editing capabilities, but to allow users to calmly complete this creative path that already has real capabilities:

```text
Select a project -> Organize scenes -> Fill in visuals and model -> Confirm scenes to generate -> Review and select video results
```

Success signals: You can understand the next step when entering for the first time; you can clearly see the order, preparation status and selection results when using multiple scenes; unfinished scenes will not be accidentally submitted before generation; you can watch the video task directly after it is completed, without guessing the result through universal file links.

## 2. Boundary

### This round contains

- Information hierarchy and interaction endpoints for projects, scenes, storyboard canvas, scene inspector, and build task pages;
- Scene order list with clear move up/down operations;
- Inline preview, playback, opening and download entry for video artifacts;
- Generate readiness summaries and confirmations in batches, and do not submit scenarios that are not yet ready;
- Compact embedded toolbar, Chinese status and low-noise details for task view.

### explicitly does not include

- Timeline, splicing, transitions, subtitles, dubbing, FFmpeg, and finished film export;
- External workflows, third-party media platforms, URL workflows, or unvalidated models;
- image-to-video is not defined by this historical experience closing contract; subsequent capabilities are determined by
  the [Media Production Image-to-Video Detailed Design](media-production-image-to-video-detailed-design.md) extends this work and continues to follow this page's layout and readiness rules;
- Model selection or generation semantic changes for chats, channels, and AI teammates;
- Special acceptance of mobile terminal.

## 3. Information architecture and layout

The entrance is still "Media Production", and there are only two views on the page:

| Views | User Tasks | Principal | Secondary Content |
| --- | --- | --- | --- |
| Production Desk | Organize and generate storyboards | Scene Sequence, Canvas, Scene Inspector | Project Setup, Run History |
| Generate tasks | View individual tasks and results | Task list, video/image result details | Raw diagnostics |

### 3.1 Top header

The page only retains a "Media Production" header and in-page tabs. It describes the working goal of the current view and does not repeat the title of the same name in the tab.

- When in the "Production Bench", there are only refresh and "New Project" on the right side;
- When "Building Tasks", "New Project" is not displayed on the header of the page, and "Create Build Task" is provided in the task area's own compact toolbar;
- Only one line of description related to the current tab is reserved below the page title, and technical implementation or repeated statistics cannot be displayed.

### 3.2 Three columns of production table

The production desk uses a fixed-height three-column workbench, with all long content scrolling within their respective columns:

```text
Project panel and scene sequence  |  Storyboard canvas  |  Scene inspector
220-248px          |  minmax    |  340-380px
```

1. **Project Bar and Scene Sequence**
   - The current project is presented with a project selector at the top; the name can only be edited in the same place, and the same "Project Name" input box cannot appear at the same time;
   - Project renaming and default model are low-frequency project settings, which are included in the "Project Settings" disclosure; when closed, only the project selector and current default model summary are retained to avoid duplication of project names occupying the first screen;
   - Press `sortOrder` below to display scenes 01, 02, and 03. Each row displays title, preparation status, and current result status;
   - The scene row is the main click target; move up/down are clear icon buttons, and the disabled state is visible; dragging the canvas never changes the order;
   - "Add Scene" is in the title line of this column to avoid being mixed with the generated actions in the project settings area.

2. **Storyboard Canvas**
   - The canvas is only responsible for space arrangement and selection relationships. Nodes display number, title, prompt word summary, scale/duration, preparation or result status;
   - Nodes should not be filled with forms and low-frequency actions; the node status cannot only be written as "has history", but needs to be distinguished from unprepared, can be generated, being generated, needs to be processed, and has current results;
   - When the project is empty, the only main action in the empty canvas state is "add the first scene"; avoid "new project" and "add scene" competing for attention at the same time;
   - The "Position does not affect the generation order" description in the corner of the canvas maintains a low weight and is only displayed when there are two or more scenes.

3. **Scene Inspector**
   - After selecting the scene, display it in the order of "Screen Prompts -> Model and Parameters -> Current Results -> History Records";
   - The name and prompt word are saved as soon as they are out of focus; only the current field is affected during saving, and success feedback is displayed through a global 2-second prompt, which cannot cover the canvas title, scene number, or generate button; no gray nonsense is left;
   - Display a concise description and an "Add Scene" action when no scene is selected; do not display a blank permanent right column;
   - Current results prioritize showing the actual video player. The running history is folded into a compact time list, the successful record can be set to the current time, and the running history can be canceled;
   - Deletion continues using confirmation, one-click deletion of scenes is not allowed.

### 3.3 Project-level settings

The project default video model is not a form field as important as scene creation. It's located in the "Default Model" compact selector in the project bar:

- When selected, the supplier display name and model name are displayed;
- When not selected, the text is "Select each scene individually";
- The scene-specific model takes precedence over the project default model;
- When there is no runnable video model, "Configure Video Model" is displayed and goes directly to the video filter of the model workbench.

## 4. Security and status model before generation

### 4.1 Scenario readiness

The scene state of the production platform is derived from real data, and no persistent state is added:

| Status | Conditions | Canvas/List Representation | Executable Actions |
| --- | --- | --- | --- |
| To be improved | Missing prompt word or runnable model | Neutral prompt | Edit scene |
| Can be generated | Prompt words, models, proportions, and duration all meet the current Adapter capabilities | Can generate logos | Generate this scene |
| Generating | The latest associated task is queued/running/approval | Running flag | View task/cancel |
| Need to be processed | The latest task failed, canceled or no available product | Warning mark | Check the reason/regenerate |
| Selected result | `selectedMediaSceneRunId` corresponding to successful video | Success identification | Play/replace current result |

The backend remains the only final validator before creating a scenario and running it. Front-end readiness is only used to explain and prevent meaningless clicks, and cannot bypass Provider capability, workspace material boundaries, or API Key verification.

### 4.2 Batch generation confirmation

"Generate in order" opens the confirmation panel instead of sending the request directly:

- Display "N scenarios will be submitted" and list the runnable scenarios in order;
- Scenarios that lack prompt words, models, or are running are listed as "not submitted this time" and understandable reasons are given;
- When there is no runnable scene, the main button is unavailable, and the only main action is to locate the first scene to be improved;
- The confirmation button text is "Generate N scenes", which does not imply the final synthesis of the film;
- The server only receives confirmed scene IDs and creates tasks after all selected scenes pass the final verification to avoid half-submission caused by an error in the first few scenes in the old implementation.

After the generation is submitted, the scene status immediately changes to "Building"; the same task can be seen on the task page and scene history. Saving the project, editing other scenes, moving nodes, or switching tabs does not trigger the build.

## 5. Generate task experience

The task page is a review platform for tasks and results, and should not repeatedly occupy a complete page-level header.

- Use the compact toolbar when embedding media production: task status filter, short quantity summary, refresh, create build tasks;
- The list gives priority to displaying the real result thumbnail/first frame of the video, task type, model, update time and status; the prompt word only displays a one-line summary;
- Successful videos do not display generic image placeholders. Use `<video controls preload="metadata">` in the details to play inline; when the browser cannot play, keep the "open result" and "download" fallback;
- Images continue to use image preview; non-media artifacts do not occupy the first screen of results;
- The first screen of task details is arranged according to "Result -> Main Action -> Prompt Word -> Parameter". Provider ID, Job ID, and original error are only in the "Technical Details" expansion area;
- The status copy is unified into Chinese product language: to be generated, being generated, needs to be processed, and completed. Model names and vendor proprietary names may be reserved.

### 5.1 Create a new build task

Create a dialog box that converges fields by action:

- After selecting "Video Generation", the model, prompt words, aspect ratio and duration belong to the main form; the watermark enters "More Settings";
- Only models that can be truly run can be selected; after selecting a model, the scale and duration only display options that are truly declared by the model;
- The submit button says "Create task", not "Start build". Task creation and actual execution maintain the existing two-phase semantics;
- The dialog box does not display implementation words such as JSON, Provider ID, Adapter, metadata, etc.

## 6. Vision and Interaction Principles

- Continuing the compact, clear line/panel language of Channel Settings and Model Workbench: 1px border, up to 8px rounded corners, light selected background with black logo on the left;
- Gray thick soles are not used for general information. Gray background only expresses selected, disabled, waiting or empty states;
- Only one clear main action is allowed on one page: "Generate this scene" when the scene is selected, "Generate N scenes" after project-level confirmation, and "Create a generation task" on the task page;
- Use icon buttons to carry refresh, move up, move down, copy, delete, and provide title/aria-label; text buttons are only used for clear commands;
- The zoom control of the storyboard canvas only appears when there are at least two scenes, and the thumbnail map only appears when there are five or more scenes; a single scene does not occupy attention for possible future complexity;
- The hover, keyboard focus and disabled states cannot cause layout changes;
- The short success prompt disappears after 2 seconds; the save failure, generation failure, deletion confirmation and missing model prompts remain visible until the user handles them.

## 7. Modules and security boundaries

| Module | Responsibilities | Prohibited responsibilities |
| --- | --- | --- |
| `MediaProductionWorkspace` | Header, tab, three-column assembly | API call and complex scene derivation |
| `use-media-production-controller` | Project/scenario requests, side effects, local busy states | JSX and visual forks |
| `media-production-view-models` | Scenario readiness, running summary, batch confirmation content | API call, React state |
| `SceneOutline` | Scenario sequences and explicit ordering operations | Provider requests |
| `SceneInspector` / `SceneRunHistory` | Editing, results preview, history selection | Project-level side effects |
| `MediaArtifactPreview` | Picture/video result playback and rollback | Job status judgment, data loading |

Keep any production source files under 800 lines. Media keys, Authorization, external task handles, and raw Provider responses cannot enter UI props, screenshots, diagnostic default layers, or browser logs.

## 8. Acceptance criteria

- 1440x1000, 1280x800 Chinese daytime mode: the page shell does not scroll, the scene list, canvas, inspector and task list scroll internally;
- Only one editable entry appears for the project name; when there are more than 5 scenes, the order and selection status can still be seen clearly;
- After the video task is successful, the list and details will display the real video media instead of generic file/image placeholders;
- Batch confirmation only submits prepared scenarios, and the backend will not leave half-submitted tasks due to subsequent invalid scenarios;
- The status of not configured or unable to run the model, empty project, empty prompt word, running, failed, completed, deletion confirmation, video playback failure, etc. all have clear next steps;
- There are no longer two large titles and duplicate main buttons on the task page;
- The original independent tasks, scene running, result selection, cancellation, retry, media adapter and model workbench routing remain compatible.

## 2026-11-17 P0 low-noise closing of task page

- When the generated task is empty and no task is selected, the task list occupies the content area exclusively and does not retain the permanently blank inspector or right column;
- The empty state only retains the title and one main action, and deletes repeated explanatory copy;
- The inspector is only displayed when a task is selected or during initial loading to ensure that the detailed status still has a stable bearing surface;
- This rule applies to themes with backgrounds and solid colors, and the task list itself does not draw additional decorative dividers across the page.
