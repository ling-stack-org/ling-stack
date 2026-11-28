# Documentation Records

Status: current date-bearing documentation index
Owner: repository maintainers
Last verified: 2026-11-28
Document type: governance index
Code and test anchors: `git ls-tree -r -z --name-only origin/main docs` and `corepack pnpm check:docs`

## Purpose

This page gives dated checkpoints, reviews, audits, acceptance records, and evidence notes a stable entry point. It keeps the records discoverable while leaving current behavior and delivery state with their owning documents.

Read the [documentation portal](../README.md) first. Use the [design index](../design/README.md) for product and architecture contracts, [Implementation Status](../design/implementation-status.md) for delivery boundaries, and [Development Handoffs](development-handoffs.md) for retained transition material.

A date-bearing record captures a snapshot. Its filename does not establish that the implementation is current, merged, deployed, accepted, or safe to execute today.

## Snapshot

The inventory below matches `origin/main` at `598bb51a0cbe057f0a8240046e3a07ee66f42b9d`, inspected on 2026-11-28. A path is date-bearing when any path segment contains `YYYYMMDD`, `YYYY-MM-DD`, or `YYYY_MM_DD`.

| Measure | Count |
| --- | ---: |
| Files under `docs/` | 605 |
| Markdown files | 525 |
| Markdown files under `docs/design/` | 477 |
| Markdown paths with a date anywhere in the path | 152 |
| Markdown filenames with a date in the filename | 146 |
| Date-bearing Markdown paths containing CJK characters (any path segment) | 84 |
| Markdown files with CJK characters and a date in the filename | 82 |
| Markdown files containing CJK characters | 276 |
| Markdown files with CJK at least half of CJK plus ASCII letters | 55 |

The six additional date-bearing Markdown paths have dates in release-evidence directory names. The counts are an inventory signal and should be refreshed when the main tree changes.

## Record Signals

The filename signals below overlap. A single record can be a checkpoint and a review, for example.

| Signal | Current use |
| --- | --- |
| `checkpoint` | A recorded implementation or evidence point |
| `review` | Source, platform, or acceptance review |
| `status` | A point-in-time delivery or readiness statement |
| `acceptance` | A named acceptance boundary or result |
| `audit` | An audit or admission examination |
| `plan` | A dated plan or bounded execution proposal |
| `integration` | An integration or cross-boundary record |
| `wip` | A work-in-progress handoff |
| `progress` | A progress snapshot |
| evidence directory | A record stored under a date-named release evidence directory |

## Named Series

| Series | Records | Entry point |
| --- | ---: | --- |
| E6 packaged and integrated acceptance | 35 | [E6 acceptance status](../design/e6-acceptance-status-2026-10-22.md) |
| Harness evaluation and delegation work | 17 | [Harness source cross-check](../design/harness-delegation-codex-source-cross-check-2026-10-18.md) |
| Office native writer and packaged boundaries | 8 | [Office daemon source input](../design/office-daemon-source-input-checkpoint-2026-10-07.md) |
| F3 admission audits | 3 | [F3b admission audit](../testing/f3b-admission-audit-2026-11-09.md) |
| F5 node rerun records | 3 | [F5 node rerun contract](../testing/f5-node-rerun-contract-2026-11-13.md) |
| macOS source and bootstrap reviews | 7 | [macOS source review](../release/macos-source-review-2026-11-17.md) |
| Design parity checkpoint | 1 | [Design parity checkpoint](../design/design-parity-implementation-checkpoint-2026-10-29.md) |

These series are navigation shortcuts, not separate authorities. Their current boundaries remain in the linked contracts, the implementation index, and the release policy.

## Reading Order

1. Read the current contract in the [design index](../design/README.md).
2. Check [Implementation Status](../design/implementation-status.md) for active delivery, pending decisions, and platform gates.
3. Use the dated record for its stated evidence snapshot and unresolved boundary.
4. Verify claims against the current source, tests, CI, or release evidence named by the owner document.

A retained handoff can preserve unfinished safety or recovery rules. It still does not authorize execution or certify the current `main` branch.

## Record Metadata

A new long-lived dated record includes the following fields near the top.

- `Status` and `Owner`
- `Last verified` with an ISO date
- `Document type` such as checkpoint, review, acceptance, audit, or evidence index
- The source revision, branch, package, or platform snapshot being recorded
- The current owner contract or status index
- The unresolved boundary and the condition that closes it
- Code, test, CI, or release evidence anchors

Do not create a new per-run diary under `docs/design`. Put ephemeral screenshots, raw logs, hashes, and test-by-test output in CI or Release artifacts with an explicit retention period. Consolidate durable rules into the owning contract when a gate closes.

## Language Migration Signals

The snapshot contains Chinese content across design, research, testing, maintenance, and evidence records. The language counts do not decide whether a file needs translation.

- `docs/design/ui2.0升级/` contains 46 Markdown files and remains a focused migration group.
- 47 Markdown paths contain CJK characters in their filenames.
- Keep user quotations, fixture data, product copy under review, and reproduction evidence in their original language when they are needed for fidelity.
- Translate maintained headings, normative explanations, and navigation during focused edits. Preserve identifiers, code, paths, and quoted evidence.
- Keep the portal, indexes, governance pages, and new canonical contracts in English.

## Complete Index

The following list is exhaustive for the 152 date-bearing Markdown paths in the snapshot. It records paths only and makes no claim about the status of an individual record.

### Design records (130)

- [`docs/design/approval-outcome-projection-2026-10-26.md`](../design/approval-outcome-projection-2026-10-26.md)
- [`docs/design/approval-postcommit-observation-2026-10-25.md`](../design/approval-postcommit-observation-2026-10-25.md)
- [`docs/design/automation-context-budget-checkpoint-2026-10-15.md`](../design/automation-context-budget-checkpoint-2026-10-15.md)
- [`docs/design/automation-context-item-budget-2026-10-15.md`](../design/automation-context-item-budget-2026-10-15.md)
- [`docs/design/automation-recurrence-admission-2026-10-13.md`](../design/automation-recurrence-admission-2026-10-13.md)
- [`docs/design/automations-codex-parity-implementation-plan-2026-11-08.md`](../design/automations-codex-parity-implementation-plan-2026-11-08.md)
- [`docs/design/automations-p2-completion-plan-2026-11-18.md`](../design/automations-p2-completion-plan-2026-11-18.md)
- [`docs/design/browser-descriptor-lifecycle-reliability-2026-10-14.md`](../design/browser-descriptor-lifecycle-reliability-2026-10-14.md)
- [`docs/design/c01-generated-content-evidence-dependencies-2026-10-25.md`](../design/c01-generated-content-evidence-dependencies-2026-10-25.md)
- [`docs/design/c01-native-create-tool-surface-2026-10-25.md`](../design/c01-native-create-tool-surface-2026-10-25.md)
- [`docs/design/c01-path-reference-cwd-boundary-2026-10-25.md`](../design/c01-path-reference-cwd-boundary-2026-10-25.md)
- [`docs/design/c01-workflow-context-projection-2026-10-25.md`](../design/c01-workflow-context-projection-2026-10-25.md)
- [`docs/design/channel-confirmed-request-continuation-2026-10-25.md`](../design/channel-confirmed-request-continuation-2026-10-25.md)
- [`docs/design/channel-intent-planning-diagnostics-2026-10-25.md`](../design/channel-intent-planning-diagnostics-2026-10-25.md)
- [`docs/design/channel-literal-content-preservation-2026-10-14.md`](../design/channel-literal-content-preservation-2026-10-14.md)
- [`docs/design/channel-named-branch-topology-2026-10-25.md`](../design/channel-named-branch-topology-2026-10-25.md)
- [`docs/design/channel-panel-read-ownership-2026-10-26.md`](../design/channel-panel-read-ownership-2026-10-26.md)
- [`docs/design/channel-pending-authority-epochs-2026-10-28.md`](../design/channel-pending-authority-epochs-2026-10-28.md)
- [`docs/design/channel-policy-command-inputs-2026-10-27.md`](../design/channel-policy-command-inputs-2026-10-27.md)
- [`docs/design/control-plane-outbound-backpressure-2026-10-15.md`](../design/control-plane-outbound-backpressure-2026-10-15.md)
- [`docs/design/conversation-stream-observation-recovery-2026-10-26.md`](../design/conversation-stream-observation-recovery-2026-10-26.md)
- [`docs/design/design-parity-implementation-checkpoint-2026-10-29.md`](../design/design-parity-implementation-checkpoint-2026-10-29.md)
- [`docs/design/desktop-availability-generation-fencing-2026-10-14.md`](../design/desktop-availability-generation-fencing-2026-10-14.md)
- [`docs/design/e6-acceptance-status-2026-10-22.md`](../design/e6-acceptance-status-2026-10-22.md)
- [`docs/design/e6-catalog-generation-stability-2026-10-26.md`](../design/e6-catalog-generation-stability-2026-10-26.md)
- [`docs/design/e6-channel-bootstrap-checkpoint-2026-10-28.md`](../design/e6-channel-bootstrap-checkpoint-2026-10-28.md)
- [`docs/design/e6-checkpoint-landing-2026-10-07.md`](../design/e6-checkpoint-landing-2026-10-07.md)
- [`docs/design/e6-checkpoint-status-2026-10-19.md`](../design/e6-checkpoint-status-2026-10-19.md)
- [`docs/design/e6-ci-report-reviewed-checkpoint-2026-10-16.md`](../design/e6-ci-report-reviewed-checkpoint-2026-10-16.md)
- [`docs/design/e6-compact-permission-status-2026-10-28.md`](../design/e6-compact-permission-status-2026-10-28.md)
- [`docs/design/e6-completion-progress-2026-10-19.md`](../design/e6-completion-progress-2026-10-19.md)
- [`docs/design/e6-download-assembly-capacity-2026-10-26.md`](../design/e6-download-assembly-capacity-2026-10-26.md)
- [`docs/design/e6-engine-lifecycle-acceptance-checkpoint-2026-10-28.md`](../design/e6-engine-lifecycle-acceptance-checkpoint-2026-10-28.md)
- [`docs/design/e6-graceful-tree-suspension-implementation-2026-10-23.md`](../design/e6-graceful-tree-suspension-implementation-2026-10-23.md)
- [`docs/design/e6-integrated-main-qa-successor-2026-10-26.md`](../design/e6-integrated-main-qa-successor-2026-10-26.md)
- [`docs/design/e6-main-b3403df9-qa-binding-2026-10-26.md`](../design/e6-main-b3403df9-qa-binding-2026-10-26.md)
- [`docs/design/e6-main-integrated-qa-checkpoint-2026-10-27.md`](../design/e6-main-integrated-qa-checkpoint-2026-10-27.md)
- [`docs/design/e6-main-integration-2026-10-13.md`](../design/e6-main-integration-2026-10-13.md)
- [`docs/design/e6-main-integration-2026-10-27.md`](../design/e6-main-integration-2026-10-27.md)
- [`docs/design/e6-main-integration-checkpoint-2026-10-26.md`](../design/e6-main-integration-checkpoint-2026-10-26.md)
- [`docs/design/e6-main-integration-hardening-2026-10-27.md`](../design/e6-main-integration-hardening-2026-10-27.md)
- [`docs/design/e6-main-migration-collision-resolution-2026-10-24.md`](../design/e6-main-migration-collision-resolution-2026-10-24.md)
- [`docs/design/e6-managed-build-settlement-2026-10-26.md`](../design/e6-managed-build-settlement-2026-10-26.md)
- [`docs/design/e6-merged-input-delta-review-2026-10-26.md`](../design/e6-merged-input-delta-review-2026-10-26.md)
- [`docs/design/e6-n03-packaged-dialog-acceptance-2026-10-26.md`](../design/e6-n03-packaged-dialog-acceptance-2026-10-26.md)
- [`docs/design/e6-p3-channel-budget-clarification-2026-10-23.md`](../design/e6-p3-channel-budget-clarification-2026-10-23.md)
- [`docs/design/e6-p3-memory-source-and-public-execution-2026-10-24.md`](../design/e6-p3-memory-source-and-public-execution-2026-10-24.md)
- [`docs/design/e6-p3-private-qa-repairs-2026-10-23.md`](../design/e6-p3-private-qa-repairs-2026-10-23.md)
- [`docs/design/e6-packaging-artifact-peak-repair-2026-10-27.md`](../design/e6-packaging-artifact-peak-repair-2026-10-27.md)
- [`docs/design/e6-post-review-repair-status-2026-10-13.md`](../design/e6-post-review-repair-status-2026-10-13.md)
- [`docs/design/e6-r02-packaged-recovery-acceptance-2026-10-26.md`](../design/e6-r02-packaged-recovery-acceptance-2026-10-26.md)
- [`docs/design/e6-r03-shutdown-failure-repair-2026-10-26.md`](../design/e6-r03-shutdown-failure-repair-2026-10-26.md)
- [`docs/design/e6-remaining-work-plan-2026-10-23.md`](../design/e6-remaining-work-plan-2026-10-23.md)
- [`docs/design/e6-resource-trace-reviewed-checkpoint-2026-10-16.md`](../design/e6-resource-trace-reviewed-checkpoint-2026-10-16.md)
- [`docs/design/e6-runtime-storage-reviewed-checkpoint-2026-10-16.md`](../design/e6-runtime-storage-reviewed-checkpoint-2026-10-16.md)
- [`docs/design/e6-topic-pagination-fixture-2026-10-26.md`](../design/e6-topic-pagination-fixture-2026-10-26.md)
- [`docs/design/e6-wip-checkpoint-2026-10-04.md`](../design/e6-wip-checkpoint-2026-10-04.md)
- [`docs/design/execution-detail-ownership-2026-10-27.md`](../design/execution-detail-ownership-2026-10-27.md)
- [`docs/design/execution-engine-lifecycle-codex-cross-check-2026-10-28.md`](../design/execution-engine-lifecycle-codex-cross-check-2026-10-28.md)
- [`docs/design/execution-loop-reviewed-checkpoint-2026-10-15.md`](../design/execution-loop-reviewed-checkpoint-2026-10-15.md)
- [`docs/design/execution-loop-semantic-progress-2026-10-15.md`](../design/execution-loop-semantic-progress-2026-10-15.md)
- [`docs/design/external-background-lifecycle-fencing-2026-10-15.md`](../design/external-background-lifecycle-fencing-2026-10-15.md)
- [`docs/design/external-work-ci-check-redaction-2026-10-16.md`](../design/external-work-ci-check-redaction-2026-10-16.md)
- [`docs/design/external-workflow-path-admission-2026-10-15.md`](../design/external-workflow-path-admission-2026-10-15.md)
- [`docs/design/harness-delegation-codex-source-cross-check-2026-10-18.md`](../design/harness-delegation-codex-source-cross-check-2026-10-18.md)
- [`docs/design/harness-delegation-storage-checkpoint-2026-10-09.md`](../design/harness-delegation-storage-checkpoint-2026-10-09.md)
- [`docs/design/harness-delegation-writer-detailed-design-2026-10-19.md`](../design/harness-delegation-writer-detailed-design-2026-10-19.md)
- [`docs/design/harness-diagnostics-checkpoint-2026-10-09.md`](../design/harness-diagnostics-checkpoint-2026-10-09.md)
- [`docs/design/harness-evaluation-qa-producer-checkpoint-2026-10-10.md`](../design/harness-evaluation-qa-producer-checkpoint-2026-10-10.md)
- [`docs/design/harness-evaluation-task-recovery-checkpoint-2026-10-10.md`](../design/harness-evaluation-task-recovery-checkpoint-2026-10-10.md)
- [`docs/design/harness-human-evaluation-checkpoint-2026-10-10.md`](../design/harness-human-evaluation-checkpoint-2026-10-10.md)
- [`docs/design/harness-human-qa-startup-checkpoint-2026-10-10.md`](../design/harness-human-qa-startup-checkpoint-2026-10-10.md)
- [`docs/design/harness-human-qa-surface-checkpoint-2026-10-10.md`](../design/harness-human-qa-surface-checkpoint-2026-10-10.md)
- [`docs/design/harness-mcp-metadata-publication-checkpoint-2026-10-09.md`](../design/harness-mcp-metadata-publication-checkpoint-2026-10-09.md)
- [`docs/design/harness-provider-check-publication-checkpoint-2026-10-09.md`](../design/harness-provider-check-publication-checkpoint-2026-10-09.md)
- [`docs/design/harness-provider-model-discovery-checkpoint-2026-10-09.md`](../design/harness-provider-model-discovery-checkpoint-2026-10-09.md)
- [`docs/design/harness-recovery-discovery-checkpoint-2026-10-07.md`](../design/harness-recovery-discovery-checkpoint-2026-10-07.md)
- [`docs/design/harness-shadow-promotion-report-checkpoint-2026-10-08.md`](../design/harness-shadow-promotion-report-checkpoint-2026-10-08.md)
- [`docs/design/harness-shadow-storage-projection-checkpoint-2026-10-08.md`](../design/harness-shadow-storage-projection-checkpoint-2026-10-08.md)
- [`docs/design/harness-tool-startup-recovery-checkpoint-2026-10-09.md`](../design/harness-tool-startup-recovery-checkpoint-2026-10-09.md)
- [`docs/design/macos-bootstrap-reviewed-support-2026-10-06.md`](../design/macos-bootstrap-reviewed-support-2026-10-06.md)
- [`docs/design/media-scene-cancel-lifecycle-2026-10-15.md`](../design/media-scene-cancel-lifecycle-2026-10-15.md)
- [`docs/design/media-workflow-connection-check-ownership-2026-10-15.md`](../design/media-workflow-connection-check-ownership-2026-10-15.md)
- [`docs/design/mobile-expo57-native-readiness-checkpoint-2026-10-09.md`](../design/mobile-expo57-native-readiness-checkpoint-2026-10-09.md)
- [`docs/design/mobile-expo57-unsigned-capsule-checkpoint-2026-10-10.md`](../design/mobile-expo57-unsigned-capsule-checkpoint-2026-10-10.md)
- [`docs/design/normal-context-admitted-turn-window-2026-10-14.md`](../design/normal-context-admitted-turn-window-2026-10-14.md)
- [`docs/design/normal-context-fork-summary-repair-2026-10-15.md`](../design/normal-context-fork-summary-repair-2026-10-15.md)
- [`docs/design/office-daemon-source-input-checkpoint-2026-10-07.md`](../design/office-daemon-source-input-checkpoint-2026-10-07.md)
- [`docs/design/office-lease-checkpoint-2026-10-07.md`](../design/office-lease-checkpoint-2026-10-07.md)
- [`docs/design/office-local-execution-checkpoint-2026-10-05.md`](../design/office-local-execution-checkpoint-2026-10-05.md)
- [`docs/design/office-original-host-bridge-2026-10-06.md`](../design/office-original-host-bridge-2026-10-06.md)
- [`docs/design/office-original-host-window-composition-2026-10-07.md`](../design/office-original-host-window-composition-2026-10-07.md)
- [`docs/design/office-packaged-bootstrap-checkpoint-2026-10-07.md`](../design/office-packaged-bootstrap-checkpoint-2026-10-07.md)
- [`docs/design/office-packaged-signing-input-checkpoint-2026-10-08.md`](../design/office-packaged-signing-input-checkpoint-2026-10-08.md)
- [`docs/design/office-tracker-consumer-checkpoint-2026-10-07.md`](../design/office-tracker-consumer-checkpoint-2026-10-07.md)
- [`docs/design/packaged-qa-harness-selection-2026-10-22.md`](../design/packaged-qa-harness-selection-2026-10-22.md)
- [`docs/design/permission-axes-reviewed-checkpoint-2026-10-16.md`](../design/permission-axes-reviewed-checkpoint-2026-10-16.md)
- [`docs/design/pi1-expo57-migration-checkpoint-2026-10-08.md`](../design/pi1-expo57-migration-checkpoint-2026-10-08.md)
- [`docs/design/proposed-plan-history-cas-2026-10-15.md`](../design/proposed-plan-history-cas-2026-10-15.md)
- [`docs/design/protected-host-launcher-integration-2026-10-05.md`](../design/protected-host-launcher-integration-2026-10-05.md)
- [`docs/design/provider-runtime-budget-checkpoint-2026-10-10.md`](../design/provider-runtime-budget-checkpoint-2026-10-10.md)
- [`docs/design/provider-runtime-cutover-checkpoint-2026-10-10.md`](../design/provider-runtime-cutover-checkpoint-2026-10-10.md)
- [`docs/design/provider-runtime-invocation-checkpoint-2026-10-10.md`](../design/provider-runtime-invocation-checkpoint-2026-10-10.md)
- [`docs/design/provider-runtime-packaging-inputs-checkpoint-2026-10-10.md`](../design/provider-runtime-packaging-inputs-checkpoint-2026-10-10.md)
- [`docs/design/run-request-permission-axes-2026-10-16.md`](../design/run-request-permission-axes-2026-10-16.md)
- [`docs/design/runtime-resource-lifecycle-2026-10-16.md`](../design/runtime-resource-lifecycle-2026-10-16.md)
- [`docs/design/runtime-singleton-owner-2026-10-16.md`](../design/runtime-singleton-owner-2026-10-16.md)
- [`docs/design/runtime-trace-canonical-actions-2026-10-16.md`](../design/runtime-trace-canonical-actions-2026-10-16.md)
- [`docs/design/security-upgrade-followthrough-2026-10-09.md`](../design/security-upgrade-followthrough-2026-10-09.md)
- [`docs/design/seedance-poll-operation-deadline-2026-10-16.md`](../design/seedance-poll-operation-deadline-2026-10-16.md)
- [`docs/design/snapshot-active-writer-barrier-2026-10-16.md`](../design/snapshot-active-writer-barrier-2026-10-16.md)
- [`docs/design/snapshot-stream-lifecycle-2026-10-16.md`](../design/snapshot-stream-lifecycle-2026-10-16.md)
- [`docs/design/t13b-reliability-implementation-2026-10-19.md`](../design/t13b-reliability-implementation-2026-10-19.md)
- [`docs/design/task-status-ledger-atomicity-2026-10-16.md`](../design/task-status-ledger-atomicity-2026-10-16.md)
- [`docs/design/task-terminal-participant-fallback-2026-10-16.md`](../design/task-terminal-participant-fallback-2026-10-16.md)
- [`docs/design/teammate-direct-logical-pause-2026-10-16.md`](../design/teammate-direct-logical-pause-2026-10-16.md)
- [`docs/design/teammate-direct-reviewed-checkpoint-2026-10-16.md`](../design/teammate-direct-reviewed-checkpoint-2026-10-16.md)
- [`docs/design/teammate-direct-runtime-cas-core-2026-10-16.md`](../design/teammate-direct-runtime-cas-core-2026-10-16.md)
- [`docs/design/ten-day-wip-reconciliation-2026-09-19.md`](../design/ten-day-wip-reconciliation-2026-09-19.md)
- [`docs/design/terminal-denial-recovery-recency-2026-10-26.md`](../design/terminal-denial-recovery-recency-2026-10-26.md)
- [`docs/design/terminal-report-command-evidence-2026-10-25.md`](../design/terminal-report-command-evidence-2026-10-25.md)
- [`docs/design/terminal-report-fallback-readable-ending-2026-10-25.md`](../design/terminal-report-fallback-readable-ending-2026-10-25.md)
- [`docs/design/terminal-report-published-selection-2026-10-25.md`](../design/terminal-report-published-selection-2026-10-25.md)
- [`docs/design/windows-managed-process-settlement-2026-11-16.md`](../design/windows-managed-process-settlement-2026-11-16.md)
- [`docs/design/workflow-media-reviewed-checkpoint-2026-10-15.md`](../design/workflow-media-reviewed-checkpoint-2026-10-15.md)
- [`docs/design/workflow-pre-gate-admission-2026-10-16.md`](../design/workflow-pre-gate-admission-2026-10-16.md)
- [`docs/design/workflow-retry-start-ownership-2026-10-14.md`](../design/workflow-retry-start-ownership-2026-10-14.md)
- [`docs/design/workflow-status-gate-contract-2026-10-16.md`](../design/workflow-status-gate-contract-2026-10-16.md)
- [`docs/design/workspace-snapshot-partial-effects-2026-10-15.md`](../design/workspace-snapshot-partial-effects-2026-10-15.md)
- [`docs/design/workspace-snapshot-reviewed-checkpoint-2026-10-15.md`](../design/workspace-snapshot-reviewed-checkpoint-2026-10-15.md)

### Release and evidence records (13)

- [`docs/release/evidence/windows-dev-20261009/README.md`](../release/evidence/windows-dev-20261009/README.md)
- [`docs/release/evidence/windows-dev-20261009/功能测试结果.md`](../release/evidence/windows-dev-20261009/功能测试结果.md)
- [`docs/release/evidence/windows-distribution-20261010/BOOTSTRAP_REVIEW.md`](../release/evidence/windows-distribution-20261010/BOOTSTRAP_REVIEW.md)
- [`docs/release/evidence/windows-distribution-20261010/INSTALLER_REPLACEMENT.md`](../release/evidence/windows-distribution-20261010/INSTALLER_REPLACEMENT.md)
- [`docs/release/evidence/windows-distribution-20261010/README.md`](../release/evidence/windows-distribution-20261010/README.md)
- [`docs/release/evidence/windows-distribution-20261010/RELEASE_NOTES.md`](../release/evidence/windows-distribution-20261010/RELEASE_NOTES.md)
- [`docs/release/macos-source-review-2026-10-23.md`](../release/macos-source-review-2026-10-23.md)
- [`docs/release/macos-source-review-2026-10-29.md`](../release/macos-source-review-2026-10-29.md)
- [`docs/release/macos-source-review-2026-11-02.md`](../release/macos-source-review-2026-11-02.md)
- [`docs/release/macos-source-review-2026-11-03.md`](../release/macos-source-review-2026-11-03.md)
- [`docs/release/macos-source-review-2026-11-09.md`](../release/macos-source-review-2026-11-09.md)
- [`docs/release/macos-source-review-2026-11-17.md`](../release/macos-source-review-2026-11-17.md)
- [`docs/release/v0.4.0-native-review-approval-2026-11-16.md`](../release/v0.4.0-native-review-approval-2026-11-16.md)

### Testing records (7)

- [`docs/testing/e6-local-qa-evidence-index-2026-10-25.md`](../testing/e6-local-qa-evidence-index-2026-10-25.md)
- [`docs/testing/f3b-admission-audit-2026-11-09.md`](../testing/f3b-admission-audit-2026-11-09.md)
- [`docs/testing/f3b-admission-audit-2026-11-10.md`](../testing/f3b-admission-audit-2026-11-10.md)
- [`docs/testing/f3b-admission-audit-2026-11-12.md`](../testing/f3b-admission-audit-2026-11-12.md)
- [`docs/testing/f5-node-rerun-contract-2026-11-13.md`](../testing/f5-node-rerun-contract-2026-11-13.md)
- [`docs/testing/f5-node-rerun-host-admission-2026-11-13.md`](../testing/f5-node-rerun-host-admission-2026-11-13.md)
- [`docs/testing/f5-node-rerun-host-observation-2026-11-13.md`](../testing/f5-node-rerun-host-observation-2026-11-13.md)

### Research records (2)

- [`docs/research/codex-claude-borrowing-matrix-2026-10-28.md`](../research/codex-claude-borrowing-matrix-2026-10-28.md)
- [`docs/research/codex-claude-prototypes-2026-10-29.md`](../research/codex-claude-prototypes-2026-10-29.md)
