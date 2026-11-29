# Code comments and image comments and editing

## Goals and interactions

To review code modifications in the workspace or historical rounds within a session, click on a line number to create a comment, and Shift-click on another line on the same side to select a range. Annotations display the original/modified side, line range and review version; when historical diff changes, the original positioning evidence is retained and is not automatically mapped to the new version. You can edit and delete multiple comments and send them to AI through the same conversation message.

Image preview provides positional comments, brushes, lines, arrows, rectangles, ellipses, text, transparent erasure, resizing and model removal of background. Comments calculate normalized coordinates based on the actual display area of the image. Image annotation and resizing are handled locally in the canvas; background removal and content repair by mask use the configured live image_edit provider. A new image is generated as a result, and the original resources are retained and can be downloaded or used as a session attachment.

Cross-reference the function descriptions in Codex screenshots and static reverse engineering materials provided by users. Implementation is undertaken by Ling's existing contract, preview, and send modules, and no code in the reverse package is introduced or distributed.

## Architecture choice

Option A: Each panel maintains comments and concatenates the text when sent. There are few interfaces, but after closing the panel, there is no unified recovery, deduplication or confirmation of sending boundaries.

Option B: The session has a review draft controller, which is used for diff and image preview through React context; the annotation field of the existing ChannelMessageFileRef is extended and saved by the existing message persistence link. Adopt plan B: Draft, send confirmation and isolation strategies have a single owner, and the daemon reuses the unified parsing and prompt rendering contracts. No database tables, standalone services or dependencies are added.

```text
DiffViewer / ImageReviewEditor
           | save / update / remove
           v
ReviewDraftController -- localStorage (cwd + conversation owner)
           |
           + --> Composer feedback shelf
           |       |
           |       v
           + --> fileRefs[].annotation + existing attachments
                       |
                       v
             stream / queued follow-up
                       |
             accepted message snapshot
                       |
             model prompt + transcript
```

## Data and boundaries

`ReviewAnnotation` uses code/image to identify unions. Common fields are stable id and comment text. The code uses fileRef.path/line, annotation to save side, startLine, revision and bounded diffHunk. The image saves source, sourceId, x, y, and the coordinate range is [0, 1]. Image comments do not trigger workspace file reading; after the user chooses to add the image to the message, a copy of the original image becomes an attachment through the existing upload link.

API boundary validation type, length, coordinate finiteness, and line number. Existing file access policies continue to control code references. All comments are rendered as user data, not as system commands. Drafts are only stored locally and are isolated from the conversation owner by workspace; feedback is displayed when storage fails, and the current memory draft can still be sent. The number of annotations follows the existing limit of 12 citations per message.

## Send and restore

After the comment enters the to-be-sent area, it can be sent together with ordinary text and attachments. Comments are retained on failure to send; the batch of snapshots is cleared only if the server accepts or resumes a query proving that the same annotation was bound to the message. Input acceptance notification is independent of whether the current interface is still selected. Delayed receipts for ordinary sessions and channels are cleared according to the original owner. Comments added or edited during sending do not belong to the confirmed snapshot and will not be cleared. Switching sessions does not commit drafts from the previous session.

Unadded code comments restore selections and text by owner, path, revision, and diff content fingerprints. The image draft saves the tool, text, position, drawing history and undo position, application size and size input by owner, workspace, resource source and id; the model result saves the artifact id and is reloaded through the existing content routing. The area to be sent allows temporary clearing of the text, and all sending entries will only accept sending after filling in the text. Image attachments follow the existing Composer life cycle, and the sourceId in the draft is not equal to the uploaded attachment.

## Picture editing

Draw objects using normalized points, colors and pen widths; canvas exports PNG according to the current application size, and transparent erasure uses destination-out. The preview layer uses the same drawing function as the exported layer. Undo/redo recording by object; close and reopen to resume drawing draft. When 200 objects are drawn, further additions are prevented and feedback is displayed, and existing drawings are retained. Size input limits side length and total number of pixels to prevent oversized canvas allocations; keep proportions as the default option. The original image that exceeds the limit can still be previewed, and the editing canvas is proportionally initialized to the allowed size and a zoom prompt is displayed. Image comments can add the current canvas copy to the message, reuse the added copy in the same batch and picture to be sent, and add it again in subsequent batches.

Model editing uses a source data URL and optional mask data URL, created and run via the existing media jobs API. Only enabled providers that support image_edit and are configured as live are displayed. Display configuration prompt when incapable; will not return to generate an irrelevant picture. On failure, the current local editing is retained, and the running status and errors are visible. The external provider's capabilities and transparent channel quality are determined by the real service, and code acceptance and real provider acceptance are recorded separately.

The resulting image will replace the current base image and clear the drawing history after passing fetch/decode and pixel limits; the current image will be retained if the task fails, the download fails, or the decoding fails. Restoring the original image is a separate explicit operation. The background removal and mask fix will call the external model, inheriting the task recording, execution and provider error semantics of Media Jobs.

## Components, Themes and Surfaces

Reuse shared Button, Input, Textarea, Select, Checkbox, InlineFeedback and ImageCompareViewer. Annotations and editors belong to shared session modules, and the appearance reads the existing semantic parameters of card, control, text, accent, border, and focus; Feature is only responsible for layout and does not branch by theme id or override the appearance of shared controls. The annotation to-be-sent area provides an independent reading bottom, the media canvas and editing area use solid bottom protection, and the transparent checkerboard only expresses the image alpha. The six sets of built-in themes all use the same structure and operations.

Acceptance covers Default, Selected, Keyboard Focus, Disabled, Loading, Error, Recovery, and Narrow Window; switches between Light, Dark, Breeze, Night, Ocean, and Journey within the same content, and checks Draft, Canvas, and Scroll Boundaries. Web validation is documented separately from native package and theme art validation.

## Implementation and acceptance sequence

1. Share annotation contracts, API validation, SQLite/projection and prompt links; close and reopen validation persistence and follow-up with storage.
2. Session owner draft and confirmation snapshot, diff line/range selection, unified to-be-sent area; verification failure, delayed receipt and switch isolation.
3. Image coordinate comments, local drawing/erasing/size/PNG, model editing; pixel verification, mask, undo recovery and error retention.
4. Normal and channel real component sending, existing image comparison/change review regression, six themes and narrow window inspection; synchronized API and product description.

## Quality, testing and performance

- Contract testing: code/image parsing, bounds, scope, prompt output and invalid input rejection.
- Draft test: owner isolation, damaged storage recovery, stable ID update, snapshot confirmation, retention of failed delivery.
- Drawing tests: normalized coordinates, size constraints, undo/redo, export and mask semantics.
- Daemon test: ordinary sending and queued follow-up annotation retention and prompt rendering.
- Browser interaction: code shift range, comment addition, deletion and modification, refresh recovery, batch feedback; image position, drawing, erasing, resizing, downloading and adding messages; provider missing, operation failure status.
- Runs type checking, related tests, web lint/i18n and documentation checks for the owner package.

Draft limit is 12 comments, 8,000 characters per text, and 24,000 characters for diff snippets. Draw the trajectory to limit the number of points and historical objects, and export to limit the total pixels. Drawing, undoing and size changes are completed locally, without point-by-point network requests; image loading, model discovery, attachment uploading and model tasks continue to use existing APIs. Model tasks display results within the component, and task records are still managed by existing Media Jobs after closing.

## Implementation status and acceptance records

This implementation has covered code line/range annotations, picture position comments, brushes, lines, arrows, rectangles, ellipses, text, transparent erasure, undo/redo, PNG download, adding messages, resizing, background removal and repair by mask for ordinary web sessions and channel sessions. Comment drafts are isolated from session owners by workspace and support recovery; batch feedback supports failed retention and precise cleanup after accepting receipts. Structured annotations have been integrated into the persistence and model prompts of ordinary messages, channel messages, and queued follow-up.

Completed code acceptance includes TypeScript checks for contracts, core, daemon, and Web, Web lint, i18n, documentation, license, and public API checks, contracts/core/daemon related single tests, image preview/compare mode/change review regression, and new tests for annotations, image editing, recovery, model editing, and channel sending. New browser checks cover six sets of themes, narrow windows, forced colors and reduced motion; controlled provider mock verified image_edit payload, black and white area mask, failure/download failure to retain local draft, and persistence and recovery of successful result artifacts.

Real external image providers, native desktop packaging, production deployments, and on-site acceptance are not verified; these boundaries are still confirmed separately by scope of delivery.

## delivery boundary

This design covers the shared annotation panel and image preview of ordinary sessions and channel sessions in the Web. Native desktop packaging, production deployment, cloud draft synchronization, automatic code relocation, multi-person real-time collaboration and layer file formats are outside the scope of this article.
