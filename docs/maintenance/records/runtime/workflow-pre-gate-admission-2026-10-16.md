# B-013: Workflow pre-Gate and automatic startup confirmation of atomic access

Date: 2026-10-16
Status: A narrow design based on the current implementation of read-only traces; this test has not yet been written, modified, run, or built.
Review/Publish Approval:`approved=false`. This is not an Office full volume review, packaged GUI, or official release approval.

## 1. Goals and Boundaries

Addresses two homogeneous orchestration contract gaps:

1. graph/custom template `gates` Non-empty does not mean no side effects, nor can it replace explicit automatic startup confirmation.
2. Declarative, applicable `stage=pre` Gate must take effect before creating Task and starting Run, covering Advance,
   Manual Start, Retry and recovery; you cannot just add a UI or conditional judgment to the outer orchestrator.

Tool authority, Plan Mode, Provider preflight, channel tools, Host operation authority, Run/Attempt
fence and B011 startOwner continue to be independently verified. This time only the arrangement contract gap is confirmed,**No evidence of actual orders, documents
Or remote side effects have occurred beyond the scope of authority.**. Pre-gate approval does not authorize a tool to exceed its authority, nor can it replace specific tool approval.

No new services or SQLite tables are added, no real history is changed, no existing reports are migrated, no real models, apps or main CIs are started.
H10/Model evaluation budget is not included in this item, and the budget is not selected for the user.

## 2. Current real reachable chain

The following line number is the position of the current tree on 2026-10-16. Subsequent modifications are based on the symbolic name and do not pretend to be a security review of the entire file.

### 2.1 Compilation and persistence

```text
POST /channels/:channelId/workflows
  server/router.ts:2266
  → workflows.ts:185–188
  → workflow-templates.ts:88–113 parseWorkflowTemplateCompileRequest
  → compileWorkflowTemplate:116–132
      ├─ workflow-graph.ts validateWorkflowGraph:222–231
      │    → compileWorkflowGraph metadata.gates / autoStart
      └─ workflow-templates.ts validateCustomWorkflowTemplate:389–398
           → compileCustomWorkflowTemplate metadata.gates / autoStart
  → Core channel-workflow-store.ts:1265–1365
       channel_workflow_steps.metadata_json
  → channel-workflow-mappers.ts:245–251 / 640–674
       approvalGate, gates, and preStepApprovalId are all read back
```

`graphNodeHasSideEffects:567` and `customTemplateStepHasSideEffects:543` still in any non-null
`gates` Return false directly; therefore mode=none, post-only, status is not applicable pre can also be omitted
`confirmUnsafeAutoStart`. This is not a valid pre-barrier decision.

B008 Fixed method state closure set and mapper restriction list: absent=any, []=none, illegal value rejection;
It does not connect declarative pre to pre-execution consumption.

### 2.2 Advance, Manual Start, Retry

```text
POST /workflows/:id/orchestrate
  router.ts:1958–1982 → orchestrateChannelWorkflow
  → orchestrator.ts:195–220 maybeRequestPreStepApproval
  → workflows.ts:675 prepareWorkflowStepStart
  → Core channel-workflow-start-store.ts:23–53 beginChannelWorkflowStepStart
       state transition + createTask + startOwner
  → startRun

POST /workflow-steps/:id/start
  router.ts:2079 → workflows.ts:628 → prepareWorkflowStepStart → the same Core begin → startRun

POST /workflow-steps/:id/retry
  router retry branch → retryChannelWorkflowStep / orchestrator.ts:581
  → prepareWorkflowStepStart → the same Core begin → startRun
```

`maybeRequestPreStepApproval:1174` and `smart-scheduler.ts:152` read only
`metadata.approvalGate`。`selectWorkflowStepGate` The only real call is post:1024;
declarative `metadata.gates` Although intact, the pre has not yet been consumed.

Manual Start / Retry does not go through this pre helper. Core begin currently only cores expected, lease, dependency, owner
With status, pre-approval does not apply. B011's atomic Task/owner access and post approval protection are true counter-evidences.
But this front-end contract is not covered; just repairing the orchestrator will leave two other entrances.

### 2.3 Normal counterexample and recovery entrance

- builtin compile in `workflow-templates.ts:183` save `approvalGate`, existing pre helper
  True to take effect; must be retained and cannot be overridden by a weaker declaration gate.
- proposal `confirm-workflow` Action to `proposal-workflows.ts:199–208`, internally compiled explicitly
  `confirmUnsafeAutoStart:true`, retain the normal contract. To be precise, this is the Host internal compile parameter.
  **Not required for HTTP body `confirm:true` Field**;Currently router:2327–2345 does not read the body.
- After approval and submission `router.ts:2728`, and startup `index.ts:821` of postcommit recovery,
  call both `syncWorkflowApprovalDecision`. The seam must also check for current pre-approval attribution.

## 3. Two irreplaceable decisions

### 3.1 Whether to allow autoStart to be turned on

existing graph/custom `autoStart=false` Validations such as Default, Skill Executability, Runner/Parallel Budget, etc. are retained.
Inheritance of identified risk tools `isRiskyRunTool` The classification is not changed to no side effects because of the gate.

- The autoStart of risk skills must still be used in the four cases of none / post-only / valid pre / inapplicable pre.
  `confirmUnsafeAutoStart:true`;Reject before creating workflow/step when confirmation is missing.
- graph explicit `requiredTools` Also belongs to the actual declaration input and should be included in the same skill requiredTools
  Risk determination cannot be based solely on skillId; it should not be used to expand actual tool authorization or create a new risk classification system.
- Builtin templates' existing trusted template policies and proposals explicitly confirm that normal paths are not easily rewritten.
- Confirm that autoStart only allows scheduling; if there is an applicable pre gate before running, you still need to obtain approval from the gate.

### 3.2 Whether this startup has satisfied the pre-gate

Extract the existing selector into a shared pure function, and the applicable rules remain: stage exact match, mode!=none,
absent requiredForStatuses=any, []=none, explicit list exact matching, do not convert unknown values to any.
Multiple declared gates follow the existing first-applicable semantics, instead of concatenating all gates or randomly picking the weakest one.

Pre-valid configuration consists of declarative pre and existing `approvalGate` Together they form:

- Builtin only: original profile, risks, requiredForTools/actions, default title/description remain.
- Declarative only: Use the profile, title, and reason of the selected gate.
- Both coexist: declare that gate cannot block builtin; reuse existing conservative merge (strict mode takes precedence, requiring union),
  The risk is taken to be no less than either input, indicating that both sources are retained; no two competing licenses are generated.
- mode=none or status does not apply to a declared gate, does not make requests, and does not close the builtin gate.
- The post selector is still used at the existing point of successful results `succeeded`;Do not change the post-threshold to startup permission.

Core is responsible for the final decision of the same transaction, and Daemon scheduler, preparer, and orchestrator use the same pure selection logic.
Don't let UI, scheduler, or model text each implement different gate rules.

## 4. The approval basis remains valid across states, but cannot be infinitely reused across startups.

You cannot just add the old helper `select(pre, step.status)`: The application may be queued before approval, and may be queued after approval.
running; if the gate is limited to queued, reselecting according to the new status will "disappear". Conversely, you cannot rely on just one approved id
Definition or new Task after permanent release.

Add Host-only and persistent pre gate basis/marker to reuse existing ones `metadata_json` and approval payload:

```ts
interface WorkflowPreGateBasisV1 {
  readonly schemaVersion: 1;
  readonly startNonce: string; // Host-created startup-cycle nonce; clients cannot provide it
  readonly authorityBasis: string; // Semantic basis reused from workflowStepStartAuthorityBasis
  readonly requestedStatus: ChannelWorkflowStepStatus;
  readonly gateFingerprint: string; // source, effective profile, title/reason, and applicable rules
  readonly fingerprint: string;
}
interface WorkflowPreGateMarkerV1 {
  readonly basis: WorkflowPreGateBasisV1;
  readonly consumedByTaskId?: string;
}
```

marker and existing `preStepApprovalId` Pair, without copying Approval.status into the second truth.
The approval payload holds the corresponding basis, the channelId/workflowStepId of the request and the payload's
workflowId/workflowStepId/gateStage=pre must all be consistent.

`workflowStepStartAuthorityBasis` Contains gate/approvalGate, prompt/title, participant, tools,
Provider/source and other semantics. Reuse this basis, do not use mutable status/updatedAt, approval projection field or marker
Stuffed into semantic hash itself, does not form a ring fingerprint; requestedStatus is frozen separately.

- queued→claimed→running→waiting_for_approval→running: The saved requestedStatus remains unchanged,
  Approvals on the same valid basis can continue to complete unique Task admissions.
- Pending does not occupy the execution of lease, Task, Run, and startOwner; it does not regard "Step's gate state running" as execution has started.
- When begin succeeds, the same transaction writes consumedByTaskId and Task/startOwner; concurrent Advance/Start cannot create Tasks separately.
- The approval of the same existing Task/Run continues along the B011 owner and Attempt fence, and "Start a Task" is not consumed again.
- Explicit Retry after failure is a new Task startup cycle, and the effective gate of the current status is reselected; the consumed approval must not be
  When new cycle permits. Inapplicable gates are not forged for approval, other applicable gates and builtins are still approved.
- Changes in definition, attribution, source, or authority semantics invalidate the authority basis. old approval, old callback, fake id,
  Revoked/expired/rejected requests cannot authorize successors; missing basis is not created for compatibility.

This is not an additional migration effort to the old database. Historical pre requests without marker are not automatically upgraded to new licenses; should be secure
Returns stale/blocked, creates the current request with an explicit Advance/Retry, retains old approval audits, and does not write back its contents.

## 5. Minimum interface and transaction ownership

It is recommended to add a small Core pure module `workflow-pre-gate.ts`(selection, conservative merge, basis validation),
Narrow types follow existing workflow-step-start-owner/types; reuse existing SQLite start-store as sole writer.
Don't continue to cram full state machines into large orchestrator/workflows files.

### 5.1 Requests and Resolutions

Add two narrow operations to the existing workflow facet of RunStore. The naming can be fine-tuned according to the existing style, and the semantics are fixed:

```ts
requestChannelWorkflowStepPreApproval({ workflowStepId, expected, now })
// not_required | requested/duplicate { approval } | approved | blocked | stale/invalid

resolveChannelWorkflowStepPreApproval({ workflowStepId, approvalId, now })
// approved | waiting | blocked | stale/invalid
```

Core itself reads the definition, selector and effective basis from the current Store, and does not trust the approved passed in by the caller.
boolean, gate profile, status or arbitrary approvalId. The two operations use start-store's synchronous short transaction:

1. Reread workflow/step/source with expected, rejecting terminal, stale or error attributions.
2. Calculate/verify the current period and gate; same basis pending request returns duplicate.
3. Create approval, save preStepApprovalId/basis, legal state transition and transition audit atomic commit.
4. The decision only adopts the current request of the Store; pending does not advance, approved only goes to pending admission, deny/expiry/cancel
   Reuse the existing onApprovalDenied strategy. Old events will not restore the status of the successor.
5. Any abnormal step will be fully rolled back, and there will be no "approval, no marker" or "waiting, no request" left; it must not be used in
   Await Provider, Runner, network or file writes within a transaction. Do not swallow rollback/commit exceptions.

Existing post-approval atomic transactions remain independent of resolution, and do not stuff pre into post or reuse Run tool checkpoints.

### 5.2 Unify prepare and final begin

`prepareWorkflowStepStart` Pre-admission is called before resource lease, memory/context construction and Task creation.
Extend internal PreparedWorkflowStepStart:waiting_for_approval carries the real workflow/step/approval;
Manual route and orchestrator/retry uniformly return waiting facts without falsely reporting ready, successful execution or HTTP errors.

`beginChannelWorkflowStepStart` in existing **The same SQLite transaction, before createTask**：

- Reread the current effective pre gate; check unconsumed, accurate attribution, current approved request and basis.
- No applicable gate is also verified based on the current semantics of not-required, and the outer old snapshot cannot be used to bypass the newly added gate.
- State migration, Task creation, startOwner writing and license consumption are performed only after the core gate is executed; any failure will be fully rolled back.
- Keep the B011 expected/lease/dependency/authority check, and do not remove the only owner commit of ready.

The two levels of verification have their own responsibilities: prepare generates interactive wait facts, Core begin prevents concurrency/TOCTOU and directly calls bypass.
startRun only accepts ready; Task preparation/creation of pending/denied/expired/stale and startRun/Runner
The counts must all be 0. Pure pre-admission calls themselves are not considered Task preparation or execution to avoid confusion about the meaning of test counts.

`smart-scheduler` Reuse valid pre selection and approval facts to schedule budget, no longer just look at approvalGate; scheduling budget is
projection, does not become an authorized fact. The orchestrator does not create an approval independently first; manual Start and Retry cannot be bypassed.

#### Start requests must not change approved execution semantics

Apply pre gate manual Start to reject non-identical values before application/consumption `taskPrompt`,`taskTitle`,
`providerPresetId`, `runnerId` override, return HTTP 409; do not allocate a lease or prepare a Task/Run.
Identical values and omitted fields retain the normal path; existing override interfaces without applicable pre gate are not changed.

- The prompt/title is compared exactly with the prompt/title of the persistent Step, and the contextPack generated later legally is not
  Render prompt is forced to be equal to bare Step prompt; Core begin continues core persistence basis/permit/owner.
- Provider default basis is frozen `providerBinding.providerPresetId`、Step `providerPresetId`、
  Channel `defaultProviderPresetId` The order is determined; explicitly different values must first modify the persistent definition and reapply for approval.
- Runner is approved based on Step `requestedRunnerId`. Omitting values when this field has been saved also runs along this request origin;
  If it is not saved, the existing workspace/user/built-in implicit routing will be retained and no pre-access will be required to read or guess the default.
  At this time, explicit runner is not equivalent to "exactly resolves to the same runner after omission", because explicit/implicit
  The fallback rules are different, so they are still considered different overrides and rejected. Paths without pre gate maintain the original input priority semantics.

After changing the definition, the old marker will become invalid due to different authority basis, and the final verification cannot be bypassed through Boolean markers or UI copywriting.

### 5.3 Errors and API Behavior

Reuse existing unsafe-autoStart error codes and HTTP 400 compile rejections; do not treat valid waits as failures:

| Condition | contract |
| --- | --- |
| Normal pending / repeated request on the same basis | HTTP 200，status=waiting_for_approval, returns the same approval |
| Only begin after approval | Normally there are ready/start paths and only Task/Run |
| expected / definition / approval basis changes | HTTP 409 or internal stale; no Task/Run, clear Advance after rereading |
| gate required but lacking legal approval direct Core begin | invalid，`workflow_pre_approval_required` |
| marker/payload attribution or basis is illegal | invalid/stale，`workflow_pre_approval_basis_stale`, not automatically considered approved |
| denied / expired / cancelled | Structured blocked/failed, following existing policies, not automatically starting or silently renewing requests |
| transaction I/O exception | Error return, full rollback; semi-success cannot be displayed as waiting/started |

The code name is the minimum semantic suggestion for this project. Existing error directory specifications will be reused during implementation; irrelevant strings will not be uniformly migrated.

## 6. Recovery and concurrency

- Approval submission still reuses the existing durable postcommit recovery; the router is the same as the startup recovery call Core
  Resolve, stale pre callback cannot be used to change the Step/Workflow state only by workflowStepId.
- daemon restart only rebuilds the real projection of pending/approved and does not automatically create a new side effect startup cycle. approve
  Pending admissions are consumed by the existing schedule/explicit Advance, without introducing another background executor or "recover-as-execute" branch.
- Before request, during request transaction, after approval and submission, before begin, during Task creation and after begin submission, respectively
  Fault injection; restart only reads committed facts. Tasks that have been committed will not be re-created; tasks that have not been committed will not retain an owner.
- Two SQLite connections competing for the same Step request/approval/Advance: at most one valid request, one cycle, one Task;
  The loser is duplicate/stale and does not overwrite the winner's metadata, approval, lease or run links.
- When cancellation, definition modification and begin compete, the latest status of the same transaction will be used for decision-making; approval will not revive the terminated source.
- No basis-free release branches in the old format are added, no leases are forged, and the meaning of post-only is not changed.

## 7. RED→GREEN regression matrix

The test-only/hash must be reviewed by Root first, and then the actual first run confirms that it is the target RED. Setup failure or static grep will not be accepted.
When the behavior recurs. Only use isolated SQLite, real HTTP handler, offline Provider/counting Runner; do not read daily DB,
Keychain, real model/external network, official App. assert checks fact count, state, output, and persistence at the same time, not just the UI.

| Dimensions | Must verify |
| --- | --- |
| Compilation confirmation | graph/custom risk skills × none gate/none/post-only/valid pre/not applicable pre: Rejection without confirmation and no workflow/step; compile legally after confirmation |
| Normal compilation disproof | readonly default, autoStart=false, builtin, proposal internal confirmUnsafeAutoStart:true normally reserved |
| real entrance | Advance, manual Start, Retry: Applicable pre pending are all 0 Task/0 Run/0 runner start; the same request is reused for approval |
| status | absent/[]/queued/blocked/not applicable; queued restrictions are still valid after approval after waiting→running; post is only requested after succeeded |
| Gate coexists | builtin is not weakened by none/weaker declaration profile/lower risk; valid declaration title/reason is accurate to merge requirements |
| resolution | approve/deny/expiry/cancel; legal approval only runs; rejected by policy blocked/failed, expiration does not start |
| Core calls directly | Begin without prepare is still rejected for lack of permission; if gate is added/modified after outer layer check, the final transaction is still rejected |
| Belonging/Freshness | Wrong channel/workflow/step, old id, missing/forged basis, consumed license, changed prompt/participant/tools/source and cannot be reused |
| Concurrency/rollback | Two connection requests/approve/Advance compete with modify/cancel; Task creation/status audit/marker write injection failed all atomic |
| resume/restart | pending/approved unconsumed/consumed/old callback/interrupted commit; keep 1 request/1 Task/1 Run, restart will not implicitly start a new cycle |
| Tool independent protection | After pre approval, bash/edit/write is still approved/rejected according to the real tool policy, and Plan Mode/Provider/owner protection is not degraded. |
| neighbor regression | B008 status-gate、B011 start-owner/post approval、workflow operation evidence、proposal confirm、approval postcommit recovery |

Sequence: frozen design/test-only → active RED → minimal Core/Daemon product candidate → fresh Core/Daemon build →
Dedicated GREEN + adjacent complete files → independent review by those who have not implemented the product → closing of the main execution chain. GUI/Packaging acceptance is listed separately and cannot be listed above.
Isolate behavioral tests for impersonation.

## 8. Completion thresholds and pending decisions

B-013 can only be closed on a limited basis if all the above-mentioned real links are connected, the exception and recovery matrix is passed, and there are no remaining confirmed issues in the independent review.
Can't just delete `gates.length` Special judgment, only map the statement pre to approvalGate, or only repair one outer entrance, it is complete.

This narrow design has no new product/budget decisions to be selected by the user; first-applicable, automatic startup confirmation independent, one-time Task
Access to consumption, builtin cannot be weakened, and old basis is not released are all clarified here. Specific interface naming does not change these contracts.
Existing orchestrator/workflows/store large files are still module risks; newly added complex selection/basis logic should be placed in small modules.
The large file only retains the delegation and existing state machine wiring, and does not use this project for extensive refactoring.
