# Ling Stack Agent Instructions

## Product Changes

- Deliver the requested workflow end to end unless the request explicitly calls
  for a demo or proof of concept. Preserve working workflows during migrations.
- Follow the [architecture](docs/architecture.md). Core owns durable domain state
  and transitions. The daemon coordinates execution and exposes the local API.
  Web renders the shared UI and Desktop hosts it. Both must use daemon contracts
  for provider calls, tool execution, and workspace persistence.
- Keep [phone-to-PC session sync](docs/design/integrations/mobile-remote-access.md)
  independent of the network transport. Keep the local daemon private. On reconnect,
  paired phones must reauthenticate through the Remote Gateway and reconcile with
  the PC's durable session history without duplicating messages or commands.
- Follow the [UI guidelines](CONTRIBUTING.md#ui-components-modules-and-themes).
  Reuse shared components and keep Chinese and English copy aligned. Check affected
  states and theme switching across all built-in themes. Include screenshots.
- Keep documentation in sync with behavior. For substantial product or architecture
  changes, update the design and plan [before coding](CONTRIBUTING.md#before-you-start).
  When delivery status changes materially, update the
  [implementation status index](docs/design/governance/implementation-status.md)
  in the same PR.

## Testing

Follow the [Testing Policy](CONTRIBUTING.md#testing-policy) for all new or changed tests.

- Prefer TypeScript for new JavaScript/TypeScript-module tests and test helpers.
  Ensure the owning runner discovers them and the package's validation commands and
  relevant CI gates type-check them. File renames or runtime transpilation alone are
  insufficient. Document concrete runtime or compatibility exceptions for JavaScript.
- Migrate existing `.mjs` tests incrementally when maintaining their owning module;
  preserve coverage and test discovery, and avoid unrelated bulk conversions.
- Prefer behavior and boundary assertions over implementation-text matching. Preserve
  independently valuable security, architecture, and other declared contract checks.
- Require evidence before consolidating or removing tests. Never delete tests to
  reduce the JavaScript share or rewrite production code in Rust for that purpose.

## Validation

Run the narrowest relevant tests and the owning package's typecheck for test changes.
For documentation-only changes, use the checks in
[Contributing: Validation](CONTRIBUTING.md#validation). Report checks actually run and
any platform or runtime acceptance that remains unverified.

Report implementation, automated checks, real-device or cross-network tests,
installer acceptance, and publication separately when relevant. Identify the
platform and signing tier for [Desktop releases](docs/release/desktop.md).
Unsigned or ad-hoc builds cannot establish production acceptance.

For new Node.js or TypeScript workspace modules, follow the
[workspace CI contract](docs/maintenance/ci.md#adding-a-module-to-ci). Declare workspace
dependencies in the consuming manifest and keep CI entrypoints aligned with
test discovery and type checking.

## Pull Request CI

Before opening or reviewing a pull request, check CI against the entire diff from
its target branch. Confirm that the validation covers the changed packages,
affected consumers, and required platforms. Investigate `full` runs for unrelated
jobs and retain full regression when the impact is broad or uncertain.

Record the scope decision and evidence in the PR. Preserve required checks and
applicable dependency, security, native, and release validation when narrowing
scope. Follow the [PR CI review procedure](docs/maintenance/ci.md#pr-ci-scope-review).
