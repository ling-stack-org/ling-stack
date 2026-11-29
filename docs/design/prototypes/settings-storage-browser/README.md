# Ling settings page concept map

Status: static design reference; feature delivery tracked in the linked plans
Owner: Settings UI
Last verified: 2026-11-23
Canonical replacement: none; remove or update when the three Settings features are implemented
Code and test anchors: `apps/web/src/features/settings/SettingsPage.tsx`, `apps/web/e2e/ui2-settings-shell.spec.ts`

These images show Ling's target layout in its existing full-screen settings. Capacities, directories, sites, and entries are examples,
Not intended as operational acceptance or real user data.

| Concept Map | Implementation Contract |
| --- | --- |
| ![Worktree](01-worktrees.png) | [Managed Worktree Lifecycle](../../platform/managed-worktree-lifecycle.md#worktree-settings-and-management) |
| ![Device Storage](02-device-storage.png) | [Device Storage Settings](../../platform/plans/device-storage-settings-implementation-plan.md) |
| ![Browser](03-browser-permissions.png) | [Desktop Browser M6](../../clients/plans/desktop-browser-implementation-plan.md#m6-independent-browser-settings-page-source-code-implementation) |

The work tree "ready" label, capacity header, and refresh button in the layout are just visual placeholders. When implemented, the corresponding contract
Abnormal status display, file size and refresh timing shall prevail.
