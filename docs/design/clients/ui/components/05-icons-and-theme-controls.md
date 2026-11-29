# Icons and Themes

Status: active UI2 component contract
Owner: UI icons and theme registry
Last verified: 2026-10-23
Code anchors: `packages/ui-react/src/controls/Icon.tsx`, `packages/ui-react/src/theme/`, `packages/ui-react/src/theme-picker/`
Test anchors: `packages/ui-react/test/theme-registry.test.ts`, `packages/ui-react/test/theme-studio-preview.test.ts`

## Icons

- Use shared Lucide mapping; the same action uses the same icon and accessible name across pages.
- IconButton has no decorative frame by default, and hover/focus/active is expressed by a controlled background or focus ring.
- Product logos, teammate avatars, status icons and command icons are different asset categories, and themes cannot replace their semantics.

## Theme Picker

- "Follow the system" is a parsing strategy, and the specific Theme Pack is an option; the two must not be mixed into one theme card.
- The theme list only displays official built-in themes; import, generate, repair, re-import, delete or preview theme package operations are not provided.
- The scene theme displays the scene thumbnail consistent with the full window; the classic theme displays the color palette; the current theme does not change if the preview fails.
- Switching themes maintains the current page, scroll position, Dialog/Drawer and business status.

## Theme Studio (discontinued)

The current product only provides official built-in themes. Theme Studio/Quick/Generate/Advanced is no longer the product entrance; this section is only for historical implementation reference and cannot be used as a basis for current development.
