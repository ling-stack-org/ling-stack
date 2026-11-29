# F5-02 Host-backed node rerun observation

- Status: **Host read-only observation has been implemented, real node re-run is still BLOCKED**
- Date: 2026-11-13
- Implementation branch: `codex/f5-host-observation`
- Baseline: `41c5576dc`
- Scope: Implement the Host observation front-end of the F5-01 contract on an existing Daemon Store; no Run/Attempt, lease, fence, approval, or artifacts are created, and no Providers, models, production Daemons, or paid tasks are started.

## Implement content

`packages/daemon/src/features/runs/node-rerun-observation.ts` provided
`observeNodeRerunAdmission()`. It completes the following read-only checks within a SQLite `readSnapshot()`:

- Strictly parse the intent and check the lineage of Run, WorkUnit, Attempt, WorkflowStep and Workflow;
- Recompute the complete graph/node SHA-256 digest, checking the accepted graph, materialization steps, edges and dependency lists;
- Check the Run owner and SHA-256 of source input and upstream input/output artifacts;
- Compute complete upstream/downstream dependency closures, rejecting missing, duplicate, non-final states or non-summary facts;
- Read stop evidence, lease, semaphore, terminal fence audit and Host effect blocker;
- Re-parse the permission fingerprint from the current Store policy and call it only after the source snapshot is completely consistent with the intent pins
  `evaluateNodeRerunAdmission()`.

A desensitized blocker is returned when the facts are incomplete, `evaluationInvoked` is `false`. Even if legal observation is obtained
`eligible_for_host_admission`, the result remains fixed `executionAuthorized: false`.

## regression coverage

| Scenario | Result |
| --- | --- |
| Complete SQLite source observation, zero writes and no-authority execution | Passed |
| Source Run or Attempt missing | fail-closed before pure evaluator |
| graph digest or materialized dependency drift | fail-closed in front of pure evaluator |
| Source/dependency artifact missing or no SHA-256 | fail-closed in front of pure evaluator |
| Current policy drift | Call pure evaluator and return `policy_drift` / `permission_not_current` |

## verify

| Check | Results |
| --- | --- |
| Daemon production type check | passed |
| Daemon build | Pass |
| Daemon test type check | passed |
| `node-rerun-observation.test.ts` | `5/5` passed, 0 failed, 0 skipped, 0 cancelled |
| `git diff --check` | Pass |

## unfinished border

This batch has no API/UI callers, Host new Attempt/fence/approval minting, downstream failure propagation, cancel/restart/re-click handling or real Provider/Daemon execution. The actual operational acceptance of A17/A18 still needs to be completed separately later; this batch only proves that the current facts of the Host can be observed consistently and auditably and fail-closed to the pure contract evaluator.
