# Ling Implementation Status Index

Status: current planning index
Owner: repository maintainers
Last verified: 2026-11-22 (App Server and Agent Operating Model source integration); 2026-11-19 (Ling Device Support Platform runtime contract and dsh-Go-derived acceptance rules); 2026-11-18 (Ling Device Support Platform, Automations P2 Run admission and historical migration verification); 2026-11-17 (Agent Execution Capabilities C1–C3, A1/A2 and R1–R3; source merged in PR #714; Desktop in-app browser M0–M5 source implementation and macOS arm64 acceptance); 2026-11-13 (F5-03 Host admission plan; F5-02 Host-backed node rerun observation; F5-01 A17 contract preflight); 2026-11-10 (safe-concurrency complete-target local verification and controlled browser acceptance; release gates open); 2026-10-31 (Memory and Skill Learning closure); 2026-10-27 (external shared skill-source decision row); 2026-10-19 (Native Execution Engines row); 2026-10-17 (P2 and bundled GStack rows); other work retains its owning plan's verification date
Document type: governance index

## Purpose

This is the only cross-feature index of unfinished or protected implementation work.
Owning contracts remain authoritative for behavior; this index answers only whether
material delivery work remains and where it is tracked.

For repository-wide navigation, use the [documentation portal](../README.md). For dated
checkpoints and review records, use [Documentation Records](../maintenance/documentation-records.md).

The [Remaining Work 14-Item Delivery Plan](remaining-work-14-item-delivery-plan.md) is the current
execution overlay for the 2026-11-18 status review. It groups existing rows by code, integration,
external acceptance and decision work; it does not replace the owning contract or turn local evidence
into a merge, deployment or Release Candidate claim.

The categories are mutually exclusive:

- **Active delivery or platform closure**: implementation or release work is currently
  defined and can proceed without a new product decision.
- **Pending product reopening or architecture decision**: code may exist, but the product
  entry or architecture is intentionally not approved for delivery.
- **Tracked follow-up without an active delivery plan**: the contract records a real gap,
  but it is not an active queue item.
- **Reference contract**: long-term boundary only, not a separate work queue.

Completed plans transfer durable behavior to their owning contracts and are deleted. Test
counts, screenshots, hashes and run diaries belong in CI or Release artifacts.

## Active Delivery Or Platform Closure

| Work | Current boundary | Closure condition |
|---|---|---|
| [App Server and Agent Operating Model](ling-app-server-implementation-plan.md) | [PR #747](https://github.com/ling-stack-org/ling-stack/pull/747) added local stdio, Unix socket and loopback WebSocket transports, Thread and Turn control and replay, Verify and Review, external Agent federation and Work Item control and evidence | Fine-grained authority, remote WSS, trusted verification, cross-session handoff, packaged clients and real-provider pilots remain in the acceptance plan |
| [Agent Execution Capabilities](agent-execution-capabilities-implementation-plan.md) | C1 bounded TS/JS code intelligence, C2 QuickJS Code Mode and C3 trusted Hooks are implemented for ordinary Pi Runs; source merged in [PR #714](https://github.com/ling-stack-org/ling-stack/pull/714). A1/A2 adds signed Webhook/GitHub/business inbox, durable claims and explicit destination result delivery with unknown-outcome reconciliation. R1/R2 adds atomic successor/reuse for ordinary materialized graphs through existing Host orchestration; advanced profiles fail closed. R3 adds persisted acceptance evidence and bounded restart-safe Goal supervision. Controlled HTTP/Pi/Host/SQLite/mock-IM regressions pass. Desktop embeds Worker/WASM/library resources; standalone bundle execution and fixed Office source/publication regressions pass | Installed-client, cross-platform, live Provider/messaging acceptance, and deployment require separate evidence |
| [Ling Multi-Agent Safe Concurrency](ling-multi-agent-safe-concurrency-implementation-plan.md) | The complete target is defined in [Ling Multi-Agent Complete Target](ling-multi-agent-complete-target.md). P1-P5 are locally implemented: Host-enforced safety/admission, isolated execution/integration/approved apply/cleanup, combined recovery, versioned registry/Skill Library authoring and read-only graph/list. Complete frozen-input scoped package regression passes with existing conditional skips; later Web conflict-repair, shared UI/localization and fixture changes have separate incremental regression and production-build live-daemon browser acceptance. Repair planning starts no Run; explicit successor execution uses new approvals and retains lineage through restart without target changes. The independent Daemon dependency-security lane passes. Controlled transport uses real macOS daemon/Pi SDK/Host/Git/SQLite/HTTP/SSE, and one separate local real-provider smoke passed provider check, real Run, durable event readback and daemon restart recovery. Public isolated selection stays off by default, macOS/Pi/enforced Broker only and candidate-only; ordinary write parallelism stays closed, QA serial without a verified artifact-only executor | Other Provider combinations, packaged/cross-platform and review/CI/merge. Local implementation, controlled transport and a single real-provider smoke do not complete release acceptance |
| [F5 Node Rerun Contract](ling-framework-complementary-implementation-plan.md) | F5-01/02/03 and R1/R2 merged in [PR #732](https://github.com/ling-stack-org/ling-stack/pull/732) with transactional intent/approval/target creation, dependency invalidation, capacity admission, one-shot dispatch, exact-fence stop, durable receipt recovery, and unknown-outcome retention. Focused Core/Daemon/API/Runner regressions and two-process restart recovery pass | Real Provider/Runner stop confirmation, A17/A18 evidence, packaged and platform acceptance remain open. Compiled templates, required-participant/intent authority and delegated/safety/isolation profiles remain unsupported and fail closed |
| [Native Execution Engines](native-execution-engines-implementation-plan.md) | T0–T6 implemented; complete frozen-source Core/daemon regression passes with explicit skips. License replacements and synthetic browser flows verified. Codex real owned scenes pass on their named snapshots. Kimi CLI 2.2.0 is installed locally; isolated real conversation, database-reopen recovery and cancellation pass after sandbox adaptation. OpenClaw real conversation/recovery pass after preventing detached self-respawn. Ling's completed-output delivery and cleanup cancellation races are repaired with adapter regression; host authority and identity revocation remain enforced. Electron IPC/migration/blocked composer have partial interaction evidence. See the validation record for source boundaries and failed historical runs | T7: OpenClaw approval/remote-stop and its retained unknown submission remain external acceptance boundaries, excluded from the Ling-only repair. Electron remaining interaction, complete Main/default startup, trusted checks/publication and production requests, other platforms/signing and language quality remain open. No production evidence was published or whole-repository pass claimed; uncertified native combinations stay blocked |
| [P2 Conversation Experience](five-point-optimization-implementation-plan.md) | UX1-UX3 source/local complete with concerns. Rebased onto `origin/main@a44c4377`; Core 3339, Daemon 4899 plus one existing skip, Runner 407, Contracts 88, API 91, Web 520, Desktop Node 2426 plus four conditional skips, renderer 28, accessibility 3 and P2 browser 285 pass. No UX4 | Review/CI/merge plus provider, installed-client, native Windows and packaging gates remain open. Native follow-up uses a local protocol fixture and normal chat, not all-surface external execution. Unknown effects stay blocked; original failed/interrupted reports remain retained. |
| [Bundled GStack Client](gstack-bundled-client-upgrade-implementation-plan.md) | Independent source delivery for GStack `1.91.101.0`, all 57 skills, original TestSavant, package-owned browser, source publication, follow/pin/rollback, and frozen resource binding | Review and merge the source PR, then complete Mac/Windows package, simulated-offline, damaged-resource, and 57 real-workflow acceptance without mixing the separate conversation answer/recovery UI follow-up |
| [Channel Execution Completion](channel-execution-completion-implementation-plan.md) | Required-participant fan-in, operation evidence, TerminalReport/source-Turn convergence, clean-break Attempt fencing, restart recovery, migration rollback/reopen, and aggregate source verification are green on the isolated delivery branch | Review the isolated diff, open PR/CI, merge, verify the actual remote `main` merge commit, then clean exact QA resources |
| [Channel Context Processing](channel-context-processing-layer-implementation-plan.md) | Source-level condensation ownership, quote eligibility, scope/visibility checks, id-only rejection diagnostics, centralized summary and public API/artifact redaction, SQLite lineage persistence and daemon-startup projection reconstruction are implemented locally. Public workflow evidence pattern-redacts normal candidate text, withholds private/secret-adjacent bodies and redacts artifact labels while preserving durable records. Startup now rehydrates private-chat, workflow-proposal, workflow-step, channel-reply, selector, specialist and evidence-inspect views with the persisted `contextViewId`; role views rebuild from the durable source turn and scoped projection, while request-specific channel/selector freshness remains projection-owned. Core/Daemon context regressions pass | Web/security acceptance, real-browser evidence and packaged/platform validation remain open |
| [Chrome Browser Built-in Plugin](chrome-browser-built-in-plugin-implementation-plan.md) | Manual V1 pairing and six approved browser tools exist; Native Messaging `0.1.1` implementation is active | Automatic Host connection, dual-platform package gates, real Chrome acceptance and Store resubmission close |
| [Desktop In-App Browser](desktop-browser-implementation-plan.md) | M0–M5 source implementation: isolated per-workspace Electron profiles, authenticated one-claim runtime, twelve MCP tools through existing approvals, shared conversation Browser dock, link routing/restoration, annotations, history/download/site policy, bounded CDP/WebMCP, bookmark import and unpacked MV3 session extensions. Real Electron macOS arm64 and controlled local-site acceptance pass | Real model annotation-to-edit proof, daemon policy deny/revoke scenarios, Windows/native view, signed package/clean host, CI review and merge remain open; passwords, contacts, Chrome Web Store and arbitrary full-browser CDP are out of scope |
| [Project Defect Remediation 2026-09](project-defect-remediation-plan-2026-09.md) | Source remediation and automated Web/daemon/native regression are green across right-dock review, Runs, Profile i18n, Native Broker startup, and Native migration | Real macOS/Windows packaged-client and Chrome-extension environment acceptance closes |
| [Workspace Command Rule Approval](workspace-command-rule-approval-implementation-plan.md) | Approval contracts, storage, daemon matching, and Composer split-button implementation exist | Real-browser proof of once versus persistent approval, cross-surface/restart behavior, revoke, and unsafe-command rejection closes |
| [Permission Presets](codex-inspired-settings-permission-presets-implementation-plan.md) | Enforcement modes and the daemon-owned `POST /runs/policy-preview` slice merged in [PR #732](https://github.com/ling-stack-org/ling-stack/pull/732). The endpoint reuses `resolveSessionRunPolicy`, validates channel/task scope and approval profiles, and is read-only | Verify that the Preset UI, effective preview and run audit agree with daemon enforcement in the browser |
| [Provider Model Catalog And Discovery](provider-model-catalog-and-discovery-p15-implementation-plan.md) | Implemented and verified: versioned catalog, native discovery adapters, secure saved-key discovery and workbench provenance | Daily catalog PR review and normal provider connector maintenance continue |
| [Conversation Surface](conversation-surface-contract-implementation-plan.md) | Shared primitives and initial package extraction are implemented | WorkCell, evidence, attachment, package CSS and Desktop-consumption boundaries close |
| [Conversation Media Generation](conversation-media-generation-tools-implementation-plan.md) | Shared image/video tool registration, explicit/default target resolution, three-surface integration, idempotent paid-task creation, cancellation, retry and restart recovery projection are implemented; Core 3/3, Daemon 25/25 and Runner-Pi 6/6 focused tests pass | Real paid Provider/browser acceptance, cost/approval evidence and signed packaged-client verification remain open |
| [Conversation Right Dock Responsive Visibility](conversation-right-dock-responsive-visibility-implementation-plan.md) | Shared requested/rendered/available state and narrow-width layout ownership are implemented | Real-browser proof at and around `900px` across channel, normal conversation, and private chat, including restoration and no reserved blank region, closes |
| [Bundled CUA Driver](cua-driver-bundled-embedded-implementation-plan.md) | Packaging, integrity and platform foundations exist | Computer Control Settings surface and remaining signed platform gates close |
| [Desktop Computer Use PiP](desktop-computer-use-picture-in-picture-implementation-plan.md) | Renderer and fail-closed local harness exist | Signed macOS, Windows, assistive-technology and clean-host release gates pass |
| [External Work Phase 8.0](external-work-phase-8.0-adapter-registry-implementation.md) | Fixed GitHub/Linear adapter registry, shared poll/import path, source keys, secret metadata and target-scoped reconcile are implemented locally with focused Core/Daemon regressions | Review, hosted CI, merge and live provider acceptance remain open; no new provider or mutation path is enabled |
| [External Work Phase 8.1](external-work-phase-8.1-workspace-git-remote-implementation.md) | `workspace.gitRemoteUrl` validation, redaction, explicit gated clone, checkout evidence and blocked recovery are implemented locally with focused Core/Daemon regressions | Review, hosted CI, merge, private-remote and packaged acceptance remain open; provider identity remains separate from checkout transport |
| [Ling Agent Session](ling-agent-session-implementation-plan.md) | Initial P1-P6 control-plane slices exist | Durable identity, instruction, report and execution ownership decisions close |
| [Memory Review Policy](memory-review-policy-implementation.md) | MRP.1-MRP.5 and first MRP.7 surface exist; review remains in existing ownership surfaces | Full considered/excluded/supplied recall audit closes |
| [Office Documents Native Plugin](office-documents-native-plugin-implementation-plan.md) | Source implementation and automated acceptance are complete | Real Excel/WPS acceptance and Windows/macOS packaged driver gates close |
| [Sidebar, Approval, And Proposal Dialogs](sidebar-approval-proposal-dialogs-implementation-plan.md) | Sidebar context previews, runtime approval queue, and channel proposal dialog boundaries are defined | Focused Web, Playwright, and real-browser acceptance across all three surfaces closes |
| [Thread-First Work History](thread-first-work-history-implementation-plan.md) | V1/V2 storage, evidence, archive and fork foundations exist | Diagnostics UI placement and remaining V2 work close |
| [Desktop Theme Persistence](ui2.0升级/modules/settings/10-Desktop-Theme-Pack-Persistence-implementation-plan.md) | Web, repository and Apple Silicon implementation exist | Intel macOS and Windows packaged gates pass |

| [Shared Component Theme Presentation](component-theme-presentation-implementation-plan.md) | Local implementation complete: shared appearance ownership, Night/Ocean/Journey refinement, 85 UI + 26 conversation tests, Web build/lint and browser cases pass; current evidence is in [validation](component-theme-presentation-validation.md) | User art review; real daemon/model paths and signed Desktop acceptance remain unverified; no theme PR or merge in this round |
| [Official Scene Themes And Custom Media Background](full-window-theme-background-implementation-plan.md) | Six built-in themes are implemented locally; custom PNG/JPEG/static WebP/MP4/WebM overrides remain local under the hardening contract | Final visual review, public-redistribution clearance, signed macOS/Windows packages, native drag/drop, resource budgets and assistive-technology gates remain open |
| [Ling Journey UI Visual Adaptation](ling-journey-ui-adaptation-implementation-plan.md) | P0–P6 basic palette/background and functional checks exist; component refinement and shared conversation surface adaptation are local | Current local test/screenshot results and remaining Desktop acceptance boundaries are maintained in the hardening contract; no theme PR or merge in this round |

## Pending Product Reopening Or Architecture Decision

| Work | Decision required |
|---|---|
| [External Agent Skill Discovery And Adoption](external-agent-skill-discovery.md) | Approve the **Local skill folders** section, fixed `.agents/skills` scope, client-local ignore, and the P16 boundary guards before the UI slice is accepted; implementation plan tracks remaining gates |
| [Core Tools Runtime Boundary](core-tools-runtime-boundary-implementation-plan.md) | Approve removal of built-in tools from Plugin presentation while preserving approval and diagnostics ownership |
| [Mobile Remote Access](mobile-remote-access-implementation-plan.md) | Mobile remains outside current acceptance until explicitly reopened after security review |
| [Ling Device Support Platform](ling-device-support-platform-implementation-plan.md) | Runtime slices are pending. D6 tracks PC-owned tasks over the Gateway and D9 tracks standalone Mobile. D10–D13 track developer sessions, PC assistance, first-party Ling Server connectivity, and hardware protocol work. D14–D22 define the cross-device AI execution fabric, edge runtimes, twins, events, resources, safety, fleet, model context, and conformance. [Runtime contract](ling-device-support-platform-runtime-contract.md) · [Device Fabric](ling-device-fabric.md) · [Implementation plan](ling-device-support-platform-implementation-plan.md) |
| [Work Board Reopening](ui2.0升级/modules/14-Work-Board-implementation-plan.md) | Reopen only after workspace projection and fresh browser acceptance |
| [Startup And Diagnostics Reopening](ui2.0升级/modules/settings/08-Startup与Diagnostics-implementation-plan.md) | Reopen only after product-copy and current-state revalidation |
| [Workspace Tools Embedded Reopening](ui2.0升级/modules/settings/09-Workspace-Tools嵌入态-implementation-plan.md) | Reopen only after shared shell, scroll and overlay revalidation |

## Tracked Follow-Ups Without Active Delivery Plan

These are real gaps, but they must not be described as currently scheduled work.

| Contract | Remaining boundary |
|---|---|
| [Code Review And Security Scan Workbench](code-review-and-security-workbench.md) | Local working-tree/branch/commit review and two-stage security assessment, immutable snapshots, tool-free Pi Runs/artifacts, durable phase/stale/triage state, anchored comments, instructions and lazy full/Dock Diff UI are implemented. Scoped browser acceptance, an independently inspected six-case/nine-request text-model quality smoke and native review are complete; CI and mainline merge are separate release checks. GitHub PR sources, full/deep/external scanners and remediation remain later stages; packaged-client acceptance is unverified. |
| Memory and Skill Learning release gates | Source implementation, review, CI and mainline merge are complete in PR #627; macOS/Windows packaged FTS/native acceptance and CPA monetary rate remain unverified. Native LanceDB remains outside default bundles; these are release follow-ups, not evidence that source behavior is incomplete. |
| [Provider Hardening And Media Adapters](provider-hardening-and-media-adapter-completion.md) | Jimeng live generation and stored-artifact image-edit materialization |
| [Two-Layer Configuration](two-layer-configuration.md) | Provider-profile cleanup and remaining Keychain migration, shared with [runtime inheritance](runtime-provider-secrets-inheritance.md) |
| [Workspace State Storage](workspace-state-storage.md) | Opt-in rollout and remaining migration ownership |
| [AI Councils](ai-councils.md) | Council runtime and remaining product surfaces |
| [Governance Notifications](channel-and-agent-governance-notifications.md) | Teammate-private delivery and Ling Agent/workspace digest |
| [Conversation Memory Citations](conversation-memory-citations-and-sources.md) | Transcript citation footer and active source presentation |
| [Conversation Activity Summary And Exploration Batching](conversation-activity-summary-and-exploration-batching-detailed-design.md) | Projection and exploration-batch source slices exist; package/build, reconnect, restart, lineage and browser integration remain in the 14-item delivery plan |
| [Input Materialization](input-materialization-detailed-design.md) | Text, link, PDF, OOXML, image and direct-message materialization slices exist; cache, restart, Desktop/Web and evidence-detail hardening remain |
| [Media Production Image To Video](media-production-image-to-video-detailed-design.md) | Source implementation is locally verified; real Provider acceptance still requires explicit paid authorization |
| [Multi-Agent Requirement Shaping](multi-agent-app-detailed-design.md) | Base shaping contract and projection exist; specialist contribution packets, collection/fan-in and detail route remain; safe concurrency is separately active above and ordinary write parallelism stays closed |
| [Native Skill Recording](ling-native-skill-recording-p0-detailed-design.md) | Daemon, Run Inspector, artifact and Skill Library entry points exist; message-overflow source refs, Web E2E and accessibility remain |
| [SQLite Modularization](sqlite-storage-modularization-next-slices.md) | Session/event/intervention/work-unit/semaphore/recovery stores are integrated; persistence, CAS, heartbeat, stale recovery and public API ownership verification remain |
| [Automations](automations.md) | Durable definitions/runs, scheduler, approval and signed ingress exist; bounded monitor sources, fingerprint persistence, unchanged/no-op history, finding artifacts, monitor notifications and Web projection are locally verified. Failed or occupied Run admission leaves a matching observation eligible at the next poll. Source merged in [PR #732](https://github.com/ling-stack-org/ling-stack/pull/732). Desktop delivery and external destinations remain |

## Reference Contracts, Not Separate Queues

| Document | Role |
|---|---|
| [External Work Roadmap](external-work-roadmap.md) | Shipped phase ledger and ordering authority for the active 8.x plans |
| [Conversation Plan And Goal Modes](conversation-plan-and-goal-modes.md) | Active product and control-plane contract |
| [Runtime Control Plane Roadmap](runtime-control-plane-roadmap.md) | Single phased roadmap for operator, daemon-owned state and transport evolution |
| [Runtime Control Plane Detailed Design](runtime-control-plane-detailed-design.md) | Object, API, event, ownership and verification contract |

## Maintenance Rules

- Update this index in the same change that changes a material work status.
- Do not infer implementation state from filenames or old phase numbers.
- A completed plan must move durable rules into its owning contract and be deleted.
- A real but unscheduled gap belongs in the tracked-follow-up table, not the active queue.
- Platform evidence plans remain only while a real signing, architecture or target-platform
  gate is open.
- Security, approval, recovery, migration and release boundaries require explicit review
  before consolidation.
