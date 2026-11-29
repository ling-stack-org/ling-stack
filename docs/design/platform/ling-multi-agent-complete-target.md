# Ling multi-agent complete target design

Status: active implementation target; the code main chain has been implemented in the current branch, and release and platform access control are still closed as per this article.
Owner: Ling maintainers.
Last checked: 2026-11-10, based on `origin/main@841dab4d`.
Document Type: General Design/Target Specifications.

This article is a single-target entry point for Ling multi-agent workflow enhancement. It combines safe concurrency, isolated worktree, recovery,
Templates, session Graph, total Host capacity and Experience review are placed on a product chain; specific fields, transactions and
Code responsibility remains with [Secure Concurrency Detailed Design](ling-multi-agent-safe-concurrency-detailed-design.md),
the [implementation plan](plans/ling-multi-agent-safe-concurrency-implementation-plan.md) and
[Orchestrator Advanced](orchestrator-advanced.md).

## 1. Goal

Ling should be able to split a user task into a small number of dependent work steps and execute them in parallel when safety conditions are met.
Summarize the results of each step back to the original session and allow users to understand, pause, approve, cancel, retry and resume the entire
process. The main experience the user sees is still a continuous text conversation; concurrent structures only serve as collapsed secondary views within the conversation.

The complete goal is not to add a product named `Super-agent` or create a second Agent runtime. The goal is
Let the existing Ling execution path have the following closed loop:

```text
User message
  -> Freeze workflow/template, participants, permissions, and side-effect plan
  -> Unified Host/workspace capacity admission and fair queueing
  -> Run / WorkUnit / fenced Attempt
  -> Serial execution, or parallel execution in explicitly isolated sibling worktrees
  -> Branch evidence, checks, and deterministic fan-in
  -> Candidate-only or independently approved target apply
  -> TerminalReport returns to the original session
  -> Optional Experience review candidate
  -> After user review, enter the existing skill, memory, and channel-review flow
```

To achieve the goal, the code requires that all execution entries included in the scope use the same set of owner, capacity, approval,
cancel, recovery and evidence constraints. The release reaches the target and requires the selection of Provider, Runner, and desktop packages.
and actual acceptance of the target platform, as well as review, CI, and merge completion.

## 2. User visible behavior

### 2.1 Normal conversation

- Single Agent, single step, or serial workflows continue to use the original text message flow.
- Normal completion displays only the answer and the necessary TerminalReport; no scheduling details, resource cards, or duplicate success cards are attached.
- Composer's start, continue, and stop entries continue to handle start, resume, retry, and cancel.
- Failure retains the failure fact in the session; approval uses the existing pop-up window; conflicts use the existing conflict repair window.

### 2.2 Multi-Agent or true parallelism

- The Graph is only shown if there are multiple real participants, or if there are verifiable parallel dependencies in the accepted workflow.
- Graph is embedded in the same session unit of work, collapsed by default, and remains a read-only projection after expansion.
- Graph only displays step names, dependencies, and concise status; it does not display independent detail control planes, nor does it create new execution permissions.
- Graph shares step id, status, approval and selection with list; disconnected or missing facts show unknown/stale and cannot infer success.
- Single steps, normal text replies, and workflows without parallel relationships do not display the Graph.

### 2.3 Experience review

Experience review is the entry point for refining experience candidates for settled Runs, similar to "refining reusable experience from one execution".
But it is not a switch that automatically modifies the system:

- A small entrance is reserved in the message operation area, adjacent to the Copy message; use the non-modal panel after opening.
- Autorefinement only generates bounded, traceable, reviewable memory, channel method or skill revision candidates.
- Candidates include source Run, evidence reference, scope, original skill revision, and validation results.
- When there is no evidence of successful tools, you cannot forge a verified procedure; failed/cancelled Run can only be reviewed if explicitly selected.
- User review, application, and cancellation are still handled by the existing Memory, Skill, and Channel review processes.
- Automatic policies are turned off by default; when turned on, they are still restricted by workspace policy, provider, budget, and source authority.

## 3. Runtime model

### 3.1 Four levels

| Hierarchy | Authority | Main Responsibilities |
| --- | --- | --- |
| Core | SQLite, types, invariants | workflow snapshots, Run/WorkUnit/Attempt, owner, capacity intent, approval, evidence, and migrations |
| Daemon | Host, physical execution, recovery | Resolution policy, admission, Runner/Provider/Tools, Git worktree, drain, reconcile and event publishing |
| Web/Desktop | Real state projection | Session flow, Composer, approval pop-up window, Graph/list, conflict repair and read-only setting readback |
| Learning review | Independent observation job | Generates candidates from settled evidence, does not own execution, permissions, or auto-release rights |

The workflow DAG is a business dependency graph that is frozen upon acceptance. Dynamic delegation is a sub-execution tree of a Run and cannot be rewritten
DAG or build another scheduling system. Graph is a read model of the above facts and cannot reversely issue Task, Run, Approval or Git effects.

### 3.2 Classification of side effects

| Category | Default Behavior | Allowed Concurrency Conditions |
| --- | --- | --- |
| `analysis_readonly` | Serial or wait | Host can prove read-only executor/profile and pass unified capacity admission |
| `test_artifact_only` | Serial or wait | Host only allows the artifact/scratch of this Attempt to be written, not the workspace |
| `workspace_write` | Default serial | Explicit isolated worktree, parent lock, Git coordinator, result archiving and approval protocol |
| `external_mutation` | Strictly serial | This goal is not automatically released and must be approved separately along the owning contract |
| `release` | Strictly serial | This target is not automatically released, and the release is still an independent access control |

A write execution cannot be declared read-only by a skill name, model prompt, tool list, or model self-report. When the Host capacity is insufficient
Maintain serialization or blocking, and do not lower the security level in order to increase the number of concurrencies.

### 3.3 Unified capacity

The concurrency quota represents Run/Attempts that are eligible for execution at the same time, and does not represent the number of open chats, DAG nodes, cumulative number of subagents,
token amount or fee amount. The effective upper limit is Host, workspace, channel, workflow/group, Provider, and Runner.
Intersection with resource locks; all entries share the same persistent access:

- Ordinary Run, workflow step, delegation child, approval resume, user-input continuation, native
  Both profile and automation must be bound to the exact owner/fence.
- `preparing`, dispatch-ready and actual Attempt all occupy the corresponding reservation; the entire set of resources is either obtained or rolled back.
- The Host pool uses `global.sqlite` under the canonical user storage root; workspace and Host pass intent/receipt/
  Dispatch gate/release outbox handover, without using memory semaphore to pretend to be cross-process restriction.
- Capacity is reserved when dispatch ACK is unknown, effect is not acknowledged, or physical drain is not completed; TTL, client shutdown, and interface final state cannot release it.
- The configuration is only installed by trusted hosts; the new round freezes the actual concurrency value, and configuration changes do not upgrade the old round or re-sign old approvals.

The default candidate strategies are disabled, total 4, read-only 4, workspace write 2, Provider 4, Runner 4, isolation sibling 2.
The public quarantine entrance continues to be candidate-only; the new quarantine round can only select gears 2–4 after the trusted host is explicitly enabled.

## 4. Isolate writing and result delivery

### 4.1 Planning and Execution

Freeze workflow/template version, step/participant, skill source, Provider/Runner, safety plan,
scope plan, execution root, resource keys and approval fingerprint. No real execution identity will be created before approving consumption;
After approval for consumption, only the real Run/WorkUnit/Attempt can be completed, and the approved semantic basis cannot be changed.

Each writing sibling has independent worktree, branch ref, attempt, host operation journal and evidence.
The shared Git common directory is operated serially by the Host Git coordinator; the Runner must not write `.git`, user checkout,
Other sibling, shared cache, or unauthorized external path.

### 4.2 Fan-in, candidates and applications

To complete the branch, you must have terminal, subtree quiescence, tool/effect receipt, tree capture, check results and
artifact digest. Deterministic fan-in reads branch packets in frozen order; missing packet, owner mismatch, conflict, unknown
Effect or check failure generates a structured blocker.

The public portal only generates verified candidates, and the target checkout remains unchanged. The goal of apply must satisfy:

1. Merge approval for a single, current revision;
2. clean target, expected HEAD, repository fence and candidate digest all match;
3. Host Git actor holds a one-time permit and target lease;
4. no-force fast-forward succeeds and records the intent, receipt and applied status in SQLite;
5. When there is a crash or the result is unknown, only the exact evidence will be reconciled and the Git effect will not be replayed.

### 4.3 Cleanup

Active, unknown, dirty, conflicted, pending approval, and worktrees referenced by artifacts must be retained. Only the original Attempt
Clean-only recycling can only be performed when the actual stop, effect journal convergence, branch result has been archived, and retention conditions are met.
cleanup intent/receipt/tombstone is independent of business round; duplicate, startup and reopen only observe existing intents.
No repeated physical deletions.

## 5. Recovery, retry and session continuity

| Situation | Processing |
| --- | --- |
| Failure before admission | Only release the reservation that has not been distributed this time, and retain the failure fact of Run/Attempt |
| dispatch ACK unknown | Keep the original owner, fence, capacity and effect journal; check the original execution and do not redispatch |
| Daemon restart | Restore persistent queue, intent, receipt, approval, round and evidence; no side effects due to automatic re-run on startup |
| User canceled | Disable new admissions, wait for each actual executor to drain; unknown stop cannot be written as successful or retryable |
| Branch failure | Process sibling according to workflow failure policy; do not publish successfully if required coverage is not met TerminalReport |
| retry | Triggered by the session continuation entry; first check the old Attempt stopped and live status, and then reuse the security checkpoint or create a new generation |
| Conflict repair | Read-only discovery and generation of repair plan first; separate start button to create new Run/Attempt/Approval/worktree |
| Approval recovery | Reuse the original scope, current authority and precise Host receipt; the old approval does not authorize the new generation |

Restarts, reloads, SSE reconnects and repeated clicks can only re-read the same fact. The client cannot pass polling, event callbacks or button states
Fake finalization also cannot create a second set of retry control planes next to the normal text stream.

## 6. Delivery phases and dependencies

```text
G0 Goal and contract closure
 └─> G1 Safe side effects and workspace admission
      └─> G2 Isolated worktree, fan-in, and approval apply
           └─> G3 Joint acceptance of restart/cancellation/conflict/unknown results
                ├─> G4 Template registry and authoring UI
                └─> G5 Session Graph/read model
                     └─> G6 Experience review candidate loop
                          └─> G7 Provider, packaged, platform, and remote delivery
```

| Phase | Goal | Current Status | Closing Conditions |
| --- | --- | --- | --- |
| G0 | General design, detailed agreement, implementation plan, status index consistent | Completion in this round | Document link, status and non-target consistent |
| G1 | Side effect classification, Host enforcement, workspace/Host capacity, atomic admission | Local implementation | Target execution entry regression, real link and review/CI |
| G2 | sibling worktree, branch result, fan-in, candidate/apply, cleanup | local implementation | Git/SQLite/Host/client combination acceptance |
| G3 | restart, cancel, retry, unknown, approval, conflict recovery | Local implementation and controlled acceptance | Real Provider/packaged/platform combination acceptance |
| G4 | versioned registry, compile pin, authoring UI | Local implementation and controlled browser acceptance | Real save/permission/rollback acceptance |
| G5 | Same session folding Graph, list fallback, keyboard/narrow screen/reduced motion | Local implementation and controlled browser acceptance | packaged/cross-platform accessibility |
| G6 | Automatic refining of candidates, manual review, application/revocation, source and scope | Source code has been implemented, quality and release access control are separated | Source Run, evidence and review API joint acceptance |
| G7 | Real Provider, Desktop package, Windows/Linux, review, CI, merge | Unfinished | All desensitization evidence retained in the selected release matrix |

Stage status represents only code and evidence of execution. Controlled providers, fixtures, development builds, or local browsers cannot replace
Real provider, packaged, target platform and remote delivery access control.

## 7. Current implementation responsibilities and next steps

The current code should continue along the following path:

1. Rerun Core, Daemon, Web, Graph, Templates, Recovery and Host capacity with current `origin/main` and this branch HEAD
   Directed checking to confirm that the evidence in the document still corresponds to the current source code.
2. Audit normal Run, workflow start, delegation, approval resume, user-input continuation, native and
   The real reserve → dispatch gate → SDK/engine → drain → release link of automation; when it is found that the entrance is not connected, the minimum amount is added
   Production wiring is back with TypeScript.
3. Verify `enabled=false`, 2, 3, 4, derate, restart, unknown dispatch and cross-workspace competition for each configuration gear, keep
   Ordinary workspace write concurrency is turned off.
4. Only user goals are verified for session display: ordinary text is not interrupted, Graph only appears in real parallel/multi-Agent situations and is collapsed by default. If it fails,
   Approval, continuation, retry, cancellation and conflict repair are taken over by the original session control.
5. Only after the code is stable with local acceptance, press the independent delivery action to enter the real Provider, packaged, platform, review, CI and merge.

This round does not directly declare the release completion through the document status, nor does it turn on ordinary write concurrency by default.

## 8. Definition of Done

### Code closed loop

1. Each scoped Run/Attempt can be traced back to frozen plan, owner, fence, capacity receipt and terminal evidence.
2. Any repeated start, restart, reload, SSE reconnect, timeout, and unknown ACK will not duplicate the model, tool, or Git effect.
3. Insufficient resources, insufficient permissions, scope drift, conflicts, missing evidence, and unconfirmed effects all fail closed, and the recoverable fact is retained.
4. Ordinary text sessions maintain the original behavior in serial tasks; Graph has no independent execution API; the public isolation entry remains candidate-only.
5. Experience review can only generate candidates for review and cannot automatically modify skills, memory, channels, permissions or workflows.

### Acceptance closed loop

1. The relevant units, type checking and building of Core/Daemon/Contracts/API-client/Web/shared UI/runner-pi passed.
2. Real Git/SQLite/Host/Runner's 2/3/4 stalls, approval, fan-in, apply, drain and cross-process competition pass.
3. Session, Graph, conflict fix, restart, disconnect, narrowscreen and reduced-motion scenarios passed for production web builds.
4. At least one masked real Provider Run reads back via provider check, persistent events, token usage and daemon restart.
5. The public switch can be changed only after the packaged Desktop, target platform, review, CI, PR and merge evidence of the selected release matrix are complete.

## 9. Roll back and make it clear not to do it

Fallback only disables new admissions or returns to the existing read-only projection of Graph/list; does not delete migration, evidence, candidate, approval,
unknown effect or user worktree. The accepted round continues to end safely with the original authority.

This article does not include: the second set of Agent runtime, unlimited concurrency, automatic remote merge/push/deploy, automatic approval, automatic release, universal
Model scoring or routing optimization, unvalidated artifact-only QA parallelization, automatic undo across worktrees, and putting Experience review
Become an automatic evolution system without manual review.

## 10. Related contracts

- [Ling Multi-Agent Security Concurrency Detailed Design](ling-multi-agent-safe-concurrency-detailed-design.md)
- [Ling Multi-Agent Security Concurrency Implementation Plan](plans/ling-multi-agent-safe-concurrency-implementation-plan.md)
- [Orchestrator Advanced](orchestrator-advanced.md)
- [Bounded learning review runtime](../agents/learning-review-runtime.md)
- [Ling Implementation Status Index](../governance/implementation-status.md)
