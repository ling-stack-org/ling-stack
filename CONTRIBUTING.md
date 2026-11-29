# Contributing to Ling Stack

Thank you for helping improve Ling Stack. Contributions are welcome across product
design, documentation, TypeScript packages, the Web UI, the Electron desktop shell,
provider adapters, tests, and developer tooling.

Ling Stack is still an alpha. Correctness, explicit authority, local data safety, and
honest product status matter more than adding surface area quickly.

## Before You Start

- Read the [README](README.md), [architecture](docs/architecture.md), and
  [implementation status](docs/design/governance/implementation-status.md).
- Search existing issues and pull requests before opening duplicate work.
- Open an issue before a large feature, public API change, storage migration, security
  boundary change, or new external integration.
- For substantial Ling product or architecture work, update the durable design contract
  and implementation plan under `docs/design/` before coding.
- Do not treat old phase numbers, deleted implementation diaries, or screenshots as the
  current source of truth.

Small fixes, tests, documentation corrections, and focused accessibility improvements do
not need a new design document.

## Development Setup

Requirements:

- Git and Node.js 22.22.1 or newer
- Corepack with pnpm 10
- Rust 1.89 or newer and Cargo, installed with [rustup](https://rustup.rs/), for the
  daemon's native image sanitizer; CI uses Rust 1.97.1

```bash
git clone https://github.com/ling-stack-org/ling-stack.git
cd ling-stack
corepack enable
corepack pnpm install --frozen-lockfile
corepack pnpm --workspace-concurrency=1 --filter '@ling-stack/cli...' -r build
```

Start the daemon and Web UI in separate terminals:

```bash
corepack pnpm ling daemon start --foreground
corepack pnpm ling ui --foreground --open
```

This builds the CLI, daemon, Web app, and their workspace dependencies. Run both
startup commands from the repository root, each in its own terminal. Follow
[Getting started](docs/getting-started.md) for model setup and a first conversation,
and [Troubleshooting](docs/troubleshooting.md) for setup errors. Run `ling doctor`
after configuring and checking a chat model; an unconfigured workspace reports a
provider failure.

Desktop development has additional platform requirements: Xcode Command Line Tools
with Swift and `codesign` on macOS, or the .NET 8 SDK on Windows, plus the Electron
platform binary. See [Desktop development](README.md#desktop-development).

## Branches And Pull Requests

- Create a topic branch from the latest `main`.
- Use a descriptive branch name such as `feat/provider-health` or
  `fix/channel-scroll`.
- Do not force-push or commit directly to `main`.
- Keep unrelated changes out of the same pull request.
- Use short, imperative commit subjects. Conventional prefixes such as `feat:`, `fix:`,
  `docs:`, and `test:` are welcome but not required.
- Rebase or merge the latest `main` before requesting final review when the branch has
  drifted materially.

Every pull request must explain:

- the problem and user-visible outcome;
- the modules and boundaries changed;
- validation commands and manual checks performed;
- security, permission, storage, migration, and compatibility impact;
- known limitations or deliberately deferred work;
- screenshots for visible UI changes.

Draft pull requests are welcome for early alignment. A pull request is ready for review
only when its description is complete and its claimed validation has actually run.

## Engineering Guidelines

- Follow existing module boundaries and local patterns before introducing abstractions.
- Keep UI, state, domain logic, API/client code, types, and tests in focused modules.
- Avoid adding major behavior to production files over 800 lines; extract focused
  components, hooks, services, helpers, or types first.
- Do not bypass daemon contracts from Web or Desktop code to call providers, tools, or
  persistence directly.
- Use structured parsers and typed contracts for structured data.
- Keep user-facing copy outcome-oriented; raw IDs, hashes, routes, and provider payloads
  belong in technical details or logs.
- Preserve Chinese and English product coverage together.
- Do not weaken, skip, or delete tests merely to make a contribution pass.

### UI Components, Modules And Themes

- Read the [Design System](docs/design/clients/ling-design-system.md) and
  [Shared Component Theme Contract](docs/design/clients/component-theme-presentation.md)
  before adding UI. A new module's design must include its shared components,
  appearance tokens/defaults, background surface policy and acceptance states.
- Reuse shared primitives. New shared components provide semantic appearance
  parameters and usable defaults; themes override parameters, while feature CSS
  owns layout. Do not branch on a theme ID or overwrite shared component paint.
- Check all built-in themes for readability and layout, then exercise the affected
  states and theme switching. Include current screenshots; distinguish token
  integration, behavior verification and visual approval.

## Testing Policy

### TypeScript By Default

- For JavaScript/TypeScript modules, write new tests and test helpers in TypeScript by
  default, using `.test.ts` or the owning suite's `.spec.ts` convention. Use `.tsx`
  when a test needs JSX. Native-language tests should use their own ecosystem's tools.
- New or migrated TypeScript tests must be discovered by the owning test runner and
  included in its type-checking configuration. Wire any separate test typecheck into
  the package's validation commands and relevant CI gates. Renaming a file, transpiling
  it, or stripping types at runtime does not establish that it was type-checked.
- When a package currently runs only `.mjs` tests, add the minimal package-local
  TypeScript execution and typecheck support with its first TypeScript test, preserving
  existing coverage and test entrypoints. Keep the existing runner where practical;
  a repository-wide framework replacement is not required.
- JavaScript exceptions need a concrete runtime, host, or compatibility constraint,
  explained in the pull request or a short adjacent comment. An existing `.mjs`-only
  test glob alone is not a reason to keep adding JavaScript tests.

### Incremental Migration

- Existing `.mjs` tests remain valid. Prefer migrating touched tests as their owning
  module is maintained, with execution and type checking verified together.
- Keep migrations scoped to the module and behavior being changed. Do not perform
  unrelated mass renames, lose test discovery, or reduce coverage during migration.

### Migration Pull Request Boundaries

- Land changes to shared CI and repository dependency-security entrypoints in a
  separate pull request after full CI passes, before opening the package migration.
- Keep each package migration limited to package tests, test/typecheck configuration,
  and related documentation. Keep shared CI, lockfile, workspace, and dependency
  security changes in their own pull requests.
- Keep registered dependency-security test basenames during migration. Each entry
  must resolve to exactly one `.mjs` or `.ts` file.

### Behavior And Independent Contracts

- Prefer tests that exercise observable behavior, invariants, and public boundaries.
  A source keyword or call-name match alone does not prove runtime behavior or call
  order. Prioritize improving these assertions when maintaining the owning module.
- Keep source-inspection tests when they independently guard a declared security,
  architecture, protocol, package, release, or generated-output contract. Make the
  protected contract clear; static evidence does not replace required runtime or
  platform acceptance.
- Consolidate or remove tests only with evidence that they are redundant, obsolete,
  or ineffective. Explain what each removed test protected, why its removal is safe,
  and which retained coverage and focused validation support that conclusion.
- Do not optimize test counts or language percentages by deleting tests. A preference
  for TypeScript tests is not a reason to rewrite production modules in Rust.

## Validation

See [CI maintenance](docs/maintenance/ci.md) for the current workflow, test
execution and dependency-patch maintenance guides.

For documentation-only changes:

```bash
corepack pnpm check:docs
corepack pnpm check:licenses
corepack pnpm check:public
git diff --check
```

For code changes, run the narrowest focused tests first, then the relevant repository
checks:

```bash
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
```

These repository-wide commands include Desktop checks, and `test` also includes
Mobile checks. They require the relevant platform toolchain and test fixtures;
use package filters for a scoped change and state which checks ran. The default
Web setup above does not establish that all native or browser test fixtures are
available. CI selects and builds the affected package graph separately.

See the [CI maintenance guide](docs/maintenance/ci.md) for PR scope, Draft and
complete quality gates, scheduled validation, CodeQL scanning, and rerun policy,
and the [CI test execution reference](scripts/ci/README.md) for test execution
details.

Web changes should also run:

```bash
corepack pnpm --filter @ling-stack/web lint
corepack pnpm --filter @ling-stack/web check:i18n
```

Visible Web or Desktop changes require real interaction checks at supported desktop
viewports. Include screenshots when they help reviewers verify layout, dark mode,
loading, empty, error, focus, and overflow states.

Platform-specific Desktop, Computer Use, signing, packaging, and native-provider gates
must run on their documented target environment. A generic build or Linux CI pass does
not replace macOS, Windows, signing, accessibility, or clean-machine evidence.

## Security And Local Data

- Never commit API keys, tokens, credentials, `.env` files, local SQLite databases,
  session logs, generated artifacts, or `WORKFLOW.md` with machine-specific references.
- Keep the daemon bound to loopback unless a separately reviewed authenticated remote
  boundary is in scope.
- Do not broaden permissions, approval bypasses, external mutations, filesystem scope,
  or secret handling as an incidental part of another change.
- Use [SECURITY.md](SECURITY.md) for vulnerability reports. Do not disclose sensitive
  findings in public issues or pull requests.

## README Translations

The English [README](README.md) is the content baseline. Translations live at the
repository root as `README.<locale>.md`, using the client's BCP 47 locale tags, such
as `README.ja-JP.md` and `README.pt-BR.md`. README coverage is separate from the
client's interface language coverage; not every supported locale has a README.

- Translate the overview, source setup, support limits, data and permission guidance,
  and contribution information. Do not publish an English placeholder as a translation.
- Preserve shell commands, package names, model identifiers, URLs, and relative asset
  paths. Keep Alpha status, provider charges, and security boundaries accurate.
- When changing shared instructions or product scope, update the corresponding passages
  in existing translations. Natural wording may differ, but factual guidance must agree.
- Keep the same language navigation in every README. Use each language's own name and
  a relative link; add a link only when the translated file exists.
- Reuse the real workspace screenshot and identify its interface language. A translated
  README does not imply that linked guides or screenshots are translated.
- Native-speaker corrections are welcome. AI-assisted translations still require
  review; do not claim native-speaker approval or complete language QA without evidence.

Run the documentation-only validation commands above after changing translations.

## Documentation Language And Lifecycle

The [documentation portal](docs/README.md), design index, implementation status index,
release policy, governance pages, canonical contracts, and retained historical records use
English for authored prose, headings, tables, navigation, and link labels.

- Translate all authored documentation text when adding or revising a document. Preserve
 fenced code, commands, paths, identifiers, hashes, structured fixture values, captured
  logs, and user quotations only when their original bytes are required for fidelity; add an
  English explanation or gloss next to any retained literal.
- Use [Documentation Records](docs/maintenance/documentation-records.md) to find dated
  checkpoints and reviews. Add a new dated record only when it preserves an unresolved
  safety, recovery, implementation, or release boundary.
- Put ephemeral screenshots, raw logs, hashes, and test-by-test output in CI or Release
  artifacts. Consolidate durable rules into the owning contract when a gate closes.
- Give every new long-lived document a status, owner, last verified date, document type,
  canonical replacement when superseded, and code or test anchors.

Read [Documentation Records](docs/maintenance/documentation-records.md) before creating a
new date-based document so the tree remains navigable.

## AI-Assisted Contributions

AI-assisted contributions are welcome. The human contributor remains responsible for
understanding the change, reviewing generated code, protecting private data, running the
claimed validation, and responding to review. Do not submit unreviewed model output or
private conversation transcripts.

## Community

Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md). Usage and setup
questions follow [SUPPORT.md](SUPPORT.md).

By contributing, you agree that your contribution is licensed under the repository's
[MIT License](LICENSE).
