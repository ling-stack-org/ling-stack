# Layout grid and page skeleton

## Global Grid

- AppShell is responsible for the global Sidebar, Workspace, and optional Inspector.
- The Feature page only populates the Workspace and does not recreate the main navigation.
- Settings uses a full-screen Settings shell that is not displayed simultaneously with the main Sidebar.
- The Desktop renderer reuses the page skeleton, and the window chrome is located outside the AppShell.

## Standard Widths

- Sidebar defaults to `236px`, the folded state is determined by the existing IA, and no new routes will be added in UI 2.0.
- Inspector recommends `320-420px`, min/max must be set when dragging is supported.
- The conversation body uses a unified conversation width token, and the three types of conversations are consistent.
- Dialog: small `360px`, medium `520px`, large `720px`, the maximum width does not exceed the viewport minus `32px`.
- Drawer: small `320px`, medium `400px`, large `480px`, the content is internally scrolled.

## Page Structure

- PageHeader is highly stable, and the title and action must not change the layout due to loading or badge.
- The height of the PageToolbar control is consistent, the search occupies the remaining space, and the action area does not wrap.
- The list on the left side of the Split view sets the minimum width and scrolling; the details on the right side use `minmax(0,1fr)`.
- Table does not rely on horizontal scrolling at 1280px; technical columns go into the Inspector.
- Canvas, Timeline and other areas of the interface can be full width, but the toolbar still uses shared controls.

## Scroll Ownership

Each layer can have only one primary vertical scrolling responsibility: Page, List, or Inspector. Dialog/Drawer head and tail fixed,
body scroll. The list scrolls internally when it exceeds the design boundary and cannot be stretched infinitely Settings.

## Empty And Loading

Skeleton must be reserved for stable dimensions. EmptyState does not change the height of the container and does not use large cards. Dynamic badges, buttons
and the spinner must not cause the grid track to jitter.
