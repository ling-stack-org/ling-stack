# F3-B Real Pilot Access Audit

- Status: **BLOCKED**
- Audit date: 2026-11-09
- Audit baseline: `origin/main@0e56b76babc3ea10d7b023df3d5aaaab8a3c0011` (PR #659 merge commit)
- Audit scope: only read code, tests, branches and running resource verification; do not start real Run, Provider, model or paid tasks, do not modify the concurrent implementation workspace.

## in conclusion

F3-B is currently unable to launch a real pilot. The mainline already has the evidence format and read-only adaptation of F1/F2 and F3-A/F4-01, but the execution authorization, trusted isolation, real operation closed loop and unified budget required by F3-B are still not closed on the same merged baseline.

The startup conditions for concurrent write tasks are more stringent: the safe concurrent branch has local implementation and controlled transfer testing, but the branch has not yet been pushed, PR created, or merged; its own plan also makes it clear that the real provider, packaged, cross-platform, and review/CI/merge access control has not been completed, and ordinary workflow write concurrency remains closed. Therefore, the code or tests of the in-progress branch cannot be regarded as the execution permission of the current mainline.

## Baseline and evidence

| Project | Actual Evidence | Decision Boundary |
| --- | --- | --- |
| Mainline | `origin/main` is `0e56b76b`, corresponding to the merge commit of [PR #659](https://github.com/ling-stack-org/ling-stack/pull/659) | This commit contains F3-A/F4-01 adaptation and does not contain safe concurrency implementation |
| F3-A Regression | `node --test --test-concurrency=1 scripts/framework-assurance/execution-evidence.test.mjs scripts/framework-assurance/diagnostics.test.mjs`: 31 passed, 0 failed, 0 skipped, 0 canceled | Proves fixture identity and read-only diagnostic bounds, does not prove real Host execution |
| F3-A semantics | `execution-evidence.mjs` marks the results as `fixture_replay`, `not_assessed`, and retains the `no_live_run_acceptance` restriction | cannot be used as A13 real Run -> evaluation evidence chain |
| In-transit concurrent implementation | Local `codex/ling-multi-agent-safe-concurrency` is `9af03db6`, relative to mainline `33 behind / 36 ahead`; `codex/ling-multi-agent-delivery` is `3243b25d`, relative to mainline `33 behind / 38 ahead` | Neither branch is an ancestor of the mainline; GitHub branch search does not have a corresponding remote branch |
| In-transit testing | In-transit branches include `workflow-isolated-parallel-integration.test.mjs`, `workflow-multibranch-integration.test.mjs`, `workflow-repository-fence.test.mjs` and other files | File existence and local records cannot replace the merged review, CI, Host and platform acceptance |
| current resource site | current audit worktree standalone; `LING_STACK_HOME` is not set. Another session already has an isolation fixture occupying `64817`, and the Web preview occupies `4192`; the disk is available about `370 GiB` | No dedicated running data root, port, output directory and complete resource margin certificate have been established for F3-B; no existing processes are preempted in this round |

## Eight access checks

| # | Access Items | Status | Evidence & Impact |
| --- | --- | --- | --- |
| 1 | Implementation baseline for source code verification | **Blocking** | Mainline search cannot find `pi_host_isolated_files_v1`, `workflow-isolation-execution`, `workflow-merge-apply`, `workflow-repository-fence` and concurrent integration tests. The relevant implementation only has local unmerged branches. |
| 2 | Host permissions, capability classification, admission, execution generation constraints | **Blocking** | The main line has a normal Run/approval/fence/runner acceptance contract, but there is no complete Host admission chain of the F3-B isolation profile. General permission checks cannot be extrapolated to concurrent execution authorization. |
| 3 | Trusted isolated execution profile | **Blocking** | Mainline does not have a real isolated execution profile available for use by the F3-B pilot. The current rules prohibit fallback to any shell on the host; the Pi/Host test of the in-transit branch uses a controlled transport and does not form a real Provider or packaged evidence on the mainline. |
| 4 | Run/evaluation identity, artifact archiving and restoration fixtures | **Partially Passed** | F3-A 31-item regression covering Run/WorkUnit/Attempt, runtime/fence, snapshots, artifact, claim, unknown effect, and idempotent replay. The adapter returns `fixture_replay/not_assessed`, and the real Run/Host archiving interface is not yet connected, so it only satisfies the fixture prerequisite and does not satisfy A13. |
| 5 | Stop, cancel, restart, authorization invalidation | **Block** | The mainline already has cancellation and resume contracts for normal execution; there is no evidence that these semantics have been bound to F3-B's isolated execution type. True drains after cancellation, old generation rejection, permission revocation and restart non-redispatch must be demonstrated on the same merge baseline. |
| 6 | Concurrent write isolation, result merging, conflict, approval application | **Concurrency phase blocking** | The in-transit branch contains the corresponding module and controlled tests, but is not merged; its plan will still keep normal workflow write concurrency turned off. Serial F3-B also cannot borrow from this set of unmerged evidence. |
| 7 | Provider/Total Budget/Subcalls/Tool Loops/grader/In-Transit Reservations/Over-limit Stops | **Block** | Mainline `runner-pi` Already have reservation/settlement ports and token constraints for a single Provider invocation; an F3-B pilot has not yet been demonstrated across all sub-calls, tool loops, grader's total amount/currency ledger, in-transit reservations, and over-limit stops. Distribution of unknown amounts must be stopped. |
| 8 | Isolation of data directories, ports, output locations, and resource margins | **Block** | The current worktree is isolated from the code directory, but there are no dedicated `LING_STACK_HOME`, ports, and output directories this round; there are other session fixtures in place. The disk margin has been observed, but the CPU, memory, provider quota, and resource budget for this complete run have not yet been evidenced. |

## Allowed to continue

- Continued maintenance of fixtures, read-only diagnostics and reporting formats for F3-A/F4-01.
- Conduct code review, contract verification and test design on the safe concurrent branch; do not regard it as a mainline capability and do not make changes in its work area.
- F5 continues to perform A17 contract inspection; it does not implement node rerun, and does not add rerun API, buttons, status or approval actions.

## Unblocking sequence

1. Split the safe concurrency implementation into auditable PRs, complete review, CI, merge, and record the actual `main` merge SHA; re-audit with this SHA.
2. Complete and verify F3-B's Host admission, isolated profile, generation/fence, stop and resume closed loop on the merged baseline; remain blocked when there is no profile.
3. Connect the Run/WorkUnit/Attempt, artifact archive and evaluation associations of the real Host to F3-A, leaving the real evidence chain and failure/lack of evidence/cancellation unconfirmed stop samples of A13.
4. Freeze Provider, model, amount and currency, maximum request/Token, tool cycle, sub-agent, grader, in-transit reservation, over-limit and unknown result stop rules for a pilot to form an A14 ledger.
5. Before running, allocate independent `LING_STACK_HOME`, workspace cwd, temporary output directory and unoccupied ports for this pilot, and verify that the ports/processes of other sessions are not reused; run the T01 read-only task first.
6. Only after A13/A14 is passed, the concurrency will be evaluated according to A15; writing tasks must first complete the joint acceptance of worktree, result convergence, conflict, approval application, cancellation and restart.

Until all the above conditions are closed, the conclusion remains `F3-B BLOCKED`; no real models, providers or paid tasks are run.
