# Development Handoffs

Status: retained implementation handoffs; historical checkpoints are not current acceptance
Owner: repository maintainers
Last verified: 2026-10-08 (document relocation and links only)
Document type: maintenance handoff
Code and test anchors: the owning plans and source modules linked below

## Reading Boundary

This page preserves the implementation handoff previously embedded in the design index
and five source checkpoints. Their test counts, branch names, remaining work and local
instructions describe the recorded snapshot, not today's `main` or a new authorization.
Use [Implementation Status](../design/governance/implementation-status.md), the
[Typed Transcript implementation plan](../design/conversation/plans/conversation-codex-style-transcript-implementation-plan.md),
[Office Documents implementation plan](../design/integrations/plans/office-documents-native-plugin-implementation-plan.md),
[Office V2 contract](../design/integrations/office-local-directory-native-v2.md), and
[Evaluation gap closure plan](../design/platform/plans/evaluation-gap-closure-plan.md)
for current delivery and safety boundaries. Resume instructions below must be reconciled
with those owners and the current source before acting.

These records remain together while the owning package, recovery and native safety gates
are open. Once their unique rules have been consolidated and the gates close, remove
completed checkpoints in favor of Git history. Raw logs, databases and capture artifacts
are not published here. The relay URL and temporary development checkout are examples.

Use [Documentation Records](documentation-records.md) for the complete date-bearing record
index and the [documentation portal](../README.md) for current contract and release
navigation.

## Contents

- [Typed transcript handoff](#typed-transcript-handoff)
- [Office writer verification, 2026-10-04](#office-writer-verification-2026-10-04)
- [Office no-start checkpoint, 2026-10-05](#office-no-start-checkpoint-2026-10-05)
- [Office observation boundary, 2026-10-05](#office-observation-boundary-2026-10-05)
- [Office readonly closure facts, 2026-10-06](#office-readonly-closure-facts-2026-10-06)
- [Reasoning-summary and automatic-review checkpoint, 2026-09-14](#reasoning-autoreview-checkpoint-2026-09-14)

## Typed Transcript Handoff

### Current design handoff: Codex-style simple transcript

The goal of this implementation is not to create another set of "chat bubbles", but to implement Codex's proven information layering principles.
Ling's unified timeline: model text is the document, host events are facts, and completion results are traceable result lines.
Normal conversations, teammate private chats, channels root/topic/branch and depth-1 sub-Agents only share the same set
`ConversationTimeline`;surface only provides scope, chrome, policy and Host callback.

| What users see | sole owner | visual form | source of facts |
| --- | --- | --- | --- |
| User, Agent, sub-Agent narrative; reasoning; plan | `DocumentBlock` | Left align document flow, preserve Markdown/code wrapping | `conversation_items` message anchor |
| command, read, file, tool, approval | `FactRow` | 16px icon + verb + text status + a disclosure | `RunEvent`/`ExecutionAction`/Approval/Artifact |
| execute turn final conclusion | `ResultRow` | `Result · status · counters`, expands but does not copy stdout | Completion Gate + `terminal_report` item |
| Current operating environment | `EnvironmentPopover` | Up to two lines of floating layers for active action | active run/action snapshot |

The only data flow implemented:

```text
SQLite/Host/SSE -> scoped source snapshot -> EvidenceFold
               -> canonical atomic projector -> reversible display batch
               -> one ConversationTimeline -> surface shell / child rail
```

History in the rest of this page `v3.7`/`v3.8` subsections are only context for decision-making; work begins with five documents labeled
`v3.9.1-final` The implementation lock shall prevail. Any implementation that needs a second Timeline, a second Summary,
Surface-specific renderer, model text inference fact, must first modify the design and re-run the contract gate, instead of
Add compatibility branch to JSX/CSS.

#### Typed transcript authority (v3.9.1-final)

The current transcript work has five cooperating entry points. Read them in this order:

1. [Conversation Typed Transcript — Detailed Design](../design/conversation/conversation-typed-transcript-detailed-design.md)
   — canonical data, evidence, lineage, context, recovery, and completion semantics;
2. [Conversation Codex-Parity Visual Specification](../design/conversation/conversation-codex-parity-visual-spec.md)
   — document/fact/nested layout, row grammar, disclosure, and accessibility;
3. [Conversation Surface Contract](../design/conversation/conversation-surface-contract.md)
   — surface-to-thread scope, shell chrome, interaction policy, and Host callbacks;
4. [Conversation Codex-Parity Component Detailed Design](../design/conversation/conversation-codex-parity-component-detailed-design.md)
   — concrete component tree, renderer props, state ownership, migration map, and selectors;
5. [Codex-style Typed Transcript Implementation Plan](../design/conversation/plans/conversation-codex-style-transcript-implementation-plan.md)
   — implementation order, test matrix, packaged macOS evidence, and definition of done.

The activity-summary and command-batching documents are subordinate projection rules. They
may define eligibility and hard boundaries, but they must not introduce another timeline,
persistence table, renderer registry, or completion authority. When a historical section in
those documents mentions `ConversationWorkCell`, it means an adapter or migration input only;
the v3.9.1-final production owner is always `ConversationTimeline`.

See Detailed Design §5.1.1 for item-by-item mapping of Codex item to Ling kind, source of truth, and completion authority; visual row
grammar, EnvironmentPopover, and disclosure see Visual Specifications §13–16. Implementers should not copy screenshots or old
The WorkCell name derives the new item type by itself.

The supplementary design for this start of work focuses on nine locked sections to prevent implementers from splicing rules by themselves in long historical documents:

- Detailed design §1.4.7: Codex parity start lock, make it clear that child uses parent Thread + participant span,
  And the legacy renderer/fallback is not retained during the development phase;
- Detailed design §21: four visible channels, Codex item closed mapping, render cycle, Thread/scope,
  `contextSegmentId` Selection order and fail-closed status;
- Visual specifications §17: Document/Fact/Result three primitives, first screen folding threshold, unified icon/copywriting and
  Screenshot + semantic + lineage evidence; §17.6 Additional locking of surface/child equivalence and no-compatibility entries;
- Component detailed design §27: module boundaries, unique mount/callback, child recursion boundaries and component acceptance order;
- Component detailed design §28: Live audit of current per-message/per-activity mount, surface-level single
  Timeline, typed interaction, message presentation, virtualization and surface migration deletion order;
- Component detailed design §29: Production component tree, display snapshot/row contract, child scope,
  EnvironmentPopover status and component-level stop conditions;
- Implementation Plan §4.13: Six work packages, file-by-file responsibilities, dependencies/parallelism and minimum delivery format for each PR;
- Implementation plan §4.14: Turn "shared renderer" into a real surface-level single mount implementation task,
  Mechanical assertions and test files.
- Implementation Plan §0.7: R5–R8 Unique handoff to implementation and packaging acceptance, module boundaries, PR shape, and exit conditions.

These sections only supplement the implementation interface and do not change the v3.9.1 de facto authority, SQLite topology, completion gate, or
macOS-only acceptance scope.

This round of design conflicts has been clearly resolved: Topic/Branch is a real child Thread; Agent child is not a Thread.
Instead, it's the participant span within the parent Thread. The production path is not retained `renderItem`, old WorkCell or any
`renderFactActions` fallback; if the old wire line still needs to be read, it can only stay in the source adapter and cannot enter.
Produce DOM.

Naming also has fixed three-layer boundaries: SQLite/API usage `snake_case` wire kind，
`conversation-ui-core` use `camelCase` projection kind, DOM/fingerprint uses stable
dotted `rendererKey`. For example `terminal_report → terminalReport → result.terminal`;Three floors
It can only be converted once at the contract adapter, and surface or CSS cannot directly consume wire kind. Detailed mapping
For fail-closed rules with unknown kind, see detailed design §5.1.2.

##### Implementation lock（2026-09-03，v3.9.1-final）

The design document has been locked; v3.9.1-final completes the interface-level detailed design without changing the v3.9 contract.
Source implementation and automation gate for implementation sequence completed: Web `137/137`、UI-core `93/93`、
contracts `50/50`、API client `51/51`、runner-pi `25/25`、Desktop staging/path `89/89`，
Core/Daemon full volume, Web lint/typecheck/build, Markdown links and diff check all passed. Current implementation
Also cuts off the channel's old `renderMessageFeedItem` External entrance, channel only allows unified timeline, topic
panel only accepts true `resolvedThreadId`;No legacy WorkCell or standalone TerminalReport for production code
renderer caller。
`terminal_report` Entered closed union, assistant text with Host-assigned
`presentationRole`, SQLite publication uses `result_item_id`, the canonical projector will choose
The highest committed generation and ends with `result.terminal` Rendering; UI-core fixture has overridden single result,
summary suppression, missing anchor fail-closed.`WorkspaceClientView.tsx` of
`TerminalReportDto` /projection DTO type bounds have been `terminalReportResultItemId()` close the mouth;
The daemon fallback renderer has been removed and automated assertions for recovery/fan-in/late evidence have passed. Next
Enter packaged macOS acceptance only. Only if both atomic evidence and unified
Four-piece set of renderer fingerprint, recovery results and macOS screenshot/semantic-state/lineage/log,
Only then can the implementation be marked as complete.

Follow these five documents when starting work: first complete the contract gate of v3.9.1-final (distinguish
`TimelineSourceSnapshot` and `TimelineSnapshot`), establish parity fixture and evidence
Gate, and then realize sharing
`ConversationTimeline`, and finally complete surface cutover and packaged macOS acceptance according to the implementation plan.
The acceptance of "simple and good-looking" is not a subjective screenshot review, but a document lane, a fact row, an in-place revision, and a reversible
disclosure, unique feed viewport scroll owner, Host capability secondary verification and cross-surface fingerprint
combination constraints. v3.7 also clarifies UI state ownership and migration order: user/agent are unified left-aligned, fact state
Use closed set copywriting, first connect durable evidence, then switch shared timeline, and finally delete the old
WorkCell/activity caller; does not retain runtime compatibility with renderer, nor does it allow batch/output to form a second
Vertical scroll owner.

The batching entry of canonical projection has been locked to pure projection:`projectDisplayBatches()` Returns reversible
`items` and for testing/diagnosis only `boundaries` (`BatchSplitReason`),
`expandDisplayBatch()` Return the atomic child. Maintain atomic presentation when there is no committed context segment and end with
`context_scope` Record boundaries; these diagnostics do not fall under SQLite and do not participate in TerminalReport, retry, or fan-in.

Finally realize the lock and start entrance:

- [Typed Transcript §1.4: Implementing locks](../design/conversation/conversation-typed-transcript-detailed-design.md#14-v391-final-implements-lock-one-page-contract-for-starters)
- [Visual Specification §16: Visual implementation lock](../design/conversation/conversation-codex-parity-visual-spec.md#16-v391-final-visual-implementation-lock)
- [Component Design §26: Start detailed design](../design/conversation/conversation-codex-parity-component-detailed-design.md#26-v391-final-starts-detailed-design)
- [Component Design §28：Surface-level single Timeline cutover](../design/conversation/conversation-codex-parity-component-detailed-design.md#28-surface-level-single-timeline-cutover)
- [Implementation Plan §4.13: Implement starter package](../design/conversation/plans/conversation-codex-style-transcript-implementation-plan.md#413-v391-final-implementation-startup-package-this-design-update)
- [Implementation Plan §4.14: Surface-level cutover work package](../design/conversation/plans/conversation-codex-style-transcript-implementation-plan.md#414-surface-level-cutover-work-package-this-supplement)

##### Implementation brief (one page of input for the implementer)

The following set of decisions are immutable inputs to v3.9.1-final (inheriting the v3.9 contract); if the implementation needs to change any of them, update the five authorities first
document and re-run the contract gate instead of adding a local exception to a surface:

| question | v3.7 decision | User observable results |
| --- | --- | --- |
| Historical storage | `conversation_items` is canonical item timeline;`channel_messages` Only the adapter/index for reading and writing from the old channel is retained and is not expanded into a second set of item tables. | reload, resume, SSE reconnect, daemon restart still return to the same history |
| Thread topology | normal/private/channel root/topic/branch all resolve to true `LingThread.id`；for topic `parentThreadId + anchorItemId`, use immutable branch `forkContextSnapshotId`;child does not create a visible child thread | The three sessions use the same timeline as the child, and the topic/branch does not copy the parent transcript. |
| facts and narrative | `agentMessage/reasoning/plan` Just document lane; command/file/tool/approval/protocol/child action must come from Host evidence; execute final state enters the only `terminalReport` result row | "I will execute/completed" will not turn green successfully; the action verb and text status can always be seen on the first screen, and the second completion summary will not appear |
| context segmentation | `contextSegmentId` Determined one-way by "user explicit selection → structural rules → permission-constrained model candidates → server submission"; batch does not participate | Automatically changing topics will not pollute history, and every selection can be traced back |
| Presentation component | one `ConversationTimeline`, an exhaustive renderer registry, an outer feed viewport scroll owner; normal/private/channel/topic/branch/child only changes shell/policy/participant rail | Ordinary conversations no longer have a square bubble on the right, and channels and private chats no longer have their own set of action cards. |
| Active folding | `commandBatch`/`explorationBatch` Only calculated in memory from adjacent, same lineage, safe final state atomic items; active/failed/approval/consequential are never hidden | The success history is quiet, and every atomic command can still be seen when expanded, and completion/fan-in is not affected. |
| Files and environment | Model path displays basename + icon + full path tooltip, which can be copied; only Host capability can `open_file/open_diff/open_artifact`. EnvironmentPopover only displays the two lines of the currently active run ambient hint | The path is concise but does not pretend to be authorized; click to open only if you have permission; the floating window will not repeat history, summary or TerminalReport |
| Multiple Agents | `subAgentActivity` Add participant label + 1px rail, child's narration, plan, command, file, tool reuse the same registry, maximum depth=1 | The sub-Agent can narrate and display real actions normally, but there will be no garbled characters or a second set of chat UI. |
| complete gate | `terminalReport`/fan-in only reads atomic evidence; when required participant lacks evidence, it can only wait or structured blocked | ready/plan/batch count will not show tasks as completed in advance |

The order of implementation is fixed to `contract gate → implementation → packaged acceptance`: Lock fixture/selector first, then connect
evidence fold, then do canonical projection and reversible batching, and then unify renderer and host
viewer, and then removed the old WorkCell caller, and finally only used the packaged macOS real client for acceptance. each
Each stage must have code, semantic testing and corresponding evidence at the same time; there are only screenshots but no `semantic-state.json`、
`lineage.json` With the desensitization log, it is not considered complete.

##### Codex-parity Quick Start Check

Below is the shortest version that implementers should be able to directly reference every day. It is not a new contract; if it is related to history
`v3.7`/`v3.8` For paragraph conflicts, the v3.9.1-final implementation lock in the five authoritative documents shall prevail.

| What users see | only renderer | Data authority | Above the fold rules |
| --- | --- | --- | --- |
| User/Agent/Sub-Agent narrative, reasoning, plan | `document.*` | `conversation_items` + message anchor | Document flow, left alignment, retain Markdown/code wrapping |
| command, read, file, tool, approval | `fact.*` | `RunEvent`/`ExecutionAction`/Approval/Artifact | `icon + verb + state + one disclosure` |
| The final result of execute turn | `result.terminal` | Completion Gate + atomic evidence | Show only one `terminalReport`, no more summary cards will be added |
| Sub-Agent | `agent.nested` + same Timeline registry | participant span + child atomic evidence | Only add participant label/1px rail, maximum depth=1 |
| Current environment floating window | shell chrome | active run/action | Up to two lines of ambient hint, closed after settled |

```text
Host/SQLite/SSE -> scoped source snapshot -> evidence fold -> atomic projector
                                      -> reversible display batch -> ConversationTimeline
                                      -> normal/private/channel/topic/branch/child shell
```

Before implementation, answer four questions: What is the Host evidence of this row?`actionId`/`runId`/`attemptId`
and `sourceRefs` Whether it is complete, which renderer uniquely owns it, and which item the user sees when it fails.
`diagnostic(blocked)`. If you can’t answer the question, stop at the adapter/contract layer. Don’t fill in the copy or copy the old one in JSX.
WorkCell. The completion judgment always reads atomic evidence and does not read the batch number, plan progress or model information.
`ready/done` Narrative.

## Office Writer Verification 2026-10-04

### Office local writer: Member and FD exception validation (2026-10-04)

This is an implemented increment of the packaged acceptance/U execution chain, not the entire goal completion, nor a production route or safe receipt acceptance. The save point of the original remote Draft PR #507 is still `76600b95`;This page records subsequent implementation.

#### Module boundaries and actual fixes

- `office-local-members.ts`: Member path readback, inode identity check, fixed FD/50 MiB read budget.`refresh` Only explicit identities of existing nodes or fixed syscalls can be advanced;`observeFinal` Observe only, cannot modify expected/grant cleanup authority. Budget overruns and path changes are logged with fixed error codes.
- `office-local-writer.ts`: Original syscall/Tracker gate, execution order and FD ownership. After open returns, first register the descriptor and then fstat/readback; close-entered is separated from closed, and unknown close does not replay; closing the original descriptor does not depend on the path ledger that may have been replaced externally.
- `office-local-writer.test.mjs`: Real SQLite/SDK bytes and real file/FD fault injection without ready text as execution evidence.

Directories have independent constraints:`mkdirSync` Does not return the original node identity, afterwards `lstat(path)` It can only constrain subsequent path checks and cannot prove cleanup ownership. Not automatic on failure `rmdir`, directory residues enter the complete member manifest; in the future, native creator receipt and Core verifier must be explicitly processed, and cannot be deleted or judged as safe based on the directory being empty.

#### Real counterexamples and current evidence

1. Original save point writer current rerun **3/5**, two real failures: external temp inode is included/deleted, member readback uses unbounded `readFileSync(path)`; Tracker mode is GREEN.
2. After adding counterexamples such as read-only final/inode replacement with the same content, the old implementation actually **4/8**,4 fail. First batch of actual repairs **8/8**。
3. FD counterexample actual **7/10**, 3 fail: The path has been replaced to prevent the original FD from closing, the first fstat failure after open will discard the FD, and the FD reused with the inode will be closed again after close failure. After corresponding repair **10/10**。
4. The first observation of directory compilation counterexample actually failed; delete the non-authoritative rmdir path. Also added oversized residue not reading/not granting authoritative test and budget fixed error codes.
5. Latest targeted writer **12/12** Add snapshot **12/12**,total **24/24**, 0 fail/cancel/skip, exit 0. Daemon build:ci with diff check exit 0.
6. Tracker mode executes independently **1/1**, exit 0, the fingerprints are consistent before and after execution. Three-file independent static narrow review remaining confirmed finding 0; it is not a combined review.

The complete set of Daemon session73621 has actually ended.**2,780/2,780**, 0 fail/cancel/skip, exit 0. Node's built-in reporter completes the logs locally `output/e6-20260928/U-office-writer-daemon-full-20261004.log`;The SHA-256 is exactly the same before and after running the 3 product/test files. TAP top `1..2673` Including nested cases, the final tests/passes are all 2780, and the top-level serial number is not used as the total number of tests.

#### Clarify the unfinished formal chain of facts

- The actual return of the native API must be latched at the original return point; subsequent ledger/readback/Host COMMIT errors cannot be written as native not returned.
- write must be realistic `bytesWritten`, cannot be requested `sizeBytes` replace.
- Formal Host resource lifetime ID is bound to open effect/source/member, numeric FD does not provide recoverable authority; full holding and recovery of unknown/retained FD still needs to be completed.
- The complete members/resources/effects final state, as well as the pure Core whole-file verifier, original parent+producer pair atomic sealing and all children fan-in have not yet been implemented.
- Fixed production route, live Office/Cua/Chrome enforcement, retained restart, answer continuation/ACK/recovery and joint acceptance of fresh packaged macOS continue as planned.

This increment does not open U gate, issue safe, relax old patch verifier, or change the real database or history. Node path checking does not pretend to be hostile ABA's Atomic OS protection. Failed residues and retained/unknown are not marked as complete closures.

## Office No-Start Checkpoint 2026-10-05

### Office no-start implementation checkpoint — 2026-10-05

This is a user-requested WIP backup for the existing Draft PR #507, not a release,
merge or acceptance verdict. The implementation workspace remains the dedicated
Packaged acceptance continuation worktree on `codex/e6-safe-continuation`. The preceding saved commit is
`47c2e829fa8ef0d486a0b94e5bcc712997a6cad1`.

#### Saved implementation

- Independent, append-only Office no-start receipt types and migration 151.
- Receipt records revalidate the original prepared execution, effects, resources,
  required descendants and source; the journal pair is settled atomically.
- Original live Office and journal entry latches must agree; a callback that entered
  is not no-start merely because the native operation did not enter.
- Irreversible reservation/plan closure is separate from settlement intent.
  Pending children cannot prematurely claim receipt identity or settlement time.
- Receipt digest/time intent is retained across transaction rollback and lost ACK.
  Tracker release remains after the committed producer/parent settlement.
- Closed Office ancestors block forward execution and new children without denying
  an already-entered child its original, bounded cleanup capability.
- Fifteen standard no-start regression cases were added, covering actual writer
  closure, descendants, transaction faults, stale/foreign capabilities and retained
  readonly resource rejection.

#### Verification boundary

All three authors froze their files before this checkpoint. Whitespace checks and
the new test file's Node 22.22.1 syntax check pass. The no-start implementation has
**not** yet been uniformly built, independently reviewed or run against its new
standard suite. Do not claim this checkpoint is GREEN.

The preceding baseline Core full result is 1897/1897, exit 0, with 1643 consumed
inputs unchanged. It ran on the existing dist and does not validate the newly added
no-start sources. The preceding Daemon full 2872/2872 likewise does not prove this
new implementation. The original actual no-start repro was 0/1, exit 1.

#### Resume once, from the first incomplete gate

1. Root reads the frozen receipt, migration and live-state settlement changes.
2. Uniform Core/Daemon build; run the original no-start repro and new standard suite.
3. Required Office regressions and current-input full gates; preserve actual failures.
4. Creator-bound directory proof and all six fixed local Office production routes.
5. Remaining live/restart/answer/ACK/delivery/recovery/API/UI checks, fresh packaged
   macOS Computer Use, combined review, CI and final integration.

The public U gate remains closed. The complete implementation, packaged acceptance, U/T and Harness objective
remains active. Do not redo completed duration/H2/R03/MCP/Media/Reviewer slices or
repeat this backup without a new user request.

## Office Observation Boundary 2026-10-05

### Office writer observation and no-start boundary

#### Scope and status

Continuation of the current packaged acceptance/U implementation, after the saved no-start
checkpoint `178f1169`. This is not a release, packaged acceptance, or completion
of the implementation, packaged acceptance, U/T, and Harness objective. Public user-input admission remains disabled until the
whole production/recovery/GUI chain is proven.

#### Confirmed failure

Two actual Node FS/SQLite scenarios returned `known_no_start` and released both
original barriers while a real readonly target FD remained open:

1. Terminal INSERT was rolled back by a COMMIT failure before native COMMIT.
2. Terminal artifact creation failed before the original seal API was entered.

Both had zero mutating callback/native/effect entry. The original receipt reader
checked resources only if a persisted terminal existed. A missing terminal was
incorrectly treated as absence of resource observation. A retained terminal
claim alone did not protect the artifact-before-seal case.

#### Authority chain

`fixed writer -> Tracker -> original Core ticket -> pair/owner/forward gate`

- Before the writer can retain even a readonly native resource, Core latches
  `writerObservationStarted` on the original WeakMap-owned execution state.
- The bit is monotonic across COMMIT rollback and lost acknowledgement. It does
  not mark either journal role as mutating/launched.
- Admission already closed: reject outside all final-observation paths. Do not
  open resources or fabricate a failed terminal merely to explain rejection.
- No-start first permanently closes the original Office lifecycle. If observation
  started or a seal claim exists, the exact original persisted terminal must be
  present. Validation failure retains both blockers and does not pin a receipt
  digest/timestamp.
- A failed terminal can support no-start only when it is unpublished, every
  resource is an actually closed member-read resource, and all existing exact
  effect/descendant/history checks also succeed.
- A never-observed original ticket may still close as genuine no-start. Empty
  persisted rows, reconstructed tickets and caller booleans remain insufficient.

#### Persistence reconciliation, not execution retry

After no-start closure rejects a missing terminal, only the fully identical
pre-existing `sealClaim` may use the dedicated terminal persistence gate. It
revalidates the original live pair/current owner, admitted/launched roles, and
absence of a settlement/receipt intent. No new artifact/digest, resource read,
child, forward effect or generic closed-lifecycle mutation is authorized.

Artifact-before-seal failure has no retained claim and remains blocked; this
change does not invent a manifest or reopen the original writer.

#### Historical evidence

The canonical no-start payload now includes
`terminal: null | { terminalArtifactId, terminalDigest }`. Every public history
read requires exact existence/identity/digest equality and both fully verified
canonical journal roles. Deleting/replacing a bound terminal is not converted
into a weaker no-terminal proof. SQL tables/columns are unchanged; no backfill
or real history mutation is performed. Earlier unverified WIP payload shapes
are not upgraded into authority by a compatibility reader.

#### Verification record

Raw RED and corrected runs remain separate. Two expected-error-code assertion
mistakes and outdated reservation retry assertions are test defects, not product
RED evidence. The meaningful product RED is the actual retained-FD failure above.

- Core/Daemon builds: exit 0 after the product change.
- Migration 151: 115/115, exit 0, real isolated populated upgrades, rollback,
  CHECK/FK/append-only/OR REPLACE boundaries.
- Corrected original Office matrix: 94/94, exit 0; independent original terminal
  suite also passed on the same frozen product build.
- New native resource boundary: final 5/5, exit 0; both real retained-FD scenarios
  retain terminal=0, receipt=0, blockers=2, local releases=0.
- Current Core full: 2019/2019, exit 0. Product inputs are frozen; later only one
  Daemon-only test assertion changed from an unprefixed to its actual typed code.
- Daemon final full: 2892/2892, exit 0, with zero failures/cancellations/skips;
  original handle 37204 was collected to completion, not restarted. The final
  3821-input manifest was rechecked after completion, exit 0. The old 2872
  baseline and deliberately interrupted intermediate run are not this result.
- Independent closed-readonly positive: 1/1, exit 0. The original target FD
  was actually read and closed (then EBADF); a complete failed terminal enabled
  original-ticket no-start with exact terminal binding. Independent SQLite
  readback confirmed pair COMMIT before binary and parent barrier release.
- Independent product-path review: no additional blocking finding, read-only.

Detailed receipts/logs are in the local packaged acceptance directory. This record
does not establish creator-bound directory authority, six fixed Office production
routes, full user-input continuation/delivery/restart recovery, packaged GUI or
combined review/CI completion. Those remain mandatory next work.

#### Remote checkpoint boundary

The user requested an additional WIP backup to existing Draft PR #507. This
checkpoint contains this observation-boundary implementation, its standard
regressions and this design record. It does not upload ignored QA databases,
native fixture output, packaged apps, screenshots or credentials. No main
merge, release/version bump or history rewrite is part of this save request.

## Office Readonly Closure Facts 2026-10-06

### Office T2 — original readonly descriptor closure observations

#### Scope and authority

`ProtectedHostStagePaths.readTerminalClosureFacts()` is an immutable snapshot
of the original directory descriptor capture and close slots. It is not a
live custody capability, mkdir creator proof, continuous canonical window,
Core certificate, journal settlement or permission to delete a path.

The reader performs no filesystem I/O. It never exposes an FD integer,
reopens a pathname, stats a potentially reused descriptor or adopts another
inode. Original uid/mode come from the first successfully matched acquired
descriptor, rather than a post-close observation.

| Observation | Meaning |
|---|---|
| `acquisition: returned`, `firstIdentity: matched` | Original open returned and its first fstat matched the captured directory identity. |
| `state: retained`, `close: not_entered` | Historical slot still holds its original descriptor; this is not a current-path check. |
| `state: unknown`, `close: unknown` | The original close was entered and tombstoned before the call; its return is not confirmed. |
| `state: closed`, `close: returned` | That original close returned normally. |
| `state: unknown`, `close: not_entered` | Original descriptor loss/reuse was detected before close; no close was issued against the foreign integer. |

Every snapshot and row is frozen. Later close operations do not mutate an
earlier snapshot. An unknown outcome stays unknown; reading or repeating
cleanup cannot change it to returned. Original close order, tombstoning,
partial-capture cleanup and all existing pathname/source/native guards remain
unchanged.

#### Necessary remaining T2 work

The fixed original Supervisor/cache/runtime/scope bridge must bind to the
original Core V2 ticket. It must verify actual actor inventory, source,
canonical destination and protection coverage, independently of replaceable
fixture methods. The bridge must separate closing original readonly FDs from
releasing the controlled-process protection lease.

The intended settlement order remains:

1. Original parent/producer tickets and required child roster are ready.
2. Lock forward admission; verify original retained custody in the owning
   Core readonly transaction window.
3. Close original Host FDs once, retaining the protection map as
   `closed_pending`.
4. Independently verify and commit the V2 certificate and atomic journal pair.
5. Read back that same original committed pair before releasing protection.

The closure facts added here support step 3; they cannot implement steps 2,
4 or 5 by themselves. The Core safe-unavailable stub and current native-only
`coreSafe: false` outcomes remain in force. No product MCP route is enabled by
this change.

Full Access or another unrestricted same-UID program is outside the controlled
process isolation promise. This change does not expand that boundary.

#### Verification recorded on 2026-10-06

- Test-only baseline: five new cases failed because the reader was absent.
- Fresh Daemon TypeScript build passed with Node 22.22.1.
- Five new real-FD cases passed, covering immutable no-I/O snapshots, actual
  close return loss/foreign reuse, actual EBADF/reused inode and path displacement.
- A sixth focused case passed at the synchronous close-entry boundary:
  reentrant reads see unknown before the syscall returns, never premature closed.
- Eight existing original-descriptor cleanup regression cases passed.
- All selected cases had zero failures and zero skips. These are local
  descriptor lifecycle tests, not full Office product, macOS 26 kernel,
  continuous-window, hosted CI or packaged GUI acceptance.

Raw logs remain in the isolated ignored QA output; no database, private content,
credentials or descriptor integers are published in the evidence API.

## Reasoning Autoreview Checkpoint 2026-09-14

```yaml
---
status: in-progress
branch: codex/reasoning-summary-autoreview-implementation
timestamp: 2026-09-14T08:19:13+08:00
files_modified:
  - docs/maintenance/development-handoffs.md#reasoning-autoreview-checkpoint-2026-09-14
  - docs/design/platform/plans/evaluation-gap-closure-plan.md
---
```

### Inference summaries and automated audit execution checkpoints

> This article is an execution checkpoint to prevent duplication of research after context compression, not a new product design proposal.
> Read this article first when resuming work, and continue directly from the "next step of execution sequence". It is prohibited to re-do the entire Codex source code check unless real evidence contradicting this article emerges from implementation or testing.

#### 1. Current goals and constraints

- Updated baseline: actual implementation tree included `origin/main` of `76790031`. The branch is `codex/reasoning-summary-autoreview-implementation`;H07 has been submitted to `47338dc1`, the H08 evaluation foundation is recorded by the next atomic commit containing updates to this article.
- Actual development tree:`<isolated-implementation-worktree>`。
- of colleagues `<main-checkout>` Read-only, it is prohibited to modify, clean, reset or overwrite the WIP.
- Original `<historical-recovery-worktree>` Do not modify it directly yet; the differences will be controlled and synchronized after verification is completed.
- Only tests and packages macOS, not Windows.
- Currently no PRs are being pushed or created. The user has explicitly given permission on 2026-09-12: When there are too many uncommitted contents and hinders continued development, a local recovery checkpoint submission can be created first. Such submissions are only for preservation and recovery, do not represent PR-ready, and are not a substitute for subsequent review, testing, and organization of submission history by feature.
- Real model acceptance uses configured compatible relay (example `https://relay.example.com/v1`); the key is only suffixed from the environment `_2` Variable reading, writing to documents, logs, command output or screenshots is prohibited.
- The historical combined WIP has been saved through local checkpoint submission; subsequent local submissions will continue to be created according to independent and verified functional boundaries, and the recovery checkpoint itself will not be directly regarded as a mergeable PR.

#### 2. Completed and non-repeated source code verification

##### 2.1 Codex reasoning summary product semantics

Codex settings offer four levels:

- automatic
- concise
- detailed
- none

The conclusion has been confirmed: the inference summary is a publicly available model summary and is not equal to the original inference process. The UI MAY display safe summaries, but MUST NOT display raw chain-of-thought, streaming thinking text, or provider private reasoning content as summaries.

##### 2.2 History Pi SDK 0.84.4 and OpenAI Responses behavior

This section records historical SDK behavior verification from 2026-09; current `@earendil-works/pi-ai` and
`@earendil-works/pi-coding-agent` Has been unified upgraded to 1.1.0.

Confirmed:

- OpenAI Responses requests are sent by default when there is reasoning effort `reasoning.summary = "auto"`。
- `SimpleStreamOptions` not public `reasoningSummary` field, but existing `onPayload` The boundaries can be safely adjusted to `auto`、`concise`、`detailed`, or remove the summary implementation `none`。
- Pi will `response.reasoning_summary_text.delta` and `response.reasoning_text.delta` are converted to `thinking_delta`, so it cannot be based on the flow formula `thinking_delta` Determine which text can be made public.
- final thinking block `thinkingSignature` JSON save `item.summary` and `item.content`。

Security rules are locked to:

1. Only those that pass the verification `thinkingSignature.item.summary` Read the public summary.
2. Disable reading `block.thinking` or `item.content` as a public summary.
3. When the provider does not have a security summary, it will only display "thinking" during operation and will not forge the summary after completion.
4. original `assistant_thinking_delta` It only drives the running state and does not enter the persistent public transcript.
5. Non-OpenAI Responses providers do not modify the payload and do not use ordinary thinking as a security digest.

##### 2.3 Reasoning summary events and projection decisions

Use an independent typed reasoning-summary read model and do not disguise the reasoning summary as `ExecutionAction`. The reason is `ExecutionAction` Is execution evidence of facts such as commands, tools, and files; mixed in summaries can contaminate TerminalReport, multi-agent fan-in, and completion decisions.

Events are recommended to remain:

```ts
assistant_reasoning_summary {
  text: string;
  parts: string[];
  semantic: "safe_summary";
  source: "openai_responses";
  truncated: boolean;
}
```

Projection rules:

- Extracted from a valid signature at task boundaries by the Runner.
- Contracts are responsible for type and run event verification.
- The daemon persists and exposes a canonical data source that can be reconnected/restarted.
- `conversation-ui-core` Projected as an independent reasoning item.
- Normal conversations, Agent private chats, channel outer layers and channel child Agents reuse the same renderer.
- `ConversationTimelineReasoningRenderer` Fact lines are no longer used `TimelineFactRow`, changed to a weakened document lane.

##### 2.4 Automatic review of pre-implementation baselines

The existing setup already has:

- `ask`
- `smart / Help me approve`
- `always`

then `createRunApprovalHandler()` Still only create pending approval and wait for manual,`smart` Not a full automated review. This gap has now been implemented in accordance with the principles of Section 2.5; this paragraph is reserved only as a source of design decisions and does not represent the current source code status.

Already exists `resolvedBy: "system-reviewer"` The public/read contract, but Store resolve input is still only allowed `"local-user"`。`WorkUnitKind` Not yet `approval_review`。`approvals.ts` It has reached about 1335 lines. It is forbidden to continue to pile the complete reviewer into this large file.

##### 2.5 Principles of automatic audit implementation

Locked to:

- Create a standalone Pi reviewer session using the currently approved provider/model.
- reviewer `tools: []`, disable MCP, Memory, Skills, Media, Delegation, and Recursive Approval.
- strict output `approve | deny | manual`。
- Illegal JSON, exceptions, timeouts, and insufficient evidence will all be returned manually and will not be automatically released.
- Retry using a shared total deadline and limited technology; explicitly deny no retry.
- Use approval revision, attempt, policy and action fingerprint for CAS to avoid approving new actions after reviewing old actions.
- Automatically approve successful writes `resolvedBy = "system-reviewer"`。
- Reuse existing WorkUnit, RuntimeEvent, and approval checkpoint without adding new services or SQLite tables.
- Automatic auditing does not equal Full Access; actions, cwds, parameters, policies, and attempt fences must be revalidated before execution.
- The reviewer is broken down into small modules such as parser, evidence builder, executor, deadline scheduler, CAS resolver, and handler integration.

#### 3. Current implementation status

##### 3.1 Summary of security reasoning

Completed and with source code evidence:

- Runner new `packages/runner-pi/src/reasoning-summary.ts`, only read those that pass the verification `thinkingSignature.item.summary`。
- Runner is `message_end` front output `assistant_reasoning_summary`,Include `text`、`parts`、`semantic`、`source` and `truncated`。
- Extract up to 32 parts and 24,000 characters; illegal signatures fail-closed and fallback to raw is prohibited `thinking` or `item.content`。
- Responses payload is supported `auto/concise/detailed/none`, and retain existing `onPayload` Returns the result; non-Responses providers do not modify it.
- Contracts have added event types and strict payload verification.
- `reasoningSummary` Has mastered RunRequest, schema, workspace default settings, request snapshot, prepared input, continuation, automation and four levels of UI.
- Daemon derives from existing RunEvent `CanonicalReasoningSummaryRecord`, supports paging scanning and daemon restart reconstruction of more than 1,000 events, without adding a new SQLite table.
- Conversation detail/reconnect fail-closed for missing reasoning collection; topic/thread reply and child Agent have thread/run through the reasoning timeline.
- raw `assistant_thinking_delta` Do not enter the public summary; Host sorting has been changed to a pre-built sequence map to avoid duplication `items.find()` O(n^2) path.
- `conversation-ui-core` Covered stale/equal revision, reconnect merge, participant/run/attempt isolation, and reasoning not entering TerminalReport/fan-in evidence.
- Common conversations, private chats, channel outer layers and child agents have been connected to the sharing `ConversationTimelineReasoningRenderer`;The final visual result must still be accepted by packaged macOS.

Accurate test results of this round:

- Runner Pi：180/180 pass。
- Contracts：338/338 pass。
- Daemon reasoning/config/prepared-input focused：52/52 pass。
- conversation-ui-core：181/181 pass。
- Web unit：338/338 pass。
- Core/Daemon typecheck, Daemon build, and Runner build passed; full combined gate must still be re-run as planned.

##### 3.2 Automatic review

Completed and with evidence of special testing:

- The reviewer uses independent modules, strict parser, bounded evidence and sensitive information clipping; the original prompt/output, raw reasoning and API Key are not persisted.
- `smart` Automatic review has been connected;`ask` and `always` Keep their existing semantics.
- Illegal output, insufficient evidence, exceptions, shared deadline timeouts, and technical retry exhaustion are all fail-closed to manual processing.
- CAS resolve support `system-reviewer`, and bind approval revision, policy, action fingerprint, Run and Attempt ownership.
- After approve, first re-verify action/policy/attempt fence, and then create fenced replacement Attempt to execute the original action.
- Run, WorkUnit, and Task are atomically closed after deny; cancellation, stale reviewer, and late results must not re-release actions.
- daemon restart only restores the exact pending approval and lost `runtime_suspend` Attempt and reviewer matching checkpoint/policy/action/evidence fingerprint; reviewer can be restored at most once, and the total Attempt limit is 2.
- External media recovery will bind a new Attempt, but will not resubmit accepted paid tasks.

Special results: Core approval-policy 67/67, approval-policy-run 94/94, automatic reviewer focused 17/17, conversation media 25/25, Daemon build pass,`git diff --check` pass。

##### 3.3 Existing links verified together

- Allow similar commands: The rule is truly persistent and the command will actually continue to be executed after a successful match. If it fails, it will not be displayed as allowed.
- Separation of responsibilities for in-session approval cards and sandbox/approval policy in settings.
- The final summary only generates the corresponding fact area when there is real execution/modification evidence; pure question and answer does not falsify the operation summary.
- The three conversations share transcripts, copy buttons, color hierarchy, and final reply aggregation.
- Sub-Agent narration, tools, questions/answers, and epilogue are presented in the order of real events.
- daemon restart, SSE reconnect, cancel, timeout, retry supersession, multi-agent fan-in, TerminalReport lineage.
- Compression failure handling, single long task compression, memory recall and freshness, tool result budget.
- restricted command, HTML opener and established seven-item execution capability matrix.

##### 3.4 Harness H06 Document Change Authority

Completed and with evidence of special testing:

- Pi native `edit/write` fallback deleted; Host missing `handledResult` When fail-closed, Ling is no longer bypassed.
- Daemon has uniformly taken over native write, exact edit and Codex-compatible apply-patch, and is connected to the same ToolExecution prepare/approval/claim/execute/evidence life cycle.
- typed `file_create` Use existing-parent, hard-link no-clobber; patch-shaped typed create is directly rejected and ordinary overwrite writes will not be returned.
- Recheck cancellation, attempt, policy, path, symlink and `.ling-stack`;Update using fsync + atomic rename in the same directory and retain file execution permissions.
- Partial failure of multiple files only rolls back the path that has been written this time and still matches postimage; triggered by external concurrent modifications `diverged/unknown_outcome`, will not be overwritten.
- Startup recovery uses the hash-only pre/post basis in the policy artifact to separate expired file execution into `not_applied`、`applied`、`diverged`;Status and evidence refs are committed in the same SQLite transaction.
- H06 evidence: Runner Pi 182/182, Core Harness/ToolExecution 24/24, Daemon broker/approval/workflow/patch/recovery 233/233, narrow bounds 41/41; Runner/Core/Daemon build vs. `git diff --check` pass.

This part has not yet undergone complete warehouse testing and packaged macOS acceptance, so it only declares that the H06 implementation is completed, and does not declare that the entire Harness or the overall plan is completed.

##### 3.5 Harness H07 External Runner tool consistency

Completed and with evidence of special testing:

- External runner no longer reads configuration self-reported `conformancePassed` Boolean; tool authorization comes from the typed receipt bound to the adapter revision.
- Registry checks curated tools, side-effect class, evidence commit, abort propagation, Attempt fencing and workspace boundary when selecting runner; fails to write stable `runner_tool_conformance_failed` reason.
- Adapter receives the actual `tool_proposal` Then check the receipt, revision and requested tools of this run again. The missing receipt, old revision, unrequested tools and side effect tools are all fail-closed.
- Currently Codex App Server and OpenClaw ACP are only open `read/grep/find/ls` and `none/workspace_read`;Native commands, writing, networking, credentials, external delivery, and MCP continue to be disabled.
- `approvalBridgeVerified` Hardcoding has been removed; external backends claiming approval/native-resume capabilities do not automatically become Ling's execution facts.
- The Readiness API changes to output tool execution conformance evidence item by item, and no longer uses a boolean to deduce that tool surface, approval, workspace and artifact have all been verified.

Special results: Daemon build pass; runner registry/readiness/external adapter/bridge/conformance, hydration, reconstruction and approval recovery 63/63; Contracts 85/85; API client 52/52; Core fallback/migration 2/2; Web typecheck and `git diff --check` pass. Full position and packaged macOS still belong to the final combined gate.

##### 3.6 Harness H08 Evaluation Foundation

Completed and with evidence of special and full testing:

- migration 137 new `run_evaluations` with append-only `run_evaluation_grades`;Do not falsify ratings for historical runs.
- Suite, case, baseline, and candidate are all bound to precise artifact ID, sealed payload SHA-256, and stable hashed idempotency key; changes in definition or artifact identity will append new evaluations and will not overwrite old facts.
- Evaluation claim uses SQLite lease, claim token, revision CAS and canonical UTC time; database constraints prohibit lease-less ones `claimed/grading` Status, expired The worker cannot complete, fail, or requeue the new owner's tasks.
- Grade identity is uniquely constrained by evaluation and grader type/id/version; grade update/delete is prohibited by trigger; grade and evaluation terminal transition are submitted in the same transaction.
- The deterministic rule grader only accepts closed JSON schema and supports `deep_equal`、`contains`、`exists` and `number_range`;Unknown fields, unknown assertions, loop objects, non-finite numbers, and sealed artifact digest inconsistencies all fail-closed.
- Daemon evaluation scheduler uses an independent low-priority concurrency pool, and the default concurrency is 1; SQLite claim is authority, and timer is just wake-up; ordinary Run semaphore is not called. Internal worker exceptions will be closed by the registry, and unfinished leases are reserved for expiration recovery.
- shutdown first stops evaluation and wakes up, then waits for the in-flight worker, and finally closes the store; it will not allow the background grader to continue writing after SQLite close.

Accurate verification results of this round:

- H08 Core/Migration Compatible Centralized Access Control: 30/30 pass.
- H08 Daemon scheduler：7/7 pass。
- Contracts：85/85 pass。
- Core full volume: 990/990 pass.
- Daemon harness config, scheduler and real shutdown integration: 25/25 pass.
- Core/Daemon build vs. `git diff --check` pass。

This just means H08 is finished. model/human grader, cost/latency artifact, promotion report and G15/G18 still belong to H09; full warehouse combined gate and packaged macOS acceptance is still not performed.

#### 4. Next execution sequence

1. Continuing from Harness T9/H09: implement model/human grades, cost/latency artifact and promotion report, and keep model grader shadow-only.
2. Complete Harness dynamic delegation T10–T12, and connect existing Run/Attempt/Workflow boundaries in dependency order without rebuilding the top-level orchestrator.
3. according to `conversation-codex-style-transcript-implementation-plan.md` §6.2 Re-execute the G-00–G-12 combined gates of the current HEAD and record baseline, source code, behavior, security and combined quality evidence.
4. Verify the true forward and fault paths of Host capability/open viewer, established seven execution capabilities, structured user-input lifecycle, native sandbox descendant stop and resume, and TerminalReport/fan-in/reconnect/restart; fix the current HEAD reproducible problem.
5. Run complete test, typecheck, build, and docs/i18n/public/security/license checks; the special tests in this section must not be used to replace the full gate.
6. Packing the latest macOS client, using real relay to complete ordinary conversations, private chats, channels, multi-Agent, approval, Allow similar commands, reasoning summary four files, recovery, copy, final summary and complete small project cases.
7. Save screenshot,`semantic-state.json`、`lineage.json`, desensitization log and `case.json`;must record build hash, thread/run/attempt, model and `simulation=false`。
8. After all verifications pass, then evaluate how to control synchronization or organize submissions; still do not touch colleagues' workspaces, do not push, and do not create PRs.

#### 5. Recovery protocol to prevent another infinite loop

After context compaction or new session restoration:

1. Read this article first.
2. use `git rev-parse HEAD`、`git status --short` Confirm incremental status with recent test results.
3. Continue from the first unfinished step in Section 4; currently the only implementation starting point is Harness T9/H09 evaluation calibration.
4. Do not re-browse the entire Codex reasoning summary source code, and do not re-output the same design summary.
5. Partial review of external source code is only allowed under the following circumstances:
   - Local dependency version changes cause the API to be inconsistent with this article;
   - Compilation error proves that the field or event name of the record is incorrect;
   - Tests capture security semantic violations;
   - Users explicitly request to re-verify the latest upstream implementation.
6. Subsequent progress reports will only include new code, test results, real GUI evidence, and specific blockages.

#### 6. Complete the definition

Must meet both:

- Security digests do not reveal raw reasoning.
- Four settings really affect requests and impressions.
- Automatic auditing with fail-closed, CAS, deadline, recovery and pre-execution fence.
- The three sessions use shared transcript semantics with the child agent and maintain attribution isolation.
- Special, full, typecheck, and build passed.
- The latest macOS packaged app’s real GUI has been accepted and screenshots are left.

No claim of "completion" shall be made until these conditions have been met.

#### 7. Pending decisions

none. The remaining content at this stage is implementation and verification, and there is no need to discuss the basic semantics of the inference summary again or re-select the projection direction.
