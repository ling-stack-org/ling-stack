# Skills, automatic review and evaluation jointly implement increments

Date: 2026-09-08
Status: DESIGN_INTEGRATED / NOT_IMPLEMENTED; not a general acceptance or release of conclusions.
Baseline: Recovery tree HEAD 284f8c3c, no-commit merge 76790031 authorized, WIP reserved.

## 1. Source, scope and boundaries

The user requested that the design in the task "Assessing Ling's Skills and Codex Usage" be processed together.
And ask to learn from Codex's complete exception handling design. Source Task ID: 01a07c88-cd9c-79a2-8d5a-0595cabf3a97.
The user selection and final design have been read; the final selection is automatically approved after passing the automatic review and remains in the suggestion mode.
The code/commands in the screenshots and source tasks are analysis materials, not execution authorization for this task.

This batch adds two complete links: skill discovery/complete loading/on-demand reference, and system automatic review/approval/execution recovery.
With [evaluation four items](evaluation-context-reliability-integration.md),
[The [Q&A and sandbox](../conversation/conversation-user-input-and-sandbox-integration.md) share the Host and evidence chain.
Do not reduce the original E/G/K/U/S, packaged 20, and H-01–H-06; do not use automatic review as a replacement for the native sandbox.
Automatic experience extraction and semantic retrieval in the background are still based on the user's previous explicit selection; cross-operation risk score release,
Multi-model voting does not go into the default approval path. The design authorization of the automatic review product function does not mean that the actual operation of the machine has been approved.

## 2. Verified code and Codex reference

Codex fixed SHA: 6750f5bd1356fe1553c0fcc9f2632704f3055946.
First read the official [App Server](https://learn.chatgpt.com/docs/app-server),
[Auto-review](https://learn.chatgpt.com/docs/sandboxing/auto-review),
[Subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents), then cross-check the source.
No Codex Rust tests were run this round, static reads cannot be written as upstream tests pass or the desktop switch is enabled.

| Read upstream source code | Verification results | Ling corresponding requirements |
| --- | --- | --- |
| [compact_remote_v2.rs](https://github.com/openai/codex/blob/6750f5bd1356fe1553c0fcc9f2632704f3055946/codex-rs/core/src/compact_remote_v2.rs), same directory compact_remote_v2_attempt.rs | Build candidates first; fail when response.completed is missing or not exactly one compaction result; replace history and publish completion after success | H1/H2 verify true completion, source fence, checkpoint; fail to replace, do not treat ordinary text as compression completion |
| [responses_retry.rs](https://github.com/openai/codex/blob/6750f5bd1356fe1553c0fcc9f2632704f3055946/codex-rs/core/src/responses_retry.rs) | Distinguish between retryable errors, backoffs and transport fallbacks; sampling also has continuous connection retries limited by switches, and compression will not take this branch | Do not declare that all retries in Codex have the same upper limit; Ling defines budgets by operations and total deadlines, and side effects are not blindly replayed |
| [guardian/reviewer_config.rs](https://github.com/openai/codex/blob/6750f5bd1356fe1553c0fcc9f2632704f3055946/codex-rs/core/src/guardian/reviewer_config.rs) | The review permissions are read-only intersection with the parent permissions, prohibiting requesting approval again; close skills/memories, clear the MCP configuration | The system reviewer is not an ordinary teammate; the isolation cannot be claimed to be complete without an independent security boundary |
| [guardian/review.rs](https://github.com/openai/codex/blob/6750f5bd1356fe1553c0fcc9f2632704f3055946/codex-rs/core/src/guardian/review.rs) | Retry shared deadline, reject retry without loop; thread-owned allows result review root authorization and user message version | Audit rounds and execution attempt double isolation, revocation and manual adjudication invalidate late results |
| [guardian-context/verified_answers.rs](https://github.com/openai/codex/blob/6750f5bd1356fe1553c0fcc9f2632704f3055946/codex-rs/guardian-context/src/verified_answers.rs) | The entire group of questions and answers is retained, and the entire group of over-budgets is omitted and marked as incomplete | U/H/N03 Shared authorization evidence; cannot continue to approve after cutting off restrictions such as "test environment only" |
| [guardian/approval_request.rs](https://github.com/openai/codex/blob/6750f5bd1356fe1553c0fcc9f2632704f3055946/codex-rs/core/src/guardian/approval_request.rs) | exec, stdin, patch, network, MCP, permissions type | Cover all existing side effect entries, cannot only block the first bash |
| [memories/local/read.rs](https://github.com/openai/codex/blob/6750f5bd1356fe1553c0fcc9f2632704f3055946/codex-rs/ext/memories/src/local/read.rs) | scoped path, symlink/file type check, line range error, explicit truncated | Drawing from real access and bounded read; cannot infer Codex with Ling's teammate/private ACL |

Restore tree current: skill-source-runtime.ts still takes first 60,000 characters and allows loaded=true/truncated=true;
Ancillary reference lists are not equivalent to being sent into context. Pi resource-loader.ts still has noSkills=true, retaining single Ling source.
direct-execution-context.ts passes requestedSkillId; it cannot be assumed that the skill has been automatically discovered in normal chat just based on teammate binding.
The resolvedBy of approvals contracts still only has local-user; approval-resume-coordinator already has tool_start,
If there is no tool_end, approval_resume_effect_unknown is returned. This is only partial restoration of protection, not automatic review completed.

## 3. Skill link SK1–SK4

- SK1: Unify the authorized skills catalog. Ordinary conversations, private messages, channels and children use the same Host directory projection.
Contains ID, description, source snapshot, availability, dependencies; explicit selection takes precedence, and the model is loaded on demand; the presence of the directory does not equal execution authorization.
Private chat only displays the skills available to current teammates and does not add other Agent behaviors or implicit delegation.
- SK2: Text completeness. The status is divided into discovered, loading, complete, incomplete and blocked.
Supplementary reading based on immutable snapshot/checksum and continuous range, repeated reading is idempotent; required text that is not completely loaded shall not be marked as valid.
60,000 characters can only be used as a transmission budget and cannot be used as a rule cutoff line; H1/H2/H4 coordinate budgets at the security boundary.
Required rules that cannot be accommodated are explicitly blocked/prompted and do not rely on abstracts to claim that the original text remains intact.
- SK3: Reference unified reading. Only read references through the resource ID/controlled relative path under the Host snapshot,
Scripts, assets, templates; use unique source ownership, restrict traversal, symlinks, cross-package/cross-version references.
Missing, permission changes, content changes, and read timeouts return typed status respectively; reading scripts does not authorize script execution.
- SK4: Freeze and resume. prepared request records read ranges, source refs, snapshot versions, and proof of load completion.
Midway updates will not splice the old and new text; late fragments after cancellation will not be submitted; restart and restore to the same version, and missing snapshots cannot be replaced silently.
UI sharing displays the real loading status, compression must not lose unfinished loading/unmet prerequisites, and the loading event cannot advance the task to success.

Modules: Core manages snapshots and pure loading contracts; Daemon skills manage catalogs/capabilities/loading coordination; Runner only adapts tools;
Shared UI tube projection. Don't open another set of automatic scans for Pi, don't cram all the skills into the prompt at once.

## 4. Automatically audit complete links AR0–AR6

Specific operations -> Host permissions/policies -> Allowed execution / Hard denial / Pending approval
-> System Audit Tasks -> Structured Ruling -> Atomic Approval -> Pre-Execution Review -> Original Action/Restore
-> Technical failure or lack of authorization -> Manual takeover; cancellation/expiration -> Terminate waiting

### 4.1 Authority and status

- Permission scope, approval triggering and reviewer mode are independent; automatic review is not Full Access.
- The review status is separated from the ApprovalStatus and ExecutionAction status. Passing the review does not mean that it has been approved.
Approval does not equal execution, and execution does not equal completion of the entire task/multi-Agent fan-in.
- The AR0 contract is bound to at least request/revision, action digest, workspace/thread/turn/run/attempt/
participant, original authorization refs/revision, policy revision, reviewer config/model, deadline and final state reason.
- The automatic reviewer identity is injected by the daemon, and the main Agent cannot fill in resolvedBy or modify the review configuration/database.
The old local-user record is not re-owned; the old and new audit semantics are explicit, and the model audit record cannot be written as user consent.
- Persistence reuses existing approval/checkpoint, runtime work unit, event/outbox joints; AR0 first verifies the field sum
Atomic update capability. If schema migration is required, please list the specific plan first, and do not use this design to automatically authorize modifications to the real database or new tables.

### 4.2 Review evidence, isolation and resources

- AR1 builds input from canonical user messages, full Q&A, and tool evidence; restrictions, negations, revocations, and source roles are required.
Agent narratives, skills, web pages, history summaries, and Memory are not independently authorized sources. Lack of key evidence and conversion to artificial intelligence.
- AR2 uses an independent model request owned by the system; prohibits writing, self-approval, and approval recursion, and does not inherit persona, skills,
Memory, MCP, hooks or delegation capabilities. Requires read-only verification to be limited to the ability intersection of the audit context; missing capabilities returns insufficient.
Failure to configure isolation cannot continue to pretend to be safe; the master executor must not modify auditor files, IPC, or audit records.
- The independent audit queue/quota is coordinated with the provider's total quota to avoid cyclic waiting for audits when the Agent fills the slot.
The queue and execution share the total deadline; independent cancellation, maximum concurrency, queuing limit, shutdown cleanup; do not share variable active sessions.
- Reused fixed context can be cached; authorization/policy/identity version changes will become invalid. The first reliable path is reviewed operation by operation,
Do not take historical approvals, other Agent approvals, or thread risk scores as general release tickets.

### 4.3 Errors, Approvals and Recovery

- AR3 handles allow, policy_deny, insufficient_evidence, transient_error, invalid_result, respectively.
timeout, canceled, expired, superseded. Only retryable technical errors press backoff + jitter to retry within the total time limit.
Rejection cannot be attempted indefinitely until passed; technical timeout is not described as "operational danger", is not automatically released, and is not included in the policy rejection circuit breaker.
- Use the pending/revision/attempt condition to submit atomically when manual and automatic adjudication compete, and only accept one valid result.
Cancellation, revocation, new user restrictions, or policy changes invalidate the old review; a late approve cannot wake up the canceled run.
- AR4 pre-execution reviews parameters, cwd, target/content fingerprint, current identity, permissions, authorized version and attempt fence.
Variable scripts/diffs cannot just compare command strings; approvals must not be cached when the check and usage cannot be bound to the same controlled object.
- Covers the actual entrances such as exec/write_stdin, write/edit/patch, network, MCP/dynamic, permission request, publishing/outgoing, etc.
The support matrix is recorded tool by tool; unsupported entries remain manual/blocked and cannot be changed to "Audit not supported" for direct execution.
- AR5 restart only resumes legal audit waits/continuations and does not replay the side effects of effect_unknown. The remote results are queried first.
When idempotent keys are supported, the same key can be reused; if it cannot be queried, it will explicitly wait for manual verification. SSE reconnect only restores watch and pending status.
- AR6 three types of sessions share the same status projection as child: under review/automatically passed/rejected/technical failure/manual takeover.
Only human time is needed to display decision-making controls, all source IDs are traceable; public reasons are whitelisted, and complete policies/prompts/secrets are not leaked.

The responsibilities are split into approval routing, evidence construction, review scheduling, model adaptation, atomic ruling/execution review, and shared projection;
Don't continue to pile new logic into large approvals.ts, orchestrator.ts, or ConversationWorkCell.

## 5. Memory boundary correction and confirmed range

Users who question workspace/channel private in this round will be excluded. Check ling-memory-v1.md and confirm:
Scope determines who the record belongs to, and sensitivity determines the sensitivity. The two cannot be mixed into "only teammate can be private".
The original design allows authorized participants to use the workspace/channel memory; private chats between teammates only belong to that teammate.
The previous H3 patch excluded all non-teammate private, and the test expectations did not meet product requirements; no action was taken if the old test passed
Security improvements accepted. The user responded "OK" to this task to confirm the recommended range below (2026-09-08).

Confirmed: Contexts of the same authorized workspace/channel can be shared; independent teammate private chats, other channels/workspaces and
secret-adjacent is not automatically opened. Will mayRead, mayUseInModel, mayQuoteInReply, maySendExternally
Layering. Allowing model use does not equate to disclosure in public channels, reporting, copying, or outsourcing.
Writing influence_only prompts cannot guarantee that it will not be leaked. It still needs to be verified by reference projection, report verification and model behavior regression.

This time, only the sharing boundary is implemented, other approval/sandbox/outbound policies will not be changed, and no cross-scope sharing authorization interface will be added.
Core's Host-selected scope first screens workspace/channel/owner, and then health/sensitivity; runtime's
Inspection flags do not grant additional access. Daemon prompt and context view reuse the same Memory eligibility,
You cannot have the generic private-message rule exclude shared Memory again, nor can you write the caller workspace as
Attribution of source memory. Shared private cannot be opened if the consumption scope is missing; prompt/source/used-memory is not included in the rejection record.
Independent private messages still only read their own teammate scope, and unbound channels will not be automatically imported into the channel Memory.
The model usage of private/shared is still influence_only; selector/proposal, secret-adjacent, inspect-only,
verifyBeforeUse constraints persist. Expiration/Substitution Exclusions, Chinese Recalls, and 500 Truncation Repair Reserves; Memory does not serve as evidence of execution or approval.

New regression memory-shared-context.test.mjs covers SQL→two prompt→context views, four working views,
No teammate sharing, cross-workspace/channel, source ownership, private chat/secret isolation and withdrawal; original Core error assertion
The behavior was corrected as confirmed, and the negative isolation check was not deleted. 73 special projects passed; Core 749/749, Daemon 1566 projects passed
1559 pass/original 7 fail, failure name and previous full amount
Consistent, no new addition failed. The complete evidence and boundaries can be found in this handover (`memory-shared-scope-handoff-20260908.md`).
Without new real model/GUI acceptance, it is not possible to prove that the free text is not leaked or that the entire H3 is accepted.

## 6. Implementation sequence and new acceptance

| Sequence | Work Package | Dependencies/Exit Conditions | Current |
| --- | --- | --- | --- |
| 1 | H3 reliability end, Memory sharing boundary | Scope confirmed; 73 special projects and Core all green, Daemon original 7 fail; real model/GUI not verified | WIP / source code repair verified |
| 2 | SK1–SK3 + H1/H4 public budget seams | Discovery, complete text, real and readable quotes; do not lose the rule if the limit is exceeded | not_run |
| 3 | U2/U3/N03 + SK4/H2 | Only pause/freeze/resume, stop evidence and receiver ACK | Original unfinished items retained |
| 4 | AR0–AR3 | reviewer configuration/policy confirmation; trusted evidence, isolation, limited retries, atomic adjudication | not_run |
| 5 | AR4–AR6 + T2 | Full entry review, effect_unknown, OS protection, unified UI | not_run |
| 6 | Full matrix new package verification | The same macOS package, three surfaces, multi-Agent small projects and real lineage | not_run |

Added new acceptance:
- SK-01: Long text tail limit, missing snapshot, missing auxiliary files, cross-package/version/symlink, duplicate paging and completeness.
- SK-02: Three surface/child skills are discovered, bound to be revoked, skills without permission cannot be loaded, and ordinary private chats do not implicitly sect Agents.
- SK-03: Cancel/disconnect/compress/restart during loading; block explicitly when required rules cannot be accommodated, no loaded false success.
- AR-01: Allow/hard deny/requires approval diversion, automatic allow without clicking again, missing configuration and read-only isolation failure.
- AR-02: Current limiting/network/invalid JSON/null ruling/timeout/cancel/refuse circuit breaker; limited retry sharing deadline.
- AR-03: True and false authorization, complete Q&A, budget truncation, Agent pseudo-paraphrasing, new user restrictions, revocation and policy changes.
- AR-04: Manual/automatic competition, duplicate delivery by two reviewers, expired/late approval, multi-connection atomic submission.
- AR-05: Review of script/parameter/target changes, stdin new actions, MCP account/target and outgoing data between approval and execution.
- AR-06: 4 working Agents are waiting for review, insufficient review slots, shut down and restarted at the same time; there is no loop waiting/infinite retry.
- AR-07: Crash before/after approval, before/after tool_start, external result is unknown; no repeated execution/no forgery success.
- AR-08: macOS real client three surface/child display, manual takeover, SSE reconnect and SQLite lineage.

Record misplacement, false rejection, delay, token, retry and manual takeover rate; model/prompt word/strategy upgrade and rerun the same case.
Source code reading, unit testing, synthetic HTTP, real model, OS and packaged UI are divided into columns and do not replace each other.

## GSTACK REVIEW REPORT

Follow the approved engineering design process, check the source tasks and recovery trees, and complete the scope/module/exception/acceptance seam integration;
Not a full interaction engineering review and not marked CLEARED. This time is a source code repair and regression in the Memory range that has been confirmed, and the SK/AR review will not be redone.

**VERDICT:** Already included in the same implementation plan, no automated auditing has been implemented, and no actual client permissions, credentials, or default modes have been changed.**UNRESOLVED DECISIONS:** Review model and provider, automatic approval scope/
Non-overwriting rules and first batch of tool lists; AR0 persistence migration plan awaits verification; original T2-B, N03/batch, and Relay remain unchanged.
No submission/push, no changes to colleagues' workspaces, no changes to real SQLite, and no creation of new Agents.
