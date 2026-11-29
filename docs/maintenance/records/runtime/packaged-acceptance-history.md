# Packaged Acceptance History

Status: consolidated historical record
Owner: repository maintainers
Document type: dated runtime and integration history

This document consolidates the runtime acceptance handoffs, progress snapshots, and main-branch integration records that described one continuing delivery stream. The detailed evidence is retained below in snapshot order. Current behavior and delivery state belong to the owning design contracts and Implementation Status.

## Source Snapshots

### packaged acceptance checkpoint landing and continuation — 2026-10-07


## Superseding readback — 2026-10-08, main7b

The current local checkpoint has integrated main `7b266981` through normal
merge `8bf22b9b`. PR #516 is now merged, with complete Undici 7.30.0 manifest
and lock coverage; #517 was closed by the bot. #520's current diff is Lucide
lock-only, not the removed major cohort. The cloud CI workflow is disabled
by its owner; do not enable it or call absent checks a product CI pass.
The signing admission fix and five-file Desktop source-pin/test correction
are saved locally as `38af2f29` and `97500855`, unpushed. Fresh Desktop Node
full is 1863 tests / 1860 pass / zero fail or cancellation / three actual
Windows platform skips. The original failing full receipt is preserved.
Fresh main7b Daemon full completed 3600/3600, zero fail/cancel/skip/todo,
before starting the independent H09 shadow report slice.
See [the current signing-input checkpoint](../integrations/office-packaged-signing-input-checkpoint-2026-10-08.md)
for exact evidence, the failed CSO admission and remaining Keychain/Office/
packaged gates. The earlier live snapshots below are historical, not commands
to repeat. No release or new packaged GUI acceptance is implied.

## Live continuation update — 2026-10-08

The earlier #518-open/close-plan snapshots below are historical. GitHub now
confirms #518 merged at `6d8ae30c`, contained in remote main `8335905a`.
Shell-quote 1.12.0, locked MCP SDK 1.32.0 and runner-pi Undici 7.29.1 are
covered. The aggregate still has its unstarted payment failure; this is not
an all-GREEN CI verdict or a merge performed by this continuation.

Dependabot automatically closed #512–514 and #517 and removed their head refs.
This continuation performed neither action. #516 is now a new Undici 7.30.0
upgrade, not the old covered 7.29.1 change, so it remains open. New #520 is not
approved for major migration. Do not replay the old close authorization.

Recovery pagination and scheduled ownership/phase admission are implemented
and pass fresh **52/52** combined regressions, the original **96/96** broader
neighborhood, all **18** workspace typechecks and Daemon build. The full
Daemon suite also passed **3600/3600**, zero fail/skip/cancel/todo. These are
checkpoint-base receipts, not certification of newly integrated dependencies. See
[the recovery checkpoint](../evaluation/evaluation-recovery-discovery-checkpoint-2026-10-07.md)
for original failures, the canonical Task fixture correction and exact limits.
The new remote Core test-fixture optimization does not modify Office production
code; missing-parent V2, source-review/signing and macOS packaged gates remain
open. Overall contract gate/implementation stages, U/T and Harness remains active, without release.

Recovery was subsequently saved locally as `1bb3022a`, and verified main
`8335905a` normally integrated as `13552478`, without conflicting paths.
New-graph frozen install, 18 available build scripts, 18 typechecks and license
policy pass; fresh Core full **2413/2413**, Runner full **249/249** and Daemon
affected **212/212** all pass with no skips/cancellations. These are local-only
commits, not a new remote PR/merge or a signed/macOS GUI verdict. The earlier
Daemon 3600/3600 receipt remains explicitly pre-integration.

## Scope and user decision

Implementation stays in `codex/e6-safe-continuation` in the dedicated packaged acceptance worktree.
The root checkout and unrelated WIP are not implementation inputs.

The user requested landing the accumulated implementation, inspecting the other
open PRs, and then continuing the active contract gate/implementation stages, U/T and Harness goal. The user
explicitly accepted **checkpoint landing without a release**, while the Office
missing-parent creation limitation remains open. This is not acceptance of
failing CI, automatic source approval, or a claim of completed GUI acceptance.

Pre-repair PR #507 source head: `56cfc5df386467a79895c108fafd9a4f4cdb023f`.
Observed base: `9f54053e9ce36d10350bf2affd5fcdb694be56b6`.
At this boundary the accumulated diff was 1623 files, 206881 insertions and
12121 deletions, with 138 commits not in that base. The latest nine-file
source-input checkpoint is not the size of the accumulated work.

## CI evidence and repair boundaries

The branch subsequently integrated `main@69ed481a` (#511) through a normal merge.
Conflict resolution retains Node 22.22.1, four real macOS daemon shards, Linux
fail-closed contracts, the real macOS helper/Seatbelt lane and bootstrap evidence.
The new workflow contract tests retain all nine aggregation lanes, scanner
boundaries and unique step IDs; duplicated `policy` steps from the automatic
merge were removed. Local combined CI/scanner contracts pass 138/138 with zero
failures, cancellations, skips or todos. Markdown and public-safety checks pass.
This is local merge-integration evidence, not a remote complete CI result.

The next main update `328bb10a` (#515) is also integrated. Long-running Linux
and macOS jobs now honor cancellation; the quality gate still executes and
rejects incomplete evidence. The combined CI/scanner contracts pass 139/139.

PR #507 was moved from Draft to Ready to execute its complete CI tier.
Run `37578906324` executed real runners: common checks, dependency policy,
build, typecheck, unit/Web checks, Linux contracts, the real macOS helper and
Seatbelt lane, and daemon shards 1 and 3 passed. Daemon shards 0 and 2 failed;
the aggregate failed, and the run's final overall conclusion was `cancelled`.
It is **not** a complete CI pass. Its raw failure logs remain in the local packaged acceptance
evidence directory; neither cancelled status nor subsequent results erase them.

Three failing daemon leaf cases were identified:

| Case | Root-cause boundary | Required repair evidence |
| --- | --- | --- |
| Original Office composition export contract | The module added fixed lease guards and an original-store runtime reader; the old exact export assertion omitted them. | Exact exports, fake/clone/getter/proxy refusal and no raw custody access remain asserted. |
| Protected Host source hooks | A captured prepared-binding check now rejects manufactured flags earlier than the older preparation check. | Assert the precise earlier error and zero physical/native launch for every refusal; do not accept arbitrary errors. |
| Real Office SDK bytes through SQLite effects | The V1 SDK publication fixture implicitly created missing directories after directory creator admission had moved behind verified authority. | Keep real SDK bytes, SQLite effects, hashes and closure assertions in a clearly existing-directory fixture. Missing-parent creation remains a separate open product gate. |

The daemon dependency graph was freshly rebuilt using Node 22.22.1 before the
targeted repairs. Final repair and complete CI results must be tied to the new
PR head; the old run and the source-input 400-test neighborhood cannot certify
that head on their own.

Root then ran all three repaired files together: **55/55 passed**, with zero
failure/cancellation/skip/todo. Independent owner neighborhoods were 100/100 for
the two authority/source-hook repairs and 209/209 for the writer/resource/replay
boundary. These overlap and are not added together. Production source was not
changed by these repairs. Markdown checked 298 files, public safety checked 4334
files, and whitespace checks passed. Complete hosted CI remains necessary.

## Other PR: dependency compatibility

PR #509 at `aec024d06cc156840dcd14d2bf77369d6f334fbb` had two actual CI root
failures: Mermaid 12 introduced an EPL-2.0 dependency rejected by existing
policy, and OfficeParser 8 removed the synchronous `toText()` API still used
by Ling. Expo 58 also required a native/module cohort different from the
unchanged Expo 57 modules and React Native version in that PR.

The dependency repair uses a separate worktree. It retains compatible upgrade
candidates while keeping Mermaid 11, OfficeParser 7.8 and the then-current historical Pi 0.84 dependency snapshot, and the Expo
57 / React 19.2.8 mobile cohort. Mobile explicitly pins React DOM 19.2.8 as a
development-only peer so optional Expo tooling cannot resolve a mismatched React
DOM 19.3 peer or add a web runtime dependency to the native-only mobile contract.
That Pi 0.84 reference is historical; the current source tree pins both Pi packages to 1.1.0. The shared conversation React package explicitly pairs its React/React DOM 19.3
development peers; the original dependency PR otherwise resolved a mismatched
React 19.3 / React DOM 19.2.8 pair and crashed eight UI test files.
Existing security overrides and patches remain unchanged. The major upgrades
are not claimed implemented; accepting EPL or migrating SDK/native APIs requires
their own review and tests, not a policy bypass.

## Open work after checkpoint landing

This list records the original checkpoint boundary. Item 4 below is now
implemented and verified by the recovery checkpoint; do not restart it.
Items 1–3 remain product/release gates. Independent H09 shadow calibration
is still open in the [evaluation gap closure plan](../../../design/platform/plans/evaluation-gap-closure-plan.md).

1. **Office missing-parent creation remains functionally blocked.** The original
   production route selects the V2 chain for missing ancestors. Missing reviewed
   native artifacts or unknown controlled-actor coverage reject before native
   write admission. Do not fall back to recursive legacy creation to hide the
   limitation. The existing-directory SDK positive is not this product test.
2. Finish controlled Keychain actor coverage, independent vendor/toolchain/SDK/
   default-signer review, actual production source approval and final signed
   App/ZIP/DMG validation. No production approved row is created by landing.
3. Finish the same-package Electron/CLI/MCP formats, Core lease barriers and the
   remaining twelve-category macOS Computer Use acceptance with actual package
   identity, screenshots, lineage and `simulation=false`.
4. **Harness recovery pagination:** the new recovery coordinator reads the same
   first 500 scheduled continuations and first 500 stale work units each scan.
   Skipped rows do not advance discovery. A cancelled Run can leave a prepared
   scheduled continuation that permanently occupies this prefix; enough such
   rows can starve a later eligible continuation. This affects explicitly enabled
   continuation recovery, not the default `off` mode. Repair bounded discovery
   with stable cursors or fenced retirement; keep existing admission checks and
   test more than 500 rows, duplicates, cancellation and restart.

Completed source-input/DMG checks, duration formatting, R03 and accepted right-side
UI repairs are not restarted unless a concrete new regression requires it.

## Landing result

PR #507 was normally merged at `097fecf41b9b446d12507a92d6fde49c30cad147`
on 2026-10-07. Independently read PR merge metadata and remote main matched.
The exact head `9095046fe14f521843fcdf84484bcaf5a8a114d9` passed all 13 jobs
of complete hosted CI run `37601272795`. No administrator bypass, force push,
history rewrite, release, or production source approval was performed.

Dependabot subsequently closed #509 and deleted its remote branch, then opened
#516 and #517. The timeline identifies `dependabot[bot]`, not this task, as the
actor. All authored compatibility repairs and ancestry are preserved in the
human-maintained successor #518. Its final head is
`3e90887a4f66d2ca936988102bc9596a785172a6`; the seven-file package/lock diff
also includes the compatible Undici 7.29.1 patch and its generated lockfile.
Main's source, `diff` dependency, runtime policy and CI settings remain intact.

The preceding combined baseline passed frozen install, license/security,
workspace build/typecheck, 921 UI/Runner/Mobile tests and 161 Office SDK/MCP
tests. Its hosted CI `37604911694` passed all 13 jobs at `4333d73a`. The final
Undici patch separately passed frozen install, Runner build/typecheck and
249 Runner tests, license and dependency-security regressions.

**#518 remains unmerged.** At final head, run `37608185769` executed and passed
all 12 validation jobs, including Unit/Web, four real macOS Daemon shards,
helper/Seatbelt and Linux contracts. Its aggregate quality job `112756258578`
failed before execution: `runner_id=0`, no steps, and the official annotation
states account payments failed or the spending limit needs increasing. The
overall run is **failure**, not green. Restore account availability before
rerunning only the failed aggregate; do not loop reruns or bypass this gate.
No failure log exists for that unstarted job; saved job metadata and annotations
are the actual receipts.

After #518 passes and actually merges, independently verify main and the locked
shell-quote 1.12 / MCP SDK 1.32 / Undici 7.29.1 coverage, then close #512–514
and #516 as authorized, without deleting branches. Retain #517 for major
migration: its real CI rejects elkjs/EPL-2.0 and Pi 1.0 API compilation. Those
major upgrades and all Dependabot security alerts are not claimed completed.

While awaiting that gate, a focused 501-row, equal-timestamp SQLite WorkUnit
pagination regression reproduced the existing repeated-first-500 discovery
defect. It is an original RED, not an implemented pagination repair or Daemon
dispatch/packaged acceptance proof. The bounded fair-recovery plan remains the
next implementation, followed by the still-open Office and macOS gates above.

The dedicated packaged acceptance worktree fast-forwarded to checkpoint main; the root checkout
and unrelated WIP were not changed. The checkpoint is not a deployment, product
release, completion of Office creation, or completion of the active goal.

### packaged acceptance implementation checkpoint — 2026-10-19


Historical backup record. Its then-pending implementation/main-integration
statements are not current status. Continue from
[the 2026-10-22 acceptance checkpoint](packaged-runtime-acceptance-status-2026-10-22.md)
and `output/e6-20260928/CONTINUE-HERE.md`; preserve the original evidence below.

## Purpose and scope

This is a user-requested source backup, not a release or an acceptance verdict.
It preserves the current implementation, tests and unfinished work on
`codex/e6-safe-continuation`. No main integration, history rewrite, version bump,
package build, QA approval or publication is part of this checkpoint.

- Parent commit: `c1618558bd96150b6e9bd76c93651aa84c322b8f`.
- Latest observed remote main: `912e3e8e835f68a0d62161e3d5694ce9f9f7c6cb`.
- Main's new native execution engine integration (#564) is not integrated here.
  It overlaps 20 of the 66 tracked working-tree changes. Same-file overlap is
  not proof of a merge conflict, but requires controlled integration and tests.
- The pre-note checkpoint contains 66 tracked changes and 15 new source,
  test or design files. Its SHA-256 manifest also covers this status note.
- The untracked Daemon crash report is intentionally excluded and retained
  locally. Ignored output logs, local QA databases, credentials and build
  artifacts are not added to Git.

## Preserved work

- Atomic required-question continuation admission, owned resource recovery,
  durable Run-event publication, deferred mirror I/O and restart handling.
- Channel workflow-step canonical system input, answer-continuation context
  stamp inheritance and regressions for retry-generation ownership,
  source-less dispatch and missing canonical parent lineage.
- H09 task-worker composition and associated recovery/startup wiring.
- H10 pure budget/deadline/price authority and complete Run ancestry helper,
  together with the frozen Codex cross-check and delegation-writer design.
- Desktop bundled-plugin staging and Office source-input/publication checks,
  plus the related existing runtime, approval, skill and regression changes.

## Evidence and limits

Historical results apply only to their original consumed inputs. They do not
prove that this entire checkpoint, or the future main-integrated tree, passes.

- The earlier mirror-recovery tree passed Core 3561/3561 and Daemon
  5341 passed / 0 failed / 6 skipped. These runs predate subsequent changes.
- The pure H10 authority had a fresh scoped 63/63 result and independent
  scoped review, including 15 authority tests. This is not a ledger or Host
  authority implementation verdict.
- The Run ancestry helper originally passed 16/16. A subsequent prototype
  rejection fix and two additional regressions produce a current inventory
  of 18 tests; the current 18-test GREEN is still pending.
- The scripted Pi SDK / real Host / temporary SQLite channel Q1 passed before
  the later retry-owner edits. This is not a live external Provider or packaged
  GUI result, and not independent parallel-participant execution proof.
- Retry-generation, source-less workflow and missing-parent regressions had
  valid RED results. Their current in-progress repair requires a fresh build,
  GREEN and review. It is preserved here without claiming completion.
- Q2 combined real HTTP SSE reconnect and fresh-Daemon restart acceptance
  remains incomplete.
- Office `approved=false` and `contentReviewComplete=false` remain unchanged.
  This backup authorizes no fresh package, signature or release.

No build, behavioral test or GUI acceptance is claimed by the act of creating
this backup. Snapshot/hash checks and a credential pre-push guard protect the
backup operation, not product correctness.

The staged whitespace check reports two Markdown hard-break line endings and
one existing extra blank line at EOF. This backup preserves those source bytes
instead of performing unrelated formatting edits.

## Continuation order

1. Preserve and verify this checkpoint locally and on its remote branch.
2. Integrate remote main without dropping either side's work; review the
   native-engine, execution, recovery, approval and storage seams.
3. Finish the current canonical-input repair; run its targeted regressions,
   the current 18 ancestry tests, Q1/Q2 and affected integration checks.
4. Continue H10 durable root admission, Host authority custody, reservation,
   settlement and writer; then H11/H12. Dynamic child production remains off
   until its actual execution/recovery/completion gates pass.
5. Continue the existing H09, T13B, Office delta-review/approval and fresh
   macOS acceptance work. The overall contract gate–packaged acceptance goal is still active.

Main CI remains intentionally disabled by the user. gstack upgrading and
Windows execution are outside this checkpoint's scope.

### packaged acceptance completion execution — 2026-10-19


This is the active execution ledger after checkpoint `15d944ae8fe041bd27de2d2c9968249ffb93655c`.
It does not replace historical receipts or grant QA/package approval.

## Boundaries

- Sole implementation tree: `ling-e6-continuation/ling-stack`, branch `codex/e6-safe-continuation`.
- Preserve the remote checkpoint and both sides of main integration; no reset, clean or forced push.
- Root alone builds/tests shared Core/Daemon outputs. Agents own disjoint source/test files.
- Main CI, Windows and gstack upgrades remain out of scope.
- No daily databases or private conversations in QA/evaluation. Use temporary stores and redacted dedicated QA cases.
- No fresh Office package before independent delta review and the user's approval of the specific review record.

## Execution order and actual status

| Workstream | Current status | Completion evidence required |
| --- | --- | --- |
| Main integration | `origin/main@912e3e8e835f68a0d62161e3d5694ce9f9f7c6cb` merge in progress; 14 conflicting files resolved as candidates | fresh affected build/tests, independent seam review; preserve Pi and native execution contracts |
| Required-question recovery | fresh Q1/Q2/U03 and publication-lineage combination GREEN (26/26); packaged GUI pending | fresh package and corresponding real GUI cases; later execution changes require targeted regression |
| H10–H12 | durable budget/claim/start, interrupt/resume and atomic evidence candidates implemented; original Host composition and Run/TerminalReport barriers being connected; dynamic producer off | fresh validation of production admission/Provider ledger, real child execution/control/recovery and atomic fan-in |
| H09 evaluation | worker/composition foundations present | current combination regression/review, bounded real-model QA pilot, packaged local-user authentication |
| T13B | lifecycle combination GREEN 100/100 after stopAll repair; fixed-corpus performance exposed foreground contention, production scheduler repair awaiting fresh rerun | independent review and unchanged-threshold fixed-corpus performance receipts |
| Office/macOS acceptance | historical full read complete; current delta approval absent | current closure inventory, independent delta review, user approval, fresh package and 20 real GUI cases |

## Integration decisions

- Keep main's strict startup-loss Attempt/audit validation and local pre-ACK question receiver recovery.
- Keep local idempotent approval projection/post-commit recovery, route native decisions through the native atomic publisher.
- Reuse main's shared Pi/native execution supervision, retaining explicit lease/semaphore renewal and pre-start heartbeat exclusion.
- Preserve local retry-generation canonical system input and the original parent-source isolation.
- Keep local current-owner test isolation; retain main's added negative startup recovery cases.
- Main uses schema versions 169–175. H10 owns 176; T13B owns 177. Recheck before activation.

## Current evidence

- Remote checkpoint branch verified equal to `15d944ae8fe041bd27de2d2c9968249ffb93655c`.
- Main integration neighboring combinations: Core 183/183 and Daemon recovery 87/87. These bounded combinations do not certify the entire merged candidate.
- `question-recovery-red-20261019.tap`: stronger Q2/U03 probes first reproduced two real gaps (1/3 pass): orchestrated participant lacked request_user_input; restart publication lost the first linked-Run anchor and conflicted.
- Repairs: explicit workflow execution enables the existing user-input pause surface; TerminalReport republication reuses the first published immutable Run reference, without weakening Core publication comparison.
- `question-recovery-final-20261019.tap`: 26/26, actual exit 0. Covers Q1, real HTTP SSE loss + fresh Daemon/Runner/SQLite recovery Q2, independent parallel required participants U03, and stable report lineage through reopen/no-hint/retry replay. This is not packaged GUI evidence.
- `h10-h11-t13b-core-20261019.tap`: 80/80, actual exit 0 at that source revision. New lifecycle/read-scope fixes after this receipt are not covered by it.
- `h10-runner-budget-20261019.tap`: 89/89, actual exit 0. Runner hard budget gate and existing observer tests pass. Host durable ledger wiring is still outstanding.
- `t13b-daemon-combination-20261019.tap`: 83/89, actual exit 1. Six existing ExternalWork tests exposed stopAll becoming permanent. Source repair restores reusable stopAll and adds permanent stopAdmission for shutdown; fresh combination pending.
- Independent H10/H11 review identified real bridge nested-BEGIN, late acceptance cleanup and intermediate-ancestor budget enforcement gaps. Repairs and dedicated regressions are in progress, not waived.
- `t13b-daemon-combination-current-20261019.tap`: 100/100, actual exit 0. Includes shutdown, media recovery, evaluation scheduling, ExternalWork, approval post-commit, Provider publication and delegation coordinator. Two newer scheduler-yield regressions are not covered by this receipt.
- `h10-h12-core-combination-20261019.tap`: 312/313, actual exit 1. The only failing negative fixture illegally reactivates a historical Attempt while another is active; fix the fixture, retain the production unique active-Attempt constraint.
- `t13b-performance-initial-20261019.json`: actual exit 1, fixed 250 samples/50 warmup. Dispatch p95 0.576625 ms and claim p95 0.147292 ms pass; foreground queue increase 1.979997 exceeds the 0.05 limit. Keep this RED receipt and the original threshold. Production evaluation now yields to the foreground before SQLite claim; fresh measurement pending.
- Actual root admission and per-invocation Provider budget hooks now use original constructor Store/Provider custody. They are candidate source, not yet fresh combination acceptance. Unknown usage retains debt; a Provider exceeding its declared window can overrun a conservative reservation, which is recorded and blocks further calls.
- Latest independent read found resumed delegated Attempts still reached whole-Run question/compaction/Office readers. Repair derives exact scope from committed ownership and still verifies historical individual receipts; never accepts a caller's attempt filter.
- Run success now has a candidate SQLite savepoint barrier for required descendants, and normal TerminalReport CAS includes original dynamic evidence. Both require fresh tests; model text or UI batching cannot certify completion.
- Historical test totals do not certify the merged candidate or newly added implementation.

## Next action

Integrate the exact-attempt lifecycle and private Host writer seams; rerun fresh Core/Daemon combinations,
wire real Host root admission and Provider reserve/settle, then finish H12 atomic fan-in and fixed-corpus
performance checks. H09 real-model/credential authentication and Office delta approval/package GUI remain open.

## 2026-10-20 continuation — new evidence, not final acceptance

- `h11-h12-resumed-core-combination-20261020.tap`: actual exit 0, **251/251**.
  Includes exact-attempt question/compaction/Office readers, preparation custody,
  immutable completion receipts and Run success barriers.
- `h11-receiver-current-20261020.tap`: actual exit 0, **37/37** after a fresh
  Daemon build. Prepared Pi input now preserves its original JSON key order;
  budget/control/result JSON remains canonical. Receiver ACK, original Host
  composition, Provider scope, deadline and scheduler regressions are covered.
- `h12-root-closure-core-20261020.tap`: actual exit 0, **20/20**, including
  14 root-terminal spawn cases and eight competing writers. A completed root
  cannot acquire new required descendants through an existing optional child.
- Fixed-corpus performance is now GREEN with unchanged thresholds and samples:
  `t13b-performance-quiet-recheck-20261020.json`, actual exit 0,
  250 samples/50 warmup. Foreground p95 baseline 0.8555 ms versus evaluation
  0.8035 ms; dispatch p95 0.562583 ms, claim p95 0.132792 ms. This is synthetic
  on-disk SQLite/same-process scheduling, **not** packaged-client/Provider latency.
  Keep the original RED and the concurrent-load auxiliary receipt unchanged.
- New initial-child SDK chain is **not GREEN**:
  `h11-h12-initial-sdk-chain-20261020.tap`, actual exit 1, 4/14 pass.
  Seven orchestrator cases expose a pre-dispatch `source_attempt_stale` path;
  three completion-observer cases misread a boolean API and are being corrected.
  No network, production database, or packaged GUI is involved.
- Independent review found pending fan-in incorrectly falling into generic
  Runner failure, partial-success publication bypass, and a no-manifest workflow
  publication gap. Repairs and original-fact regressions are in progress.
  TerminalReport dynamic-child lineage must also be connected before activation.
- Dynamic producer remains **off**. H09 paid pilot, Office delta review/user
  approval, fresh package and the 20-case macOS GUI matrix remain unaccepted.
  Git remains in the preserved `--no-commit` main integration; no new commit,
  push, PR or main merge was performed for these receipts.

## 2026-10-20 checkpoint/resume and producer continuation

The previous initial-SDK RED receipt is retained, but is no longer the latest
result for that source chain. This section records newer bounded evidence, not
overall packaged acceptance completion or package approval.

- `h11-h12-sdk-publication-current-20261020.tap`: **103/103**, actual exit 0.
  Real Pi SDK + temporary SQLite + controlled SSE transport covers initial child
  preparation, read/checkpoint, interrupt/Host drain, same-Run successor Attempt,
  original model-view recovery without replaying the read, usage/result sealing,
  fan-in and normal/workflow report publication. It is not an external-model or
  packaged-GUI receipt.
- Initial child preparation now atomically saves the frozen execution and context
  identity. Delegated checkpoint handoff verifies the exact reservation, adjacent
  successor fence, stopped original Attempt, Host drain and released resources.
  Pre-receiver and first-Provider boundaries revalidate the original witness.
- `h11-core-checkpoint-fixture-current-20261020.tap` retains a **7/8 RED** receipt.
  The first fixture error was an undefined conversation-mode property disappearing
  on JSON persistence; the second was missing target Attempt identity on synthetic
  run/turn markers. Fixes only make the fixture match the real Host path; no policy,
  fencing or checkpoint guard was weakened. The owning agent subsequently ran
  the same eight tests with **8/8, exit 0**; Root combination receipt is pending.
- The new five-case real-SDK delegated compaction test has passed **5/5, exit 0**
  in the owning agent's targeted run. It covers automatic compaction, 14 actual
  read/write operations, interrupt/drain/resume, permission revocation and late
  source events at pre-ACK/first-Provider admission. Original failed logs remain.
  Root combination and packaged acceptance are still pending.
- H09 current combinations: Core **51/51**, Daemon **107/107**, Desktop **134/134**,
  all actual exit 0. Receipts: `h09-*-current-combination-20261020.tap`.
  The fixed QA Store has only its historical synthetic source and no Provider
  preset. A genuine current source, exact sanitized pins/reviewRef and reviewed
  remote output-cap semantics remain prerequisites for the bounded real pilot.
- Independent H11 review: `h11-recovery-independent-review-20261020.md`, 14 source
  hashes, no confirmed findings, static-only. It predates the producer extension
  and does not approve the later source or Office/package closure.
- New implementation in progress: original Host runtime registry, exact-Store
  dispatch, bounded recovery discovery, real shutdown ownership, five frozen
  Runner tools and explicit Host-selected workflows. Default ordinary exposure
  remains closed until the approved gates pass; selection is not model metadata.
- Instruction delivery is **not implemented yet**: writing a queued message does
  not prove it entered a child's recoverable model view. The next slice atomically
  binds the instruction receipt to the actual checkpoint and safe SDK boundary.
- H12 real-child collector tests exposed internal `sqlite:delegation-*` artifacts
  being classified as public deliverables. Candidate privacy repair keeps them
  developer-only; fresh validation is pending. A second real bug in denied command
  result handling is being repaired without turning denials into success.
- Native command completion currently proves leader/stdio close, not that detached
  descendants stopped. Existing strict dynamic-child sealing correctly refuses
  that evidence. No new safe-containment receipt is claimed; this capability gap
  must be resolved or explicitly decided before command-child success acceptance.

Next execution order: finish and verify production producer/instruction wiring;
rerun the affected recovery/publication combinations; resolve command containment;
then H09 real source/pilot, current independent closure review and the specific
user-approved Office review record, fresh package and the 20 real GUI cases.
The preserved main merge is still uncommitted; no new push or main merge here.

<a id="remaining-objectives-and-execution-plan"></a>

### packaged acceptance 剩余目标与执行计划 — 2026-10-23


状态：剩余工作计划，不是验收通过、合并或发布记录。

本计划依据当前实现分支、最新真实退出回执和具体 QA 批准整理，取代
2026-10-19 检查点作为执行顺序的用途。旧记录保留，不再从其历史“未实现”段落重新开工。

## 1. 唯一基线与已有成果

- 唯一实施树：`ling-e6-continuation/ling-stack`；分支 `codex/e6-safe-continuation`。
- 资源重建/首次打包基线：`7b648dfd541bde9e8a94bba566ff65b972fe5aa5`；
  P1 与首轮复制修复已保存为本地 checkpoint `69a7a32a`，不是 push/PR/merge。
- 此次只读核查未刷新远端；本地记录显示已整合 `main@9014741d`（#578），
  不能据此宣称当前远端没有更新。最终提交/合并前再核对一次，不在验收中途无条件滚动基线。
- 前述验收文档、已批准 Office manifest、四个测试夹具已随 checkpoint 保存；
  当前追加差量为 P2 冷资源 bootstrap/服务 readiness 分层修复与对应记录。
  宏路径修复已获具体批准并真实打包；原 untracked crash report 保留且不纳入提交。
- 最新 Core 完整回归 4431/4431、Runner 567/567、Office source closure 1343/1343
  已有 exit0 证据；Daemon 完整回归 7419 项中 7407 通过、12 既有 skip、零失败/取消，
  actual exit0，`sourceUnchanged=true`。不要因编写新计划而重跑。
- 当前输入的合成 SQLite/scheduler 性能已通过原五项门槛；不是 GUI 或真实模型性能证明。
- 问答/审批恢复、动态委派的预算与持久权威、整树暂停恢复和收尾、T13B 投影/保留/停机
  已有实现及隔离验证。它们不再列为“从零实现”；仍需当前 packaged 组合证据，
  也不能把测试中启用的能力说成已对普通生产 Run 全面开启。
- 原具体 Office QA packet 已由用户批准并通过正式 reader，仅限隔离 arm64/ad-hoc QA。
  不重复请求同一批准；受审输入改变时仅补受影响差量审阅和新的具体批准。

## 2. 五个剩余目标

### P1 — 可重建的 GStack 打包资源链

当前状态：下列构建准备缺口已实现并通过真实重建；P1 通过，不代表 P2–P5 完成。

工作：

1. 固定现有上游版本，获取源码、锁定依赖、模型及浏览器资源；不升级用户全局 GStack。
2. 复用 managed 构建入口，保留容量预算、单写入者、缓存/临时目录归属、失败清理、
   不覆盖既有 generation 和完整校验。下载可访问性不代替完整下载及校验回执。
3. 收口 fresh 构建与已审来源的绑定：原 source manifest pin、旧 resource-stage checksum、
   固定 ffmpeg 路径都要核对实际来源与可复现性。不能删掉 hash guard、接受任意新 hash，
   或用全局安装/fixture 冒充已审可执行资源。
4. 提供清晰的获取→构建→校验→选择步骤；完整 bundle 验证通过后才生成
   `.ling-stack/build/gstack-desktop-selection.json`，失败不发布半成品选择。
5. 定向覆盖损坏/缺失、平台错误、构建输入变化、中断及重复执行；完成必要差量独审。

存储决策已确定：用户选择显式的 `local-bounded` 受限本地构建目录。原外部卷模式仍为
默认，不自动降级；本地模式使用独立私有缓存父目录，不改全局安装或普通工作区。
保留 12GiB logical budget、至少 20GiB 空余、同父目录/target 的跨进程单写入者、
canonical 路径与目录身份检查、最多两代及中断残留阻断。监督器检查不是 OS 硬配额，
也不承诺防御不受限的同 UID 进程；发现身份/路径异常时拒绝继续，不主动删除未知内容。
本地模式已完成定向回归和独立边界审阅；后续新增模块仍需差量审阅。

### P1 当前实际检查点

- 独立私有目录：用户缓存目录中的 `ling-gstack-e6-20261023/resources`（本机绝对路径仅保存在本地 QA 记录）。
- 固定上游 GStack `1.91.101.0@47d639abffa882b8cbb641d7d1dedf08ecada9ec` 源码已获取，
  3714 文件/57 技能完整验证。旧 source manifest 通过精确字节重建恢复，未更新 reviewed pin；
  当前 recipe 与恢复产物的区别保存在资源目录 `artifacts/report/source-reconstruction.json`。
- TestSavant 固定 7 文件、116117227 bytes 已全部下载且 SHA 匹配；不等于 redistribution 批准。
- 原生依赖已真实构建 exit0，native receipt：
  `sha256:9d84d9c113892c6f23ee26de9639928a74c84a286a054424a1cd582a6eaaa921`。
  使用本机 thin arm64 Node 24.15.0 与 Bun 1.4.4；universal Node 被正确拒绝，未放松 target 校验。
- Shell AST helper 已真实构建 exit0：
  `sha256:81aa775f018be99d99d9754e6ef13d73234d39e3946ca491383087f82fd0a03a`；新增 helper 的差量独审已完成。
- 平台资源首次 exit1 的原因已精确确认：五组 inputs 图全部与旧审阅相同，只有 compiler 不同。
  已在 lease scratch 获取并核对原 Bun 1.4.2 的完整 SHA，原 native/resource builder 重建
  真实 exit0（session59206，148829ms），没有更新任何 reviewed pin 或全局 Bun。
  新 resource stage：`sha256:58dff1d02f2839af8acdb180cdd75ff0bed4576e0ae1a997351aeed76c8bde93`，
  retained native receipt：`sha256:b6dae2d466f8e995a64dca93579028fb03afc7300a804806334bdd6fae0a0ba7`。
  当前 root 4134885777 bytes，未超预算；不是 executable/package/GUI 完成证据。
- assembler 已去除丢失本机目录的硬编码依赖，要求 detached stage SHA；定向测试 3/3。
  browser composite 和首次 selection 已实现；最终相关9文件组合34/34，无skip，差量独审剩余finding=0。
- browser首次因隔离HOME缺少gh登录配置实际exit1，失败保留；修为固定公开元数据读取后，
  session79852真实exit0（192819ms）。固定浏览器版本154.0.8037.97、transport/inventory
  精确匹配既有pin，三官方archive完整校验，只读挂载正常卸载；root使用4742812128 bytes。
  executable session76789真实exit0（65488ms），29635文件、1296949186 bytes；完整bundle
  manifest SHA`42e8edca5d7f7ba275d462756fc8ab85e1c9638b69f9811994bafb895b034d00`。
  select-executable session37198真实exit0（9612ms），正式首次selection已发布且reused=false；
  root使用6425116095 bytes，未超12GiB预算。P1真实闭环，不是fixture或全局安装替代。
- P1 产物和实现已本地提交保存；没有成功的新 macOS QA 包、GUI 验收、模型评估、推送或合并。

完成标准：从明确的固定输入重建出真实 bundle；模型/浏览器/manifest/identity 全部匹配；
选择清单可被正式 Desktop reader 接受，不再依赖那一份已丢失的本机旧 stage。

### P2 — 生成并核验新的隔离 macOS QA 包

依赖：P1。

历史复制故障：P1已通过，原命令的真实打包session55530已exit1；当时日志为
`output/e6-20260928/human-qa-package-resource-restored-20261023.log`。
完整校验在afterPack拒绝：Builder walker漏复制清单内一项`.gitkeep`。根因已复现，
已从已验证manifest增加精确单文件映射，真实Builder复制回归RED→GREEN；原邻接72/72。
独审随后发现 Builder 会把字面路径中的 `${…}` 当宏展开。现对所有输出映射的 from/to
在返回配置前拒绝宏语法；真实 expandMacro 回归在修前五场景全失败，修后邻接78/78、无skip。
此一项差量已独审并获用户具体批准。后继session36004真实打包exit0，身份与codesign
均已读回匹配；完整产物指纹见`output/e6-20260928/p2-packaged-identity-readback-20261023.md`。

已修复的冷启动阻碍：正确隔离启动上述旧包后，真实界面显示本地服务20秒启动超时；已保留截图并
正常退出，未进行会话或模型调用。完整固定资源认证/保留先于listen/FD3，实测原保留34.2s，
8worker候选保留24.3s；不能只优化或扩大HTTP probe时限就宣布完成。

冷启动补充契约（实现、差量独审、具体批准及新包真实GUI冷启动复测已完成）：

1. 普通/开发服务readiness仍为20s；packaged资源准备另有固定60s绝对预算，不由活动续期。
2. Desktop只从自己spawn的child继承FD4读取单个有界记录，严格核schema/phase/pid并等待EOF。
   Daemon在完整资源认证/保留后才写`resources_ready`并关闭FD4，之后才启动服务；不信日志、
   文件、HTTP或模型文本来宣称资源成功。完整资源缺失/损坏仍失败关闭，不切回旧builtins。
3. FD3引擎权威保留独立校验与PID/endpoint绑定，读取总预算涵盖资源阶段；取消或child终止
   时立即撤销两个reader，不能因原20s早到而丢失真实权威。排队IO错误必须安全排空到close，
   不允许Promise虽拒绝但Desktop因未处理error崩溃。
4. verifier最多8个worker，保留原inventory/path/inode/stat/SHA256守卫；首次错误停止新准入，
   等已打开句柄全部关闭后拒绝，lazy读取仍重新校验。不是缓存跳过验证。
5. 资源阶段成功后才开始普通20s readiness；缺失/伪造/错误PID/超时/退出/取消都不产生连接成功。
   不自动重放任务，不接管未知stale writer；失败QA缓存经精确核验后仅可恢复隔离，不删历史。
6. 固定Office审核清单显式纳入新协议和Main阶段控制器。独审与新具体用户批准后才重打QA包，
   不能沿用Builder-copy批准覆盖本轮新源码；正式发布仍禁止。

当前完整资源bootstrap（production准备函数、真实App资源、独立cache）实测27.4s退出0，
仅证明资源路径可在候选预算内完成，不是新包GUI通过。
最终相关12文件组合1497/1497、零失败/取消/跳过、actual exit0；Core/Daemon/Desktop Main
编译与diff-check通过。两独立差量审阅均已完成，选定输入未解决finding=0，报告位于
`output/e6-20260928/p2-cold-preflight-independent-review-20261023.md`和
`output/e6-20260928/p2-bootstrap-independent-review-20261023.md`。
用户已批准新具体packet5927e6e5。session92413新包actual exit0，严格codesign和ASAR
身份校验通过；真实Main36013/Daemon36023隔离启动，资源28168ms、随后服务174ms后就绪，
内置Cua已看到实际主窗口/初始化页。证据见
`output/e6-20260928/p2-cold-bootstrap-packaged-readback-20261023.md`。
P2完成，直接继续P3；不重复既有长套、P1重建或旧CPA调查。此处不代表P3/H09或总目标完成。

- 冻结最终输入并检查是否改变既有批准的 closure；未变输入复用原审阅，新增变化单独审阅。
- 如改变受审输入，展示新具体 packet 请求批准；不重新审阅全部已确认未变内容，
  不让旧批准自动覆盖新字节。
- 执行原 `LING_DESKTOP_PACKAGE_HUMAN_QA=1 ... package:mac` 路径；保留真实退出码及日志。
- 核验包 hash、资源 identity、签名状态、Daemon 与源码对应关系。
- 使用原独立 QA profile/workspace、端口 17928；启动后读回 PID/argv/目录归属，
  不 reset/reseed 历史、不动日常客户端数据。
- GUI 操作首选 Codex 内置 Computer Use；仅遇到明确能力限制时使用备用 `cua-driver`。

完成标准：确实产出并运行同一冻结输入的新 QA 客户端；不是只有编译成功或旧包截图。

### P3 — 当前包的真实行为、UI 与可靠性联合验收

依赖：P2。按下列顺序执行，用户可在客户端重开历史检查。

| 批次 | 案例 | 核心验收目标 |
| --- | --- | --- |
| 基础会话与小项目 | N-01/N-02/N-03/P-01/B-01/T-01/V-01/E-01/J-01 | 三种会话共享展示；连续上下文；真实写代码/运行测试/修错；batch 边界；文件增删统计与逐文件 diff 跳转；完整 turn 复制；单一有效结果 |
| 频道与动态委派 | C-01/C-02/C-03/C-04/F-01 | 至少两个真实 required participants；子 Agent 叙述和工具可追溯；partial 不成功；预算/权限/optional 随父停止；真实结果汇合 |
| 审批与恢复 | A-01/R-01/R-02/R-03 | Allow once/similar/deny/expiry；问答恢复；真实 retry、SSE 断线、Daemon 重启；工具不重复执行、旧 writer 不越界、未知效果不冒成功 |
| 长历史与规模 | H-01/H-02 | 三种会话首尾可达、滚动/焦点/折叠稳定；单一 root window；密集 child 数量/延迟实测 |

- 完整断言仍以 [原验收矩阵 §6.3](../../../design/conversation/plans/conversation-codex-style-transcript-implementation-plan.md#63-packaged-macos-完整案例清单)
  为准；K/U/S 和 Office 原生增量不删减，按现有明细补证。
- H10–H12：在真实授权 workflow 下验证持久预算、权限继承、启动/控制/恢复、
  required fan-in、optional 停止和真实排空；不从模型“已完成”文本推断终态。
- T13B：真实客户端路径补证投影重建、recovery/audit pin 和统一停机恢复；GC 默认不删，
  只在临时隔离数据上验证显式 Host 期限，不对用户历史做清理实验。
- 已验时长格式、R03 restore/collapse/copy 不无故重做；仅在输入适用且范围匹配时引用旧证据，
  当前包尚缺的联合行为单独补验，不能直接把整项涂绿。
- 500-child 若来自合成数据，单列 `simulation=true`，不代替真实 C-01/F-01。
- 每案关联包身份、执行中/终态截图、semantic state、Thread/Run/Attempt/action lineage、
  脱敏日志与真实产物；区分 pass/fail/not_run/simulation。

完成标准：20 个基础 case 及必需增量逐项有判定；未触发工具/缺能力明确保留未验，
不能用 API-only、预置历史或静态截图当真实 Agent 执行。交付客户端内可检查的会话索引。

### P4 — H09 受预算的真实评估闭环

可在 P1/P2 准备期间推进 Provider 能力条件；真实 source 和客户端认证依赖 P2/P3。
此问题不应阻止其它不依赖 H09 pilot 的案例继续验收。

- 现有 CPA Codex chat route 的硬输出上限缺口已核查并落文档，不重复调查同一源码。
- 在已授权服务中选择有可证明硬输出 cap 的 Provider/model/API 路径；若必须修改 CPA、
  切换未授权 Provider 或凭据，另取对应授权，不自行改共享代理。
- 通过同一隔离 QA workspace 的真实 Host 执行建立 source；不把原 synthetic Run 改成真实。
- 冻结脱敏的案例/基线/候选产物，沿现有单次任务与计费路径执行 pilot。
- 沿用每批最多 3 次、24 小时最多 12 次、并发 1、retry 0；未知用量/结果停止，
  不虚构零费用、硬输出 cap 或退款。
- 真实人工提交、纠正、撤回、审计读回由用户本人完成系统认证；自动点击不是本人认证。
- 可信报告不直接变成已校准的自动 promotion；未满足门槛不擅自启用 enforcement。

完成标准：真实来源、受限模型调用、预算/用量回执、用户认证与纠正/撤回历史完整闭环。

### P5 — 修复验收新发现并交付可合并结果

依赖：P3/P4；发现失败即进入修复，不必等所有案例跑完。

- 对真实失败先保留证据、定位根因，补最小完整链路与回归；不靠改文案/压制错误过关。
- 只重跑受影响验证；仅在共享基础或冻结输入变化确实使旧全套失效时重跑相应全套。
- 受审输入变化后补差量独审/具体批准，并在新包复测受影响场景；旧失败不覆盖。
- 汇总“需求→实现→自动验证→真实案例→遗留项”；明确代码已提交、PR、已合并和发布的区别。
- 完成最终差异核对、文档/public/license/security 等适用本地检查；按届时授权提交、推送、
  更新或创建 PR、合并后核验远端 main。不得把主 CI 停用说成 CI 通过。

完成标准：当前范围的必需项无未解释的 fail/not_run；用户能检查真实 App 案例及产物，
代码和证据已安全保存；若仍有外部阻碍，具名列出，不能宣称总目标完成。

## 3. 顺序、边界与不再重复的工作

主线：P1 → P2 → P3 → P5；P4 的 capability 准备可穿插，最终与 P3 一起进入 P5。

不变边界：Windows、全局 GStack 升级、主 CI 启用、正式签名/公证发布不在这轮。
GStack 固定版本资源重建不等于全局升级；macOS QA 批准不等于发布批准。
没有确定的新根因不重复 Codex 源码查询、已通过测试、原全量独审、时长格式或历史复制验证。

本计划不生成新 Goal、不自动提交/合并代码，也不表示上述 P1–P5 已执行完成。

### packaged acceptance 本地 WIP 保存点（更新至 2026-10-06）


此提交是用户要求的**代码防丢保存点**，不是可发布版本，不代表整个目标通过。

## 当前合并与验收边界（2026-10-06）

用户已授权处理 PR、整合代码并继续原目标；以下旧 checkpoint 中的“不合并”仅描述当时的保存请求，不覆盖本次授权。所有旧提交、已有实现和历史 WIP 保留，不重写分支历史。

- 已正常合入 main 的 PR：#501 (`c4ebdc90`)、#508 (`56d8d347`)、#510 (`753848ee`)、#505 (`474421c4`)。已核实际 merge commit 和远端 main；没有客户端发布或 packaged GUI 验收。
- packaged acceptance 从已保存的 `4e0c24bc` 整合 main `474421c4`。模型发现保留 packaged acceptance `fetchProvider`/dispatcher 和 main 的分页、共享 10 秒 deadline；55 个 catalog 保留双方文案，只有两个同名新标签沿用 main 的翻译措辞。保留 packaged acceptance sidebar/titlebar selectors、workspace capability mock 和 main 新增模型发现场景，不整文件覆盖。
- 新合并输入的 14-package build:ci、Web TypeScript/Vite build 实际 exit 0；provider/HTTP 定向回归 44/44、Web selector/payload/workflow 11/11、55 语言 6608 个键审计均通过。公共扫描 4252 文件、Markdown 289 文件通过。Playwright 仅完成 27 个测试的 discovery，不是 UI 或 packaged GUI 通过。
- macOS source-placement 测试夹具新增精确 dyld observer：仅固定路径、自己产生的负虚拟 FD 和 exact sentinel 摘要；其他 FS/hash 原样转发。生产 reviewed hash、OS/platform、native guard 未变。原两文件 12/12，强制宿主 profile 未审核场景由旧夹具 2 红 / 2 绿变为 12/12；边界 8/8。此模拟不提供物理 OS/profile/FD/kernel/descendant 证据。邻域 84/86 的 Git borrowed-actor 子测试及父级在关闭新 observer 的基线同栈失败，未隐藏。
- 旧 packaged acceptance CI `37427829699` 对应 `e9a6389c`，不是本次候选：构建、类型、Web/unit、公共检查和真实 macOS helper/Seatbelt通过；Linux 合同、Daemon shards 1/2/3 失败。Linux HTTP 夹具 decision action 已在 `4e0c24bc` 修正，仍待实际新 Linux lane。其他 source/bootstrap 夹具、审批恢复和 Office 真实 SDK 写入失败须分别收口，不把定向通过拼成完整 CI 全绿。
- #502 已请求同步最新 main，仍需 fresh CI 和另一维护者正常审批；#503 含旧行为回退/冲突，保留而不硬合；#509 的 EPL-2.0 许可、OfficeParserAST.toText 和大版本迁移仍阻塞。#507 仍 Draft，缺完整 fresh CI、组合 review 和正常维护者审批，不绕过保护规则。

公开 U gate、受控进程保护边界和 contract gate/implementation stages/U/T/Harness 总目标不变。Full Access / 其他不受限同 UID 程序不承诺隔离，raw transport 不是授权。继续原 inventory/scope/canonical/Office route、live/restart/问答/ACK/recovery/API/UI 与 fresh packaged macOS 验收；已完成时长、R03 和旧切片不重复。

## 本次 checkpoint 增量（2026-10-05；Office pair 验真与 rollback 隔离）

用户重新要求向既有 Draft PR #507 保存一次。上一保存点 `970f8de8c03ad8da2f401463968e272fba860bbf` 及历史完整保留；仅追加本轮 10 个源码/测试文件和本记录，不合并、不升版本、不改根 checkout、真实数据库或其他工作区。

- generic launch/continue 对 Office 两种证据显式拒绝，物理效果只能进入原 pair 的 typed roster；有效反例 RED 0/10 → GREEN 10/10。
- public consumer 验证完整 committed pair、对端精确持久行、相同 settledAt、kind/signature、parent digest 与 required children/grandchildren。settlement 使用独立 candidate 入口，在同一事务写完 producer/parent 后才验两边；不提前公开单边 safe，不新增递归回环。consumer 完整文件 67/67。
- owned transaction 的 ROLLBACK 失败关闭共享 DatabaseSync，令旧 Statement/其他引用一并失效。BEGIN 失败不接管 caller 事务；精确 no-active 错误必须经捕获的原 native executor 确认，不能仅相信 wrapped error。close 抛错时保留原 close 后备和所有错误。最终 isolation 22/22，含精确伪 no-active 反例。
- migration150/147/149 矩阵 195/195；只修 JOIN view 夹具，不改迁移产品源码。Core/Daemon 构建实际 exit 0。最终 Daemon full 2872/2872、exit 0；保存前重新核验其 1292 项 consumed source 和 1585 项 dist 指纹全部一致，唯一后改的 facts 测试不被 Daemon 引用。
- Core 首次 full 1890/1896、exit 1：6 项旧错误码断言被更早的 pair gate 拒绝。测试已按精确新边界更新，保留零副作用与旧 hash 校验，并新增 fresh unbound pair 反例；最终 facts 文件 160/160、exit 0。**修改后的 Core full 尚未复跑，不称完整 Core 全绿。**
- 真实 Office no-start 反例仍为 0/1、exit 1：callback/native/effect/resource 全零且 pair 原行未变，但现有 settlement 抛 `host_office_local_launch_unknown`，留下 blocker。必须补原票 closed/noStart、独立 receipt 与原子 known_no_start，不把 failed terminal 改 safe。creator-bound directory receipt、固定 production route、live/restart/answer recovery 和 fresh packaged macOS 联验仍待完成。

本次仅防丢 WIP；公开 U gate 继续关闭，完整 contract gate/implementation stages、U/T、Harness 目标 active。忽略的 output、日志、截图、安装包、QA 数据库或密钥不上传；branch/PR HEAD 读回后才确认远端保存。

## 前次 checkpoint 增量（2026-10-05；Office journal pair 未验证 WIP）

用户要求再向既有 Draft PR #507 保存一次。上一远端保存点 `50a61fbe491bc1bc9f213618f84a3136cf9c073b` 及全部历史保留；本次仅追加 Office journal pair 源码、测试和本记录，不合并、不升版本、不改根 checkout 或真实数据库。

- migration150、两种 Office evidence/settlement、原票 pair gate、同事务 producer/parent settlement、RunStore/SQLite facade 和 Tracker 接线已写入；新 consumer/迁移/真实 SDK pair 故障回归源码一并保存。
- 所有并行作者已冻结。当前源码与测试尚未统一构建或运行，不能称为 GREEN、safe receipt 验收完成或可合并候选。五个新增 `.mjs` 文件仅 Node 22.22.1 语法检查通过；本次 `git diff --check` 通过。旧测试结果不证明本增量。
- 待修：generic `launchHostOperation` / `continueHostOperationEffect` 仍可绕过 Office effect roster/封口；consumer 的公开整 pair 状态/settlement 验真未补齐；通用事务 ROLLBACK 失败后隔离连接待处理。保留这些已知风险，不为备份隐藏或宣称解决。
- Office `known_no_start` 的独立零效果证明仍待实现，缺证明时 consumer 拒绝安全完成；creator-bound directory receipt、固定 production route、live/restart/answer recovery、fresh packaged macOS 和最终联合门禁仍待完成。

仅保存防丢 WIP，公开 U gate 继续关闭，完整 contract gate/implementation stages、U/T、Harness 目标保持 active。不上传忽略的 output、日志、截图、安装包、QA 数据库或密钥。

## 前次 checkpoint 增量（2026-10-05；terminal 时间夹具修复）

用户再次要求向现有 Draft PR #507 推送保存。上一保存点 `46b3f458157728ce71a89fe61a1c118bafa7c108` 及全部先前历史保留；仅追加测试修复和本记录，不合并 main、不升版本、不改根 checkout、真实数据库或同事 WIP。

- 上一 Core 329/330 的唯一失败已定位为测试夹具时间顺序错误：延迟 target read 的 close 后，后续 temporary 观察仍可能晚于人为设置的 terminal completedAt。严格 `boundedTime` 拒绝是正确行为，不是生产 parser 漏洞。
- 仅将 closeAt 改为原 manifest 完成时间之后，并同步后续固定 writer 成员观察的时间；生产校验与两条原断言保留，没有删除、跳过或放宽测试。
- 同一递增 Date preload 下，修复前定向 **0/1、exit 1**；修复后定向 **1/1、exit 0**，整个 terminal 文件 **77/77、exit 0**，fail/cancel/skip/todo 均为 0。原 RED/GREEN 日志分别为 `U-office-terminal-timing-incrementing-red-20261005.log`、`U-office-terminal-timing-incrementing-green-20261005.log`、`U-office-terminal-timing-full-green-20261005.log`，保留在忽略的 `output/e6-20260928/`，不上传。
- 这是测试夹具修复及本地 Core 验证，不代表当前 Core 全套、safe settlement、迁移 150、daemon restart 或 packaged GUI 已验收。原 32 项输入清单中的 terminal 测试已改变，不再宣称原整份清单全匹配。
- 下一实施片为 role-specific evidence/settlement、闭合 schema 与原 parent/producer 原子 safe/fan-in。迁移 150 在本保存前尚未落盘，不包含在此提交内；creator-bound directory receipt、固定 production route、live/restart/answer recovery 及 fresh packaged macOS 联验仍待完成。

公开 U gate 仍关闭，contract gate/implementation stages、U/T、Harness 完整目标仍 active。远端保存完成以正常 push 终态及 branch/PR HEAD 独立读回为准；保存不等于合并或正式交付。

## 前次 checkpoint 增量（2026-10-05；Office terminal manifest 与历史 replay WIP）

用户要求将当前进展追加保存到既有 Draft PR #507。上一远端保存点 `47b0c332baf70416bef54f6b9cea4308c2f49ba6` 保留；本次仅保存源码、测试和本记录，不合并 main、不改版本、不重写历史。**这是包含已知失败的 WIP 备份，不是发布或可合并候选。**

- 新增严格 terminal manifest 类型、完整 effects/member/resource/readRef/workspace 事实校验，以及 `sealHostOfficeLocalTerminal` / `getHostOfficeLocalTerminal` 接口。原 ticket 与原 parent/producer pair 才能封口；有效 claim 在写入前锁存，rollback 或 COMMIT 返回丢失后不重新开放 effects，只允许原票相同 claim 重试。
- Daemon 从原 execution owner 与 SQLite effects 全集生成独立 terminal artifact，不用 writer 文本作为安全证据。最终 root 独立检查原 dev/inode、目录与非 symlink；同 hash 外部文件节点替换不能返回成功。物理 `published` 与 `terminalSealConfirmed` 分轴保留，不篡改真实发布事实。
- 新增纯 Core `verifyOfficeLocalReplay`，只消费 sealed 历史、不读取当前磁盘、不重新打开 FD。覆盖实际短写、offset、fsync/close、recovery/temporary/publication、原节点身份、完整只读资源及最终成员顺序。它返回验证数据，不颁发 capability 或 journal safe settlement；失败、unknown、Host unconfirmed 仍拒绝安全完成。
- 真实 SDK/create/short-write/overwrite 测试在最终 target 被改写并删除、SQLite 重新打开后验证历史；这不是 daemon restart recovery 或 packaged GUI 验收。initial-absent directory 的 creator-bound receipt 尚未实现，不能永久删去该功能或凭 post-mkdir lstat 授权 cleanup/safe。
- 已收取冻结输入的两个最终测试进程：Core terminal/replay/facts **329/330、exit 1**；Daemon writer/resources/snapshot/open-resource-clock/Tracker **104/104、exit 0**。32 项 source/test/dist 输入再次 `shasum -c` 全部一致，结果不能标成全绿。
- 唯一已知 Core 失败为 `host-office-local-terminal.test.mjs` 的 “Office final member content observation precedes close; readRef completion need not equal member observation”，抛出 `host_office_local_evidence_invalid`。原因尚未确认；原失败测试和日志保留，本次不删除、跳过或放宽断言来制造通过。
- 本次保存前 Core、Daemon TypeScript `--noEmit` 均实际 exit 0；迁移 149 的既有实现不在本增量内。详细本地日志为 `U-office-terminal-replay-core-final-20261005.log`、`U-office-terminal-replay-daemon-final-20261005.log`，输入清单为 `U-office-terminal-replay-inputs-20261005.sha256`，均在忽略的 `output/e6-20260928/` 内，不上传。

**下一实际入口：** 先解决并验证上述 Core 失败 → role-specific Office evidence/settlement、新闭合 schema 与 typed journal consumer → 原 parent/producer 同 `BEGIN IMMEDIATE` safe/fan-in → creator-bound directory receipt → 固定 production Office route → live executor、retained restart、answer continuation/ACK/delivery/recovery/API/UI → fresh packaged macOS Computer Use 联验、最终全套源码门禁与正式 combined review/CI/merge。

公开 U gate 仍关闭；contract gate/implementation stages、U/T、Harness 完整目标仍 active。本次不修改根 checkout、同事 WIP、真实数据库或历史，不上传密钥、安装包、截图或忽略的 output；保留本分支所有先前保存点。远端保存成功需推送后的 branch 与 PR HEAD 独立读回，不能仅凭本地提交声称完成。

## 前次 checkpoint 增量（2026-10-04；原始身份、资源与 terminal migration149）

提交推送前的远端保存点为 `c46084ef6f6884f6b37746c2ca705e35db4a0ec3`；用户授权将本节增量追加保存到现有 Draft PR #507。仅正常快进，不合并 main、不改版本、不重写历史，保留所有已有保存点。

- 所有 refresh/final read FD 在首次 fstat 前进入原 execution owner；read 有独立 lifetime/readId 与 close 返回事实，不伪造 Host effect，也不进入 effect cleanup。未知 close 不重试、不 fstat，最终观察失败不得返回 `published`。
- Prepared seal 必填捕获的 `workspaceIdentity`，ledger 不采纳后来替换的 root。原 write open 的首次 FD identity/time 通过 `openResource` 进入不可变 effect observation；首次 fstat 失败只保留实际 native 返回，后续 cleanup 不回填原 seal。
- 三个真实墙钟回拨反例已经修复：读 open 后、读 finally close 前，以及原 write FD 首次身份采样。只让 Host 观察时间不倒退，不改 primitive native 返回时间，不放宽 Core 的严格校验。
- 新合同定向 **48/48**、完整 Office facts **159/159**、完整 Core **1473/1473**，实际 exit 0，1171 个 Core 输入指纹前后一致；这些是 migration149 接线之前的输入，不冒称新 migration 的完整 Core 门禁。
- Daemon 全套 **2828/2828**、实际 exit 0，输入指纹已核对；它在最后一项 write-open clock 修复之前完成，不能冒称证明最终增量。最终该反例 **1/1**、Office/Tracker 完整相关矩阵 **92/92**，实际 exit 0，20 个消费输入指纹一致。最终整体 Daemon 门禁仍留到下一联合候选收口，不重复旧测试冒充进展。
- 独立审查所发现的 clock 缺口均已真实 RED→GREEN；最后 changed-lines 复核无新增确认 finding。这不是 whole-file safe verifier 或整个 packaged acceptance 验收。
- migration149 已完成源码、统一 Core 构建及新测试 **51/51**，实际 exit 0、fail/cancel/skip/todo 均为 0，12 项 source/support/dist 输入指纹前后一致。独立 append-only terminal 表及封口后 effect INSERT/UPDATE 屏障覆盖 replacement、跨 execution 冲突、recursive_triggers off/on、rollback 和原 147/148 保留；不重建旧表、不合成 terminal 或授予 safe。这是隔离 schema/真实 fresh-store 注册测试，不是 live Office terminal 验收。
- 本次保存前 Core、Daemon TypeScript `--noEmit` 检查均实际 exit 0。只读增量审查未确认误删、无关 WIP 或凭据混入；只审查 checkpoint 保存风险，不冒称全仓正式 pre-landing review。

**直接下一项：** typed complete terminal manifest、原 ticket/pair 持久封口 API、纯 Core whole-file replay verifier、role-specific evidence/settlement、原 parent/producer 同事务 safe/fan-in、固定 route。migration149 不重复实现或重跑；最终联合 full suite 仍须绑定后续最终源码。

公开 U gate 继续关闭。created directory 的 creator-bound receipt、live executor/restart、answer continuation/ACK/recovery 及 fresh packaged macOS Computer Use 联验仍须完成；不靠 writer 最终 hash/成功文字洗成 safe，不改真实数据库，不改根 checkout。这次只追加本次授权的新增保存点，不上传密钥、真实数据库、安装包、截图或忽略的 output。完整本地证据索引：`output/e6-20260928/U-OFFICE-IMMUTABLE-IDENTITY-READ-CLOSE-GREEN-20261004.md`、`output/e6-20260928/U-OFFICE-TERMINAL-MIGRATION-149-20261004.md`。

## 前次增量保存（2026-10-04；close-return / Host COMMIT 回归）

用户要求继续向现有 Draft PR #507 推送一次防丢保存。上一保存点 `586707fa4cb6482e463a9a12f27cdcd8925c105b` 保留；只追加测试及本记录，不改生产源码、不合并 main、不改版本、不重写历史。

- `office-local-writer.test.mjs` 新增两例：真实 native close 返回后，SQLite COMMIT rollback，以及 COMMIT 实际完成后抛错。测试增量为 76 新增、0 删除。
- 原生 FD 真正 close 后，由 OS 重新打开同一 inode 并复用同一数字 FD；断言失败清理不重复 close、借用 FD 仍可读完整 SDK 字节。close 实际调用和 effect row 均为 1。
- native returned 与 Host unconfirmed/EIO 分轴保留，resource 保持 closed；原 parent/producer 仍 launched、无 settledAt、保留两个 blocker，不获得 no-start/safe，不发布 target，不允许原 plan 重跑。
- Node 22.22.1 命令：`node --test --test-concurrency=1 --test-name-pattern='Office close-return Host COMMIT' packages/daemon/test/office-local-writer.test.mjs`。实际 **2/2 GREEN、exit 0**，fail/cancel/skip/todo 均为 0。作者测试已结束，无待收取 handle；Root 与独立只读审计核对 TAP 和当前六项指纹一致，复用本次冻结证据，不重跑旧矩阵。
- 本次没有产品 RED，因此没有为备份修改生产实现。未新增 null/undefined throw 回归，不称该故障输入已验收。
- 两份详细本地证据 `U-OFFICE-CLOSE-RETURN-HOST-FAULT-20261004.md` / `U-office-close-return-host-fault-20261004.log` 位于忽略的 `output/e6-20260928/`；这里只保存摘要，不上传真实数据库、安装包、日志或密钥。

已核对的输入 SHA-256：

```text
94779fb8cddfee4545fdcffa2d8e3057d8ced1f7d4f6a6dfba5c656b3ddd95f0  packages/daemon/test/office-local-writer.test.mjs
042bbd08ee83b8c01b2e8c36da806f4e942972ccba008dbcab2926e5393ca40b  packages/daemon/src/features/office-documents/office-local-writer.ts
46dde34295d2c63872b184b51c0af17bb1b942a805eb576c6822030ad3a7df97  packages/daemon/src/features/office-documents/office-local-resources.ts
2d75136a24e27235fd84529e82c058d95e1badbe3a685035c89c7d20f0c0145d  packages/daemon/dist/features/office-documents/office-local-writer.js
66bfecc49be0298329c29bd97913de37c9fa4f52b1f2fefdf6a4abad3318ab5b  packages/daemon/dist/features/office-documents/office-local-resources.js
05a91951083ae3bebb800b29552d3ef41200b2b7e27a4b2d2ed9d004ca6183a8  packages/core/dist/storage/sqlite/host-office-local-store.js
```

**未完成边界：** 相关完整 Daemon suite、完整 terminal verifier、原 pair 原子 safe 封口/fan-in、固定 production route、restart/drain 和 fresh packaged macOS GUI 仍未完成。公开 U gate 关闭，总目标 active，备份不等于发布验收。

本轮只读 terminal 接点审查指出，实施前须补原 open FD identity 的不可变事实、受 owner 管理的 final readback lifetime/close-returned、prepared workspace root identity；最终 hash 或 writer `published` 文本不能代替这些事实。terminal 应独立不可变存储，封口后拒绝追加 effect，原 parent/producer 必须同事务完成。旧 patch verifier 不放宽。不存在 creator-bound receipt 的 absent directory safe 策略及 readback owner 具体接法仍是实现决策，不把审查建议冒称已落代码。

下一实际入口：补齐上述事实链与 terminal 合同 → 纯 Core whole-file replay verifier → 原 pair 原子封口/fan-in → 固定 route与相关完整测试 → 原总计划后续真实验收。不重做已验收切片。

## 前一次增量保存（2026-10-04；586707fa writer clock 与资源回归）

用户要求再次推送现有 Draft PR #507 保存。只追加代码防丢检查点，不合并 main、不改版本、不重写历史；上一保存点 `759e1cc2ccb338715d470612a0e45b3bb4ec46a0` 完整保留。

- 本增量仅包含 writer、writer 回归、新 resource owner 回归及本记录。没有新增全文件删除，也没有新增兼容 fallback；旧 fixtures 直接改为 `resources`、同一 `resourceLifetimeId` 和 native/Host 分轴合同。
- 已复现 seal 时间顺序缺陷：递增 Date 的真实 SQLite/SDK 回归在原代码 **0/1、exit 1**。writer 改为一次采样 `completedAt`，同时用于 effect artifact `createdAt`；不放宽 Core 校验，不改 native 实际返回时间。
- 当前 writer/snapshot/Tracker 联合矩阵实际 **51/51 GREEN、exit 0**，fail/cancel/skip/todo 均 0；运行前后 writer source/test/dist SHA 相同，保存前再次读回相同。
- 新 resource owner 真实 FD 回归实际 **11/11 GREEN、exit 0**，fail/cancel/skip/todo 均 0；覆盖同 inode 同数字 FD 复用、unknown close 禁重试/fstat/cleanup、首次 fstat 失败保留持有、clone/跨 owner 借权拒绝和三终态 lifetime 不复用。运行前后 source/test/dist SHA 相同，保存前再次读回相同。
- Daemon TypeScript 构建、两测试文件 Node 22.22.1 语法检查与 diff check exit 0。只读窄审查未发现阻止 Draft 保存的 P1/P2；这不是全仓正式 pre-landing review。
- 早期七项矩阵 **7/8** 和首个联合矩阵 **50/51** 的失败日志仍保留；失败项是错误 message/code 断言未对齐，已使用实际 `attempt_host_operation_launched_no_start` code。首个联合命令的尾部 shasum exit 不作为 suite 成功，最终矩阵独立保存真实 suite exit。
- **真实 writer close-return 后 COMMIT rollback/post-COMMIT 故障联测、相关完整 Daemon suite、restart/drain、完整 terminal verifier、safe 封口和固定 production route 尚未完成。** resource owner 的 Host callback 单测不冒称 COMMIT 集成。
- 本次没有 fresh packaged macOS/GUI 验收。公开 U gate 仍关闭，整个 contract gate/implementation stages、U/T、Harness 目标仍 active。密钥、真实数据库、安装包、截图和忽略的 output 不上传。
- 推送前正常执行凭据扫描及既有 pre-push，推送后独立读回 branch/PR HEAD；未读回前不声称远端保存成功。

下一实际入口：补真实 writer close-return/Host COMMIT 故障回归 → 相关完整 Daemon suite 及窄审查 → complete terminal manifest/纯 Core whole-file verifier → 原 parent+producer pair 原子封口/fan-in → 固定 route → 原总计划后续真实验收。不重复已验收切片。

## 前一次增量保存（2026-10-04；759e1cc2 native writer/resource WIP）

用户再次授权将当前新增代码推送到现有 Draft PR #507。仅追加防丢检查点，不合并 main、不改版本、不重写历史，不把保存成功当作实现完成。

- 上一远端保存点：`a06e20138e76db0a96ac9c2d9657aa128ca926f3`，已有 ancestry 保留。
- 本次仅保存 Core facts 测试语义修正、Daemon native writer、独立 resource owner 和本记录。原 Descriptor 逻辑迁入 resource owner，不是删除功能；没有新增全文件删除。
- Core 新合同已经统一构建，原严格反例 **15/15 GREEN**、完整 facts **111/111 GREEN**，均 exit 0、无 fail/cancel/skip/todo；source/test/dist 指纹前后一致。Core 测试文件指纹本次再次读回一致，复用既有证据，不重复跑相同套件。
- Daemon writer 已落原 native 返回点锁存、实际短写/零进展失败及 native/Host 分轴；resource owner 已落原对象能力、强持有、open/close effect lineage、unknown close 不重放。保存前 Daemon TypeScript 构建实际 exit 0；测试语法检查、diff check exit 0。
- **Daemon 新合同故障联测和资源模块全集尚未执行**；Tracker/旧 fixtures、restart/drain 接线、完整 terminal verifier、safe 封口及固定 production route 未完成。旧 2780/2780 不用于证明本次实现。
- 独立只读审查指出尚待处理的时间顺序风险：effect seal 先取 `createdAt`、payload 后取 `completedAt`，跨毫秒可能被严格 Core 拒绝。本次忠实保存 WIP，不隐藏该缺口，不为了备份改动生产逻辑。
- 公开 U gate 仍关闭，无 safe receipt、新包或本次 packaged GUI 验收；整个 contract gate/implementation stages、U/T、Harness 目标仍 active。新密钥、真实数据库、安装包、截图及忽略的 output 不纳入本增量。
- 推送前扫描当前增量，正常执行 pre-push；推送后读取远端 branch/PR HEAD 校验完整 SHA。实际终态写入本地接续入口，不提前声称远端保存成功。

下一实际入口：修正 seal 时间顺序并运行 Daemon 七项故障合同与资源回归 → fixtures/Tracker/restart-drain → 相关完整套件及独立窄审查 → 完整终态/纯 Core verifier → 原 pair 原子封口/fan-in → 固定 route及总计划剩余真实验收。不重做已验收切片。

## 前一次增量保存（2026-10-04；a06e2013）

用户要求将当前进展再次推送到现有 Draft PR #507。本轮只追加 WIP 防丢保存，不合并 main、不发版、不重写历史；已有保存点不重复推送。

- 上一远端保存点：`90d9af8969fd131d85610fa54065d1d0b56414b7`。
- 新增范围为四个源码/测试路径及本记录：Core `host-office-local-records.ts`、新纯校验模块 `host-office-local-observations.ts`、`host-office-local-facts.test.mjs`，以及 Daemon `office-local-writer.test.mjs`。
- Core 严格校验已落源码：resource lifetime、native/Host 分轴、实际 bytesWritten、immutable seal 的 lineage/时间/精确字段边界；直接拒绝旧单轴格式，不新增兼容回退。新模块只验证事实，不赋予 safe/settlement 权威。
- 本轮保存前两个测试文件的 Node 22.22.1 语法检查及 `git diff --check` 实际 exit 0；**没有统一构建新 Core/Daemon，也没有新源码 GREEN 或 packaged GUI 验收**。
- 已收取旧构建反例终态：Core 的 15 项严格合同反例 **0/15、exit 1**（均是应拒绝而未拒绝）；Daemon 的 7 项 native-return/短写/COMMIT/首次 fstat 反例 **0/7、exit 1**（目标断言失败）。这些 RED 留作后续修复证据，不改成通过。
- Daemon writer/Tracker/resource consumer 尚未适配。本轮增加的 Daemon 测试描述目标行为，不表示实现已完成；旧 2780/2780 仍只覆盖 `1d19a401`，不覆盖本保存点。
- 未纳入真实数据库、密钥、安装包、截图或忽略的 output 产物；没有删 WIP、没有改根 checkout。PR 保持 Draft，公开 U gate 保持关闭，无 safe receipt、固定 production route 或整体 packaged acceptance 完成声明。
- 推送后由远端 branch 和 PR HEAD 双读回确认，再把完整 commit hash 记录到本地 `output/e6-20260928/CONTINUE-HERE.md`；未读回前不声称远端保存成功。

接续不变：统一构建并核验 Core 严格 parser/fixtures → Daemon native 返回点锁存、短写和强持有 resource lifetime → 完整终态及纯 Core verifier → 原 parent+producer pair 原子封口/fan-in → 固定 route。总目标仍 active，不重做已验收切片。

## 前一次增量保存（2026-10-04；90d9af89）

用户再次要求推送到现有远端 Draft PR 保存一次；继续使用 `codex/e6-safe-continuation` 和 PR #507，不合并 main、不改版本、不重写历史。

- 上一远端保存点：`76600b95676552b98614955f022b3bc02f2265dc`。
- 本次追加已本地提交的 `1d19a401a41288aeac76e0e6ce7da9e168839205`：Office 成员清理、固定预算读取、FD close ownership 和目录残留策略。该提交的定向 **24/24**、独立 Tracker **1/1**、Daemon **2780/2780** 证据见 [Office writer verification handoff](../../development-handoffs.md#office-writer-verification-2026-10-04)；下方旧 writer RED 状态仅作为历史记录，不再作为当前修复状态。
- 另保存当前 `host-office-local-types.ts` 的**未完成合同升级**：增加 Host `resourceLifetimeId`，将 native syscall 结果与 Host transaction outcome 分轴，并定义实际 `bytesWritten`。Core records/parser、测试夹具、Daemon Tracker/writer consumer 尚未适配；不能称合同已接通、可构建或验收通过，旧 2780/2780 不覆盖这份新合同。
- 本次新增保存范围仅上述源码/测试/文档；未纳入新的真实凭据、数据库、安装包、截图或忽略的本地运行产物。没有删除 WIP，不改真实数据库或历史，不跳过 pre-push 凭据检查。
- PR 保持 WIP/Draft；本次仅防丢备份，不构成安全完成证明、production route 上线或整个 packaged acceptance 完成。公开 U gate 继续关闭，未知效果不标为 safe。
- 推送成功必须由远端 branch SHA 和 PR HEAD 双读回确认；最终 hash 写入本地 `output/e6-20260928/CONTINUE-HERE.md`。该本地证据目录仍不在远端备份范围。

保存后直接继续：严格 Core parser/fixtures → Daemon native-return latch、实际短写和 resource lifetime → complete terminal/纯 Core verifier → 原 parent+producer pair 原子封口/fan-in → 固定 route。既有时长/H2/R03/MCP/Media/Reviewer 切片不重复执行。

- 实施分支：`codex/e6-safe-continuation`。
- 提交前 HEAD：`3ffd26818bb399c5bf7350ed38a14e6db0d26ed1`。
- 保存范围：该专用工作树当前全部非忽略源码、测试、设计、语言目录、锁文件及已有 tracked 证据图片。原清点 572 路径，其中 203 个新文件；另加入本记录。
- 本地保存步骤未改根 checkout、未更换分支、未合并 main、未推送/创建 PR、未改真实数据库/历史。用户随后另行授权远端草稿 PR 备份，见下方补充。
- 唯一既有文件删除是旧 `apps/web/e2e/ui2-channel-proposal-input-migration.spec.ts`；它在本次保存请求前已处于删除状态，本次没有额外删代码。旧版本仍可从父提交恢复。

## 已核对的最新证据

- Office local Core facts：Node 22.22.1，完整 **41/41**，0 fail/cancel/skip，exit 0。
- Office preparation：作者隔离构建，真实 SDK **115/115**，0 fail/cancel/skip，exit 0。
- Snapshot reader：此前 **12/12**，本次独立静态窄复核无剩余确认 finding。
- Office typed enum 与同步 pre-effect 合同：分别真实 RED → GREEN **5/5** 和 **3/3**；原失败日志保留。
- 本次 Daemon TypeScript build exit 0；`git diff --check` 通过。
- 上述是不同源码范围的证据，不能拼成当前全仓完整验收。当前安装 QA 包不含这些最新 U 增量；本次没有新包或 GUI 验收。

## 必须继续处理的当前 Office writer WIP

新增 fixed writer / private reservation / member ledger / Tracker 接线仅到观察层。未接 production route，未颁发 safe receipt，公开 U gate 仍关闭。

1. Member ledger 将外部替换 inode 误收编，故障清理可能删除外部文件；实际隔离文件反例已 RED。
2. 写后 member 读取使用 path `readFileSync`，缺硬预算；禁止无界读取反例已 RED。需固定 descriptor/bounded read。
3. Tracker caller `mode` 与 Core descriptor 未绑定的反例已 RED。修复已落盘，但**尚未运行该修复 GREEN**。首次该反例缺 required kind 是夹具错误，另保留纠正后的实际 RED。
4. 原 FD 的 open 后 observation/fstat 失败、close 抛错后的不重放、retained lifetime/资源清理仍须补齐。
5. 实际 `bytesWritten`、FD lifetime、完整 member finalization、纯 Core whole-file verifier、原 pair 原子封口/fan-in、精确 route 仍须实现。
6. Node path 检查不等于抵御 hostile ABA 的 descriptor-relative OS 原语，不可在验证前声称原子路径安全。

当前 writer 初始矩阵 **2/4 pass、2 fail**，不是 GREEN；新增 Tracker mode 实际反例 **0/1**。本保存提交包含这些尚未收口代码和失败测试，不能作为合并/发布候选。

## 后续执行顺序及禁止重做项

接续先处理上述已复现缺口 → 完整 Office local writer/verifier/route → live Office/Cua/Chrome receiver enforcement 与借用资源隔离 → retained restart → answer continuation/ACK/delivery/recovery/API/UI → fresh packaged macOS Computer Use 联合验收 → combined review/PR/CI/merge。

时长、H2、R03、历史 diff、Media、ordinary MCP HTTP、tracked stdio、Reviewer 已验收切片不得重复当作新进展。三种会话统一组件和原始 evidence 边界保持。总体 contract gate/implementation stages、U/T、Harness 目标仍 active。

## 本地证据位置

详细入口是本工作树 `output/e6-20260928/CONTINUE-HERE.md`，并参照 `U-OFFICE-LOCAL-FACTS-20261004.md`、`U-OFFICE-PREPARATION-FROZEN-20261004.md`、`U-OFFICE-TERMINAL-VERIFIER-CONTACT-20261004.md`。

`output/` 内日志、截图、打包产物等仍保留在本地，按原忽略规则**不纳入这次代码提交**。不能把此 Git 保存点称为所有本地数据/测试数据库/安装包的备份。

仓库安全扫描的 4 个命中已逐项核验为测试假值或 `Users` Unicode 正则误报：两处 getter 第二次读取 sentinel、一处顺序字符构造的脱敏测试假 key、一处 `Users` 正则。本地保存步骤未放宽扫描器或改动冻结夹具；没有把运行凭证写入提交。该历史扫描不能标为 GREEN；后续收口验证单独记录。

## 后续授权：远端 Draft PR 备份

- 原本地保存提交 `c051c30ef0d747a8046eb98807cc4f9fad3b186a` 保留，不 amend/reset。
- 用户授权推送同一实施分支并创建 Draft PR；不合并、不改 main、不改版本、不作为发布候选。
- 第一次推送被 pre-push 凭证扫描拦住，远端没有创建分支。两个命中均为测试合成值：带密码 URL 的拒绝夹具，以及 sealed snapshot/public diff 的脱敏假 key。
- 用明确的 `PLACEHOLDER`/`EXAMPLE` 假值替代，保持非空 URL 凭证拒绝和 OpenAI-shaped redaction 测试语义；不放宽扫描器、不加入 allowlist、不跳过 hook。
- 测试夹具清理只覆盖这两个测试文件。不会改变上述 Office writer 缺陷、生产 route 或 GUI 验收状态。
- Node 22.22.1 的这两个测试文件定向回归实际 **29/29**，0 fail/cancel/skip，exit 0；`git diff --check` 通过。这不是全仓门禁或最新 packaged GUI 验收。
- 推送/PR 的真实结果、完整 head hash 与 focused test 日志在本地接续入口读回记录；没有远端读回前不声称已备份。

### packaged acceptance 全量独审后的修复状态


日期：2026-10-13。实施分支：`codex/e6-safe-continuation`。
本记录区分局部修复、独立复核、远端备份、完整验收及合并，不替代正式审核批准。

## 最新状态覆盖：2026-10-14 checkpoint 保存与 A11 增量测试

本段覆盖下方较早的 PR 保存阻断与 A11 未验状态，不改写其历史执行记录。授权 checkpoint 已正常推送到 #533 的 `1a2046c86c659fd40b62fc762bfa7a6583540589`；原 `815e307c` 和 `8e185a8c` 有本地备份 refs，新提交 tree 精确等于原 `815e307c`，未 force-push 或改 main 历史。PR 读回仍 OPEN/draft、未合并。最新远端 main 为 `4a6480196b0656e733b11376f088494f168ad47f`，本 checkpoint 只整合到 `dfb61aca`，不能称已追平 main。

A11 的四个新增 test/support 文件已完成限定验证与未参与实现者的最终增量独审：

- 真实 Daemon REST、隔离 SQLite、owned native socket 最终矩阵 16/16，fail/cancel/skip 0，actual exit 0。覆盖 check/analyze/import 的预执行拒绝、submit/poll/collect 失败与成功；核对 Job/WorkUnit/Attempt 三层终态、真实 semaphore 获取和释放、submitted handle/recovery 与调度解绑、配置/source/input 保留，以及第二下载失败时第一 artifact 的真实 row/file/bytes 保留。
- 实际默认 30 秒 deadline 为 parent 4/4（一个容器与 DNS/headers/body 三场景）；IPv6 HTTP/TLS 与 mapped-private 拒绝为 4/4。两组 actual exit 0、零 fail/cancel/skip，未缩短生产 timer，未重跑既有已验事项。
- 四个完整相邻文件为 84 tests / 83 pass / 0 fail/cancel / 1 skip，actual exit 0；唯一 skip 是既有 child 父占位，不能称 84/84 或零 skip。不累计历史重跑或 child 数量。
- 独审报告 `output/e6-20260928/a11-public-http-final-incremental-review-20261014.md`，SHA `be5363f8d550bcd894635dde1721ccbf7384cc5a20aa3fdfb3de0460390734a1`，`PASS_SCOPED_WITH_LIMITS`、`approved=false`；四新增文件与八组 source/dist SHA 匹配，范围内无新确认 P1/P2。独审者只读源码/日志，未本人重跑测试或 build。

这组新增仅测试和状态文档，产品源码/依赖未改。100ms 观察不证明 restart、长期恢复或跨轮 exactly-once；测试视频 bytes 不冒可播放模型生成媒体。公开 API 仍使用既有 generic error envelope，未新增网络细分错误码；exact packaged Electron/source 对应、真实 GUI、具体 Office 审核记录批准、最新 main 整合与适用 CI 仍有各自门槛。总目标继续 active。

## 最新状态覆盖：A21 已保存，A09 后继验证与独审已收口

本段优先于下方早期候选记录。A21 的普通进度 checkpoint/head、Core activation、Runner context 安装和 Daemon producer/recovery 已完成具名局部验证及独审，并保存到本地和远端 `26a3cbd53a13c794c3ad50ead923ec2b523445ab`；不再按旧段重新实施。最终独审与实际执行回执分别是 `output/e6-20260928/office-full-content-review-20261010/a21-daemon-ordinary-progress-final-independent-review-20261013.md`、`a21-root-daemon-final-receipt-20261013.md`，不代表完整 Office/packaged acceptance/GUI 批准。

当前 A09 后继使用单一 Core recurrence domain：Daemon API/调度与 SQLite author admission 共用纯计算；Draft 的 RRULE 进入现有 `draft_json` 及 canonical CAS，不新增表。确认事务先验证已确认事实、fresh snapshot/source，再按实际确认时间校验可运行性，写 thread 前拒绝不可运行规则。历史坏定义仅 typed recurrence calculation error 单项隔离；due 清理或重新注册的数据库错误仍走 workspace failEntry，不改已完成 Run/AutomationRun 事实。密集 DST gap 和第二 fold 均真实 RED→GREEN，最终八个完整文件 184/184、打包源码回归 296/296、两层类型检查通过，fail/skip 0；16 个冻结源码/测试哈希已逐项核验。最终增量独审与限定保存状态见接续入口，不称完整 packaged acceptance 完成。

PR 的最近实时处置以 `output/e6-20260928/pr-merge-live-disposition-20261013-0635.md` 为准：main 为 `dfb61aca41dfb1ab9e91df028debb2c5f732c433`；#527 已关闭未合并，#528–531 和 #537 已外部合并；#533 仍 draft 且锁文件冲突，#538–542 缺当前 head 测试/审查通过证据，全部 HOLD。主 CI 仍停用；本轮没有 merge、发布、启用 CI 或管理员绕过。

Office required authored inventory 已补入本次两个 recurrence 模块和此前 A21 的八个漏列运行源码。完整 real-esbuild/缺失输入/changed bytes 回归取得 296/296、fail/skip 0；Native 编译和 codesign 仅 synthetic fixture，不是新包执行或真实 GUI。最终未实施者增量独审 `a09-final-independent-review-20261013.md` SHA `13379c8cf5c2a0e400a647fc8087529b6d2641a24f5d2be72499b734c2078a95`，`PASS_SCOPED_WITH_LIMITS`、`approved=false`；16/16 精确冻结输入一致，范围内无剩余已确认 finding。限定 commit/远端保存另见接续入口；不能继承旧 approved。

## 已完成的局部闭环

| 根因 | 修复边界 | 实际回归 | 独立复核 |
| --- | --- | --- | --- |
| B003 | External-work 准入与取消使用原子状态 CAS 和精确 lease；Host 投影失败保留真实发送/执行事实，返回 503，不伪造执行失败或授予重发权限 | Core 完整 45/45；Host 完整 25/25；build、直接类型检查及限定 diff check 通过 | 原独立审阅者复核其发现的 Host 收尾缺口，无剩余已确认严重问题 |
| A08 | Draft 确认在同连接事务内建立 thread、definition 和 source pointer；反向 update/discard 不能覆写已确认终态；重复 discard 不改变原终态时间 | Core 完整 10/10；新 HTTP 与原 API 完整 12/12；build、直接类型检查及限定 diff check 通过 | 原独立审阅者复核真实双连接 RED→GREEN，反向 writer 候选关闭 |
| A22 | Parser 接受 exact primitive `approve/deny/manual`；Coordinator、Host、Core 各有独立权限守卫；畸形判词保持人工审批，不隐式写 deny | 新回归 55/55；五文件完整邻近 164/164；合法批准的真实命令仅执行一次，重复恢复不重放；build、直接类型检查及限定 diff check 通过 | 未参与实现的独立审阅者核对十个最终源码 SHA、控制流和日志，无已确认 finding |
| A09 长定时器/失败收口 | Node 单段 timer 有界；唤醒重读真实 due；首次、refresh 和异步收尾持久故障进入可恢复 error；旧 entry/generation 不能撤销后继 | 产品矩阵 21/21，随后独立旧 entry 隔离 1/1，原 API 5/5；build、类型检查及限定 diff check 通过。不是拼成一次 22/22 | 原未实施者复核同一异步收尾 finding 的真实 RED→GREEN，限定源码字节范围关闭 |
| A11 实际连接/事实边界 | 一次审核 DNS 全答案并固定到实际 socket；不可变审核集合内的连接回退保 Host/SNI/TLS；redirect 每跳重审；绑定不可克隆/复用；清理先于 completed，COMMIT 后不重发 | 三组分别 6 tests/5 pass/1 skip、25/24/1 skip、4/4/0 skip，均 0 fail/exit 0；HTTP/TLS fallback 直接 child 各 1/1、0 skip。两个 suite skip 是防递归 child 占位入口，不能称零跳过；最新 build、直接 tsc/diff check 通过 | 未参与 A11 实现的审阅者核对十个最终源码 SHA、真实 child 接线和控制流，PASS_SCOPED_WITH_LIMITS，无新确认 P1/P2；上层真实 API/packaged/GUI 不在此结论中 |
| A33 readonly Attempt 血缘 | Core 在原 captured-owner 准入下对新 `tool_start/update/end` 缺失 Attempt 作精确 stamp，显式错配在 durable insert/JSONL 前拒绝；原 SQL fence 和既有审批历史不变 | 主最终 9/9、邻近 9/9、Core 全文件 8/8，均 exit 0、0 skip；26 次执行、19 个独立用例。真实 SDK read 只证明 start/end；Core update、单 read、主动重投旧 callback 不冒充 SDK update、跨 Attempt batch 或自然迟到 | 未参与实现者核对三文件、八份原始日志和真实 producer/consumer，PASS_SCOPED_WITH_LIMITS，无新确认 P1/P2；approved=false，不批准完整 packaged acceptance |
| B004/B005 Memory Markdown | fence-aware 结构解析仅剥一个 framing EOL，保 Body 字节、末尾 LF/CR、CRLF 和候选权威；skipped title 复用共享脱敏并正确计 aggregate；GET 与文件输出同源 | 最终 fresh build 后完整导入 16/16（7 parents+9 children）、导出 4/4、API 3/3；相邻 Core 24/24、Daemon 14/14，均 exit 0、fail/skip 0；Core/Daemon build、直接类型及限定检查通过 | 未参与实现者核对五 owned、24 份原始日志 SHA 和 API/SQLite 消费者链，PASS_SCOPED_WITH_LIMITS，无新确认 P1/P2；新 CRLF API 用例仅 dryRun，不冒实际持久化运行、GUI/packaged 或完整 packaged acceptance 批准；approved=false |
| A21 前置 Task 去重准入 | 仅真实同 Run 的 durable continuation 可以复用原 Task claim；同步快照重读实际 Task/Run/unit/source/target/claim，保留旧去重事实、资源和 semaphore 限制 | 最终准入20/20、相邻恢复2/2，零fail/skip；三条Task快照竞态增量RED3/3失败后GREEN；Daemon-only编译与限定diff-check通过 | 未参与实现者核四冻结文件、Host-only请求边界、Core fence及真实日志，PASS_SCOPED_WITH_LIMITS；不覆盖完整A21或新包GUI，approved=false |

B003/A08/A22/A09 上述回归均零跳过；A11 的两个 child 入口 skip 如上明确保留。各自实际执行者取得 exit 0。独立审阅者读取执行日志与源码，未重复执行测试；不能把继承的执行结果写成审阅者本人运行。

A11 后继 TLS fixture 已移除固定 synthetic key/cert，改为 Node crypto 运行时随机 P-256、短期自签 CA/SAN certificate；随机 key 仅在 native TLS 测试 API 内存 export，不落盘/记录、不关闭验证。初次真实 socket setup 因 Node 不接受 KeyObject 失败，日志保留；修正 API 边界后三组最终为 7/6/0/1、26/25/0/1、4/4/0/0（tests/pass/fail/skip），均 exit 0，四个直接 TLS child 各 1/1、无 skip。Root 对两文件完整新增 diff/helper/native 接线及实际日志作限定复核，未发现新确认 P1/P2。此后继不是全历史 secret scan 通过；已提交 synthetic fixture 仍存在历史，不改写、不绕 hook，正常 push 与远端 head 另行核验。

A22 首次 54 例的 43 个失败中，34 个是产品行为 RED，9 个是 fixture 血缘不足。修正 fixture 后，旧产品的 9 条真实链为合法 manual/deny 2 条通过、畸形判词 7 条失败。首轮 GREEN 的 approve 正例曾因 fixture 缺频道归属被生产准入正确拒绝；仅修正 fixture producer 后，最终 55/55 通过。失败记录保留，不声称首次即全绿。

## 正在处理，不能据此认定完成

- A09 RRULE/anchor 的本轮源码、完整实测与后继独审已完成，保存状态另列；上表旧长定时器证据不证明 error-entry restart 时旧 Run 仍 in-flight 的所有重叠执行边界，不能扩大为完整 packaged 验收。设计和失败保留见 `automation-recurrence-admission-2026-10-13.md`。
- A11 的上层 Comfy connection-check/analyze/import/submit/poll/collect 真实 API 失败回归与 IPv6 实际 socket 已按顶部 2026-10-14 限定记录完成；现有公开 envelope 仍用 generic code，不能称网络错误细分已全链统一。Electron packaged/GUI、restart/长期恢复等仍未验收。原 sanity/旧 sender RED/ambient 逐字日志未保存，不用最终 GREEN 补造原 RED。
- A11 两次早期未隔离 fixture 进入 store 初始化栈；defaultWorkspaceCwd 确认是实施树，实际 opened DB 文件及 before/after 未证。不能扩称用户日常 DB 被改或未改，不为补证重开/重置数据库。后继全部产品 Node 入口使用 fresh home 与默认 workspace 双隔离。
- A21 普通进度恢复已由 `26a3cbd5` 保存并完成具名局部独审：Core checkpoint/head/CAS 与 activation、Runner 普通 view context、Daemon producer/recovery 已接通验证。原 schema 缺失 RED 和 fixture 故障仍保存在 output，最终以具体 commit-port 失败/真实 worker crash/收尾矩阵及最终独审为准，不重复旧实施。Transport 是 loopback 替身，不冒真实 Provider/GUI；全量独审其他具名剩余项继续。

## 不变的验收与合并门槛

1. 原完整输入阅读已到 EOF，不重复全文阅读；阅读覆盖不等于内容批准。后继变更必须重新绑定精确输入并完成受影响独立复核。
2. Office 的具体审核记录仍须用户批准；本记录不生成 `approved` 或 `contentReviewComplete`，不授权正式发布。
3. 后继 fresh packaged macOS、真实客户端案例、问答/恢复/沙盒/Harness 联合矩阵仍未全部完成。上述局部回归不是新包 GUI 验收。
4. packaged acceptance PR 保持草稿；备份不是验收通过。主 CI 停用且无 checks 的 PR 不能当成通过；有冲突、已确认缺口或未达到原验收门槛的 PR 不合并，不使用 admin bypass。
5. 最近已核 #527 关闭未合并，#528–531 与 #537 外部合并；#538–542 缺当前 head 实测/审查通过证据，全部 HOLD。完整状态以顶部实时处置记录为准，不把外部 merge 当本轮操作或测试 GREEN。
6. 已完成的首次 main `6ddd5e6b75e314cc0fbeee370991c70c7383a0ff` 整合不代表 packaged acceptance 已合入 main；后继 `dfb61aca` 尚待锁文件受控整合。旧 main/packaged acceptance 的审核输入计数都不能覆盖本次新增 recurrence 与 A21 补列输入；不会自动刷新 approved，同事范围审阅不替代本分支具体用户批准。

## main 整合候选的新验证与剩余门

- 保 Pi 两包 exact 1.1.0、SDK57/RN0.86.3、Daemon/Runner Undici7.30.0、cache4.3，并入 main 的 image-size2.0.4/Forge/Braces/sprintf 两版本补丁及两侧测试并集。Metro0.84.5 没有 image-size 消费边：畸形图片 fixture 已校准到真实 Daemon→PPTX→image-size，RN/Expo 两条 Metro 资产正例独立保留，不移植 Metro0.87 patch。
- 离线 lock-only 和首 frozen install exit0，但实际安全首轮为14/16：braces 安装路径有 patch_hash，文件无防护。pnpm10 的 installDeps 先按 workspace-state 返回 Already up to date，原 force 命令仍未重import。仅将 exact 生成 cache `.pnpm-workspace-state.json` recoverable 移入 ignored 证据目录后，同一 frozen/force/side-effects-cache=false 真重import 1,293 个包、exit0；未删除用户数据、不改 manifests/lock/onlyBuiltDependencies 或 pnpm 安装源码。
- 最终安全42/42（Mobile/tooling16、Daemon2、downloader/formatting24），全部 fail/skip0；许可证、Mobile typecheck、Runner/Daemon fresh build:ci exit0。Pi1.1/SDK压缩邻近31/31、fail/skip0，是此次依赖整合后重新执行，不重做旧迁移设计。
- public 首轮6条告警均为固定 synthetic 测试 token 未明确带 test 标签；仅将三测试文件的合成字面明确命名为 test fixture，不改 scanner/allowlist、不编码或隐藏真实密钥。最终源码检查 exit0，当前4,576文件；两Memory完整文件7/7和A11实际Comfy native parent1/1均 exit0/skip0。这不是全历史 secret scan；历史 synthetic TLS key 限制保持。
- Expo install --check exit1，具体仅 expo57.0.27→~57.0.28、expo-dev-client57.0.19→~57.0.20 的新SDK57补丁要求；下一独立兼容步骤补齐，不升级SDK58，不把本次typecheck当配套检查全通过或真机验收。
- 三冲突及消费锚点的独立静态复核报告 `main-merge-scoped-review-20261013.md` SHA `e74f4266c85543925155647e91d4d550f77a8d2c7b5c3ca35c8d1b1d07834924`，STATIC_SCOPED_PASS_WITH_UNVERIFIED_RUNTIME/approved=false；独审没有亲自执行上述运行验证。原始日志位于 `output/e6-20260928/main-merge-*-20261013.log`，首失败保留。
- 审批恢复实际SQLite reopen/HTTP/SSE四个具名邻近4/4、exit0/skip0；Markdown链接334文件检查通过。以上 Root 的 tee 日志仅保存原始 stdout，进程 exit0 来自实际 exec/write_stdin 回执，不伪装日志本身含 command/exit 或独审亲自执行；后继合成fixture限定复核据此分开注明来源。
- 三测试命名增量独审 `synthetic-fixture-name-review-20261013.md` SHA `6ffc26c23ab95857ad033e13298c2d41ff7e401e6c1be8a22e72e91b25328198`，PASS_SCOPED_WITH_LIMITS/approved=false。三个新测试 SHA 与日志已冻结；旧 B004/B005/A11 的产品结论不变，但原整文件测试 SHA 不冒包含本增量。

## Dependabot 兼容子集与菜单回归后继

本组不接收 #527/#528 整组升级。只处理 Daemon MCP SDK exact1.32.1、六项 Radix exact patch、Expo~57.0.28 与 Dev Client~57.0.20；保 Pi1.1.0、RN0.86.3、Mobile React19.2.3、Daemon/Runner直接Undici7.30及安全补丁。Expo配套check现已通过；前节首次exit1保留为历史，不重复迁移SDK58或Pi。

四文件闭包独审发现 focus-scope1.2/slot1.4 真正传递minor，另有合法范围内的Expo json-file/env解析回落；没有把全部lock差异描述为升级。实际验证为MCP完整协议44/44、HTTP/SSE三层facade3/3、Pi/MCP/压缩三个完整文件34/34，全部fail/skip0；模型transport为测试替身，不使用真实Provider。Mobile类型与Expo配套、Runner/Daemon/ui/Web构建通过；不代表Mobile真机或新macOS包通过。

原浏览器运行先因缺匹配Chromium失败，未进入产品页面。将精确headless1243装入本QA ignored目录后，六选例实际4pass/2fail：sidebar空态fixture误含Engineering，菜单Escape未关闭。只在sidebar该空态case设channels=[]、增加初始可见与无Engineering断言，保全局factory和所有原断言；后继完整两例通过。

菜单根因是默认IconButton Tooltip保留窗口与双Radix dismissal模块栈竞争Escape。Tooltip/Dialog/Popover上游exact1.1.19，Menu/Toast exact1.1.20；原真实trace和Vite双模块支持诊断，未实跑旧HEAD依赖baseline，不宣称已证明为本升级新引入。仅禁用closed Tooltip动画的临时反证使原例1/1通过，随后撤除，不提交CSS探针、不给wrapper强制close。

最终根修是根pnpm精准override `@radix-ui/react-dismissable-layer@1.1.19`→`1.1.20`。这是**主动覆盖上游exact patch pin**，不是合法range dedupe。两版API/层栈核心相同，含primitive2.1.10→2.1.11闭包。新增单例回归从每个真实consumer锚点核CJS/ESM realpath，旧安装1fail→后继1pass；不是用root hoisting冒充实际消费。

后继fresh frozen/offline/force/side-effects-cache=false实际重import1301包、exit0。最新证据：

- 单例回归及原primitives完整34/34，零fail/skip；后继安全42/42，零fail/skip。
- 七完整spec 21/21、零fail/skip/exit0，其中20个mock浏览器真实DOM案例、1个viewport纯逻辑案例；无CSS探针/重试，含原菜单、Dialog忙碌禁止关闭/外点/Escape/焦点、Popover、Toast、Tabs、Switch、toggle-group、sidebar及三种会话反馈。不是真实Daemon/model或packagedGUI验收。
- fresh ui/Web build及Web typecheck exit0，原chunk/dynamic-import警告仍保留。许可证1211版本/23families通过，不替代binary notice审批。
- 五类consumer在当前实际Vite模块图同import `dist-C2VXoZer.js`，browserHash25122564；没有声称Desktop packaged图已核。

四测试隔离变更仅涉及fresh绝对cwd/first-run identity同源、strictPort和显式禁止复用、Switch焦点+Space及sidebar局部fixture。独立限定静态审阅无已确认越界；其旧NOT_GREEN判词与原4pass/2fail保持历史，后继21pass另绑日志，不回写旧报告。

原始日志在 `output/e6-20260928/dependabot-patch-*-20261013.log` 与 `dependabot-dismissal-*-20261013.log`。后继DOM日志自身包含启动隔离参数与DOM_EXIT；早期tee未保存完整命令/exit的日志由Root真实工具回执索引注明，不伪装独审者本人执行。

当前完整E6、nested Menu/父Dialog交叠回归、后继具体Office批准、新macOS客户端联合验收和适用CI仍未全部满足。原#527/#528还含范围外major/API/许可/Native或安装门，不能因兼容子集通过而合并整组。#533继续draft备份；未通过不合并、不启用CI、不管理员bypass。

## 证据定位与保全

本地完整执行记录位于实施树的 `output/e6-20260928/office-full-content-review-20261010/`：

- `b003-core-red-green.md`、`b003-host-red-green.md`、`b003-independent-review.md`。
- `a08-confirmation-red-green.md`、`a08-independent-review.md`。
- `a22-exact-verdict-red-green.md`、`a22-final-source-sha256.txt`、`a22-independent-review.md`。
- `a09-long-timer-red-green.md`、`a09-independent-review.md`；最终 scheduler SHA 为 `16974df4346f96afd896ec139a67dc55b497ba2db64eff6a46ffd949e6bb0a7d`，测试 SHA 为 `bd98f7758fee78934f4db96f4a5448d0bf3ee8ff7aa74137ef90163485f411d1`。
- `a11-http-pin-red-green.md`、`a11-independent-review.md`；报告 SHA 分别为 `a60e671df32eaca0a079f9ee874bf434232ed0d6eae155f1e5508c2892112f64`、`7136f8098be9a3060521fa61f0a3cf8ef89b4a67574895bd03f8624693c01d9e`。后继整合改变任一 owned 字节就重新绑定证据，不继承旧整文件 SHA 为新版本批准。
- `a33-readonly-lineage-red-green.md`、`a33-frozen-sha256.txt`、`a33-independent-review.md`；实现与独审报告 SHA 分别为 `6219199f70763a24980f494cb50e8cbe039bb3c9a4909fd5f004109daa86036f`、`9569e2175ef6d6218770ffd0d8a6d17712929df1fb601a28cc6bfc49aad6d9a1`。主最终日志是 `a33-green-closed.log`，不得用旧名含 green 的中间失败日志代替。
- `a11-ephemeral-tls-checkpoint.md`、`a11-ephemeral-tls-independent-review.md`；实现与限定复核报告 SHA 分别为 `15e714da5b55b0db0ab871e1eaa1d6bd6b03ebfc83c66e57c346453663a472e1`、`6b86376cf692448e9dd248a02d78da2e8157183ecd6b850e1f9af2e1d9ede460`。旧 A11 报告/freeze 不覆盖后继两个测试文件。
- `b004-b005-memory-red-green.md`、`b004-b005-final-freeze.log`；实现与冻结记录 SHA 分别为 `d49e614b4478131c5053c50a4dc0950d6fffe45c485790b21a01fc5e6f22a850`、`ba9d7659d018656d8ecf9a989a5f78dec4c80ad35f5c291538f8fc19c32462e9`。继承 build 回执明确不作原始逐字日志，最终 fresh build/tsc 及 post-build 测试另有真实原始记录；末尾 lone CR/两个严格 fence 补充负例仅 GREEN，不补造旧 RED。
- `b004-b005-independent-review.md`；最终限定独审 SHA `8f9232f2de2b1add51ba846860cf8b2dcfa2d89c273a043b9cb0212cd6fefae1`。Root 全文读回并现场匹配报告与五 owned SHA；不重复执行已通过的 Memory 测试。一次最终三文件共 23 个 Node tests（14 顶层、9 子测试），相邻六文件 38 个顶层；不累计重复运行。

不修改根 checkout、日常数据库或另一 writer 的 `harness-delegation-storage-checkpoint-2026-10-09.md` WIP。仅对明确归属、完成局部闭环的修复作备份；未完成或他人 WIP 不批量 stage，不 reset、clean、stash、force-push 或删除分支。

### packaged acceptance 与 main 的受控整合记录


日期：2026-10-13。唯一实施树为 `ling-e6-continuation/ling-stack`，分支 `codex/e6-safe-continuation`；不修改根 checkout。

## 目标与边界

用户要求 packaged acceptance 与 Dependabot 两边处理，未通过的 PR 不合并。本次是已保存 A09 HEAD `af786bdbc99eb575203a5915b2f5bf1d30fbab7a` 与远端 main `dfb61aca41dfb1ab9e91df028debb2c5f732c433` 的本地非快进整合，不是把 packaged acceptance 合入 GitHub main。

main 后继三提交：#528 的 Electron/Playwright/Vite/plugin-react 开发依赖和打包断言；#536 的入门/社区文档；#537 的 OfficeParser8/docx/diff 兼容改动及依赖更新策略。合入对应源码与测试，不能仅修改锁。

## 冲突解析与保全

实际 merge 唯一冲突为 `pnpm-lock.yaml`。只读候选内存批量选 ours 会生成重复 YAML key；整份 theirs 会回退 packaged acceptance Pi/Mobile/MCP 和安全补丁，因此都不采用。

用已提交 packaged acceptance 原锁作 seed，原样应用 #528 的开发依赖锁增量，再由 pnpm 按最终自动合并 manifests 重解析。离线缓存只认识 Electron44.6，首次失败日志保留；在线 metadata 解析 actual exit0。最终锁唯一键合法，145 项依赖声明匹配全部20 importer，较A09锁151新增/142删除；frozen/ignore-scripts/force/side-effects-cache=false 真重import1302包，actual exit0，不修改配置、不绕hook、不清理真实数据。

保留 Pi双1.1、SDK57/React19.2.3/RN0.86.3、MCP1.32.1、directUndici7.30、全部安全 patches 和 Radix dismissal精准override；纳入 Electron44.7、Playwright1.64、Vite8.3.4/plugin-react6.1.2及OfficeParser8.1.1/docx9.9/diff9。packaged acceptance Radix其他minor锁定版本保留，不声称完全照搬 #537 每项升级。

main 自带的 Office/codesign 审核记录保持上游来源，不由此次 merge 自动批准新 packaged acceptance 输入。A09 16输入仍与冻结一致。另一writer `harness-delegation-storage-checkpoint-2026-10-09.md` 未改、未stage，diff SHA仍312530d527ff7d209c8c281de4bc17e27261bfb7d15358a9006a281dc59e43db。

## 本次实际验证

原始日志位于 `output/e6-20260928/main-dfb-*-20261013.log`。所有产品测试入口清空继承环境，使用 `/tmp/ling-e6-main-dfb.SqnVln/user` 和独立 default workspace；直接 Node 集成还从独立 workspace 启动，不接日常数据库或真实 Provider。

- Daemon 与其 Core/Runner/公共依赖全链 build：actual exit0。
- Web/ui/conversation packages 及 Vite8.3.4 build：actual exit0；原有 chunk/dynamic-import警告保留，不标作性能验收。
- 十个完整 Node 文件：218/218、fail/cancel/skip0、actual exit0。包括实际 Office SDK bytes、共享原子settlement/取消、OfficeParser三格式、Pi1.1压缩/审批恢复、实际loopback Node fetch、共享overlay singleton、打包配置与Dependabot政策。
- 安全三组16/16＋2/2＋24/24，合计42、fail/skip0、actual exit0；验证实际安装的cache、图片解析、Forge、Braces、sprintf及消费边。
- Mobile typecheck actual exit0；Expo57配套离线check exit0，仅bundled/offline映射，CLI明确提示离线验证有限，不冒fresh远程依赖数据库或真机。
- 未实施者限定静态复核：PASS_SCOPED_WITH_LIMITS、approved=false；详见ignored `main-dfb-static-integration-review-20261013.md`。审阅者不冒领Root运行结果。
- 新增文档链接检查340文件、许可证检查1212依赖版本/23许可族均actual exit0。fresh源码公开扫描首次RED2为A21新测试合成凭据未明确标test；仅改两行样例字面，保产品凭据拒绝和原断言、扫描器/allowlist不改。完整该文件40/40、fail/cancel/skip0、actual exit0，fresh源码扫描4593文件actual exit0。原RED保留；二行增量由未参与改动者窄审通过，approved=false。A21旧整文件冻结不覆盖该test新SHA，后继记录为`main-dfb-fixture-credential-review-20261013.md`，不冒全历史secret scan通过。
- Playwright1.64匹配headless1248/ffmpeg1013安装actual exit0，不删除旧浏览器。八个完整spec的新矩阵25/25、零fail/skip、actual exit0（23浏览器案例＋2组件出口/viewport逻辑案例）；包括main改过的共享会话包边界、菜单/焦点/外点、Dialog忙碌/主题、Popover/Toast、Settings及三种会话反馈。Vite53129、API17891被mock、reuse0/retries0/traceon，fresh双隔离`/tmp/ling-e6-main-dfb-dom.6sgnih`；Vite实际defaultWorkspace变量与mock workspace一致、继承环境清空。日志`main-dfb-dom-20261013.log`与ignored trace目录保留，不改源码截图目录。不是旧1243或旧21例代签、真实模型或packaged macOS验收。

## 尚未完成与准入

这是draft备份范围，不是完整E6、Office原生执行、macOS新包或正式发布验收。安装ignore-scripts不证明新Electron binary已下载/运行。解析的既有Pi/OpenAI Undici peer提示未隐藏，实际directUndici loopback和Pi合约通过不扩大为全部真实Provider兼容认证。

#533仍需当前head适用CI、完整验收及审查；主CI停用/空checks不是通过。当前开放#533/#538–543均HOLD；后继只读队列复核已经完成，记录`main-dfb-pr-queue-review-20261013.md`：#539 React peer不满足、#540 SDK57/58混用、#541 Pi混版本闭包未适配；#538无确认静态缺陷但未验、#542 Undici major交界需实测、#543纯文档无确认缺陷但仅Windows packaging证据/作者要求未合并。全部exact-head checks/reviews为空，不代签通过、不关闭PR。#527关闭、#528–531/#537外部合并是既有事实，不重放或冒本轮合并。

后继继续A11上层API/IPv6、相关新增依赖的Office增量内容审阅与具体用户批准、fresh macOS联合矩阵及总计划其余具名项。没有新增产品设计选择；Office批准与适用CI/完整验收门未解除。最终本地merge/push/PR head及冲突状态以接续入口和live读回为准。

### packaged acceptance main 整合检查点 — 2026-10-27


这是源码整合记录，不是总目标完成、正式发布或 packaged GUI 验收结论。
下表冻结于整合提交 `d369e4ca`；其后发现的五项缺口、修复和最终验证见
`main-integration-record-hardening-2026-10-27.md`，不得用此处早期结果代替后继字节的证据。

## 固定输入与保留原则

- packaged acceptance 输入：`f1357986fa273e809b495c7753517f9527ecbbbb`。
- main 输入：`d507c0480e95a47b5fe40e354c48eb7110c8c351`。
- 共同基线：`b3403df97c50e0cf54ea22765e0ebda64219e6d6`。
- 使用普通 merge，保留 packaged acceptance 的 111 个和 main 的 32 个独有提交，不重写历史。
- main 的既有 CI 文件随输入保留；未启用、手工触发或新增本项目 CI 改造。

## 组合差量

1. AppShell 同时保留 message thread 和 branch root thread 参数。
2. 频道控制器保留 packaged acceptance observation epoch、暂停与 no-replay 边界，组合 main 的
   单一错误归属以及 workspace/branch 隔离。
3. 私聊保留 observation-owned publication，持久 assistant reply 拥有其错误，
   不额外显示重复的 workspace banner。
4. Daemon 同时保留 Harness 实际收尾和非 loopback 监听的 token 准入。
5. 55 个 catalog 逐 key 三方合并并由原工具重建 revision，未整份选 ours/theirs。

构建暴露 panel feedback 缺必填 workspace identity，现使用读请求捕获的 cwd。
组合回归还确定性复现：已收到终态 Host 业务错误后，typed transport loss 与暂停
分支会吞掉该错误。现先保留终态事实及其原错误 owner，再处理观察丢失；暂停时
不补读、不重发。原 RED 与最终 GREEN 日志均保留。

## 当前证据

| 检查 | 实际结果 |
| --- | --- |
| Frozen install、受影响依赖包编译 | exit 0；锁文件未重新生成 |
| Web tsc/Vite build；最终修改后 typecheck | exit 0 |
| 最终 Web 单测 | 1005/1005，无失败、取消、跳过 |
| Daemon continuity、收尾、监听、通知及 IM 组合 | 65/65 |
| Office＋诊断 | 15/15 |
| HTML preview＋marketplace | 7/7 |
| Desktop 原生 notice＋secret-worker 包装契约 | 7/7 |
| notification/HTML contracts | 6/6 |
| Localization 单测＋catalog audit | 20/20；55 catalogs、6890 keys |

详细命令、结果和原始失败日志位于本地
`output/e6-20260928/main-integration-progress-20261027.md` 及该目录的同前缀日志。
上述测试范围不同；不是全仓库全量重跑，也不是模型或客户端验收。

## 明确未完成

- 当前已运行的 QA App 仍绑定 f1357986 和原 ASAR，不覆盖此 main 整合组合。
  macOS 锁屏阻塞内置 Computer Use；未绕过锁屏、重启该实例或伪造截图。
- “只补 Node 依赖范围、续接冻结操作”的实现与 capture013 模型规划已通过，
  但客户端真实问题/回答、命令仅执行一次、正常 Quit 仍待原专用案例验收。
- main 改动了原生依赖、Office/打包输入；需新的差量独审、审核输入绑定和组合包，
  不能将旧 Office 审核记录直接视为覆盖新字节。
- P3 剩余真实客户端矩阵、H09 硬输出预算与本人认证、P5 最终 PR/main 核验仍开放。
- CI 继续按用户要求不处理；不正式发布、不做 Windows、不升级全局 gstack。

接续以本地 `output/e6-20260928/CONTINUE-HERE.md` 顶部最新覆盖为准。
