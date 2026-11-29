# F3-B real pilot access audit (additional access evidence pre-increment)

- Status: **BLOCKED**
- Audit date: 2026-11-11
- Implementation starting point: `origin/main@841dab4d`; actual merged baseline: `5990095f06d9a03c95ceb307e57f529afd462dcb` (PR #676)
- Implementation branch: PR #684, `codex/ling-evaluation-association`; Incorporated admission proofs for #676 and root run budget fixes for #685
- Audit scope: Admission evidence projections, contracts, client adapters, and controlled SQLite/Git regressions; does not start real providers, models, daemon production processes, or paid tasks.

## in conclusion

The F3-B real pilot still cannot be launched. This round has implemented the "admission evidence pre-positioning" capability: Daemon can start from the initialized
workspace Store read-only projection Run/WorkUnit/Attempt, fence, stop evidence, artifact digest, delegation
Completion status, budget, and binding/merge/approval/apply status for isolated workflow; framework-assurance
Clients can associate this projection with a frozen task input and keep it `not_assessed` or fail-closed when unknown or incomplete.

This capability solves the interface gap of "how to verify evidence before starting a real pilot", but it does not mean that the real pilot has obtained execution permission.
Admission proof implementation has been merged through PR #676, and PR #685 has completed the zero delegation step time root Run budget/Provider
charge was incorrectly projected as a fail-closed gap of `not_applicable`. Real Provider, production daemon, packaged,
Cross-platform, full evaluation correlation and independent resource budgeting have not yet completed acceptance on the same consolidated baseline. Run/evaluation read-only association
Validated separately in PR #684 and does not replace real pilot acceptance. No real models, providers, or paid tasks were run this round.

## Realized evidence boundaries

| Capabilities | Implementation and Evidence | Current Boundaries |
| --- | --- | --- |
| Read-only Host projection | `GET /runs/:id/assurance-evidence`; only parses the initialized Store, does not create the Store, does not trigger recovery, and does not dispatch Run | Still needs to be re-verified in the official daemon path after merging |
| Execution identity | Run, WorkUnit, Attempt, runtime instance, fencing token, Run/WorkUnit/Attempt snapshot digest | Projection does not include claim token, task input, resume handle |
| Life cycle and stop | Current/historical Attempt, generation, cancellation, drain, effect settlement and reusable status; isolated admission requires normal termination of Run/WorkUnit/current Attempt, current claim is terminal_retained, life cycle drained and effect confirmed; lost claim is fixed to expired | Controlled fixture has been accepted, real process restart and external effect still need to be accepted |
| Results and budget | delegation completion, artifact pin, reservation/charge, pending/over/unknown/missing/invalid status; root Run's frozen budget and Provider charge still projected when no subagent, unmet completion or budget status blocks isolated admission, original issue/blocker retained | Complete Provider/subcall/grader ledger that has not yet formed a real pilot |
| Isolation and merging | safety plan, isolated binding, integration round, effects/receipts, branch result, candidate, approval, apply; candidate's branch summary exactly matches the results of all participants by number, empty set blocking | Only controlled SQLite/Git fixtures; do not open ordinary workflow to write concurrency |
| Client adaptation | `collectLiveExecutionEvidence()` reads the projection and associates the frozen task input; outputs `live_execution`, `not_assessed` | Does not automatically upgrade the read result to pass, nor trigger execution |

## Verification results

| Check | Results |
| --- | --- |
| framework-assurance full set | `node --test scripts/framework-assurance/*.test.mjs`: 98 passed, 0 failed, 0 skipped, 0 canceled |
| Daemon evidence/API/isolation/budget/admission/parsing regression | PR #676 Merge baseline Node 22 retest 84 passed; root budget fix branch budget matrix 17/17, six-file evidence regression 96/96. Added regressions covering `not_applicable` of normal empty Run, root budget/Provider charge, pending/unknown/over/missing, original issue, real SQLite Host writer→HTTP projection and input boundaries; 11 failures identified before fixing |
| API client full set | 139 passed |
| Contracts/API client/Daemon build | `build:ci` All passed |
| Contracts/API client/Daemon type checking | `typecheck` / `typecheck:ci` all passed, including new TypeScript tests |
| Working tree format check | `git diff --check` passed |
| Managed access control and post-merge re-inspection | #676 A total of 35 complete CI/CodeQL checks for the final candidate `90bca175` were all successful, and all review items were resolved; the actual merge submission `5990095f` is the same as the candidate tree, Node 22 related regression 84/84, zero model preflight passed |
| Root budget repair scope | PR #685 only modifies the `not_applicable` condition of `projectDelegationBudgetEvidence()`; does not modify the Core ledger, billing, scheduling, database schema or execution authorization |

## Eight access checks

| # | Access Items | Status | Evidence & Impact |
| --- | --- | --- | --- |
| 1 | The source code enters the verified implementation baseline | **Passed (#676/#685)** | The admission evidence contract, Daemon endpoint, client adaptation and root Run budget projection have entered the current mainline; the evaluation associated increment of #684 still needs to complete this review and merge. |
| 2 | Host permissions, capability classification, admission, execution generation constraints | **Partially passed** | The projection will expose the safety plan, Tool Broker, binding/fence and fail-closed when not satisfied; the complete Host production acceptance on the merged baseline has not yet been completed. |
| 3 | Trusted isolation execution profile | **Partially passed** | Controlled regression verification `pi_host_isolated_files_v1`, scope plan and binding; real Provider, packaged and platform boundaries not accepted. |
| 4 | Run/evaluation identity, artifact archive and restore | **Partially Passed** | Real SQLite fixture has projected Run/WorkUnit/Attempt, artifact digest, and historical Attempt; evaluation grade is still explicitly not in this interface. |
| 5 | Stop, cancel, restart, authorization invalidation | **Partially passed** | Cancellation, old Attempt, drain and unknown effects have controlled regression; real daemon restart, permission revocation and non-reassignment are still to be verified by the same merge baseline. |
| 6 | Concurrent write isolation, result convergence, conflict, approval application | **Partially passed** | Controlled Git/SQLite regression covers candidate, branch result, approval and apply; ordinary workflow write concurrency is still closed, and the real cross-platform joint acceptance has not been completed. |
| 7 | Provider/Total Budget/Subcall/Tool Loop/grader/In-transit Reservation/Overlimit Stop | **Partially passed** | The reservation, charge, unknown/pending/over/missing/invalid projection and fail-closed regression of root Run and delegation are already available; there is no full-link ledger for real pilots. |
| 8 | Isolation of data directories, ports, output directories and resource margins | **Blocking** | Only temporary SQLite/Git fixtures and test HTTP servers are used this round; independent `LING_STACK_HOME`, ports, output directories and Provider budgets have not been frozen for real pilots. |

## Unblocking sequence

1. Completed: #676 Admission evidence passed review, full gating, and merged into `5990095f`; #685 Root Run budget fix passed CI and merged into `df5c03df`.
2. Complete review, CI, push and merge of PR #684, then review the Run/evaluation correlation evidence with the actual merge SHA.
3. Access the complete association between the real Host Run and the existing evaluation, complete the failure, lack of evidence, and cancel unconfirmed stop samples.
4. Freeze Provider, Model, Amount/Currency, Request/Token, Tool Loop, Subagent, Grader, In-Transit Reservation, and Unknown Result Stop rules for the pilot.
5. Allocate an independent data root, workspace, output directory and port for the read-only T01 pilot; concurrency is evaluated after A13/A14 passes.

Before all the above conditions are closed, the conclusion remains `F3-B BLOCKED`; this interface can only provide evidence and blocking reasons, and cannot replace the real execution permission.
