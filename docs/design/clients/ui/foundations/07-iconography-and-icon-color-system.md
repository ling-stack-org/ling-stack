# Iconography and icon colors

## Default Source

Ling UI actions, navigation, menus, states, and toolbars use `lucide-react` SVG React components by default. current
There are already 176 source code files using Lucide, and continued unification can avoid a second icon language.

React itself does not provide icons. Feature cannot add remote Iconfonts, character icons, emoji action icons or PNGs
Button icon.

## Asset Boundaries

| Content | Format / source |
|---|---|
| UI action/navigation/status | Lucide SVG component |
| Ling's customized product symbol that is not a logo | Audited local SVG React component |
| Official branding, language and file type | Native SVG or approved `react-icons` exception |
| Avatar, thumbnail, generated result | PNG/WebP/JPEG |
| Complex illustrations | WebP/PNG preferred, local SVG if vector is required |
| Ling Logo and favicon | Local fine vector masters and brand resources exported by size |

It is prohibited to load Alibaba Iconfont or other remote font icons. If custom icons are obtained from Iconfont, only SVG,
Confirm authorization, clean up unnecessary metadata, and submit it as a local asset.

## Size And Stroke

| Context | Size | Stroke width |
|---|---:|---:|
| compact inline action | 14px | 2 |
| standard button/menu/field | 16px | 2 |
| Sidebar/primary navigation | 18px | 1.75 |
| prominent status/tool | 20px | 1.75 |
| compact EmptyState maximum | 24px | 1.75 |

Disable scaling of icons via viewport. The icon container controls the size, and Feature does not directly pass any pixel value. larger than 24px
Icons are illustrations and require independent design reasons.

## Color

- Default `currentColor`, inherits Button/Menu/Text token.
- default: `--ling-text-muted`; hover/focus: `--ling-text-strong`.
- active/selected: Use the current text and background levels and do not dye the brand color separately.
- disabled: Use disabled text token, do not pass opacity to make the contrast unreadable.
- danger: Only real deletion/permanent operations use danger token.
- success/warning/error: The status icon must also have text, and the color does not bear semantic meaning alone.
- The brand icon can retain the official color, but is only used for identification and does not enter the normal operation button.

Theme Pack and Desktop do not replace SVG files respectively, only through semantic tokens/currentColor changes.

## Style

- Default is outline, don't mix filled and outline on the same toolbar.
- Use the same icon for all products with the same action.
- The icon does not repeat the decorative meaning already clearly expressed next to it.
- Loading uses unified Loader2/Spinner animation, no need for different rotating icons.
- The icon and text baseline are controlled by the Button/Menu component, and the Feature does not need to be manually translated and corrected.

## Brand Asset Contract

Status: current implementation contract
Owner: Web and Desktop maintainers
Last verified: 2026-09-07

This round is a refined replacement of brands explicitly authorized by users. Retain the three-layer stacking, white top surface, five connection nodes and purple, blue and cyan colors;
Remove blurry shadows, halos and edge noise. Branding cannot be replaced by Theme Packs, UI icon migrations, or general functionality modifications on its own.
The character avatar is an independent identity resource and does not belong to the application brand logo.

- The only master is at `apps/web/public/icons/`: `ling-mark-micro.svg` for 16–24px,
  `ling-mark-compact.svg` is used for larger than 24px and no larger than 64px, `ling-mark.svg` is used for larger than 64px.
  Use any UI size that is no smaller than the corresponding level required; thicken connecting lines, expand node color blocks, and streamline center rings in small images.
- Masters contain only local geometry and simple gradients, with no embedded bitmaps, fonts, filters or external references.
- `LingStackLogo` Select the master version uniformly, use a trusted public base URL, and maintain the existing decorative accessibility semantics.
  The homepage brand container must not cut off the corners of the three-layer icon through circular cropping.
- PNG is rendered from the master size-by-size, without going through multiple rounds of bitmap scaling to obtain small images. Standard/Retina representation of macOS by logical size
  Selects the same master; Windows and Chrome extensions select masters by target pixel dimensions.
- All large images (256, 512, 1024, 2048, 4096px) must be redrawn from vector paths at the target resolution,
  Enlarging small PNGs, interpolating pixels, or masking edges with blur filters is prohibited. The exporter verifies the actual rendered size of the SVG,
  The pixels are then copied to their original size without resampling; sharing a vector design does not mean enlarging the bitmap.
- macOS includes 10 representations, 16–1024px; Windows includes 9 32-bit RGBA icons,
  16, 20, 24, 32, 40, 48, 64, 128, 256px.
- Web favicon retains the stable `favicon.png` address as the compatible entry, and uses SVG first; README is used completely
  Vector master, cannot be enlarged. 64px favicon acts as a large image. Expand store graphics and repository promotional graphics to use the new brand simultaneously.
- The old generated PNG and old hand-drawn stacked logo paths are removed after reference migration. Stable native file name replacement in situ, leaving no old version
  Copies; historical versions are retained by Git.

## Brand Delivery And Verification

1. Close three-level vector master and centralized export command `corepack pnpm --filter @ling-stack/desktop generate:icons`.
2. Replace web, shared logos, native packages, extensions and promotional images, and clear old path references.
3. Verify the size, transparent pixels, non-empty content and edge margins of all frames; replace the minimum file size limit with image content verification.
4. Decode readback using macOS `iconutil`, verify ARGB transparent edges and PNG representation; verify Windows ICO
   Each frame is consistent with the content rendered by the corresponding master. Large images and native package's large size frames simultaneously check the transparency of the outer edge of the line
   Transition width; negative example with 256px bitmap interpolation upscaling demonstrates the test's ability to identify blur diffusion.
5. Check the light and dark homepage, favicon and extension promotional images in the real browser, run resource path, extension, type, lint,
   i18n, documentation links and build checks. The screenshot is placed in the ignored local product directory and is not added to the design document directory.

SVG upscaling does not produce bitmap upscaling distortion; limited pixel and non-integer system scaling still limits detail to very small sizes. Resource verification
It does not represent a re-signed installation of the client, nor does it replace packaging acceptance on a real Windows host.

## Accessibility

Decorative icon `aria-hidden=true`. IconButton must provide a label; standalone semantic icons require accessible names. Tooltip
Cannot be the only source of information to complete a task.
