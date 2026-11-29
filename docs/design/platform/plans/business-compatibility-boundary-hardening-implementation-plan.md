# Business data and API historical compatibility boundary reinforcement implementation plan

This article implements `business-compatibility-boundary-hardening.md`, based on the latest `origin/main`, isolated from the topic branch.

## Branch and commit boundaries

- Branch: `gansx/business-compatibility-hardening`
- Baseline: `origin/main` at `c128146c5cf874fa4717dbb23b5743c31be27e27` on 2026-10-29
- Target: Standalone PR merged into `main`
- Allowed scope: Core runner identity/read projections, SQLite mutable migration, daemon parser/continuation boundaries, compatibility regression testing and this plan document
- Prohibited scope: theme images, theme CSS/token, theme design documents, user databases and local service configurations

## WP0: baseline and source audit

Log Node/pnpm, migration headers, existing compatibility tests, and scan production callers for `permissionMode`, `permissionPreset`, `pi-coding-agent`, `prompt_legacy`, and `apps/web/src/types.ts`. The audit output only saves file/line numbers and fixture shapes, not keys, user paths, or media bodies.

Exit conditions: Confirm that no topic files enter the branch diff; clarify whether each old field belongs to the v1 decoder, historical mapper or new write of the error.

## WP1: Single runner identity and read projection

Added `packages/core/src/runner-ids.ts` to access Core export, daemon runner registry and all public parsers. Core's run/runtime/control-plane/continuation/harness/user-input mapper uniformly returns canonical projections to historical JSON. The projection only changes the identity field, and the user prompt, log and unknown runner keep their original values.

Test: old alias are normalized at run/task/teammate/automation/channel/readiness boundaries; stored bytes/fingerprint of historical snapshots/events/context are unchanged but API projection is `pi`; `pi-coding-agent` in user text is not replaced.

## WP2: Migration Security

Restrict runner migration responsibilities to mutable scalar binding. Immutable JSON is not rewritten by migration. Migrations still run in a single transaction, repeated starts are no-op, and update or marker failures are rolled back.

Test: Old scalar rows are normalized; snapshot/context JSON original text remains unchanged; malformed JSON is no longer the cause of migration failure; scalar update fails midway and does not generate partial writes.

## WP3: continuations and permission boundaries

The stored/projected double value is retained in the user-input preparation/wait read path and verified with stored fingerprint; v2 permission old field denial and v1 historical read regression remain unchanged. Check that daemon new entries only produce canonical runner/permission/media shapes.

Test: historical continuation recovery, replay and fingerprint verification; v2 legacy write returns stable `legacy_permission_fields_removed`; legacy media create is rejected, historical evidence is still readable.

## WP4: Web/API caller closing

Migrate only real daemon DTO callers to contracts/api-client; retain Web-only form state and old response projection. A source audit must demonstrate that the new request builder does not send v2 legacy permission fields.

Exit conditions: API adapter, contracts, Core, Daemon, Web typecheck/build and related E2E are all green.

## WP5: Federated Verification and PR

Serial execution of Core build/test, Daemon typecheck/test, contracts/api-client test, Web typecheck/build, E2E compatible, `git diff --check` and theme file audit. Push branch, create PR, wait for all CI; merge only after CI and review pass.

## Definitely not to do it

- Do not delete historical SQLite migrations, legacy read permissions, legacy media decoder, Web response projection, or topic store migrations.
- Do not rewrite the real database, do not modify topic resources, and do not mix topic branch content into business PRs.
- Don't remove the compatibility layer without evidence of API version releases, old client exits, and historical archiving.
