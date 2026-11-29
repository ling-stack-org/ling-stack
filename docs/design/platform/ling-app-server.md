# Ling App Server and Development Workflow

- **Status** The mainline has access to some capabilities of native transmission, Turn recovery, Verify and Federation. [Implementation Plan](plans/ling-app-server-implementation-plan.md#pending-release-conditions) records the remaining release conditions.
- **Maintainer** Daemon, Conversation, Workspace and Development Tools Maintainer
- **Implementation status verification baseline** 2026-11-22, `origin/main@469a557ee`
- **Type** Product and Architecture Contract
- **Code Anchor** [Daemon RPC](../../../packages/daemon/src/server/rpc.ts) · [Normal Session Entry](../../../packages/daemon/src/features/conversations/routes.ts) · [Goal Acceptance](../../../packages/core/src/storage/sqlite/goal-acceptance.ts)

[Protocol and Runtime Detailed Design](ling-app-server-detailed-design.md) · [Implementation Plan and Acceptance](plans/ling-app-server-implementation-plan.md) · [Agent Operating Model](../agents/ling-agent-operating-model.md) · [Integrated Detailed Design](../agents/ling-agent-operating-model-detailed-design.md)

## What users can do

Ling App Server provides a long connection to the IDE, automation client and Codex controller. They can create or access the same Ling session, submit Turns, view plans, tool executions, file changes and verification results in real time, handle requests that require user participation, and continue to observe after disconnection. Web and Desktop in the workspace can open the same Thread using the existing session interface.

Work items from GitHub Issues, Automation, or external requests may be boxed first and then the session is established. Authorized clients can view and subscribe by workspace and work item from the moment they are in the box. In the same workspace, portals that clearly point to the same authorization target share the default work item and first dispatch, and each retains the source receipt. When a Thread is associated, session references and content are projected according to the Thread's authority. [Source Merge Rules](../agents/ling-agent-operating-model-detailed-design.md#32-work-item-target-identity) · [Work Item Subscription and Playback](ling-app-server-detailed-design.md#231-native-subscription-scope-of-work-item)

Development tasks start with an acceptable goal. Ling reads the repository contract, modifies the code within the managed worktree, verifies the current changes with actual running results, and then reviews them with independent context. Tasks can be stopped at the authenticated stage and handed over to a new session. The entire chain uses the same execution, permissions, and evidence rules across normal development sessions and external clients.

[Ling Server Connectivity](../integrations/ling-server-connectivity.md) provides device pairing, signaling, and relay. The coordinating host in [Ling Device Fabric](../integrations/ling-device-fabric.md) maintains the cross-device task graph, while each device execution host manages its own authorization and evidence. App Server controls agent sessions on the working host; that host's Daemon authorizes and executes project WorkUnits. The cross-device task graph can consume project evidence through authorized project WorkUnit references.

## Architecture and Owners

```mermaid
flowchart LR
  Client["IDE or self-built controller"]
  Codex["Codex"]
  Bridge["Ling control client or MCP bridge"]
  Server["Ling App Server"]
  UI["Ling Web / Desktop"]
  Daemon["Ling Daemon"]
  Runtime["Thread / Turn / Run / Workflow"]
  Authority["Workspace / Worktree / Approval"]
  Evidence["Events and delivery evidence"]

  Codex --> Bridge
  Bridge <-->|"Bidirectional JSON-RPC"| Server
  Client <-->|"Bidirectional JSON-RPC"| Server
  Server --> Daemon
  UI <-->|"Existing session API"| Daemon
  Daemon --> Runtime
  Daemon --> Authority
  Daemon --> Evidence
```

| Owner | Responsibilities |
| --- | --- |
| App Server Protocol Layer | Transport, version handshake, caller identification, request correlation, subscription, and playback. |
| Session Entry | Receive user input, select normal Turn or intervention path, and submit observable processing receipts. |
| Daemon and Runtime Supervisor | Manage execution, work tree binding, tool permissions, approval, cancellation and recovery. |
| Workspace storage and evidence projection | Provides persistent sessions, control plane cursors, Run events, approvals and artifacts. The client obtains the final state from these owners. |
| Validation and review services | Produce attributable inspection records and findings on the same candidate change to Goal acceptance and existing reporting interfaces. |

The App Server target protocol is standard JSON-RPC 2.0, with support for stdio JSONL, native Unix sockets, loopback WebSockets, and authenticated WSS. Daemon runs protocol and session services. The CLI provides process entry and transport adaptation. Existing HTTP/SSE with `/rpc/stream` continues to serve existing clients according to its contract. Sessions, permissions, and SQLite state are managed by the same daemon.

## Development workflow

| Stages | Product Behavior | Verifiable Results |
| --- | --- | --- |
| Open project | Confirm workspace, worktree, dependencies, permissions and model capabilities. Load the actual applicable project description in the known tasks directory. | Sources, rule summaries, valid configurations, baselines, and available validation recipes. |
| Accept tasks | Define scope, constraints, budget, and acceptance terms with Plan and Goal. Clearly define the impact of the change and the verification to be run. | Accepted task version and plan, confirmed decisions and pending issues. |
| Implementation | Normal code Turn retrieves, edits and tests within the bound worktree. When fixing bugs, save recurrence and regression evidence, and display reasons and verifiable progress when prerequisites are missing. | Can review diffs, tool actions, and approval records. |
| On-the-fly additions or changes | Progress queries are answered at any time from submitted results. Ordinary follow-up messages are queued persistently. The user can direct the current Turn when supported by the Runner, or change direction after explicitly interrupting. Explicit requirement changes suspend new admissions for the affected steps until confirmed by Plan revision. | Displays the current progress, input queued or accessed current Turn, changes to be confirmed and original execution receipt. |
| Validation | Run targeted checks by the repository's claimed path and scope of influence. UI/runtime changes use project-approved real launch, browser or platform validation recipes. | Check results, logs, assertions and necessary products corresponding to candidate changes. |
| Review and Fix | Code review runs in a separate read-only context using candidate diffs, original acceptance items, and baseline rules. After revision, re-judge whether the evidence is applicable to the new changes. | Discovery, disposition, and current validation coverage with path and line numbers. |
| Delivery and handover | Goal audits examine current candidates and evidence item by item. PR checks bind the actual tested head, integration result, or merge queue grouping. Incorporate the use of repository protection that enables verification of evidence at the time. Tasks can also save progress and hand them over to new sessions. | Target status, applicable checks, delivery receipts, blocking reasons, or next steps to take over. |

** Completed three-tier fact.** Turn ends indicating that the execution process has reached the end. An acceptance pass indicates that the current candidate meets the stated evidence conditions. PR merges, release installs, or deployments are each confirmed by the respective receiving system.

### Project default capabilities

| Capabilities | Design |
| --- | --- |
| Project instructions | Use `AGENTS.md` as the shared entry, limit the scope of application by directory, and provide explicit Claude Code rule adoption methods. The source is displayed in Thread, and the actual version used is recorded in Turn/Run. |
| Initialization and Diagnostics | "Initialization Project Engagement" drafts reviewable patches from README, scripts, and CI. Project diagnostics reuse `ling-stack doctor`, which explains command conflicts, missing recipe items, index ranges, environment unavailability and repair suggestions. |
| Verify | "Verify this change" uses a trusted repository to check and run the recipe and bind the results according to the candidate. The existing skill recording mechanism can be used to form a team draft for acceptance that has been passed. |
| Bug fixes and simplification | Reuse the execution entries of `investigate`, `implement` and `qa`. Bug fixes focus on behavior reproduction, minimal fixes, and regressions. Simplify the repetitive logic and redundant abstractions that focus on the current changes, and make changes through the normal writing process. |
| Code Navigation | Reuse Host-managed TS/JS code intelligence and command diagnostics. Package boundaries, dependencies, and ignore scopes are specified in the results. Native components provide verification using the corresponding platform's compilation and execution tools. |
| Review | Reuse code review workbench and immutable diff. Priorities are determined by repository review rules on the baseline, in conjunction with the project's deterministic checks. |
| Collaborative Deliberation | Initiate proposals, challenges, and votes on-demand within development work items. A shared evidence board collects comments, inspection results, and decision records corresponding to current plans or candidate changes. Evidence and open disagreements can be viewed from the session. |
| Agent collaboration rhythm | Provide briefings to Agents participating in tasks based on start of work, stage acceptance, blocking, and review events. Supports parent-child messages, peer Q&A and handover receipts. Projects can configure daily or weekly rounds for designated work items. |
| Handoff | Generate handoff with persistent goals, confirmed decisions, worktree, current candidates and inspection results. For new sessions, the version and status are checked first, and then the work that can be continued is determined. |

Project documents and skills explain project practices. Execution of actions is authorized by the Daemon's workspace, tools, commands, sandbox, and approval rules. Hooks reuse existing trusted configuration and execution boundaries, making them suitable for invoking deterministic checks. Viewable plans, actual tool receipts, and verification results provide diagnostics for long tasks.

The main agent can suggest initiating review of plans that still have substantial trade-offs. Projects or accepted Workflows can be pre-authorized to start automatically at designated checkpoints. Workflow arranges proposals and challenges. When voting is required, the Daemon counts the votes according to frozen rules, and the authorized decision-maker records the choices and reasons. Verify, Review, Approval and Delivery each verify actual evidence. A shared evidence board is also used for daily troubleshooting and cross-session handoffs. [Deliberation and Sharing Evidence](../agents/ling-agent-operating-model.md#61-deliberation-and-shared-evidence) · [Collaboration Rounds and Messages](../agents/ling-agent-operating-model.md#63-coordination-cadence-and-agent-messages)

### Work trees, parallelism and recovery

Development writes use a standalone worktree. A write-based Fork records the source Turn and creates a separate worktree where readers can subscribe to the same candidate. Cross-session handoffs check candidate identity and current write owner. When conflicting with changes made by the user or another writer, the interface gives the current differences and retained artifacts.

Long-term goals are advanced according to work segments with independent acceptance conditions. After the model context is compressed, Run retains the original task anchor and takes over the session to reconstruct the context from persistent conditions, recent work, and evidence. Reuse the budget, pause, and blocking mechanisms of the Goal and execution loop when repeated failures occur and new evidence is lacking. Parallel tasks follow existing Workflow and controlled delegation configurations, and independently running products have their own candidate status. Verify and authorize via existing merge or patch application paths during merging.

Information added by the user midway is recorded from the same session entry as the source and receipt. When changes need to be made to the accepted scope, Ling displays the pending Plan revisions, affected steps, and applicable evidence. The original execution owner checks the in-progress actions and unaffected work can continue. [Input contract during operation](ling-app-server-detailed-design.md#211-new-messages-and-change-requirements-during-operation)

## Codex control Ling

Ling provides App Server and typed control clients. Out-of-the-box Codex View progress by cursor and control approved Ling tasks via MCP or companion CLI. When you need to send instructions to Codex and Ling at the same time and continuously observe the progress of both sides, the programmable control host connects to the Ling App Server and Codex App Server respectively, and displays the push in its own task view. Codex Turn, which supports in-transit guidance, can receive authorized brief citations of evidence. Ling Web or Desktop can also directly display the real-time progress of the same Ling session. [Control Host Contract](ling-app-server-detailed-design.md#35-codex-control-host)

Codex roles can be initiator, collaborator, or observer. Actual permissions are determined by the workspace and Thread scope granted by the user, and the Actor name submitted by the controller is for display only. In-session approval is handled by the user interface with decision-making authority, and trusted clients can submit the user's explicit decision back for approval. The controller can read the pending approval status, suspend the Goal that is allowed to be managed, or terminate the Turn that is allowed to be controlled.

The mainline already has two Codex call entries that need to be distinguished. The old [HTTP Adapter](../../../packages/daemon/src/runtime/adapters/codex-app-server.ts) calls `session/run`. Native [Codex Live Client](../../../packages/daemon/src/runtime/adapters/codex/live-client.ts) is the two-way client responsible for **Ling calling Codex**. App Server supplements the server side of**external controller calling Ling**.

## Acceptance conditions for officially using Ling to develop Ling

The following acceptance uses the same candidate version to record the corresponding environment, commands and evidence.

- Complete the subscription of work items into the box, associated sessions, continuous event collection, submission of explicit intervention during runtime, user approval, disconnection completion and final state verification from the external client. If the cross-stage task verification user changes the plan midway, the affected steps will continue according to the newly accepted version.
- Recovery and handover retain the original acceptance conditions, work tree identity, confirmed side effects and pending approvals, and executed actions can be traced from the record.
- Inspection results and independent review of current candidates throughout delivery. Failure, not running, missing environment and unknown execution each have actionable feedback.
- Use real providers to complete reproducible bugs, web interactions, and cross-module tasks involving interruptions or handovers, and record manual corrections, constraint omissions, and behavioral acceptance results.
- Publish using documented system and client combinations. Daily self-research uses the stable control terminal, candidate worktree and independent running directory. The candidate code can be opened or taken over on the stable terminal.

The mainline [Framework Assurance Program](plans/ling-framework-complementary-implementation-plan.md#1-deliver-conclusion) records offline verification and admission status for F3-B real pilots. The delivery of new protocols and development workflows, task acceptance using real models, and installation package verification are recorded separately according to the implementation plan.
