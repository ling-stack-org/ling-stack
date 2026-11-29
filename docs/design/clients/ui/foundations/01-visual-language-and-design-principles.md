# Visual language and design principles

## Character

Ling is a local-first AI workspace, not a marketing website or a diagnostic console that exposes internal fields. Vision
It should be quiet, trustworthy, compact, and scannable. The interface helps users work through hierarchy and alignment rather than through color and
Decoration creates a sense of presence.

## Hierarchy

The default layer only answers: what is the current object, what state it is in, what is the next main action, and whether it needs to be processed.
The same information cannot be repeated in navigation, page titles, card titles, and gray descriptions.

- Page title: `20px/28px`, only used for the page or current object.
- Section title: `14px/20px`, used for task partitioning.
- Body: `13px/20px`.
- Compact/meta: `12px/18px`, used only for time, source and necessary restrictions.
- Do not use negative letter-spacing and do not scale font size continuously with the viewport.

## Surfaces

- The four levels of page background, Sidebar, Panel, and Subtle are enough without adding a decorative layer.
- Page sections have no borders by default; borders can only be used for single entities, tool frames, and Dialogs.
- Separators must have a single owner: the row component is responsible for the sibling list, and the area boundary is the container; parent sections, headers, and first and last rows must not draw repeated lines on the same boundary.
- Adjacent sections that have been hierarchical through spacing will no longer have a separator line added; when the separator line is deleted, the compensating padding reserved only for that line will also be deleted.
- When the operation area at the bottom of the navigation has been grouped by spacing and container hierarchy, no additional horizontal lines will be drawn; the list scroll slot should not create visible gaps when there is no overflow.
- Share `InspectorSection` with `divided` / `plain`. Explicitly declare separation ownership: `divided` retain single-level separation and text indentation. `plain` does not draw borders and the text is aligned with the left edge of the outer form; prohibit the use of local CSS on the page. Override the shared border in reverse.
- Card inside card is prohibited. Use dividers and disclosures in the Inspector instead of continuing to embed cards.
- High-density lists use rows instead of changing each item to a card.

## Color

- Neutral colors bear structure, while semantic colors only bear status.
- success is not used for ordinary "configured"; warning is not used to direct attention; danger is only used for real errors and destruction.
- An object only displays one main state by default and does not stack multiple green badges.
- The identity color is only used for avatars, member points, or small source markers, and does not cover the background.

## Copy Density

- Removed duplicate descriptions and implementation terms.
- Field help only explains the format, consequences, or repair paths.
- Raw id, path, hash, transport, metadata, etc. enter Details.
- Add a main action to the empty state; do not fill the first screen with a large area of empty cards.

## Acceptance

- Status and actions can be seen at the first glance.
- Don't rely on color to understand status.
- Title, status and actions are not squeezed at 1280px width.
- `ling-light` / `ling-dark` The visual hierarchy is consistent, and there is no hard-coded white block or gray text that is blurred into one piece.
