# Ling multi-agent safe concurrency implementation plan

Status: P1/P2 execution path, P3 local joint reliability, P4 template creation, P5 graph, B4 controlled gear acceptance and B5 Host policy readback have all been implemented locally;
Build, full related package regression under frozen input, real daemon browser link for controlled provider and a native real provider smoke pass.
Web conflict fixes, shared UI, language directories and fixtures plus incremental regressions and real browser acceptance; full frozen regressions
Subsequently added source code will not be overwritten. Daemon independent dependency-security lane passed; other Provider,
packaged, cross-platform and review/CI/merge are not yet complete and do not meet release gates. native/automation for B3.3
Seam code is plugged into a unified host/queue path and has controlled daemon regression; this does not equate to joint release acceptance of all execution chains.
Owner: Ling maintainers.
Last check: 2026-11-10.
Document type: implementation plan; after completion, long-term rules will be classified into owning contracts, and no completion log will be kept.
Complete target entrance: [Ling multi-agent complete target design](../ling-multi-agent-complete-target.md).
Authoritative design: [overall design](../../agents/multi-agent-app-detailed-design.md),
[safe concurrency detailed design](../ling-multi-agent-safe-concurrency-detailed-design.md).
Baseline: PR #614 merged on 2026-11-02, fully delivered PR #662 merged on 2026-11-09; current baseline is
`origin/main@841dab4d`, developed from the updated `origin/main`, does not continue from the old evaluation branch.
Code/test anchors: The modules and tests listed in the table of each stage; components that have not yet been connected to the actual execution chain are not counted as stage delivery.

## 1. Delivery goals and boundaries

First let Ling reliably perform concurrent analysis and inspection, and then let the code implementation branches be concurrent in the isolated worktree.
Deliver results with recoverable integration, validation and approval. Then open the template creation, and finally provide the graph view.
Maintain a copy of workflow, Run/WorkUnit/Attempt, Approvals and TerminalReport authorities.

```text
P0 docs/baseline
  -> P1 explicit safety + Host enforcement + atomic admission
  -> P2 isolated execution + deterministic merge + approval
  -> P3 combined restart/cancel/conflict/approval acceptance
  -> P4 template registry + authoring UI
  -> P5 workflow graph
```

Not included in this plan: second set of Agent runtime, full evaluation relocation, general model scoring/routing,
Requirement shaping product expansion, automatic remote merge/push/deploy, automatic undo across worktrees.
`external_mutation` and `release` do not qualify for automatic parallelization due to P2 completion.

## 2. Documentation and implementation status

| Stage | Current status | Completion meaning |
| --- | --- | --- |
| P0 | DONE: The overall design, detailed agreement, implementation plan and index have been aligned, and the document check has passed | Unified product boundaries, agreements, code responsibilities and acceptance entries do not mean that the function is completed |
| P1 | Local implementation and regression completed, review/CI/merge and platform acceptance not completed | Security categories run through the entire path, Host actual constraints take effect, atomic access and regression passed |
| P2 | The local code access and combination acceptance has been passed, but it has not been declared ready for release; ordinary workflow write concurrency is still closed | Isolated writing, sealing results, deterministic integration, approval applications and failure recovery protocols can run |
| P3 | Local Git/SQLite, Pi SDK/Host, production Web build cancellation/restart, SSE/reload, approval/apply, public candidate-only link passed; Web conflict repair and subsequent execution have independent incremental acceptance, real Provider, packaged, cross-platform and other release access control is not completed | The combination of the target combination and the real client acceptance are passed before the selected workflow is allowed to start write concurrency |
| P4 | registry, compilation freeze, HTTP/API-client and authoring UI have been connected; save/publish/preview, CAS conflict and exact pin explicit creation have passed the local browser acceptance | registry version freeze, verification, authoring and real save/compilation process passed |
| P5 | Shared read model, same turn graph/list, selection and disconnection status are connected; desktop keyboard, 390px list rollback, reduced motion and reload/SSE check passed | graph/list within the same work object is consistent, accessible, and the real state is reliable |

P2 current boundary:

- P2-A's immutable scope plan, fenced binding, round/journal and migration have been implemented and passed local regression.
- P2-B's isolated Run cwd, Host file executor, sandbox and evidence bindings have been implemented and passed local regression.
- P2-C's terminal branch result storage and result access control have been connected to the real execution chain; candidate generation and fixation
  Host static verification, persistent coordinator/completion barrier and startup/cancel/drain have been connected and passed
  Local return. Core journal/migration 72 items, daemon Git/lifecycle/result 64 items, publication/recovery
  30 items passed; report final transaction re-verification retained evidence, remove step pin without bypassing the persistent round.
- The basis of P2-D's Host merge approval has been implemented: freezing the complete target snapshot, candidate and verification evidence, approval only supports
  Single approval or rejection by local users, request/checkpoint/round associated atomic drop-in; automatic reviewer,
  Reusable rules or permission-scope authorization. Core approval/migration and associated regression, daemon real Git approval
  Return passed. Single permit, exclusive lease, actual clean-target fast-forward, approval route, completion
  And startup reconciliation is plugged in and regressed via local builds and real Git/SQLite. Ordinary approval
  It does not mean that it has been merged into the workspace; unknown retains intent/lease, restarts only to observe, and does not replay Git.
- P2-D has access to independent owned-worktree cleanup journal, evidence/ref retention and clean-only no-force
  Recycling; duplicate/startup only observes existing intents and does not delay replay and deletion. Number of new worktrees and disks
  The budget already has Host constraints; the entire round of budget now covers all writing steps and then check again before adding integration and freeze.
  Competing externally with actual create, full real client/platform joint acceptance of P3 still needs to be completed.
- Internal isolation planner defaults to `candidate_only`; explicit Host can be frozen before startup, `apply_to_target`,
  Public automatic merge requests are not open. Normal workflow write concurrency is still turned off. Static verification
  Clearly recording `projectTestsRun: false` does not mean that project testing, approval or apply has been completed.

P3 current implementation and opening scope:

- `POST /workflows/:id/orchestrate` can be explicitly selected
  `{"executionProfile":"pi_host_isolated_files_v1"}`. The Host switch is off by default; only macOS,
  enforced Tool Broker, actual registered and workspace-enabled Pi adapter, 2-128 all declared as
  The participation steps of `workspace_write` freeze the concurrency upper limit 2, `candidate_only` and `require_success`.
  The API does not accept the caller to specify command, target apply, any path or number of concurrencies; it does not provide automatic merging permissions.
  The Web line with turn workflow already has an explicit candidate-only startup entry; normal push does not implicitly select this profile.
  2-128 is the parsing boundary of the complete graph, not a resource commitment; the single target's 16 registration budget only allows
  Up to 14 writing steps, plus original target and an integration worktree.
- Controlled acceptance can be set when starting the Host with `LING_STACK_CHANNEL_WORKFLOW_ISOLATED_FILES=true` and
  `LING_STACK_HARNESS_TOOL_BROKER_MODE=enforce`;The equivalent configuration is
  `channels.workflowIsolatedFiles: true` and `harness.toolBroker.mode: "enforce"`.
  Workspace settings and templates cannot modify the Host switch; turning on the switch itself does not mean that the acceptance of the platform or the real Provider is completed.
- Core freezes full workflow/channel/step snapshots, safety/scope plans, round and parent locks in a transaction;
  When `planning` is not completed, ordinary orchestrate, manual start, retry and run admission cannot be downgraded to start.
- Each sibling retains independent original attempts, host drains, worktree leases, and persistent slots; a branch ends
  Do not release the entire group parent lock. A normal run, another workflow, or another round cannot share the parent lock write target directory.
- The repository fence under Git common-directory also restricts other checkout, store and daemon processes.
  The first version only supports one canonical target and one canonical Host database; additional registrations are only allowed
  Retained worktree through historical owner, terminal/drain/effect, resource release and physical identity verification,
  Does not restore its execution permissions. Unknown or foreign checkouts are still rejected and all registrations are included in the 16 budget.
  This is not a multi-checkout shared write protocol.
  An initial empty database can be initialized again within a writer transaction; fail closed if corrupted or the old owner is not confirmed.
  Compensation for planning failure only releases this reservation and cannot revoke the ownership already obtained by concurrent requests.
- Retained isolation evidence is projected to the same conversation work-cell through the existing evidence API and displayed separately.
  candidate-only, pending approval, approved but not applied, applied, conflict, cancellation and result pending confirmation; client bounded polling
  Execute permissions are not issued. Turning off the function disables new admissions, but retains observations and closures for rounds that have been accepted.

Current verification entry: `workflow-isolated-parallel-integration.test.mjs` Verification of real Pi SDK/Host 2/3/4
File branch file writing, approval, fan-in, apply and drain; `workflow-multibranch-integration.test.mjs` verifies the real Git/SQLite
merge/conflict/reopen; `workflow-repository-fence.test.mjs` Check for cross-Store/process competition.
These Provider transport controlled integration tests are not equivalent to real Provider or packaged client acceptance.

2026-11-03 Local combination verification: the above four parallel, delivery, multibranch and repository-fence
A total of 35 test files passed. Covers controlled transfer dual branch using real Pi SDK/Host, and real Git/SQLite
and cross-process race; no real provider is running. In addition, the queue of create/capture of the same process and the withdrawal of rights during waiting have been completed.
Healthy successor continues execution with physical lock release regression. Cross-process and legacy owners still fail closed and will not automatically take over.
This result is not a full Core/Daemon, CI, desktop package or cross-platform pass declaration.

The latest full Pi SDK/Host parallel integration file regression has also passed, after an explicit candidate-only round is completed
Turn off the function and restart the Host: the retained evidence can be read, the original sibling will no longer be distributed, and the normal write capability Run can be used in the original
canonical cwd obtains its own fenced `bound_path` lease and Provider/Runner slots, terminal/drain
and then release its resources. The successor uses the tool-free model reply, which verifies ordinary admission and closing, not ordinary file writing;
The target checkout of the whole process remains unchanged, and the remaining candidate is not used.

Web native build artifacts checked with Playwright and controlled HTTP fixtures: rendered separately at 1440x960
candidate-only, pending approval, approved but not applied, applied, conflicting, result pending confirmation and cancellation, all retain two participants
Branch; unapplied results will not be marked as applied after reopening the same session. 390x844 Check cancellation and unknown results,
Participants are expanded and candidate hashes are wrapped, and there is no horizontal overflow in the document/feed/evidence lines. Local screenshots are located at
`output/playwright/concurrency-*.png`;These controlled HTTP snapshots themselves are not real daemon/Provider
End-to-end evidence. The subsequent real daemon browser link is shown below; the packaged access control is not yet complete.

P3 has completed the policy/source-turn deprivation operation through the original Host drain, the old generation re-entry after the new round is started,
Raw stop/coverage/audit verification of terminal generation, and read-only historical retained checkout
Identity verification. Cancellation does not turn physical stop evidence into resultant archives or retry permissions; unconfirmed intents are not replayed.
Pi SDK's schema/gate rejection only works when the Host-only profile is frozen and the real producer never enters
Proved to be undispatched; the actual effect must still have a Core receipt. Active workflow controls are not hidden by existing evidence.

2026-11-03 Local complete regression evidence: Core, Daemon, Web, Contracts, API-client, under frozen input
Complete correlation regression passes for conversation-ui-core, conversation-ui-react, localization and runner-pi;
Daemon follows the independent dependency-security lane exclusion rules of the repository, and the independent file is passed separately.
It does not mean that other packages and scripts in the root directory `check:dependency-security` have also been executed.
Core and Daemon shards that are not affected by the change are reused after verification according to the input digest/preimage, and the remaining shards are re-run;
No new exclusions or deadline relaxations. Daemon build:ci, Web build and Web lint passed.
File-by-file reporting and log summary retain existing conditions and skip: LanceDB native is not configured, Electron fixture is not explicit
Provides, Windows-specific scenarios, originally skipped file fault injection under macOS, and only child-process enabled fixtures.
These skips do not count as verified platform or native capabilities, nor do they constitute full repository or CI passing claims.

`apps/web/e2e/workflow-isolation-live.spec.ts` Go real daemon HTTP/SSE on production web builds,
Two scenarios passed: disconnect/reconnect/reload during dual-branch operation, cancel the immediate deprivation but retain the original Host/slots until the actual
drain, the same database will not run again after restarting; the other one will be written successively by the interface, waiting for candidate verification, and opening
merge approval, actual fast-forward after approval, verify target content, source turn, TerminalReport
and reload. fixture uses real Pi SDK/Host/Git/SQLite, only Provider answers are generated by local controlled transport,
And the internal pre-frozen `apply_to_target` does not mean that the public selected profile is open for automatic merging or real model acceptance.

`workflow-isolation-public.spec.ts` on the same frozen input validates the web explicit selection candidate-only:
The dependency is executed first, and then the two siblings write their respective worktrees concurrently. After complete drain, the only report is published and terminated.
source turns, target remains unchanged. Restarting the same database does not increase Run, and there is no residual draining on the desktop and 390px.
Projection, no horizontal overflow. `workflow-template-live.spec.ts` Verify save, publish, preview and exact pin
No creation will be dispatched, only explicit advancement will enter the original Pi Run, and the success status will be retained after reload. The above four truths
The daemon browser scenarios all pass, with no failures, retries, or skips; not an external real model or packaged acceptance.

After the Host isolation operation actually ends and is moved out of pending, the daemon is persistently appended and published.
`channel_workflow.isolation_settled`,
Reuse existing runs invalidation refresh protocols and approvals. duplicate single-flight does not duplicate notification; nested tasks,
Exception results and notification failures do not forge drain or effect-confirmed. The front end only resumes after the entire batch of protocols is successfully refreshed.
observation-ready; failure to retain reconnection.

P5 graph is filtered and sorted before truncation, node keyboard names contain real state, refresh order does not change bounded node sets
or choose. Shared UI/Web regression and production build browser verified node keyboard focus, accessible name and detail selection
Consistent, as well as narrow screen list fallback and reduced motion. This check does not replace packaged or cross-platform accessibility acceptance.

Incremental acceptance of web conflict fix using production build and `--conflict-recovery --hold-return` real daemon
Fixture: Two original siblings write to the same file, causing a Git text conflict; the first time the window is opened, only query and create
Fix plan does not generate Run. The same database is restarted respectively after the plan ready and subsequent completion, retaining the same lineage,
Old conflicts and respective unique reports do not increase Run. Only when you click Start alone will the successor, its dependencies and siblings be executed.
Use new write approval, Run/Attempt, and quarantine directories; target remains unchanged after candidate validation is complete.
Close reopening and "query recovery results" do not repeat POST. Desktop focus returns to the current repair button, 390px lower button copy
Full line wrapping and no horizontal overflow. This fixture uses a controlled provider and is not equal to external real model acceptance.
Incremental web, shared UI/localization and affected daemon fixture regressions, full web builds and language catalog checks
Bind the current increment separately; do not change the old complete frozen regression to the full acceptance of the new source code.

Real providers, packaged and cross-platform access control are not yet complete; normal workflow write concurrency continues to be closed.

Persistence protocols and client behavior:

- Template creation is atomically written to workflow/steps and canonical user source turn/item, and all failures are rolled back.
  preview/create does not start the model. Explicit push after the P4 browser is created consumes this source from the original Pi Run.
- Public text-conflict recovery Create a new version of generation 1 with exact round/revision and idempotent requests
  workflow/round; the old workflow is permanently retired, and the old journal/conflicts/refs are retained. Only actual drain and no activity
  The parent lock is transferred during effect/resource/approval; if the planning fails, it can be continued according to the original request, and GET/restart does not execute or apply the results.
  The new approval, Run/Attempt, and canonical repair sources are completely separated from the old execution and do not overwrite the old round generation.
  HTTP/API-client and Web repair windows have been accessed. The window is only for a single round with confirmed drain and no unknown effect.
  Candidate-only text conflicts provide entry; retired predecessors can only discover existing successors and cannot recreate them.
  Request to press workspace/channel/thread and daemon epoch fencing, command single-flight, timeout entry
  The result is pending; GET before retrying, and only reuse the original key, requirement, and revision. Plan creation is separated from execution.
- repository reservation overwrites inventory/freeze with sidecar SQLite writer after persistent marker;
  New protocol no-round marker can be restored by exact owner after the original writer exits. COMMIT/re-BEGIN Competitor
  The token must be revalidated; crashes where the core has been committed but the sidecar has not been committed still retain access blocking. Old protocol/unknown
  The owner does not take over automatically, does not delete the path, and does not release the lock according to PID/TTL.
- Each orchestrator completed exit is scheduled to report after candidate completion. true public HTTP,
  Pi SDK/Host/Git/SQLite regression verification report only released, source turn terminated, target unchanged and same as DB restart
  No reassignment. Git asynchronous reading of fixtures is sampled separately from SQLite status, canonical publication and turn
  The state uses the same SQLite snapshot.

The fault testing of each module in P1/P2 is submitted with the implementation, and the basic correctness cannot be left to P3.
P3 is end-to-end combined acceptance and gap closing, and this is not the first time that cancellation, restart, and approval have been considered.

## 3. evaluation trade-offs

The actual mainline files after #614 shall prevail. The old reasoning-summary/evaluation worktree remains read-only,
No overall cherry-pick, no reset, no uncommitted content directly mixed into the new branch.

| Category | Processing |
| --- | --- |
| The main line already has continuation, Attempt fencing, Tool Broker, delegation, budget/recovery, Completion Gate, TerminalReport | Reuse and add concurrent regression, not listed as a major P0 project to be redone from scratch |
| Old base conflicts with mainline, patches or recovery files replaced by mainline | Not migrated; real gaps are relocated according to current implementation |
| Implementation/test candidates unique to the old WIP and related to P1-P3 | Confirm requirements, diffs, owners and tests file by file, rewriting the minimal implementation in the current mainline if necessary |
| General evaluation/grading, summary display, independent runtime optimization | Not used as a concurrent prerequisite for this round; enter its owning plan when necessary |
| Switch, budget, real stop/ACK and packaged gates of dynamic delegation | Keep the original contract; this round will not be globally enabled due to static concurrency completion |

Each adopted candidate should describe the original source, current necessity, and verification of reruns in the corresponding PR.
"Old WIP has code" is not acceptance; failure to adopt does not equate to permission to remove the old work site.

Processing boundaries for the current two candidates:

- The canonical workspace key deduplication of `runtime/store-registry.ts` has been implemented in the current branch and returned;
  Equivalent paths cannot create a second live store of the same repository. Cross database/process is still handled by repository fence,
  Do not treat in-process deduplication as a global lock.
- The uniqueness of the child-action anchor of `canonical-transcript-snapshot.ts`; first verify the same child
  Whether spawn + message causes real projection ambiguity, if necessary, it will be used as a P3 projection repair without forcing the old code to be moved.

The migration number of the old WIP conflicts with the existing purpose of the mainline; you cannot copy the SQL or overwrite the published migration.
Deterministic evaluation and evaluation worker also have mainline implementations and cannot be used because of the old grades/job API
Before migration, universal grading was mistakenly listed as the missing execution base in this round.

## 4. Branching and small PR strategies

The current local implementation is located at `codex/ling-multi-agent-safe-concurrency` and is submitted in batches according to the following responsibility boundaries;
Haven't pushed, created a PR, or merged yet. The following is a follow-up review/delivery split and does not represent the existence of these PRs.

P0 uses the independent `codex/ling-multi-agent-concurrency-plan` branch.
When P1 starts working, update the remote end, confirm that the P0 document can be used as the baseline, and then open the implementation branch from the latest `origin/main`.
If P0 has not yet been merged, use an explicit short stacked PR and do not treat uncommitted files as implicit dependencies.
Each small PR lists the behavior, dependencies, switches, rollbacks, and acceptance evidence; review, CI, and merge are recorded separately.

It is recommended to deliver on the following boundaries; only units that are adjacent and can be independently verified may be combined into a PR.

| PR unit | Main products | Dependencies |
| --- | --- | --- |
| P0 | This design, plan, canonical/index alignment | #614 Merge |
| P1-A | safety types, compile/store/DTO round-trips, conservative defaults | P0 |
| P1-B | Host safety snapshot and tool/executor mandatory constraints | P1-A |
| P1-C | candidate gate, atomic resource/capacity admission, persistent slots handover, default security analysis group | P1-B |
| P2-A | immutable scope plan, fenced execution binding, integration store/journal and migration | P1-C |
| P2-B | step worktree, Runner/operation/file/evidence binding | P2-A |
| P2-C | branch result, deterministic integration, conflict and integration verification | P2-B |
| P2-D | merge approval, clean-target apply, crash reconciliation | P2-C |
| P3 | Joint fault matrix, real client/platform access control, necessary fixes | P2-D |
| P4-A | registry/version pin, compile lookup, import and verification | P3 |
| P4-B | authoring/preview/start entry in existing skill library | P4-A |
| P5 | graph read model, turn graph/list and accessibility | P4-B |

Do not reserve migration numbers in advance, and do not mix version numbers, lock file upgrades, release copywriting, or global tool upgrades.

## 5. P1: Side effects and safety go hand in hand

### code responsibility

| Responsibilities | Current Position / New Direction |
| --- | --- |
| template, graph, compiled metadata and contracts | `packages/core/src/skill-types.ts`, `workflow-graph-types.ts`, `workspace-types.ts`; `packages/contracts/src/workflows.ts` |
| Default mapping, inline custom validation, graph compilation | daemon `features/channels/workflow-templates.ts`, `workflow-graph.ts`; built-in skill pack metadata |
| Host safety producer and effect enforcement | Core `session-permissions.ts`; daemon `features/harness/tool-execution/`, `features/runs/workflow-operation-effect-gate.ts`, `workflow-command-cwd.ts`, `runtime/sandbox/` |
| start authority, entire set of resources and capacity transactions | Core `workflow-step-start-owner.ts`, SQLite `channel-workflow-start-store.ts`, `resource-lease-store.ts`, `runtime-semaphore-store.ts`; reuse the persistent slots/fence of daemon `features/runs/concurrency.ts` without creating a new memory limiter or admission bypass |
| candidate gate, active branch and waiting reason | daemon `features/channels/smart-scheduler.ts`, `orchestrator.ts` |
| API projection and client | `packages/api-client/src/endpoints/channels.ts`; contracts and client round trip testing |
| Read-only status and diagnosis display | `apps/web/src/lib/conversation-work-cell.ts`, existing workflow evidence / progress projection; public view model follows `packages/conversation-ui-core` |

### acceptance

- Built-in, inline custom, graph, SQLite reopen, and API are consistent with the safety metadata of Run snapshot.
- Unknown old metadata serialization; explicit illegal new declaration rejected; models/templates cannot disguise actual write capabilities as read-only.
- scheduler, skill merging, MCP inventory, Run admission, write-lock and actual executor reading
  For the same effective capability authority, you cannot just trust the narrower original `requiredTools`.
- Two real restricted analysis branches can run simultaneously; QA can only join if the artifact-only executor is admitted.
- Writing files, arbitrary shells, external plug-ins/CUA, network writing, cross-directory and `.git` bypasses are all rejected by the Host.
- When ticking at the same time, making repeated requests, or competing for the same resource/capacity across workflows, there will be no duplicate starts, half-group locks, or overage.
- P1-C verifies that preparing reserves atomic/idempotent handovers to real Attempt persistent slots; normal preparation,
  Failure, dispatch unknown, crash during handover and reopen will not be double counted, and there will be no capacity window.
  Do not nest SQLite transactions and do not release the new owner's slots/leases.
- pre-approval first binds immutable scope/policy plan, and then creates Task/start owner/Run/Attempt;
  Normal preparing -> linked does not change the semantic basis of approval, and the old generation cannot obtain new permissions through the original approval.
- An independent security branch pending approval does not block; global decisions, dependent post-gates and deprivation are blocked correctly.
- `workspace_write`, `external_mutation`, `release` are serial by default, and normal approval cannot be bypassed by the off switch.
- serial `autoplan-lite`, typed operation authority, and existing start owner tests do not fall back.

Prioritize reuse of existing `channel-workflow-metadata-store.test.mjs`,
`workflow-step-start-ownership.test.mjs`, `workflow-pre-gate-admission.test.mjs`,
`workflow-start-lifecycle.test.mjs`, `workflow-operation-effect-gate.test.mjs` and
Relevant fixtures of `channel-workspace.test.mjs`; larger new matrices are separated into files and do not continue unbounded expansion for large tests.

Open access control: After all P1-A to P1-C pass, safe-read parallelism is only enabled on supported executors.
Platforms without a true artifact-only implementation keep QA serial/blocked and do not report schema completions as QA concurrent completions.

## 6. P2: Isolated Worktree Merge

### code responsibility

| Responsibilities | Position |
| --- | --- |
| Scope plan, execution binding, round/merge packet types and API DTO | Core/Contracts adds a new dedicated module, and the approval semantic plan is separated from the post-runtime lineage; the existing workflow type barrel is only transferred out |
| binding/round/journal transactions and CAS | Core SQLite adds dedicated store/migration; does not stuff Git I/O into SQLite store |
| no-clobber worktree with protected Git actor | Narrow reuse/dedicated step-worktree module for daemon `features/workspaces/managed-worktrees.ts` |
| isolated run admission and execution paths | existing start, workflow command/effect gate, file mutation, context and evidence paths |
| branch capture/integration/recovery | daemon `features/channels/` adds dedicated coordinator, packet, and reconciler modules |
| approval/action and completion | existing approval store, execution actions, workflow completion gate, TerminalReport |
| Branch, conflict, candidate/applied list | Original conversation work-cell, workflow progress/evidence; no graph |
| owned worktree cleanup and resource budget | worktree coordinator/journal; reuse clean-only cleanup, supplement retained reason and recoverable ref |

### Acceptance in batches

P2-A verifies fresh migration, true old schema upgrade, reopen, broken constraint rejection and transaction rollback;
The same round/generation and scope plan are immutable, and the old owner cannot advance the new generation.
Plan approval, creation/association of runtime identity and dispatch fence after approval and consumption are verified separately; normal linking
Without self-invalidation, directory/tools/scope drift cannot borrow old approvals by filling in new bindings.

P2-B creates two step worktrees using real temporary Git repositories to prove that they run cwd and file/command respectively.
operation, sandbox and evidence owner are consistent; user checkout, shared Git metadata and sibling
worktree is not writable by Runner. Branches with duplicate names will not be overwritten, and dirty/non-Git/missing permissions will not share directory fallback.

P2-C verifies different paths, same files can be merged cleanly, text conflicts, semantic check failures, optional exclusions, new files,
Delete /mode, illegal paths/special files and over-limit patches. Host captures complete authorization results; revalidates after integration,
Conflicts are not automatically resolved, and input and result artifacts are retained on failure.

P2-D verification and approval fingerprint, rejection/timeout/revocation, HEAD drift, dirty/index/untracked, target switching,
External Git operations, repeated apply, cancel/apply race conditions, and crash windows per intent/receipt.
The real goal is only no-force fast-forward, no push, no swallowing of user WIP, no automatic reset and rollback.
At the same time, verify resource budget, clean retry and retention: active/unknown/dirty/conflicted does not delete, clean terminal
The directory is only reclaimed after the artifact/ref is recoverable and the owner has stopped; no temporary worktree without an owner is left behind.

Open access control: P2 can be verified in the isolation fixture/explicit test workflow, but it will not be sent to the normal workflow until P3 is completed.
Write concurrency is enabled by default. Completion of any part of P2 does not unlock external/release concurrency.

## 7. P3: Joint Reliability and Real Experiment Acceptance

The matrix covers SQLite, real Git/files, Host execution and client presentation at the same time. Controllable fake Provider for
Deterministic timing; verification of the real Provider/Runner provides additional evidence, and does not pretend to run the fixture as a real model.

| Scenario | Result that must be proven |
| --- | --- |
| Repeated/simultaneous orchestrate, response lost | The same start owner only generates a real dispatch once; resources and capacity are not repeatedly occupied |
| preparing/linked/start ACK interrupt or daemon restart | reconcile original lineage; no stop/continuation evidence does not rerun the model or tool |
| preparing capacity -> Attempt slots handover, failure and reopening | Atomic transfer of the same persistent capacity count; no duplicate slots, empty windows, nested transactions or unauthorized releases |
| Late old Attempt, old callback, or old integration generation | Do not advance current state, consume approval, or release successor locks |
| Insufficient resources, parent/child directory aliases, or different checkouts of one repository | Resolve to queued/blocked; coarse conflicts cannot be bypassed with path strings |
| Workflow cancellation, single-branch failure, or sibling cancellation | Block new admission; stop every real branch and required/optional subtree or mark it explicitly unknown |
| Provider/Runner crash, disconnect, deadline, or unknown usage | Do not fake no-dispatch, success, refund, or quiescence |
| pre/post/merge approval waiting, rejection, expiration, withdrawal | Independent branches can continue; dependencies and merges will not be stolen; old approval will not authorize new candidates |
| The same source turn starts again after multiple rounds of approval and blocked | Fixed the same `now` and executes four rounds each; each round of effective conversion retains independent events, and repeats sync in the same state without adding events |
| Worktree creation, branch capture, Git merge, or apply crash window | Intent/receipt can be reopened for verification; repeated recovery does not repeat the physical effect |
| Merge text/semantic conflict or target HEAD/dirty drift | Retain the candidate and live state; never forcibly overwrite the user's checkout |
| Required/optional, all-terminal/any-succeeded, or missing/bad packet | Scheduling conditions do not replace completion coverage; `TerminalReport` remains accurate |
| SSE reconnection, client reload, background recovery | The same work-cell status converges; canceled and the result needs to be confirmed are clearly distinguished |
| Function shutdown, migration and reopening, old data/reader | Stop new admission but retain observation/closing, without losing history, without destroying the old serial process |
| The number of worktrees/disk budget is exhausted, restarting during cleanup | New creation is restricted, unknown/dirty sites are retained, the ref and cleanup receipt can be restored without losing |

### Platform and user flow

- First run real restricted read-only analysis, artifact-only QA, two code branches, integration checks,
  merge approval and apply; record actual source revisions, capability combinations, and unverified items.
- Desktop Web/native client go through the following steps respectively: run list, approval, conflict, cancellation, daemon restart,
  SSE reconnection and final report. Build pass is not client acceptance.
- The sandbox, Git/path behavior of macOS/Windows and the packaged client are verified separately; those that are not supported or accepted
  The executor/platform combination remains closed, and does not depend on a platform by declaring that all platforms are available.
- Minimum publishable scope can be limited to selected workflow + executor/platform passed; each limit
  It must be reflected in the Host gate and user status, and cannot be just a document comment.

Completion conditions: The complete matrix and target combination have been passed, and necessary repairs have been reviewed/CI/merged before selected write concurrency is enabled.
Whether dynamic delegation is enabled or not is still determined by its independent budget/ACK/stop/fan-in gate.

## 8. P4: Template Registry and Authoring UI

First add the explicit workflow-template contract and version/pin of the registry, and then open the interface.
Reuse `skill-registry-store.ts`, `effective-skill-registry.ts`, daemon skill registry and
workflow compiler; Web uses the existing skill library responsibility boundaries and does not create a new workflow homepage.

Acceptance: unique id/version/digest, source/owner/review, save/import/archive, compile preview,
missing/cycle/invalid capability error, permission revocation, template update does not change the compiled workflow,
retry retains pins and is compatible with old inline custom. Saving the template will not start execution, auto-start defaults to false.
New templates cannot bypass P1/P2 by calling themselves readonly, changing resourceKeys, or selecting unrestricted runners.

The UI covers drafts, verification errors, unsaved, conflicting versions, insufficient permissions and archive status, and the real browser runs completely
Save -> Preview -> User confirms startup -> Observe the results. The execution capability that fails P3 will not be enabled due to the appearance of the template UI.

Current implementation: `workflow-template-registry.ts` provides bounded pure JSON/DAG/safety validation; Core-specific
Registry stores and migrations store immutable versions, CAS revisions, review status, and historical pins.
daemon `/workflow-templates`, version reading, review and preview routing reuse the local workspace trust
gate; version source and visibility are owned by the server. Compilation freeze objective, prompt, policy/gates, dependencies,
Participant, skill actual source, Provider and effective Runner; access and actual effect, then check and remove authority, Runner
Cannot fallback silently. preview does not create workflow/Task/Run/approval; create request to save atomically
workflow/steps and canonical user source turn/item, do not create execution queues or auto-orchestrate.
Web Edit, import and export, handle dirty/CAS conflicts, and publish within the existing Skill Library
And preview, only the preview of the current clean published exact pin is allowed to be created explicitly.

## 9. P5: Workflow Graph

Create a shared read model from existing workflow evidence/progress, and then put the graph into the same turn
Expand area. List and graph share node identities, status, permissions, approvals and selections, and do not each have a set of execution facts.
Use the existing `@xyflow/react` in the repository and do not introduce the gallery for the same read-only view; state model shared across clients
Still owned by `packages/conversation-ui-core`, the web does not replicate the second set of semantics.

Acceptance: real branch/join, missing dependencies, running/blocking/cancellation/unknown results, dynamic overlay, reload/SSE
Convergence, long titles, bounded layout for large images, keyboard/screen readers, narrow screens and reduced motion.
graph cannot create nodes or perform effects; list fallback is always available. Visual acceptance using actual browser and screenshots,
Cannot pass based on component snapshot or build alone.

Current implementation: `packages/conversation-ui-core/src/workflow-graph-*` Projection accepted step and true
Dependencies, branch/join, approval and bounded dynamic overlay; missing dependencies, cycle, duplicate or observe disconnection display
unknown, instead of forging success. Web reuses existing protocol operations with the turn expansion area, and graph/list shares step id
and selection; Graph rows are collapsed by default, nodes only display names and statuses, and selections are only highlighted and do not display details. retained on successful completion
At most, there is a concise final integration status, and observation and normal completion reports are not repeatedly displayed; failures are taken over by the original session results.
Approval reuses the original window, and the session workflow line continues to retain the necessary advancement, cancellation, retry, approval, and conflict repair actions.
`@xyflow/react` Load on demand, narrow screen Graph
and list can be accessed. After disconnection, control-plane baseline needs to be completed.
Restore current state. graph is read-only and no new execution API is added.

## 10. Verification orders and evidence classification

Documentation check:

```bash
node scripts/check-markdown-links.mjs
git diff --check
```

The implementation phase is carried out according to the real impact area. The repository requires Node `>=22.22.1` with its declared pnpm;
The following are currently available commands, which do not mean they have been run this time:

```bash
corepack pnpm --filter @ling-stack/contracts test
corepack pnpm --filter @ling-stack/core test
corepack pnpm --filter @ling-stack/daemon build
corepack pnpm --filter @ling-stack/daemon exec node --test --test-concurrency=1 test/workflow-start-lifecycle.test.mjs test/workflow-operation-effect-gate.test.mjs
corepack pnpm --filter @ling-stack/web test
corepack pnpm --filter @ling-stack/web build
node --test --test-concurrency=1 packages/daemon/test/workflow-conflict-recovery.test.mjs packages/daemon/test/workflow-conflict-recovery-live-fixture.test.mjs packages/daemon/test/workflow-isolation-terminal-report.test.mjs
node packages/localization/scripts/check-catalogs.mjs
LING_PLAYWRIGHT_PORT=4190 LING_PLAYWRIGHT_PREVIEW=1 corepack pnpm --filter @ling-stack/web exec playwright test e2e/workflow-isolation-live.spec.ts e2e/workflow-isolation-public.spec.ts e2e/workflow-template-live.spec.ts --workers=1
corepack pnpm check:docs
```

First run the new unit and related targeted tests, and then expand to package suites/typecheck according to the blast radius;
Core/Daemon cross-module access, permissions and migration changes require complete related package suites, UI plus real browser.
Update the orientation command after the new test file is included in the script, and do not reference non-existent tests as acceptance evidence.
Logging static checks, unit/fixture, real Git/Host, real Provider, client and packaged evidence classes,
The number of tests that are easily expired is not fixed, and CI green is not treated as a real external execution.

## 11. Open, rollback and delivery discipline

| Ability | Activation conditions | Fallback |
| --- | --- | --- |
| safe-read parallel | P1 full path enforcement and atomic admission pass | prohibit new concurrency, maintain serial normal permissions and existing endings |
| isolated-write parallel | target combination of P2 + P3 passes | disable new writing round, retain active tasks/evidence and confirm stop |
| custom registry/authoring | P4 compilation, permissions, version and browser acceptance passed | Stop new compile, old workflow still reads frozen pins |
| graph | P5 Same as read model and accessibility pass | roll back the existing list without changing the execution |

shadow only generates scheduling decisions and diagnostics, and does not start additional Run/model/tool/Git effects.
The new safety fail-closed cannot be revoked by turning off the feature flag; it is about capability expansion, not the safety door.
Rollback does not delete tables, artifacts, old worktrees or unconfirmed effects, and does not automatically downgrade to incompatible old binaries.

Delivery instructions for each stage: code completion, test scope, unverified combinations, PR/CI, whether to merge, and whether to open.
No more confusing feature WIP with merged PR. Submission only contains current responsible documents; unfinished on-site reservations will be made clear
branch/owner, do not accumulate an unreviewable dirty worktree across several large stages.

Local submission is responsible for P3 reliability, P4 registry/API, P4 UI, P5 projection/UI, conflict fixing and acceptance
Boundary split, no push, no PR created, or merge. Complete correlation regression under fixed input and subsequent incremental acceptance respectively
Record, Daemon independent dependency-security lane has passed; subsequent delivery access control still includes the target real
Provider/Runner, packaged/platform acceptance and review/CI/merge. A local runnable cannot be implemented or controlled
The Provider acceptance report can be released as a whole, and normal write concurrency remains closed before each access control is passed.

### Current release gates for complete targets

| Access Control | Current Evidence | Status | Closing Conditions |
| --- | --- | --- | --- |
| Code and protocol | P1-P5, B1-B5 have been connected to the unified Run/WorkUnit/Attempt, Host capacity, approval, recovery and same-session Graph; Core/Daemon/Web/Graph/template/conflict regression passed | Completed locally | review, CI and merge still need to be executed remotely |
| Real Provider | A local real Provider smoke has passed provider check, real Run, persistent events/token usage and daemon restart readback; the daemon/Web link of the controlled loopback Provider has other evidence | Partially completed | The selected release provider combination has passed repeatedly in the target environment, and the desensitization report is retained |
| Desktop | `@ling-stack/desktop` type check, selected release tests, development build passed; `v0.2.3` candidate version contract passed | Partially completed | The independent Office/codesign review snapshot of the current SHA is updated and passed, genuine platform GStack selection is provided, and the packaged archive check is completed |
| Cross-platform | The current host only verifies macOS arm64; there is no native evidence for the Windows/Linux installation package, provider, host and recovery link | Not completed | Complete platform acceptance on the corresponding native runner and upload the evidence |
| Delivery | The current branch is only submitted locally, and has not yet been pushed, opened a PR, run remote CI or merge | Not completed | Passed the review, CI is fully green, and the remote main is verified after the merge |

Before these gates are closed, the public entrance will continue to remain candidate-only, and ordinary workspace write concurrency will continue to be closed;
Completion of code implementation does not equal completion of release.

## 12. Concurrency budget and expansion

Goal: Promote the first version of fixed gear into configurable, controlled, and recoverable concurrent access without adding another set of Agents
runtime. The contract is found in [Detailed Design Sections 5.6-5.10](../ling-multi-agent-safe-concurrency-detailed-design.md#56-scope-and-configuration-of-concurrency-budget).
The real Provider, packaged and platform access control of P3 continue to be retained; completing the configuration does not mean that these access control are passed.

### Delivery order and status

| Unit | Status | Deliverables | Dependencies |
| --- | --- | --- | --- |
| B0 | Completed documentation review | Scope, configuration, counting, freeze/change, queuing, scaling and session boundaries | Current P1-P5 local implementation |
| B1 | Implemented and passed directed regression | Explicitly enabled state of trusted `DaemonConfig.concurrency`, strict parsing, immutable policy, and default off | B0 |
| B2 | B2.1-B2.4 wired and passed Core/Daemon directed regression | Total amount, classification and Provider/Runner unified persistent admission of single workspace common Run/workflow/delegation; first Pi queue consumption | B1 |
| B3 | B3.1-B3.4 has been wired and passed Core/Daemon directed regression; the joint acceptance of the complete real execution chain is not completed | Host persistent total capacity across workspaces, resumable handover and cross-process competition | B2 |
| B4 | Joint acceptance of 2/3/4 levels of controlled Pi SDK/Host passed; real Provider, packaged, cross-platform and release access control to be completed | Verify 2-4 isolation write levels according to the target combination, freeze the actual quota, and maintain independent merge approval | B2, B3 and P3 target combination access control |
| B5 | Implemented and passed type/build regression | Existing execution engine set up read-only readback trusted Host concurrency policy; text stream, composer and folded graph do not expand | B2; declare dependencies across workspaces B3 |

B1 is a configuration contract, and it cannot be claimed that the restriction has taken effect before access. Default total capacity 4, read-only 4, write 2,
Provider/Runner each 4. Isolation sibling 2 is a candidate running policy; its resolution range is not the scope of acceptance.
`concurrency.enabled` Default is false, just fill in the numbers and do not enable the new budget. After trusted Host is explicitly set to true,
Normal Run, workflow and delegation use the same persistence policy; first queue consumption, fairness and recovery passed
Core/Daemon directed return, but still not promoted by default. The disabled state is still retained for revision and is not released by the shutdown policy.
Original execution resource.
The public isolation entrance is fixed at 2 by default; after the trusted host explicitly enables the unified concurrency policy, the new isolation round can use the configured
2-4 gears. When it is not enabled, it will not be released by filling in numbers, and frozen rounds will not be automatically upgraded or downgraded with configuration changes.

### B2 implementation unit

| Unit | Status | Implementation content | Completion conditions |
| --- | --- | --- | --- |
| B2.1 | Implemented and passed directed regression | Core `acquireRuntimeSemaphoreSlots` shares the entrance with ordinary Run | The same transaction group acquires Provider/Runner/Channel; there is no half-group history and no false acquired events when full, and repeated access does not destroy the original owner |
| B2.2 | Implemented and passed directed regression | workspace persistence strategy and unified counting | Ordinary Run, workflow preparing/transfer, approval resume, continuation read the same capacity authority; the current quota is independent of the frozen plan |
| B2.3 | Implemented and passed directed regression | dynamic delegation reservation and spawn access control | Atomic check of parent/ancestor occupancy and remaining capacity before creating a waitable child; insufficient capacity that is determined to be undistributed cannot be mistakenly marked as unknown dispatch |
| B2.4 | Wired and passed Core/Daemon directed regression | Recovery, configuration changes and first Pi queuing | Legacy owner, unknown, cancellation, cross-Store/process, derating and fairness matrix have directed evidence; real Provider/packaged/cross-platform gatekeeping still needs to be completed |

`wait_agent` Currently only observes the child; does not release the Provider/Runner slots of the parent Run. child's budget reservation,
Attempt claim, execution slot admission and SDK ACK are different stages. B2.3 This distinction must be retained: when capacity is insufficient
You cannot claim first and leave unknown dispatches that cannot be reissued, nor can you release parent resources that still have effect responsibilities to free up slots.

### B2.4 Implementation and Acceptance

1. Freeze input of the first queue: save the original Run, WorkUnit, created Attempt, Provider/Runner input and
   Effective policy; check task/channel/participant current authority, do not use successor continuation
   Create entry. The original teammate's active/visible check is independent of skill/memory, and is finally admitted in Core
   Executed before both transaction and SDK; no exemption due to frozen input retention. migration 217 preserves precise queue identity;
   Old queued Run does not backfill permissions.
2. Persistent claims and dispatch gates: precise fence, CAS revision, stable enqueuing order, wait reasons, and one-shots
   Dispatch boundary; after claim takes over, the old owner shall not release the resources of the receiver, and unknown dispatch shall not be redistributed due to TTL.
3. Workspace arbitration and lifecycle: cross-channel/workflow rotation, intra-group FIFO, conflict skipping and preventing new requests
   Continuous queue insertion; Store initialization, queue entry, actual release of resources, and approval ready wake-up, with cycle ticks.
4. Cold start and joint acceptance: Core and Supervisor recovery retain accurate first queue custody; duplicate tick,
   Cancel/actual drain, derate, old owner, cross-Store/process and fairness will be considered enabled by default.

Controlled process acceptance has covered dispatch gate submission and SDK ACK unknown boundary: after independent SQLite connection verification
Forcefully terminate the execution of the child process, re-establish the Registry, Supervisor, first queue and continuation recovery
coordinator. The original fence, queue facts and resources are retained after normal time and claim/resource TTL expiration;
Without reassignment or establishing a successor, the two rounds of actual admissions for the independent group will still be queued due to the original occupancy. This is not a complete daemon
Server startup or real Provider acceptance does not cover the cross-workspace Host pool that has not yet been connected.

The basic admission of the first queue only covers ordinary first Pi, explicit tools array, preset or anonymous inline without secret;
workflow/delegation/continuation/native/automation are connected to the same coordinator by their owning contracts
With the host authority, public queue requests are not treated as recovery credentials for these paths. Production daemon registration and startup coordinator,
Enqueue/resource actual release wake-up, cycle tick, shutdown first stops preparation and then waits for complete execution. Each Store has at least
4 preparing bits are reserved, and the total trusted capacity increases with configuration when the total trusted capacity is larger; they are returned after `onRunReady`, not
Execution concurrency limit.
The occupancy is counted according to each independent preparation, and the multiple generations of claims of the same Run occupy the occupancy respectively; the old ready/finally
You can only return your own place. Returning the ready bit does not end the shutdown/drain trace of the corresponding execution prematurely.

### B3 implementation unit

| Unit | Status | Deliverables & Access |
| --- | --- | --- |
| B3.1 | Implemented and passed Core/Daemon directed regression | User global SQLite independent schema, policy CAS, precise persistent reservation, no TTL recycling and cross-process last-bit contention; daemon composition holds unique Host authority |
| B3.2 | Wired and directed regression through Core/Daemon | workspace intent/receipt/dispatch gate/release outbox; cross-library handover does not hold two write transactions at the same time |
| B3.3 | Wired and passed Core/Daemon directed regression | workflow preparing/transfer, delegation spawn/claim/successor, approval/continuation, native/automation capacity seam with legacy owner |
| B3.4 | Wired and passed Core/Daemon directed regression; joint acceptance of the complete real execution chain is not completed | Host policy conflicts and changes, real multi-workspace competition, cold start, cancellation, unknown, release recovery and fairness |

B3 must establish the Host total pool in the global database with the same user storage root, and do not add the workspace database or memory pool
Pretending to be a complete machine is restricted. The handover sequence is workspace durable intent, Host reserve, workspace receipt,
One-time dispatch gate; does not hold two database write transactions at the same time. unknown retains the quota and releases the dependency on the original fence
Stop/effect evidence and persistent outbox. Different `LING_STACK_HOME` do not automatically belong to the same shared budget domain.

For the first time, Pi's `dispatchRuntimeQueuedRun` has been consumed by the Host dispatch gate and is no longer only composed of independent fixtures.
Manual consumption. When trusted `DaemonConfig.concurrency` is enabled, daemon composition will be in canonical
User stored `global.sqlite` installs Host policy, queue claim will execute Host reserve/receipt,
Then it is consumed by the atomic dispatch gate; if there is already a Host intent, it will be rejected if the reference is omitted. Entire set of resources, Task/WorkUnit
Claim and two dispatch gate atomic commits. workflow, delegation, approval/continuation of workspace
The equal-capacity seam has Core/Daemon directional regression; the native dispatcher is now based on the native profile or workflow
Start owner selects the corresponding Host reservation, manual resume and intervention continuation are reused and bound.
engine/profile, automation can be run for the first time when the Host is full, durable queue, scheduler actor,
The heartbeat execution binding and terminal state are retained by the owning contract. legacy owner, true
Provider, packaged and cross-platform joint acceptance have not been completed, and it cannot be claimed that the release gate has been reached as a whole.

Core constructs a private binding that connects the trusted composition's workspace journal accessor to the public Store
separation. Methods to revoke accessor, facade and extraction upon construction failure or shutdown; each real workspace and
The queue shares the journal and does not expose the transaction dispatch consumer to the composition. This boundary is only available for production
Narrow interface required for wiring, no self-installation of Host policy or start of reserve/SDK/drain life cycle.

### Current verification record

2026-11-03, before activation increment: Core and Daemon `build:ci` passed; configuration, atomic admission,
Capacity and life cycle completed 113 Core, 247 Core and 278 Daemon directed regressions respectively.
The additional policy, delegation capacity and related migration matrix 417 items passed. The above is an independent test set,
There is overlap and does not add up as a unique test quantity; not a full checker, a real provider or a packaged check.

2026-11-04: The joint directional regression of Core 245 items and Daemon 210 items passed, covering activation, delegation,
General/continuation/approval, workflow admission and recovery. First queue behavior 53 items,
Coordinator life cycle 13 items, integration of real Pi SDK and local controlled transmission 3 items passed; the latter verifies the original
Attempt 1 execution, freeze request, resource release wake-up, Store reopening and cancellation do not enter the SDK. authority revocation and
The takeover boundary is still being accepted incrementally. The above sets overlap and do not add up to the number of unique tests; they do not represent the external real Provider,
Full repository checker, packaged or release acceptance. B3.3/B3.4 has Core/Daemon directed regression evidence; B4 is complete
The joint acceptance and release access control of the target combination is still not completed. B5 has access to read-only Host policy readback of the execution engine settings page; it does not provide
The workspace HTTP write port does not change the default closed state.

2026-11-04, B3.2 Core dispatch gate wiring: Pi's Host/queue joint access passed 33 items for the first time,
Included in the 417-item joint directed regression of host store, identity, journal/bridge, migration, and queue.
Daemon coordinator, supervisor, and controlled Pi SDK queue integration joint regression 41 passes.
Both Core and Daemon's `build:ci` and `typecheck:ci` passed; the new TypeScript test was included in strict inspection.
Verification covers atomic commits across both gates and the entire set of local resources, rejection of missing or forged credentials, cross-process contention,
Rollback on failure, store reopening, unknown retention and release after original execution drain. Host that produces the daemon
Reserve/SDK pre-review/drain has been connected to the first ordinary Pi queue; the complete real joint acceptance of other execution chains has not yet been completed.
Does not represent actual external provider, full repository checker, packaged, platform or release acceptance.

2026-11-04, the first queue authority and preparation boundary: Core queue/Host queue 89 items passed;
Daemon coordinator, Supervisor and controlled Pi SDK queue integration 48 passes. No skill/memory
When teammate is paused, disabled or hidden after queuing, Core does not consume gates or obtain resources.
The daemon does not enter the SDK, and independent groups can continue execution. The coordinator covers multiple generations of claims of the same Run, each generation's placeholder,
Old ready/finally callbacks and full execution drain. `build:ci`, `typecheck:ci` of Core and Daemon
Both passed, the final Daemon build and strict checking included both fixes above; the test sets overlapped and did not add up to the count.
preflight internal await takeover, dispatched ACK unknown full cold start, and channel/Runner/
Credential revocation has not been covered in this round, and subsequent increments are as follows; B2.4 will not be closed or the total host pool will be opened based on this.

2026-11-04, constructing private binding and first queue incremental acceptance: 13 items passed in the binding life cycle; Host store,
Identity, journal/bridge, migration, and queue joint directed regression 420 items passed; constructor cleans up existing
delegation/Office bridge compatibility regression with SQLite fixture 69 passes. Daemon coordinator,
Supervisor integrates with controlled Pi SDK 56 passes, including claim takeover during sandbox preflight await,
As well as queued channel, runner, credentials, policy, repository and teammate authority changes.
Core and Daemon's `build:ci` and `typecheck:ci` pass. Scripted credential status is not equal to real system
Keychain certification acceptance; test sets overlap and are not counted together. The host pool currently only protects the first ordinary Pi queue.

2 passes of real child process termination and cold recovery for first time queue, covering normal time and super TTL. Each round of the independent group
Claim/revision, persistent defer and exact 409 busy response are checked separately; this response is not a Run execution failure.
The gate, fence, frozen input, events and resources of the original unknown execution remain unchanged, queue and continuation discovery
The original execution is not replayed. The final daemon strictly checks the TypeScript use case and helper included.

Graph animation acceptance: 48 passed the shared read model, session rendering and presentation directed tests;
Web strict type checking and lint pass, i18n check exits successfully but reports skill-source copy missing Chinese key.
Real browser verifies desktop dual branch signal movement, completion/waiting/failure/disconnection stillness, reduced motion, 390px
Vertical layout, fully visible nodes and long titles do not cause the page to overflow horizontally. This page uses a controlled state fixture,
Does not represent true external provider, multi-workspace or packaged acceptance.

2026-11-07, Concurrency budget and Host recovery increment: Core workflow migration 310/310 passed; Core concurrency,
Host, queue, continuation and workflow admission directed regression 907/907 passed; Daemon composition,
Supervisor, queue, delegation, approval and continuation directed regression 193/193 passed. Override configuration activation,
Cross-Store/process contention, recovery, unknown dispatch, cancellation, derating, fairness, Host intent/receipt/
dispatch gate/release outbox and old schema compatible. The above is a directional regression set, which is not equal to full position checker,
Real provider, packaged, cross-platform or complete federated acceptance of all execution chains.

After concurrent gear wiring on the same day, Core `workflow-isolation-selection` 61/61, Daemon
`workflow-isolation-planning` 26/26 passed; covering the default second level and the third/fourth level planning of trusted host configuration,
Freezing and border denial.

2026-11-08, joint acceptance of controlled Host position: `workflow-isolated-parallel-integration.test.mjs`
Press 2, 3, and 4 sibling on the macOS real Pi SDK/Host link to pass respectively. Each file is checked independently
Run/Attempt, worktree/bound-path, Provider/Runner and workflow slots, file write approval,
Parent fence, fixed merge order, candidate-only target unchanged, single merge approval, actual apply,
terminal/drain and resource release; normal writer rejection and Host policy close boundaries are also preserved. This evidence only covers
Locally controlled Provider transport, not equivalent to external real Provider, packaged, cross-platform or review/CI/merge
Release gate passed.

2026-11-10, local closure return: Core `test:ci`, a total of 6610 items passed and 0 items failed; affected Core
Concurrency/Host/queue/isolation/template directed collection 270 items passed, Daemon concurrency strategy, Host composition, queue,
Approval recovery, Graph and isolated workflow directed collection 275 items passed. Web all unit regression 1323 items,
Conversation UI Core 207 items, Contracts 151 items, API client 137 items, and Localization 24 items passed.
Core, Daemon, Web type checking passes, Core/Daemon builds, Web production builds, Web lint, i18n and Markdown
The link check passes, and `git diff --check` has no output; then the roots `pnpm typecheck` and `pnpm build` also pass,
Where Desktop is the development bundle. The full version of Daemon `test:ci` was started but contains a large number of
Aborting a full position boundary test unrelated to the target will not be counted as a pass. The above local evidence does not replace the real external Provider, packaged,
Cross-platform or review/CI/merge acceptance.

On the same day, B3.3 execution chain increment: Daemon `build` and test type check passed; `runtime-run-queue` coordinator,
Queue integration/recovery, native workflow Host capacity and automation heartbeat related regressions passed.
Added TypeScript daemon fixture with real daemon composition, unique installation-global Host SQLite,
Host maximum concurrency 1 and controlled Pi SDK transport verify two different automations: the first one holds Host reservation
When the second one remains durable `queued`, it does not enter the runner; after the first terminal/drain, the second one is awakened and uses the original
Run/Attempt is completed, the WorkUnit actor is `scheduler`, and the started/completed status of AutomationRun is different from the actual
Execute consistently. This evidence does not cover external provider, packaged, cross-platform, or full native/automation fault matrices.

Same-day Host continuation seam increment: Core affected Host, approval, workflow admission, native
Continuation, migration and queue collection 267 items passed; Daemon capacity, queue, approval recovery, native
workflow, automation, continuation and user-input collection 170 passes. Approval recovery of native profile,
user-input Store reopen and workflow-start now reuse matching native Provider/Runner capacity,
The workflow step will not create two kinds of Host intent: ordinary `attempt` and `workflow_start` at the same time; nested authority
Reads maintain the same snapshot within an existing SQLite writer transaction. Daemon typecheck/build, Markdown link
check and `git diff --check` pass. This incremental result updates the current verification status of the affected code; previously full regression numbers
Not automatically expanded for this increment, real provider, packaged, cross-platform, and review/CI/merge release gates are still not complete.

Desktop access control review on the same day: `typecheck:ci` of `@ling-stack/desktop`, development build, 16
The release evidence schema and 55 language pack parity checks passed. `package:mac` is used before generating archive
Office native source/toolchain admission denied; currently observed natively is CommandLineTools
`macosx27.0`/clang with local Node headers, cannot match commits for Xcode 26.6, `macosx26.5` and exact
review hash. The prerequisites inspection for `fef3129d` and `v0.2.3` is also explicitly blocked
reviewed native source/toolchain, restricted runtime review and genuine platform GStack
selection. Therefore, this round does not regard the old archive as packaged evidence of the current submission, nor does it relax any review
or signature access control.

Desktop prerequisite for the current working tree `8253da8f13653529ac759b3bc171cebe808668bd` on the same day
inspection re-execute and save `.codex-artifacts/desktop-release/prerequisites.json`: disk capacity, DMG
inventory, native toolchain and restricted runtime observation passed; Office/codesign review
Snapshots are still rejected because the current source code does not match the toolchain, restricted runtime review does not match the actual Electron host,
And the genuine platform GStack selection is missing. This check only generates observation evidence, does not generate installation packages, and grants native
approval or change release status; therefore the current SHA is still not gated into packaged archive, cross-platform, or official delivery.

Directed regression of production entrance on the same day: Daemon related Host/queue, native/automation, approval/continuation,
isolated workflow planning/execution/2-4 stalls, conflict recovery, candidate/apply, cleanup, Graph and
A total of 300 items in the Experience review collection passed, 0 failed, and 0 skipped. This collection verifies code closure and controlled Git/
SQLite/Pi/Host lifecycle; it does not change the real Provider composition, packaged, Windows/Linux and remote
Gating status of review/CI/merge.

Final directed rerun of the current working tree on the same day (`e91fe606`, based on `origin/main@841dab4d`): Core capacity, queue,
Recovery, Cancel, Retry, Quarantine, Result Archiving, Migration and Template Collection 1663/1663 Passed, Daemon Host/queue,
Recovery, isolation Git, candidate/apply, Graph, templates, and Experience review collections 916/916 Passed; both
Both are 0 fail and 0 skipped. Web sessions, Graph, isolation workflow, conflict recovery, templates and experience portal collections
299/299 passed, `conversation-ui-core` 108/108, `conversation-ui-react` 23/23 passed.
Web typecheck, test/e2e typecheck, production builds and lint passes. Real macOS on production build preview
daemon/HTTP/SSE/Pi/SQLite/Git Playwright Scenario 4/4 passed: disconnection and reconnection and restart after cancellation, candidate approval
Apply, public candidate-only, explicitly launched after template save/publish/preview. This rerun still only proves the local controlled link;
Real external provider combinations, packaged/cross-platform, remote review/CI/merge remain open.

### Code Responsibilities and Implementation Constraints

- B1: daemon `config.ts` and dedicated `runtime/concurrency-policy.ts` capture trusted startup values;
  There are no new model/template fields, environment variables, HTTP hot update entries or permission expansion.
- B2: Inherit Core admission/reservation, runtime slots and precise Attempt fence. Normal Run,
  Workflow preparation, dynamic child, approval resume, and continuation all require access evidence.
  The new total pool/category pool cannot be independent of the old Provider/Runner pool, nor can it bypass approval and repository parent locks.
- B2: First implement short transaction access and recovery of the entire set of resources, and then replace the call point; you cannot use sequential acquire and then release only
  Some resources, or calling a new public method of `BEGIN` within an existing transaction.
- B2: The current execution capacity is separated from the frozen resource/authority plan. Derating only blocks new admissions, not old plans
  No change; old owner and unknown execution must not be missed due to missing new pool rows, TTL, or restarts.
- B3: Host capacity records do not reuse the DB of a certain workspace to pretend to be a global store; they are retained across database handovers
  Durable intent/receipt, clear crash window, original owner discovery and side-effect-free reconciliation.
- B4: The actual sibling number is the intersection of all restrictions and frozen; relaxing the gear does not relax tools, paths, networks,
  optional failure or target apply rules. Preserve the old fixed two concurrent rounds of reading and recovery.
- B5: The configuration is only presented in the existing settings, and no concurrent home page, session budget card, or second set of restore/approval buttons are added.

### Must pass acceptance

- Configure default values, boundaries, unknown key, null, NaN/Infinity, subsequent modifications to the original object and startup snapshots.
- Mixed operation of ordinary Run, static branch, and dynamic sub-agent; total amount and classification, Provider, and Runner take effect at the same time.
- Different channels/workflows/Stores/processes compete for the last slot, without overage, half-group reservation or duplicate dispatch.
- preparing atomic handoffs to Attempt, repeated callbacks, startup failures, cancellations, unknowns, restarts, and fence takeovers.
- Existing executions are retained when downgrading; old rounds are not upgraded when upgrading; approved plans, approvals, and scope digests are not rewritten.
- Legacy activity owners are included in the new capacity, and old workflows/rounds are not silently upgraded or missed from counting.
- When the parent task reaches full capacity, child spawn returns a handleable insufficient result and does not form a deadlock waiting for the parent task to end;
  After the actual yield/drain, the handover and resume re-admittance are verified separately, and the write locks that still have permission responsibilities are not released.
- Large workflows will not starve other sessions; Provider current limit will not be regarded as quota loss or successful distribution.
- Host and workspace handover crash windows, cross-store restarts, and other Host policy conflicts can all be recovered without exceeding the quota.
- Real Git/Host of 2/3/4 branch with controlled Provider, approval, fan-in, target unchanged, apply, drain and resource release
  Evidence is recorded file by file; based on each file's real Provider, complete cancellation/restart/competition matrix, browser, packaged and platform acceptance
  Report separately.

### stage completion judgment

Each unit separately records the implementation, testing, unverified scope and whether it is connected to the production path. B1 can only explain the configuration through
Parsing is available; B2 can be passed to declare single workspace unified restrictions; B3 can be passed to declare Host across workspaces
Total limit. B4's Controlled Pi SDK/Host 2/3/4 tiers are passed, but the full target combination and release gate are not passed.
The default is still to maintain the second level; 3/4 is only used as an explicit configuration capability of the trusted host, and cannot be used to claim the real provider.
packaged or cross-platform joint acceptance has been completed. Goals remain in progress and cannot be flagged just because documentation or controlled testing is complete
Complete overall.

## 13. Complete target closing list

This is the overall completion standard for this project. Do not write "code has been wired" as "released" in advance:

1. **Execution safety**: workflow/template, normal Run, dynamic delegation, approval resume and
   Continuations all go through the same set of Host permissions, categories, resources, Provider/Runner and Attempt fence;
   Read-only or stop evidence cannot be forged by prompt words, tool names, client fields, or off switches.
2. **Concurrency and recovery**: workspace budget, host pool, persistent queue, fairness, cross-Store/process contention,
   Cancel/restart/unknown/derating and capacity release can restart convergence; insufficient capacity will not generate half a group of resources or duplicate distribution.
3. **Isolated delivery**: The writing branch uses an independent worktree, and the results are integrated according to a fixed baseline and order; candidate,
   Approval, conflicts, clean-target apply, TerminalReport and cleanup all retain evidence and user WIP is not overwritten.
4. **Session experience**: Ordinary text flow remains the main display; single Agent does not display Graph; parallel/multi-Agent display only
   The Graph is collapsed within the session; failure, approval, retry, continue, cancellation and conflict repair remain at the original session processing entry.
5. **Template and review**: Template registry/authoring only generates frozen versions; Experience review only generates
   Candidates and require the original review process, do not automatically grant permission to run or publish changes.
6. **Publish access**: the real Provider, desktop package, platform behavior of the selected workflow/executor/platform,
   Corresponding write concurrency can be enabled only after the review, CI, and merge evidence are all passed. The current branch is code-finished and controlled
   Local verification, still keeping normal workspace-write concurrency off.
