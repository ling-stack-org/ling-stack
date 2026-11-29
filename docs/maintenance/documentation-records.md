# Documentation Records

Status: current date-bearing documentation index
Owner: repository maintainers
Last verified: 2026-11-28
Document type: governance index
Code and test anchors: the docs tree and corepack pnpm check:docs

This index points to dated snapshots, reviews, acceptance records, and evidence artifacts.
Read the [documentation portal](../README.md), the [design map](../design/README.md), and
[Implementation Status](../design/governance/implementation-status.md) before using a record.

A record describes the evidence available at its stated snapshot. It does not establish
current implementation state, merge status, deployment, or release readiness.

## Snapshot

| Measure | Count |
| --- | ---: |
| Dated files under docs | 162 |
| Dated Markdown records and indexes | 144 |
| Dated JSON record artifacts | 18 |
| Dated Markdown files containing CJK text | 79 |
| Record data files under docs/maintenance/records | 124 |

Date-bearing paths use YYYY-MM-DD or YYYYMMDD. Each path describes the capability or
boundary that produced the record. Historical body text may retain source labels and evidence
identifiers when they are required to trace the original snapshot.

## Language Migration Signals

All authored prose, headings, tables, navigation labels, and link labels in the dated tree use
English. Remaining CJK matches are intentional literals only: fenced code, commands, paths,
identifiers, hashes, structured fixture values, captured logs, or user quotations preserved to
reproduce the recorded snapshot. Each retained literal must have an English explanation in its
surrounding text. A CJK scan is an exception audit, not permission to leave authored prose
untranslated.

## Reading Order

1. Open the current contract from the design map.
2. Check Implementation Status for active work and gates.
3. Use the record for its dated evidence and unresolved boundary.
4. Recheck the current source, tests, CI, or release artifact named by the record.

## Record Series

- [Architecture record series](records/architecture/README.md) — 16 records.
- [Clients record series](records/clients/README.md) — 5 records.
- [Conversation record series](records/conversation/README.md) — 11 records.
- [Evaluation record series](records/evaluation/README.md) — 16 records.
- [Integrations record series](records/integrations/README.md) — 14 records.
- [Providers record series](records/providers/README.md) — 11 records.
- [Runtime record series](records/runtime/README.md) — 51 records.
- [Release records](../release/) — 30 dated files.
- [Research records](../research/) — 2 dated files.
- [Testing records](../testing/) — 7 dated files.

## Retention Rules

- Keep durable behavior in one owning contract per capability or bounded subsystem.
- Keep an implementation plan while material work remains unfinished.
- Keep dated snapshots when they preserve an unresolved safety, recovery, implementation, or release boundary.
- Put ephemeral screenshots, raw logs, hashes, and per-run output in CI or release artifacts.
- Do not use a dated record as an execution authorization or acceptance certificate.

## Complete Index

### Records/Architecture

- [docs/maintenance/records/architecture/approval-outcome-projection-2026-10-26.md](records/architecture/approval-outcome-projection-2026-10-26.md)
- [docs/maintenance/records/architecture/approval-postcommit-observation-2026-10-25.md](records/architecture/approval-postcommit-observation-2026-10-25.md)
- [docs/maintenance/records/architecture/browser-descriptor-lifecycle-reliability-2026-10-14.md](records/architecture/browser-descriptor-lifecycle-reliability-2026-10-14.md)
- [docs/maintenance/records/architecture/c01-generated-content-evidence-dependencies-2026-10-25.md](records/architecture/c01-generated-content-evidence-dependencies-2026-10-25.md)
- [docs/maintenance/records/architecture/c01-native-create-tool-surface-2026-10-25.md](records/architecture/c01-native-create-tool-surface-2026-10-25.md)
- [docs/maintenance/records/architecture/c01-path-reference-cwd-boundary-2026-10-25.md](records/architecture/c01-path-reference-cwd-boundary-2026-10-25.md)
- [docs/maintenance/records/architecture/c01-workflow-context-projection-2026-10-25.md](records/architecture/c01-workflow-context-projection-2026-10-25.md)
- [docs/maintenance/records/architecture/pi1-expo57-migration-checkpoint-2026-10-08.md](records/architecture/pi1-expo57-migration-checkpoint-2026-10-08.md)
- [docs/maintenance/records/architecture/proposed-plan-history-cas-2026-10-15.md](records/architecture/proposed-plan-history-cas-2026-10-15.md)
- [docs/maintenance/records/architecture/run-request-permission-axes-2026-10-16.md](records/architecture/run-request-permission-axes-2026-10-16.md)
- [docs/maintenance/records/architecture/security-upgrade-followthrough-2026-10-09.md](records/architecture/security-upgrade-followthrough-2026-10-09.md)
- [docs/maintenance/records/architecture/seedance-poll-operation-deadline-2026-10-16.md](records/architecture/seedance-poll-operation-deadline-2026-10-16.md)
- [docs/maintenance/records/architecture/t13b-reliability-implementation-2026-10-19.md](records/architecture/t13b-reliability-implementation-2026-10-19.md)
- [docs/maintenance/records/architecture/ten-day-wip-reconciliation-2026-09-19.md](records/architecture/ten-day-wip-reconciliation-2026-09-19.md)
- [docs/maintenance/records/architecture/workspace-snapshot-partial-effects-2026-10-15.md](records/architecture/workspace-snapshot-partial-effects-2026-10-15.md)
- [docs/maintenance/records/architecture/workspace-snapshot-reviewed-checkpoint-2026-10-15.md](records/architecture/workspace-snapshot-reviewed-checkpoint-2026-10-15.md)

### Records/Clients

- [docs/maintenance/records/clients/design-parity-implementation-checkpoint-2026-10-29.md](records/clients/design-parity-implementation-checkpoint-2026-10-29.md)
- [docs/maintenance/records/clients/desktop-availability-generation-fencing-2026-10-14.md](records/clients/desktop-availability-generation-fencing-2026-10-14.md)
- [docs/maintenance/records/clients/macos-bootstrap-reviewed-support-2026-10-06.md](records/clients/macos-bootstrap-reviewed-support-2026-10-06.md)
- [docs/maintenance/records/clients/packaged-qa-delegation-selection-2026-10-22.md](records/clients/packaged-qa-delegation-selection-2026-10-22.md)
- [docs/maintenance/records/clients/windows-managed-process-settlement-2026-11-16.md](records/clients/windows-managed-process-settlement-2026-11-16.md)

### Records/Conversation

- [docs/maintenance/records/conversation/channel-confirmed-request-continuation-2026-10-25.md](records/conversation/channel-confirmed-request-continuation-2026-10-25.md)
- [docs/maintenance/records/conversation/channel-intent-planning-diagnostics-2026-10-25.md](records/conversation/channel-intent-planning-diagnostics-2026-10-25.md)
- [docs/maintenance/records/conversation/channel-literal-content-preservation-2026-10-14.md](records/conversation/channel-literal-content-preservation-2026-10-14.md)
- [docs/maintenance/records/conversation/channel-named-branch-topology-2026-10-25.md](records/conversation/channel-named-branch-topology-2026-10-25.md)
- [docs/maintenance/records/conversation/channel-panel-read-ownership-2026-10-26.md](records/conversation/channel-panel-read-ownership-2026-10-26.md)
- [docs/maintenance/records/conversation/channel-pending-authority-epochs-2026-10-28.md](records/conversation/channel-pending-authority-epochs-2026-10-28.md)
- [docs/maintenance/records/conversation/channel-policy-command-inputs-2026-10-27.md](records/conversation/channel-policy-command-inputs-2026-10-27.md)
- [docs/maintenance/records/conversation/conversation-stream-observation-recovery-2026-10-26.md](records/conversation/conversation-stream-observation-recovery-2026-10-26.md)
- [docs/maintenance/records/conversation/teammate-direct-logical-pause-2026-10-16.md](records/conversation/teammate-direct-logical-pause-2026-10-16.md)
- [docs/maintenance/records/conversation/teammate-direct-reviewed-checkpoint-2026-10-16.md](records/conversation/teammate-direct-reviewed-checkpoint-2026-10-16.md)
- [docs/maintenance/records/conversation/teammate-direct-runtime-cas-core-2026-10-16.md](records/conversation/teammate-direct-runtime-cas-core-2026-10-16.md)

### Records/Evaluation

- [docs/maintenance/records/evaluation/evaluation-delegation-codex-source-cross-check-2026-10-18.md](records/evaluation/evaluation-delegation-codex-source-cross-check-2026-10-18.md)
- [docs/maintenance/records/evaluation/evaluation-delegation-storage-checkpoint-2026-10-09.md](records/evaluation/evaluation-delegation-storage-checkpoint-2026-10-09.md)
- [docs/maintenance/records/evaluation/evaluation-delegation-writer-detailed-design-2026-10-19.md](records/evaluation/evaluation-delegation-writer-detailed-design-2026-10-19.md)
- [docs/maintenance/records/evaluation/evaluation-diagnostics-checkpoint-2026-10-09.md](records/evaluation/evaluation-diagnostics-checkpoint-2026-10-09.md)
- [docs/maintenance/records/evaluation/evaluation-qa-producer-checkpoint-2026-10-10.md](records/evaluation/evaluation-qa-producer-checkpoint-2026-10-10.md)
- [docs/maintenance/records/evaluation/evaluation-task-recovery-checkpoint-2026-10-10.md](records/evaluation/evaluation-task-recovery-checkpoint-2026-10-10.md)
- [docs/maintenance/records/evaluation/evaluation-human-evaluation-checkpoint-2026-10-10.md](records/evaluation/evaluation-human-evaluation-checkpoint-2026-10-10.md)
- [docs/maintenance/records/evaluation/evaluation-human-qa-startup-checkpoint-2026-10-10.md](records/evaluation/evaluation-human-qa-startup-checkpoint-2026-10-10.md)
- [docs/maintenance/records/evaluation/evaluation-human-qa-surface-checkpoint-2026-10-10.md](records/evaluation/evaluation-human-qa-surface-checkpoint-2026-10-10.md)
- [docs/maintenance/records/evaluation/evaluation-mcp-metadata-publication-checkpoint-2026-10-09.md](records/evaluation/evaluation-mcp-metadata-publication-checkpoint-2026-10-09.md)
- [docs/maintenance/records/evaluation/evaluation-provider-check-publication-checkpoint-2026-10-09.md](records/evaluation/evaluation-provider-check-publication-checkpoint-2026-10-09.md)
- [docs/maintenance/records/evaluation/evaluation-provider-model-discovery-checkpoint-2026-10-09.md](records/evaluation/evaluation-provider-model-discovery-checkpoint-2026-10-09.md)
- [docs/maintenance/records/evaluation/evaluation-recovery-discovery-checkpoint-2026-10-07.md](records/evaluation/evaluation-recovery-discovery-checkpoint-2026-10-07.md)
- [docs/maintenance/records/evaluation/evaluation-shadow-promotion-report-checkpoint-2026-10-08.md](records/evaluation/evaluation-shadow-promotion-report-checkpoint-2026-10-08.md)
- [docs/maintenance/records/evaluation/evaluation-shadow-storage-projection-checkpoint-2026-10-08.md](records/evaluation/evaluation-shadow-storage-projection-checkpoint-2026-10-08.md)
- [docs/maintenance/records/evaluation/evaluation-tool-startup-recovery-checkpoint-2026-10-09.md](records/evaluation/evaluation-tool-startup-recovery-checkpoint-2026-10-09.md)

### Records/Integrations

- [docs/maintenance/records/integrations/external-background-lifecycle-fencing-2026-10-15.md](records/integrations/external-background-lifecycle-fencing-2026-10-15.md)
- [docs/maintenance/records/integrations/external-work-ci-check-redaction-2026-10-16.md](records/integrations/external-work-ci-check-redaction-2026-10-16.md)
- [docs/maintenance/records/integrations/external-workflow-path-admission-2026-10-15.md](records/integrations/external-workflow-path-admission-2026-10-15.md)
- [docs/maintenance/records/integrations/mobile-expo57-native-readiness-checkpoint-2026-10-09.md](records/integrations/mobile-expo57-native-readiness-checkpoint-2026-10-09.md)
- [docs/maintenance/records/integrations/mobile-expo57-unsigned-capsule-checkpoint-2026-10-10.md](records/integrations/mobile-expo57-unsigned-capsule-checkpoint-2026-10-10.md)
- [docs/maintenance/records/integrations/office-daemon-source-input-checkpoint-2026-10-07.md](records/integrations/office-daemon-source-input-checkpoint-2026-10-07.md)
- [docs/maintenance/records/integrations/office-lease-checkpoint-2026-10-07.md](records/integrations/office-lease-checkpoint-2026-10-07.md)
- [docs/maintenance/records/integrations/office-local-execution-checkpoint-2026-10-05.md](records/integrations/office-local-execution-checkpoint-2026-10-05.md)
- [docs/maintenance/records/integrations/office-original-host-bridge-2026-10-06.md](records/integrations/office-original-host-bridge-2026-10-06.md)
- [docs/maintenance/records/integrations/office-original-host-window-composition-2026-10-07.md](records/integrations/office-original-host-window-composition-2026-10-07.md)
- [docs/maintenance/records/integrations/office-packaged-bootstrap-checkpoint-2026-10-07.md](records/integrations/office-packaged-bootstrap-checkpoint-2026-10-07.md)
- [docs/maintenance/records/integrations/office-packaged-signing-input-checkpoint-2026-10-08.md](records/integrations/office-packaged-signing-input-checkpoint-2026-10-08.md)
- [docs/maintenance/records/integrations/office-tracker-consumer-checkpoint-2026-10-07.md](records/integrations/office-tracker-consumer-checkpoint-2026-10-07.md)
- [docs/maintenance/records/integrations/protected-host-launcher-integration-2026-10-05.md](records/integrations/protected-host-launcher-integration-2026-10-05.md)

### Records/Providers

- [docs/maintenance/records/providers/automation-context-budget-checkpoint-2026-10-15.md](records/providers/automation-context-budget-checkpoint-2026-10-15.md)
- [docs/maintenance/records/providers/automation-context-item-budget-2026-10-15.md](records/providers/automation-context-item-budget-2026-10-15.md)
- [docs/maintenance/records/providers/automation-recurrence-admission-2026-10-13.md](records/providers/automation-recurrence-admission-2026-10-13.md)
- [docs/maintenance/records/providers/automations-codex-parity-implementation-plan-2026-11-08.md](records/providers/automations-codex-parity-implementation-plan-2026-11-08.md)
- [docs/maintenance/records/providers/automations-p2-completion-plan-2026-11-18.md](records/providers/automations-p2-completion-plan-2026-11-18.md)
- [docs/maintenance/records/providers/media-scene-cancel-lifecycle-2026-10-15.md](records/providers/media-scene-cancel-lifecycle-2026-10-15.md)
- [docs/maintenance/records/providers/media-workflow-connection-check-ownership-2026-10-15.md](records/providers/media-workflow-connection-check-ownership-2026-10-15.md)
- [docs/maintenance/records/providers/provider-runtime-budget-checkpoint-2026-10-10.md](records/providers/provider-runtime-budget-checkpoint-2026-10-10.md)
- [docs/maintenance/records/providers/provider-runtime-cutover-checkpoint-2026-10-10.md](records/providers/provider-runtime-cutover-checkpoint-2026-10-10.md)
- [docs/maintenance/records/providers/provider-runtime-invocation-checkpoint-2026-10-10.md](records/providers/provider-runtime-invocation-checkpoint-2026-10-10.md)
- [docs/maintenance/records/providers/provider-runtime-packaging-inputs-checkpoint-2026-10-10.md](records/providers/provider-runtime-packaging-inputs-checkpoint-2026-10-10.md)

### Records/Runtime

- [docs/maintenance/records/runtime/channel-budget-clarification-2026-10-23.md](records/runtime/channel-budget-clarification-2026-10-23.md)
- [docs/maintenance/records/runtime/channel-startup-policy-qa-2026-10-28.md](records/runtime/channel-startup-policy-qa-2026-10-28.md)
- [docs/maintenance/records/runtime/control-plane-outbound-backpressure-2026-10-15.md](records/runtime/control-plane-outbound-backpressure-2026-10-15.md)
- [docs/maintenance/records/runtime/engine-lifecycle-acceptance-2026-10-28.md](records/runtime/engine-lifecycle-acceptance-2026-10-28.md)
- [docs/maintenance/records/runtime/execution-detail-ownership-2026-10-27.md](records/runtime/execution-detail-ownership-2026-10-27.md)
- [docs/maintenance/records/runtime/execution-engine-lifecycle-codex-cross-check-2026-10-28.md](records/runtime/execution-engine-lifecycle-codex-cross-check-2026-10-28.md)
- [docs/maintenance/records/runtime/execution-loop-reviewed-checkpoint-2026-10-15.md](records/runtime/execution-loop-reviewed-checkpoint-2026-10-15.md)
- [docs/maintenance/records/runtime/execution-loop-semantic-progress-2026-10-15.md](records/runtime/execution-loop-semantic-progress-2026-10-15.md)
- [docs/maintenance/records/runtime/integrated-main-qa-binding-2026-10-26.md](records/runtime/integrated-main-qa-binding-2026-10-26.md)
- [docs/maintenance/records/runtime/integrated-main-qa-checkpoint-2026-10-27.md](records/runtime/integrated-main-qa-checkpoint-2026-10-27.md)
- [docs/maintenance/records/runtime/integrated-main-qa-followup-2026-10-26.md](records/runtime/integrated-main-qa-followup-2026-10-26.md)
- [docs/maintenance/records/runtime/main-integration-record-checkpoint-2026-10-26.md](records/runtime/main-integration-record-checkpoint-2026-10-26.md)
- [docs/maintenance/records/runtime/main-integration-record-hardening-2026-10-27.md](records/runtime/main-integration-record-hardening-2026-10-27.md)
- [docs/maintenance/records/runtime/main-migration-collision-resolution-2026-10-24.md](records/runtime/main-migration-collision-resolution-2026-10-24.md)
- [docs/maintenance/records/runtime/managed-build-settlement-2026-10-26.md](records/runtime/managed-build-settlement-2026-10-26.md)
- [docs/maintenance/records/runtime/memory-source-public-execution-2026-10-24.md](records/runtime/memory-source-public-execution-2026-10-24.md)
- [docs/maintenance/records/runtime/merged-input-delta-review-2026-10-26.md](records/runtime/merged-input-delta-review-2026-10-26.md)
- [docs/maintenance/records/runtime/normal-context-admitted-turn-window-2026-10-14.md](records/runtime/normal-context-admitted-turn-window-2026-10-14.md)
- [docs/maintenance/records/runtime/normal-context-fork-summary-repair-2026-10-15.md](records/runtime/normal-context-fork-summary-repair-2026-10-15.md)
- [docs/maintenance/records/runtime/package-assembly-capacity-2026-10-26.md](records/runtime/package-assembly-capacity-2026-10-26.md)
- [docs/maintenance/records/runtime/packaged-acceptance-history.md](records/runtime/packaged-acceptance-history.md)
- [docs/maintenance/records/runtime/packaged-dialog-acceptance-2026-10-26.md](records/runtime/packaged-dialog-acceptance-2026-10-26.md)
- [docs/maintenance/records/runtime/packaged-runtime-acceptance-status-2026-10-22.md](records/runtime/packaged-runtime-acceptance-status-2026-10-22.md)
- [docs/maintenance/records/runtime/packaged-runtime-checkpoint-inputs-2026-10-19.json](records/runtime/packaged-runtime-checkpoint-inputs-2026-10-19.json)
- [docs/maintenance/records/runtime/packaged-stream-recovery-acceptance-2026-10-26.md](records/runtime/packaged-stream-recovery-acceptance-2026-10-26.md)
- [docs/maintenance/records/runtime/packaging-artifact-peak-repair-2026-10-27.md](records/runtime/packaging-artifact-peak-repair-2026-10-27.md)
- [docs/maintenance/records/runtime/permission-axes-reviewed-checkpoint-2026-10-16.md](records/runtime/permission-axes-reviewed-checkpoint-2026-10-16.md)
- [docs/maintenance/records/runtime/permission-surface-convergence-2026-10-28.md](records/runtime/permission-surface-convergence-2026-10-28.md)
- [docs/maintenance/records/runtime/private-conversation-qa-repairs-2026-10-23.md](records/runtime/private-conversation-qa-repairs-2026-10-23.md)
- [docs/maintenance/records/runtime/resource-trace-review-checkpoint-2026-10-16.md](records/runtime/resource-trace-review-checkpoint-2026-10-16.md)
- [docs/maintenance/records/runtime/runtime-catalog-generation-stability-2026-10-26.md](records/runtime/runtime-catalog-generation-stability-2026-10-26.md)
- [docs/maintenance/records/runtime/runtime-ci-review-checkpoint-2026-10-16.md](records/runtime/runtime-ci-review-checkpoint-2026-10-16.md)
- [docs/maintenance/records/runtime/runtime-resource-lifecycle-2026-10-16.md](records/runtime/runtime-resource-lifecycle-2026-10-16.md)
- [docs/maintenance/records/runtime/runtime-singleton-owner-2026-10-16.md](records/runtime/runtime-singleton-owner-2026-10-16.md)
- [docs/maintenance/records/runtime/runtime-storage-review-checkpoint-2026-10-16.md](records/runtime/runtime-storage-review-checkpoint-2026-10-16.md)
- [docs/maintenance/records/runtime/runtime-trace-canonical-actions-2026-10-16.md](records/runtime/runtime-trace-canonical-actions-2026-10-16.md)
- [docs/maintenance/records/runtime/shutdown-failure-repair-2026-10-26.md](records/runtime/shutdown-failure-repair-2026-10-26.md)
- [docs/maintenance/records/runtime/snapshot-active-writer-barrier-2026-10-16.md](records/runtime/snapshot-active-writer-barrier-2026-10-16.md)
- [docs/maintenance/records/runtime/snapshot-stream-lifecycle-2026-10-16.md](records/runtime/snapshot-stream-lifecycle-2026-10-16.md)
- [docs/maintenance/records/runtime/task-status-ledger-atomicity-2026-10-16.md](records/runtime/task-status-ledger-atomicity-2026-10-16.md)
- [docs/maintenance/records/runtime/task-terminal-participant-fallback-2026-10-16.md](records/runtime/task-terminal-participant-fallback-2026-10-16.md)
- [docs/maintenance/records/runtime/terminal-denial-recovery-recency-2026-10-26.md](records/runtime/terminal-denial-recovery-recency-2026-10-26.md)
- [docs/maintenance/records/runtime/terminal-report-command-evidence-2026-10-25.md](records/runtime/terminal-report-command-evidence-2026-10-25.md)
- [docs/maintenance/records/runtime/terminal-report-fallback-readable-ending-2026-10-25.md](records/runtime/terminal-report-fallback-readable-ending-2026-10-25.md)
- [docs/maintenance/records/runtime/terminal-report-published-selection-2026-10-25.md](records/runtime/terminal-report-published-selection-2026-10-25.md)
- [docs/maintenance/records/runtime/topic-pagination-fixture-correction-2026-10-26.md](records/runtime/topic-pagination-fixture-correction-2026-10-26.md)
- [docs/maintenance/records/runtime/workflow-media-reviewed-checkpoint-2026-10-15.md](records/runtime/workflow-media-reviewed-checkpoint-2026-10-15.md)
- [docs/maintenance/records/runtime/workflow-pre-gate-admission-2026-10-16.md](records/runtime/workflow-pre-gate-admission-2026-10-16.md)
- [docs/maintenance/records/runtime/workflow-retry-start-ownership-2026-10-14.md](records/runtime/workflow-retry-start-ownership-2026-10-14.md)
- [docs/maintenance/records/runtime/workflow-status-gate-contract-2026-10-16.md](records/runtime/workflow-status-gate-contract-2026-10-16.md)
- [docs/maintenance/records/runtime/workflow-tree-suspension-restart-2026-10-23.md](records/runtime/workflow-tree-suspension-restart-2026-10-23.md)

### Release

- [docs/release/evidence/desktop-on-demand-paired-build-20261127.json](../release/evidence/desktop-on-demand-paired-build-20261127.json)
- [docs/release/evidence/desktop-prerelease-plugin-profile-migration-20261126.json](../release/evidence/desktop-prerelease-plugin-profile-migration-20261126.json)
- [docs/release/evidence/macos-plugin-profile-two-generations-20261124.json](../release/evidence/macos-plugin-profile-two-generations-20261124.json)
- [docs/release/evidence/windows-dev-20261009/README.md](../release/evidence/windows-dev-20261009/README.md)
- [docs/release/evidence/windows-dev-20261009/current-model-test.json](../release/evidence/windows-dev-20261009/current-model-test.json)
- [docs/release/evidence/windows-dev-20261009/lifecycle-test.json](../release/evidence/windows-dev-20261009/lifecycle-test.json)
- [docs/release/evidence/windows-dev-20261009/manifest.json](../release/evidence/windows-dev-20261009/manifest.json)
- [docs/release/evidence/windows-dev-20261009/tool-versions.json](../release/evidence/windows-dev-20261009/tool-versions.json)
- [docs/release/evidence/windows-dev-20261009/functional-test-results.md](../release/evidence/windows-dev-20261009/functional-test-results.md)
- [docs/release/evidence/windows-dev-20261009/功能测试结果.md](../release/evidence/windows-dev-20261009/功能测试结果.md) (original-fidelity artifact)
- [docs/release/evidence/windows-distribution-20261010/BOOTSTRAP_REVIEW.md](../release/evidence/windows-distribution-20261010/BOOTSTRAP_REVIEW.md)
- [docs/release/evidence/windows-distribution-20261010/INSTALLER_REPLACEMENT.md](../release/evidence/windows-distribution-20261010/INSTALLER_REPLACEMENT.md)
- [docs/release/evidence/windows-distribution-20261010/README.md](../release/evidence/windows-distribution-20261010/README.md)
- [docs/release/evidence/windows-distribution-20261010/RELEASE_NOTES.md](../release/evidence/windows-distribution-20261010/RELEASE_NOTES.md)
- [docs/release/evidence/windows-distribution-20261010/bootstrap-validation.json](../release/evidence/windows-distribution-20261010/bootstrap-validation.json)
- [docs/release/evidence/windows-distribution-20261010/final-installer-verification-r2.json](../release/evidence/windows-distribution-20261010/final-installer-verification-r2.json)
- [docs/release/evidence/windows-distribution-20261010/final-installer-verification.json](../release/evidence/windows-distribution-20261010/final-installer-verification.json)
- [docs/release/evidence/windows-distribution-20261010/github-draft-verification.json](../release/evidence/windows-distribution-20261010/github-draft-verification.json)
- [docs/release/evidence/windows-distribution-20261010/installer-bootstrap-inventory.json](../release/evidence/windows-distribution-20261010/installer-bootstrap-inventory.json)
- [docs/release/evidence/windows-distribution-20261010/nsis7z-official-recovery.json](../release/evidence/windows-distribution-20261010/nsis7z-official-recovery.json)
- [docs/release/evidence/windows-distribution-20261010/packaging-recipe-notices-r1.json](../release/evidence/windows-distribution-20261010/packaging-recipe-notices-r1.json)
- [docs/release/evidence/windows-distribution-20261010/shell-fixture-verification.json](../release/evidence/windows-distribution-20261010/shell-fixture-verification.json)
- [docs/release/evidence/windows-distribution-20261010/source-preparation-checks.json](../release/evidence/windows-distribution-20261010/source-preparation-checks.json)
- [docs/release/evidence/windows-distribution-20261010/validation.json](../release/evidence/windows-distribution-20261010/validation.json)
- [docs/release/macos-source-review-2026-10-23.md](../release/macos-source-review-2026-10-23.md)
- [docs/release/macos-source-review-2026-10-29.md](../release/macos-source-review-2026-10-29.md)
- [docs/release/macos-source-review-2026-11-02.md](../release/macos-source-review-2026-11-02.md)
- [docs/release/macos-source-review-2026-11-03.md](../release/macos-source-review-2026-11-03.md)
- [docs/release/macos-source-review-2026-11-09.md](../release/macos-source-review-2026-11-09.md)
- [docs/release/macos-source-review-2026-11-17.md](../release/macos-source-review-2026-11-17.md)
- [docs/release/v0.4.0-native-review-approval-2026-11-16.md](../release/v0.4.0-native-review-approval-2026-11-16.md)

### Research

- [docs/research/codex-claude-borrowing-matrix-2026-10-28.md](../research/codex-claude-borrowing-matrix-2026-10-28.md)
- [docs/research/codex-claude-prototypes-2026-10-29.md](../research/codex-claude-prototypes-2026-10-29.md)

### Testing

- [docs/testing/f3b-admission-audit-2026-11-09.md](../testing/f3b-admission-audit-2026-11-09.md)
- [docs/testing/f3b-admission-audit-2026-11-10.md](../testing/f3b-admission-audit-2026-11-10.md)
- [docs/testing/f3b-admission-audit-2026-11-12.md](../testing/f3b-admission-audit-2026-11-12.md)
- [docs/testing/f5-node-rerun-contract-2026-11-13.md](../testing/f5-node-rerun-contract-2026-11-13.md)
- [docs/testing/f5-node-rerun-host-admission-2026-11-13.md](../testing/f5-node-rerun-host-admission-2026-11-13.md)
- [docs/testing/f5-node-rerun-host-observation-2026-11-13.md](../testing/f5-node-rerun-host-observation-2026-11-13.md)
- [docs/testing/packaged-local-qa-evidence-index-2026-10-25.md](../testing/packaged-local-qa-evidence-index-2026-10-25.md)
