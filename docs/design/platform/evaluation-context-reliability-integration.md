# Evaluation of contextual reliability: Four joint implementation designs

Date: 2026-09-07
Status: DESIGN_INTEGRATED / PARTIAL_IMPLEMENTATION. H1-A has been verified, H3 retrieval/citation WIP has entered full regression, and the private strategy needs to be re-examined; the complete four items, model and GUI acceptance have not been completed.
Baseline: Restore branch HEAD 284f8c3c, authorized main 76790031 as no-commit merge; retain all WIP.

## 1. Scope and existing capabilities

The user is first asked to complete the six items together, and then selects "the four items are merged, and the enhanced items are placed later" in the structured question. This document is last
Confirm execution: H1 session summary failure handling, H2 single long run compression, H3 Memory correctness and freshness,
H4 tool result budgets are fully implemented and accepted in this batch. Automatic experience extraction, semantic retrieval implementation and evaluation post-processing in the background.
Do not claim Chinese lexical recall as semantic retrieval, and do not claim the existing candidate interface as background automatic learning.

This design is entered from [Q&A and Sandbox Joint Project](../conversation/conversation-user-input-and-sandbox-integration.md)
[Typed Transcript master plan](../conversation/plans/conversation-codex-style-transcript-implementation-plan.md); do not renumber it
Implementation sequence up to packaged acceptance, U/T/G/K cases, without reducing original packaged 20 cases and U-01–U-10, S-01–S-06.
Q&A full recovery, N03, batch, and native sandbox are still independent completion thresholds.

Checked reuse points:

- conversation-summary-coordinator already has structured results, source fence, summary checkpoint, and budget strategy.
The original single-flight wrapper for channels/messages returns void, swallowing results and exceptions; H1-A has been extracted as retained
An independent module of the result, the hard caller has not yet consumed the result to form a budget gate or public observation state.
- Currently runner-pi/adapter uses Pi 1.1.0, memory Session, compaction.enabled=false. 0.84.4 later in this article
They are historical SDK life cycle verification records of the corresponding dates and do not represent the currently installed version.
SDK manual compact first aborts, it cannot be called directly on active execution and then assumes automatic continuation.
- memory-retrieval-store fetches the most recent 500 entries before scope/relevance filtering; the entire Chinese sentence is segmented by spaces and punctuation.
There is MemoryReview, verifyBeforeUse, self-improving validUntil/supersededBy and scope projection.
- unified-exec already has a preview/production byte limit, and tool hydration has a tool schema budget.
The schema budget is not equal to the actual tool result budget; the output entries of read/search/exec/MCP/dynamic need to be unified.
- MemoryRetrievalProvider and consolidation candidate review already exist. This batch will be retained and no new services will be created.

## 2. Common contracts and module boundaries

canonical items / Memory -> Host scope and qualification filtering -> Session summary and request budget
-> immutable prepared request -> Pi single execution and bounded tool results
-> Atomic RunEvent / ExecutionAction -> shared projection -> Three types of sessions and children

Ling holds history, authorization, frozen input, recovery decision and completion facts; Pi Session only holds the current model execution context.
Compression changes the input projection, does not modify history, does not advance non-existent completion evidence, and does not change contextSegmentId or UI batch.
The compression, cancellation, mandatory pause and approval of the same run/attempt use the same Host owner/fence, and do not build a separate state machine.

- Core: scoped Memory queries, health qualifications, read-only snapshots, and durable checkpoints; model-free calls.
- Daemon context-processing: digest coordination, budget review, and failure policy; messages are wired only.
- Runner Pi: SDK adaptation, usage/lifecycle, tool boundary suspension; does not determine authorization, history or business end state.
- Daemon tool-results: products within permissions, output budget, on-demand reading; reuse existing artifacts/capabilities.
- Contracts: Versioned budget/compression observations, source refs, and whitelisted public DTOs.
- UI: The same contextCompaction renderer and state projection, do not write summary logic in each of the three surfaces.
- Tests: pure strategy, ad-hoc SQLite, real SDK simulated transport, Host integration, real model, and packaged layered logging.

The new event fields can be traced back to at least workspace/thread/turn/run/attempt, source refs, policyVersion,
Trigger reason, estimated/measured usage, result status and security reason code; do not keep original exception/prompt/secret
Put into public SSE or copy. Summary events without Run cannot forge runId; attribute along existing context checkpoint.

## 3. H1: Summary Results, Failures and Budget Gating

Single-flight returns original structured results; merges concurrency according to database/thread/segment, and does not swallow exceptions.
Timeout and cancellation must end the real generator, and late results after timeout must not be submitted; cleaning only deletes its own flight.
Normally completed does not directly indicate executable: reconstruct the currently authorized projection and prepare the request in the final
Review budget after including system/tools/reserved output. Replan when source fence changes and do not overwrite old snapshots.

The soft threshold only triggers background maintenance; it is allowed to continue when this input can be accommodated, and maintenance failure is recorded.
The hard threshold requires trying to compress and review it first, which is not directly equivalent to the absolute capacity of the model; it is explicitly displayed when it fails but the input can still be accommodated.
degraded, cannot be reported as compressed. When the budget is eventually exceeded or the budget cannot be determined, it is explicitly blocked and blind requests are not continued.
generator unavailable, generation failed, checkpoint failed, source conflict, cancelled,
No eligible prefix has distinguishable results; no eligible prefix cannot be regarded as not requiring budget checking.
Do not retry compression infinitely, do not delete active work, pending/approval, and unresolved constraints to force target ratio.

## 4. H2: Pi compression and recovery of a single long run

For projection, provider admission, and Host seal rules for literal freezing tasks, see
[the frozen task constraints after Run compaction](../conversation/run-compaction-task-constraints.md). A summary may preserve field names but still loses the original structure;
It cannot be considered that the original task has been completely retained just because the keywords appear in the abstract, nor can product errors be attributed to amnesia.

First use the installed Pi SDK to conduct a test with a real life cycle to confirm the triggering of automatic compression, security boundaries, error propagation and
Tool call/result pairing; only start adaptation after passing. Manual compacting is not performed concurrently when active tools, approvals, or mandatory responses are suspended.
Before and after usage and SDK lifecycle enter Host typed evidence; SDK flag completed is not considered as task success.

This round of prepared request will not be rewritten due to compression. Host saves compression source event water level, model/strategy version, summary reference,
usage and necessary continuation lineage; the complete Pi Session must not be copied as canonical history.
Compression must not lose current goals, constraints, outstanding tool pairs, pending/approval associations, and searchable evidence refs.

daemon restart resumes from Host submitted checkpoint; if there is no safe checkpoint or external side effects are uncertain,
Explicitly blocked, do not recreate success from any assistant text, do not rerun completed commands. Continue to re-verify permissions and fence,
Share the unique successor and freeze input with U2/U3/N03, and do not create a second set of restorers.

### 4.1 Progress level for continued execution after compression (Added on 2026-09-28)

The SDK can continue model requests and tool calls after a `compaction_end`. Just rely on the "latest compression checkpoint"
Unsafe to restore: If a subsequent tool completes and the daemon crashes, the old SDK view will regenerate and execute the tool.
The current recovery link first checks the facts after checkpoint according to RunEvent sequence paging; except for the same installation event,
Any subsequent progress is returned except for internal snapshot references and `turn_end` with no new model content
`checkpoint.effect_unknown`, not replayed. This is **Security Access**, not a full H2 recovery.

2026-09-28 Continued implementation: Before the next provider request, the Runner hands the installed SDK model view to the Host;
Host Check New `tool_start/tool_end` Pairing, Pending Approvals/Issues/Command Writes, Run/Attempt fence,
After adding the predecessor view prefix, permission fingerprint, and source water level, submit the new view as a sealed progress artifact to
The existing `run_compaction_checkpoints`, `sourceEventSeq` is the last RunEvent water level of this round.
Recovery only reads the latest committed checkpoint and checks predecessor, digest and tool events one by one;
It still fails closed when there are subsequent operations but missing matching views, cancellation/failure, or inconclusive evidence. Verified by Host
Daemon recovery allows the new Attempt to take over the old Attempt's checkpoint, and any Attempt cannot take over on its own.
Post-recovery read of the real Pi SDK, SQLite progress commit before second model request, and subsequent restart without replay completed
The tool has been directional tested; **This is still not the acceptance of the entire H2/H-02/H-05**, complete after the automatic compression is triggered
Long tasks, multi-tool failure/cancellation and packaged GUI still require joint validation.
The failure of the built-in read-only `read` can be entered into the progress checkpoint as a closed error result to allow the model to be corrected;
A failed consequential tool still returns `checkpoint.effect_unknown` when it cannot prove that there are no partial side effects.

The long-term goal of H2 is to save new Host-owned progress at the end of the tool round after each compaction
checkpoint: Accurate model view using SDK installed, recently completed tool call/result pairing, Run/Attempt
fence, source event sequence, policy/model/context identity, workspace provenance water level, and previous
checkpoint reference. CAS submission only when all tool results, approvals, and issue status can prove closure; late/duplicate
Events shall not move the water level forward. Restore only installs the latest secure progress view, never from an older compaction
summary replays subsequent actions. The existing table uses the last RunEvent seq of each round to express subsequent progress and retain
`(runId, attemptId, sourceEventSeq)` uniqueness, predecessor and sealed source refs, no need to add a new table.
Before passing the real SDK long tool loop, cancellation, failure, power outage and restart, and joint testing of the same scenario without repeated side effects,
Don't complete the H2 tag.

### 4.2 2026-09-27 Implementation constraints after SDK boundary review

Historically verified Pi 0.84.4 calls `_compactBeforeNextAssistantResponse` between tool rounds,
And do another threshold check after `agent_end`. Whether it can be compressed midway also depends on whether the SDK can
A safe cut point is found within `keepRecentTokens`: When the recent tool result is too large, it will be postponed until the end.
If there is a cut point, it will be compressed before the next task model request. Real SDK regression has covered both cases;
The entire life cycle cannot be extrapolated from a single "compression after completion" example. At the time of this review, Ling still turned off automatic compression;
Starting from 2026-09-28, only the Host explicitly has enforce continuation, Run/Attempt identity and provider
When the admission fence is opt-in, the rest of execution continues to be closed.
Calling `session.compact()` on the active tool will interrupt the execution first and will not automatically resume after completion;
Although the `context` hook can replace the messages requested by the next model, it will not automatically form a recoverable
Host history or checkpoint. These three mechanisms must not be equated.

The connected `context_compaction_start/end` and assistant usage are only attributed with Attempt
RunEvent Observation fact. `sdk_installed` only indicates the SDK memory Session installed summary, does not indicate
Recoverable after daemon restart; events do not contain summary text or provider errors. existing
`CompactionCheckpoint` corresponds to Thread/Item summary and workspace provenance and cannot be directly
Tool loop checkpoint that pretends to be a single run.

The implementation constraint identified at that time was to determine the safety boundary before the next model request: the previous tool call and results have been
It falls into the Host atomic event, and all pending approvals/required responses/cancellations have been given away. The current Attempt fence and permissions are still valid.
Host checkpoint needs to be bound to run/attempt, the last submitted RunEvent serial number, model/strategy version,
The restricted artifact reference of the summary is associated with the summary content summary and the current goals/constraints/outstandings that still need to be preserved;
Submit the checkpoint first before allowing the model to use compressed views. cannot be added after the SDK Memory Digest has been installed
Unrecoverable `compaction_end` is overwritten when checkpointed.

Only accept verifiable Host checkpoints during recovery, via the only successor of an existing RunnerContinuation
Rebuild model view with prepared-input/fence validation; cannot build from `agentMessage` or SDK Session
The text guesses that the side effect has been performed. Checkpoint is incomplete, tool effect-unknown, source water level changes or
Permission drift must be structured and blocked. H4's complete atomic tool evidence and bounded model views are also required
Separate, otherwise the compressed source may be left with only a cropped result that cannot be safely reconstructed.

## 5. H3: Memory candidacy, Chinese recall and freshness

First filter by real workspace/scope/owner, review status and privacy rules, then make relevance selection and maxResults.
"Get the most recent 500 items first" or "cut 500 items in each scope" cannot be used as proof that the entire amount of relevant memory does not exist.
Reuse SQLite parameterized queries and scope indexes, and the sorting has a stable ID tie-breaker; candidate generation does not rely on global freshness.
If paging scanning is implemented, there must be deterministic cursor, snapshot and clear budget exhaustion results, and silent negatives cannot be allowed.

The default model recall excludes expired, superseded, and inactive; the damaged validity period fails closed.
verifyBeforeUse can only be used as a clue to be verified, and does not directly enter the fact statement or complete the report; its metadata is retained.
Manual review/search can explicitly view old records and reasons, but does not automatically expand model availability through includeDisabled.
Reading and qualification filtering are completed in a consistent snapshot, and the text is not restored from the cache after withdrawal; it does not follow alternative references across the scope.

Chinese uses measurable bounded lexical decomposition (Chinese words/adjacent word fragments) to match existing English words, retaining tags/source weights;
Exclude single word broad matching and limit the query length and token number. Use synonym cases to clarify the boundaries of lexical capabilities and do not claim arbitrary rewriting
All can be recalled. If a pure semantic hit is required, register the post-semantic search and do not secretly send the Memory to the new embedding service.
private influence_only and public displayable rules continue to be consumed by context-processing/memory,
The private body cannot be leaked through candidate numbers, summaries, matchedTerms, artifact paths, or other Agent context.

## 6. H4: Unify tool result budgeting and on-demand reading

Host uniformly calculates the cumulative budget for each result and each request, distinguishing bytes/estimated token/actual usage; the upper limit comes from the current model
and prepared request margin, not just truncated by characters. The Runner does not trust the tool to self-report the number of tokens or completion status.
The output is first filtered by permissions and secrets, and then the model view is cropped; the true status of the atomic action, non-zero exit, cancellation,
toolCallId/actionId/source refs, truncated reason cannot be pruned or rewritten to success.

Large results reuse existing artifact storage; return bounded preview, available artifact references, total amount, and read range. Product creation failed
Explicitly unavailable, do not return non-existing paths. Product reading is based on workspace/run/participant/visibility
Reauthentication and support for paging/range caps; permissions cannot be bypassed by guessing IDs, absolute paths, symlinks or expired capabilities.
The product itself also has a total size/storage upper limit; it is clearly incomplete when it exceeds the limit, unlimited storage is not promised, and any file is not overwritten by the model command.

This strategy is shared by read/search/exec/MCP/dynamic; UI summary and model budget projection are not substitutes for each other. tool_update update
live revision; TerminalReport/fan-in still only reads atomic evidence, but does not read clipped preview or batch number.

## 7. Implementation tasks and joint exit conditions

| Sequence | Task | Dependencies | Required Exit Evidence | Current |
| --- | --- | --- | --- | --- |
| 1 | H0 Public Budget/Compression/Qualification Contracts and Failure Red Testing | Existing contracts, source fence | Do not change history/permissions/final state; fail first recurrence | Not implemented |
| 2 | H1 Summary single-flight, review and typed gate | H0, N03 interface | No loss on failure, no submission if over limit, no submission if late | H1-A, H1-B1 Internal result semantics have been verified; access control/observation has not been completed |
| 3 | H3 scoped Memory/health/Chinese lexical recall | H0, sharing within confirmed authorization scope | old memory, withdrawal, Chinese, isolation and performance regression | WIP; sharing boundary has been revised, joint acceptance has not been completed |
| 4 | H2 Pi long run compression and recovery | H0, U2/U3, N03, true stop proof | Long tool loop, pause/cancel/restart without repeated side effects | SDK pre-verification and stop channel verified; mid-stream compression/persistent recovery not implemented |
| 5 | H4 tool results/product unified budget | H0, current permissions/product links | Each tool entry is bounded and the facts/permissions are complete | H4-A command character boundaries have been verified; unified budget/product on-demand reading is not implemented |
| 6 | H5 shared observation UI and combined project acceptance | H1–H4, U4/T and original matrix | same version packaged three surfaces + multiple Agents | not_run |

H-01 Summary timeout, missing generator, exception, checkpoint/source conflict, uncompressible prefix and required tail overrun.
H-02 A long run exceeds the threshold, tools/approval/required/cancellation occur at the same time, and the real SDK does not execute repeatedly or swallow errors.
H-03 More than 500 items and the target is the oldest, same/cross-scope, wording changed in Chinese, English, expired/replaced/pending verification, privacy withdrawn.
H-04 Multi-tool cumulative long output, non-zero exit/cancel, UTF-8 boundary, product failure, unauthorized/expired/paged reading.
H-05 summary/before and after compression and ACK/side effect boundary daemon restart, SSE reconnect, two Agent fan-in.
H-06 macOS new package general/private chat/channel complete small project, after continuous questioning and long tool output, actually change the code and verify the product.

The above complete cases are all not_run initially. Each association version hash, case/thread/run/attempt, Host/SQLite
lineage and screenshots; single tests or Electron embedded Node passes without impersonating the real GUI, model or OS security boundaries.
Performance records number of candidates, number of scans, time taken and memory; data size is at least 501/5,000/50,000, no infinite loading or retries.

### 7.1 H1-A executes coordinated slicing (2026-09-07)

The original production-built wrapper red test actually returns undefined and loses the generator_unavailable result.
Now add independent ConversationSummaryExecutionRegistry, messages only wiring: reserved completed,
generator_unavailable, generation_failed, checkpoint_failed and stale commit; the unknown error is
execution_failed, original error/plan is not written to public return. key uses the database/thread/segment tuple,
Avoid colon collision; execute registration earlier than generator call to prevent reentrancy; only clean up your own timer/flight when settling.

If the timeout occurs, abort will be sent, but flight will still be released after the actual generator settles; late results cannot be submitted.
This is not a guarantee to force-stop an uncooperative runner: cancellations are ignored and waits are never settled, and stop receipts cannot be forged.
This slice does not have final request budget review, exposed DTO/observation UI, or full H1 access control; the caller still needs to follow up the wiring to consume the results.

Special project 11/11, related regression 47/47; new module line/branch/function coverage 100%. Daemon full amount
1552 items: 1545 pass / original 7 fail / 0 skip, the failure name is relative to U4-A added=[], removed=[].
Daemon build/typecheck passed. Not running real model, OS sandbox or packaged GUI, do not change not_run of H-01–H-06.
The complete command, restrictions, and subsequent seams are found in the H1-A handoff (`harness-summary-h1a-handoff-20260907.md`).

### 7.2 H3 current boundary and subsequent wiring (2026-09-08)

Removed truncation of the last 500 entries before qualification filtering; same SQLite statement filtering scope/health post-scan and retaining top-k,
Supplement Chinese two-character lexicon, validity period/substitution exclusion, verifyBeforeUse citation restrictions. The query result array is bounded, but still
Synchronous O(N) scan; p95 ~0.42 seconds at 50,001 synthetic ~1KB records, cannot be said to be solved for large-scale performance.
The new Core's total volume is 749/749; Daemon's three old policy version assertions have been synchronized, and the final total volume is 1560 items: 1553 pass /
Original 7 fail, the failure name is the same as the H1-A baseline. Core/Daemon typecheck: ci, git diff --check passed.
The log is located at /private/tmp/ling-memory-h3-20260908.u6UY8M/, and the final Daemon is daemon-verified.log;
This old regression contained a private policy WIP that was later found to be too strict and could not be used to prove that the new version of sharing semantics was correct.
No new model/OS/GUI acceptance, no change H-01–H-06 not_run.

The user has confirmed "authorized workspace/channel sharing, default isolation of independent teammate private chats, cross-scope and outbound verification".
Core recall and Daemon double-layer filtering have been modified, and the real source workspace has been retained; no new tables have been added or real data has been modified.
73 special projects passed, evidence /private/tmp/ling-h3-shared-scope-20260908.jOiEPE/targeted.log.
The latest Core 749/749; among 1566 Daemon items, 1559 pass/original 7 fail, no addition/elimination in comparison of failure names one by one.
Core/Daemon build:ci, typecheck:ci and diff check pass. For details, see
This handover (`memory-shared-scope-handoff-20260908.md`); the real model/GUI has not yet been verified,
Sharing model context does not prove that free text cannot be leaked.
For the specific scope and newly included skills/automatic review design, see
[Joint Implementation Increment §5](skills-autoreview-evaluation-integration.md#5-memory-boundary-correction-and-confirmed-range).

### 7.3 H1-B1 internal result semantics (2026-09-08)

Three false positives in the summary coordination layer have been corrected: maintenance threshold reached but no compressible prefix is no longer returned by the coordinator
`not_needed`; Canceled execution returns `cancelled`; `discarded_stale` caused by source fence
Return `source_conflict`. Types of `completed` now require a committed summary and an installed checkpoint.
Cancellation is based on the actual AbortSignal, not inference from the exception name or error copy; partial abstracts are not submitted if canceled midway.
Single-flight is still waiting for the generator to truly settle, and the timeout cannot be used as a proof of stop.

Added `assessConversationContextSummary` to retain ready/not_needed/no_eligible_prefix difference;
The unprefixed result carries the original sourceItem/thread/segment and estimate, does not carry the original text, and does not reduce the original text to retain the tail.
The existing plan-only query is used for maintenance scheduling; its undefined still cannot be used as proof that the requested capacity is sufficient.
`coordinateConversationContextSummary` Full assessment used, internal plan/error not serialized to UI.

In the red test, 6 failed out of 20 items; after repairing and adding new boundaries, 25/25 passed. Daemon build:ci, typecheck:ci
Passed; 1583 pass out of 1590 items / original 7 fail / 0 skip, compared with U4-B2-B failure name
added=[], removed=[]. This time only ad hoc SQLite/mock generator and daemon tests were run, no model/GUI evidence.
See H1-B1 Handover (`harness-summary-outcomes-handoff-20260908.md`) for details.

**Not yet completed:** messages The upper layer still needs to consume maintenance results, rebuild projections, and handle planning failures; finally
prepared request soft degraded / hard blocked capacity gate containing system/tools/reserved output
Still relies on N03 seams. The public whitelist observation DTO/UI is not yet connected. This section cannot be marked completely H1 or H-01 to pass.
Do not change the not_run of H-01–H-06 and other joint acceptance items.

### 7.4 H2-A: Real SDK life cycle verification and termination channel (2026-09-08)

The version of `@earendil-works/pi-coding-agent` / `pi-ai` installed for historical verification is 0.84.4. Test using real
AgentSession, SessionManager, provider SSE parser, built-in compactor, retry and tool scheduling;
Replace only the transport of each ModelRuntime with a fixed response, Credentials/Resources/Session with memory isolation, and the tool only
mkdtemp directory append mark. No real credentials are read, user resources are scanned, or external models are called.

| Executed Scenarios | Real Observations | Ling's Wiring Requirements |
| --- | --- | --- |
| Three consecutive high usage tool calls | Threshold compaction appears after four turn_ends; not checked in every tool iteration | You cannot claim to support active compression mid-run by just turning on SDK auto-compaction |
| Automatic summary fails | prompt can be returned normally, compaction_end contains failure and original provider copy | Separate task results and maintenance results; public observation can only project whitelist reason |
| Digest output requires calling tool | Rejected, side effects are not executed, digest is not installed | Digest does not obtain tool execution rights |
| Compact-and-retry after overflow | Execution marks are not repeated; failures are retained in the SDK history, but do not enter the retry model context | Keep atomic execution facts without overwriting the failure history with text after retry |
| The second overflow | Recover at most once; there can be a failed end corresponding to the second start | Do not use the start/end number pairing as proof of success and do not retry infinitely |
| Same as millisecond overflow | The filtering of SDK timestamp <= compaction timestamp may omit the second failed end; the final assistant is still error | It is also necessary to check the real last execution failure; the timestamp or a single compaction_end cannot be used to replace the Host event sequence number and final state |
| Summary of temporary failure retry and backoff cancellation | Retry is bounded and does not rerun to complete the task; retry_finished has no success field | retry_finished is not a successful result, and cancellation needs to overwrite the SDK's own timer |
| Manual compact is executing the tool | Wait for the canceled tool to be cleaned first, and then compress; it will not automatically resume and be interrupted turn | Not in the active tool/extension callback await compact; the continuation is clearly driven by the Host security boundary |
| Two concurrent Sessions | Canceling one summary does not affect the task of another tool | Each runs an independent controller and cannot abort globally |

**Cancellation counterexample and implementation:** Ling's existing task-boundary has passed user cancellation to the model signal, but it is not enough
Cancel SDK's standalone summary controller/backoff; fixed transfer deliberately ignoring signal after late success when real SDK
A memory summary entry is still installed. This counterexample yields 1 fail out of 13 before modifying the product, and is not speculation.
CreatePiSessionStopper is added to the existing task-boundary, which is reused by the original stopSession entry of the adapter:
Register the shared Promise first, then issue abortCompaction and agent abort synchronously, and wait until the SDK is truly idle to end;
Keep sync cancellation, reentrant idempotence, and cleanup failures visible. If compression cancellation fails, agent abort is still attempted, and the failure will not become a success.
No new Host restorer was created; SDK memory summary entry is not Ling's SQLite checkpoint.

Passed 16 special items (14 real SDK life cycle + 2 stop function single tests); Runner scored 78/78 in total.
Runner/Daemon build:ci, typecheck:ci passed. Daemon total 1590 items: 1583 pass / original 7 fail /
0 skip, compared with H1-B1 failure name added=[], removed=[]. Recorded as `/private/tmp/ling-h2-*.log`,
The final complete Runner is ling-h2-runner-verified-20260908.log, and the Daemon is
ling-h2-daemon-full-20260908.log, failure comparison is ling-h2-daemon-failure-comparison-20260908.json.
For source code, SDK file fingerprints and detailed restrictions, see `/private/tmp/ling-h2-pi-compaction-handoff-20260908.md`.

**Still untrue completion statement:** adapter's compaction.enabled is still false; no real long model tasks yet
Evidence of mid-stream compression, Host fixed event water level/summary lineage installation, daemon restart continuation, or GUI observation.
These must still be implemented uniformly with U2/U3/N03 and will not be successfully replaced by this SDK fixture. SDK verification does not prove digest semantics
Accurate, does not prove that the final system/tools/output budget is sufficient, does not change the not_run of H-02/H-05/H-06.
There are no new product decisions this time, and the existing scope remains to be answered; do not repeatedly implement the verified task-boundary cancellation protection.

### 7.5 H4-A: Command output Unicode boundaries and linear clipping (2026-09-08)

This time there is no unified token budget. First, reproduce three character corruption counterexamples on the real `executeUnifiedBashTool`:
Cut the preview into emoji by 8 KiB, cut the surrogate pair at the 256-character desensitization cache boundary, and output the same process twice.
UTF-8 decoding produced replacement characters. Real Node commands are executed in the isolated temporary directory; product metadata uses memory
fixture, and actually inspect the written product files. Not model, real SQLite, GUI or OS sandbox validation.

Extract existing capture, cropping and stream summary to `unified-exec-output.ts`, the main executable file only wires:
Each stdout/stderr has an independent StringDecoder, and flushes the remaining bytes at the end; the desensitization cache is based on complete Unicode
Character segmentation; the upper limit of bytes is taken as a continuous prefix based on UTF-8 boundaries; after the first truncation, the subsequent ASCII is no longer used to fill in the blanks.
Event blocks are linearly scanned according to the encoded byte offset, and byteLength is no longer calculated from scratch for long strings.
Keep existing 8 KiB/4 KiB/2 MiB caps, raw byteCount, toolCallId/stream/sequence, status,
exitCode and real artifact reference; do not treat the trimmed text as execution completion fact.

209 lines of new modules are added, and the main executable file is reduced from 877 lines to 688 lines; no algorithm is added to the renderer or orchestrator.
Original `renderUnifiedExecModelOutput` WIP reserved. The existing 256-character desensitization policy and product permission policy have not been rewritten.
This slice does not prove the desensitization security of any cross-block secret; the complete single secret and existing approval/desensitization cases are not rolled back.
lineCount is still counted according to the content of the existing bounded product, and cannot be interpreted as the complete number of lines of the original stream beyond the limit.

Three original real command redtests 0/3 -> 3/3; new bounded redtest 10 out of 14 fail -> full specialization 17/17.
The old 2 MiB test failed due to repeated scans running for almost 3 minutes before stopping exactly after running for almost 3 minutes; the three fixed 2 MiB tests
Character boundary testing is approximately 6–18 ms/item and is a fixture observation and does not represent model or GUI performance.
Existing command execution/approval/timeout/cancellation/product/snapshot integration 10/10; Daemon build:ci/typecheck:ci passed.
Total 1607 items: 1600 pass / original 7 fail / 0 skip, compared with H2-A added=[], removed=[].

For evidence see H4-A Handover (`harness-unicode-output-handoff-20260908.md`) and
`/private/tmp/ling-h4-unicode-*.log`. There are no new apps, new screenshots or packaged GUI tests this time around.
The joint not_run of H-04/H-05/H-06 is not changed, nor is the original G/K/U/S acceptance matrix deleted.

**Subsequent status (2026-09-08):** MCP normal/dynamic entry failed details lost, bash SDK model context
Inconsistent with Host failure flag, has been fixed according to the latest authorization, see §7.6. The number of files is no longer used as an internal link pending access control.
H4 cumulative token budget per result/per request, paged reading of products within permissions, artifact creation failure semantics and final
prepared request Access control still needs to be fully implemented; N03/batch internal implementation scope has been authorized, which does not mean it has been implemented.

### 7.6 H4-B: Host tool results and SDK failure status fidelity (2026-09-08)

Installed Pi SDK fixes execute resolve to success and throw to discard structured details. now use its
Formal tool_result hook, normalized content object in WeakMap of each extension installation instance,
toolCallId, toolName, details identity consumes the Host result once. No global call ID table, not from model body or
Arbitrary details state infers facts. bash, edit/write, normal/dynamic MCP, and media portal reuse the same adapter;
Rejection cannot be turned into success, SDK exception/cancellation takes priority, and empty failure output has clear failure text.

Removed the fallback that only fails in translatePiEvent, Host observation and SDK now use the same state for the next model context.
This hook does not clip the content; full text, images, and details still go into the atomic tool_end. Unified model result budget,
Product on-demand reading and final request capacity gate control have not yet been implemented, and the entire H4 cannot be marked as completed.

Three counter-examples of the original real SDK failed first and then passed; extension project 32/32, Runner full scale 110/110, build/typecheck
pass. The test uses real SDK Session/parser and isolated fixed transmission, does not call external model/MCP services, and does not constitute
macOS packaged GUI or full recovery acceptance. See output/internal-chain-results-lineage-handoff-20260908.md for evidence.

### 7.8 H4-C: Final model view capacity and product reading boundary (2026-09-27)

The Runner now evaluates system prompts, user input, tool schema, and message views during the actual SDK assembly phase.
Estimate the input capacity and deduct the model `maxTokens` and Host runtime overhead; the first round of preparation and each subsequent model
The requests all fail before exceeding the limit, and oversized tool results cannot be sent to the provider. Model projection is still a copy, complete Host
`tool_end` Evidence is not rewritten. UTF-8 artifact truncation falls back to legal UTF-8 on byte boundaries, leaving explicit
truncation marker.

The artifact metadata/content/preview route now rejects non-local Origin; requests with Origin must also be bound
daemon known workspace. The upper limit of a single range read of content is 1 MiB, and the real path is verified again by realpath.
Symbolic links cannot extend beyond the artifact root directory. Read authorization still needs to reuse action/capability lineage; this round does not
The artifact ID itself is used as participant authorization, and H4 is not declared complete.

Added: Pi `context_compaction_start` now captures bounded message snapshots before the SDK overwrites the context; Daemon will
Masked snapshots are written to run-owned sealed artifacts and retained in compaction events
`checkpointArtifactId` instead of repeatedly writing the full snapshot to the RunEvent. This artifact has entered the follow-up
artifact refs for the continuation replay, but the recovery read/rebuild model view is not yet connected and cannot be
False positives are done for H2.

Evidence: Runner project 192/192, artifact UTF-8/segmented reading project, Daemon full regression and artifact API
cross-origin regression passed. H2 checkpoint status submission, daemon restart recovery and packaged macOS
Acceptance is still not complete.

### 7.9 H2-B: Run/Attempt checkpoint persistence and restart to prevent accidental replay (2026-09-27)

Add an independent `run_compaction_checkpoints` table (migration 140), without reusing Thread/Item
`compaction_checkpoints`. Each record is bound to Run, Attempt, `context_compaction_start`
RunEvent seq, pre-compaction snapshot artifact, restricted summary artifact/summary, model, policy fingerprint,
workspace provenance water level, current goals/constraints, and outstanding tool/approval/question IDs.
`(runId, attemptId, sourceEventSeq)` removes duplicates, `(runId, predecessorId)` checks with the latest submitted predecessor
Restrict unique successors; `prepared → committed|blocked` uses revision CAS. Submissions must still be active by
Run/Attempt holds, old Attempt cannot be submitted late.

Daemon restart reads the latest compaction event and checkpoint before dispatching the Runner: missing records,
Attribution inconsistency, artifact/digest missing, permission fingerprint or workspace water level drift, pending side effects all output structured
`checkpoint.*` error and terminates the old stale Run without re-executing the original prompt. Even if the test injects a legitimate
`committed` checkpoint, currently still blocked with `checkpoint.reconstruction_unavailable`; this is intentional
fail-closed because the SDK compressed model view cannot yet be restored from the Host checkpoint. The old Run final state was
`failed`, is not a successful/blocked workflow step that can be automatically continued; the UI needs to display the specific error code.

This stage is persistence and prevention of accidental replay, **not H2 recoverable compression**. Next, you must fill in the SDK before the next model request.
Security boundaries, Host atomic commits for true digests, rebuilding model views from checkpoints, and fenced continuations,
Then the automatic compaction of `session-factory.ts` can be turned on. Current `context_compaction_start/end`
Only SDK observation facts; existing snapshot artifacts must not be treated as committed recovery points. Special verification: Core checkpoint
3/3, Daemon continuation integration 16/16, Core/Daemon build/typecheck passed; this does not replace
Full regression or packaged macOS GUI acceptance.

### 7.10 H2/H4 continued verification (2026-09-27)

The idempotent key for H2 checkpoint is still `(runId, attemptId, sourceEventSeq)`, but it will now be compared when repeatedly created
Complete recovery of identity, including predecessors, models, policies, goals, constraints, and pending associations; old rows cannot be silently reused with different content.
Restarting the evaluation also recalculates the SHA-256 of the sealed snapshot/summary, and verifies the Run/Attempt,
Model, event sequence number and content type. Permission fingerprint drift, workspace water level changes, unknown side effects and summary tampering
There are counterexample tests; these gates do not mean that the model view is recoverable.

History Pi 0.84.4 SDK testing confirms: Model views automatically compressed after `agent_end` may still end up being assistants,
The new Session will directly `agent.continue()` the view as `Cannot continue from message role: assistant`
Rejected and no model request will be sent. The recovery design must distinguish between the completion of the Host that has completed the response and the interruption of the tool loop;
You cannot simply stuff all committed checkpoints into a new Session and then blindly continue or resend the original prompt.
Although Pi's `context` extension hook is the asynchronous model view boundary before the next request, the SDK will capture the hook
After the exception, continue to traverse other handlers; if the Host fails to submit, you cannot rely solely on the handler to throw an error to prevent the provider request.
When connecting to H2, you must add an independent provider-dispatch fence and save the checkpoint summary artifact as a
Validate the exact model view (with reserved tool pairs) before opening the request. This is the next implementation unit, not the delivered functionality of this section.

H4 artifact content requests without `offset/limit` have been changed from synchronous whole file reading to streaming, keeping integrity
Image, video, and download responses; explicit range requests remain subject to the 1 MiB limit. Full downloads and segmented reads >2 MiB
There is a route regression. Run artifact lists, individual item metadata, RunEvent history, and live SSE are all publicly exported
Exclude Host-only `sealedPayload` and its content digest; regression proves SQLite internal evidence is still readable, publicly exported
Does not carry the sealed text or its fingerprints.
Streaming only solves Daemon
The entire file memory usage, metadata filtering only solves this leakage path, which does not mean that the total transmission budget per request or
participant/action level authorization. The above two items and H2's safe submission before the next model request, true summary installation,
The fenced continuation is not yet complete; SDK automatic compaction or settlement of the packaged GUI must not be enabled.

Verification: Core Special Project 4/4, Core Full Scale 1001/1001, Runner Full Scale 193/193, Daemon Compression Recovery Special 3/3, artifact API
Special project passed, Core/Daemon typecheck/build passed. Daemon is fully concurrent in a single file (`--test-concurrency=1`)
Next 2048/2048 passed; default/four-file concurrency caused test environment contention on this machine and cannot be used as a code regression conclusion.
Still no acceptance conclusion for the latest packaged macOS GUI.

### 7.11 H2 SDK tool round cut point correction (2026-09-28)

Real SDK fixture reproduction: `keepRecentTokens=200` and when the tool result allows safe pointcuts,
`compaction_start` appears before the last `tool_execution_end`, and there is still a task model request after the summary request;
When the usage is the same but the recent tool results occupy the retention window, although the SDK tries the threshold in each round, it will not reach the threshold.
`agent_end` before the digest can be installed. Tool call and result pairings are preserved in both cases; `enabled=false`
Then there is no compression at either time point. Another real-life counterexample confirms: after a mid-summary request fails, the SDK may still send
The next time the task model is requested, `session.prompt()` itself will not report an error. Host cannot only record failure events,
Must fail closed on provider dispatch. Runner special 21/21 passed.

Therefore H2's provider-dispatch fence must cover every subsequent model request for the same Run,
Cannot just check at the beginning of `session.prompt()` or after `agent_end`. Host must be blocked when submission fails
The next request after the SDK midway summary; even if the SDK has not yet found the cut point, it cannot
`compaction_start` is treated as a committed recovery point. H2 full commit and fenced recovery are still not implemented,
Automatic compression continues to be turned off.

Daemon has added conservative access to the `before_provider_request` callback: as long as this execution receives
`context_compaction_end` and there is no recoverable Host checkpoint yet, subsequent task requests will be
`checkpoint.missing` or `checkpoint.compaction_failed` is rejected. SDK extension exception
It may be swallowed. The Runner's independent task boundary will latch the Host callback failure and verify it again before actual transmission.
This is just to prevent accidental continuation. If a summary is not generated or compression is turned on, it does not mean that recovery is possible; the next step is
Atomic submission of true summary and precise model views, and gate release after corresponding checkpoint success.

### 7.7 Execution loop detection and shared diagnostic projection within Attempt (2026-09-10)

The root cause is not that the ordinary idle timeout is too long, but that the idle water level will be refreshed every time the Runner generates an event; repeated
Tool calls, the same `tool_update` or short-cycle actions can therefore continue indefinitely. Attempt fence is only responsible for rejecting old
Late writing of Attempt cannot determine whether the current Attempt is looping in place. Loop detection must belong to the current
Attempt's Host execution control plane cannot be inferred from model text, UI batch numbers, or client timers.

This design draws on Codex's execution reliability principles, but does not copy its session appearance:

- Each Attempt uses independent, bounded counter and cancellation signal; same action/result, repeated update, short cycle loop
And no new evidence action budget is detected separately, Agent narrative does not reset the progress.
- The Host must first persist the structured `loop_detected` reason before triggering the AbortController; after the cancellation is completed,
terminal fence rejects late Runner events and cannot allow the success callback after the error returns to overwrite the failure fact.
- `loop_detected` collapses into independent `runtime_diagnostic` ExecutionAction, retaining action/run/attempt/
participant/workflowStep/sourceRefs. It is failure evidence, not Agent text, command success, or completion summary.
- delegated step returns structured `blocked/execution_loop_detected` for the result; required participant
The fan-in MUST NOT count it as a success; the as-is retry MUST be rejected to avoid an immediate recurrence of the same loop.
- TerminalReport only reads the atomic ExecutionAction and its unresolved risk; activity/command batch
It is still just a reconstructable UI projection and does not participate in the completion judgment.

The `diagnostic` renderer that shares the Timeline simultaneously serves normal conversations, teammate private chats, channels, and channel sub-Agents.
The main row only displays natural copy, error icons and "no new evidence"; technical code is not used as the user's main copy. expanded by default
The details only display the cycle type, number of occurrences, number of actions without new evidence, and optional cycle length. The original tool parameters and results are not displayed.
or fingerprint. The three types of top-level sessions and nested sub-Agents must maintain the same renderer key and ARIA disclosure
and failure color scale.

Regression threshold: prove that `loop_detected.seq < run_error.seq`, late events after Abort do not enter SQLite, Run/
WorkUnit/Attempt fails consistently, delegated/fan-in/retry/TerminalReport reads the same atomic fact; Web E2E
Covers normal, private chat, channel and nested sub-Agents. The final delivery still requires macOS packaged GUI real repeat loop, daemon
restart, SSE reconnect and historical recovery verification, fixture/E2E screenshots cannot replace packaged evidence.

## 8. Permissions and pending matters

This batch does not commit/push/PR, does not modify colleagues' workspaces, real SQLite or credentials, and does not deploy new services/vector libraries.
The user's latest authorization is to continuously complete the internal links such as normal/private chat attribution, N03/batch, MCP/SDK according to the existing design, and no longer confirms one after another.
Number of files. This authorization does not answer existing pending issues for T2-B strong isolation, external relay destinations, and AR auto-approval policies.
These pre-decisions still block the acceptance of the corresponding combination; when the write review fails, you cannot use the shell to write files or modify the colleague tree to bypass it.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
| --- | --- | --- | --- | --- | --- |
| evaluation integration | plan-eng-review; user latest scope selection | Four seams, modules and failure/performance conditions | 1 | SCOPED_DESIGN | Reuse existing control plane; H1-A verified, full implementation and joint acceptance not completed, not a full interactive review |

**VERDICT:** Four items are included in this batch, automatic refining and semantic retrieval are followed by the latest selection; not CLEARED or proof of completion.**UNRESOLVED DECISIONS:** T2-B, Relay, AR policies still need to be decided independently; internal link range confirmed.

### 2026-09-28 recovery and completion/H2/H4 implementation status correction: restore model view and artifact access boundaries

Today's slicing has connected the H2 Host checkpoint installation link listed in the previous stage: Daemon is verifying
After Run/Attempt, summary artifact, model/policy fingerprint, workspace provenance and side effect status,
Pass the exact sealed model view to Pi Runner. Runner only installs this view in the newly created empty Session.
The original prompt is not replayed; the assistant end view only does Host closing and does not call `agent.continue()`.
The view does not continue the model tool cycle until the end of toolResult. Restore the view's toolCall/toolResult pairing,
The final status and capacity are verified again at the Runner boundary. Daemon continuation integration 17/17,
Runner adapter compaction recovery passed; the private chat UI on the right remains frozen.

The H4 artifact boundary has also been completed: the metadata/content/preview route must carry explicit `cwd`,
Artifact search with workspace will preferentially use this workspace and cannot be borrowed from the opened sibling store.
Artifacts with the same name; `runId`, `participantId`, `workflowStepId`, `actionId` If the query exists, it must
Consistent with the artifact's Run/ExecutionAction refs, otherwise 404 is returned. Full download without scope exceeds 8 MiB
When returning structured `artifact_transfer_budget_exceeded`, range reads are still up to 1 MiB; path realpath
The verification of the symlink root directory remains unchanged.

Therefore, H2's checkpoint/restart prevention of accidental replay and H4's artifact access/download boundary have been implemented and automated.
evidence, but full model context budgeting for H4, unified remaining capacity gating for all tool portals, and packaged acceptance latest packaged
The macOS, SSE reconnect, daemon restart GUI matrix is still unsettled. This section must not be automated by writing it as a whole packaged acceptance.

### 2026-09-28 H4 model view exhausts the boundary

Real code reproduction shows that the original `boundModelToolResults` will replace the earlier non-empty `boundModelToolResults` after the accumulated 96 KiB is used up.
`toolResult.content` is projected to `[]` without truncation markers. Now reserve for each result "full small result or shortest
Minimum bytes required to truncate token"; fail closed when no explicit token can be preserved. Actual Provider dispatch
The boundary verifies the same projection budget again to avoid continuing to send the original message after the SDK context hook reports an error. Complete Host
The content, status and details of `tool_end` remain unchanged. The test is first red and then green, the cumulative coverage is exhausted, the marking budget is insufficient,
Small results will not be mistakenly rejected, multiple text and image limits; Runner build:ci and full volume **203/203** passed.
This is just a partial closed loop of the H4 model view. The host side spans the dynamic remaining capacity of the tool and the artifacts within the permissions are read on demand.
The joint case and packaged acceptance packaged GUI are still not settled.
