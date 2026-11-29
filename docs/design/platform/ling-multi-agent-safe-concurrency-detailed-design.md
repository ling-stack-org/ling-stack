# Ling multi-agent safe concurrency detailed design

Status: P1-P5 have all been implemented locally, with the real daemon/Web joint link of the controlled Provider, Host 2/3/4 stalls and a local real Provider smoke
Verified; safe concurrency B1-B3 are wired and directed back through Core/Daemon, B5 is connected to the client read-only readback of the Host policy.
Full correlation regression of frozen inputs, incremental acceptance of subsequent web conflict fixes, and Daemon independent dependency-security lane passing.
Native Provider smoke covers provider check, real Run, persistent events, token usage and readback after daemon restart; it does not replace other Providers, packaged, cross-platform
and review/CI/merge gates, so this is not yet a release completion statement.
Owner: Ling maintainers.
Last checked: 2026-11-10, based on merged `origin/main@841dab4d` from PR #662.
Document type: Reference/Explanation.
Complete target entrance: [Ling multi-agent complete target design](ling-multi-agent-complete-target.md).
Authoritative boundary: [Multi-Agent App Detailed Design](../agents/multi-agent-app-detailed-design.md)
Continuing to own the overall product design; this article details safe concurrency, isolated execution, and merge protocols.
Delivery sequence and completion standards: [Implementation plan](plans/ling-multi-agent-safe-concurrency-implementation-plan.md).

## 1. Goals and Scope

The user gives Ling a task, and Ling can allow independent analysis, inspection and code implementation branches to be executed in parallel.
At the same time maintain a traceable work results. Users can see clearly who is executing, why they are waiting, and which modifications have not yet been merged.
You can also cancel, handle conflicts, or reject merges without damaging your uncommitted work.

The route for this round is fixed as:

1. Side effect classification and safe parallelism strategies.
2. isolated worktree merge.
3. Restart, cancel, conflict and approval of parallel workflows.
4. Custom template registry and authoring UI.
5. workflow graph visualization.

The complete goal is to close these five product stages and the Host concurrency budget of B1-B5 in the same Ling execution path:

```text
User message
  -> Freeze workflow/template, dependencies, and side-effect plan
  -> Host admission, persistent workspace/Host capacity, and fair queueing
  -> Run / WorkUnit / fenced Attempt
  -> Restricted read-only or isolated worktree branch
  -> Branch evidence, deterministic fan-in, and checks
  -> Approved candidate-only or target apply
  -> TerminalReport returns to the original session
  -> Optional Experience review candidate
```

Single-step and serial chains of the same Agent continue to use normal text conversation flow; only true multi-participants or verifiable
The collapsed Graph is only displayed for parallel dependencies. Graph is read-only and does not carry execution permissions, details panel or second set of controls; fails,
Approval, continue/retry, cancellation, conflict resolution, and unacknowledged side effects continue to be handled by the session's existing fact flow with Composer.
Experience review only extracts bounded evidence from settled runs and generates candidates, and cannot modify memories, skills, and permissions by itself.
or workflow. The final release also requires real provider, packaged, platform, review/CI/merge gates.

No new `Super-agent` product, second orchestrator, Run state machine, or approval system is added.
General model scoring, model routing optimization, requirement shaping extensions, and automatic release are not incorporated into this round.
`external_mutation` and `release` always default to serial; local worktree isolation does not prove safe from external side effects.

## 2. Current Baseline and Evidence

The following table describes the baseline gap when #614 merges. Explicit security metadata, Host execution constraints,
Atomic admission, isolated execution/integration/approval, recovery, template authoring, and graph/list; see implementation plan for delivery boundaries.
Local browser validation of real daemons does not replace real provider, packaged, or full platform acceptance; normal workflow write concurrency for non-explicit isolation profiles remains turned off.

| Existing capabilities | Code anchor points | Boundaries that need to be filled in this round |
| --- | --- | --- |
| Static workflow compilation, inline custom template, dependencies and branch/join metadata | [workflow-templates.ts](../../../packages/daemon/src/features/channels/workflow-templates.ts), [workflow-graph.ts](../../../packages/daemon/src/features/channels/workflow-graph.ts) | Explicit side effects and parallelism strategies throughout compilation, storage and run snapshots |
| smart scheduling and multi-candidate startup | [smart-scheduler.ts](../../../packages/daemon/src/features/channels/smart-scheduler.ts), [orchestrator.ts](../../../packages/daemon/src/features/channels/orchestrator.ts) | Currently mainly inferred based on required tools; cannot replace actual execution constraints |
| General read-only deny and Docker artifact mount | [session-permissions.ts](../../../packages/core/src/session-permissions.ts), [docker.ts](../../../packages/daemon/src/runtime/sandbox/docker.ts) | The existing execution component is not equal to the workflow and is bound to readonly/artifact-only, and the actual access and non-downgrade constraints need to be supplemented |
| preparing/linked start owner, authority fingerprint, duplicate start protection | [workflow-step-start-owner.ts](../../../packages/core/src/workflow-step-start-owner.ts), [channel-workflow-start-store.ts](../../../packages/core/src/storage/sqlite/channel-workflow-start-store.ts) | Incorporate security policies, execution bindings and resource reservations into the same admission boundary |
| Attempt fencing, Tool Broker, dynamic delegation and budget basics | [harness](../../../packages/core/src/harness), [Host delegations](../../../packages/daemon/src/features/harness/delegations), [Tool Broker](../../../packages/daemon/src/features/harness/tool-execution/broker.ts) | Reuse the current mainline; function switches and acceptance boundaries cannot be skipped due to the existence of code |
| typed command cwd, operation effect gate and Host execution evidence | [workflow-command-cwd.ts](../../../packages/daemon/src/features/runs/workflow-command-cwd.ts), [workflow-operation-effect-gate.ts](../../../packages/daemon/src/features/runs/workflow-operation-effect-gate.ts) | You cannot just change the Runner cwd; isolation binding must cover operation, file tools and evidence |
| channel/direct managed worktree and dirty cleanup rejected | [managed-worktrees.ts](../../../packages/daemon/src/features/workspaces/managed-worktrees.ts) | Not step-level branch ownership, merge coordinator, or approval agreement |
| workspace patch undo/reapply | [workflow-workspace-change-recovery.ts](../../../packages/daemon/src/features/channels/workflow-workspace-change-recovery.ts) | The current cross-execution directory is not available and cannot be used as a multi-worktree merge and revocation |
| evidence finalizer, Completion Gate, and TerminalReport | [workflow-step-finalizer.ts](../../../packages/daemon/src/features/channels/workflow-step-finalizer.ts), [workflow-completion-gate.ts](../../../packages/daemon/src/features/channels/workflow-completion-gate.ts), [Reporting Protocol](../agents/ling-agent-terminal-report-protocol.md) | Incorporates isolated artifacts, merged results, and unconfirmed side effects, does not infer success from UI quantities |

The old evaluation worktree is only used as a candidate reference, not the new branch baseline; see the implementation plan for module-by-module selection.
The existing serial and parallel foundations are not on the list to be rebuilt, nor can they alone prove the completion of the new protocol; current implementation and acceptance scope
The implementation plan shall prevail.

## 3. Domain stratification and ownership

```text
accepted ChannelWorkflowStep DAG (static, frozen)
  -> Ling orchestrator selects candidates
  -> Host admission + existing start owner + leases
  -> Run / WorkUnit / fenced Attempt
       -> Tool Broker / native enforcement
       -> optional DelegationStep tree (dynamic overlay)
       -> isolated step worktree when explicitly enabled
  -> branch output packets + verification artifacts
  -> Host integration barrier at a declared fan-in
  -> Completion Gate -> TerminalReport
  -> same ConversationTurn / OperationCell
```

- A DAG is an accepted dependency graph; the model cannot add, delete, or rearrange nodes on the fly.
- The dynamic delegation tree records the sub-executions of a certain Run without rewriting the DAG or building another scheduling product.
- The integration barrier is an integration constraint declared at compile time and executed by the Host, not a model step secretly inserted at runtime.
- workflow/Run/Approval still exists in the original workspace store. Performing directory changes does not create a second business database.
- Core has types, transactions and invariants; Daemon has policy access, physical execution and recovery; Web only projects real state.
- The artifact digest proves that the content has not changed, but does not prove the source of permissions; authorization still comes from the Host-owned producer and the current fence.

## 4. Side effects and execution constraints

### 4.1 Metadata Contract

Inherit `WorkflowStepSideEffectClass`, `WorkflowStepParallelPolicy` and
`WorkflowStepExecutionSafety`, runs through built-in template, custom template, graph node,
compiled step metadata, contracts DTO, and immutable Run request snapshot.

| Category | Available Capabilities | Default Parallelism |
| --- | --- | --- |
| `analysis_readonly` | Restricted read; submit analysis results through a controlled artifact service | Only with explicit opt-in and Host can force read-only |
| `test_artifact_only` | Restricted inspection; only writes the Attempt's artifact/scratch directory | Host-only after validating the artifact-only profile |
| `workspace_write` | Write authorized local files | Default No; opt-in can only be performed after the isolation protocol is met in the second stage |
| `external_mutation` | Modify remote services, work orders, PRs, messages or other external status | No |
| `release` | High-risk operations such as release, deployment, external merge, rollback, etc. | No |

`parallelPolicy` Reserved `autoParallel`, `maxParallelSiblings`, `resourceKeys`,
`requiresArtifactOnly`, `cancelSiblingsOnFailure`. `maxParallelSiblings` must be a positive integer,
The effective channel/workspace cap must not be exceeded; new compilations are rejected if both old/new parallel caps exist but are inconsistent.
If `autoParallel` is missing, press false; the effective upper limit within the group is the minimum value of all participating constraints, and the maximum value is not used to relax the restriction.

Unknown enumerations, illegal policy combinations, duplicate or out-of-bounds resource declarations in new requests return structured validation errors.
Old line missing fields remain readable and serialized; only deterministic default mappings that exactly match known built-in template versions are allowed.
Just because the skill name contains review/test, or the model promises "no file writing", it does not mean it is safe.
The declaration of a custom template is only a request and cannot self-sign read-only capabilities or extend tool permissions.

### 4.2 Host must truly restrict execution

Admission checks both declared and actual abilities. Prompt, tool name list, `git diff` or successful exit code after execution
Neither is artifact-only proof.

Before approval, the Host freezes the immutable scope/policy plan and records:

- workflow/step, security policy version and plan identity/digest;
- Real tool list, native executor/profile identity, readable and writable root directories;
- command/input scope, network and secret scope, and exclusive resources;
- template/graph fingerprint, canonical workspace, and plan execution root.

The plan enters the pre-gate semantic authority basis; at this time, it does not require tasks that have not yet been created,
start owner, Run/WorkUnit/Attempt. After approving the consumption, the Host binds the same plan to actual execution.
lineage, and generate a protected effective safety snapshot before dispatch, including the current owner/fence,
Actual executor/directory and resource receipt. Normal preparing -> linked Only fill in the execution identity and do not change it
Approved plan or semantic basis; if the actual scope/profile does not match, it will stop and new permissions cannot be signed.

`analysis_readonly` disables workspace writes, arbitrary shells, external writes, and bypasses via plugins/CUA.
`test_artifact_only` requires the Host command executor to read-only the workspace and only open the Attempt.
artifact/scratch write path; dependent installation, updating snapshots, and generating source code cannot be mixed into this profile.
The controlled calls of the model Provider and any network access of the Runner are authorized separately, and the latter cannot be released just because the former is available.

Existing restricted command runtimes are only reused within the capabilities they actually support.
When the platform, runner or plug-in does not have verifiable limiting capabilities, the branch must not be automatically parallelized; it can be parallelized after the user explicitly authorizes it.
Execute serially as normal writes, or block explicitly. Disable raw spawn fallback.
Serialization is not an additional permission and is not exempt from normal approvals, sandboxing, and operation binding.

Current permissions are rechecked for every effect dispatch, post-approval resume, Attempt resume, and tool list change.
When it is found that the declaration does not match the capability, the new effect will be stopped and `workflow_safety_mismatch` will be recorded; the old Run will not be reclassed in place.
Continue execution. After recompiling or explicit retry, continue with new safety fingerprint and approval.

### 4.3 Default built-in process

The first set of default safe concurrency is `product-review` followed by `design-review` and
`engineering-review`. `implementation` is still serial; `ship` is always strictly approved and serial.
`code-review` and `qa` are only concurrent if the QA artifact-only profile is actually available.
Preserving serialization or explicit waiting when this profile is not supported does not reduce isolation requirements to pursue the amount of parallelism.

## 5. Scheduling and atomic resource access

### 5.1 Candidate selection

Candidates are sorted by `position`, stable step id. For each candidate check dependencies, access control, effective security capabilities,
Existing activity branches, resources and budgets, and then select sets that can run simultaneously.
A branch awaiting approval does not have to freeze other independent safe branches; however, workflow global decisions or upstream post-gate
Nodes that depend on it must be blocked. There is no "start in parallel first, then review and approve".

The budget is based on the channel/workspace policy, workflow/group limit and provider/runner actual remaining capacity.
The intersection of , and calculation of reservations that have been running, preparing, queued-for-dispatch. Different tick/workflow
They cannot each see the same vacancy and occupy it at the same time.

### 5.2 Resource Key

Resources are derived by Host, and templates can only add but not delete necessary resources:

- canonical repository/workspace identity; path first realpath, string alias cannot be used to bypass the lock;
- execution path of step worktree;
- Exclusive keys for shared build directories, service ports, caches, or devices;
- The repository-level exclusive key for the integration target;
- The external subject/provider already has resources and runtime semaphore.

The first version uses coarser exclusive locks for paths that cannot be proven to be non-overlapping, and does not claim that equal exact paths can handle parent-child directory conflicts.
Ref/index operations in the same Git common directory are also serially protected by the Host Git coordinator.
Empty `resourceKeys` is not "no resource" and cannot overwrite the Host derivation result.

### 5.3 Transactions and dispatch

Expand the existing `beginChannelWorkflowStepStart`/preparing/linked protocol and do not add a new parallel startup entry.
Freeze and check the scope/policy plan required for approval first. A short SQLite admission transaction consumption is valid pre-approval,
Review current basis/revoke rights, create step start claims and tasks, and reserve the entire set of required resources and capacity.
If any resource conflicts, all are rolled back, the step remains queued and the waiting reason is returned, leaving no half-group lock or consumed approval.

Existing provider/runner/channel_parallel runtime semaphores are already SQLite-backed,
Attempt-fenced slots, reuse its table, current owner check and idempotent recovery, without creating another in-process limiter.
The proposed new preparing capacity reservation must be included in the same capacity limit. After the real Attempt is created,
The reservation is atomically transferred to the Attempt's slots in a short transaction; the handover does not count repeatedly, nor does it release first and then apply for an empty window.
Transaction-level primitives need to be provided at the store layer, and public methods of `BEGIN` cannot be nested within the admission transaction.
Re-entry of the same start/Attempt will only return the handed over results and will not allocate slots repeatedly.

Runner is prepared to be executed outside the transaction; it is associated with Run along the existing commit/start path, and before the actual dispatch
Verification plan, execution binding, and capacity handover are submitted. Runner cannot put "Promise has been created" before actual acceptance.
As execution has started. It has been proven that preparation failure without dispatch only releases the start or exactly Attempt fence's
Reserved/slots; Run normally ends along the existing final state, subtree stop and effect confirmation rule release.
If the dispatch result is unknown, keep the owner and resources and enter recovery; reopen/recovery checks the original handover and slots,
It cannot reoccupy space, create Task/Run again, dispatch tools again, or release resources of subsequent owners due to restart.

The expiration of a lease does not mean that the process stops. When there are still tools, sub-executions or effect journals that have not been confirmed, the TTL will not expire.
Just hand over the writing resources to the successor Attempt. Preparing reservation is only a pre-launch ownership phase and cannot replace running
Existing fence, lease renewal and safe release rules for persistent runtime semaphores.

### 5.4 Explicit isolation of write groups and shared parent locks

The first write concurrency profile is `isolated_siblings_v1` which is frozen by Host and only supports `boundPath` write lock.
`maxConcurrentSteps` is limited to 2 to 4, subject to smaller upper bounds for workflow, channel, and individual steps.
This option belongs to immutable integration round inputs, not template declarations, model parameters, or read-only parallel switches.
Older rounds lacking this option keep the original serial resource plan and do not upgrade on reads, restarts, or metadata updates.

Write concurrency groups only use verifiable Pi Host isolated-files executors. Host Tool Broker must be
`enforce`, the actual tool is limited to file reading and writing capabilities; shell, MCP/CUA, external operations and unknown executor
Do not acquire this ability. The current platform boundary and whether it is opened or not are subject to the execution side gate, and cannot be displayed and unlocked by the client.

Isolated file profile requires the original `edits` of edit to be an array, non-empty and element structure before SDK parameter coercion.
Verified by schema. Single object, JSON string, and legacy `oldText`/`newText` inputs are not converted to Host
Write request; the native multi-edit array is left intact and handed to the only Host handler.

When the round is first frozen, a persistent parent lock on workspace/Git common-directory is acquired in the same short transaction.
The parent lock covers the entire round/generation, and each sibling retains its own worktree resources and steps.
lease and attempt slots. Only exact matches frozen participants, scope plan, authority basis,
Only members of the current Task/WorkUnit/Attempt and resource plan can share the parent lock and write to their own execution directory.
Other workflows, normal runs, new rounds, and shared target writes are not allowed to borrow sibling identity access.

The preparing path of Run that has not yet been released can only use the frozen plan, original start owner, current Attempt and binding
A valid task lease for the same proposed Run id gets exactly `bound_path` lease. shall not pass any
Run id, missing resource record or wider workspace/channel lease to gain permission. After creating Run, along with the existing
Atomic handover transfers reservations to current Attempt slots and does not allow additional applications for unplanned slots or double calculation of capacity.

The parent lock is not automatically released due to the success or failure of a single sibling, business cancellation, lease TTL or daemon restart.
Release must verify all originally executed terminal lineage, original Host call drain, subtree and effect journal;
Successful delivery must also meet the round's candidate-only or approved-and-applied completion protocols.
failed/cancelled will only be released after the entire group has stopped safely and the journal has converged, and will not be used to generate successful candidates.
The target lease of merge apply can only be temporarily obtained by Core in a transaction that has verified single-use permit.
Normal `system` owner or client fields cannot bypass parent locks. The released parent lock retains the audit row and does not delete the history.

Core parent lock only coordinates the same business database. Daemon is also held in the canonical Git common directory
Independent repository fence, bound to common-directory dev/inode, canonical root, database path,
round/generation with input digest. Admission to normal, native, delegated and continuation Run is required
Check the persistent fence and cannot change checkout or open another store to bypass it. The first version of parallel profile only supports one
canonical target and a canonical Host database. Additional registration is only allowed via historical owner,
The retained worktree of terminal/drain/effect, resource release and physical identity verification will not restore its execution permissions;
Unknown or foreign checkouts are still rejected and all registrations are included in the 16 budget. Already registered in other databases
The repository conservatively rejects and does not recycle other Store identities according to TTL, PID or temporarily without resource rows, and does not automatically
Delete coordination files.

Plan to persist the admission marker first, and then hold the sidecar SQLite writer transaction to complete the checkout
inventory and Core freeze. New protocol marker with `reservationProtocol: "sqlite_writer_v1"` and unique
token; the token must be re-verified after reacquiring the writer, and the request is replaced by other planners between COMMIT/re-BEGIN
Winners may not be frozen or compensated. There is no Core round with the same exact owner. Only if the old writer has exited, the protocol
The marker can be re-planned only when it can be verified. It will not be taken over according to PID/TTL, and the marker will not be released based on free tokens.
Even if the sidecar crashes after Core COMMIT, the previous persistent marker still blocks normal Run admission.
The release of existing rounds is still determined by Core's original drain/effect/parent protocol; old token-only, unknown protocol,
Input drift or foreign owner remains fail closed. The empty database left after the first open was busy before initialization
Can be initialized within a writer transaction; unknown version, corrupt, or foreign schema is still rejected.

Worktree create and branch capture in the same Host process are based on canonical Git common directory
Arrange FIFO queues to avoid triggering fail-fast repository locks on each other when normal sibling is completed at the same time. Queues do not replace physical locks;
Cross-process, direct nesting and legacy owners still fail closed, do not steal locks, and do not retry according to TTL. After waiting, you must restart
Verify create authority or terminal fence, the authority removal request cannot be executed or issued because it has been enqueued.

### 5.5 Explicit public selection and fallback

Optional `POST /workflows/:id/orchestrate` only supported
`pi_host_isolated_files_v1`. The Host switch is turned off by default; the first version only supports macOS and enforced Tool Broker
And a real registered, workspace-enabled Pi adapter. The complete list of steps must have 2-128
`workspace_write` Participants. The default concurrency of `isolated_siblings_v1` is used when the unified concurrency strategy is not enabled; 2;
After the trusted host is explicitly enabled, the new round can use gears 2-4 according to `isolatedWriteMaxConcurrentSteps`.
and lock when round freezes. The request cannot specify shell, command, path, apply mode
or a new concurrency number; the internal approved apply protocol is not a public auto-merge permission.

Choose to persist `planning` first, and then freeze the complete workflow/channel/steps, safety plans,
Scope plans, round and parent lock are converted to `ready`. All snapshot drifts are rolled back without leaving half a set of pins.
Unfinished selection cannot be downgraded to the old normal path creation approval, Task or Run; the actual start/dispatch must re-verify the current
Host capabilities. Deny new admissions after turning off the switch, but retain observations that have accepted the round, journal reconciliation,
For safety closure and evidence reading, the original isolation boundary cannot be revoked with the shutdown capability switch.
After the entire group satisfies the original execution drain and completion protocols, ordinary Run should be able to regain its target write lock and capacity;
Restoring admission after a shutdown or reboot must not replay old sibling, nor may legacy candidates be applied incidentally.

The workflow line of the same conversation provides an explicit "Start isolated branch (generate candidate only)" action, which is only available when creating a new,
Occurs when it has not been executed and the complete list of written steps meets the requested criteria. It only submits a fixed profile and does not grant Host capabilities;
The normal "advance workflow" does not automatically select quarantine or upgrade old rounds. If the host is shut down or has insufficient capacity, a rejection must still be returned.
Each orchestrator completed exit retries scheduling the TerminalReport after the candidate is completed; the original
drain and atomic publication/turn settlement, no fake finalization by client polling or SSE callback.

Explicit creation of templates compiles workflow/steps and resolves channel root in the same Core writer transaction
thread, writes user input turn/item and binds `sourceTurnId/sourceMessageId`. Roll back all on failure;
Neither creation nor preview is dispatched. Subsequent Run and TerminalReport can only use this canonical source lineage.

### 5.6 Scope and configuration of concurrency budget

Concurrency budget limits Run/Attempts that are eligible for execution at the same time, not saveable Agent identities, open sessions,
Number of DAG nodes or cumulative number of subagents. Static workflow and dynamic delegation reuse the same resource access,
Do not maintain separate execution pools that do not count each other. Token, cost, wall time, subtree depth and cumulative number of children respectively
It is subject to its owning contract and cannot be replaced by execution concurrency quota.

The current runtime slots are located in SQLite in each workspace. The budget of a single workspace is not equal to that of cross-workspace,
Total budget across databases or entire host. First implement unified access within the workspace, and then connect the Host's persistent total budget;
Before the latter passes cross-Store/process acceptance, it will not declare that it has full-machine concurrency limits.

Trusted launch configuration uses `DaemonConfig.concurrency`; templates, models, normal run requests and workspace
HTTP settings cannot be written to this Host policy. The initial configuration contract is as follows. Configuration support does not mean that execution capability has been enabled:

| Field | Default value | Parsing scope | Meaning |
| --- | --- | --- | --- |
| `enabled` | `false` | strict boolean | Explicitly enable workspace unified budgeting; do not grant new execution permissions |
| `maxConcurrentRuns` | 4 | 1-64 | The total capacity of a workspace that has been admitted for execution |
| `maxReadOnlyRuns` | 4 | 1-64 | Host verified read-only execution capacity |
| `maxWorkspaceWriteRuns` | 2 | 1-4 | Writable or unprovable read-only execution capacity |
| `maxRunsPerProvider` | 4 | 1-64 | Capacity of the same Provider resource identity |
| `maxRunsPerRunner` | 4 | 1-64 | Capacity of the same Runner resource identity |
| `isolatedWriteMaxConcurrentSteps` | 2 | 2-4 | The sibling upper limit for new quarantine round requests |

Verify safe integers item by item when parsing, reject unknown fields, null, non-numeric, non-limited and out-of-bounds values; do not pass truncation
Or silent fallback turns misconfiguration into another set of policies. The strategy is captured and frozen by value, and the caller cannot subsequently modify the original object.
Change the behavior of a started Host. The upper limit of the classification can be greater than the total capacity; the admission is based on the intersection, rather than adding up the quotas of each classification.
The above ranges are configuration resolution boundaries and do not represent that 64 executions have passed resource or product acceptance.

`enabled=false` Retains the existing Provider/Runner, channel, workflow resources and approval rules, and does not impose new totals
or category cap. Simply configuring a number does not implicitly turn on the budget. Durable queue consumption and fairness of Run not dispatched for the first time passed
Core/Daemon directed regression, the unified budget is still only explicitly enabled for trusted hosts, and is not used as the default behavior for normal startup.

At startup, after Supervisor obtains workspace writer ownership, it will enable status, five execution quotas, and
The runtime identity is installed as a persistent policy for the same revision; cache readbacks are checked on an item-by-item basis. Closing budget still written
New disabled revision, does not delete policy lines, slots, leases or preparing/delegation reservations.
Computation of the original execution continues when re-enabled, and switch toggles cannot be treated as evidence of a stop. The historical policy of migration 214 is maintained
Readable; migration 215 adds a persistent enabled status without changing the original revision number, quota, approval or execution fact.

The Host's isolation execution switch, verified platform, actual Runner, Tool Broker, permissions and approvals are still independently checked.
Configuring the number of concurrencies does not grant shell, network, MCP/CUA, target apply, or publish permissions; unknown capabilities cannot be
Be included in the writable budget to qualify for parallelism. The concatenation rules for `external_mutation` and `release` remain unchanged.

### 5.7 Unified counting and atomic admission

The effective quota is also affected by the total capacity of the host (after connection), the total capacity of the workspace, classification capacity, channel, workflow,
step/group, Provider, Runner and exclusive resource constraints. Example: The total capacity is 4, the read-only limit is 4, and the write limit is 4
At 2, 3 reads and 2 writes cannot be admitted together. When the remaining capacity of the Provider or Runner is zero, even if
You have to wait for other quotas to be sufficient.

- Ordinary Run, workflow step, dynamic child, approval resume and continuation follow the same boundary.
  Recovery cannot be treated as an additional capacity; reentrancy for the same exact Attempt is not counted repeatedly.
- `preparing`, Attempts that have been dispatched and are still being executed are counted. Multiple resources or the entire group is reserved,
  Either roll back all; when the Provider capacity is full, half of the total capacity or write capacity must not be left as a placeholder.
- Read-only classification comes from the verifiable Host executor/profile, not from the tool name, prompt word, or client self-report.
  Enforcement of unverifiable read-only constraints is conservatively counted in the write class, but must still pass existing permissions and serialization rules independently.
- Business completion, cancellation request, lease TTL, loss of contact or client shutdown cannot replace actual stop. Existence is unconfirmed
  The space continues to be occupied during callback, sub-execution or effect, and only the closing evidence of the original fence can be released.
- The total capacity of Host across workspaces needs to be bound to canonical workspace/database and start/Attempt fence
  persistent reservation. Recoverable intent/receipt handover is used between Host and workspace SQLite. The result is
  Unknown reservations are reserved and checked against the original owner; it is prohibited to use memory semaphore to pretend to be cross-process atomic access.
- Whether back-end workers such as media, ratings, review, etc. enter the general pool is determined by each owning contract; this stage will be covered first
  Run execution chain does not count model consumers that have not yet been connected as being protected by unified capacity.

#### 5.7.1 Host persistence pool and cross-database handover

The Host budget field is `global.sqlite` in the root of the canonical user store. Different `LING_STACK_HOME` is different
The budget domain does not claim to cover other users, other storage roots, or model consumers that are not yet connected to the protocol. Global table usage
It is an independent schema marker, does not occupy the workspace migration number, and does not rewrite the workspace registry.

A one-time capacity commitment binds the following immutable identities:

- canonical workspace cwd, canonical workspace database path and database file dev/inode.
- workspace intent ID, owner kind, owner key and authority digest.
- step/lease/authority basis of preparing start, or parent Attempt/spawn call of spawn,
  or the complete WorkUnit/Attempt/runtime/fence executed; the owner key must override the corresponding exact identity.
- Host reservation ID, random token, admission policy revision and reservation time.

Path aliases cannot create a second workspace identity; the old credentials cannot be inherited when the database file is replaced. Host
Exact reentrancy of reservation only reads the original voucher and does not re-count. Derating does not cancel the accepted reservation;
The released intent is a historical fact, and the same intent will not be eligible for dispatch again.

Handover does not hold write transactions for both databases at the same time:

1. Workspace short-transaction persistence intent, and reviews current permissions, owner, and freeze schedule.
2. The Host short transaction checks the common policy revision and obtains a total pool position based on all held reservations.
3. Workspace short transaction persistence and accurate receipt, with local entire set of resources, start/Attempt handover and one-time
   dispatch gate atomic binding. The receipt itself is not an execution permission, and existing permissions and approvals must still be passed.
4. SDK/tool boundary checks for the same receipt and current owner. Preparing/child to Attempt handover maintained
   A reservation will not occupy duplicate seats or have capacity gaps due to identity completion.
5. The workspace first cancels the unconsumed gate, or seals the actual stop and drain/effect evidence of the original fence, and then writes
   release outbox; the host consumes the exact outbox and releases it, and the workspace finally confirms the outbox.

| Crash Window | Recovery Behavior |
| --- | --- |
| Intent has been written, Host is not reserved | Retry the same intent; do not call SDK |
| Host has been reserved, workspace receipt has not been written | Keep the reservation, check and fill the receipt according to the original intent; cannot be recycled according to TTL |
| receipt has been written, dispatch gate has not been consumed | Only the current owner can consume the original gate; to cancel, cancel the gate first and then form a no-dispatch outbox |
| Gate has been consumed, SDK ACK is unknown | Reserve the capacity and original fence; check the original execution and do not redistribute |
| Stop evidence/outbox has been written, Host has not been released | Idempotent consumption of the original outbox cannot be released based on the display status of Run |
| Host released, workspace ACK lost | Confirm by reservation/token/proof digest idempotent; no new reservation is created |

Host Store only arbitrates capacity and precise certificate binding; the semantic proof of `no_dispatch`/`stopped` belongs to the workspace
owning contract, cannot accept models, templates, or HTTP JSON self-reported stop-proofs. Unidentified, damaged or missing
Receipt will never obtain new dispatch permissions. Host policy updates use persistent revision; each process cannot use it
Your own memory limit overrides the installed policy. The host pool has been connected to the common Pi queue for the first time, and passed through the cross-Store/process
Directed regression; the complete joint acceptance of the real Provider, packaged, cross-platform and all execution chains has not yet been completed and cannot be
Standalone Store testing or controlled regression is called overall release gated.

Native execution uses the same Host reservation and dispatch acknowledgement boundary. Its
terminal release is allowed only after the original native lifetime drains and the native journal
verifies the closed submission inventory as `native_journal_v1`; a boolean or Pi coverage
observation cannot certify a native attempt. The release remains an idempotent workspace outbox
operation if Host acknowledgement is interrupted.

First Pi queue admission checks the persisted Host intent in the same workspace writer transaction.
When the intent already exists, the caller must provide matching intent ID and dispatch token; omitting the reference, missing
Receipt, revocation, authority drift, or external workspace credentials cannot be returned to no Host access. entire set of local
leases/slots, Host gate, Task/WorkUnit claim, events and queue gate are submitted or rolled back together.
Any gate update miss is also considered a failure. The dispatch fact consumed by the queue cannot be added to the undispatched intent;
The fact that the resource has been released or the claim has expired does not change this fact. This boundary does not replace the daemon's reserve/SDK/drain
Wiring does not mean that the workflow, delegation or legacy owner has entered the Host pool.

The workspace journal is bound by the original constructor of `SqliteRunStore`. Trusted composition holds opaque
binding and independent workspace accessor, public `RunStore`, normal Core export and HTTP writer do not hold
the accessor. Access is denied before construction is completed, forged or reused binding, and unknown workspace; construction fails or
After the Store is closed, the obtained journal facade and extraction methods will also become invalid. facade for each workspace
Reuse the same journal used for queue admission and only provide intent, receive and release outbox operations;
Intra-transaction methods consuming the dispatch gate are not exposed to composition.

### 5.8 Configuration changes and freezing plans

The first version of the configuration takes effect when the trusted host starts, and no hot update HTTP API is added. Restarting can only coordinate the original execution.
Models or tools cannot be shipped repeatedly to apply configuration. Subsequent editable settings can reuse the same parsing and authority boundaries.

New quarantine rounds freeze actual selected sibling caps, participants, and resource plans prior to approval. Improving the configuration only affects
In subsequent rounds, the old round will not be upgraded; the current capacity will be reduced and only new access will be tightened, the old plan will not be rewritten, and the approval will not be re-signed.
Does not kill existing Attempts, nor does it remove running executions from the count. Scheduling Caps vs. Approved Semantic Plans
Verify separately: The new smaller capacity can queue up the old rounds, but it cannot be used to pretend that the plan has been modified because the quota has become smaller.

When the old data lacks a new budget snapshot, it is read according to the original permissions and isolation protocol; the running old owner must be included in the capacity recovery.
It cannot be missed because there is no new pool row. When multiple hosts submit inconsistent policies to the same database, they must use persistent
The revision/ownership rule solves the problem of allowing each process to use its own upper limit and collectively exceed the limit.

`preparing` Verified accurate Provider/Runner handover retains original capacity qualifications, including reducing credits or turning off unification
After the strategy; channel and workflow exclusive resources, plan consistency and approval are still independently verified. New requests do not inherit this
Handover qualifications are still subject to the upper limit of the original Provider/Runner when disabled.

The token reservation for a dynamic child is not equal to the execution capacity commitment. Host completes spawn admission under the enabled policy,
When the first claim or some accepted slots are handed over, the same write transaction record is
`runtime_delegation_capacity_admissions`: Bind reservation, Attempt number, workspace,
Provider/Runner identity, policy revision, and admission time. After turning off the policy, only such credentials still participate in the capacity
Occupation and accurate handover; the old token-only reservation does not backfill and does not automatically obtain exemptions. After stopping and draining
The successor must re-admit and record its own Attempt number, and cannot reuse the credentials of the previous round.
When the credential writing fails, the child identity, reservation, or current slots are rolled back, leaving no half-group capacity commitment.

### 5.9 Queuing, fairness and delegation waiting

Due to insufficient resources, reusing the persistent Run/WorkUnit identity and stable waiting reasons, no new session control plane is added. Repeat tick, SSE reconnect
and retry to preserve the identity of the original request. Ready execution across workflows/channels uses stable order and round-robin admission to avoid
A large workflow occupies all slots for a long time; candidates with exclusive resource conflicts do not block conflict-free independent candidates.

The consumption of the ordinary first queued run is separated from the scheduled continuation: reusing the original created Attempt, freezing
request and effective policy, does not create a successor Attempt, and does not forge a RunnerContinuation. Before distribution
A persistent claim and a one-time dispatch gate must be obtained; the executor that loses the claim cannot clean up the receiver's resources.
When the original gate has been consumed but the ACK is unknown, the placeholder is retained and the original execution is checked, and is not automatically redistributed due to TTL. Cold start retention does
Queue items that have not yet been dispatched; cancellation, approval readiness, actual resource release and Store initialization trigger arbitration, period tick
Just for cover. The production daemon has connected the normal Pi queue to the installation-global Host store for the first time: enabled
When `DaemonConfig.concurrency` is trusted, the daemon creates a unique `global.sqlite` for the canonical user store.
Host authority, and inject opaque workspace binding into the default `SqliteRunStore`; queue claim
First create the workspace intent, Host reservation and receipt, and then add the one-time dispatch reference
Leave it to the atomic dispatch gate. If the host is full, only the claim will be extended. If the preparation fails, try no-dispatch outbox release.
The reservation after normal dispatch is still waiting for terminal, drain and effect evidence. Store closes before Host
authority, failure to construct will also close the Host store. Injected external `storeFactory` will not be automatically retrofitted,
Therefore, this Host authority is not obtained.

Workspace unified capacity access has covered workflow preparing/transfer, dynamic delegation, approval
resume, continuation, native and automation, and covered by Core/Daemon directed regression. automation
When Run enters the same persistent queue for the first time, the original ready/terminal hook is retained. When the Host is full, only queued is retained.
After release, reuse the original Run/Attempt to continue execution; heartbeat/native must still pass their respective execution bindings
with continuation contract. legacy owner, real Provider, packaged, cross-platform and all execution chains
The complete joint acceptance still needs to continue, and the current implementation cannot be called the overall release complete.

Frozen participant identities do not replace current availability: Core final admission transactions and pre-daemon SDK reviews are both required
The original teammate exists, is active, and is visible. Check independent of skill and memory selection; deactivate, pause, or hide
No gate is consumed, no resources are obtained, and teammate is not automatically replaced. After recovery, the original Run/Attempt
Identity re-arbitration, backoff of failed candidates does not block independent groups.

Base admission to the first queue still only accepts raw Pi executions, explicitly frozen tools arrays, and preset or no
Anonymous inline provider for secrets; workflow, dynamic delegation, continuation, native and
Automation enters the unified Host/queue boundary through their owning contracts and does not backfill the old queued run
Restore permissions. automation's scheduler actor, heartbeat binding and terminal reconciliation
Must be provided by the owning contract and cannot be inferred by the queue based on public requests. The TTL of the prepared claim does not occupy an execution slot
Or write lock; cross-group persistent rotation, intra-group FIFO, failed group head back-off without blocking other groups. Coordinator preparation is capped at four
The position is the fairness lower bound and is in the trusted `RuntimeSupervisor.getConcurrencyPolicy().maxConcurrentRuns`
When larger, it increases with the configuration; `onRunReady` returns the preparation bit, and the complete execution of the Promise is still tracked by shutdown/drain; this value
It is not the upper limit of Run execution concurrency. Actual execution is subject to uniform capacity and resource access constraints.
The preparation bit is counted according to the independent identity of each preparation, and is not deduplicated according to the Run ID; the claim of the same Run takes over
Old preparations that have not yet been completed cannot be omitted. ready and finally return their respective occupancies idempotently, and the old callback cannot release the new generation.
Ready bit; ready does not remove this execution from the full execution drain set. The preparation bit reserves at least four parallel positions, the larger
The total trusted capacity can increase the preparation limit; it does not serve as the execution concurrency limit to prevent a suspended queue group from blocking other
The independent group obtains the released execution resources.

The parent Run may still hold Provider/Runner slots and write resources while waiting for the child. These resources cannot be released directly
To create child capacity, the parent task occupying the last available slot cannot wait indefinitely for a child that has not yet been admitted.
Before spawning, the ancestor occupancy, child execution available capacity and waiting chain are also checked; if admission cannot be completed, the stable temporary capacity is returned.
Insufficient results, do not create child executions that wait for the parent task to exit before running. Subsequently, only the actual runner yield/ACK/drain
The execution slot is only allowed to be returned when the protocol can be proven to be deactivated; the capacity is reacquired before the parent task is restored, and the original write lock will not be invalidated.

### 5.9.1 Production execution entry audit matrix

All execution entries included in this goal must fall into the owner and lifecycle below. The caller can choose the entrance, but cannot
Choose to bypass the Host's dispatch credentials; Web, SSE, and Composer only observe these facts.

| Execution entry | Production owner | Access and dispatch boundaries | Release and unknown results | Main code/acceptance anchor |
| --- | --- | --- | --- | --- |
| Ordinary sessions, tasks, private chats, remote replies | `executeRunRequest` | `reserveExecution`, consume dispatch gate according to the current Attempt/fence; enter the persistent Run queue when the queue is full | `observeHostAttemptCompletion` is released after Runner, tool and effect drain; unknown ACK reservation reservation | `features/runs/orchestrator.ts`, `runtime-run-queue*.test.ts` |
| First queued Run | `RuntimeRunQueueCoordinator` | durable claim → Host reservation → workspace receipt → queued dispatch gate → Original Attempt | No redispatch when claim/ACK is uncertain; no-dispatch only releases undistributed reservation | `runtime/run-queue.ts`, `runtime-run-queue-recovery.test.ts` |
| workflow step / isolated sibling | channel workflow dispatcher | `reserveWorkflowStart` is verified together with frozen start owner, scope plan, worktree and parent fence | branch terminal, effect receipt, fan-in and physical drain are released after completion; candidate/apply is also approved lease | `channel-turn-dispatch-executor.ts`, `workflow-isolated-parallel-integration.test.mjs` |
| dynamic delegation child | delegation runtime registry | `reserveDelegationPending` or `reserveDelegationSpawn`; parent/ancestor budget and child fence are checked simultaneously | child completion barrier, terminal intent and original execution drain jointly decide the release; unknown child is not replayed | `harness/delegations/runtime-registry.ts`, delegation capacity tests |
| approval resume | `ApprovalResumeCoordinator` | approved checkpoint first `reserveApprovalResumePending`, and then give the accurate reference to continuation | SDK front gate failure only causes resume failure; consumed gate and other original executor/effect observation convergence | `features/runs/approval-resume-coordinator.ts`, approval recovery tests |
| user-input continuation | `UserInputDeliveryWorker` + `executeUserInputContinuation` | delivery claim, prepared execution, source fence and `reserveUserInputContinuation` atomic binding | receiver ACK reserved when not acknowledged; success/failure is closed by the original continuation terminal fact | `user-input-answer-dispatch.ts`, continuation admission tests |
| native profile | `NativeRunDispatcher` + target adapter | target must declare `dispatch_ack_v1`; reserved and then consumed by target's `onDispatchAccepted` gate | native journal, submission inventory and local lifetime drain before `releaseStopped`; lack of evidence fail closed | `native-run-dispatcher.ts`, `native-workflow-host-capacity-integration.test.ts` |
| automation / heartbeat | automation scheduler + `executeRunRequest` | scheduler actor, idempotency key, heartbeat execution binding and unified Host/queue | `afterRunTerminal` Update AutomationRun; original Run/Attempt continues execution without creating duplicates successor | `automations/run.ts`, `automation-host-capacity-queue.test.ts` |
| Experience review | learning coordinator | This is an observation job of a settled Run, using an independent `learning_review` WorkUnit and its own budget, without obtaining workspace write permission | source/evidence/policy If the review fails, only the review job will be retained; the candidate must enter the existing manual review and cannot be automatically released | `features/learning/`, `learning-reviews.test.mjs`, [learning review runtime](../agents/learning-review-runtime.md) |

Current implementation audit conclusion: The first eight types of execution entrances have been connected to the unified Host/queue joint, and have Core/Daemon directional regression;
Category 9 operates under an independent observation operation contract. Managed Pi/Host, SQLite/Git, production web and native real provider
smoke has covered the corresponding link. Other real providers, packaged, Windows/Linux and remote review/CI/merge
Access control is still issued and cannot be replaced by this matrix.

### 5.10 Expanded access control and session presentation

The default concurrency of the public isolation entrance is 2. Only when the trusted host explicitly enables the unified concurrency policy, the new isolation round can be
`isolatedWriteMaxConcurrentSteps` uses gears 2-4; still forces back to 2 when not enabled. Rounds frozen
The concurrency value remains unchanged, and the derating only prevents new excessive admissions and does not force the execution of existing ones. 2/3/4 local configuration, planning,
Selection and controlled Pi SDK/Host file writing, approval, fan-in, apply, drain and resource release have been passed step by step;
Real providers, complete recovery/cancellation/competition matrix per tier and packaged/platform acceptance still need to be completed.
Higher write concurrency requires additional modifications to the isolation protocol boundaries and provision of resource measurements, rather than just enlarging the schema numbers. Uncountable concurrency
Equivalent to the number of requests per second, Provider current limiting and backoff are still handled separately.

The configuration is placed into the advanced area of the existing settings and does not add budget cards, scheduling details or new retry buttons to normal sessions.
Text conversation flow, Composer start/continue/stop and approval window remain unchanged; Graph continues only in multi-participant or
Provides a default collapsed read-only view when performing real parallel branches, and is not responsible for configuring or granting concurrency permissions.

## 6. Step-level isolation execution

### 6.1 Integration Round and fixed baseline

Each declared write fan-out/fan-in creates an Integration Round: freezes the baseline commit,
Involved in step ids, deterministic merge order, validation requirements and target checkout. Subsequent rounds can start from the previous round
Candidate commit forks are verified, but the established dependency graph must not be changed on the fly.

Detached HEAD, non-Git directories, or repositories with missing HEAD are not implicitly downgraded to shared directories for parallel writing.
The first release requires the target to be a checkable local Git branch; there is no automatic fetch, push, or modification of the remote.
By default, the integration is prevented from starting when the target is dirty. Users can explicitly choose to generate candidate branches based only on committed HEAD,
This mode does not copy, stash, submit, or ignore and then pretend to have its WIP included; the user must see that the input does not contain WIP.

The first version supports the addition, modification, deletion and verifiable mode changes of ordinary text files. submodule, nested repository,
Symlink modification, special files, binary integration, LFS/custom filter/merge driver, cannot be uniquely resolved
Uppercase and lowercase paths require explicit blocking or a separate solution, and repository custom scripts are not automatically executed.
Size and quantity limits are fixed and projected by the Host bounded-policy, and diffs cannot be collected infinitely.

### 6.2 Life cycle and directory authority

The execution generation of each writing step uses a unique branch and worktree. The name is assigned by the Host,
New creation uses no-clobber semantics; existing branches with the same name can only be reused after checking the persistent identity, and will never be overwritten by `-B`.
You cannot treat an existing channel-level worktree as the common execution root for all writing siblings.

The proposed binding is divided into two layers, and the specific DTO and schema are implemented in P2-A. Freeze scope plan before approval;
After approving the consumption and obtaining the start owner, establish fenced execution binding:

| Layers | Fields | Constraints |
| --- | --- | --- |
| scope plan | `planId`, `planDigest`, `workflowId`, `workflowStepId` | Host allocation; belongs to accepted workflow, content is immutable |
| scope plan | `canonicalWorkspaceId`, `repositoryIdentity` | The identity of the original store and canonical Git common directory |
| scope plan | Plan `executionRoot`, worktree/branch identity | Host pre-allocated; does not point to user or other step's checkout; does not require physical creation at this time |
| scope plan | `integrationRoundId`, `baseCommit` | Immutable after creation, does not follow the moving branch name |
| scope plan | `graphFingerprint`, `safetyFingerprint`, template pins and resource plans | Bind compilation results, tools and permissions into pre-gate/start semantic basis |
| execution binding | `bindingId`, `revision`, `planId`, `planDigest` | Host allocation and CAS updates; references only the approved plan and cannot change scope through linking |
| execution binding | `startOwner`, `runId`, `workUnitId`, `attemptId`, `fencingToken` | Bind real execution after approval and consumption, do not accept model specified owner |
| execution binding | Actual `executionRoot`, `worktreeId`, `branchRef`, and creation receipt | Verify consistency with the plan before dispatch; identity filling does not change the approved semantic basis |

retry/resume must check that the old Attempt has been stopped and that the physical resources have no unconfirmed effects; there is a security checkpoint
Only then can the old worktree be explicitly continued. Otherwise, the new generation will start from the determined baseline and the old site will be retained.
Two Attempts are not allowed to write to the same execution root at the same time. The new generation does not inherit the authorization of the old binding;
Even if the plan content does not change, it must pass the current pre-gate/retry protocol, deprivation check, and accurate fence verification.

The relative path of the accepted operation can only be mapped to the execution root of this step through the Host derived binding;
Never replace the absolute cwd in an existing snapshot and continue to use the old fingerprint.
command cwd, file read/write/edit, patch, check, artifact collection and operation evidence
Use an execution binding derived from the same scope plan. Only plans enter authority basis before approval;
After approval, the basis will not be recalculated for the linking of the real identity, and the current binding and its fence will be additionally verified during dispatch.
The old absolute binding that cannot be mapped safely returns `workflow_execution_binding_incompatible`.

Runners must not write to `.git`, Git common directory, other worktrees, user checkouts, or shared caches.
Worktrees share objects and refs, so "replace cwd" is not Git metadata isolation.
Branch commits, state capture, and merges are only performed by protected Host Git actors; their controlled environment must not call the repository
Hooks, custom merge drivers, unauthorized credential helpers or network tools.
Execution paths that are not available in the native sandbox cannot enable write concurrency.

### 6.3 Branch Result

Only after the current Attempt has a real terminal, sub-execution quiescence, and tool completion evidence, the Host archives the results.
The resulting artifact contains at least:

- round/step/Run/Attempt lineage, binding identity, base commit and candidate tree/commit;
- changed paths, file modes, restricted patches and content digests; including authorized new files, not just tracked diffs;
- Verify command, input scope, actual execution root, exit status, and artifact refs;
- Excluded files, untracked or ignored residue, permission issues and unknown effects;
- Raw context/output packet and Host terminal evidence refs.

The automatically created commit will only cover the authorized and verified paths of this generation, and will not execute `git add -A` and take it away.
Other source documents. The ignored output is not automatically stored in the database, and it cannot be claimed that there are no residues just because the Git status is clean.
The model's changed-files text does not replace Host tree/patch captures.

When capture cannot be confirmed, block the step in the recoverable `workflow_isolation.result_*` namespace;
Outer Git/IO errors are uniformly mapped to `workflow_isolation.result_capture_unverified`, the original error code
Retained in artifact. Only the complete terminal/capture evidence of the original lineage can remove the blocker, not due to errors
The classification change relaxes Core's recovery judgment and does not treat capture failures as permission to re-execute the Runner.

### 6.4 Resource retention and cleanup

The step worktree must have a durable owner and a queryable lifecycle, and cannot become a new anonymous WIP.
Host checks the number of local active worktrees and disk budget before creation; queues/blocks if insufficient, and does not create infinitely.
During planning, all Git registrations (including target and external checkout) plus all writing participants are checked
And an integration worktree does not exceed 16; instead of counting only concurrently running slots, serial isolation also applies.
Therefore, a single target can accommodate up to 14 writing steps, and readonly steps do not occupy the isolation directory quota. freeze again
After checking once, the actual create still checks the number and available disks one by one, and new external checkouts will not obtain excess permission.

Only the original Attempt/subtree has been truly stopped, effect journals have been confirmed, branch results have been archived and all
Execution resources can be released only after the required files have been entered into independent artifact storage. Unknown effect, pending approval,
Sites that conflict, dirty/unowned files, are being retried, or are still referenced by fan-in are preserved and the reason is shown.
It cannot be automatically deleted due to TTL, workflow terminal fields or once `git status` is clean.

Automatic cleaning only processes clean worktrees that can be proven to belong to Ling and meet the retention policy, and does not process user or
Directory of colleagues; first persist the cleanup intent, then no-force remove, and then write receipt/tombstone after verification.
Candidate-only unapplied branches retain revertable refs, commits that are not merged/still referenced by artifact pins
It cannot be deleted along with the directory. Cannot run broad prune/clean on active/unknown generation.
Cleanup failure only affects resource recovery and does not overwrite verified business results.

The implementation is held by an independent `workflow_worktree_cleanup_intents/receipts` journal and does not reuse the business round
phase or original Attempt write capabilities. The first version only works for true `succeeded` and candidate verified / target
The applied workflow is open; still recheck coordinator authority, publication/completion blocker, item by item.
terminal/quiescence, all effect receipts, and independently retained branch/candidate artifacts.
failed/cancelled/conflicted, active, pending or unknown are always reserved, and the terminal field is not used as evidence.

Host derives the scope, canonical repository, and directory dev/inode from the archived creation receipt, and the caller cannot
Pass in any path to be deleted. Physical actors verify registered non-main worktree, exact branch/base, within the same repository lock
Reverse `.git` registration, not locked/prunable, no symlink, no index hidden tag, and tracked,
untracked and ignored residue are both empty. Retained result refs must still point exactly to the archive commit; deletion only calls
no-force `git worktree remove`, do not delete branch/ref, do not reset, do not prune, do not swallow live files.
The last complete physical check is located after the authority/intent callback. After the check, the Host callback is no longer called, but directly
dispatch no-force remove. Repository locks only coordinate Ling Host actors; Git itself does not guarantee ignored files
Atomic clean-check/delete cannot be claimed to prevent concurrent writes from external processes that do not respect the lock.

Short transactions first pin plan/evidence and record the unique `(round, generation, worktreeId)` intent; only return
The original Host call of `created` can perform a remove. After success, reconfirm that the directory and registration will disappear.
The result refs are complete, and observation receipt/tombstone is appended. Physical pre-inspection rejections should also be recorded with retention reasons whenever possible.
duplicate/reopen/startup only observes the existing intent, and does not replay the deletion even if the directory becomes clean later; crashes before the intent
Do not automatically start a new collection, retain present after intent and before remove, crash after remove and before receive.
absence observation. To delete the retained site again in the future, you must explicitly authorize and design a new operation. You cannot
Treat old intents as deferred removal permissions. A failed directory deletion will not undo a successful delivery, nor will a removed tombstone
Authorizes deletion of foreign directories that later appear in the same path.

## 7. Merge, Conflict and User Approval

### 7.1 Merge status

Added Integration Round/merge generation to use independent persistent records without inserting the free text of step.
The minimum state is:

```text
preparing -> collecting -> integrating -> verifying -> awaiting_approval
                             |              |               |
                         conflicted       failed          applying -> applied
                             |                              |
                          blocked                         blocked
```

Cancellation is a persistent control intent; canceled can only be projected after it has actually stopped and the effect has quiescence.
`blocked` retains the reason and the last confirmed phase; recovery does not erase the original conflict/failure record. public selected parallel
Conflict repair creates a generation 1 successor of the new workflow without adding a generation to the old round.
The candidate-only mode eventually reports "the candidate branch has been verified but has not been applied yet" and cannot report that the user's workspace has been updated.
If this mode is selected during compilation/acceptance, the Completion Gate can be judged as candidate-ready;
The workflow that requires apply must not succeed before it reaches applied. The schema cannot be changed secretly due to apply failure.

### 7.2 Deterministic integration

1. Close the result set of this round, check all required branches successfully, and optional ones are processed according to the freezing policy.
2. Creates an exclusive integration worktree/ref from a fixed base without modifying the target checkout.
3. Apply the branch commits/patches archived by the Host in the order of the frozen step position/id.
4. Each merge action first persists the intent, then executes Git, and then checks and persists the receipt.
5. There may be no textual conflicts in the same file, but there may also be semantic conflicts. The frozen verification set must be re-run after all integrations.
6. Save candidate commit/tree, merge order, all input and verification artifact digests, and generate merge packet.

Integration is stopped when conflicts occur and resolved silently without using automatic ours/theirs or models.
Conflict artifacts record base/ours/theirs, paths, order of occurrence, and reviewable diffs.
The round can be canceled by the user; explicit repair of the public selected parallel path creates a new successor protocol as described below
Execute and re-verify. Do not reuse old attempts/approvals or overwrite approved candidates.
Optional failures cannot be omitted implicitly; they can only be excluded according to frozen policies and stated explicitly in the output and TerminalReport.

### 7.2.1 Explicit conflict repair and inheritance boundaries

This machine `POST /workflows/:id/conflict-recovery` only accepts exact `roundId/generation/expectedRevision`,
`idempotencyKey` and bounded `repairInstruction`. Only `candidate_only`, concurrency value in the range 2-4 is selected
text-conflict round can enter; you must confirm that the original Host actually drains, all effects/receipts, and no pending intents,
No merge approval/permit, no active workspace resources and other parent locks. Ownership does not transfer without confirmation.

Core recompiles accepted graph, creates new canonical user fix turn/item, records in the same transaction
Immutable predecessor/successor lineage, permanently retiring the old workflow and releasing its exact parent lock. old round,
journal, conflicting artifacts, refs, and directories remain unchanged; start/coordinator authority of old workflow
Then always refused. migration 213 saves lineage and prohibits overwriting or deletion; sequence counts repair times
(upper limit 128), each successor is generation 1 of an independent workflow/round.

Immediately after the retirement transaction is submitted, the TerminalReport of the old workflow is scheduled through the existing coordinator and cannot wait.
It will be completed only after the successor planning is successful or the daemon is restarted. Report still binds old source turn/item, as per existing
single-flight, evidence fingerprint and atomic publishing protocol deduplication; the same recovery request shall not be published repeatedly,
Repeatedly terminates the old turn, or touches the state of the new source. Decommissioning and reports already submitted will not be revoked if subsequent planning fails.
When the old steps have succeeded and the overall conflict is retired, the report retains the atomic evidence of `partially_succeeded`, the old source
The turn still ends in `failed` according to the reverified workflow status. The same applies to partial results after cancellation; report outcome
Does not grant success, continue, or apply permissions, required-participant, isolation effect, and source lineage
Still checking in atomic release transaction. canonical binding is based on the resulting item/turn refs and does not require optional reporting
The body `turnId` field exists.

The new workflow does not inherit runtime pins, safety plans, Run, Attempt, Approvals, or old source turns.
A new candidate-only round is planned only after the transaction is committed; `planning` is retained on failure, normal advancement and manual start
No downgrading of execution is allowed. The same request can be continued idempotently to complete the plan. Modification requests cannot reuse the original key; GET only observes lineage.
Restarting does not automatically plan, rerun models, or replay Git. Returning `ready` only means that the plan has been frozen and the user still needs to
orchestrate; subsequent apply continues to require independent approval, and the repair request itself does not issue execution or target write permissions.

HTTP, API-client and Web Repair Window implement the same contract. Session evidence lines are candidate-only in a single round
Entry is provided when text conflicts, original Host has confirmed drain and has no unknown effect; only predecessors retired as failed are allowed
Found that lineage already exists and cannot create another plan. First open with "Query Recovery Result" GET only; Exact only
`404 + workflow_recovery.not_found` means it does not exist. Network errors, other 404 and permission errors do not
Grant create permission. The window submits the bounded repair request, the creation is completed and ready/not-started is displayed, and then an independent button
Explicitly start candidate-only successors. Only `planning` and workflow is `ready`, all steps are still
`queued` and no Run/Task successors allow retry plans; started, canceled, or terminated successors retain readable plans,
Planning retry or startup portals are no longer available.

The [client controller](../../../apps/web/src/features/workspace/useWorkflowConflictRecovery.ts) follows
workspace/channel/thread and daemon epoch/base URL fencing, command single-flight, 15 seconds
Timeouts result in pending acknowledgments and late responses are discarded. Query and verify accurate predecessor/revision, successor lineage
Same as the original request; explicit retries can only reuse the original key/instruction/revision. Closing, switching sessions or reconnecting does not happen automatically
Try again or start. The window supports keyboard focus to return to the current evidence button, and the narrow screen button allows complete line wrapping; language directory coverage
All supported locales. A plan frozen or window closed cannot be described as conflict resolved and results applied.

### 7.3 Approval binding

The first version of apply requires explicit local user approval each time, reusing the existing approval store, execution actions, and revocation checks.
"Allow the agent to modify in the isolated worktree" is not the same as "allow the user to checkout", let alone remote publishing.
The future persistent merge policy is another approval product decision and will not be released automatically in this round.

Approval fingerprint binding: round/generation, graph/safety/template pins, all branch results
digests, candidate commit/tree, verification evidence, target repository/worktree/branch,
expected target HEAD and target clean-state snapshot.
Models, plain route JSON, or artifacts with only digest cannot issue merge permits.

Host implements freezing of complete proposal/checkpoint through independent merge approval store; single time
`approve_once` and `resolvedBy: local-user` can be used for live apply. generic isolation journal
Both the integration journal and the integration journal are prohibited from issuing or confirming `target_apply`, and general receipts cannot be regarded as permissions.
repo-local `.ling-stack` only in Host actual state root, canonical non-symlink, overall ignored
And it will be exempted when the dev/inode is consistent; this identity will enter the target snapshot/fingerprint and other ignored files will not be exempted.

Approval rejection/timeout does not change the target; candidate changes, target HEAD changes, checkout switches, permission revocation, or
Invalid verification evidence will invalidate the old permit. Candidates must be rechecked, generated, and reapproved.
After approval, the current owner/fence still needs to be checked before the actual Git effect, and the UI click is not considered authoritative.

### 7.4 Apply to target checkout

apply obtains the exclusive lease and cross-process coordination lock of the canonical target, and rechecks:

- branch/HEAD is consistent with approval; index, tracked and untracked status meet clean policy;
- There are no ongoing Git operations such as merge/rebase/cherry-pick; candidate is the successor of expected HEAD;
- required The verification is successful, all writing branches have been stopped, and the old generation has no unknown effects.

Only no-force fast-forward is allowed; no stash, no reset, no overwriting of dirty files, no push.
Record the intent and original HEAD before application, check HEAD/tree/index/workspace and record receipt after application.
You must not use `update-ref` to move a checked out branch and then pretend that the workspace is also synchronized.

The repository coordinates the short transaction atomic writing in the lock and before the physical effect to exclusive lease, apply intent, and effect.
link, immutable single permit and `applying` phase. Only `beginApply` returns the original value of `created`
Host calls can execute Git; duplicate, startup, and reopen can only be observed. All general resource/capacity access
And existing slot reuse respects the apply lease within their respective write transactions; TTL and general cleanup do not release it.
Exact clean candidate is recorded as `applied`, exact clean before is recorded as `not_applied`; both are
Physical results confirmed, release of precise lease. dirty/drift/unavailable is recorded as unknown, and intent/lease is retained.
When the actual candidate is observed after cancel, revoke or authorization expiration, the physical facts are still recorded, but the business is blocked.
The historical consent of the completed apply is verified according to the receipt time, and the normal subsequent timeout will not revoke the confirmed historical success;
The current authority, candidate and retained evidence must still be valid.

Coordination locks cannot prevent editors, users, or other uncooperative processes from writing to files. When concurrency drift is detected or results are inconclusive,
Remain blocked, save scene and restore suggestions, cannot automatically roll back user files.
The first version does not promise multi-file workspace updates and atomic commits of SQLite, nor does it provide automatic cross-worktree undo.
When you need to undo the applied results, make another approved reverse change, and you cannot reuse the old single directory patch undo impersonation.

## 8. Git/SQLite non-atomic recovery protocol

Git physical operations are not placed within long SQLite transactions. Proposed integration store saves:
round, generation/revision, immutable inputs, current phase, intent/receipt refs,
exact owner/fence, expected before/after identity and outstanding approval.
The branch execution binding indexes its step/start generation separately; packet bodies still contain artifacts.
Only the Host writer of the current generation of CAS can advance the phase.

| crash window | recovery action |
| --- | --- |
| The worktree create intent has been dropped into the library and the directory does not exist yet | Verify the original identity and then create it idempotently; do not reset the ref with the same name |
| The worktree has been created, but the receipt has not been saved | Check the common dir, base, ref, path and owner; only the receipt is matched, otherwise it is blocked |
| Branch has file changes, Runner/Attempt results are unknown | Keep directory/lock/evidence; do not re-execute the model, do not automatically merge |
| The integration Git action has been completed but the receipt is lost | Read expected tree/commit and Host intent; only match to confirm, cannot replay cherry-pick |
| Approval accepted, but no apply intent/permit | Restart only displays approved but not applied, and does not automatically start a new Git effect |
| apply intent/permit has been dropped into the library, and Git has not yet run | Only observe exact clean before, record not_applied and release the original lease, without replaying Git |
| target has been fast-forwarded, SQLite has not yet recorded applied | Check with intent, expected after commit and complete target status; apply only if they match |
| apply partially fails, unexpected HEAD/file appears | blocked, retains before/after observations, does not force recovery or forge applied |
| The old Attempt/Old generation is late to complete | Audit can be recorded; the current phase, consumption approval, or lease of the new owner cannot be changed |

Daemon startup reconciles first, and then resumes allowed observation/closing. cannot be due to remaining queued nodes,
A lease expired or "approved yesterday" automatically starts a new side effect, reruns the model, or replays the merge.

## 9. Cancellation, Fan-In and Proof of Completion

workflow cancel A persistent intent covers all active/preparing branches, integration owner,
Pending approval and dynamic subtree. First disable new admissions, then request a stop and wait for the actual drain.
Successful stop requests, Promise returns, process disappearance, and TTL expiration do not alone prove that the effect has stopped.
When there is an unknown effect, "result pending confirmation/blocked" is projected, and clean canceled cannot be displayed.

`cancelSiblingsOnFailure` Defaults to false; when true, it only affects the activities of the same frozen branch group, siblings
Follow the same stop protocol. The relationship of failure to optional/required comes from the accepted graph and cannot be guessed ad hoc.
Dynamic children continue to obey existing required-descendant completion barrier and optional
`stop_with_parent`, the legacy dynamic producer switch is not allowed to be turned on due to the new parallel features of workflow.

Fan-in consumes the canonical output packet and Host evidence of each dependency without splicing the original transcript.
`all_terminal`/`any_succeeded` only determines whether the dependency can be run, and does not automatically exempt required participant,
post-gate, unknown effect, or merge verification.
Missing packets, wrong owners, old attempts, unconfirmed subtrees, or incomplete integrations all result in structured blockers.

Completion Gate differentiates between branch execution success, candidate verified and target applied.
TerminalReport expresses the actual completion mode, application target, excluded branches, approval/conflict/check results and evidence refs.
Runtime events/SSE are only responsible for wake-up and incremental display. SQLite and sealed artifacts are the source of truth after restart.

The same source turn can go through multiple rounds of approval waiting/recovery, and be restarted after being blocked. Effective conversion per round
Record separately, repeat in the same state, sync does not add new events. Deduplication depends on the current state guard and `expectedStatus` CAS,
No workflow-wide fixed keys are reused, nor are rounds distinguished by timestamps.

## 10. Template Registry and Authoring

Implemented explicit `kind = workflow_template` contract and dedicated registry/version store, reusing skill library
Source, visibility and review conventions. Private tables still belong to the same canonical workspace Store; templates do not
An executable skill entry that does not bypass compilation, source review, or execution authorization.

The template version is immutable; different digests with the same id/version are conflicts. compile freeze template version/digest,
resolved skill/participant/provider/runner refs, graph fingerprint and safety policy,
Retries do not read later updated "latest versions". When permissions are restored, the current revoked permissions will still be superimposed.
Template disabling/archiving blocks new compiles without deleting history; blocks new effects when permissions are found to have been revoked during execution.

The existing inline `customTemplate` remains compatible and stores the same frozen pins; registry lookup only adds new ones
`customTemplateId` With explicit version selection, does not change the accepted workflow.
JSON is the only execution format; authoring UI provides structured steps/dependencies/side effects/resources/approval editing,
Static checksum compilation preview without running arbitrary scripts. Saving or importing a template does not start the workflow.
custom auto-start defaults to false; it can only request capabilities that have been admitted by the Host, and cannot allow models or templates to grant permissions themselves.

## 11. Conversation projection and Graph

Expand the existing conversation work-cell and workflow evidence without adding a new top-level workflow page.
The branch process and results use the original session fact flow, and the existing Composer gate and approval window are used for approval;
Isolated directories, rounds, candidate refs, and journals are retained in persistent evidence and are not spread across normal sessions.

The final graph is an optional view of the same read model:

- Graph is inlined in the workflow line of the original session and is collapsed by default; expanding does not switch pages or replace the text session flow.
  Only the name and status of the node are displayed. Select to highlight only and not expand the details panel. The expanded state inherits the session disclosure store,
  Refresh does not force a reset.
- Graph is only provided if there are parallelizable branches for multiple different participant ids or accepted dependency graphs; single step vs.
  Same agent serial chains are not shown. Parallelism is not inferred when dependencies are missing, cyclic, or truncated, and the display name does not imply identity.
- The integration round does not add retry or recovery operation bars; failed steps in the original session are not re-projected as workflow-step cards.
  If there is no original session result yet, the integration failure or unconfirmed result will only display a compact status without expanding the technical details.
  The approval is taken over by the existing gate or the original approval window. Observation and round are not displayed at the same time for the same approval.
- After the workflow is completed normally, only the result text and at most a concise final integration status will be displayed, and no repeated completion report or "details" entry will be provided.
  Graph does not come with node result summary, failure description, technical ID, approval card, processing button, and audit panel. Failure is inherited by the original session result.
  Approval reuses the existing Composer gate and approval window, without setting up a separate Graph operation entrance.
- The session workflow row to which the Graph belongs retains existing processing actions such as advancement, cancellation, retry, approval, and conflict repair;
  These actions do not enter the Graph node, nor do they add a new set of execution controls.
- It is sent when Composer has content; when the input is empty, it controls the workflow of the current session: to be executed is to start, and to be resumed is to continue.
  Stop while executing. Continue to call the original push or blocked-step retry interface and stop canceling the entire workflow and its branches.
  User messages are not resent. Final states, non-retryable loops, pending approval, pending questioning, and unconfirmed side effects are not converted to direct reruns.
  Confirmed candidate-only text conflicts have a continuation entry that opens the original conflict recovery window and does not silently replay or apply candidates.
  The main button isolates busy/single-flight protection by session, and switching sessions does not borrow the execution ownership of other sessions.
- Isolated execution profile is still explicitly selected and placed in the input box of the existing add menu; isolation or target writing is not implicitly enabled at normal start.
- Stable node id comes from workflowStepId, edge comes from accepted dependsOnStepIds;
- branch/join grouping does not guess dependencies based on location; dynamic tree is a clearly marked overlay;
- The node status comes from the store projection. Missing data and disconnection cannot be drawn as success;
- The connection animation only expresses the running nodes in the current snapshot that have satisfied all predecessor dependencies, and the signal edge is accepted
  dependency path moves; waiting, failed, completed, and unknown states remain static and are not advanced by the animation clock.
  The layout is determined by the dependent topology and container width. Narrow screens use vertical branches, and status refresh does not change the node position;
  Off-screen, background and no animation preferences pause looping animations.
- list/graph share read-only selection and status, and do not trigger execution from nodes or connections;
- Supports keyboard, narrow screen, long title, zoom and no animation preferences; Graph is not disabled in narrow screens and lists are always available.

## 12. Migration, activation and rollback

- All new fields are additive; existing metadata and packet refs continue to be readable. published migration is not rewritten.
- Durable execution binding and integration journal require new tables/constraints; migration numbers are coded
  According to the real schema head allocation, historical numbers are not reserved in this plan.
- pre-gate/start authority fingerprint included in the safety of immutable scope/policy plan,
  The plan execution directory, template pins and resource plans are not included in the runtime ids generated after approval and consumption.
  Execution binding independently verifies the current lineage/fence; normal linking does not invalidate the approval, nor can
  Unconditional recalculation basis allows the old preparing owner to obtain new permissions. The old active owner reconciles first,
  Maintaining the serial old scope or explicitly blocking when new authoritative evidence is missing cannot be automatically migrated to write concurrency.
- The new version first does decision-only shadow; shadow does not start additional runs, tools, Git mutations or costs.
- Safe-read and isolated-write have independent access control; the latter is only for isolation testing before P3 joint acceptance.
- Turning off the switch only stops new concurrent admissions, does not delete history, does not forget unconfirmed effects after force killing, and does not remove and restore readers.
- Schema rollback does not downgrade the binary to read and write new data directly. Migration/reopen/old reader incompatibility must be explicitly rejected;
  Application-level rollback maintains the read-only evidence and closing capabilities of the new schema and disables automatic DROP tables.

## 13. Design choices and acceptance entrance

- Choose existing orchestrator + Host enforcement instead of new multi-agent runtime at the expense of running through existing
  template/start/Runner/evidence path, the benefit is that there is only one authority for permissions, cancellation and reporting.
- The first version has fixed base, deterministic order and text integration, without any rebase/intelligent conflict elimination at the expense of drift.
  New candidates and re-approvals will not silently overwrite user modifications.
- Deliver the list and real recovery first, then do the graph; presentation does not precede durable state.
- This round does not replace actual execution acceptance with model grading success, unit test passing, or the existence of old evaluation WIP.

For the acceptance matrix, small PR responsibilities and opening conditions, see [Implementation Plan](plans/ling-multi-agent-safe-concurrency-implementation-plan.md).
This article does not have product pending items that block the start of P1; whether each executor/platform meets the restricted capabilities,
As well as P2's physical Git/recovery access control, it must be judged based on the implementation evidence and cannot be declared passed in advance.
