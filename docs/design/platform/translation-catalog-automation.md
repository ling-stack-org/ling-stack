# Translation catalog automation solution

Date: 2026-10-28. Status: **Implemented (#608), zh-CN draft auto-completed to 2026-10-28 revision.**

Source: User review dialogue (whether the translation pipeline can be made into a repository CI/workflow, refer to the model directory synchronization task). After this article is finalized, the implementation and acceptance of translation catalog automation will be subject to this article.

## 1. Background and current situation issues

The repository's translation pipeline is four-stage:

1. Source copy: `apps/web/src/i18n/locales/en-US.ts`, `zh-CN.ts` and `packages/localization/catalogs/additional-source.json`, `additional-zh-CN.json`.
2. `catalog:import-legacy`: Import the TS source and additional JSON as `catalogs/en-US.json`, `catalogs/zh-CN.json` (with assertions to prevent copy loss).
3. `catalog:translate`: Using en-US as the source, incrementally completing 53 target languages via Google's free translation endpoint (reusing unchanged entries by sourceHash, protected token and placeholder verification, atomic writes).
4. `catalog:check` (CI must run): Verify key integrity, sourceRevision/sourceHash freshness, and placeholder consistency in all languages.

Current pain points: Steps 2 and 3 are manually performed by the author locally. If a run is missed, situation #599 will occur - the translation integrity check of PR is red, and it is necessary to manually run the translation of 55 languages and then push the commit, which takes dozens of minutes to go back and forth.

## 2. Goals and Principles

Goal: After the source copy changes enter the PR, the robot automatically completes the import and incremental translation and submits the results back to the PR branch, and the CI automatically turns green; the drift on the main is automatically opened and merged with PR by the daily bottom-up task. The whole process does not require the author to run the translation script locally.

in principle:

1. Translation quality control is not relaxed: all verifications (placeholder, protected token, non-empty, consistent sourceHash) use the existing script, and the machine translation result must pass `catalog:check` before it can be submitted.
2. Write permissions are minimized and fail-closed: reuse the installed model directory GitHub App (contents + pull-requests write permissions). When the App configuration is missing, it will fail directly and will not fallback to GITHUB_TOKEN push.
3. Do not trust fork code: only PRs from the same repository branch will be automatically written back; fork PRs will be skipped and manual guidance will be given.
4. No loop: The commit submitted by the robot only touches `packages/localization/catalogs/*.json`, is not within the trigger path, and will not wake up itself.

## 3. Plan

### 3.1 Automatic supplementary translation within PR (main link)

New workflow `translate-pr-catalogs.yml`:

- Trigger: `opened / synchronize / reopened / ready_for_review` of `pull_request`, path filtering to only four true source files (two TS locales, two additional JSON).
- Guard: `github.event.pull_request.head.repo.full_name == github.repository`, only executed in the same repository branch; the whole job of fork PR is skipped.
- Steps: checkout PR head (does not persist credentials) → Verify App configuration → Cast repository-level App token → Run `import-legacy-web-catalogs.mjs` and `translate-catalogs.mjs` → Only if `catalogs/*.json` has a diff, commit as App bot and push to PR head branch.
- Concurrency: Group by PR number, `cancel-in-progress: true`, new push cancels old translation.
- Time limit: 20 minutes (typical increments are dozens of keys × 53 languages, measured in minutes).

### 3.2 Daily scoops (auxiliary link)

New workflow `sync-translation-catalogs.yml`, structure aligned with `sync-provider-model-catalog.yml`:

- Trigger: daily timer + `workflow_dispatch`; only runs on main.
- Steps: checkout main → App token → Import + Translate → If there is diff, push to the fixed branch `automation/translation-catalogs` → Use the PR selector script to find the only App self-built open PR of the branch (create it if it does not exist) → `gh pr merge --auto --squash --match-head-commit`.
- This PR goes through normal CI and ruleset access control (required inspection + review thread), CI is triggered by the App identity, and no manual approval workflow is required.

### 3.3 PR selector reuse

Added new general script `scripts/ci/automation-pr.mjs` (a generalized copy of `provider-model-catalog-pr.mjs`, parameterized branch name and App slug, de-business error message), supporting `*.test.mjs`. The original model directory scripts remain unchanged to avoid expanding the impact.

## 4. Security Analysis

| Risk | Mitigation |
|---|---|
| fork PR injects malicious translation scripts to defraud write permissions | Skip the same repository guard directly; the author of the same repository already has write permissions, so the risk does not increase |
| App private key leakage scope expands | Use the existing secret without adding new credentials; all steps are `persist-credentials: false`, only inject in the push step |
| Robot self-triggering loop | The trigger path and the submission path do not intersect; the concurrent group is in trouble |
| Machine translation errors enter main | `catalog:check` is part of the required inspection of CI; daily PR also passes complete access control |
| Google endpoint current limiting | The script comes with exponential backoff (10 retries); failure only affects this run and can be rerun manually |

## 5. Acceptance criteria

1. The contract test between workflow and script passed under `node --test scripts/ci/*.test.mjs` (including simulating the gh/git executable file to actually run the shell step).
2. The PR CI of this repository will be merged after it is fully green.
3. After merging, use a test PR to change `en-US.ts` for verification: the robot automatically submits the translation commit → the translation integrity check turns green; then close the test PR and delete its branch.
4. The daily bottom-up workflow is visible and enabled in the Actions list, and the manual `workflow_dispatch` empty run is successful (safe exit when there is no diff).

## 6. Non-target

- No manual review process is introduced, and translation suppliers are not evaluated/changed.
- Does not change any criteria for `catalog:check`.
- No automatic writeback is provided for fork PRs; fork authors still run `catalog:translate` locally as directed by CONTRIBUTING.
- Do not refactor existing automation scripts such as `provider-model-catalog-pr.mjs`.

- --

## 7. Revision (2026-10-28): zh-CN missing drafts are automatically completed

### Background revision

The original solution assumes that en-US/zh-CN are both carefully written by humans, so `check:i18n` hard fails for "en yes zh no". In the actual workflow, both types of source copy are generated by the agent. The lack of zh is due to negligence rather than attitude, and is inconsistent with the machine-backed behavior of the other 53 languages.

### Revision content

1. Added `packages/localization/scripts/draft-missing-chinese.mjs`: Find the key "English source exists, Chinese source does not exist" (covered by both TS dictionary and additional JSON containers), machine-translate the zh-CN draft through the same Google endpoint, do the same placeholder/protected token/non-null verification as the main translation, and then write back the **real source file** (TS dictionary key appended to `zh-CN.ts` root; additional-only key written `additional-zh-CN.json`). After the draft enters the source file, the import, parity check, and PR review are treated as normal content.
2. Both workflows run draft scripts before import; the submission scope is expanded to `zh-CN.ts` and catalogs. When the robot pushes zh-CN.ts, synchronize will be triggered again. This run will converge without a diff exit and does not constitute a loop.
3. After the PR workflow is pushed, it attempts to use `gh pr comment` to list the key list of this machine-turned draft for manual polishing; when the comment permission is unavailable, it is downgraded to a warning, which does not affect the main process.
4. en/zh gaps for `check:i18n` (`englishOnlyKeys`, `missingChinese`) downgraded from hard fail to info output; duplicate keys remain hard fail.
5. Shared module extraction: `google-translate.mjs` (endpoint call), `web-locale-sources.mjs` (TS dictionary and additional parsing), `translate-catalogs.mjs` / `import-legacy-web-catalogs.mjs` are changed to reuse, and the behavior remains unchanged.

### Definitely not to do

- Do not handle the direction of "only Chinese but no English" (when en is missing, import will fall back to the original text of key, which has been the case historically).
- Do not permanently mark bot drafts; visibility depends on bot commits and PR comments.
