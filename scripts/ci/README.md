# CI Test Execution

The existing quality check remains the required merge gate. Ready PRs run the
selected package graph. Verified documentation-only PRs run the scope job and
publish the merge check as skipped. Draft previews with code retain the common
fast lane. Promotion, `full-ci`, manual and scheduled runs use their complete
execution policy.

## Scope And Required Checks

Classification uses the entire PR diff from its merge-base, never just the last
commit. Rename detection is disabled so both old and new paths contribute.
Mixed changes union their affected packages and required lanes.

| Changed inputs | Selected product checks |
| --- | --- |
| Verified documentation-only PR, including nested READMEs and localized root READMEs | Scope only. The merge gate, common checks, telemetry and product jobs are skipped |
| Repository presentation assets in the root or under `assets/`, `images/`, `resources/`, `static/`, `output/` or `.github/assets/` | Common fast checks. Resources inside a workspace follow their owning package |
| Allowlisted Markdown-link and public-repository checks | Common fast checks only |
| Verified deletions under the root `output/` | Common fast checks only for an archive cleanup |
| Package tests and test support | Owning package; shared test-support importers are included |
| Offline assurance tooling or fixtures | Assurance and actual package-level validation importers; no unrelated product shards |
| Bundled provider model catalog | Normal Core source dependency graph and affected consumer checks |
| Package source or local build/typecheck configuration | Owning package and transitive consumers |
| Existing package manifest, with verified stable identity and unchanged complete script contents | Owner and consumers from the old/current graph, plus dependency policy |
| Verified package-local Node/TypeScript validation migration with unchanged production metadata, build scripts and hooks | Complete owner tests and typecheck plus shared test-support consumers |
| Verified workspace lockfile updates or manifests changed only in `devDependencies` | Affected workspace validation and dependency policy; runtime changes also select downstream consumers |
| Standard new Node/TypeScript package with isolated or unchanged lockfile inputs | Owner, declared consumers, build dependencies and dependency policy |
| The fixed Office/codesign source-review JSON records | Daemon build closure and macOS publication contracts; no unrelated product tests/typechecks |
| Dependency-security regression tests | Owning package plus dependency policy |
| Verified changes to `VERSION` and the root manifest's `version` field | Version consistency and applicable consumers outside Web |
| Root manifest or TypeScript/build configuration, unverified lockfile changes, workspace configuration, patches, CI workflows, unknown paths | Full regression |
| Deleted, renamed, or unverifiable package identity, or unrecognized script changes | Full regression |
| `full-ci`, manual dispatch, daily schedule | Full regression |

The classifier reads root version inputs from the PR's comparison trees. It
narrows only when `VERSION` and `package.json.version` agree in the candidate,
the version is valid, and the rest of the root manifest is identical. Missing
or mismatched values retain full scope. Desktop version inputs follow the
normal package graph and Desktop release validation.

Small catalog refreshes by the repository's catalog automation use the focused
Core catalog tests in the required typecheck job. The classifier verifies the
normalized fields, provider IDs and digest in both trees. The main-branch
generator records the exact file's SHA-256 in the name of a GitHub artifact
before publishing the PR. CI verifies the artifact's producer and checksum.
Missing proof, bulk record changes, resolver and generator edits, and mixed
source changes follow the normal consumer graph.

Package manifests are compared with the base checkout before narrowing. The
directory, name, test/typecheck entry presence and complete scripts fingerprint
must match for an ordinary manifest edit. The
[validation recognizer](package-validation-scope.mjs) also checks changes to
`test`, `test:ci`, `typecheck`, `typecheck:ci` and `typecheck:tests` when all
production fields and scripts are unchanged. It recognizes complete Node test
globs, no-emit package-local TypeScript checks, existing JavaScript syntax
checks and wrappers around those CI entries and declared dependency builds.
Browser Host retains its existing isolated Node and Rust runner.
Name filters, shell additions, no-op commands, omitted test languages and empty
discovery retain full scope. Each test entrypoint discovered by the baseline glob
must retain its directory and basename under the current glob; `.mjs`/`.ts`
extension changes are allowed. Missing baseline inventories and deleted or renamed
entrypoints retain full scope. An existing test configuration must stay intact
during the migration. Existing source checks must stay in the CI entrypoint.
An isolated `tsconfig.test.json`/`tsconfig.tests.json`
is a test input only with explicit no-emit and test-only includes and no production
script/config consumer; other package configuration remains a source input.
Mixed source changes still expand to transitive consumers.
Package-local tsconfig/build configuration selects the
owner and consumers; equivalent root configuration remains full scope. Changed
manifests propagate consumers over the union of old and current dependency edges.
Build dependencies used only by validation can be registered in
[package-validation-scope.mjs](package-validation-scope.mjs). Browser Host tests
use Daemon's compiled broker, so CI prepares its build without selecting its
test suite unless Daemon has an affected input. Web's catalog importer is an
explicit consumer because it reads Web source,
AST helpers and tsconfig without declaring a workspace dependency. The real
manifest graph also includes CLI's dependency on Web. Selecting those consumers
does not select core/daemon test shards just because a build needs their outputs.

New modules follow the [workspace CI contract](../../docs/maintenance/ci.md#adding-a-module-to-ci).
The scope job checks the new module's scripts and test inventory. A lockfile
change stays local when removing the new workspace importer blocks yields the
exact baseline lockfile.

### Lockfile Dependency Scope

CI compares the base and candidate pnpm v9 importers, package metadata and
resolved snapshots. A workspace whose resolution changes to an existing
snapshot still receives validation. Changes to runtime or optional dependencies
also select downstream workspace consumers. Changes confined to development
dependencies validate the affected workspace. Dependency policy checks still run.

Root dependency changes, including transitive changes, require full regression.
The same applies to changes in workspace structure or lockfile policy such as
overrides and patches, plus unsupported lockfile shapes or changes that cannot be
traced to an importer. The isolated new module exception above still applies.

Dependency policy runs for dependency inputs and its own regression tests, not
for every source/test edit. Typecheck and Linux unit jobs run only for nonempty
selections. Core test-only changes have eight core entries and no empty packages job;
daemon-only test changes have no Linux unit entry. A Daemon change set made only
of directly edited test entrypoints follows the platform manifest: Linux-only
edits plan only the Linux suite and Darwin-only edits plan only the Darwin suite.
Source, shared fixture, validation-import, unknown-path and full-scope changes
retain both Daemon platforms. Linux restricted-command contracts follow Linux
Daemon selection; a Darwin-only test edit doesn't select the Linux contract.
The standalone
macOS helper smoke is selected only for the explicit native sandbox/Seatbelt
surface; unknown paths and full-scope inputs still select it. The exact
`native/office-local/reviewed-packaged-source-v1.json` and
`native/sandbox/reviewed-codesign-source-v1.json` paths instead select the macOS
job's serial codesign-publication, Office-publication and Office-daemon-source
contracts. The Daemon build supplies their compiled inputs without selecting its
unit tests, typecheck or Linux contracts. `macos-native` requires that shared job
to succeed; `macos-helper` and `native-release` independently select its steps.
Native source or mixed changes retain the union of required work. Unrecognized
Office paths retain full scope; other Sandbox paths retain Daemon validation and
real helper smoke. Publication contracts check the recorded
source hashes and use explicit synthetic compiler/signature fixtures; they do
not approve new review records or establish a real signed/package acceptance.
Full regression retains real helper smoke; publication checks are selected when
the PR changes a fixed review record, including when that PR has full scope.
A source change can
select additional consumers, so daemon source may still need the CLI unit entry.

Offline assurance runs for its tooling/fixtures and source/configuration changes
to Core or the SDK producers (localization, contracts, plugin-sdk, api-client).
Product test-only changes and unrelated package changes do not select assurance.
Relative validation imports and module-relative fixture URLs are followed transitively: changes to assurance's
diagnostics module retain API Client build/typecheck/tests; its shared manifest
also retains Daemon validation through the execution-evidence parser. Its frozen
fixture selects Daemon validation as a module-relative input.
The SDK consumer still builds, packs and installs its producers independently;
an assurance-only change does not require the product build artifact. Mixed
changes retain the union of required checks, and unknown paths remain full scope.

The aggregate validates explicit assurance/build/dependency/typecheck/unit/daemon/Linux-contract/macOS-native selectors.
Selected checks must succeed; only genuinely unselected checks may be skipped.
Failure, cancellation, missing or malformed results never pass as a skip. Docs
that enter the workflow must select no product lanes, and full scope must select
all lanes. A documentation-only PR publishes the skipped merge check after
successful scope classification. The workflow uses the whole Git diff and PR
history to distinguish documentation edits from maintenance changes or mixed
changes. Manual, scheduled and `full-ci` runs use complete validation.

The scope job writes a `ci-scope-report` artifact and appends the same report to
the GitHub Step Summary. It shows the execution tier, classifier reason, changed
file count, selected packages, Daemon platforms, and every selected or skipped
lane. Before the report is published, `scope-audit.mjs` compares the normal
selector with a forced full-scope classification for the same changed paths. It
fails closed if a selected package, platform, or lane is outside that full
scope, or if a documentation scope selects product work. This is a read-only
selector audit; it does not turn the full regression into a skipped test. The
scope job also plans the selected and forced-full test suites and fails closed
if any selected suite, platform, matrix lane, or test file is absent from the
forced-full plan. The report retains both the selected-file count and the
forced-full plan for review.

Other workflows retain their existing boundaries: installer/model-cache
contracts use path filters covering their actual imports, installer assets and
dependency inputs; translation automation uses catalog paths; desktop
prereleases require manual dispatch or an explicit label; catalog syncs are
scheduled/manual; `full-ci` label handling only dispatches a complete run. This
audit does not turn a repository merge into a desktop release or deployment.
All workflow Node setup steps use the product's validated runtime floor.

The daily schedule is a full Linux/macOS regression at 03:17 UTC (11:17
Asia/Shanghai), even without new commits. Daily success-evidence deduplication
and a weekly-only macOS tier are not implemented; timing caches do not skip tests.

Selected non-build package tasks fail before execution if any requested package
or required script is missing or blank. Only build closures permit packages
without a build artifact to omit a build script; validation never silently skips
a requested package via `--if-present`.

## Test Lanes

- Core: eight Linux shards when selected without Daemon, five when both suites are
  selected, with two serial file workers per shard. These jobs are
  included in the existing `unit-tests` matrix only when core is selected.
- Other packages: one Linux matrix entry only when at least one
  such package is selected, excluding core and daemon because their complete
  discovery runs in their own entries.
- Daemon: [the platform manifest](daemon-test-platforms.json) assigns portable
  files to eight Linux shards without Core or six alongside Core, with two workers,
  and native/platform files to
  four `macos-26` shards with three workers. Full-scope runs add the separate
  native smoke as a fifth macOS job; ordinary Daemon changes use four macOS jobs,
  while direct test-only edits can omit the untouched platform. Source and shared
  validation changes retain both platforms, and available concurrency is controlled
  by GitHub. Kimi Host read/terminal, delegation production-tool-surface, engine
  lifecycle installation, and workflow conflict/isolate-delivery fixtures retain
  an exclusive phase on their assigned platform because they create many native,
  process, or Git-backed resources. The Kimi owned-execution, repository-fence,
  and signal-shutdown regression fixtures also run in that phase so process and
  repository lifecycles do not overlap with other macOS files. All files retain their watchdogs and original
  test cases.
- The macOS Daemon shards use an exact codec cache keyed by sources, build
  scripts, dependencies, architecture, and toolchain. They verify the
  executable and notices before testing. On a miss each shard builds locally;
  only the first Darwin shard on the default branch can publish the cache.
- Linux restricted-command contracts and real macOS native smoke remain separate
  lanes. The Linux contract is selected with the Linux Daemon suite; the standalone macOS smoke
  follows the explicit native sandbox/Seatbelt path map. Full-scope runs retain
  both lanes, and unknown paths fall back to full scope. The manifest's disjoint
  union must equal fresh daemon discovery; new, missing, duplicated or stale
  assignments fail before execution. Native source/fixture contract checks prevent
  silently moving Darwin cases to Linux.
- Native release-review changes reuse the existing macOS job and build artifact.
  They run the three complete publication/source-input contract files serially,
  including their Darwin-only real-esbuild cases. Review-only changes omit helper
  compilation and the Core/Daemon/product test matrices. A native source change
  still requires the original real helper smoke. No additional runner is added
  to the full matrix.
- Combined Core/Daemon plans use eleven Linux shards and four macOS shards when both
  Daemon platforms are selected. A Linux-only Daemon test plan keeps the five Core
  and six Linux shard layout; a Darwin-only plan restores eight Core shards and
  omits the Linux Daemon suite. Full-scope runs add the standalone native smoke,
  so the complete product wave uses up to nineteen runner slots, including five macOS slots.
  Available capacity is controlled by GitHub and follows its
  [concurrency limits](https://docs.github.com/en/actions/reference/limits#job-concurrency-limits-for-github-hosted-runners).
  Other workflows can still consume shared
  organization capacity; shard counts do not guarantee immediate runner availability.
- The main CI excludes the Web package from build closures, typecheck, unit tests,
  lint, translations, and browser validation for every trigger. Local Web
  commands and Desktop packaging provide their own Web builds.
- Framework assurance: selected complete-tier runs add an Ubuntu / Node
  22.22.1 lane for the zero-model offline tests, frozen controls and real external
  SDK consumer. It checks out complete history and owns fresh serial builds and
  tarballs of localization, contracts, plugin-sdk and api-client; it never consumes
  `ci-dist`. The quality aggregate requires `ASSURANCE=success`, rejecting failed,
  cancelled, missing or unexpectedly skipped results. Draft policy is unchanged.

Assurance reports and direct command logs are uploaded as
`ci-framework-assurance` for seven days, including on failure. Outputs live under
`RUNNER_TEMP`; installed consumer/toolchain trees and tarballs are not uploaded.
Transport fixtures use deterministic mocks, so this lane does not establish live
daemon, Runner, model, browser or native-platform acceptance. The initial hosted
Linux result must be verified separately from local macOS checks.

Core and daemon discovery includes top-level `test/*.test.mjs` and
`test/*.test.ts`; daemon's dependency-security test stays in its separate policy
lane. Each shard verifies fresh discovery against the shared plan.
Every file gets a private runtime home/workspace and a POSIX process group,
and each file process runs with `--test-concurrency=1`.
An assertion failure does not suppress later files. A file exceeding five
minutes fails and its group is terminated; it is not retried or forced green.
The known high-cost daemon integration fixture,
`test/recovery-discovery-fair-scan.test.mjs`, and the workflow integration
fixtures `test/workflow-candidate-validation.test.mjs`,
`test/workflow-conflict-recovery.test.mjs`,
`test/workflow-integration-candidate.test.mjs`,
`test/workflow-isolated-parallel-integration.test.mjs`,
`test/workflow-merge-approval.test.mjs`,
`test/workflow-worktree-cleanup.test.mjs`, and
`test/workflow-worktree-cleanup-store.test.mjs` have explicit ten-minute watchdogs
because hosted runners crossed five minutes while continuing to make progress.
`test/workflow-merge-apply.test.mjs` has a fifteen-minute watchdog because its
serial native Git scenarios can exceed ten minutes on hosted runners while
continuing to make progress.
These exceptions are file-scoped; every other daemon file keeps the five-minute
bound. The Codex journaled lifecycle fixture keeps its local five-second
subtest budget and uses a ten-second budget only when `CI=true`, covering peer
process startup while another worker is active. Workflow isolation polling
allows up to 180 seconds for a hosted runner to observe drained parent state
and complete a four-way fan-in.
Channel discussion, intent, workflow and workspace tests are separate
files in the ordinary parallel queue, each with the default five-minute
watchdog; their shared support fixture is not a test entrypoint.
SIGTERM gets up to five seconds before SIGKILL. Cancellation stops new work.
The core queue has a 30-minute deadline and daemon has a 30-minute deadline,
leaving setup and artifact upload time within the 35-minute core and 40-minute
daemon job caps.
Existing per-test assertion and timeout contracts still apply.

Detached/reparented leak cleanup uses per-file ownership tags and sampled process
ancestry in addition to process groups. This is CI leak cleanup, not a security
sandbox: processes that deliberately clear their ownership tags and escape
ancestry sampling are outside its guarantees.

## Plans And Evidence

Scope restores timing hints once and uploads `ci-test-plan`. Every shard uses
that same plan and verifies it against fresh discovery. Unknown/new files fall
back to source-size/category weights; invalid caches never reduce coverage.
Daemon files additionally need an explicit platform-manifest assignment. The plan
publishes its runner, shard count and worker count for both daemon suites. Linux
and Darwin timings remain separate; macOS measurements are not Linux timing hints.
Measured timings influence both outer shards and inner worker placement, not
test deadlines or platform selection.
Outer placement counts exclusive files against all workers they occupy, so a
serial integration file is not costed as if it could overlap an ordinary file.
Within a shard, ordinary files form one longest-estimated-first queue. An idle
worker takes the next file instead of waiting for a fixed worker bucket to drain.
The exclusive phase still finishes before that shared queue starts; no file can
move between the immutable outer shards during execution.

`ci-test-report-core-*` and `ci-test-report-daemon-*` contain JSON results and
per-file stdout/stderr logs. The JSON is updated before each file starts and
after it finishes, so interrupted runs retain the last active file. Timeouts,
cancellations, launch errors and log/cleanup failures fail the job. The aggregate
requires every planned file to have passed exactly once before saving new timing
hints. Only test-complete default-branch runs publish timing caches. Report
validation and cache publication still run after an unrelated policy lane fails;
that failure continues to fail the required quality gate. Missing, duplicate,
failed or cancelled test reports never produce a new baseline, and PRs cannot
publish timing hints.

The forced full-scope comparison is deliberately separate from timing hints: a
successful selective selector audit proves containment of the selected matrix,
not equivalence of product behavior. Scheduled and manual complete runs still
execute the full matrix, while the report makes any skipped PR lane visible for
review.

Recovery-discovery fixtures retain the real 500-row paging boundary and SQLite
persistence. Stale blockers retain their shared Thread and Turn. Fixture seeding
defers only derived thread-metadata rebuilding, then flushes once per affected
Thread in `finally`; source writes and their transactions remain real. Scheduled
blockers keep distinct Threads and their own prepared Pi inputs, with one final
projection per Thread. Regressions check bounded rebuild work, ownership, frozen
input, store reopen, projection equivalence and restoration after source-write or
input-preparation failures. The existing fair-scan cases still exercise real
continuation execution; production storage and input preparation are unchanged.

The four split Channel suites and approval-policy integration tests opt in to
`test/test-support/sqlite-workspace-fixture.ts` for ordinary workspace directories.
Each test process creates one empty database through the current real Store and
migrations, closes its only connection, then copies that database into independent
temporary directories. Copies are exclusive files, never hard links or shared
Store objects. Normal constructors still check migrations, configure SQLite and
establish daemon-owned runtime capabilities. The template is deleted at file
teardown, is never committed or reused across processes, and contains no test Runs.
Only the main database is copied, not migration recovery manifests or backups;
migration/recovery tests must continue to use cold fixtures. External asset paths,
pure Git probes and custom storage-location fixtures keep their original setup.
The regression checks the complete schema and default rows against a cold Store
(normalizing initialization timestamps and generated default memory-scope IDs),
independent writes and scope changes, destination paths, reopen persistence,
foreign-key enforcement and rejection of daemon-only authority on ordinary fixture
Stores. It also checks distinct inodes; a hard-link mutation probe must fail.

On 2026-11-03, a local macOS comparison used Node.js v22.22.1 and the same isolated
file runner with `concurrency: 1`. Only the empty-database fixture change differed;
other runner changes stayed constant. This comparison preceded the Channel suite
split merged in #645; its single `channel-workspace.test.mjs` row covers the old
combined file, not the current smaller workspace suite. One before/after pair
measured:

| Integration file | Tests | Before (s) | After (s) | Reduction |
| --- | ---: | ---: | ---: | ---: |
| `channel-workspace.test.mjs` | 226 | 198.3 | 144.2 | 27.3% |
| `approval-policy-run.test.mjs` | 103 | 132.2 | 67.8 | 48.7% |
| Combined, serial | 329 | 330.5 | 212.0 | 35.8% |

Both unchanged integration test lists passed with no skips. The optimized run
also passed the two new fixture regressions in 3.5 seconds, for 331 passing tests.
These are local file timings from a single pair, not a hosted-CI latency claim or
a statistical benchmark; full CI setup, shard contention and total job time still
need hosted-runner measurement. This documentation sync does not establish that
the current changes have passed complete hosted CI.

## Timing Telemetry

The independent `timing-telemetry` job runs after `quality` and preserves a
best-effort `ci-telemetry` artifact for complete and preview runs. It has an
eight-minute bounded window and retries each Actions API request three times
before marking the observation unavailable. The mandatory
quality gate never depends on telemetry, so collection, download, parsing,
upload, or telemetry job failures cannot change that gate. Available shard
reports are downloaded even when the quality gate fails. The artifact retains
run/job/step observations, per-file results, cumulative shard file time,
imbalance by suite, and timeout/leaked-process counts from available reports.
The summary is appended to the GitHub step summary and the JSON is retained
for 14 days. Actions API jobs are restricted to the current run attempt.

Job start delay includes dependency waits; it is not a pure runner queue
measurement. Cumulative file time is not shard wall-clock time because files
run concurrently. Elapsed time through completed jobs is not a dependency-DAG
critical path and excludes in-progress jobs. Run duration is observed at
collection while the workflow is still in progress. Missing reports do not
establish zero failures across the full run.

Use at least 5-10 complete hosted runs to compare the observations before
changing shard counts, worker concurrency, or adding another E2E lane. The
telemetry does not establish a fixed speedup percentage by itself.

Telemetry and workflow regression tests are TypeScript files in the existing
`scripts/ci/*.test.ts` lane and are checked by `pnpm typecheck:ci-tests`.
The Node command diagnostic helper and its two owning daemon tests are also
TypeScript; daemon discovery includes both test files, while
`packages/daemon/tsconfig.test.json` checks the tests and helper through the
required `typecheck:ci` script. Runtime type stripping alone is not validation.
The diagnostic observes real child-process lifecycle events without changing
command timeouts, invocation assertions, output capture, or native skip rules.

Generate a local plan without running tests:

```sh
node scripts/ci/test-shard-plan.mjs \
  --packages='["@ling-stack/core","@ling-stack/daemon"]' \
  --output=.codex-artifacts/ci/test-plan.json
```

To audit a selector locally without running product tests, keep the normal and
forced classifications in separate JSON files and render the same report used
by CI:

```sh
node scripts/ci/classify-scope.mjs --files='["packages/core/src/index.ts"]' > .codex-artifacts/ci/scope.json
node scripts/ci/classify-scope.mjs --files='["packages/core/src/index.ts"]' --force-full=true > .codex-artifacts/ci/full-scope.json
node scripts/ci/scope-audit.mjs \
  --scope=.codex-artifacts/ci/scope.json \
  --full-scope=.codex-artifacts/ci/full-scope.json \
  --plan=.codex-artifacts/ci/test-plan.json \
  --full-plan=.codex-artifacts/ci/full-test-plan.json \
  --execution-tier=complete \
  --output=.codex-artifacts/ci/scope-report.md
```

On the suite's required platform, run a shard with that immutable plan:

```sh
node scripts/ci/node-test-shard.mjs --suite=daemon --shard=0 --shard-count=4 --concurrency=3 \
  --plan=.codex-artifacts/ci/test-plan.json \
  --report=.codex-artifacts/ci/reports/daemon-0.json
```

On Linux, run the portable daemon suite with `node-test-shard.mjs --suite=daemon-linux`,
`--shard-count=6`, and `--concurrency=2`, using the combined plan above and a distinct
`daemon-linux-<shard>.json` report path. Each command executes only its platform's
assigned files; both suites are required for complete daemon CI coverage. A plan
without Core uses eight Linux Daemon shards; runner arguments must match its plan.

## Secret Scans

Complete-tier PRs scan every commit after the unique merge-base, including merged
branches and merge-resolution patches. The scope-only documentation path
requires both the final diff and the complete PR history to contain only
documentation paths. A code or scan-policy change reverted before the final
diff still selects the common job and history scan. Draft previews defer the
scan until the PR is ready or selects `full-ci`.

Missing/ambiguous history or changes to scanner configuration/ignore policy
select full history. Scheduled/manual runs scan full reachable history. Checkout
must retain complete history; the scanner cannot reconstruct a shallow clone.

Gitleaks fingerprints bind a commit, path, rule and line. A merge that imports
reviewed evidence can produce distinct fingerprints for identical SHA-256
records. Verify each digest against the source bytes before adding exact
fingerprints to `.gitleaksignore`; do not exclude whole evidence paths, broaden
hash-pattern allowlists or omit merge patches.

## Validation

```sh
corepack pnpm typecheck:ci-tests
node --test --test-concurrency=1 scripts/ci/*.test.mjs scripts/ci/*.test.ts
corepack pnpm --filter @ling-stack/daemon typecheck:ci
```

CI-tool tests include both `.test.mjs` and `.test.ts` and run directly on the
pinned Node.js runtime in the common lane. The root `typecheck` command and the
selected CI typecheck lane run `typecheck:ci-tests`, whose strict, no-emit
`scripts/ci/tsconfig.test.json` includes `*.test.ts`; runtime type stripping alone
is not a typecheck. Docs scope and Draft preview do not run that typecheck lane.
Daemon package commands and both shard discovery paths also include `.test.ts`;
the owning `typecheck:ci` validates its new tests and imported TypeScript helpers.
Desktop's Node test command discovers both `.test.mjs` and `.test.ts`; its preview
renderer Playwright configuration selects `.spec.ts`. Desktop's `typecheck:ci`
includes the strict, no-emit `tsconfig.test.json` for `tests/**/*.ts`.
Remote Protocol's `test:ci` discovers its complete `.test.ts` suite with Node's
existing test runner. Its `typecheck:ci` checks source and the strict, no-emit
`packages/remote-protocol/tsconfig.test.json`, including the shared signing fixture
helper; local `typecheck` builds dependencies and package declarations before
running the same checks. Tests continue to import the package's `dist` output.
Remote Client's `test:ci` discovers its four `.test.ts` files with the same Node
test runner. Its `typecheck:ci` checks source and the strict, no-emit
`packages/remote-client/tsconfig.test.json`, including the typed signing fixture
helper. The local `test` command builds package declarations and runs the same
typecheck before executing the suite.
Plugin SDK's `test:ci` discovers its two `.test.ts` files with Node's existing
test runner. Its `typecheck:ci` checks source and the strict, no-emit
`packages/plugin-sdk/tsconfig.test.json`.
Localization's `test:ci` audits catalogs before discovering its seven `.test.ts`
files. Its `typecheck:ci` compiles catalogs, checks source and the strict,
no-emit `packages/localization/tsconfig.test.json`, and supplies declarations for
the imported catalog utility scripts at the test boundary.
The scope classifier recognizes those new private declarations in a verified test
migration when their runtime modules stay unchanged.

Local fixture and package checks are not evidence of Linux/macOS hosted-runner
latency. Compare queue, setup, test-file and total durations after the next
authorized complete CI run before claiming a wall-clock improvement.
