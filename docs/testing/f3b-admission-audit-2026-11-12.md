# F3-B merged baseline admission review (Host readiness closing)

- Status: **BLOCKED**
- Audit date: 2026-11-12
- Verify baseline: `main@878e422ae90b18ce0a7f9607ddf86f4fb2e6e94e` (PR #691 merge commit)
- Functional baseline: PR #690 `edb820f00c0b10542e546620cd2b5782219f8231` has been merged, and the Host readiness review gate has entered the mainline
- Pre-merge: PR #676 `5990095f`, PR #685 `df5c03df`, PR #684 `9af7ad54`, PR #688 `f3282429`, PR #689 `91a4469f`, PR #690 `edb820f0`, PR #691 `878e422a`
- Audit scope: merged source code, managed access control, read-only access projection and temporary SQLite/Git/HTTP regression; do not start real providers, models, production daemons, paid tasks or shared stores.

## in conclusion

PR #684 has gone into `main`, the exact read-only association of Run/evaluation and the adaptation of the collector to F4 have become a verification baseline. PR #690 integrates the Host readiness review gate into the main line: it forces the five domains of lifecycle, completion, budget, isolation, admission and cross-domain lineage to be consistent, and always maintains `executionAuthorized=false`. PR #691 subsequently synchronized the mainline status document, and the current verification commit is `878e422a`. The host readiness-related controlled Daemon package re-run this round is `204/204`, the framework-assurance full set is `127/127`, `corepack pnpm typecheck:ci-tests` and the Daemon build passed.

This evidence proves that the access observation chain can already review the identity relationship between Run, Host and evaluation without dispatching tasks. They do not prove that a real provider, a real production daemon, a full expense ledger, a cross-platform packaged run, or a standalone pilot resource have been accepted, so F3-B real pilots continue to remain `BLOCKED`.

## Incremental review this round (PR #692)

On top of the above mainline baseline, this round has completed an evidence boundary for admission projection: only legal 64-bit content SHA-256 of delegation result (`artifactContentSha256` or `artifactPayloadSha256`) will enter the public result artifact pin and allow the required step to be marked as `verified`; artifact metadata fingerprint is no longer regarded as content digest. `satisfied` but the completion with unverified required step will be reduced to `blocked`; if there is zero step but there is a completion issue, the issue status will be retained and it will no longer be falsely reported as `not_applicable`.

New regressions in this round include real SQLite/Git/HTTP evidence through read-only controlled acceptance of `collectHostReadiness()`, as well as the completion projection negative example mentioned above. Run: Daemon assurance targeting suite `121/121`, framework-assurance full set `127/127`, Daemon `typecheck:ci`, Daemon build and `git diff --check`. These results only prove the boundary between the evidence projection and the review gate, and do not change the conclusion that the real provider, production daemon, paid task or packaged acceptance have not yet been accepted.

## current evidence

| Capabilities | Post-merger status | Evidence boundaries |
| --- | --- | --- |
| Run/evaluation association | Entered main | Specify evaluation, 16-field identity/key, six frozen inputs, Host snapshot, Run/root lineage, artifact owner/bytes and grade pin for read-only verification; do not write to Store, do not trigger recovery or dispatch |
| Host admission observation | Entered main | Only the Run/WorkUnit/Attempt, fence, stop, isolation process, completion and budget status of the initialized Store are projected; lack of evidence is still fail-closed |
| F4 diagnostic adaptation | Entered main | The collector output is verified by the three-field F4 envelope, retains `not_assessed`, and does not upgrade the observation to execution authorization |
| Multi-agent isolation and merging | Already controlled implementation | SQLite/Git fixtures cover binding, candidate, approve, apply and conflict boundaries; normal workspace write concurrency and true cross-platform joint acceptance are still turned off |
| F3-02 pilot pre-inspection | Offline pre-inspection has been implemented | Trusted binding T01 trial manifest, seven sets of input summaries, Provider/model, budget/stop rules, external directory, loopback port and CPU/memory/disk check are all fail-closed; `ready-for-review` still does not grant execution permission |
| Host readiness review gate | Entered `main@878e422a` (function merged into `edb820f0`) | Mandatory lifecycle, completion, budget, isolation, admission five domains and cross-domain lineage; output `ready-for-trial-review` / `blocked`, always `executionAuthorized=false`; does not represent the real Host acceptance |

## Eight access checks

| # | Access items | Status | Current judgment |
| --- | --- | --- | --- |
| 1 | Implementation baseline for source code verification | **Passed** | #676, #685, #684, #688, #689, #690, #691 have all been merged; the current verification baseline is `main@878e422a`, and Host readiness has entered the mainline. |
| 2 | Host permissions, capability classification, admission, execution generation constraints | **Partially passed** | Mainline review gate enforces five-domain projection, current Attempt/runtime/fence/generation consistency, Tool Broker `enforce` and fail-closed blocker; the real production Host life cycle and cross-platform acceptance are still not completed. |
| 3 | Trusted isolation execution profile | **Partially passed** | `pi_host_isolated_files_v1`, scope plan and binding have controlled regressions; the real provider, packaged and all target platforms are still not accepted. |
| 4 | Run/evaluation Identity, artifact archiving and recovery | **Partially passed** | Accurate evaluation association has been merged; this round contains the targeted Daemon suite `204/204` of association, Host evidence, budget, isolation and delivery boundaries passed. Ordinary artifacts do not have independent Attempt/Fence ownership, and there is still a lack of evidence of the real producer, recovery, and complete live grade chain. |
| 5 | Stop, cancel, restart, authorization invalidation | **Partially passed** | Controlled regression and candidate gate coverage cancel unconfirmed, old Attempt, drain, settle and unknown effect blocking; real daemon restart, permission revocation and non-reassignment have not yet been accepted. |
| 6 | Concurrent write isolation, result merging, conflicts, approval applications | **Partially passed** | Multi-agent isolation, candidate, approve, apply and conflicts have controlled coverage; the candidate gate will consume these read-only projections, but the real cross-platform joint operation, merge application during restart/cancellation has not yet been accepted, and ordinary workspace write concurrency remains closed. |
| 7 | Provider/Total Budget/Subcalls/Tool Loops/grader/In-Transit Reservation/Overstop | **Partially Passed** | Reservation, charge, pending/unknown/over/missing/invalid for root Run and delegation can be projected and blocked; there is no complete Provider, subcall, tool loop and grader ledger for a real pilot. |
| 8 | Data directory, port, output location and resource margin isolation | **Partially passed, real pilot is still blocked** | Offline preflight has been strictly frozen and checked for independent `LING_STACK_HOME`, workspace, trial output, loopback port and CPU/memory/disk minimum values; resource recheck and full T01 acceptance have not been completed before and after real Host startup. |

## Next step

The controlled front-end capabilities of F3-02 have been completed: T01 input, Provider/model identification, amount/currency, request and token upper limit, tool loop, sub-agent, grader, in-transit reservation and unknown result stop rules have been solidified into a trusted binding trial manifest, and distributed resource preflight through zero. Host readiness has been integrated into the main line, forcing the five domains of lifecycle, completion, budget, isolation, admission and cross-domain lineage to be consistent; the current controlled regression includes Host readiness related Daemon `204/204` and framework-assurance `127/127`, and the type check and Daemon construction passed. This result does not activate models or providers, nor does it accept preflight or Host readiness reports as real experiments.

The next step still needs to complete the real host life cycle, isolated execution, recovery/cancellation, result consolidation and complete budget ledger evidence required by A13/A14. Resources and ports must be checked again before they are actually started. Read-only T01 is re-evaluated only once these real evidences are complete and authorized to run alone; before then, the F3-B real pilot is not started, and concurrent write tasks are not opened.

For the pre-record of access evidence in the previous stage, please see [2026-11-10 Audit](f3b-admission-audit-2026-11-10.md).
