# Ling Core IP Design Contract

Status: V1.2 Ink and Water Lingtai Heart Seal has been implemented, waiting for visual acceptance\
Owner: theme and presentation delivery track\
Last verified: 2026-10-24\
Document type: product identity, motion and brand-mark contract\
Related: [Unified design plan for official scene themes, backgrounds and interactive effects](../clients/theme-background-motion-contract.md), [Implementation plan for official scene themes and custom media backgrounds](plans/full-window-theme-background-implementation-plan.md)

## 0. Current prototype status

- Component: `LingCoreMark` of `@ling-stack/ui-react`, the source code is in `packages/ui-react/src/brand/LingCoreMark.tsx`, and the style is in `packages/ui-react/src/styles/brand/ling-core-mark.css`.
- Visual asset: `apps/web/public/brand/ling-core-ip.webp`. This is a transparent WebP made from a selected ink drawing, after removing the paper background, retaining the slanting moon, foggy mountains, water reflection and central warm light.
- Connected: The Web home page is empty. The product logo continues to be used in the sidebar, app icon, and official branding.
- Form: The slanting moon arc holds the line of sight from the upper right, three star points emerge in sequence, the foggy mountains at the bottom form an extremely light spiritual platform, and the warm light in the center serves as the "heart".
- Motion effect: Click on three stars `220ms / 620ms / 1020ms` to appear at staggered peaks; the ink scene as a whole has a very light breathing. `data-state` supports `idle`, `thinking`, `receiving`, `completed`, `blocked`.
- Color: The main body of the ink uses fixed silver grey, foggy blue and warm white; the three star points, halo and status feedback are thematic semantic tokens.
- Accessibility: only play animations under `prefers-reduced-motion: no-preference`; display the complete picture directly when reducing dynamics; retain star points and outlines under `forced-colors`.
- Asset source: The selected draft is saved in `.ling-stack/acceptance/ling-core-mark/direction-b-inkwash.png`; the transparent production assets and acceptance screenshots are in the same directory and do not contain third-party IP, text or watermarks.

## 1. Direction

Ling's core identity is not a cartoon mascot, but an **ink Lingtai heart seal**.

It comes from three levels of meaning:

- The connection node at the top of the logo corresponds to three stars that appear in sequence;
- "Heart" that "Lingtai Fangcun Mountain and Xieyue Sanxing Cave" both point to;
- That bit of clarity when Ling is at the workbench thinking, arranging, and being there for her.

Therefore, only four elements remain in the core picture:

- a slanting moon;
- Three small star points;
- One layer of foggy mountain/water surface spiritual platform;
- A little warm light.

Do not draw faces, hands and feet, cartoon bodies, costume characters, animals, magical objects, caves or magic circles. Branding comes from white space, rhythm and light, not character expressions.

## 2. Visual structure

| Elements | Function | Rules |
|---|---|---|
| Inclined Moon | Establishing the direction and cultural semantics of "inclined moon" | A thin arc, ending at the lower right, not closing into a loop |
| Samsung | Connect, think, collaborate | Three dots of different sizes, not arranged in a symmetrical crown |
| Lingtai | The foggy mountain and the water surface form a support | The edges must be melted and cannot become a hard base or card |
| Heart light | Visual center and temperature | Warm white, low saturation, intensity lower than the main text and main button |

The positions of the three stars refer to the selected draft: upper right, upper center, and lower left, forming an imperfectly regular diagonal line. They cannot be connected into a network diagram, nor can they be understood as a halo.

## 3. Animation timeline

| time | event |
|---|---|
| 0–620ms | The slanting moon and foggy mountains slowly appear from low transparency; the heart light lights up gently |
| 220ms | The first star appears |
| 620ms | The second star appears |
| 1020ms | The third star appears |
| After completion | Breathe for 5.2 seconds between the water surface and the light in your heart, and the three stars will drift very lightly |

The three stars must appear at staggered peaks and cannot pop up at the same time. The displacement is kept at about 1–2px, and the overall animation can be interrupted or stopped.

| Status | Animation |
|---|---|
| `idle` | The ink painting breathes lightly, and the three stars drift slowly |
| `thinking` | The overall breathing is slightly deeper and there is a slight tilt; no high-speed rotation |
| `receiving` | The first star sinks once towards the heart light |
| `completed` | Three stars light up once in sequence |
| `blocked` | Stop looping, reduce the transparency of star points and images; do not use red alert |
| reduced motion | Complete static image, all appearances and loops closed |

## 4. Theme adaptation

| Part | Color Source |
|---|---|
| Ink landscape, slanting moon, warm light | Fixed brand materials within managed ink assets |
| Three stars | `--ling-text-link`, `--ling-border-focus` |
| Scene Glow | Low transparency radial gradient for `--ling-text-link` |
| Status feedback | Existing semantic status colors |

Require:

- Character assets maintain the original color of ink and wash, and do not invert with the theme;
- When switching themes, only star points, halos and interactive feedback will be integrated into the current theme;
- The dark theme relies on transparent assets and background masks, without making a separate set of red/green inks;
- Turn off decorative halo in high contrast mode, retaining star points and outlines;
- CSS doesn't write hard-coded colors.

## 5. Product usage boundaries

- The empty home page uses a complete ink composition; settings, approval, diagnosis and high-density pages do not display large animations by default.
- IP does not assume business semantics such as errors, permissions, approvals, and saving results.
- The product logo will not be replaced; the official logo will continue to be used on the sidebar, and the ink heart stamp will be used on the homepage.
- Do not superimpose star dots, fog layers or ink patterns on text, input boxes or buttons.
- Scene themes can reuse these Star Point, Xianyue and Lingtai languages, but they cannot recreate different characters.
- The theme list still uses the complete atmosphere thumbnail as the entrance, and the ink heart mark is the brand anchor shared by these scenes.

## 6. Technical route

| Level | Current Selection | Purpose |
|---|---|---|
| V1.2 | Transparent WebP ink assets + inline SVG star points + CSS animation | Retain the ink texture, and the star points maintain real-time status feedback |
| V2 optional | SVG/Canvas layered ink | If you need layer-by-layer mountains, moon arcs and finer parallax |
| On hold | Rive/WebGL | Current home page size does not require heavy state machine or 3D |

Role assets must be provided via managed local paths; new state takes precedence over extending existing `data-state` contracts.

## 7. Reference resources

Cultural semantics:

- [Journey to the West Research: The Alchemical Allegory of Subodhi's Mountain Home](https://journeytothewestresearch.com/2020/01/27/the-alchemical-metaphor-of-subhutis-mountain-home/)
- [Chinese philosophy book electronic project: "Journey to the West" Chapter 1 original text](https://ctext.org/xiyouji/ch1/zh)

Motion effects and materials:

- [IBM Carbon Motion](https://carbondesignsystem.com/elements/motion/overview/): The high-frequency working interface remains restrained, and expressive motion effects are only used for a few moments.
- [Microsoft Fluent Motion](https://learn.microsoft.com/en-us/windows/apps/design/motion/): Animation is used to express relationships and state changes, rather than constantly competing for attention.
- [Apple Human Interface Guidelines: Motion](https://developer.apple.com/design/human-interface-guidelines/motion): Motion effects are short, accurate, interruptible, and support reduced dynamics.

## 8. Acceptance and next steps

V1.2 acceptance must cover:

1. The ink composition can still identify the slanting moon, three stars, spiritual platform and heart light at the 256 × 150 home page size;
2. The three stars do appear at staggered peaks according to `220 / 620 / 1020ms`;
3. `ling-light`, `ling-dark`, `ling-breeze`, `ling-ocean`, `ling-night` has natural lower transparent edges and no white paper base;
4. `thinking / receiving / completed / blocked` status is visible but restrained;
5. `prefers-reduced-motion: reduce` Below is the complete static picture;
6. Chrome real browser screenshot, WebM and Console inspection passed;
7. Electron packaged rendering is left for desktop shell acceptance.

If further enhancements are needed, we only need to do two things: give the foggy mountains/water surface a finer layered parallax, and provide the scene theme with a material variant of the same set of ink prints. No more going back to cartoon characters.
