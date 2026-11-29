# AppShell, Sidebar and Global Navigation

## Ownership

AppShell only has global layout, View switching, cross-page Provider, connection status, Desktop chrome and overlay
mount. Feature owns requests, business status, Dialog content and errors. Main page JSX must not be appended to AppShell.

```text
LingUiProvider
  AppShell
    Sidebar
    ActiveView
    Optional Inspector/Right Dock
    Global overlay root
```

Settings Hides the main Sidebar when activated. View switching must not remount AppShell, nor clear the current selection, scroll position,
Composer draft, run state, or theme.

## Sidebar

- Sidebar is an object navigation, not a status wall; the expanded width of the supported Desktop shell is fixed at `292px`, and switches to
  Standalone `48px` compact rail. Compact rail is a real navigation surface, not a compressed state with transparent blank space or expanded Sidebar.
- The expanded state displays the currently released main tools, channels, AI teammates, and recent conversations; Inbox and Work Board will be displayed before the product is reopened.
  Does not enter visible navigation, keyboard order, or assistive technology trees.
- After the Sidebar is collapsed, it is still restored by the only navigation switch in the shared top bar; the expanded object list, title and section menu exit
  Accessible tree and pointer hit area, compact rail only retains new conversations, existing master tools, channels, teammates, recent conversations and settings
  Icon entrance. It must not render expanded text, nor must it render sidebar switches repeatedly.
- Object row clicks only navigate; the three-dot menu does not trigger row clicks. Running, pending approval, failed, and unread only display the highest priority status.
  idle does not display the green health label.
- Expanded object titles use full line width by default. Hidden operations and non-approval status controls use the right overlay and must not remain blank permanently.
  Grid columns; controls are displayed with a partial background and fade to protect readability and do not cover title text. The pending approval status shows green "Waiting for Approval"
  The text label will occupy a separate column during display, and the title will use the remaining space to avoid overlap between the two.
- The recent conversation row displays only one line of conversation title, and does not repeat the "Conversation" type subtitle or meta-information expressed by other sections. Row height maintained
  `32px`, the icon and the title share the same vertical center line; removing the subtitle shall not change the horizontal starting point of the title.
- Overflow titles do not use hard ellipses. By default, it fades out naturally on the right edge, and moves smoothly to the end and stops when the mouse is hovering or the keyboard is focused.
  Reset after leaving or losing focus. The movement animation is not played under `prefers-reduced-motion`.
- Channels, teammate private chats, and normal conversations share the same non-interactive full preview, which displays the complete name and recent activity time without duplication.
  Displays the object types that the Sidebar section has described. When the effective execution workspace of the object itself can be resolved to a Git repository, the repository is attached
  Directory name and current branch; this directory must be distinct from the shared global workspace. The channel is authoritative with the current workspace binding, followed by
  Only use the independent latest Run or explicit bound path; private chat and ordinary conversations only use the independent latest Run. History Run is located on the share
  Today's branch in that directory must not be used to pretend to be a session-level Git context when working in a workspace. When Git is missing, simply omit it, do not write it to death or display the absolute value.
  Path, "unconfigured" placeholder is not rendered;
  The query is deduplicated based on the working directory and does not initiate a single line request for Tooltip.
  The preview width uses the stable upper limit of the available space in the window, and no horizontal or vertical scroll bars are allowed; when a single line of text exceeds the limit, the same width is used as the conversation title.
  Right fade and hover scroll-to-end behavior instead of expanding the Tooltip or introducing internal scrolling.
  Three-dot menus and status controls maintain existing size, keyboard order, and navigation isolation.
- Sidebars are stable shadows that persist across the main View. New session, existing session, channel, teammate private chat, media production, Plugin
  When switching between Manager and Automation, only selection changes are allowed; no remounting Sidebar, replacing partitions, resetting scrolling or focus is allowed.
  Nor may the target page's detail request, module loading, or operation busy be projected into Sidebar Loading.
- The number and status slots in partition headers remain stable. Navigation, detail reading and background refresh must not temporarily replace the quantity with the Spinner.
  compact rail must also not present a loading flag for these requests.
- The object list takes up the remaining height and scrolls internally. Skeleton is only allowed to be used for the first time in the current workspace, without any authoritative list of cached objects.
  Load; refresh after existing data retains the original list and quantity, and updates atomically after the response is completed. Disconnection retains existing data and marks it as stale.
- Archiving is a low-frequency menu action, and permanent deletion only appears on management pages that have this capability.
- Settings continues to use the full-screen Settings shell and hides the main Sidebar; entering and returning must complete the shell switch directly and must not go through
  Blank, default shell, or Loading intermediate frame.
- macOS, Windows, and Web Desktop share a true `48px` full-width titlebar layout row. Expand and collapse navigation
  The button is always held by that row; switching the sidebar must not change the button size, focus, or interactive ownership.
- macOS tooltray avoids `76px` traffic-light exclusion, buttons remain `32x32`, `x=84px`, `y=8px` and
  `no-drag`. The starting point of the native traffic light is `x=12px, y=17px`; the traffic light, Sidebar button, current title and right operation
  The visual center is unified to `y=24px`. The Web switch is located at the left end of the top row; the Windows switch and the self-drawn window button belong to the same row.
- The current page Header enters the same row by sharing the titlebar surface slot; Sidebar, workspace body and inspector
  Start below the line. Any platform shall not retain duplicate headers, blank placeholder rows, or absolutely positioned floating buttons within the page.
- The titlebar of channel settings, channel environment and teammate private chat settings only displays one line of page title, and does not repeatedly display the channel name or text already expressed in the text.
  Teammate name. Page titles, icons, and operations use the `y=24px` centerline uniformly; no two-line height or top offset should be retained after deleting the subtitle.
- The left segment of titlebar and sidebar in expanded state use the same `background.sidebar`; compact rail continues to be used in collapsed state
  `background.sidebar`, workspace starts from `x=48px`. Ling only displays available actions, and does not copy Codex Back, Forward, etc. that have no real status.
  Search, Notification, or menu controls.

## Global State And Overlay

- The daemon retains the current page and data when disconnected, and displays persistent feedback, reconnection actions, and folding technical details.
- There is only one Tooltip Provider, Toast viewport and application overlay root globally.
- Dialog/Drawer, Menu/Popover, Toast, Tooltip use shared hierarchy; Feature does not create global `activeOverlay` or
  Private high z-index.
- Security confirmations such as full access generate evidence of real permissions; the UI does not alter security policies, approvals, or operational state machines.
- Desktop drag/no-drag, safe area, DPI and titlebar are handled by focused Desktop boundary, not Feature
  selector list control.

## Layout And Acceptance

- `1440x960`, `1280x800` and supported Desktop minimum windows without document horizontal scrolling.
- Sidebar object rows must not leave blank columns due to hidden tools; long title floating scrolling must not create Sidebar horizontal scrolling.
- grid/flex children use `min-width: 0`; Canvas, tables, lists, and Dock each have explicit scrolling boundaries.
- resize does not reset the View, selection, Drawer, focus, or ThemeSelection.
- The page unavailable state must retain an explicit recovery action; the normal state does not stack tags in the Header.
- All Desktop platforms When expanding/collapsing the Sidebar, the titlebar must maintain `0,0` starting, full width, and `48px` height; expanded
  Sidebar is `292px`, collapsed is `48px`, and the top edge of the text must be equal to the bottom edge of the titlebar. Native and renderer controls share
  `y=24px` Centerline; button size, keyboard order, draggable area, compact rail hit area, and no lateral scrolling must be verified by geometric regression.
