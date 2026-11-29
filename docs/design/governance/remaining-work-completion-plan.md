# Ling Stack unfinished work closing plan

Status: active release-candidate plan; delivery evidence for this batch is tracked in [PR #732](https://github.com/ling-stack-org/ling-stack/pull/732)
Owner: Ling maintainers; one integration owner for each delivery batch
Last verified: 2026-11-18
Initial branch cut (historical M0 snapshot): `origin/main@81f216d7de8211257448451ddfecde94fcf0ec63`
Integration baseline for PR #732: `origin/main@acf448a9c7e825ad362d5e4adaf5096100e1e8b5`.
Current execution PR: [#732](https://github.com/ling-stack-org/ling-stack/pull/732); the exact head is
re-read from GitHub at every hosted gate.
Target: 2027-03-15 release-candidate closure for the active delivery queue
Canonical status source: [Implementation Status](implementation-status.md)
Code and test anchors: each work package keeps its owning plan and contract
M0 audit packet: [Baseline And Decisions](remaining-work-m0-baseline-and-decisions.md)
14-item execution overlay: [Remaining Work 14-Item Delivery Plan](remaining-work-14-item-delivery-plan.md)

## Execution status

The execution branch is `codex/automations-p2-completion`, and the implementation is stored in a separate Git worktree. The current goal is promoted by this working thread,
The integration responsibility lies with this thread; the personnel and environment for external platform acceptance still need to be implemented.

- M0's main baseline, isolated branch, plan index, PR snapshot, owner/platform resource audit table and six decision packages have been recorded in
  [M0 Baseline And Decisions](remaining-work-m0-baseline-and-decisions.md). Six product decisions, each active
  The naming of the work owner/platform reservation and the PR/CI item-by-item closed loop have not yet been completed, so M0 has not yet been completed as a whole.
- This batch integrates `origin/main@acf448a9` in the isolated working tree. PR #732 Document commits that actually passed the check and final merge status.
- The current batch covers External Work 8.0/8.1, Channel Context lineage/quote/redaction/startup reconstruction, F5
  rerun/approval/capacity/stop/recovery, Automation ingress, Goal supervision and Runner
  input rebind; these are local branch implementations and cannot be written as remote merges or published.
- F5-04 has implemented local source/policy review, persistent idempotent intent and POST/GET caller within transactions; F5-05
  Already connected to independent node-rerun approval owner, checkpoint and post-commit bindings; F5-06 is already in the same
  Create frozen targets Run/WorkUnit/Attempt/fence and receipt within the writer. Targeted approval, migration/recovery,
  SDK input rebinding, target submission and common entry isolation regression passed, Contracts/Core/Daemon/API client/
  Runner production/test type checks and affected package builds pass. F5-07 Read-only generation dependent projection has been connected, fork /
  Convergence, original result unchanged, frozen pins, reopen and Origin/scope regression passed. F5-08a has been accessed but never dispatched
  Target's exclusive cancellation and same-origin reserved bit release, with idempotent/rollback/restart and damage audit regression. F5-08b has been connected
  Read-only review before current execution, re-verify approval/source/policy/product/runtime/frozen input, and complete local callbacks and history
  Blocking of startup evidence; 145 items for F5 and routing, 15 items for contracts and clients, and four package type checks/builds passed.
  F5-08c1 has been connected to the rerun exclusive capacity owner, workspace migration 229 and Host global schema v3;
  Old capacity credentials/release history/foreign key retention and accurate v1/v2 upgrade regression passed, 229 special items 32 items, global store
  69 passes, registry migration 44 passes, runtime capacity 137 passes, and F5/routing 145 passes; Core build and
  Core/Daemon production and test type checks pass. F5-08c2 exclusive capacity prepare/reserve/attach has been accessed;
  Handover and F5/routing total 205 items, Core capacity and continuation 37 items passed, Core construction and Core/Daemon
  Type check passed. F5-08c3 Cancel release of attached undistributed capacity: Cancel transaction undo attached gate and write
  Durable release outbox, late reservation can be released as the original identity in the recovery path, Host/ACK interrupt is retained
  Same outbox; re-preparing capacity after release must go through new intent, approval and owner identity. c3's
  handoff window, late attach, corruption audit/partial receipt, failed rollback, HTTP release and fresh-intent
  Return passed. F5-08c4 Complete local resource group access to the frozen rerun target has been accessed in the workspace writer: Press
  Persistent runner input, write lock strategy, Provider, Runner and Channel derivation lease/semaphore, atomic
  Write and keep the Host dispatch gate unconsumed; repeated calls return the same capacity record. F5-08c5 has been connected
  Exclusive one-time dispatch gate: The general gate still rejects the rerun owner, and only the exclusive wrapper has a complete resource group and
  source/owner/digest/prestart are reviewed and consumed once; then the dedicated Host receiver will consume them in the same SQLite
  The atomic claim target Task/WorkUnit in the writer enters the existing execution supervision chain through the frozen Runner input.
  F5-08d has been connected to the exact-fence stop boundary of the dispatched target: the stop request only enters cancelling, triggering
  active run, and retains Host capacity until local writer drain and Host effect coverage become stop-proof.
  Local finalizer/retry, Host stopped release, capacity ACK and HTTP recovery without live registry have been implemented and
  By returning. F5-08e has been connected to the original Pi receiver's local streaming Provider smoke: the target is through the real adapter
  Complete a request. After completion, the capacity release is still supported by the read-only durable dispatch receipt for the first response and repetition.
  The request is idempotent; the receipt does not re-grant execution permissions. Startup recovery now reloads the reruns that have been dispatched
  exact receipt: write stopped release when final state and Host drain/effect coverage is complete, otherwise write once
  `diagnostic_stuck_detected` unknown-outcome Diagnoses and reserves Host capacity, never automatically redeploys. Two independent
  Daemon process shared temporary Host/SQLite local restart regression passed; real Runner/Provider stop confirmation, external
  Provider/Daemon acceptance is still incomplete.
- The source code, directional verification, remote merging and release acceptance of this branch are recorded separately and cannot replace each other.
- The 14 status reviews on 2026-11-18 have been converted into independent execution ledgers. Permissions preview
  `POST /runs/policy-preview` is done with local slicing: it reuses the actual Run dispatch
  `resolveSessionRunPolicy`, verify channel/task ownership and approval profile, mark full access confirmation requirements,
  And guarantee not to create Run, Approval, Artifact or state migration. Then Automations P2 has completed the first local slice:
  monitor trigger parsing, bounded local snapshot of doctor/runtime/approval/external-work/GitHub CI, SQLite
  fingerprint CAS, condition filtering, `record_noop`/`skip` history, and injecting change snapshots as untrusted facts into trigger Run
  Contexts are all connected; Core/Daemon directed regression, type checking and Daemon build pass. Two slices have been pushed to
  [PR #732](https://github.com/ling-stack-org/ling-stack/pull/732); hosted CI, review, merge, deployment, and platform acceptance
  They are still recorded separately, and the head is based on the current reading back by GitHub.
- The second local closure of Automations P2 has been written into [Special Plan](../../maintenance/records/providers/automations-p2-completion-plan-2026-11-18.md): matching monitoring conditions are now created
  find artifact and persist it to `AutomationRun.outputArtifactIds`, notify the journal to add monitor finding event, scheduler
  Contracts and web pages expose the latest fingerprint/outcome. Matching observations only update fingerprints after associating this round of Run; fail or already exist
  When Run is occupied, the next round of retry opportunities are reserved. The same polling time slot can be replayed idempotently, and A→B→A will generate three independent discoveries. PR #732
  Hosted CI, review, merge, deployment and real provider/platform acceptance are recorded separately.
- Local regression refresh on 2026-11-18 has fixed post-migration overlay contamination of historical 211–222 fixtures: Channel Context
  The lineage writer now uses composable savepoints, the historical predecessor fixture restores the empty overlay after the constructor probe, and
  Schema/markers 225–229 are no longer mistaken as part of 211–222 by old migration tests. Affected Cores
  context/runtime/registry/migration directed test 291/291, Daemon context/automation/F5/policy preview/External
  Work directed test 315/315, Core/Daemon typecheck and Daemon build both passed; these are branch local evidence, Hosted required
  CI, review, merge and platform acceptance are still to be completed.

## 1. Definition of goals and completion

This plan converges the current unfinished work into an acceptable Release Candidate goal. goal is to complete
Main lines that are currently approved and can be advanced directly, and matters that require product decisions or new product designs are removed from delivery
Explicit isolation in the queue. It does not promise to realize all long-term assumptions in one cycle.

By the target date, the following conditions must be met:

1. Operation security, approval, recovery, re-run and evidence chain are closed on the affected paths of Core, Daemon and Web;
2. Key main lines pass directed testing, type checking, construction, browser acceptance and at least one real Provider smoke;
3. Desktop capabilities need to be released through signature, clean machine, macOS/Windows, accessibility and upgrade path acceptance;
4. The built-in capabilities of Chrome, Office/WPS, Media Tasks, and External Work all have reproducible evidence of acceptance;
5. Unknown side effects, approval override, cross-session leakage, restart repeated execution, and incorrect calls to old entries all remain fail closed;
6. `implementation-status.md`, each owning contract and release evidence are consistent with the actual results, and the local
   Source code is written as published or deployed.

## 2. Scope Decision

### 2.1 This round must be completed: Active Delivery / Platform Closure

This part enters the 16-week main line, but "completion" includes source code, verification, review, merging and platform closing, not just
Local implementation:

- **Operation and Reliability**: Ling Multi-Agent Safe Concurrency, F5 Node Rerun Contract, Native
  Execution Engines, Channel Execution Completion, Channel Context Processing, Ling
  Agent Session, Memory Review Policy.
- **Conversation and Approval Experience**: P2 Conversation Experience, Conversation Surface, Right Dock
  Responsive Visibility, Workspace Command Rule Approval, Permission Presets, Sidebar/
  Approval/Proposal Dialogs, Thread-First Work History, Project Defect Remediation.
- **Integration and execution tools**: Chrome Browser Built-in Plugin, Bundled CUA Driver, Desktop
  Computer Use PiP, Office Documents Native Plugin, Bundled GStack Client, Conversation
  Media Generation, External Work Phase 8.0/8.1.
- **Desktop and visual delivery**: Desktop Theme Persistence, Shared Component Theme Presentation,
  Official Scene Themes/Custom Media Background, Ling Journey UI Visual Adaptation.
- **Ongoing maintenance items**: Provider Model Catalog and Discovery uses normal catalog review and connector maintenance as a closed loop;
  Stop treating it as a new feature development target.

### 2.2 This round only makes decisions and does not default to development: Pending Product Reopening / Architecture Decision

Phase 1 completes the decision package and security review; only explicitly approved items advance to subsequent mini-cycles:

- External Agent Skill Discovery and Adoption;
- Core Tools Runtime Boundary;
- Mobile Remote Access;
- Work Board;
- Startup and Diagnostics;
- Workspace Tools Embedded.

Mobile continues to remain outside the current product acceptance scope unless explicitly reopened by a security review and product owner.

### 2.3 Establish a candidate pool in this round and do not promise to complete: Tracked Follow-ups

The following matters retain contracts and entries, but do not compete with Release Candidate for execution resources:

- Jimeng live generation, stored-artifact image-edit, image-to-video real Provider acceptance;
- Provider profile cleanup, Keychain migration, Workspace State Storage rollout;
- AI Councils, governance notifications, session memory references, activity summaries and exploration batching, rich input materialization;
- Multi-Agent Requirement Shaping, Native Skill Recording follow-up entrance;
- SQLite continues to be modular, desktop notifications/external destinations for Automations; finding artifacts, monitor notification journal and web projection
  It has entered this round of local implementation batches, and the merger and platform acceptance are still recorded according to the special plan.

These items will be reordered at the end of this round; items without product owners, success indicators, dependencies and acceptance methods will not enter development.

## 3. Delivery sequence and milestones

Plans are run on a 16-week basis. Each stage first establishes a baseline in a clean `origin/main` worktree and retains the current
`codex/ling-companion` Working tree and other WIP, do not perform reset, clean or overwrite.

| Phase | Cycle | Deliverable Content | Phase Exit |
|---|---:|---|---|
| M0 baseline and offload | Week 1 | The worktree, PR/CI snapshot, owner/platform matrix and six decision packets have been established; continue to complete the named owner, resource reservation and clear approve/defer results | Scope freeze; each active work has named owner, input, output and acceptance; decision items have clear approve/defer results |
| M1 running safety closed loop | Week 2-5 | Safe Concurrency review/CI/merge closure; F5 from read-only plan to Run/WorkUnit/Attempt/fence/approval, downstream failure, cancellation, restart, repeated clicks and real Provider; Native Engine T7; Channel Execution Completion merge and remote main verification | Rerun at most one side effect; unknown effects remain blocked; concurrency remains off by default, target combination has real daemon/Provider evidence |
| M2 Context and Session Closed Loop | Weeks 4–8 | Context condensation, quote eligibility, persistence/restart recovery, redaction ownership; Permission/Command Approval; browser and recovery acceptance of Conversation Surface, Right Dock, Sidebar/Proposal, Thread-first, P2 and Ling Agent Session | Channel, ordinary Conversation, and private chat three types of entrances share the same permissions and evidence semantics; no cross-scope Leaks; failures, expirations, empty states, and recoveries are all observable |
| M3 Integration, Media & Desktop | Weeks 7–11 | Chrome Auto Host/Dual Platform/Real Chrome; CUA/PiP; Office/WPS; GStack package; unified registration of media tasks, paid task idempotent, resume projection; External Work 8.0/8.1; theme and background package | Evidence of real browser, real Office/WPS, target media provider and package resources; paid operations have approval and cost boundaries |
| M4 Release Closing | Weeks 12–15 | macOS arm64, Windows x64 signed packages; clean machine, upgraded/damaged resources, accessibility, Chrome Store, dependency/license/public repository check; complete release gates such as Memory/Skill Learning | All claimed capabilities have platform and result records; no unexplained failed/unknown; CI, review, merge completed |
| M5 Target Audit | Week 16 | Review the main line, close completed plans, update status index and release evidence; organize the candidates for the next cycle of 2.2/2.3 | Form a reproducible Release Candidate on `origin/main`; unfinished items have clear destinations and next actions |

Phases allow for small-scale parallelism, but M1's security, lease, fence, recovery, and approval covenants are prerequisites for M2/M3.
UI pass or static test pass should not be used as a substitute for real execution, platform or release acceptance at any stage.

## 4. Key work packages

### 4.1 F5 node rerun

The current branch has completed the contract pre-check, Host read-only observation and admission plan of F5-01/02/03, and completed it locally
F5-04/05/06/07/08a/08b/08c1/08c2/08c3/08c4/08c5/08d; subsequent implementation sequence is:

1. Create unique rerun intent based on immutable source snapshot, policy and idempotency key;
2. Submit new Run/WorkUnit/Attempt/fence and approval lineage atomically without copying old Attempt;
3. Recheck stop, lease, effect, dependency, artifact and graph facts before submission;
4. Do precise invalidation of downstream WorkUnits, handling cancellations, restarts, timeouts, and repeated clicks;
5. Completed capacity cancellation of undispatched targets: canceling gate, retaining release in cancellation writer
   outbox, and only process the same capacity identity in Host/ACK recovery; after release, new intent and approval must be created
   and capacity owner, old intents cannot be reused;
6. Completed exclusive complete resource group admission: press freeze input atomic in workspace writer to obtain lease/semaphore,
   The Host dispatch gate is not consumed, and repeated calls only return the same capacity record;
7. Connected to exclusive one-time dispatch gate: only allow the same rerun owner of the complete local resource group to consume once, universal
   The dispatch entry continues to reject the owner;
8. Exact-fence stop request, active-run AbortSignal, local writer drain and
   Host completion/effect coverage gate; retain execution authority and capacity when evidence is insufficient;
9. The original Pi Runner receiver and local resume observation are connected; unknown side effects must not be automatically replayed. receiver HTTP
   Durable dispatch receipts are read after the live capacity is released, and historical receipts cannot be regarded as new execution authorizations;
10. Accessed startup recovery is reserved for unknown-outcome of dispatched receipts: only final state, precise Attempt and complete
   Host drain/effect coverage only allows stopped release; unknown side effects are written to reentrant diagnostics and remain blocked,
   No automatic replay. The local restart regression of two independent daemon processes has covered reserved capacity, unchanged final state and diagnostic idempotence;
   Still need external real provider, stop confirmation, A17/A18 evidence;
11. Only after completing Web/CLI/daemon acceptance will the explicit rerun entry be opened.

### 4.2 Context processing

Retain durable messages, memory, artifacts, workflows, and approvals as sole authoritative; cached views can only
reconstruction. One owner is responsible for summary generation, replacement and invalidation; the reference is uniformly checked stale/deleted/private/
policy-blocked; restart and late materialization reject old writes using version/CAS; prompts, APIs and artifacts
Redaction is unified and fail closed when it fails.

The target branch has first implemented the source-fence/CAS boundary of the summary coordinator, summary input and result desensitization, and session reply/reference items.
Exact-effectiveness, scope, visibility checks and id-only rejection diagnostics. source-level quote
eligibility has access to proposal source-reference and channel/workflow context-pack caller; context view
lineage has been persisted with SQLite migration 225 and overrides reopen, old projections and reject regressions matching CAS. daemon
Rebuild canonical projection from durable sources on restart, and update private-chat, workflow-proposal, workflow-step,
The channel reply and selector views perform read-only reply; the workflow/private/proposal view performs view fingerprint review.
Reply/selector freshness continues to be determined by durable projection, avoiding request-specific prompt envelopes being treated as persistent facts.
specialist/inspect now rebuilds the prompt envelope from durable source turn, role projection and protocol/active-work metadata;
The specialist must bring an accurate consumer teammate, inspect uses operator projection, and startup recovery does not write back lineage.
API/artifact redaction has been closed locally in the public artifact/workflow-evidence projection layer; Web/security and platform acceptance have not yet been completed, and passing the local directional test does not mean
PR, merge, deployment or release acceptance.

### 4.3 Multi-Agent and native execution

First complete Host enforcement, isolation worktree, candidate results, approval apply, clean journal and recovery evidence
Release the gate and then consider expanding the provider or cross-platform scope. Native Engine retains the protocol Adapter and transfers startup ownership,
Supervision, cancellation, stop evidence, resource release and continuation are unified into the main line control module; OpenClaw approval/remote-stop,
Electron interactions, signatures, and other platforms are accepted piecemeal in T7.

### 4.4 Sessions, Approvals and External Integration

Share the status of Composer, WorkCell, evidence, attachment, approval queue and proposal dialog
Must be from the same daemon contract. Workspace command approval requires proof of once/persistent, revoke,
restart and unsafe-command rejection; Chrome/Office/CUA/Media/External Work only passes existing approvals,
Artifact, audit and permission boundary access, no additional parallel execution paths are created.

## 5. Acceptance Matrix

| Level | Must override |
|---|---|
| Contract/Core | State machine, CAS, fence, lease, approval, redaction, migration, unknown effect, idempotency |
| Daemon/Integration | SQLite reopen, daemon restart, SSE/reload, Git/worktree, late result, cancel/drain, real Provider smoke |
| Web/Browser | Channel, normal Conversation, private chat, Sidebar, Work Board related entrances; empty/error/expired/restore/narrow screen; real browser instead of just looking at DOM |
| Native/External | Chrome Native Messaging, Office/WPS, CUA/PiP, OpenClaw/Kimi/Codex target scenarios, payment and cancellation boundaries of real media tasks |
| Distribution | macOS arm64, Windows x64, signing, clean machine, upgraded/corrupted resources, accessibility, Store/release process |
| Repository | `typecheck`, affected package tests, `build`, `check:docs`, `check:i18n`, `check:licenses`, `check:public`, dependency-security |

Minimum verification order: first run targeted tests and typecheck of the affected package, then run Web/daemon/native integration;
The complete build and platform package are run only after the stage exit is passed. Fix or rescope tests first if they fail, not by removing assertions or enlarging skips.

## 6. Risk control

- **Scope Expansion**: 2.2/2.3 No sneaking into M1–M4; any additional work first explains alternatives and impact on target date.
- **Worktree Pollution**: All implementations start with a clean `origin/main` worktree; current WIP of `codex/ling-companion`
  Read-only, reserved, no reset/clean/forced rebase.
- **Platform Evidence Lag**: Week 1 establishing macOS/Windows/Chrome/Office/Provider appointments and owners; no platform evidence
  Just can't mark it as done.
- **Unknown side effects**: Rerun, cancel, resume and media payment operations all have unknown/blocked as the default safe result and do not rely on timeout guessing.
- **Release and Implementation Confusion**: Source code merging, CI approval, PR merging, signature package, and on-site acceptance are recorded separately, and one of them does not replace the other.
- **Paid and external actions**: Real Provider and external actions are only executed under existing budget, approval, stop conditions and audit ledgers.

## 7. Target date and adjustment rules

It is recommended to set **2027-03-15** as the target date of this round of Release Candidate. This date assumes an integration lead,
There is at least one executor per work package and allows the platform to accept that resources are provided on a phased basis; it is not a commitment to a missing resource schedule.

If there is still no reproducible evidence of recovery/side effects from F5 or Safe Concurrency at the end of M1, the target must not increase the UI by
scope to cover, themes, GStack or non-core media adaptations in M3 should be moved to the next cycle. If M4 is still missing signature or clean
Machine evidence, the release target can only be downgraded to source-complete and cannot be called Release Candidate.

After the completion of this plan, the closed-loop plan is transferred to the owning contract and deleted from the unfinished index; decision items and long-term candidates
Remains, but must have new owner, scope, and target date.
