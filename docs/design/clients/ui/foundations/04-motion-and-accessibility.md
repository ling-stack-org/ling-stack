# Interactive effects and accessibility

This file also manages keyboard, focus, animation, state transitions and reduced-motion. Components and pages must no longer be created
Private animation language.

## Keyboard

- All operations are accessible via Tab.
- Menu, Tabs, SegmentedControl use arrow key semantics.
- Dialog and Drawer lock focus and return to trigger after closing.
- Esc closes non-destructive overlay; busy destructive process can temporarily prevent closing.
- Disable hovering to expose only the actions required to complete a task.

## Focus

- Use unified focus ring: `2px` accent, offset `2px`.
- `:focus-visible` will display the keyboard ring, and there is no replacement after removing the outline.
- If an input error occurs, the border, copy, and `aria-invalid` are displayed at the same time, and cannot just turn red.

## Motion

- hover `120ms`, overlay open/close `180ms`, drawer resize/transition up to `240ms`.
- All durations and easings use motion tokens, raw duration and `transition: all` are prohibited.
- Shaking, bouncing, and decorative looping animations are prohibited.
- The shared environment background explicitly enabled by the user can continue to move, but must support pause, window hidden pause, reduced-motion static rollback and resource cleanup; this exception does not apply to business controls. For details, see [Unified design of theme, background and interactive effects](../../theme-background-motion-contract.md).
- Ling Core IP (Lingtai Heart Seal) is the second exception: dedicated ambient tokens (`--ling-motion-ambient-breath` / `drift` / `orbit`) are used for the homepage and empty environment animations. The rhythm starts at 5.2s and is interruptible. Only static forms are retained under reduced-motion; text workspace, settings and high-density pages are not applicable. See [Ling Core IP Design Contract](../../../platform/ling-core-ip-design.md) for details.
- The independent states of Summary, Drawer, and Bottom Panel must not create flicker by first hiding and then appearing.
- If you click again during the animation, the last input will prevail and the current state will be reversed without jumping to the starting point or end point.
- Disable displacement and scaling under `prefers-reduced-motion`, leaving only necessary fades.

### State Transitions

| Surface | Default | Reduced motion |
|---|---|---|
| Hover/focus color | `120ms` | Can be reserved |
| Dialog/Popover/Menu | `180ms` opacity + limited translate | opacity only |
| Drawer/Sidebar | The longest is `240ms`, the size and content are synchronized | Direct switch or short fade in |
| Toast/InlineFeedback | `180ms`, the main text must not be squeezed when exiting | Appear/disappear directly |
| Theme artwork | After the resource is ready `180ms` crossfade | Direct replacement |

- Expand, collapse, and reverse clicks are based on the latest input, without completing old animations first.
- Switching between loading, success, and failure must not rebuild the parent layout or cause the operation position to jump.
- Dragging only updates direct feedback; expensive persistence commits at the end and retains the keyboard equivalent.
- List items must not be staggered line by line, and long lists and continuously running states must not use loop decoration animations.

## Hit Areas

- IconButton minimum `32x32px`.
- Inline buttons cannot be smaller than `28px` visual height, but the click area should still reach `32px`.
- Checkbox, radio, and switch use stable control cells and are not compressed by grid.

## Screen Reader

- Icon-only must have accessible label.
- Use appropriate `status` or `alert` for status changes to avoid repeated reporting.
- Field label, description, error are correctly associated.
- Tooltips are not the only source of instructions; the reason for disabled can be obtained through adjacent copy or a focusable wrapper.
