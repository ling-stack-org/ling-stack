# Settings UI 2.0 Contract

Status: active UI2 product contract
Owner: Settings shell and feature owners
Last verified: 2026-11-23 (three Settings design plans added; existing UI state remains separately verified)
Code anchors: `apps/web/src/features/settings/`, `apps/web/src/styles/settings-skill-library/`
Test anchors: `apps/web/e2e/ui2-settings-shell.spec.ts`, `apps/web/e2e/settings.spec.ts`

## Shell

Settings is a full-screen management boundary that hides the main Sidebar and retains its own navigation, return, title, and unique content scrolling owner. The page only displays
Information that the user can change or must process; normal health status, repeated titles, refresh buttons, and explanatory small gray text are deleted by default.

- The form header/footer is fixed, and the body scrolls internally after exceeding the limit; the page itself does not produce horizontal scrolling.
- Light/Dark use the same information hierarchy. Dark uses layered dark gray and does not add large areas of pure black patches to panels, tables or input areas.
- Failure is close to the initiating object, and success is briefly prompted; raw ID, path, checksum and provider metadata are only collapsed when they have diagnostic value.

## Current Sections

### Default permissions

Set the default policy for the workspace and do not pretend to have editable permissions for current teammates. The normal state does not repeatedly provide the "Open default permission settings" jump;
Action occurs only when permissions are restricted and processing is required. Security, approval, and full access semantics are governed by permission contracts and daemon enforcement.

### Personalization and interface

Keep only truly editable governance drop-downs, themes, languages, and interface preferences. Removed read-only "Advanced Governance", source/storage paths, refresh button and
Monolithic mode description; security descriptions for release candidates and bindings that still require manual review can be left with one sentence.

The theme area only displays official built-in themes, and scene themes provide complete atmosphere thumbnails. The Theme Studio/Quick Theme generation portal has been disabled; custom backgrounds can be uploaded through a separate background area to upload local images or MP4/WebM and are not part of the Theme Pack.

Interface preferences currently take the form of separate cards: Appearance, Background, Available Desktop Preferences, and Languages share a unique layout definition of `settings-interface-preferences.css`. The padding around the card is `--ling-space-8` (24px), the card spacing is `--ling-space-6` (16px), and each card retains its full border. The theme only changes the material, color and approved component parameters, but cannot change the above layout. The zero spacing of consecutive partitions, the internal compensation of adjacent blocks, and the rules of deleting the bottom edge of the last area are obsolete and must be deleted at the original definition. Post-theme overrides cannot be used to retain two sets of implementations.

Background save/restore default success is displayed by the only global Toast, use stable scope to deduplicate and inherit the default 3-second life cycle of the shared success notification (paused according to shared component rules when hovering/focusing); do not save the success Boolean status, resident success copy, or add an independent feedback timer in the background editor. The media source, processing/draft status, and errors that need to be handled are retained on the page; failure cannot be falsely reported as success. Historical import theme data remains stored, but may not reappear in the selector or restore import/admin portal.

### Outside work and MCP

External Work and MCP only display configured capabilities, connection status, and necessary fixes. Do not create empty when there is no MCP Server, authorization or exception
Teammate page; server ID, transport, raw health and tool schema are collapsed by default. Start, stop, check, authorize and delete their own
scoped busy/error.

### Skill library

- The partition is "My Skills/AI Evolution/Built-in Skills", and the source ownership is determined by the skill contract.
- The list displays skills, instructions, bindings, and necessary actions by default; source, ID, checksum, and path entry details.
- No concept of stages; normal skills do not display health labels. Archived skills do not appear in the list of available skills for teammates.
- My skills and AI generated skills are editable by source boundary; built-in, gstack, workspace are read-only.
- The three partitions use the natural content height and unified `max-height`. After overflow, a transparent orbital floating scroll bar is displayed, and the permanent gutter is not retained.

### Archived

Displayed by categories of real recoverable objects. Restore/Delete uses server-side capabilities and shared confirmation Dialog; types without corresponding capabilities are not displayed.
action. If the refresh fails, the existing list will be retained and marked as stale.

### Work tree, device storage and browser

The workspace switching of the work tree page uses the globally selected workspace: selected from the local registered directory, or added through the system directory selector.
Protect unsaved work-tree settings before switching; work-tree, browser, and other workspace-level pages re-read the selected directory after switching.
Missing directories are not selectable and the last selection will be re-verified at startup. For specific permission boundaries and acceptance, see
[Managed Worktree Lifecycle](../../../../platform/managed-worktree-lifecycle.md#app-wide-workspace-selection).

- The work tree inherits existing workspace policies and recovery semantics, including compact row layout, workspace scope, draft saving, and managed list buttons. Implement it according to the [Worktree Contract](../../../../platform/managed-worktree-lifecycle.md#worktree-settings-and-management).
- Device storage is Desktop-specific native file size inventory; only verified Ling data roots are counted when the scan is incomplete
The guess total is not shown. Navigate to the respective management page for classification operations. For details, see
 [Device Storage Implementation Plan](../../../../platform/plans/device-storage-settings-implementation-plan.md).
- Browser settings only manage the Ling built-in browser. Workspace-level native management of default and per-site rules and independent settings pages follow [Browser M6](../../../plans/desktop-browser-implementation-plan.md#m6-independent-browser-settings-page-source-code-implementation).
External Chrome plug-ins retain separate entrances.

## Intentionally Hidden Or Pending

- Startup & Diagnostics is currently hidden from the main Settings navigation until the [implementation plan](08-startup-and-diagnostics-implementation-plan.md) is productized.
- The Workspace Tools embedded state is not yet complete; follow the [implementation plan](09-workspace-tools-embedded-mode-implementation-plan.md) without restoring the old iframe/redirect experience.
- The former Desktop Theme Pack native-storage plan has been discontinued. The current theme uses only official built-in themes, and the user-background button is validated by the [official scene-theme and custom-media-background acceptance matrix](../../../../platform/plans/full-window-theme-background-acceptance-matrix.md).
- The work board and Inbox are not Settings published entries and are not available through Settings copywriting.

## Acceptance

Settings return covers navigation recovery, dirty draft, save conflicts, Dialog/Drawer, internal scrolling, empty state, long list, Chinese/English,
Light/Dark, `1440x960`, `1280x800`, keyboard, Esc, focus restoration, and console/pageerror.
