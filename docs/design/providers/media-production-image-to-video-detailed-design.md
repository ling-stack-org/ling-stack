# Media Production Image-to-Video Detailed Design

Status: implemented and locally verified; real Provider acceptance pending explicit payment authorization

Date: 2026-08-21

Scope: Desktop Web media production, project picture materials, Seedance direct generation, scene running snapshot and recovery

Related documents:

- [Model workbench video production bench](model-workbench-video-production-studio.md)
- [Provider Generation Runtime](provider-generation-runtime.md)
- [Media tasks and media production](../clients/ui/modules/12-media-production.md)

Official basis: [Volcano Ark creation video generation task](https://docs.volcengine.com/docs/82379/1520757).

## 1. Goals and user semantics

Media production does not add an independent "Wen Sheng Video/Tu Sheng Video" master switch. The system determines the input type based on whether the scene is bound to a picture:

| Scenario input | Patterns seen by the user | Provider input |
| --- | --- | --- |
| Prompt only | Text-to-video | text |
| Prompt + one starting picture | First-frame image-to-video | text + first_frame |
| Prompt + one or more reference pictures | Reference-image-to-video | text + reference_image[] |

The prompt word is required in all three modes. It describes subject movements, camera movements, environmental changes and result requirements; uploading pictures itself does not constitute operation authorization.

## 2. Product interaction

### 2.1 Scene Inspector

Scene inspector order adjusted to:

```text
Scene name
Prompt
Image assets
Model, aspect ratio, duration
Run
Current result
History
```

Picture material area rules:

- When there is no picture, "Upload Picture" and "Select from Project Materials" are displayed, and the usage control is not displayed;
- After the upload is completed, it immediately becomes the project material and is then bound to the current scene;
- The `Reference image | Starting frame` segmented control is displayed when the current model supports both uses;
- When the current model only supports one use, the fixed use is displayed and the inoperable alternative is not displayed;
- When both uses are supported at the same time, the newly uploaded image will be used as the reference image by default; when only the first frame is supported, it will be used as the starting image by default;
- Reference pictures allow multiple selections and display `Selected N / Limit`; there can only be one starting picture;
- When multiple reference pictures are switched to the starting picture, the picture selection dialog box opens, and the user explicitly reserves one before submitting the modification;
- Switch from the starting screen to the reference picture to directly modify the character without copying the material;
- Thumbnails remain single row, fixed size and internal horizontal scrolling, and deleting the button does not change the layout;
- When uploading, uploading fails, and characters are incompatible, feedback in the material area will not light up the entire scene inspector.

The upload queue does not belong to the Inspector which can be unloaded with scene switching. The web workspace holds files to be uploaded, object URL, upload status and
Failure message; when switching scenes or closing the right panel, it continues to display that the scene is inoperable. After reopening, the same queue will be restored and the entry will be retried. switch
Cancels the UI queue and releases the object URL when deleting a Media Project, workspace, or scene; old requests that have been made are still served by the existing
project/workspace lineage discarded and cannot be bound to new selections. Only when the material is created and successfully written to the original scene, or the user explicitly removes the failed item,
Only in this scenario can the operation be resumed. The batch run of the project must list the scenes that still need to be uploaded as skip items, but other ready scenes can continue to run.
Images can be uploaded in different scenarios respectively, and material creation requests must have independent concurrent identities; later requests must not misjudge the first request as expired.

After switching models, it will not automatically delete, change roles or replace models. If the existing input is not supported by the new model, the scene retains its original values and displays:
"The current model does not support reference images, please change to the start screen or switch models." Clicking Run only focuses on the issue and does not create a task.

When the default model is missing or still configured, existing image materials and usage must still be visible; new, material selection, and usage switching remain disabled.
The quantity only displays the actual selected value and does not display the false upper limit of the model.

### 2.2 Project material library

The material library is opened through the in-scene selector without adding a first-level navigation. It contains:

- Pictures have been uploaded for the current project;
- A copy of an image explicitly imported by the user from an existing image artifact;
- File name, thumbnail, size and creation time;
- Materials that are not used in the scene can be deleted; when used, the usage quantity is displayed and deletion returns a conflict.

Importing artifacts must copy the bytes into the project assets directory. The scene does not directly rely on the original artifact to avoid input invalidation after the source Media Job or Run is cleaned up.

## 3. Contracts and APIs

### 3.1 Type

```ts
type VideoGenerationInputMode = "text" | "first_frame" | "reference_image";
type MediaSceneVideoImageRole = "first_frame" | "reference_image";

interface VideoGenerationCapabilities {
  readonly inputModes: readonly VideoGenerationInputMode[];
  readonly maxReferenceImages?: number;
  readonly aspectRatios?: readonly string[];
  readonly durationsSeconds?: readonly number[];
}

interface MediaProjectAsset {
  readonly id: string;
  readonly projectId: string;
  readonly fileName: string;
  readonly contentType: "image/jpeg" | "image/png" | "image/webp";
  readonly sizeBytes: number;
  readonly width: number;
  readonly height: number;
  readonly checksum: string;
  readonly sourceArtifactId?: string;
  readonly createdAt: string;
}

interface MediaSceneVideoImageInput {
  readonly assetId: string;
  readonly role: MediaSceneVideoImageRole;
}
```

`MediaScene`, `CreateMediaSceneRequest` and `UpdateMediaSceneRequest` added
`videoImageInputs`. `MediaProductionProjectResponse` Added `assets`. existing
`referenceArtifactIds` is reserved and will continue to serve third-party workflows and will not be used as direct Seedance input.

### 3.2 Routing

```text
GET    /media-projects/:projectId/assets
POST   /media-projects/:projectId/assets
GET    /media-project-assets/:assetId/content
DELETE /media-project-assets/:assetId
```

Create a request as a discriminant union:

```ts
type CreateMediaProjectAssetRequest =
  | { kind: "upload"; fileName: string; contentType: string; contentBase64: string }
  | { kind: "artifact"; artifactId: string };
```

Both upload and artifact import return `MediaProjectAssetMutationResponse`. Content routing only reads the current `cwd` corresponding store,
Uses the same CORS and path boundaries as artifact/attachment; does not accept external URLs or local absolute paths.
When the Web initiates creation, it must explicitly carry the `projectId` when opening the inspector, and the "currently selected item" cannot be retrieved after the file reading is completed;
Responses after project or workspace switching are discarded according to the existing epoch/request lineage, and submission of materials to the newly selected project is prohibited.
Public list, details, and create responses only project contract fields; internal disk-relative `path` only remains in Core/Daemon and does not go into web responses.

## 4. SQLite and file storage

Added `media_project_assets`:

```sql
id TEXT PRIMARY KEY,
workspace_id TEXT NOT NULL,
project_id TEXT NOT NULL,
file_name TEXT NOT NULL,
content_type TEXT NOT NULL,
size_bytes INTEGER NOT NULL,
width INTEGER NOT NULL,
height INTEGER NOT NULL,
checksum TEXT NOT NULL,
source_artifact_id TEXT,
path TEXT NOT NULL,
created_at TEXT NOT NULL
```

`media_scenes` Added `video_image_inputs_json TEXT NOT NULL DEFAULT '[]'`. Migration only adds tables and fields and does not rewrite them.
`reference_artifact_ids_json`. Old scenes naturally read as empty image input.

`video_image_inputs_json` is the persistence boundary of paid task input and must be strictly verified when reading. Only valid JSON arrays can be entered
`MediaScene`; Array items must contain non-empty `assetId` and legal roles. The same array cannot duplicate materials or mix roles. JSON corruption, root value
When it is not an array or any array item is invalid, the scene details, scene list and run entry must fail to close and return a diagnosable error. Read layers must not be discarded
Invalid items, and the corrupted value must not be projected to `[]`, otherwise the original image-to-video scene will be silently downgraded to text-to-video. Only those explicitly saved in the database
The legal empty array `[]` represents pure text input.

Upload content is stored in:

```text
.ling-stack/attachments/media-projects/<project-id>/<asset-id>.<ext>
```

File names are for display only; disk names use the internal id and extension derived from the actual MIME. The writing process is: decode to memory, verify, write unique temporary file,
Atomic rename, create database records; delete new files on database failure. To delete the project/material, first rename the target file atom to the same directory as tombstone.
The original name is restored when the database deletion fails, and the tombstone is cleared after the database is submitted to avoid interface errors but the record has disappeared. All paths must pass
Lexical boundary and real path boundary verification of the current attachment root directory. The most recently existing parent directory must be resolved before writing to a non-existent file; reading, materializing, and deleting
Symbolic links must be rejected when the file already exists, and the real path must still be in the current attachment root directory. The material path in the database can only be
Internal relative paths under `media-projects/<project-id>/...`, absolute paths or cross-project paths cannot be accepted.

## 5. Validation rules

### 5.1 Materials

- Allows JPEG, PNG, WebP; you cannot just request MIME, extension or file header size, you must verify the complete container structure and identify the actual format and size;
- Daemon currently does not commit to per-pixel re-encoding verification; PNG must contain full `IHDR/IDAT/IEND`, JPEG must contain frame and scan segments and end normally, and WebP must have full RIFF chunking;
- Single raw bytes `1..25 MiB`; the request body follows the 40 MiB upload limit;
- Both width and height are `300..6000`, and the aspect ratio is `0.4..2.5`;
- Save SHA-256 and use the same checksum in the project to reuse existing materials and avoid duplicating files;
- The asset input into the scene must exist and belong to the same project/workspace;
- The total raw bytes of the image in a Provider request shall not exceed 45 MiB.

### 5.2 Model capabilities

| model | text | first_frame | reference_image |
| --- | --- | --- | --- |
| Seedance 1.0 Pro / Fast | Yes | 1 photo | No |
| Seedance 1.5 Pro | Yes | 1 photo | No |
| Seedance 2.0 | Yes | 1 picture | 1-9 pictures |
| Seedance 2.5 | Yes | 1 picture | 1-30 pictures |
| Unknown Seedance version | Yes | No | No |

Resolver matches verified versions based on normalized model id. Provider kind, capability or `compat` can only determine candidates and transports,
Picture mode cannot be granted to an unknown version. Added 2.0/2.5 built-in candidates without changing the existing default model.

All `videoImageInputs` for the same scene must use the same character. `first_frame` quantity must be 1;
`reference_image` Quantity subject to model upper limit. Any incompatibilities fail before all batch tasks are created, keeping zero side effects.

## 6. Daemon and Provider data flow

```text
Scene draft
  -> save videoImageInputs(asset ids + role)
  -> validate complete project run
  -> create Media Job with stable refs only
  -> materialize project asset bytes in daemon
  -> ephemeral data:image/...;base64 payload
  -> Seedance submit
  -> persist task id/status endpoint/safe summary
  -> poll and collect final video artifact
```

Seedance `content`:

The text fixture means “the camera slowly pushes in.” It remains in Chinese to verify
that media prompts are passed through as user-authored content rather than translated by
the transport layer.

```json
[
  { "type": "text", "text": "镜头缓慢推进" },
  {
    "type": "image_url",
    "image_url": { "url": "data:image/png;base64,..." },
    "role": "reference_image"
  }
]
```

The first frame uses the same structure, `role` is changed to `first_frame`. The first frame and the reference picture cannot be mixed.

Media Job `input` and Scene Run `inputSnapshot` only save:

```json
{
  "ratio": "16:9",
  "duration": 5,
  "videoImageInputs": [
    { "assetId": "...", "role": "reference_image", "checksum": "sha256:..." }
  ]
}
```

The Data URL in the Adapter request object only exists in the submission call stack. Seedance Execution Handle no longer saves the complete request payload,
Only the external operation id, status endpoint, optional final URL, and security digest without user content are saved. Log, error, and test snapshots disable output of image Base64.

## 7. Status and failure handling

- Uploading: Allows you to continue editing prompt words; this scene cannot be run, and the project must skip this scene when running in batches, but other ready scenes will not be blocked;
- Switching scenes or closing the Inspector during upload: the queue continues to be held by the workspace, the original scene remains inoperable, and it is not allowed to briefly fall back to a pure text task;
- The upload fails or the upload is successful but the scene binding fails: retain the local preview, provide retry and removal, and continue to prevent running to avoid mistakenly sending pure text paid tasks;
- Material deletion conflict: Keep the material and scene bound, showing that it is being used by several scenes;
- Model incompatibility: inputs are retained, preventing single scenarios and projects from running;
- Before submission, the file is lost, becomes a symbolic link, the real path is out of bounds, or the checksum changes: mark `invalid_media_asset`, do not call Provider;
- Provider rejects images: keep the Scene Run and Media Job failure records, convert errors into actionable user-facing messages, and do not automatically roll back text-to-video jobs;
- The daemon restarts after the task has been submitted: polling is resumed according to the original Handle, and there is no need to read the input image again;
- daemon breaks before commit: Units of work that do not create external tasks can be rematerialized from stable material references, and idempotent boundaries are still controlled by the existing Media Job execution state.

## 8. Implementation sequence

1. Contracts, SQLite, project material store and API;
2. Seedance version capabilities, scene verification, temporary image materialization and request construction;
3. Web upload, project material selection, image usage and error status;
4. Automation, browser, packaged desktop and confirmed authentic supplier acceptance.

After each batch is completed, run this layer of tests before entering the next batch. When the detailed design changes, update this article and the SDD status first, and do not patch the implementation to bypass it.

## 9. Acceptance Matrix

- The Provider payload of the pure text scene is consistent with the current implementation;
- 1.0/1.5 only the starting screen appears, 2.0/2.5 allows you to select reference pictures;
- The boundaries of one first frame, nine 2.0 reference pictures, and thirty 2.5 reference pictures are all tested;
- The first frame to switch between multiple reference images must be explicitly selected to avoid losing project materials;
- If you switch scenes or close the Inspector during delayed upload, the original scene will still not be runnable and will be listed as skipped in the project batch run; after reopening, the queue can still be retried or removed;
- Model switching, cross-project IDs, bad images, over-limit images, and batch half-submissions all failed to close;
- Daemon single image bytes, width and height, aspect ratio and Provider aggregate byte guard must reuse the production path and directly verify `1/25 MiB`,
  `300/6000`, `0.4/2.5`, `45 MiB`'s inclusion boundary and out-of-boundary units are rejected; HTTP upload `25 MiB + 1 byte`
  `invalid_media_asset` must be returned before the material is placed on disk;
- When directly tampering with `video_image_inputs_json` to damage JSON, non-arrays, invalid items, duplicate materials or mixed characters, the scene reading must report an error.
  MUST NOT return an empty image input or create a Media Job;
- Database, log, Handle, control plane events and Web console do not have Base64;
- 1440x1000, 1280x800 Chinese and English, light and dark modes without overflow, overlap and page-level scrolling;
- packaged Desktop can be uploaded, previewed, run and restored;
- After confirmation by the user, a 5-second Seedance 2.0 reference image real task is performed using a self-owned image without a real person portrait and a playable artifact is obtained.

## 10. Implementation and verification status

As of 2026-08-21, contracts, SQLite, project material API, Seedance image input, Web scene interaction and Desktop packaging access have all been implemented.
Local verification includes:

- Contracts `38/38`, Core `368/368`, Providers `30/30`, API Client `49/49`, Daemon `929/929`;
- Web `53/53`, and pass typecheck, i18n, lint;
- image-to-video Targeting Playwright `3/3`, covering upload, project material reuse, generated result import, usage switching, cross-scenario upload blocking and dual-scenario concurrent upload;
- Media Production Complete Playwright `78/79`;The only failure was MP-11's old request count assertion, which was independently reproduced in unmodified `main`,
  This function does not return;
- macOS arm64 Desktop successfully generates `.app`, DMG and ZIP. Complete with temporary user directory, standalone port and local ad-hoc re-signing copy
  daemon startup, material upload, content readback, scene binding, reloading and image preview acceptance, console and `pageerror` are both 0; this round starts with
  After the local Seedance simulation service completes the submission, close the client, restart the same user directory and restore the task, confirm that it is only submitted once, and poll the original task after restarting.
  The video artifact was finally generated, and the real supplier was not called; the persistence failed, closed and repaired, and the final `.app`, DMG and ZIP were regenerated, and the ZIP,
  DMG integrity and the built-in daemon of the installation package already contain strict reading logic; after boundary testing and reinforcement, ZIP/DMG was rebuilt from the final source code and the integrity passed.
  `app.asar` Confirmed to contain unified Provider image aggregate byte guard;
- Core and Daemon regressions that directly damage `video_image_inputs_json` are passed; the running interface is before creating the Media Job and calling the Provider
  An error was returned, and the silent downgrade from image-to-video to text-to-video did not occur;
- Single image size, dimensions, aspect ratio, and Provider aggregate byte guard containment/out-of-bounds tests all pass; real HTTP oversized uploads are rejected before writing the file;
- The development machine does not have a Developer ID. Official distribution signature and notarization do not belong to the acceptance of this function, and the original development product remains unsigned.

The user has been explicitly authorized to perform a real Seedance 2.0 five-second reference image task. Ling completes project materials, scenes, media jobs and production adapters
After submission, Ark rejected the target model with `ModelNotOpen`, so no video was generated, nor was it automatically switched to a different model or initiated a second payment request.
The isolation test workspace check confirmed that only environment variable credential references were saved, without Provider secret records, original API keys or image Base64, which were deleted after checking.
The status of this function is "Local implementation and automation have been verified, and the real Provider acceptance is blocked because the Ark account has not yet opened Seedance 2.0"; after the account is opened,
User confirmation is still required before retrying the paid task.
