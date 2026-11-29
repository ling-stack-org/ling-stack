# H09 Independent Assessment Task and Recovery: Internal Base Contract

Date: 2026-10-10. Baseline `fcc47e26`; the only implementation tree is `ling-e6-continuation/ling-stack`.
This document supplements the existing evaluation T9/H09, which is not an H09 completion statement.

## Boundaries accepted

The user has been authorized to continuously complete internal links, necessary regressions and designs, and new tables are allowed.
Preserve existing rule scheduler, 137 grade only constraint, append-only grade, completed Run,
promotion report `not_assessed` for math and unauthenticated sources. Untouched independent writer design WIP.
This slice does not enable real provider/manual, default all-Run enrollment, normal run quota or enforcement.
Provider D1 A does not answer H09 Artificial Identity/Model/Budget, nor H10 Root Budget.

## Module boundaries and identity

- Contracts: Read-only task/attempt/result DTO, without secret, prompt body or human authentication flag.
- Core domain: narrow input/result/ports, canonical identity and state contracts.
- SQLite: independent158 sidecar migration and focused store; does not modify history137.
- Daemon: independent task-worker adapter, does not replace deterministic rule callback.
- UI/Reporting: This step does not accept new renderers, does not change sample counts or promotion authority.

This basic slice only receives `model` task; human does not enter the automatic dispatch queue, and the rule remains the original worker.
Task precise binding evaluation idempotency identity, graderType, frozen grader config,
config artifact byte SHA, repeatOrdinal. Replaying with the same identity does not add tasks; retry does not change the ordinal.
The seven frozen fields are consistent with the current report: `graderId/graderVersion/promptDigest/modelId/modelVersion/
samplingDigest/rubricDigest`. canonical config digest separated from sealed artifact byte SHA.
This step does not secretly add a Provider to the old reporting identity, nor does it change the graderVersion to pretend to be an independent repeat.
Semantic unique locks `(evaluationId, frozenGraderDigest, repeatOrdinal)`.
The same seven-field configuration is copied to a different artifactId, or the JSON key sequence changes but the canonical digest is the same.
Neither can obtain the second task of the same ordinal. Full physical pins history preserved; requests for different pins rejected
identity conflict, the original pin is not replaced, and the copied configuration is not counted as a new independent call.

## State and call fact layering

```text
explicit enqueue -> queued -> claim(new Attempt, token, lease, revision)
                               |
                no admission --+--> expiry: same task may be reclaimed
                               |
              validate frozen artifacts + exact current fence
                               |
                    durable dispatch admission
                               |
                       local executor call
                      /                   \
       valid bounded result        error/abort/expired/crash
                |                         |
   atomic result + Attempt/task     unknown; NEVER auto resend
          settlement
```

Admission is a durable record that the Host is allowed to start and does not prove that HTTP has been sent.
Crash before sending after recording is also conservative unknown. Ordinary Runtime `runner_started`, declared by the caller
Neither invocationId/authenticated nor sealed digest is actual model/artificial producer authentication.

All admission/completion SQLs also verify exact task/attempt, revision, owner/token, unexpired lease,
Freeze identity and permission status. Old workers cannot restore permissions with the same owner. Independent task Attempt does not borrow
terminal source Run/Attempt/semaphore. Unknown requests do not count as independent samples of success/failure and do not count as zero fees.
The first durable admission returns `mayDispatch=true`; exact replay only returns the history and
`mayDispatch=false` cannot be called again due to successful replay. invocationId mint for the first time by Core.
enqueue This slice receives the existing completed evaluation, and then creates it after completing the original H08 rule contract.
Independent repeats; this does not extend the original Run or take up its credit.

## Atomic persistence

158 New task, attempt, and result sidecars are independent of the old grade. The result is only saved bounded sealed
artifact refs and optional cost/time declarations; missing values remain unknown. The final states of result, Attempt and task are in
Same own `BEGIN IMMEDIATE` transaction commits, any failure complete rollback.
Transaction BEGIN failure must not rollback the caller transaction. exact result replay no-op, conflict replay rejected.
Each task result is bound to the current Attempt/admission/config; no old grade or qualifying observations are added.

Public input only accepts bounded own-data/plain records; getter/custom prototypes are prohibited.
Artifact storage currently parses JSON first, and this step does not claim to have a preparse memory upper limit.
list/recovery are all bounded, index coverage status/expiration scan; fixed overfetch after not reading the full history.
claimable expression index with `COALESCE(next_attempt_at,created_at),created_at,id`
The actual sorting matches and the exact schema/index metadata is used with the EXPLAIN regression to confirm that no temporary full queue sorting is done.
This does not amount to a promise that SQLite will only examine `limit` items for any data distribution; the upper bound of the returned rows and the internal scan cost are explained separately.

## Worker and shutdown

Executor defaults to absent: no claim or dispatch. Production does not inject executors or register this worker yet.
The adapter only obtains the frozen task/Attempt/artifact refs and AbortSignal, but does not obtain the generalized mutation Store,
secret resolver, normal runtime or provider quota.
Worker independent low priority local concurrency does not compromise batch/day/Provider budget.
generic error after admission -> unknown, no automatic retry.
Shutdown synchronously closes subsequent admissions, and then abort owned active adapter; it is allowed only after the real drain is completed
Close the Store. Suspending callback cannot fake idle through timeout; cancellation does not prove that the request did not occur.
Before calling any clock/Store callback, the Registry must first register the lifetime and AbortController.
Prevent synchronous reentry shutdown from missing incoming tasks. Each configured worker wakes up to process one page of up to 100 items.
Expired Attempt; zero reads, zero claims, zero recovery mutations if executor is missing or aborted.
Read-only DTO replication uses private full tree count: up to 2048 nodes, 65536 characters (including key), depth12,
Each record has 64 own enumerable data fields, each string has 2048 characters, and each key has 100 characters.
The budget cannot be reset via the external depth parameter; getters, toJSON, and custom prototypes are not implemented.
Budget-constrained copy traversal and output, without impersonating caller-constructed giant objects, descriptor enumerations, or existing JSON parse
Providing front-of-memory hard bounds; correspondingly stronger isolation is not a proven capability of this internal DTO slice.

First admission and active completion require exact task/Attempt revision. only existing
matching admission's `mayDispatch=false` no-op, or matching historical no-op to complete the result,
Immediate historical revisions can be accepted; old fences that are renewed may not obtain new mutation permissions through replay.

## Accept and protect existing behavior

Temporary real SQLite/reopen, two connection competition, same owner ABA, replay/conflict, config/artifact drift,
Four crash cuts, unknown not resurrected, old workers arriving late, atomic settlement failure rollback.
Worker verification absent executor zero claim, admission failure zero call, shutdown-before zero call, during signal+
unknown and hanging drain are not completed; source terminal Run/Attempt, rule grades and normal quota remain unchanged.
History latest->153/latest->136 fixtures first remove 158overlay accurately, and then retain the old SQL/rows/marker strict assertion.
Newly added Office reachable leaves need to enter the fixed authored required inventory and do not forge an official approved row.
focused Node22/24 -> Core/Daemon full -> workspace types -> independent review -> source manifest/local save.
None of this replaces real mockups, new macOS packages, or official Office native approval.

## Four production enablement thresholds at the start of this slice

1. Trusted adjudicator source/identity/scope with corrective withdrawal policy.
2. Provider/model/prompt/sampling/rubric and allowed data.
3. Batch/day budget and independent Provider quota.
4. Explicit suite/case/corpus enrollment and terminal atom enqueue sources.

There are no new pending options for task/claim/recovery in this step. The above selection is not answered at the beginning; the following subsequent decisions override the policy input,
Do not mistakenly record the policy authorization as the producer has been connected or the acceptance can be omitted.

### 2026-10-10 User's subsequent decision and next slice

Actual user response (not recommended automatic submission): only dedicated QA cases and desensitization products; manual sources are Host verified
Explicit submission by local users, keeping correction/retraction history; Provider/model and per-batch/daily budgets are delegated to implementers.
This covers data and manual policy selection, and does not mean that producer, quota, and enrollment have been implemented or accepted.

Initial small batch policy: a maximum of 3 real transport request attempts in one batch, and a maximum of 12 in any consecutive 24 hours.
Use a rolling window instead of a natural day to avoid the short-term continuous distribution of twice the quota across midnight; the Host clock rollback cannot release consumption in advance.
The first version is limited to a stable budget namespace with a fixed isolation QA workspace, and does not declare machine-global multi-repository quotas;
Configuration, provider, key rotation and restart cannot reset the quota of the same namespace/day. First version SDK/Host/transport
Implicit retry is all turned off; each real request to be retried in the future must obtain a new slot, and cannot be reused idempotently according to logical invocation.
The existing Pi invocation receipt only observes the logical stream, does not prove HTTP dispatch, and does not serve as a new quota admission.
Must be reserved atomically before dispatch, independent of ordinary Run quota; retry/SDK automatic requests cannot bypass the calling budget.
Each input is first estimated to be no more than 8k based on the complete prepared/wire body containing system/rubric/schema/artifact.
In addition, the final JSON UTF-8 serialized bytes is set to a maximum hard limit of 32768; when there is no trusted tokenizer, it must be marked estimated.
Not declaring a token hard cap not only limits rubric/candidate to a certain section but also misses protocol overhead.
output1k must be real wire `max_tokens/max_output_tokens` fixed and verified to be supported by Provider and cannot be overridden by SDK.
Pi sampling params can cover the upper limit in the final stage, so verification must occur in the final onPayload/wire body,
Includes argument semantics for reasoning/output using the Provider. When the current SDK lacks usage, it defaults to 0; only the original
Only when the Provider usage field exists and is valid can it be recorded as measured usage. The SDK default of 0 cannot be regarded as real zero consumption.
Unknown calls of crash/abort after admission shall not be returned as uncalled credits; fees are retained as unknown if there is no trusted pricing.
You cannot pretend that the token/call upper bound is an amount upper bound. Subsequent implementation will first verify the Provider's real price source and model capabilities;
Do not make up cost figures, do not silently cut providers or write secrets into task/config/report.
The first version of independent lane only has local Host-managed inflight=1; it is not released before the real callback drain. admitted crash/
unknown quarantines the QA lane first and explicitly cancels it by the Host; TTL cannot prove that the remote request has ended.
Manual correction/withdrawal does not refund the request consumption that has occurred. Quota and taskadmission must be the same own transaction, result/usage/terminal
Settlement is also atomic; balance reading across multiple workers is not a permission. The first version does not support distributed quotas across multiple workspaces or cross-database pseudo-atoms.

Provider/model first checks the valid configuration of the existing dedicated QA, and then freezes the batch snapshot; changes must create a new config/revision,
Old tasks cannot borrow observations or credits for new keys/models. New manual/model producers still need to actually call the source, cancel and restore,
Reporting identities have been frozen, and current unverified claims separated from trusted producer facts.
Merely managing capability/CSRF, teammate ID, username, or request `authenticated=true` is not a human identity.
The Host should verify the local user's explicit submission origin, scope, request binding and aging, and correct/undo appends instead of overwriting old facts.

Read-only verification: The existing IPC sender, management token/CSRF/Origin, and remote P256 cannot prove natural persons;
macOS `deviceOwnerAuthentication` helper has source code, but the current composition is not injected into the native bridge.
Moreover, the old locked-control intent is bound to active Run/CU and is not suitable for terminal evaluation. It cannot be regarded as a ready-made ability.
The complete new link must include human-specific Main ingress, one-time payload-bound Host intent, OS user confirmation and
append-only adjudication/correction/revoke; OS unavailability/cancellation/timeout cannot fallback to token authentication.
Intent consumption, head revision CAS, event and persistent audit are the same transaction; SSE only notifies after commit.
Only a single explicit registration of QA case, desensitization pins and current desktop/daemon epoch; Agent/MCP/Mobile/ is not open
Universal HTTP/cross-workspace/batch manual submission. Locking the screen, restarting, and user/epoch changes invalidate unconsumed intentions.
Read-only feedback can be saved as `local_owner_explicit_submission`, but not `humanEvidenceAuthenticated=true`;
The authenticated artificial sample must be confirmed by the real OS and bound to the same final payload, and cannot only implement a superficial submit button.

QA enrollment must specify the suite/case/artifact scope and provide atomic access. It does not default to all-Run and does not read daily private information.
workspace/channel content; completion events and explicit enrollment need to be satisfied together to create independent tasks.
The model and manual producer have not yet been activated, and the four old pending decisions will continue to be implemented with this follow-up decision as the policy input, without repeating the questions and answers.

### 160 Current boundary after internal wiring

Manual Main/native/privateDaemon/atomic Core auditing has been implemented, and readback and unresponsive recovery have also been enabled.
See [160 Implementation Checkpoint](../../maintenance/records/evaluation/evaluation-human-evaluation-checkpoint-2026-10-10.md) for details; it is not equal to the visible QA form,
Real OS certification or complete H09. Only open to clear enrollment and desensitization pins, H10 root budget is still independent and unanswered.
The COMMIT fact will not be rolled back due to Main lock screen/owner failure; failure reply will not be given with success or snapshot, and only read exact intent verification.
Do not use HTTP abort to declare that the server has not submitted, and do not automatically request authentication or submission again.
