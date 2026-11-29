# Plugin Manager

## Product Boundary

Plugin Manager is an independent product page and does not belong to Settings. It manages existing plugin list, install/create, check, enable/
disable, runtime preview, uninstall and bundled Computer Use Driver status without changing daemon plugin authority,
Signature, integrity, security checks or provider state machine.

Chrome is a built-in plug-in that always appears. The default layer only shows whether it is enabled, whether the extension needs to be installed, whether it is waiting for Chrome and whether it is available;
Extension ID, pairing transport, credential digest and logical MCP information go into technical details. Chrome installation is always an explicit user action owned by the browser,
Plugin Manager does not install or enable extensions silently.

## Page And List

- The page uses a compact header, search/filter, and internal scrolling table, without displaying stat cards or long descriptions.
- The search only matches names and descriptions, not raw plugin IDs, cache paths or hashes.
- Each line shows the name, source, unique primary state, and action. Normally ready does not stack multiple labels in package/health/runtime.
- refresh retains the existing list and marks it as stale; it filters changes without sending a request, and does not force close the current details.
- Raw blocker, checksum, package hash, provider/tool/schema details enter the folding technical details.

### P0 Layout Refinement(2026-11-17)

- The main text of the plug-in table does not reserve a fixed scroll bar slot when there is no scrolling. When the list is empty, the content on the right side fills the available width;
- When the list actually overflows, the native scrolling container will still be responsible for scrolling, without changing the semantics of table columns and operation areas;
- The partner/setting operation area at the bottom of the page no longer draws an additional horizontal border, and the grouping relationship is expressed by spacing and existing container levels.

## Actions

- Add/Create, check, enable/disable, install and uninstall each have scoped busy/error.
- bundled plugin does not automatically connect; "activation has been requested but has not yet taken effect" must be distinguished from ready.
- uninstall uses a shared Dialog, explicitly affecting and retaining content; failure retains the object and Dialog.
- Runtime Preview only displays real capabilities, policies, and blockers, and does not fake executable status.

## Computer Use Driver

- macOS displays the actual installation, path, permissions, and recheck status; Windows displays a single unit of provider, tool/schema, and platform readiness
  Product status.
- Normal states do not leak raw health; exceptions provide a major repair action and collapse diagnostics.
- Do not mark release-ready until proof of real Windows interactive session, DPI, high contrast, signature, and packaged is complete.
- Fix UI without changing CUA authority tuple, lease, feature gate, MCP fence or signature verification.

## Architecture

- `features/plugins` owns the page, controller, view model and focused CSS; AppShell is only responsible for mount/navigation.
- The Web adapter is called through the existing daemon client and does not create a Settings facade or a second plugin store.
- Error attributed by `pluginId + action + owner + requestId`; restoration of single global `errorMessage` is prohibited.

## Acceptance

Cover loading/empty/no-result/stale, create validation, check failure, start and stop, uninstall, bundled CUA repair, late
Responsive, Keyboard, Light/Dark, `1440x960`, `1280x800`, and standalone packaged Desktop access.
