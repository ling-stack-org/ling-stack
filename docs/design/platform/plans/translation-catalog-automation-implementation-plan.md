# Translation catalog automation implementation plan

Date: 2026-10-28. Status: Implementing plan.
Contract: [Translation Directory Automation Solution](../translation-catalog-automation.md)

## slice

1. **Universal PR selector**: Added `scripts/ci/automation-pr.mjs` and `scripts/ci/automation-pr.test.mjs`, covering normal selection, no matching, multiple matching, cross-repository, non-App author, illegal JSON and other failed closure paths.
2. **PR in-complement translation workflow**: Added `.github/workflows/translate-pr-catalogs.yml` (trigger path, same repository guard, App verification and token casting, import + translation, conditional submission push, concurrency group by PR).
3. **Daily back-up workflow**: Added `.github/workflows/sync-translation-catalogs.yml` (scheduled + manual, main only, fixed branch `automation/translation-catalogs`, selector positioning unique PR, `--auto --squash --match-head-commit` automatic merge).
4. **Workflow Contract Test**: Add `scripts/ci/translation-workflows.test.mjs`, use simulated `gh`/`git` executable file to actually execute key shell steps: exit safely when there is no diff, submit as App identity when there is diff, selector rejects the exception PR list, fork PR guard does not execute, trigger path and submission path do not intersect.

## verify

- `node --test scripts/ci/automation-pr.test.mjs scripts/ci/translation-workflows.test.mjs` All green.
- `git diff --check` is clean; PR CI is all green.
- Actual test after merging: The test PR triggers automatic supplementary translation and turns green; `workflow_dispatch` successfully ran the empty workflow.

## hard boundary

- Uncommitted files from other branches and other sessions are untouched; only `git add` the new files listed in this document.
- Do not modify `provider-model-catalog-pr.mjs`, `sync-provider-model-catalog.yml`, `ci.yml`.
- No new GitHub App or secret; reuse `MODEL_CATALOG_APP_CLIENT_ID` / `MODEL_CATALOG_APP_PRIVATE_KEY`.
- Commit authorship uses the repository convention (gansx).

## Revision of slices (2026-10-28, zh-CN draft automatically completed)

1. Extract the `google-translate.mjs`, `web-locale-sources.mjs` shared modules and reuse the two existing scripts.
2. Added `draft-missing-chinese.mjs` + `test/draft-missing-chinese.test.mjs` (no network stub, idempotent, placeholder/null value fail-closed).
3. Two workflows plus draft step and expanded commit scope; PR workflow plus draft checklist comments (failure downgrade warning).
4. `check-i18n.mjs` Notch downgraded to informational output.
5. `translation-workflows.test.mjs` Add draft order, submission scope, comment downgrade assertion.
