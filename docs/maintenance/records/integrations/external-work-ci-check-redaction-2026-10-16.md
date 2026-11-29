# B009: Check-run fault facts are uniformly desensitized before parsing and persistence.

Status: Root has confirmed the valid first RED (9 items 1 pass / 8 fail, actual exit 1), single file product repair completed.
fresh Core build, dedicated 9/9, four complete files near 82/82 all actual exit 0, zero failures/cancels/skips.
Non-implemented narrow review b009-a09-independent-narrow-review-20261016.md No confirmation residue, approved=false.
This item does not enable or query the main CI, and does not replace the real App or the entire package acceptance.

## Current reachable chain and root cause

1. Actual Daemon POST `external-work/ci-triage.ts:123–134` use
   `resolveExternalGitHubToken` Read this valid secret and then pass it to Core `githubToken`。
2. Core `external-work-ci-triage.ts:199–205` passed to adapter `listFailures.token`;However
   `149` call `buildCheckRunFailure` No token is passed.`658–695` on the original check output
   `parseLogEvidence`, retain the original command /path and `raw.checkRun`, only logExcerpt does token-less desensitization.
3. `createTriageRecordForFailure:297–329` Only desensitize the normalized artifact and still retain the original
   `failure`, firstFailingCommand/reproductionCommand/suspectedSourcePath to Store.
   `external-work-ci-triage-store.ts:26–135` Writing fields as is and failure_json, mapper reads it as it is.
4. `buildCiTriageSummary:526–547`、`buildCiFixTaskPrompt:498–522` Write a summary of these original fields,
   task/prompt artifact。`buildExternalWorkCiTriageView:243–257` vs actual POST/list/detail
   handler reuses Store facts, shared `writeJson` Direct JSON.stringify, no post-desensitization.
5. workflow-job in `594` After using this token to desensitize the log and then parse it, it is a clear and normal counter-evidence; it cannot be
   B009 summarizes that any CI logs, automated commands, or real user credentials have been compromised.

## Minimum Product Boundary (implemented)

- Core check builder receives this token and first uses the existing `redactSecrets` Desensitization complete check/output,
  Then parse the command/path; the safe raw and safe derived fields are from the same projection. Not only add filtering to the normalized/log file.
- Use the same safe candidate at the write boundary of the new record and hand it over to artifact, summary, Task,
  Store; prevents a sink from re-referencing raw input. Store and HTTP serializer should not create their own set of token rules.
- Keep original command/path diagnostics, failureKey, idempotence, head validation, limited entries, and excerpt caps.
  The path containing secret cannot continue to be the original plaintext path; the legal ordinary path is still accurate. Secrets are not restored for diagnostics.
- No new tables/services, no reading of real credentials, no migration or cleaning of user history, no starting of Runner, no changes to approval or GitHub
  mutation threshold. Repeated projections of newly written rows/later creation of the Task should continue to be safe.

Now duplicate branch `209–222` Directly reuse existing records. This time only the newly created rows after repair will be verified; if they have been saved in the past
The raw history is not automatically cleaned, and new writes cannot be used to claim that history leaks have been eliminated. The real historical processing is not in this time
Authorization scope, do not modify daily database silently.

## Freeze test-only candidates

`packages/daemon/test/external-work-ci-redaction.test.mjs`, 9 items:

- 3 adapter cases: secret-shaped command, current non-universal mode dummy token, secret-shaped path.
  Use the real adapter/check parser to check the complete candidate (including raw) instead of just looking at logExcerpt.
- Follow the same three cases as triage→SQLite→artifact→Task: createTask=false first, then repeatedly request creation
  Task, the last idempotent request; checks the real SQL line, reopens the Store, all artifact contents, and returns the complete projection.
- 1 large output: bounded log retains an upper limit of 64,000, and legal commands/paths at the end can still be diagnosed.
- 1 workflow-job positive example: along the path of original desensitization and then parse, legal commands /path, summary/task/Store
  All retain correct behavior.
- 1 real Node loopback HTTP → production POST/list/detail handler → real Store/mapper test; by
  fixture SecretResolver Returns the known dummy, reading the real WORKFLOW.md. GET no longer requests GitHub/secret,
  Therefore, you cannot rely on GET to temporarily read credentials to mask insecure persistence.

All secrets are synthetic fixtures with clear source code. GitHub fetch for precise URL/method whitelist offline
Protocol double, does not delegate to the network; the only socket is the test's own loopback handler. SQLite/artifacts/WORKFLOW
All in explicit temporary root, storage configuration HOME/env-free, no default Store, daily data or real apps.
The safe assertion aggregates tainted sink names and does not mistake dummy plaintext for real leak evidence. The code has no skip/todo,
Do not modify the existing test gate; successful execution must be reported after the first run of Root, and passing cannot be predicted.

Neither this document nor the test-only author implemented the product fix; the final independent review must be completed separately by someone who did not implement the product change.
Pending determination: New write repair does not require new user decisions; real historical data cleaning is clearly not in this item, and does not pretend to have been processed.
