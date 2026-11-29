# Dialogue independent drawing tablet

Status: Implemented. Visual direction: Option 2 selected by the user (floating toolbar, solid color canvas, bottom color palette).

## Entry and behavior

The input areas of ordinary conversations, channels, and teammate private chats provide drawing entrances to open independent drawing boards within the current conversation; the drawing board is not a picture editor. After completion, the PNG is generated and handed over to the respective existing attachment uploading and sending processes, and the user sends the message by himself. Cancel will not upload or send; an empty drawing board cannot be submitted.

The artboard supports selecting and dragging objects, brushes, text, rectangles and ellipses, whole object erasure, undo/redo, color and stroke weight. Selecting and erasing hit by visible handwriting or graphic outlines, and text by range of text; erasing removes the entire object. The canvas is 960 × 960 pixels, dark opaque solid color, no grid or decorative lines are added, and the generated image is consistent with the visible content. The size of the popup shrinks with the available window; clicking the mask will not close the artboard, and canceling or Escape will abandon the draft. Switching sessions or closing pop-ups must not append results to other sessions.

## Delivery and acceptance

Shared React components are used to manage drawing and drawing status. Each session input area reuses the components and calls the original attachment controller; the artboard does not directly request the background. Covers brushes, shapes, text, selection movement, erasure, history, cancellation, image generation and attachment delivery; runs web type checks, targeted browser interactions and screenshots to verify actual display under solid color themes. The design drawings are visual references and do not introduce additional features not approved therein.
