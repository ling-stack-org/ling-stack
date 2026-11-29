# Documentation Governance And Cleanup Record

Status: historical classification and cleanup record through 2026-10-08
Historical cleanup baseline: `ea8c40e3a1f6a083df64c0a69e252805bc96a320`
Source baseline for this refresh: `958fe499100cc4874e938eee45f6f92a9caa23d0`
Last cleanup refresh: 2026-10-08
Owner: repository maintainers
Last verified: 2026-10-08 (paths, classification and counts)

Current navigation is maintained by the [documentation portal](../README.md), the
[documentation records index](documentation-records.md), the
[design index](../design/README.md), and [Implementation Status](../design/governance/implementation-status.md).
This file records the October 2026 cleanup snapshot and its retained classification. It
is not a current complete manifest of the documentation tree.

## Outcome

The cleanup started with 549 Markdown files in the `docs/` working-tree baseline. After the
general cleanup, UI2 consolidation, and implementation-plan normalization, 213 Markdown
files remained. The open-source-readiness batch added two long-lived governance and
release documents, the data-revalidation contract, and the secondary-copy contract added
four current authorities. Subsequent conversation-continuity, Sidebar-stability, and Chrome
plugin work added four protected authorities. The 2026-08-27 incremental batch removed one
superseded selector and two completed Sidebar implementation plans, refreshed their inbound
links, and classified ten current documents that had been added since the previous ledger
update. The 2026-09-03 cleanup removed 38 test screenshots, removed three completed or
superseded documents from the default branch, and classified five still-current documents
plus the CI maintenance guide. The classified tree at that checkpoint contained 233
Markdown files, a net reduction of 316 files. Retained Classification records the October
2026 inventory below.
The governance record, canonical design index, implementation-status index, publication
checklist, and release policy are the long-lived navigation documents.

Historical UI2 evidence was removed in the earlier cleanup. This batch also removed the
24 screenshots reintroduced under `docs/design/clients/ui/evidence/` and the 14 screenshots
under `docs/design/validation/sidebar-approval-dialogs-2026-08-26/`. The brand asset
`docs/design/assets/ling-stack-social-preview.png` remains because it is product artwork,
not test evidence. Git history remains the historical archive for deleted captures and
documents.

The 2026-10-08 refresh moves the transcript implementation brief out of the public design
index and consolidates five dated checkpoints into
[Development Handoffs](development-handoffs.md), preserving their safety rules and
unfinished gates. The old branch-specific instructions are explicitly historical;
current delivery status remains owned by the active contracts and plans. Public guides,
development-package instructions and governance material are included in that inventory.

No runtime code, daemon API, database schema, migration, approval behavior, or release
state was changed by this documentation cleanup.

## Executed Batches

| Batch | Removed | Result |
| --- | ---: | --- |
| Explicitly superseded first batch | 4 Markdown files | Current conversation and Team OS contracts now own the preserved invariants. |
| UI2 evidence | 107 Markdown files and 660 assets | Future captures belong in CI or Release artifacts. |
| UI2 execution history | 21 Markdown files | Foundations, architecture, components, modules, themes, migration contracts, and pending plans remain. |
| Channel version lineage | 33 Markdown files | Conversation Surface Contract and the UI2 Channel module are canonical. |
| Conversation and orchestration history | 13 Markdown files | Current conversation, operation-cell, state-machine, and orchestrator contracts remain. |
| Pre-UI2 product, Settings, and visual history | 40 Markdown files | UI2 contracts replace phase and convergence documents. |
| Completed plans and phase records | 51 Markdown files | Durable behavior remains in paired contracts; implementation history remains in Git. |
| UI2 contract consolidation | 55 net Markdown files | 101 UI2 documents became 46 current contracts, release/migration authorities, and active plans. |
| Implementation-plan normalization | 14 net Markdown files | Fifteen completed or duplicate plans were merged into contracts and replaced by one current status index. |
| Open-source readiness | 2 added Markdown files | Publication governance and release policy are now explicit long-lived authorities. |
| Data revalidation policy | 1 added Markdown file | Automatic focus revalidation replaces generic normal-state Refresh controls. |
| Secondary copy policy | 1 added Markdown file | Explanatory copy is limited to decisions, consequences, dynamic state, and recovery. |
| Incremental open-source documentation cleanup | 3 Markdown files | Removed one superseded selector reference and two completed Sidebar implementation plans; current contracts remain indexed. |
| 2026-09-03 document and screenshot cleanup | 38 screenshots and 3 Markdown files | Removed test captures and completed or superseded documents; current window, environment, internationalization, right-dock, and command-rule documents remain indexed. |
| 2026-10-08 publication navigation and handoffs | 5 standalone checkpoints consolidated | Retained the original handoff content and unfinished safety boundaries, refreshed the Desktop overview, and enumerated the current Markdown tree. |

## Canonical Replacements

| Removed family | Canonical authority |
| --- | --- |
| Channel Workspace version documents | `conversation-surface-contract.md`, UI2 Conversation Surfaces |
| Collaboration cards and old conversation recovery plans | Conversation Surface Contract, Ling Agent Operation Cell UI |
| Product UX and Settings phase documents | UI2 product, foundation, component, and consolidated Settings contract |
| Skill implementation plans | Skill capability, ownership, import, editing, evolution, and source-sync contracts |
| Media canvas layout phases | Media Production Experience Refinement and Video Production Studio |
| External Work phases 2-7 | External Work Orchestration and current phase 8 adapter contracts |
| Plugin and Model Workbench layout phases | Plugin Manager and UI2 Model Workbench |
| UI screenshot and run evidence | CI or Release artifacts; UI2 Acceptance Contract keeps stable acceptance rules |
| Internationalization alignment and completed parity plans | Internationalization And Language Parity contract |
| Completed macOS titlebar layout plan | Codex Window Shell Parity contract |

## Retained Classification

The manifest below was enumerated from all `docs/**/*.md` files on 2026-10-08,
including the new public guides and retained maintenance handoffs. Each path has
exactly one class. Classification records ownership and retention, not proof that
an implementation or platform gate is complete.

| Retained class | Files | Rule |
| --- | ---: | --- |
| `CANONICAL_CONTRACT` - product and architecture contracts | 132 | Current capability or bounded subsystem authority |
| `PROTECTED_SAFETY_RUNTIME` - safety, migration, recovery, and runtime contracts | 42 | Deletion requires explicit security or architecture review |
| `ACTIVE_PROTECTED_PLAN` - active or protected implementation plans | 28 | Material work remains, or the plan is part of a high-risk implementation boundary |
| `ADR_RELEASE_API` - ADR, release, and daemon API authority | 10 | Architecture decisions, API reference, release policy and development distribution boundaries |
| `UI2_CONTRACT` - UI2 contracts | 40 | Current foundation, architecture, component, module, theme, and index rules |
| `UI2_MIGRATION_RELEASE` - UI2 migration and release authority | 2 | One compatibility record and one packaged Desktop release checklist |
| `UI2_ACTIVE_PLAN` - active UI2 implementation plans | 4 | Work Board, Startup/Diagnostics, Workspace Tools, and protected Desktop theme publication |
| `USER_GUIDE` - source setup and troubleshooting | 2 | Public user instructions; design and implementation checkpoints are separate |
| `GOVERNANCE_INDEX` - governance and indexes | 5 | Navigation, documentation ownership, asset provenance and publication checklist |
| `DEVELOPMENT_HANDOFF` - bounded maintainer transition records | 9 | Snapshot context for open native, recovery or implementation gates; not current acceptance authority |
| **Total** |**274** | |

## Path Classification

This manifest covers every Markdown file present under `docs/` at verification.
Classes are mutually exclusive. Update the path table and calculate its class counts
from the same filesystem snapshot whenever a document is added, deleted or reclassified.
Do not carry historical batch counts forward as the current total.

| Path | Retained class |
| --- | --- |
| `docs/adr/0001-platform-kernel-and-extension-host.md` | `ADR_RELEASE_API` |
| `docs/adr/README.md` | `ADR_RELEASE_API` |
| `docs/architecture.md` | `CANONICAL_CONTRACT` |
| `docs/daemon-api.md` | `ADR_RELEASE_API` |
| `docs/design/README.md` | `GOVERNANCE_INDEX` |
| `docs/design/agents/ai-councils.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/ai-teammate-custom-create-flow.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/ai-teammate-default-avatars.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/ai-teammate-private-workspace.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/ai-teammates-and-skills.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/approval-policy.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/providers/automations.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/channel-and-agent-governance-notifications.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/channel-auto-reply-router.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/channel-context-budget-manager.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/plans/channel-context-processing-layer-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/conversation/channel-context-processing-layer.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/channel-conversation-continuity-v2.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/conversation/channel-environment-information-hierarchy.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/plans/channel-execution-capability-integration-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/conversation/plans/channel-execution-completion-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/conversation/channel-message-streaming.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/channel-settings-tabbed-information-architecture.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/plans/channel-seven-execution-closure-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/conversation/channel-team-operating-system.md` | `CANONICAL_CONTRACT` |
| `docs/design/integrations/plans/chrome-browser-built-in-plugin-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/integrations/chrome-browser-built-in-plugin.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/cli-run-io-completion-p1.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/cli-v0.1.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/codex-inspired-runtime-tools-p2-permissions-shell-snapshots.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/codex-inspired-runtime-tools-p2b-shell-snapshots-follow-ups.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/codex-inspired-runtime-tools.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/plans/codex-inspired-settings-permission-presets-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/platform/codex-inspired-settings-permission-presets.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/codex-like-execution.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/codex-style-hunk-diff-review.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/codex-window-shell-parity.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/contracts-api-client.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-activity-summary-and-exploration-batching-detailed-design.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-codex-parity-component-detailed-design.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-codex-parity-visual-spec.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/plans/conversation-codex-style-transcript-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/conversation/conversation-command-execution-batching-detailed-design.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-composer-unification.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/plans/conversation-media-generation-tools-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/conversation/conversation-media-generation-tools.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-memory-citations-and-sources.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/plans/conversation-model-binding-and-creation-validation.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-performance-deferral-and-virtualization.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/plans/conversation-plan-and-goal-modes.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-response-style.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/plans/conversation-right-dock-responsive-visibility-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/conversation/conversation-right-dock-workspace-tools.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-session-full-access-confirmation.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-shared-capabilities-detailed-design.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-shared-capabilities.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/plans/conversation-surface-contract-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/conversation/conversation-surface-contract.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-surface-taxonomy.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-turn-process-disclosure.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-turn-response-ownership.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/conversation-typed-transcript-detailed-design.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/conversation/conversation-user-input-and-sandbox-integration.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/conversation/conversation-user-input-runtime-lifecycle.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/plans/core-tools-runtime-boundary-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/platform/core-tools-runtime-boundary.md` | `CANONICAL_CONTRACT` |
| `docs/design/integrations/cua-driver-bundled-embedded-detailed-design.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/integrations/plans/cua-driver-bundled-embedded-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/integrations/cua-driver-bundled-embedded.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/integrations/cua-driver-guided-installation-detailed-design.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/integrations/cua-driver-guided-installation.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/daemon-lifecycle-p0.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/daemon-modularization.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/data-revalidation-and-manual-refresh-policy.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/desktop-adaptive-layout-model-workbench.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/desktop-computer-use-picture-in-picture-detailed-design.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/plans/desktop-computer-use-picture-in-picture-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/clients/desktop-computer-use-picture-in-picture.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/desktop-shell.md` | `CANONICAL_CONTRACT` |
| `docs/maintenance/records/runtime/packaged-acceptance-history.md` | `DEVELOPMENT_HANDOFF` |
| `docs/design/platform/execution-orchestration-hardening.md` | `CANONICAL_CONTRACT` |
| `docs/design/integrations/plans/external-agent-runner-adapters-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/platform/external-runtime-decision-hermes.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/external-work-ga-hardening.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/external-work-multi-forge-adapters.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/external-work-orchestration.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/plans/external-work-phase-8.0-adapter-registry-implementation.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/providers/plans/external-work-phase-8.1-workspace-git-remote-implementation.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/providers/plans/external-work-roadmap.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/providers/external-work-status-surface.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/github-automation.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/global-feedback-toast-system.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/gstack-skill-source-sync.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/gstack-source-upgrade-lifecycle.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/evaluation-context-reliability-integration.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/governance/implementation-status.md` | `GOVERNANCE_INDEX` |
| `docs/design/platform/inline-runtime-approval-detailed-design.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/input-materialization-detailed-design.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/internal-registry-plugin-sdk.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/internationalization-language-parity.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/ling-agent-operation-cell-ui.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/plans/ling-agent-session-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/agents/ling-agent-session.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/ling-agent-terminal-report-protocol.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/ling-design-system.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/ling-framework.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/plans/evaluation-gap-closure-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/platform/ling-memory-v1.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/ling-native-skill-recording-p0-detailed-design.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/ling-web-tools.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/local-service-manager.md` | `CANONICAL_CONTRACT` |
| `docs/design/integrations/locked-computer-control-detailed-design.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/integrations/locked-computer-control-policy.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/maintenance/records/clients/macos-bootstrap-reviewed-support-2026-10-06.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/agents/managed-official-skill-source-p16.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/managed-worktree-lifecycle.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/mcp-status-boundaries-p2.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/media-automations-workbench-refinement.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/media-production-experience-refinement.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/media-production-external-workflows.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/media-production-image-to-video-detailed-design.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/memory-health-and-fanin.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/plans/memory-review-policy-implementation.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/integrations/mobile-approval-and-creation-detailed-design.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/integrations/mobile-conversation-ui2-detailed-design.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/integrations/mobile-remote-access-detailed-design.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/integrations/plans/mobile-remote-access-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/integrations/mobile-remote-access.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/providers/model-workbench-video-production-studio.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/multi-agent-app-detailed-design.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/multi-agent-orchestration-experience.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/multi-agent-orchestrator.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/multi-agent-slash-commands.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/multi-channel-concurrency.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/conversation/normal-interrupted-turn-publication.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/maintenance/records/integrations/office-daemon-source-input-checkpoint-2026-10-07.md` | `DEVELOPMENT_HANDOFF` |
| `docs/design/integrations/plans/office-documents-native-plugin-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/integrations/office-documents-native-plugin.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/maintenance/records/integrations/office-lease-checkpoint-2026-10-07.md` | `DEVELOPMENT_HANDOFF` |
| `docs/design/integrations/office-local-directory-native-v2.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/maintenance/records/integrations/office-local-execution-checkpoint-2026-10-05.md` | `DEVELOPMENT_HANDOFF` |
| `docs/maintenance/records/integrations/office-original-host-bridge-2026-10-06.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/maintenance/records/integrations/office-original-host-window-composition-2026-10-07.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/maintenance/records/integrations/office-packaged-bootstrap-checkpoint-2026-10-07.md` | `DEVELOPMENT_HANDOFF` |
| `docs/maintenance/records/integrations/office-tracker-consumer-checkpoint-2026-10-07.md` | `DEVELOPMENT_HANDOFF` |
| `docs/design/platform/openai-agents-sdk-adapter-decision-record.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/openai-agents-sdk-runtime-patterns.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/orchestrator-advanced.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/platform-architecture.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/plans/platform-native-sandbox-v1-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/integrations/plugin-manager-add-local-plugin.md` | `CANONICAL_CONTRACT` |
| `docs/design/integrations/plugin-manager.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/post-compaction-snapshot-restore.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/post-compaction-undo.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/private-execution-context-snapshot-seam.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/governance/project-defect-remediation-contract-2026-09.md` | `CANONICAL_CONTRACT` |
| `docs/design/governance/project-defect-remediation-plan-2026-09.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/maintenance/records/integrations/protected-host-launcher-integration-2026-10-05.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/providers/provider-domestic-templates.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/provider-error-retry-evidence.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/provider-generation-runtime.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/provider-hardening-and-media-adapter-completion.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/plans/provider-model-catalog-and-discovery-p15-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/providers/provider-model-catalog-and-discovery-p15.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/provider-presets.md` | `CANONICAL_CONTRACT` |
| `docs/design/providers/provider-runner-internal-modularization.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/run-compaction-task-constraints.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/conversation/run-interruption-continuation.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/run-store-facets.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/runner-adapters.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/runner-registry.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/runtime-control-plane-detailed-design.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/plans/runtime-control-plane-roadmap.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/runtime-provider-secrets-inheritance.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/runtime-supervisor.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/clients/secondary-copy-and-information-density.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/secrets-keychain.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/session-persistence.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/settings-advanced-workspace-policy-productization.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/settings-archived-items-permanent-delete.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/plans/sidebar-approval-proposal-dialogs-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/platform/sidebar-archive-conversations-teammates.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/skill-candidates-and-protocol-governance.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/skill-capability-model-and-library-simplification.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/skill-context-optimization.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/skill-editing-and-revision.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/skill-import-productization.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/skill-library-height-and-ai-evolution-lifecycle.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/skill-library-ownership-separation.md` | `CANONICAL_CONTRACT` |
| `docs/design/agents/skill-source-sync-simplification-p15.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/skills-autoreview-evaluation-integration.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/sqlite-storage-ling-and-domain-slices.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/sqlite-storage-modularization-next-slices.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/platform/startup-readiness-chain.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/state-machine-recovery.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/maintenance/records/architecture/ten-day-wip-reconciliation-2026-09-19.md` | `DEVELOPMENT_HANDOFF` |
| `docs/design/conversation/plans/thread-first-work-history-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/conversation/thread-first-work-history-v2-detailed-design.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/thread-first-work-history.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/two-layer-configuration.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/design/clients/ui/00-ui-overall-upgrade-plan.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/03-ui-acceptance-standard.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/README.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/architecture/01-react-shared-package-architecture.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/architecture/02-radix-interaction-boundary.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/architecture/03-css-ownership-and-migration-rules.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/architecture/04-web-adaptation-and-desktop-reuse.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/architecture/07-theme-registry-and-runtime-switching.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/components/01-foundation-controls-and-forms.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/components/02-overlays-and-feedback.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/components/03-navigation-and-data-display.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/components/04-conversation-and-composer.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/components/05-icons-and-theme-controls.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/components/06-desktop-compact-window.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/foundations/01-visual-language-and-design-principles.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/foundations/02-design-tokens-and-themes.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/foundations/03-layout-grid-and-page-skeleton.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/foundations/04-motion-and-accessibility.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/foundations/05-web-and-desktop-surface-guidelines.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/foundations/06-i18n-and-product-copy.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/foundations/07-iconography-and-icon-color-system.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/migration/README.md` | `UI2_MIGRATION_RELEASE` |
| `docs/design/clients/ui/modules/01-app-shell-and-global-navigation.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/03-first-use-and-initialization.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/04-conversation-interface.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/07-ai-teammate-management.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/08-Council-Workspace.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/09-Model-Workbench.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/10-Plugin-Manager.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/11-automation-runs-and-approvals.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/12-media-production.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/14-Work-Board-implementation-plan.md` | `UI2_ACTIVE_PLAN` |
| `docs/design/clients/ui/modules/14-Work-Board.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/17-Profile.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/18-Desktop-Client-Shell.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/19-Desktop-Computer-Use-PiP.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/modules/settings/08-startup-and-diagnostics-implementation-plan.md` | `UI2_ACTIVE_PLAN` |
| `docs/design/clients/ui/modules/settings/09-workspace-tools-embedded-mode-implementation-plan.md` | `UI2_ACTIVE_PLAN` |
| `docs/design/clients/ui/modules/settings/10-Desktop-Theme-Pack-Persistence-implementation-plan.md` | `UI2_ACTIVE_PLAN` |
| `docs/design/clients/ui/modules/settings/README.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/release/01-desktop-cross-platform-release-acceptance-checklist.md` | `UI2_MIGRATION_RELEASE` |
| `docs/design/clients/ui/themes/01-standalone-theme-package-product-model.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/themes/02-theme-package-schema-and-token-contract.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/themes/05-theme-asset-import-and-security.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/themes/07-ai-generated-theme-product-flow.md` | `UI2_CONTRACT` |
| `docs/design/clients/ui/themes/README.md` | `UI2_CONTRACT` |
| `docs/design/clients/web-api-facade-modularization.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/web-appshell-domain-modularization.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/plans/web-e2e-acceptance-matrix.md` | `CANONICAL_CONTRACT` |
| `docs/design/clients/web-modularization.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/work-board-review-queue.md` | `CANONICAL_CONTRACT` |
| `docs/design/platform/work-history-ia-cleanup.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/workspace-change-review-recovery-and-open-actions.md` | `CANONICAL_CONTRACT` |
| `docs/design/conversation/plans/workspace-command-rule-approval-implementation-plan.md` | `ACTIVE_PROTECTED_PLAN` |
| `docs/design/conversation/workspace-state-storage.md` | `PROTECTED_SAFETY_RUNTIME` |
| `docs/external-work-live-smoke.md` | `CANONICAL_CONTRACT` |
| `docs/getting-started.md` | `USER_GUIDE` |
| `docs/maintenance/asset-provenance.md` | `GOVERNANCE_INDEX` |
| `docs/maintenance/ci.md` | `ADR_RELEASE_API` |
| `docs/maintenance/development-handoffs.md` | `DEVELOPMENT_HANDOFF` |
| `docs/maintenance/document-cleanup-inventory.md` | `GOVERNANCE_INDEX` |
| `docs/maintenance/open-source-readiness.md` | `GOVERNANCE_INDEX` |
| `docs/pi-coding-agent-integration.md` | `CANONICAL_CONTRACT` |
| `docs/product-design.md` | `CANONICAL_CONTRACT` |
| `docs/provider-adapters.md` | `CANONICAL_CONTRACT` |
| `docs/release/README.md` | `ADR_RELEASE_API` |
| `docs/release/desktop-windows-release-decisions.md` | `ADR_RELEASE_API` |
| `docs/release/desktop.md` | `ADR_RELEASE_API` |
| `docs/release/development-packages.md` | `ADR_RELEASE_API` |
| `docs/release/evidence/README.md` | `ADR_RELEASE_API` |
| `docs/release/locked-computer-control-windows-handoff.md` | `ADR_RELEASE_API` |
| `docs/seedream-live-smoke.md` | `CANONICAL_CONTRACT` |
| `docs/troubleshooting.md` | `USER_GUIDE` |

## Protected Boundaries

The cleanup retained:

- approval, permission, sandbox, secret, and authority policy;
- SQLite schema and migration rationale;
- state machines, idempotency, recovery, and concurrency;
- daemon/public API and contract boundaries;
- remote access and mobile approval security material, while Mobile remains outside the
  current product acceptance scope;
- CUA Driver, locked-computer control, PiP, native signing, release, and supply-chain
  evidence;
- active runtime control-plane and external-adapter plans.

## Active Plan Rule

An implementation plan may remain only when at least one material boundary is unfinished,
platform-scoped, intentionally hidden pending product work, or safety-sensitive. The current
authoritative list is [Ling Implementation Status](../design/governance/implementation-status.md). It separates
active work, pending product decisions, protected platform gates and reference-only roadmaps.

When one of these plans completes, merge durable rules into its owning contract and
delete the plan in the same change.

## Evidence Policy

Retained `DEVELOPMENT_HANDOFF` files are a bounded transition exception for unfinished
native, recovery and implementation gates. They do not authorize execution or certify
current `main`. Do not add new per-run diaries to them; when the owning gate closes,
consolidate unique durable rules into the contract and retain the checkpoint only in Git
history. Consolidation must preserve unresolved safety and recovery requirements.

- Do not add screenshot folders, metadata diaries, per-run hashes, or test-by-test
  closeout logs under `docs/design`.
- Publish ephemeral UI and runtime evidence through CI or Release artifacts with an
  explicit retention period.
- Keep only stable acceptance rules, platform handoff summaries, signed release
  attestations, and schemas in the repository.
- Do not recreate a historical archive directory. Use Git history.

## Document Lifecycle

Every new long-lived document must declare:

- status and owner;
- last verified date;
- canonical replacement when superseded;
- code and test anchors;
- whether it is a product contract, architecture decision, protected detailed design,
  active implementation plan, or release authority.

Broad Ling features still start with a contract and an implementation plan. Completion
includes consolidating or deleting that implementation plan so the documentation tree
does not become an append-only work log.
