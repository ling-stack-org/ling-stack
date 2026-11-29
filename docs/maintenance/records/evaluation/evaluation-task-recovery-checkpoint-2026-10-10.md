# H09 task/claim/recovery: Internal implementation checkpoint

The only implementation tree:`ling-e6-continuation/ling-stack`;branch `codex/e6-safe-continuation`。
Starting HEAD:`fcc47e2696c1f0926fc52903c063f8fcf33d87de`。
This record only covers the internal basis of the independent assessment task and does not represent the launch of H09 production or the completion of the overall goal.

## actual implementation

- Contracts/Core: independent model Task, Attempt, Result DTO and narrow Store port; added 158 sidecars.
- Semantic identity locks evaluation, freezes seven-field config digest, repeatOrdinal; complete artifact byte pins
  Reserved separately. Copying the artifactId or changing the order of the JSON keys cannot create a second task with the same ordinal.
- An independent Attempt/token is generated for each claim; the first admission and active settlement require exact double revision,
  owner/token and live lease. History replay only allows no-op, admission replay is required `mayDispatch=false`。
- Expiration before admission can be rescheduled with task/ordinal; unknown after admission can only be unknown, and cannot be automatically resent or count the unknown cost as 0.
- Three-party atomic submission of result, Attempt, and task terminal; DDL/marker/commit failure all rollback, BEGIN fails
  Do not rollback the caller transaction. result `authority=unverified`, do not write the old grade, and do not add promotion samples.
- Worker: register lifetime/controller first and then execute callback; configured wake first bounded recovery,
  absent executor zero read/claim/dispatch. shutdown closes access, abort owned adapter, etc. real drain,
  Suspend without risking idle. Read-only input has a full-tree budget and does not perform getters/toJSON.
- New index matching sort expression eliminates temporary full queue ORDER BY; does not pretend to be strict O(limit) examined work.
- Office fixed authored inventory can reach a new leaf by adding 7; it cannot fallback dist if digest, source changes, or source is missing.
  The actual manifest file is `apps/desktop/scripts/packaged-office-native-review-inputs.mjs`。

Existing rule scheduler, 137 grade unique/append-only, source terminal Run/Attempt, ordinary quota
and reported math retention. The new worker only has export, no production registration or executor injection.
The main Store only adds delegation wiring; new SQL, validation, mapping, migration and worker submodules.

## Saved RED and Borders

Receipt Catalog:`output/e6-20260928/`。

- `h09-task-public-contract-red-20261010.tap`: The old dist lacks 12 APIs, and 12 failed; it is a missing interface RED.
- `h09-task-exact-recovery-red-20261010.tap`: Old dist lacks exact recovery API; does not risk recovery semantics RED.
- `h09-task-worker-old-dist-red-20261010.tap`: The old dist lacks Worker export; does not risk shutdown logic RED.
- `h09-task-renew-fence-red-20261010.tap` → `h09-task-renew-fence-green-20261010.tap`：
  True old renewal fence defect, 0/2 → 2/2, green exit0.
- `h09-task-claimable-index-red-20261010.tap`: Old execution plan has temporary ORDER BY, 0/1 exit1.
- `h09-task-migration-focused-20261010.tap`: Index/DDL/marker/metadata Anti-drift 18/18 exit0.
- `h09-task-worker-dto-copy-reentry-red-20261010.tap` →
  `h09-task-worker-dto-copy-reentry-green-20261010.tap`: Stop when input is constructed after real admission,
  The original worker still calls the executor; the check is stopped immediately after the input construction is completed, 1 fails → 1 passes, and actual exit1 → 0.
- `h09-office-required-inputs-domain-red-20261010.tap` →
  `h09-office-required-inputs-seven-static-green-20261010.tap`: Fixed list missing → static1/1 exit0.
  This static result is not itself a complete esbuild, native or packaged GUI acceptance.

## final verification

Contracts/Core rebuild has exit0. Daemon's first tsc exit2 is to add the string/symbol type of copier
Narrowed errors, build-final exit0 after single point correction; no budget or data constraints were modified.

| Currently frozen source code verification | actual results | Receipts (all in the above output directory) |
| --- | --- | --- |
| Core focused Node22/24, including old evaluation/fixture | 111/111 each, exit0 | h09-task-final-node22/node24-20261010.tap |
| Worker focused Node22/24 | 36/36 each, exit0 | h09-task-worker-node22/node24-final-20261010.tap |
| Core+Worker joint Node22/24 | 87/87 each, exit0 | h09-task-joint-node22/node24-20261010.tap |
| Core full | 2692/2692，exit0 | h09-task-core-full-20261010.tap |
| Daemon isolated full | 3943/3943，exit0 | h09-task-daemon-isolated-full-20261010.tap |
| Desktop final full, including Office source-only matrix | 1998pass/3Windows-onlyskip，exit0 | h09-task-desktop-final-full-20261010.tap |
| Workspace CI typecheck scripts | WORKSPACE_TYPECHECK_EXIT=0 | h09-task-workspace-types-20261010.log |

Core/Worker focused, joint, Core full are all 0fail/cancel/skip/todo. The same harness independent review ultimately leaves no P1/P2;
This is not external Claude or production model acceptance. 21 copies of source code/tests are fixed to `h09-task-final-source-20261010.sha256`。

First Office source-only matrix359/359, Desktop1998pass/3Windows-onlyskip all exit0, but the fixture captured
The worker SHA is the old version before the input replication stopped checking. Therefore, it is retained as a historical receipt without risking the final source code evidence; the final Desktop
The rerun also contains the complete source-only matrix. The new 7leafSHA captured by three real esbuilds has been verified one by one to be consistent with the frozen manifest.
3998 runtime inputs、1162 authored workspace inputs、0 workspace dist inputs；native compiler/codesign
It is still synthetic, the bundle is not executed, and no formal approval or real GUI evidence is generated.

The first time the Daemon full command missed existing per-process isolation, the default workspace triggered an old delegation marker conflict.
It has been verified and only terminated this round of PID19009/20635, session17080 actually exit1 and does not have a complete suite footer;
`h09-task-daemon-full-20261010.tap`Only failed runs are recorded, not full results or H09 regression defects.
Then use the existing `t13b-test-process-isolation.mjs` Run again with the new mktemp directory;
The old database was not modified to resolve the failure, the data was not deleted, and the migration verification was not relaxed. The final isolated Daemon/full has received the real
Final state: 3943pass, 0fail/cancel/skip/todo,`DAEMON_FULL_EXIT=0`;Isolation directory
`/private/tmp/ling-h09-daemon-full.iGWrcH`. session2268 has ended and will no longer be polled or executed repeatedly.

Subsequent full commands must retain isolation (this snippet only reproduces the command and does not promise executed results):

```sh
isolation_root=$(mktemp -d /private/tmp/ling-h09-daemon-full.XXXXXX)
LING_T13B_TEST_PROCESS_ROOT="$isolation_root" \
  node \
  --import ./output/e6-20260928/t13b-test-process-isolation.mjs \
  --test --test-concurrency=1 --test-reporter=tap packages/daemon/test/*.test.mjs
```

This simultaneously isolates `LING_STACK_HOME` and default workspace; just setting a shared temporary home is not enough to guarantee
Each test process uses an independent workspace. Test directories are retained until receipt confirmation, user directories are not deleted broadly.

## Not yet enabled and pending selection

Internal foundation has no new pending selections. The user has subsequently identified QA cases/desensitization products only, Host verified local user
Explicitly submit and correct withdrawals, and delegate Provider/model/budget decisions to implementers; do not ask these answered policies again.
Initial selection batch3/rolling 24h12 real request attempts, single fixed isolation QAworkspace stable quota, first version retry0;
The complete input is estimated to be 8k plus bytes hard boundary, and the output1k requires wire verification. The price is unknown and the amount is not declared.
These are next slice policies, not the current worker's quota enabled or real producer. Existing Pi diagnostics are logical stream
Rather than HTTP times; the existing Desktop token does not prove human identity; the OS confirmation helper is not currently producing composition.
Therefore, the next chain still needs to complete the real model transport/provenance/independent quota, payload-bound OS manual confirmation/
append-only correction-revoke, explicitQA enrollment/terminal atomic enqueue; human does not enter the automatic queue.
Provider D1 A is completed and only answers the credential observation isolation, not these policies, nor the H10 root budget.

Official Office review row/isolated Keychain, Mobile actual native compile/sign/install, new macOS packaged
Category 12 cases are still pending. Controlled executor/SQLite reopen and synthetic native matrix are not evidence of this.
External Claude review is only attempted once, authentication is unavailable; independent review with harness does not risk cross-model review.

The root checkout has not been changed; the independent writer WIP has not been changed or staged. Its diff SHA256 keeps
`312530d527ff7d209c8c281de4bc17e27261bfb7d15358a9006a281dc59e43db`。
The foundation has been saved locally as `7e6fb06f`, 24paths, 3285insertions/6deletions, after submission the index is empty and only
Independent writer WIP. No push/PR/merge. The subsequent producer design/source code is a new unverified slice and does not cover the receipt of this article.
