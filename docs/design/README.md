# Ling Design Documentation

Status: canonical documentation index
Owner: repository maintainers
Last verified: 2026-11-28 (documentation portal and dated-record navigation), 2026-11-23 (three Settings feature plans indexed), 2026-11-20 (Ling App Server and Agent Operating Model, Ling Device Fabric and D14–D22, Ling Server Connectivity), 2026-11-19 (Ling Device Support Platform runtime, developer execution, and hardware protocol workbench designs indexed), 2026-11-18 (Ling Device Support Platform, 14-item delivery plan and Automations P2 plan indexed). Other delivery states retain their owners.
Document type: governance index
Code and test anchors: each linked contract owns its anchors

## Purpose

This directory keeps current product contracts, long-lived architecture decisions, and
security, migration, recovery, API, and release boundaries. Completed implementation
plans, version-by-version UI history, and screenshot evidence belong in Git history or
CI/Release artifacts instead of the default documentation tree. Start with the
[documentation portal](../README.md) for repository-wide navigation, the
[repository overview](../../README.md) for source setup, and
[Implementation Status](implementation-status.md) for current delivery boundaries.
Maintenance-only transition notes are kept in [Development Handoffs](../maintenance/development-handoffs.md).
All date-bearing checkpoints and review records are listed in
[Documentation Records](../maintenance/documentation-records.md).

## Product And Architecture

- [Implementation Status](implementation-status.md)
- [Remaining Work Completion Plan](remaining-work-completion-plan.md)
- [Remaining Work 14-Item Delivery Plan](remaining-work-14-item-delivery-plan.md)
- [Remaining Work M0 Baseline And Decisions](remaining-work-m0-baseline-and-decisions.md)
- [Agent Execution Capabilities](agent-execution-capabilities.md)
- [Agent Execution Capabilities Implementation Plan](agent-execution-capabilities-implementation-plan.md)
- [Official Scene Theme, Background And Interaction Motion Contract](theme-background-motion-contract.md)
- [Ling Core IP Design Contract](ling-core-ip-design.md)
- [Official Scene Theme And Custom Media Background Implementation Plan](full-window-theme-background-implementation-plan.md)
- [Ling Journey UI Visual Adaptation Implementation Plan](ling-journey-ui-adaptation-implementation-plan.md)
- [Official Scene Theme And Custom Media Background Acceptance Matrix](full-window-theme-background-acceptance-matrix.md)
- [Official Scene Theme And Custom Media Background Validation](scene-theme-background-validation.md)
- [Theme Reading Protection, Playback And Composition Plan](theme-background-hardening-plan.md)
- [Shared Component Theme Presentation Contract](component-theme-presentation.md)
- [Shared Component Unification And Three-Theme Refinement Plan](component-theme-presentation-implementation-plan.md)
- [Shared Component And Theme Validation Evidence](component-theme-presentation-validation.md)
- [Breeze, Ocean And Night Refinement Directions](scene-theme-refinement-directions.md)
- [Photographic And Summer Manga Scene Theme Validation](photographic-scene-themes-validation.md)
- [Product Design](../product-design.md)
- [Architecture](../architecture.md)
- [Platform Architecture](platform-architecture.md)
- [Ling Device Support Platform](ling-device-support-platform.md)
- [Ling Device Fabric](ling-device-fabric.md)
- [Ling Device Support Platform Runtime Contract](ling-device-support-platform-runtime-contract.md)
- [Ling Device Developer Execution and Connectivity](ling-device-developer-execution.md)
- [Ling Server Connectivity](ling-server-connectivity.md)
- [Ling Hardware Protocol Workbench](ling-hardware-protocol-workbench.md)
- [Ling Device Support Platform Implementation Plan](ling-device-support-platform-implementation-plan.md)
- [Ling Framework](ling-framework.md)
- [Ling Framework Complementary Design](ling-framework-complementary-design.md)
- [Ling Framework Complementary Detailed Design](ling-framework-complementary-detailed-design.md)
- [Ling Framework Complementary Implementation Plan](ling-framework-complementary-implementation-plan.md)
- [Ling App Server](ling-app-server.md)
- [Ling App Server Detailed Design](ling-app-server-detailed-design.md)
- [Ling App Server Implementation Plan](ling-app-server-implementation-plan.md)
- [Contracts And API Client](contracts-api-client.md)
- [Business Data And API Compatibility Cutover](business-data-api-compatibility-cutover.md)
- [Business Data And API Compatibility Implementation Plan](business-data-api-compatibility-implementation-plan.md)
- [Business Compatibility Boundary Hardening](business-compatibility-boundary-hardening.md)
- [Business Compatibility Boundary Hardening Implementation Plan](business-compatibility-boundary-hardening-implementation-plan.md)
- [Business Data And API Compatibility Boundaries](business-data-api-compatibility.md)
- [Daemon API](../daemon-api.md)
- [Architecture Decision Records](../adr/README.md)

## Conversations And Channels

- [Conversation Position Navigation](conversation-position-navigation.md)
- [Conversation Surface Contract](conversation-surface-contract.md)
- [Conversation Inline Visualizations](conversation-inline-visualizations.md)
- [Conversation Inline Visualizations Implementation Plan](conversation-inline-visualizations-implementation-plan.md)
- [Conversation Experience And Test-Duration Contract](five-point-optimization-contract.md)
- [Conversation Experience And Test-Duration Implementation Plan](five-point-optimization-implementation-plan.md)
- [Conversation Surface Taxonomy](conversation-surface-taxonomy.md)
- [Multi-Session Channels](channel-sessions-detailed-design.md)
  (sidebar and empty-session wireframes, the full session directory, state feedback, and
  migration boundaries; [implementation plan](channel-sessions-implementation-plan.md))
- [Conversation Composer Unification](conversation-composer-unification.md)
- [Conversation Change Summary](conversation-change-summary.md)
- [Conversation Model Binding And Creation Validation](conversation-model-binding-and-creation-validation.md)
- [Conversation Full Access Confirmation](conversation-session-full-access-confirmation.md)
- [Conversation Right Dock Workspace Tools](conversation-right-dock-workspace-tools.md)
- [Work Summary](../features/work-summary.md)
- [Project Defect Remediation Contract 2026-09](project-defect-remediation-contract-2026-09.md)
- [Project Defect Remediation Plan 2026-09](project-defect-remediation-plan-2026-09.md)
- [Conversation Shared Capabilities](conversation-shared-capabilities.md)
- [Run Interruption And Continuation](run-interruption-continuation.md)
- [Channel Context Processing Layer](channel-context-processing-layer.md)
- [Channel Conversation Continuity v2](channel-conversation-continuity-v2.md)
- [Channel Environment Information Hierarchy](channel-environment-information-hierarchy.md)
- [Conversation Activity Summary And Exploration Batching](conversation-activity-summary-and-exploration-batching-detailed-design.md)
- [Conversation Typed Transcript — Detailed Design](conversation-typed-transcript-detailed-design.md)
- [Conversation Codex-Parity Visual Specification](conversation-codex-parity-visual-spec.md)
- [Codex-style Typed Transcript Implementation Plan](conversation-codex-style-transcript-implementation-plan.md)
- [User Input And Native Sandbox Integration](conversation-user-input-and-sandbox-integration.md)
- [Platform Native Sandbox V1 Implementation Plan](platform-native-sandbox-v1-implementation-plan.md)
- [Conversation Right Dock Responsive Visibility Implementation Plan](conversation-right-dock-responsive-visibility-implementation-plan.md)
- [Channel Execution Completion Implementation Plan](channel-execution-completion-implementation-plan.md)
- [Post-Compaction Workspace Undo](post-compaction-undo.md)
- [Post-Compaction Snapshot Restore](post-compaction-snapshot-restore.md)
- [Channel Team Operating System](channel-team-operating-system.md)
- [Ling Agent Operating Model](ling-agent-operating-model.md)
- [Ling Agent Operating Model Detailed Design](ling-agent-operating-model-detailed-design.md)
- [Ling Agent Session](ling-agent-session.md)
- [Ling Agent Terminal Report Protocol](ling-agent-terminal-report-protocol.md)
- [Thread-First Work History](thread-first-work-history.md)

## Code Review And Security Workbench

- [Code Review And Security Scan Workbench](code-review-and-security-workbench.md)
- [Conversation Right Dock Workspace Tools](conversation-right-dock-workspace-tools.md)
- [Codex-style Hunk Diff Review](codex-style-hunk-diff-review.md)
- [Workspace Change Review, Recovery, And Open Actions](workspace-change-review-recovery-and-open-actions.md)
- [Work Board, Review Queue, And Inline Approval Boundaries](work-board-review-queue.md)
- [GitHub Automation Design](github-automation.md)

### Typed Transcript

Read the [data and recovery contract](conversation-typed-transcript-detailed-design.md),
[visual specification](conversation-codex-parity-visual-spec.md),
[surface contract](conversation-surface-contract.md), and
[component design](conversation-codex-parity-component-detailed-design.md) together.
The [active implementation plan](conversation-codex-style-transcript-implementation-plan.md)
owns implementation order and acceptance; the
[maintenance handoff](../maintenance/development-handoffs.md#typed-transcript-handoff)
retains the detailed implementation brief and historical checkpoint.

## Teammates, Memory, And Skills

- [Ling Companion](companion.md)
- [AI Teammate Private Workspace](ai-teammate-private-workspace.md)
- [AI Teammates And Skills](ai-teammates-and-skills.md)
- [AI Councils](ai-councils.md)
- [Ling Memory v1](ling-memory-v1.md)
- [Memory Health And Fan-In](memory-health-and-fanin.md)
- [Skill Capability Model](skill-capability-model-and-library-simplification.md)
- [Skill Library Ownership](skill-library-ownership-separation.md)
- [Skill Import Productization](skill-import-productization.md)
- [Skill Editing And Revision](skill-editing-and-revision.md)
- [Skill Library And AI Evolution](skill-library-height-and-ai-evolution-lifecycle.md)
- [Skill Source Sync](skill-source-sync-simplification-p15.md)
- [External Agent Skill Discovery And Adoption](external-agent-skill-discovery.md)
- [External Agent Skill Discovery Implementation Plan](external-agent-skill-discovery-implementation-plan.md)
- [Optional GStack Plugin Design](gstack-optional-plugin.md)
- [Bundled GStack Client Contract](gstack-bundled-client-upgrade.md)
- [Bundled GStack Client Implementation Plan](gstack-bundled-client-upgrade-implementation-plan.md)
- [Bundled GStack Acceptance Matrix](gstack-bundled-client-acceptance-matrix.md)

## Runtime, Security, And Storage

- [Approval Policy](approval-policy.md)
- [Codex-Inspired Settings And Permission Presets](codex-inspired-settings-permission-presets.md)
- [Codex-Inspired Settings And Permission Presets Implementation Plan](codex-inspired-settings-permission-presets-implementation-plan.md)
- [Workspace Command Rule Approval Implementation Plan](workspace-command-rule-approval-implementation-plan.md)
- [Inline Runtime Approval](inline-runtime-approval-detailed-design.md)
- [State Machines And Recovery](state-machine-recovery.md)
- [Multi-Channel Concurrency](multi-channel-concurrency.md)
- [Multi-Agent App Detailed Design](multi-agent-app-detailed-design.md)
- [Multi-Agent Orchestrator](multi-agent-orchestrator.md)
- [Orchestrator Advanced](orchestrator-advanced.md)
- [Ling Multi-Agent Safe Concurrency Detailed Design](ling-multi-agent-safe-concurrency-detailed-design.md)
- [Ling Multi-Agent Safe Concurrency Implementation Plan](ling-multi-agent-safe-concurrency-implementation-plan.md)
- [Runtime Supervisor](runtime-supervisor.md)
- [Runtime Control Plane](runtime-control-plane-roadmap.md)
- [Secrets And Keychain](secrets-keychain.md)
- [Workspace State Storage](workspace-state-storage.md)
- [Managed Worktree Lifecycle and Settings Consolidation](managed-worktree-lifecycle.md)
- [Device Storage Settings Implementation Plan](device-storage-settings-implementation-plan.md)
- [SQLite Storage Slices](sqlite-storage-ling-and-domain-slices.md)
- [Locked Computer Control](locked-computer-control-policy.md)
- [Bundled Computer Use Driver](cua-driver-bundled-embedded.md)
- [Remote Access Security Contract](mobile-remote-access.md)

The remote-access documents are retained for protocol and approval safety. Mobile is not
part of the current product acceptance scope.

## Models, Media, And Integrations

- [Provider Presets](provider-presets.md)
- [P15 Provider Model Catalog And Discovery](provider-model-catalog-and-discovery-p15.md)
- [P15 Provider Model Catalog And Discovery Implementation Plan](provider-model-catalog-and-discovery-p15-implementation-plan.md)
- [Provider Generation Runtime](provider-generation-runtime.md)
- [Video Production Studio](model-workbench-video-production-studio.md)
- [Media Production Experience](media-production-experience-refinement.md)
- [Media Production Image To Video](media-production-image-to-video-detailed-design.md)
- [Media External Workflows](media-production-external-workflows.md)
- [Conversation Media Generation Tools](conversation-media-generation-tools.md)
- [Conversation Media Generation Tools Implementation Plan](conversation-media-generation-tools-implementation-plan.md)
- [Plugin Manager](plugin-manager.md)
- [Office Documents Native Plugin](office-documents-native-plugin.md)
- [Office Documents Native Plugin Implementation Plan](office-documents-native-plugin-implementation-plan.md)
- [Chrome Browser Built-in Plugin](chrome-browser-built-in-plugin.md)
- [Chrome Native Messaging Implementation Plan](chrome-browser-built-in-plugin-implementation-plan.md)
- [Automations](automations.md)
- [Automations P2 Completion Plan](automations-p2-completion-plan-2026-11-18.md)
- [External Work Orchestration](external-work-orchestration.md)

## Web, Desktop, And UI 2.0

- [Internationalization And Language Parity](internationalization-language-parity.md)
- [UI 2.0 Documentation](ui2.0升级/README.md)
- [UI 2.0 Product Contract](ui2.0升级/00-UI2.0整体升级方案.md)
- [UI 2.0 Acceptance Contract](ui2.0升级/03-UI2.0验收总规范.md)
- [Ling Design System](ling-design-system.md)
- [Secondary Copy And Information Density](secondary-copy-and-information-density.md)
- [Data Revalidation And Manual Refresh Policy](data-revalidation-and-manual-refresh-policy.md)
- [Web Modularization](web-modularization.md)
- [Web E2E Acceptance Matrix](web-e2e-acceptance-matrix.md)
- [Codex Window Shell Parity](codex-window-shell-parity.md)
- [Desktop Shell](desktop-shell.md)
- [Desktop In-App Browser Implementation Plan](desktop-browser-implementation-plan.md)
- [Sidebar, Approval, And Proposal Dialogs Implementation Plan](sidebar-approval-proposal-dialogs-implementation-plan.md)
- [Desktop Release](../release/desktop.md)

## Open Source And Release

- [Open-Source Readiness Checklist](../maintenance/open-source-readiness.md)
- [Release Policy](../release/README.md)
- [Security Policy](../../SECURITY.md)
- [Contribution Guide](../../CONTRIBUTING.md)

## Dated Records And Historical Context

- [Documentation Records](../maintenance/documentation-records.md) is the complete index
  of date-bearing checkpoints, reviews, audits, acceptance records, and evidence notes.
- [Development Handoffs](../maintenance/development-handoffs.md) retains bounded transition
  material for open implementation, recovery, and native safety gates.
- [Documentation Cleanup Record](../maintenance/document-cleanup-inventory.md) records the
  October 2026 cleanup and its retained classification.

Dated records preserve a snapshot and do not override the current contract or delivery
status. Read the owning contract and [Implementation Status](implementation-status.md)
before acting on a historical note.

## Retention Rules

- Keep one canonical product contract per capability or bounded subsystem.
- Keep an implementation plan only while material work remains unfinished.
- Keep detailed designs for complex protocols and safety, migration, recovery, API,
  native release, signing, and supply-chain boundaries.
- Move screenshots, test captures, hashes, and run-by-run evidence to CI or Release
  artifacts.
- Use Git history instead of creating an archive directory.
- Index date-bearing checkpoints and reviews in [Documentation Records](../maintenance/documentation-records.md).
- Every new long-lived document must declare status, owner, last verification date,
  canonical replacement when applicable, and code or test anchors.
