# UI2 migration and legacy compatibility

Status: active compatibility contract
Owner: UI platform maintainers
Last verified: 2026-10-23
Code anchors: `packages/ui-react/src/`, `apps/web/src/shared/ui/`, `apps/web/src/styles/`
Test anchors: `packages/ui-react/test/package-boundary.test.ts`, `apps/web/e2e/ui2-components-zero-ref-prune.spec.ts`

## Current State

Currently reachable Web UI2 master migration is closed. This directory will no longer save the file-by-file replacement table, screenshot ledger, completion percentage, selector quantity,
Test count or phase flow; this history is retained by Git and new evidence enters CI or Release artifacts.

## Remaining Work

Only retain the following matters that have not been completed or require independent release and acceptance:

- Work Board product development;
- Startup and Diagnostics reopen;
- Workspace Tools embedded state;
- Native persistence and release of official scene themes and custom media backgrounds;
- Desktop main window, Computer Use PiP and packaged macOS/Windows acceptance;
- Council runtime, MCP, or other real capabilities where each product contract is clearly marked as pending.

These matters are determined by the corresponding module implementation plan and
[Desktop cross-platform release checklist](../release/01-desktop-cross-platform-release-acceptance-checklist.md) manages these gates; do not create a second UI 2.0 status board.

## Compatibility Rules

- Feature production uses `@ling-stack/ui-react` through the Web shared adapter and does not directly rely on primitive internal structures.
- Compatible facades can only forward API, events and test selectors and cannot have a second set of JSX, state or CSS.
- Old selectors, hardcoded colors, private icons, native confirmation boxes, and imperative overlays are removed directly without a production owner.
- Components such as `StatusBadge` that still have real product semantics are determined by specific fields and will not be mechanically deleted due to historical migration.
- Web verified does not equal packaged Desktop verified; Windows, signed, DPI, high contrast, and native recovery must be used
  This release of evidence.
- Security, permissions, approvals, provider authority, SQLite, recovery, signatures, and supply chain boundaries must not change for visual migration.

## Documentation Rule

New UI2 work prioritizes updates to base contracts, shared component contracts, or product-specific module contracts. The implementation plan only exists while the task is not completed; after it is completed
Extract long-term constraints and delete them. Migration matrices must not be recreated or run screenshots saved in the design directory.
