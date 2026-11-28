# Ling UI 2.0 Documentation

Status: current design source of truth
Updated: 2026-10-28 (theme and new-module adaptation rules)

## Current Boundary

The reachable Web UI2 main migration is closed. The following work remains independently
open for development or native acceptance:

- Work Board product reopening;
- Startup and Diagnostics reopening;
- Workspace Tools embedded mode;
- native publication and persistence for official scene themes and custom media backgrounds;
- packaged macOS/Windows, Computer Use PiP, and signed-release acceptance;
- Council runtime, MCP, and other advanced capabilities explicitly marked as pending in
  product contracts.

Web verified does not mean Desktop release-ready. Native status is determined only by the
[Desktop release checklist](release/01-Desktop跨平台发布验收清单.md).

## Reading Order

1. [UI2 Product Contract](00-UI2.0整体升级方案.md)
2. [UI2 Acceptance Specification](03-UI2.0验收总规范.md)
3. [Visual Language](foundations/01-视觉语言与设计原则.md)
4. [Design Tokens And Themes](foundations/02-Design-Tokens与主题.md)
5. [Shared UI Architecture](architecture/01-ui-react共享包架构.md)
6. [Shared Component, Theme, And New-Module Adaptation Contract](../component-theme-presentation.md)
7. The contract for the current page or module. Every new module must specify shared
   component reuse, appearance parameters, background-surface policy, and theme acceptance.

## Contracts

- Foundations cover visual language, tokens, layout, accessibility, cross-surface rules,
  internationalization, and iconography.
- Architecture covers shared packages, Radix boundaries, CSS ownership, Web/Desktop
  adapters, and theme runtime behavior.
- Components cover base forms, overlays and feedback, navigation and data display,
  conversations, theme controls, and compact Desktop windows.
- Modules cover AppShell, conversations, teammates, Council, models, plugins, run
  approvals, media, Desktop, and Settings.
- Themes start at the [theme system index](themes/README.md).
- Migration notes live in [Legacy compatibility and unfinished work](migration/README.md)
  and are not a new feature board.

## Documentation Policy

- Design documents record long-lived product semantics, architecture ownership, high-risk
  boundaries, and acceptance rules.
- TypeScript types, unit tests, and examples own component-level API details.
- Keep an implementation plan only while work remains unfinished. After completion, move
  durable constraints into the owning contract and delete the plan.
- Keep screenshots, hashes, test counts, and per-run closeout notes in CI or Release
  artifacts instead of the default branch.
- Review security, permissions, approvals, migrations, recovery, API, signing, and release
  contracts separately before deleting them.
