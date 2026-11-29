# CI operation

This document describes CI behavior from the current workspace source. Scope narrowing, Draft
execution tiers, the strict summary gate, platform manifests, Core/Daemon shards, and file-level
timing are implemented. The goals are stable passes, fewer unrelated jobs, and shorter overall
waits; actual duration must be measured from hosted CI for the current commit. Scheduled-success
deduplication is not implemented.

See the [CI test execution guide](../../scripts/ci/README.md) for shard execution, file watchdogs,
reports, and timing caches. See the [patch maintenance guide](../../patches/README.md) for
dependency security patches, compatibility boundaries, and validation entry points.

## Current behavior

The [scope classifier](../../scripts/ci/classify-scope.mjs), [execution policy](../../scripts/ci/execution-policy.mjs),
and [workflow](../../.github/workflows/ci.yml) in this workspace are authoritative; historical
commits are not the current baseline. Pull-request workflows apply after a push, while scheduled
runs use the default branch workflow. This documentation pass did not verify GitHub repository
visibility, account quota, or billing, so it makes no promise about queue time or cost.

CI first selects the smallest safe scope from the entire pull-request diff:

- A documentation-only PR uses the main CI only for scope determination. After checking the full
  Git diff and PR history, the classifier skips public checks, product checks, and timing
  collection; GitHub still receives `skipped` results for required quality gates. Maintenance
  scripts, registered issue templates, and local-artifact cleanup retain public checks. Mixed code
  changes run according to actual impact, while manual, scheduled, and `full-ci` runs remain full.
- Non-documentation PRs run whitespace checks in the scope job. A whitespace error or invalid test
  plan prevents the build/test matrix from starting, and the summary gate reports scope failure.
- Presentation images, audio/video, fonts, and PDFs under the repository root and
  `assets/`, `images/`, `resources/`, `static/`, `output/`, and `.github/assets/` enter public
  checks. Package resources select their owning package and consumers. Deletions of tracked
  `output/` artifacts also enter public checks and remain in the scope report; other additions or
  modifications under that directory still require full validation.
- Changes to workspace source or package TypeScript/build configuration select the owning package
  and direct/indirect consumers through the [classifier](../../scripts/ci/classify-scope.mjs).
  Test-only changes select the owning package and identified consumers of shared test helpers.
  Web directory imports additionally select localization checks, and the dependency graph includes
  the CLI's dependency on Web. Building a dependency does not select that dependency's test shard.
- Non-documentation changes limited to `scripts/framework-assurance/` or
  `fixtures/framework-assurance/` select the independent assurance task and package-level test
  consumers that actually import those modules. With no consumer, product builds, product tests,
  and native smoke are not selected. Diagnostic modules retain API Client validation; shared
  manifests, evidence modules, and frozen fixtures retain Daemon validation. Assurance still runs
  offline tests, calibration, real SDK out-of-repository consumption, and CI-tool type checking.
  Mixed product changes take the union; unknown paths fall back to full scope.
- Existing package source and production configuration select the union of old and new dependency
  edges. A test-entry migration is narrow only when production manifest fields, build scripts, and
  lifecycle hooks are unchanged; then CI runs the package's complete tests and typecheck plus all
  actual consumers of shared fixtures. The classifier checks Node test discovery, no-emit TypeScript
  configuration, and known package commands. Any command change, name filter, unverified script
  change, or unknown path falls back to full scope. A root-manifest version-only change runs its
  version consumers; shared build configuration and patches retain full regression.
  Local `test` and `typecheck` may first build declared workspace dependencies and [registered test
  build dependencies](../../scripts/ci/package-validation-scope.mjs). CI builds the dependency
  closure once, then runs the selected `typecheck:ci` and `test:ci` commands directly.
- Partial lockfile updates select workspaces through the [lockfile dependency scope](../../scripts/ci/README.md#lockfile-dependency-scope)
  and retain dependency-policy checks. Development-dependency-only changes validate the package;
  runtime-dependency changes also check downstream workspaces. Root dependencies, top-level lock
  policy, and untraceable changes retain full scope.
- If an existing package `tsconfig.test.json` or `tsconfig.tests.json` changes only `target`,
  `lib`, or `allowImportingTsExtensions`, the classifier compares Git baseline and current config.
  Both must be independent no-emit test configs already included in package typecheck, with equal
  discovery, inheritance, and module-resolution settings. A `target` change also requires explicit
  `module` and `moduleResolution`. Other config changes use source or full validation rules.

- The fixed review manifests `native/office-local/reviewed-packaged-source-v1.json` and
  `native/sandbox/reviewed-codesign-source-v1.json` select the Daemon build dependency graph and
  three complete contracts from existing macOS jobs: codesign publication, Office publication,
  and Office-daemon source input. They do not select unrelated packages or Daemon typecheck/test
  shards. `macos-native` still requires the job; `macos-helper` and `native-release` select real
  helper smoke and release-contract steps respectively. A manifest-only change does not compile
  the helper; mixed native source changes retain both. Unknown Office paths remain full, and other
  Sandbox files retain Daemon validation and real helper smoke. Full regression retains the existing
  helper smoke, and a PR changing a review manifest also runs release contracts. Contract checks
  compare the manifest with the fixed source hash and explicit compile/sign fixtures; they create
  no approval record and do not represent real signing or package acceptance. Reuse does not add
  runners to the full matrix.
- The [workflow](../../.github/workflows/ci.yml) runs for pull requests, manual dispatch, and a
  daily schedule; there is no `main` push trigger. The schedule is 03:17 UTC (11:17 Beijing)
  daily. Manual and scheduled runs always use the existing full Linux/macOS matrix, even with no
  commit that day. GitHub scheduling may queue or delay; it is not guaranteed to start on time.
  Success deduplication and a separate daily Linux tier are not enabled.
- Adding `full-ci` triggers full scope immediately; keeping the label makes later pushes full as
  well. Unrelated label events neither replace required results nor cancel current validation;
  removing the label affects the next normal PR run and does not rerun immediately.
- The [execution policy](../../scripts/ci/execution-policy.mjs) selects `preview` or `complete`
  independently. A Draft push without `full-ci` runs public checks only and defers dependency
  installation, builds, typecheck, product tests, historical-secret scans, and all macOS jobs.
  Conversion to formal review, a formal PR update, manual dispatch, and scheduled runs use the
  complete tier.
- A successful Draft preview is not complete validation. The summary gate reports
  `deferred_by_draft_policy`; the PR must become formal or request a full run. In the complete tier
  every required job must actually succeed. A new run for the same PR cancels the old run, but
  already-consumed task capacity is not returned.

| Event | Execution |
| --- | --- |
| Draft opened, pushed, reopened, or converted back to Draft without `full-ci` | `preview`: scope, documentation links, public-repository safety, CI contract tests, and whitespace checks; no dependency install, build, product test, or historical-secret scan |
| Formal PR opened, pushed, reopened, or marked ready | `complete`: required checks for the entire PR scope |
| `full-ci` added or retained | Complete tier and repository-wide scope; case matching follows GitHub expressions |
| Manual dispatch | Full validation on the selected branch |
| Scheduled run | Full validation on the default branch at 03:17 UTC (11:17 Beijing) daily |

The [Daemon platform manifest](../../scripts/ci/daemon-test-platforms.json) assigns common test
files to eight Linux shards. When Core is selected it uses six Linux shards with two workers each;
native/platform-constrained files use four `macos-26` shards with three workers each. For a
registered Daemon test-entry-only change, the classifier selects the listed platform; Linux-only
or Darwin-only changes do not schedule the other platform's full set of shards. Source changes,
shared fixtures, validation imports, unknown paths, and full regression retain both platforms.
Independent native smoke is selected only for native sandbox/Seatbelt path changes or full
regression, so an ordinary Daemon change does not consume an extra macOS runner. GitHub determines
actual capacity and queueing. Every file keeps `--test-concurrency=1`, an isolated runtime home/
workspace, and a POSIX process group. Kimi Host read/terminal, delegation production tool surface,
engine lifecycle installation, Kimi owned-execution, workflow repository-fence, signal-shutdown
regression, and workflow conflict/isolated-delivery fixtures retain exclusive phases because they
create many native processes, Git worktrees, or temporary resources; other files enter a shared
queue ordered by estimated duration. Linux restricted-command rejection follows Linux Daemon shard
selection and is skipped only for explicitly Darwin-only test changes. Real macOS helper/Seatbelt
smoke is selected by explicit native-path mapping; unknown paths fall back to full validation.

Daemon shard jobs have a 40-minute task limit and a 30-minute execution-queue limit. The default
file watchdog is five minutes; registered high-cost workflow/recovery fixtures retain independent
10- or 15-minute limits listed in the [test execution guide](../../scripts/ci/README.md). A timeout
or cancellation terminates its process group and fails the job; it is not retried or forced green.
The watchdog limit is not a ten-minute performance acceptance result.

When Core is selected alone, it uses eight Linux shards; when Core and Daemon run together, Core
uses five. Each has two file workers and a 30-minute queue limit in the existing `unit-tests`
required matrix. Ordinary package entry points exclude Core and Daemon to avoid duplicate work and
are created only when another test package is selected. Core-test-only changes create eight Core
entries with no empty package entry; Daemon-test-only changes create no Linux unit entry.

Core suspend/resume tests use Daemon and Runner Pi build artifacts. Those dependencies are built
before Core tests, while the matrix remains selected by change scope.

The [shard plan](../../scripts/ci/test-shard-plan.mjs) is generated once during scope and uploaded
as `ci-test-plan`. Each shard compares the plan with newly discovered `test/*.test.mjs` and
`test/*.test.ts` files and requires each to be assigned exactly once. Timing hints affect only outer
shards and internal queue order; missing or unavailable timing falls back to source-size/category
estimates without reducing coverage. Per-file logs and JSON timing reports upload as
`ci-test-report-core-*`, `ci-test-report-daemon-*`, and `ci-test-report-daemon-linux-*`. Only the
default branch publishes a reusable timing cache after the summary verifies every planned file ran
exactly once. An unrelated policy failure does not prevent timing reports from being saved, but
still fails the quality gate; a PR cannot publish a timing baseline. Timing is not evidence that tests were skipped successfully.

Historical run `39274142315` shard 1 passed 1,584 top-level tests before its 25-minute limit while
some files remained. Raising the limit only supplies enough execution budget; it is not a
performance optimization. Current task limits include dependency installation and native setup.

The [platform manifest contract](../../scripts/ci/daemon-test-platforms.test.ts) checks discovery
union, mutual exclusion, native-file ownership, and native constraints on common files/shared
fixtures. A file containing Darwin positive cases remains on macOS as a whole. Missing, duplicate,
newly unclassified, or stale entries fail the contract. Source-level contracts cannot replace
actual Linux/macOS execution and native-case counts for the same commit.
actual Linux/macOS execution and native-case counts for the same commit.

When Core and Daemon run on both platforms, the two Linux groups total eleven shards, plus four
macOS shards, typecheck, ordinary packages, and Linux-native contracts. Full regression adds an
independent macOS native smoke, for at most nineteen runners, five of them macOS, within the
[GitHub Free concurrency limit](https://docs.github.com/en/actions/reference/limits#job-concurrency-limits-for-github-hosted-runners).
A Linux-only Daemon plan keeps six Linux Daemon shards and five Core shards; a Darwin-only plan
omits Linux Daemon shards and restores Core to eight. Ordinary Daemon changes omit the extra macOS
smoke runner. Other workflows share organization capacity, so this does not guarantee no queueing.
Shard count does not change discovery, coverage, or watchdog behavior.

Daemon dependency-security tests run in the separate `dependency-policy` job and are not repeated
in shards. The `quality` summary job uses the check name `Required CI lanes` for GitHub rulesets and
summarizes the currently applicable jobs.

After integration of `main@328bb10a` (#515), typecheck, unit-test, Daemon, Linux-contract, and
macOS-helper conditions use `!cancelled()`, allowing manual cancellation and automatic cancellation
from a new push to terminate long jobs. With only `always()`, GitHub can recalculate the condition
as true and leave a job running; the summary gate retains `always()` and explicitly rejects
cancelled or incomplete validation.

The main CI Node toolchain is pinned to `22.22.1`. Build runs the `build:ci` topology once, then
shares a short-lived `dist` artifact with typecheck, unit tests, and Daemon shards; `test:ci` does
not rebuild dependencies implicitly. Local success does not replace a clean GitHub runner for the
current commit, and full CI success does not replace packaged-product acceptance.

Public checks discover both `scripts/ci/*.test.mjs` and `scripts/ci/*.test.ts` and run them with
the pinned Node. Root `typecheck` and selected CI typecheck jobs run `typecheck:ci-tests` with
strict `scripts/ci/tsconfig.test.json`; runtime type erasure is not type checking. If only the
assurance job is selected and package typecheck does not run, assurance checks the CI-tool tests.
Daemon package tests and both shard discoverers also include `.test.ts`; their `typecheck:ci`
checks production code and `test/**/*.ts`, including test helpers.

Framework assurance is an independent rebuild exception. A product-test `dist` artifact cannot
substitute for real producer/tarball-consumption evidence. In the complete tier, changes to
assurance tools/fixtures, Core source, or SDK producer localization/contracts/plugin-sdk/api-client
source/config select the task; test-only changes in those packages and changes to other packages
do not. Full, manual, and scheduled runs always select it. Assurance runs offline tests, three
tasks with nine control calibrations, and a real SDK consumer with no model, no secrets, and no
daemon startup. The consumer rebuilds four producers serially, packs them, and installs them
offline outside the repository. `quality` validates the assurance and build selectors: selected
must succeed, unselected may skip, and failed, cancelled, missing, or invalid selectors are
rejected. Draft/full-ci rules remain unchanged. Reports and direct logs upload as
`ci-framework-assurance` for seven days without uploading the consumer/toolchain tree or tarball.
See [the complementary implementation record](../design/platform/plans/ling-framework-complementary-implementation-plan.md#9-delivery-records-and-completion-determination).

Linux CLI package tests run a real Daemon lifecycle and the new-workspace doctor check. A new
workspace without a provider is expected to return diagnostic exit code 4. The build job creates
shared artifacts and does not run these cases again.

Main CI PR, manual, and scheduled runs exclude `@ling-stack/web` build, typecheck, unit tests,
lint, i18n checks, and browser tests. CLI and localization checks run by dependency scope. Web
validation can run locally; Desktop packaging builds its Web resources through the release flow.

Session operations, copy, file review, composer summaries, attribution, and color-hierarchy cases
can be run on demand with `corepack pnpm --filter @ling-stack/web test:e2e:work-cell`. E2E session
fixtures use a mock Daemon and do not require development mode. Web local `typecheck` uses
`tsconfig.e2e.json` to check the listed cases and helpers.

Localization packages now provide `typecheck:ci` and `test:ci`. The former regenerates untracked
TypeScript directory files on a clean runner before checking types; the latter checks translation
directory completeness, placeholders, and localization unit tests while reusing build `dist`.
The [entry-coverage contract](../../scripts/ci/package-script-coverage.test.mjs) requires every
typecheck/test package selected by the classifier to expose a CI script, preventing `--if-present`
from silently skipping a missing entry.

## PR CI scope review

For a PR, use the actual target branch and current candidate commit. Refresh the target branch
locally, then inspect the classification for the entire committed PR diff. The example below uses
`main`:

```bash
node scripts/ci/classify-scope.mjs --event=pull_request --base=origin/main --head=HEAD
```

For a PR carrying `full-ci`, append `--force-full=true`.

1. **Check scope.** Review `mode`, `reason`, build/typecheck/test packages, and selected platforms.
   For documentation-only changes also confirm `documentationOnly`. After CI runs, inspect
   `Determine CI scope` and the available `ci-scope-report` for why each task was selected or
   skipped. Recheck tasks deferred by preview after a Draft becomes formal.
2. **Check coverage.** For local source changes, verify the package and direct/indirect consumers
   required by the CI contract and build their dependencies. For test-only changes, check discovery,
   typecheck, shared-fixture consumers, and platform ownership. For lockfile changes, check actual
   workspaces and dependency policy. Global build configuration, unknown paths, or unverifiable
   impact retain full regression. `full-ci`, manual, and scheduled runs use the full matrix. Record
   independent local Web checks according to [Contributing validation](../../CONTRIBUTING.md#validation).
3. **Handle scope drift.** Add missing tasks when coverage is incomplete. For a suspicious `full`
   selection or unrelated platform task, use the classifier reason to find the triggering path,
   configuration, or dependency relation. When boundaries are provable, correct over-selection via
   the existing classifier, dependency graph, or platform manifest. Follow unrelated shared-rule
   improvements separately; validate the PR under the current rules.
4. **Validate rule changes.** Compare omitted tasks with the forced-full plan and confirm they are
   unrelated. Use CI contract tests for narrow, mixed, and conservative-fallback changes. Keep
   required quality gates and applicable dependency, security, native, and release checks. Verify
   the current GitHub Actions jobs and `Required CI lanes`; automated scope/plan auditing is in the
   [CI test execution guide](../../scripts/ci/README.md#scope-and-required-checks).

When scope is appropriate but builds or dependency preparation repeat, use `ci-telemetry` to find
the cost and compare reuse conditions for existing artifacts/caches. Compare GitHub Actions time
before and after optimization only at equal coverage.

In the PR's `CI Scope` section, record mode, classifier reason, required tasks, platform/scope
report links, and whether adjustment is needed. One line is enough when scope is already correct.
For deferred optimization, record the trigger, the proposed omission, and the verification that remains.

> `docs` (rules and guides only): main CI performs scope determination; local documentation checks pass.

## Adding a module to CI

- Put independently buildable/testable Node.js/TypeScript modules in `packages/<name>`, use the
  `@ling-stack/<name>` name and `"type": "module"`, and declare `workspace:*` dependencies in
  consumers. CI uses the dependency graph to select consumers and build the dependency closure.
- Provide local `build`, `typecheck`, and `test`. CI uses `build:ci` for `tsc -p tsconfig.json`
  and `dist/`, `typecheck:ci` for source plus an independent no-emit `tsconfig.test.json`, and
  `test:ci` to discover complete `test/*.test.ts` or retained `test/*.test.mjs`. CI entry points
  execute the built output directly.
- Use the pinned pnpm version for lockfile updates. A first PR that adds only a new workspace
  importer validates the new package, actual consumers, and dependency policy. Changes to an
  existing importer, third-party resolution, repository configuration, or native runner use the
  applicable shared/platform validation.
- Before committing, run `node scripts/ci/classify-scope.mjs --event=pull_request --base=origin/main --head=HEAD`
  and confirm that `packages`, `testPackages`, and `typecheckPackages` cover the module and its consumers.

## CodeQL security scan

The [CodeQL workflow](../../.github/workflows/codeql.yml) follows the OpenClaw trigger strategy,
adapted to Ling source paths. It scans JavaScript/TypeScript with CodeQL's default query set:

- Formal PRs first use the trusted baseline to determine scope. Documentation-only changes and
  README files only determine scope; source, dependency, build-configuration, scan-policy, and
  workflow changes trigger analysis. Keep analysis for diffs of 300 or more files, forks, or
  incomplete comparisons. Re-evaluate after a Draft becomes formal.
- The PR selector reads the event base SHA and must not execute skip logic supplied by PR code. If
  a workflow is introduced and the baseline has no selector, scan conservatively. SARIF confirmation
  stays in the workflow and does not import code being scanned.
- The default branch checks at minute 23 of every UTC hour (minute 23 Beijing time); there is no
  `main` push trigger. GitHub scheduling may be delayed.
- Manual runs always scan and do not reuse history. A successful default-branch manual run may be
  used as the scheduled baseline.
- [The scheduled selector](../../scripts/ci/codeql-scope.mjs) reuses only an actual successful
  scan on this repository's `main` from the latest 30 workflow runs, for at most 24 hours. The
  analysis job must confirm SARIF processing completed; pending, failed, missing upload IDs, and
  query errors fail the job and cannot become a skip baseline. Scope-only or skipped-analysis runs
  do not refresh it; PR, other-branch, and fork results cannot be baselines.
- Skip only when the complete diff from the scan baseline does not touch scan inputs. Check both
  old and new paths for renames. A failed/cancelled/incomplete latest-main attempt, API limit of
  300 files, fork, query failure, or missing reliable success record triggers a fresh scan. Even
  unchanged source is scanned at least daily to refresh queries and runner environment.
- A new PR commit cancels its old scan. A scheduled scan completes the current run and later hourly
  runs replace only waiting work. Manual runs queue independently and do not cancel one another.

When switching this workflow, first disable the repository's CodeQL default setup so it does not
continue scanning every `main` update or reject advanced-workflow SARIF. Acceptance must verify
default setup is not configured, PR analysis uploads successfully, and a post-merge main manual
scan succeeds. If the replacement cannot upload, restore the default setup; deleting the workflow
alone must not leave the repository unscanned.

This section changes CodeQL only. It does not change the main CI daily full matrix, Draft tiers,
required quality gates, or Copilot security review. A CodeQL success baseline applies only to its
scheduled scan and cannot skip product tests. Copilot Autofix suggestions still require review and testing.

## 2026-10-19 supplemental rule review

| Area | Current coverage and recommendation |
| --- | --- |
| Localization type/test entry points | This fix addresses entries that were selected but not executed and adds the entry-coverage contract. |
| CodeQL / Copilot Autofix | The workspace includes PR scope filtering, hourly checks, and manual workflow; GitHub default-setup state and upload acceptance still require separate verification. Autofix remains review-and-test only. |
| Repository secret scanning / push protection | GitHub repository settings own these controls. Complete CI scans Git history; documentation-only changes run scope determination only. Draft preview defers history scanning. |
| Newly disclosed dependency vulnerabilities | Historical records document Dependabot alerts and security updates, but this pass did not verify server-side state. `.github/dependabot.yml` still requests weekly updates. CI separately checks security patches and license policy; a new severity gate must compare existing alerts, patches, and no-upstream-fix baselines rather than attributing old alerts to this change. |
| Browser and desktop interaction | Main CI does not run Web browser regression. Validate Web interaction with local E2E commands and validate desktop packages/devices through their release and acceptance procedures. |

This documentation consolidation did not change or verify GitHub security settings, branch
protection, or server-side state. It did not change Dependabot configuration or release flows.
The 2026-10-19 scheduling adjustment and rollback remain historical; current main CI still runs
the daily full matrix and must not be changed back to weekly based on that history. CodeQL switch,
acceptance, and rollback follow the preceding section.
the preceding section.

## Layered plan and scope

The following is the earlier throttling proposal and unimplemented candidate design. “Daily Linux
deduplication / weekly macOS” has been superseded by the daily full-matrix requirement above and
must not be described as current behavior. The goal is to shorten development waits while retaining
real verification for formal PRs and releases. The plan reuses GitHub Actions, the existing
classifier, and one build; it does not introduce another monorepo framework.

Always calculate three dimensions separately:

- **Change scope:** documentation, affected packages, or full repository, determined by the entire
  diff between the PR base and candidate commit.
- **Execution tier:** Draft feedback, formal PR checks, or full regression, determined by event,
  PR state, and explicit request.
- **Platform requirement:** general Linux tests and real macOS tests, determined by the test
  manifest and capability-impact relationship.

Reducing execution for a Draft does not change change scope. A large PR must not be disguised as
`docs`, and checking only the last submission must not hide an earlier failed or unverified commit.
Shared-contract changes still expand to consumers; unknown relationships fall back conservatively.

### Target run matrix

| Scenario | Required inspection | macOS scope | Complete-validation rule |
| --- | --- | --- | --- |
| Documentation-only | End main CI after scope determination; CodeQL determines scope only | None | Required quality gates publish `skipped` |
| Formal PR: Web or another local package | Build, typecheck, tests for affected packages/consumers plus applicable public/dependency checks | None when native capability is untouched | Every selected task must actually succeed |
| Formal PR: general Core/Daemon change | Linux tests for affected packages; expand by capability impact | Keep relevant macOS checks when no impact cannot be proven | Do not infer native impact from directory or test names |
| Formal PR: native sandbox, Host, Office, or desktop capability | Linux rejection contract, related common tests, native positive/negative tests | Corresponding real macOS test group and helper smoke | Native failure, cancellation, or unexpected skip blocks passage |
| Draft/backup PR push | Public checks, classification/manifest contracts, applicable fast static checks | Expensive tasks deferred by default; explicit full run can override | Development feedback only; not full quality-gate success |
| Draft to formal review | Fill formal-PR checks from the entire PR diff | Full impact scope | Bind and revalidate the current candidate commit |
| Current main scheduled regression | Daily forced Linux and macOS full regression | Full daily execution; release acceptance is separate | Do not reuse historical success to skip the day |
| `full-ci` or manual full run | Full supported test matrix | Full platform validation | Not affected by Draft deferral or scheduled deduplication |

Weekly macOS regression is not connected. If added later, it would detect platform drift and would
not replace native PR checks or release validation. Daemon currently has four macOS shards; final
platform-shard counts remain determined by manifest and measurement.

### Narrowing path classification

The first stage removes only known accidental over-selection while retaining explainable fallbacks:

| Change | Target selection | Conservative boundary |
| --- | --- | --- |
| `.github/ISSUE_TEMPLATE/**` | Public checks | A CI workflow change remains full |
| Registered docs/check scripts | Owning scripts, their tests, and public checks | Unregistered scripts, classifiers, and executors remain full |
| Ordinary package source | Owning package and direct/indirect consumers | Build still closes dependencies |
| Generated provider model catalog `packages/core/src/provider-model-catalog.generated.ts` | Core dependency scope, tests, builds, and consumers | No extra narrowing for generated-directory PRs |
| Tests and shared fixtures | Owning package and fixture consumers | Expand when sharing cannot be identified |
| `native/` and registered native wiring | Native, related Daemon/Host tests, and platform contracts | Expand for shared startup, permissions, or runtime contracts; unknown native paths remain full |
| In-package TypeScript/build config or verifiable manifest with unchanged scripts | Owning package and consumers plus dependency-policy checks | Manifest identity/script changes or unverifiable inputs remain full; union old/new dependency edges |
| Verified package Node/TypeScript test migration | Full owning-package tests/typecheck and actual shared-input consumers | Production fields, build entry, and hooks must remain unchanged |
| Fixed Office/codesign review manifests | Required Daemon builds and macOS release contracts | Manifest-only changes skip product tests/helper compile; mixed native source keeps real helper smoke; unknown paths remain full |
| Verified lockfile update touching only workspace `devDependencies` | Affected workspaces and dependency policy | Root dependencies, top-level policy, unknown format, or untraceable changes remain full |
| Root config, workspace, patch, unverified lockfile, or CI workflow | Full regression | A standard new package may narrow only when its sole change is a verified importer |

The CI Step Summary and `ci-scope-report` artifact show hit-file counts, classification reasons,
affected packages, selected tasks, Daemon platform, and why each lane was skipped. The scope phase
also creates a forced-full scope from the same paths. [`scope-audit.mjs`](../../scripts/ci/scope-audit.mjs)
verifies that the selected result is a subset of full scope; package/platform/task overreach or a
product task selected for documentation-only scope fails scope. This read-only audit does not
replace product tests or relax full fallback for unknown/root/workflow paths. `macos-required` cannot
be inferred from `daemon=true` or one path regex; it requires shared-contract and call-chain propagation.

The scope phase also creates a complete forced-full test plan and compares the selected plan by
suite, platform, matrix lane, and test file. A selected entry outside forced-full fails scope.
Shard numbers may vary with combined capacity, so the audit compares file coverage rather than
hard-coded shard IDs. `ci-scope-report` keeps both classifications and plans for review.

### Platform test manifest

The workspace has a version-controlled list of common and real Darwin files. Its contract is:

1. Every Daemon discovery file belongs to exactly one default execution group; the two groups' union
   equals discovery and their intersection is empty. Dependency-security entries, extra `.contract.mjs`
   files, and native-smoke entries are listed separately and checked for complete coverage.
2. Additions, deletions, and renames must update the manifest. An unclassified file fails the contract;
   it cannot be ignored or defaulted to Linux.
3. A file containing Darwin positive cases stays on macOS as a whole. If split later, retain the
   original assertions and fixture semantics in small slices.
4. Native scope includes Seatbelt, helpers, protected-host staging/bootstrap, real process/file
   source hooks, Office native consistency, and desktop Computer Use/Cua capabilities. Source and
   real execution evidence determine the final grouping.
5. `platform-lanes.test.mjs` and the platform-manifest contract protect real positive cases on the
   supported platform and manifest conservation; they do not merely check shard count.

A file-level manifest proves only that an entry was not lost. Acceptance must also prove that
native positive and negative cases actually ran; a file that ran while key cases were skipped is
not sufficient. Mocks, relaxed production gates, test-name filters, and `continue-on-error` cannot
replace real native success.

### Trigger events and quality gates

PR workflows determine scope from the full Git diff. Documentation-only PRs publish the result of
scope determination, and GitHub treats skipped quality gates as satisfying required checks. A scope
failure still reaches the quality gate and blocks passage.

- The workflow covers `opened`, `synchronize`, `reopened`, `ready_for_review`, and
  `converted_to_draft`. Label events do not enter the CI workflow; required gates are resolved by
  name in the latest CI run for the head, and a run missing a required job is treated as missing.
  The independent `full-ci-label.yml` workflow handles the `full-ci` label through
  `pull_request_target` (needed for a dispatch token), dispatching a full `workflow_dispatch` by
  head branch name rather than SHA. A fork head branch has no addressable ref in this repository,
  so that job fails explicitly and asks for a new pushed commit. Unrelated labels produce no CI
  run. `full-ci-label.yml` calls only the API; it never checks out or executes PR code.
  `unlabeled` does not trigger a workflow; removal affects the next normal run.
- Draft uses explicit lightweight feedback. The stable full quality gate cannot be represented as
  success by skipping with `if`, and deferred tasks are not out of scope. `quality` fails with
  `deferred_by_draft_policy` and displays lightweight results separately; formal review or an
  explicit full run completes the deferred work.
- The summary gate uses `always()` and an explicit required-task set. Only `success` passes;
  `failure`, `cancelled`, `skipped`, and empty results are rejected. A task may skip only when the
  classifier confirms it is out of scope.
- Classification, public checks, or manifest validation failure must fail the summary gate. Mixed
  code/documentation changes select tasks from the code scope.
- Full evidence binds the candidate commit, PR base, and check plan. Manual runs target the selected
  branch and default to full; success on another branch or `main` does not replace the current PR.
  After `main` updates, branch-protection revalidation is required.
- A new push to a PR cancels the old run. If lightweight feedback and full regression are split into
  separate workflows, use separate concurrency groups so feedback cannot cancel required validation.

If GitHub merge queue is enabled later, add `merge_group`; the current design does not require a
branch-protection change or merge queue.
branch-protection change or merge queue.

### Scheduled deduplication and cost observation

The current main CI is the daily full Linux/macOS matrix. The earlier daily-Linux deduplication
candidate below is not connected and is not part of the current plan; it requires P2 platform
division and a trusted success baseline and cannot be simulated by skipping the existing full check.

Linux daily regression could skip only when the same commit and check scheme have valid complete
success evidence. A baseline must record commit, workflow/manifest version, runtime and platform
configuration, task set, and completion time. Failure, cancellation, incompleteness, or an unreadable
evidence record cannot justify a skip. Query the latest comparable complete attempt; if the same
scope later fails, cancels, or remains incomplete, the old baseline is invalid. Do not select an
older success to hide a new problem. Historical queries require only `actions: read`; all other
permissions remain minimal.

Success evidence is valid for at most seven days. Force a full Linux and macOS regression at least
weekly even when the commit is unchanged, and check runner images and external-environment drift.
Scheme/runtime changes, explicit `full-ci`, manual full runs, and release validation do not reuse a
scheduled skip. Scheduled regression does not add dense automatic retries after failure.

Each run records queue time, total page duration, per-task duration, cumulative Linux/macOS task
minutes, test count, and native-skip count. Cumulative task minutes are observations, not billed
cost without billing evidence; work already performed by a failed task still consumes resources.

The independent `timing-telemetry` task attempts to save the `ci-telemetry` artifact (14-day
retention) and GitHub Step Summary after `quality` finishes. The quality gate does not depend on it;
collection, download, parsing, upload, or observation failure does not change the gate. The task
uses an eight-minute bounded window and retries each Actions API request at most three times. A
transient 502 or runner congestion is recorded as `unavailable`, not as a test failure.

When the quality gate fails, available shard reports are still downloaded. Record run/job/step
observations, per-file results, the slowest Core/Daemon shard file and cumulative time, shard
imbalance, and timeout/leaked-process counts present in the reports. Job-start delay includes
dependency waiting and is not pure runner queue time. Concurrent file time is not shard wall time;
elapsed time for completed tasks is not dependency-graph critical path and excludes tasks still
running. Total run time is labeled as observed at collection time. Missing reports cannot prove
that the full test has no timeout or leak. Before changing platforms, compare complete hosted
results for the same candidate, then observe queue, preparation, and execution distributions over
at least 5–10 runs; do not promise a fixed speedup ratio.

Caches continue to lock dependencies and reuse output from the same build. Do not reuse a test
success that does not match commit, platform, or scheme. Shorter shard waits do not necessarily
reduce cumulative cost; make no savings promise before measurement and do not make public repos,
self-hosted runners, or higher spending caps prerequisites for this plan.

## Implementation sequence and acceptance

| Stage | Change boundary | Completion threshold |
| --- | --- | --- |
| P1: rules and development-tier classification (connected) | Classifier, execution policy, CI workflow, existing CI contract tests, this document | Registered templates/scripts are not accidentally full; unknown config remains full; Draft is not represented as complete; formal/full-ci transitions fill required work; unexpected required skips are rejected; scheduled full matrix runs daily |
| P2: platform division (implemented; hosted acceptance pending) | Test manifest, Daemon shard executor, platform contract, workflow | Discovery and manifest conservation; Linux common group passes; original Darwin positive/negative cases run; Linux rejection and native-path smoke remain mapped; shared changes expand platform scope correctly |
| P3: duration and schedule optimization (partial) | Core/Daemon shards, file timing, required CI tasks, scheduled selection | Core eight shards/two workers, independent Daemon Linux/macOS shards, ordinary-entry exclusion, shared plans and timing reports implemented; hosted performance benefit pending. Daily deduplication/weekly macOS remains unimplemented and must satisfy success-evidence/platform-coverage rules |

Before implementation, classification and summary contract tests cover docs, local source, shared
contracts, unknown paths, labels, Draft-to-formal transitions, new platform files, upstream
failures, and unexpected skips. P2 may reduce macOS tasks only after the same candidate commit's
original coverage is verified on real Linux and macOS. P3 compares cumulative runtime and waiting
time for equal task sets before and after changes.

Keep a manual full-matrix fallback for the first switch. If classification is missing, native work
is skipped, or the quality gate turns green incorrectly, revert to the conservative full rules and
real macOS scope; repair classification and contracts before narrowing again.

## Open-source design references

- [Vitest CI (pinned commit)](https://github.com/vitest-dev/vitest/blob/f5dd99ed083ba9035f378438e7a9dc9c5ce1c674/.github/workflows/ci.yml#L148-L179): Linux carries the main matrix and macOS keeps special tasks. Borrow the division of labor, but verify Ling's native coverage and path propagation rather than copying a single smoke.
- [dorny/paths-filter (pinned release notes)](https://github.com/dorny/paths-filter/blob/f3360c560367c9daf72b88c0e6164162034c5721/README.md): emits path booleans, file lists, and matrices for job/step selection; PR mode still compares the whole diff to base. It provides no dependency graph and does not remove the cumulative impact of a large PR; Ling's classifier remains authoritative.
- [Nx affected](https://nx.dev/ci/features/affected): combines Git changes with a project dependency graph and consumers. Use its propagation model and success baselines without calling project-level selection precise single-test selection.
- [GitHub: skipped required checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks): explains top-level path filtering that leaves Pending, job-condition skips, and upstream failures—the basis for the summary gate.

## Local checks

These checks cover CI rules and classification only; they do not run the complete product suite:

```bash
corepack pnpm typecheck:ci-tests
node --test --test-concurrency=1 scripts/ci/*.test.mjs scripts/ci/*.test.ts
node scripts/ci/classify-scope.mjs --files='["packages/core/src/index.ts"]'
node scripts/check-markdown-links.mjs
node scripts/check-public-repo-safety.mjs
```

The following commands execute one real Daemon shard rather than merely printing an assignment;
they require build artifacts and the corresponding support platform:

```bash
node scripts/ci/test-shard-plan.mjs \
  --packages='["@ling-stack/daemon"]' \
  --output=.codex-artifacts/ci/test-plan.json
node scripts/ci/node-test-shard.mjs --suite=daemon \
  --shard=0 --shard-count=4 --concurrency=3 \
  --plan=.codex-artifacts/ci/test-plan.json \
  --report=.codex-artifacts/ci/reports/daemon-0.json
```

## Open items

- **Hosted platform-manifest acceptance:** explicit groups, conservation, and native-source
  constraints are implemented. Confirm the same candidate's Linux common group passes completely
  and the original macOS positive/negative cases actually run before publishing the platform switch.
- **Ten-minute target not verified:** Core's eight shards and Daemon platform division exist, but
  equal-coverage queue, preparation, test, total duration, and cumulative task minutes still need
  comparison. Local file timing cannot establish hosted speedup or cost reduction.
- **Main-CI schedule deduplication not implemented:** current policy runs the full matrix daily;
  CodeQL's scheduled baseline does not apply. Any future tiering or deduplication must satisfy the
  platform-coverage and success-baseline rules above.

These gaps do not block P1. Local P1 contract checks do not replace GitHub-runner acceptance or
prove native-platform tests passed; available runtime capacity remains controlled by account billing.
