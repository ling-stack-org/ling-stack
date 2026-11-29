# Radix interaction boundaries

## Approved Packages

- `@radix-ui/react-dialog`
- `@radix-ui/react-dropdown-menu`
- `@radix-ui/react-popover`
- `@radix-ui/react-tooltip`
- `@radix-ui/react-tabs`
- `@radix-ui/react-toggle-group`
- `@radix-ui/react-toast`
- `@radix-ui/react-slot`

The first version of Input, Textarea, and Select uses native controls and does not introduce Radix Select.

## Ownership

Radix is only responsible for focus, keyboard, portal, dismiss and ARIA primitives. The Ling component is responsible for Props,
Vision, copywriting, size, animation and status semantics. Feature pages can only use Ling wrapper.

## Overlay Rules

- All portals use unified z-index tokens.
- Dialog/Drawer supports controlled open, and the reason for closing must be returned to the caller.
- Dropdown Menu does not host complex forms; use Popover or Dialog for complex configurations.
- Tooltip is only used to supplement labeling and does not carry the cause of obstruction or dangerous consequences.
- The busy/destructive state is controlled by the wrapper outside/Esc dismissal.

## Guard

Added new script to scan `apps/web/src`, Desktop renderer and other packages. Appears except `ui-react`
`@radix-ui/` import fails.
