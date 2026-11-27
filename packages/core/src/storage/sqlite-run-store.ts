import { applyChannelSessionMigration, CHANNEL_SESSION_MIGRATION_VERSION } from "./sqlite/channel-session-migration.js";
import { SqliteChannelSessionStore } from "./sqlite/channel-session-store.js";
import { applyNodeRerunIntentMigration } from "./sqlite/node-rerun-intent-migration.js";
import { applyNodeRerunApprovalMigration } from "./sqlite/node-rerun-approval-migration.js";
import { SqliteNodeRerunApprovalStore } from "./sqlite/node-rerun-approval-store.js";
import { SqliteNodeRerunIntentStore } from "./sqlite/node-rerun-intent-store.js";
import { applyNodeRerunTargetMigration } from "./sqlite/node-rerun-target-migration.js";
import { SqliteNodeRerunTargetStore } from "./sqlite/node-rerun-target-store.js";
import { SqliteNodeRerunCancellationStore } from "./sqlite/node-rerun-cancellation-store.js";
import { SqliteNodeRerunReadinessStore } from "./sqlite/node-rerun-readiness-store.js";
import { applyRuntimeHostCapacityNodeRerunMigration } from "./sqlite/runtime-host-capacity-node-rerun-migration.js";
import type { CreateChannelSessionInput, ListChannelSessionsOptions, UpdateChannelSessionRequest } from "../channel-session-types.js";
import { SqliteMemoryWikiStore } from "./sqlite/memory-wiki-store.js";
import type { MemoryWikiStore } from "../memory-wiki-types.js";
import { SqliteMemoryDerivativeStore } from "./sqlite/memory-derivative-store.js";
import type { MemoryDerivativeStore } from "../memory-derivative-types.js";
import { SqliteLearningReviewStore } from "./sqlite/learning-review-store.js";
import type { LearningReviewStore } from "../learning-review-types.js";
import { drainSkillDefinitionRevisionNotices } from "./sqlite/skill-definition-revision-store.js";
import { SqliteWorkSummaryStore } from "./sqlite/work-summary-store.js";
import { applyWorkSummaryMigration } from "./sqlite/work-summary-migration.js";
import { SqliteCodeAssessmentStore } from "./sqlite/code-assessment-store.js";
import { SqliteCodeAssessmentCommentsStore } from "./sqlite/code-assessment-comments.js";
import type { CodeAssessmentCommentsStore } from "../code-assessment-comments.js";
import { applyCodeAssessmentCommentsMigration } from "./sqlite/code-assessment-comments-migration.js";
import { applyCodeAssessmentMigration } from "./sqlite/code-assessment-migration.js";
import { APP_SERVER_STATE_MIGRATION_VERSION, applyAppServerMigrations } from "./sqlite/app-server-migration.js";
import type { CodeAssessmentStore } from "../code-assessment-store.js";
import { applyWorkspacePermissionMigration } from "./sqlite/workspace-permission-migration.js";
import { applyRunnerIdMigration } from "./sqlite/runner-id-migration.js";
import { existsSync } from "node:fs";
import { writeMemoryWithSearchIndex } from "./sqlite/memory-search-index.js";
import { publishNormalRunNarration } from "./sqlite/normal-run-narration-publication.js";
import { isCurrentRunExecutionOwner } from "./sqlite/run-execution-admission.js";
import { SqliteTeammateDirectMessageRuntimeStore } from "./sqlite/teammate-direct-message-runtime-store.js";
import { withCancellationFence } from "./sqlite/cancellation-transaction.js";
import { applyChannelPendingOperationMigration } from "./sqlite/channel-pending-operation-migration.js";
import { applyChannelPendingAuthorityMigration, getChannelPendingAuthorityVersions } from "./sqlite/channel-pending-authority.js";
import { assertConversationMediaExecutionAdmission, assertReusableConversationMediaExecutionAdmission } from "./sqlite/conversation-media-execution-admission.js";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  ensureRuntimePaths,
  resolveRuntimePaths,
  type LingStackRuntimePaths,
} from "../runtime-paths.js";
import type {
  ChromeBrowserCredentialRecord,
  UpsertChromeBrowserCredentialInput,
} from "../chrome-browser-types.js";
import {
  type ApprovalCommandRule,
  type ApprovalRequest,
  type CreateApprovalRequestInput,
  type ListApprovalRequestsOptions,
  type ResolveApprovalRequestInput,
} from "../approval-types.js";
import {
  type CommitApprovalResumeClaimInput,
  type CommitApprovalResumeClaimResult,
  type CommitApprovalResumeSuspensionInput,
  type CommitApprovalResumeSuspensionResult,
  type CommitApprovalResumeTerminalInput,
  type CommitApprovalResumeTerminalResult,
  type CreateApprovalCheckpointInput,
  type LingApprovalCheckpoint,
  type ListApprovalCheckpointsOptions,
  type UpdateApprovalCheckpointStatusInput,
} from "../approval-checkpoints.js";
import {
  type ListProviderPresetsOptions,
  type ProviderCheckResult,
  type ProviderPreset,
  type ProviderPresetInput,
  type ProviderPresetUpdateInput,
} from "../provider-types.js";
import {
  type ChannelInputMaterialization,
  type CreateChannelInputMaterializationInput,
  type ListChannelInputMaterializationsOptions,
} from "../input-materialization-types.js";
import type {
  CommitLingTerminalReportInput,
  CreateLingTerminalReportInput,
  FailLingTerminalReportInput,
  LingTerminalReportRecord,
  ListLingTerminalReportsOptions,
  MarkLingTerminalReportPublishedInput,
  TerminalReportSourceKind,
  UpdateLingTerminalReportDraftInput,
} from "../terminal-report-types.js";
import type {
  AvailabilityIncident,
  ChannelTeamEvidenceItem,
  ChannelTeamEvaluationRun,
  ChannelTeamPattern,
  ChannelTeamSnapshot,
  CreateAvailabilityIncidentInput,
  CreateChannelTeamEvaluationRunInput,
  CreateChannelTeamEvidenceItemInput,
  CreateChannelTeamPatternInput,
  CreateChannelTeamSnapshotInput,
  CreateReliabilityIncidentInput,
  FoldedExpertsReadModel,
  ListActiveChannelTeamProvisionalRulesOptions,
  ListAvailabilityIncidentsOptions,
  ListChannelTeamEvaluationRunsOptions,
  ListChannelTeamEvidenceItemsOptions,
  ListChannelTeamPatternsOptions,
  ListChannelTeamSnapshotsOptions,
  ListFoldedChannelTeamEvidenceForTurnOptions,
  ListReliabilityIncidentsOptions,
  ReliabilityIncident,
  UpdateChannelTeamPatternInput,
  UpdateChannelTeamEvidenceItemInput,
} from "../channel-team-types.js";
import type {
  AvailabilityIncidentCandidatePage,
  CreateProviderRuntimeAvailabilityIncidentInput,
  ListAvailabilityIncidentCandidatesOptions,
} from "../provider-runtime-availability-types.js";
import {
  type ApprovalPolicy,
  type ApprovalPolicyUpdateInput,
  type RunTool,
} from "../approval-policy.js";
import {
  DEFAULT_WORKSPACE_ID,
  createChannelAttachmentId,
  createChannelContextSummaryId,
  createChannelDecisionId,
  createChannelExecutionProposalId,
  createChannelHandoffId,
  createChannelLinkPreviewId,
  createChannelMessageRouteDecisionId,
  type AiCouncil,
  type AiCouncilHealthReport,
  type AiCouncilHealthReportOptions,
  type AiCouncilMember,
  type AiTeammate,
  type AiTeammateUpdateInput,
  type Channel,
  type ChannelAttachment,
  type ChannelBrief,
  type ChannelBranch,
  type ChannelBranchUpdateInput,
  type ChannelCollaborationProtocolDraft,
  type ChannelCollaborationProtocolOverride,
  type ChannelPlaybookCandidate,
  type ChannelPlaybookCandidateStatus,
  type ChannelProtocolDraftStatus,
  type ChannelProtocolSourceRef,
  type ChannelContextSummary,
  type ChannelDecision,
  type ChannelExecutionProposal,
  type ChannelHandoff,
  type ChannelIntentDecision,
  type ChannelLinkPreview,
  type ChannelMessage,
  type ChannelMessageRouteDecision,
  type ChannelCouncilPolicy,
  type ChannelUpdateInput,
  type ChannelWorkflow,
  type ChannelWorkflowStep,
  type ChannelWorkflowStepStatus,
  type ChannelWorkflowStatus,
  type CloneAiCouncilInput,
  type AssignConversationAttachmentInput,
  type ConversationAttachment,
  type CreateAiCouncilInput,
  type CreateAiTeammateInput,
  type CreateChannelAttachmentInput,
  type CreateChannelBranchInput,
  type CreateChannelCollaborationProtocolDraftInput,
  type CreateChannelPlaybookCandidateInput,
  type CreateChannelContextSummaryInput,
  type CreateChannelDecisionInput,
  type CreateOrReuseSupersedingChannelDecisionResult,
  type CreateSupersedingChannelDecisionInput,
  type CreateChannelExecutionProposalInput,
  type CreateChannelHandoffInput,
  type CreateChannelInput,
  type CreateChannelIntentDecisionInput,
  type CreateChannelLinkPreviewInput,
  type CreateChannelMessageRouteDecisionInput,
  type CreateChannelWorkflowInput,
  type CreateChannelWorkflowStepInput,
  type CreateOrReuseChannelHandoffWorkflowInput,
  type CreateOrReuseChannelHandoffWorkflowResult,
  type CreateConversationAttachmentInput,
  type CreateWorkflowHandoffIntentInput,
  type CreateWorkflowSelectorDecisionInput,
  type CreateTeammateDirectLinkPreviewInput,
  type CreateTeammateDirectMessageInput,
  type CreateTeammateDirectReplyInterventionInput,
  type CreateTeammatePrivateAttachmentInput,
  type CreateTaskInput,
  type DirectWorkspaceBinding,
  type EffectiveChannelCouncilProjection,
  type HardDeleteAiTeammateInput,
  type HardDeleteAiTeammateResult,
  type HardDeleteLingThreadInput,
  type HardDeleteLingThreadResult,
  type ListAiCouncilsOptions,
  type ListAiTeammatesOptions,
  type ListChannelAttachmentsOptions,
  type ListChannelBranchesOptions,
  type ListChannelContextSummariesOptions,
  type ListChannelDecisionsOptions,
  type ListChannelExecutionProposalsOptions,
  type ListChannelHandoffsOptions,
  type ListChannelIntentDecisionsOptions,
  type ListChannelsOptions,
  type ListChannelLinkPreviewsOptions,
  type ListChannelMessageRouteDecisionsOptions,
  type ListChannelWorkflowsOptions,
  type ListChannelWorkflowStepsOptions,
  type ListConversationAttachmentsOptions,
  type ListWorkflowHandoffIntentsOptions,
  type ListWorkflowSelectorDecisionsOptions,
  type ListTeammateDirectLinkPreviewsOptions,
  type ListTeammateDirectMessagesOptions,
  type ListTeammateDirectReplyInterventionsOptions,
  type ListTeammatePrivateAttachmentsOptions,
  type ListTasksOptions,
  type ReplaceAiCouncilMemberInput,
  type ReplaceTeammateChannelMembershipInput,
  type ReplaceTeammateMemoryScopeInput,
  type ReplaceTeammateSkillBindingInput,
  type RejectActiveChannelDecisionInput,
  type Task,
  type TaskStatus,
  type TaskUpdateInput,
  type TeammateChannelMembership,
  type TeammateDirectLinkPreview,
  type TeammateDirectMessage,
  type TeammateDirectMessageListPage,
  type TeammateDirectReplyIntervention,
  type TeammateDirectThread,
  type TeammateMemoryScope,
  type TeammatePrivateAttachment,
  type UpdateTeammateDirectLinkPreviewInput,
  type TeammateSkillBinding,
  type UpdateChannelBriefInput,
  type UpdateChannelPlaybookCandidateInput,
  type UpdateChannelContextSummaryInput,
  type UpdateChannelDecisionInput,
  type UpdateChannelExecutionProposalInput,
  type UpdateChannelMessageRouteDecisionInput,
  type UpdateChannelHandoffInput,
  type UpdateChannelLinkPreviewInput,
  type UpdateTeammateDirectReplyInterventionStatusInput,
  type UpdateAiCouncilInput,
  type UpdateChannelWorkflowInput,
  type UpdateChannelWorkflowStepInput,
  type UpdateUserProfileInput,
  type UpdateWorkflowHandoffIntentInput,
  type UpdateWorkflowSelectorDecisionInput,
  type UpdateWorkspaceSettingsInput,
  type UpsertChannelCouncilPolicyInput,
  type UserProfile,
  type UpsertChannelCollaborationProtocolOverrideInput,
  type WorkspaceSettings,
  type WorkflowHandoffIntent,
  type WorkflowPacketSourceRef,
  type WorkflowSelectorDecision,
} from "../workspace-types.js";
import type {
  ConversationContextViewLineage,
  UpsertConversationContextViewLineageInput,
  UpsertConversationContextViewLineageResult,
} from "../conversation-context-store-types.js";
import type {
  CompanionEvent,
  CompanionEventPage,
  CompanionProfile,
  CompanionState,
  CreateCompanionInput,
  ListCompanionEventsOptions,
  ListCompanionsOptions,
  RecordCompanionInteractionInput,
  RecordCompanionInteractionResult,
  RecordCompanionEventInput,
  UpdateCompanionInput,
} from "../companion-types.js";
import {
  type CreateSkillCompiledRuntimeViewInput,
  type CreateSkillImportDraftInput,
  type CreateSkillRegressionRunInput,
  type CreateSkillSourceArtifactInput,
  type CreateSkillSourceSnapshotInput,
  type PublishSkillSourceBatchInput,
  type PublishedSkillSourceBatch,
  type ListSkillCompiledRuntimeViewOptions,
  type ListSkillRegressionRunsOptions,
  type ListSkillSourceArtifactOptions,
  type ListSkillRegistryOptions,
  type ListSkillSourceSnapshotOptions,
  type PublishSkillRevisionDraftInput,
  type SkillDefinitionRevision,
  type SkillDefinitionUndoRequest,
  type SkillCompiledRuntimeViewRecord,
  type SkillHardDeleteResult,
  type SkillImportDraft,
  type SkillRegressionRun,
  type SkillRegistryEntry,
  type SkillSourceArtifact,
  type SkillSourceSnapshot,
  type SkillSourceUpgradePolicy,
  type UpdateSkillSourceUpgradePolicyInput,
} from "../skill-types.js";
import {
  type ApplySkillCandidateReviewActionInput,
  type CreateSkillCandidateInput,
  type ListSkillCandidatesOptions,
  type SkillCandidate,
  type SkillCandidateReviewRecord,
} from "../skill-candidate-types.js";
import type {
  OfficialSkillSourceSubscription,
  UpsertOfficialSkillSourceSubscriptionInput,
} from "../managed-official-skill-source-types.js";
import type {
  CandidateGenerationDecision,
  CreateCandidateGenerationDecisionInput,
  CreateProcedureObservationInput,
  ListCandidateGenerationDecisionsOptions,
  ListProcedureObservationClustersOptions,
  ListProcedureObservationsOptions,
  ProcedureObservation,
  ProcedureObservationCluster,
} from "../procedure-observation-types.js";
import type {
  CreateSkillUsageEventInput,
  ListSkillUsageEventsOptions,
  ListSkillUsageStatsOptions,
  SkillUsageEvent,
  SkillUsageEventKind,
  SkillUsageStats,
} from "../skill-usage-types.js";
import {
  type AppendControlPlaneEventInput,
  type ClaimNextRunInterventionInput,
  type ConversationModeState,
  type CreateLingThreadGoalInput,
  type ControlPlaneEvent,
  type CreateLingThreadInput,
  type CreateProposedPlanArtifactInput,
  type CreateLingTurnInput,
  type CreateRunArtifactInput,
  type CreateRunInterventionInput,
  type CreateRunInput,
  type LinkRunToLingTurnInput,
  type LingThread,
  type LingThreadGoal,
  type LingThreadKind,
  type LingThreadStatus,
  type LingTurn,
  type LingTurnRun,
  type LingTurnStatus,
  type TransitionLingTurnStatusInput,
  type ListProposedPlanArtifactsOptions,
  type ListControlPlaneEventsOptions,
  type ListLingThreadsOptions,
  type ListLingTurnsOptions,
  type ListPriorRunInterventionReplyMessagesInput,
  type ListRunInterventionsOptions,
  type ListRunEventsOptions,
  type ListRunsOptions,
  type RunArtifact,
  type RunEventEnvelope,
  type RunEventDataByType,
  type RunEventType,
  type RunContinuationReason,
  type RunIntervention,
  type RunSession,
  type RunStore,
  type RunStatus,
  type ProposedPlanArtifact,
  type SearchLingThreadsResult,
  type UpdateLingThreadConversationModeInput,
  type UpdateLingThreadGoalInput,
  type UpdateLingThreadInput,
  type UpdateProposedPlanArtifactInput,
  type UpdateRunInterventionStatusInput,
} from "../run-types.js";
import type {
  CompactionCheckpoint,
  CreateRunCompactionCheckpointInput,
  ListRunCompactionCheckpointsOptions,
  RunCompactionCheckpointV1,
  TransitionRunCompactionCheckpointInput,
  CreateCompactionCheckpointInput,
  CreateWorkspaceMutationRecordInput,
  ListCompactionCheckpointsOptions,
  ListWorkspaceMutationRecordsOptions,
  WorkspaceMutationRecord,
  PostCompactionUndoRecord,
  UpdatePostCompactionUndoRecordInput,
  CreatePostCompactionUndoRecordInput,
  ListPostCompactionUndoRecordsOptions,
  CreateWorkspaceSnapshotEntryInput,
  CreateWorkspaceSnapshotManifestInput,
  CreateWorkspaceSnapshotRestoreAnchorInput,
  CreateSnapshotRestoreJournalEntryInput,
  CreateSnapshotRestoreRequestInput,
  CreateSnapshotRestoreConfirmationInput,
  SnapshotRestoreConfirmation,
  ListSnapshotRestoreJournalOptions,
  ListSnapshotRestoreRequestsOptions,
  ListWorkspaceSnapshotManifestsOptions,
  SnapshotRestoreJournalEntry,
  SnapshotRestoreRequest,
  UpdateSnapshotRestoreRequestInput,
  UpdateSnapshotRestoreJournalEntryInput,
  WorkspaceSnapshotBlob,
  WorkspaceSnapshotEntry,
  WorkspaceSnapshotManifest,
  WorkspaceSnapshotRestoreAnchor,
} from "@ling-stack/contracts";
import {
  type AcquireRuntimeSemaphoreSlotInput,
  type AcquireRuntimeSemaphoreSlotsResult,
  type AppendRuntimeDiagnosticEventInput,
  type AppendRuntimeEventInput,
  type AppendTerminalRuntimeAuditInput,
  type CreateWorkUnitAttemptInput,
  type CreateWorkUnitInput,
  type ListRuntimeEventsOptions,
  type ListRuntimeSemaphoreSlotsOptions,
  type ListWorkUnitsOptions,
  type RecordRuntimeHeartbeatInput,
  type RuntimeEvent,
  type RuntimeHeartbeat,
  type RuntimeAttemptFenceV1,
  type RuntimeResourceRenewal,
  type RuntimeSemaphoreSlot,
  type WorkUnit,
  type WorkUnitAttempt,
  type WorkUnitStatus,
} from "../runtime-supervisor-types.js";
import {
  type CommitExternalWorkActionTransitionInput,
  type CreateExternalWorkActionInput,
  type CreateExternalWorkCiTriageInput,
  type CreateExternalWorkWorkflowInput,
  type ExternalWorkAction,
  type ExternalWorkCiTriageRecord,
  type ExternalWorkRecord,
  type ExternalWorkRouteRequest,
  type ExternalWorkSchedulerState,
  type ExternalWorkWorkflowResult,
  type ListExternalWorkActionsOptions,
  type ListExternalWorkCiTriageOptions,
  type ListExternalWorkRecordsOptions,
  type ListExternalWorkSchedulerStatesOptions,
  type UpdateExternalWorkActionInput,
  type UpdateExternalWorkCiTriageInput,
  type UpdateExternalWorkSchedulerStateInput,
  type UpsertExternalWorkSchedulerStateInput,
} from "../external-work-types.js";
import {
  type CreateResourceLeaseInput,
  type CreateStateTransitionEventInput,
  type ListResourceLeasesOptions,
  type ListStateTransitionEventsOptions,
  type ResourceLease,
  type ResourceLeaseOwnerLevelType,
  type StateTransitionEvent,
} from "../channel-runtime-types.js";
import {
  transitionTask,
  type RunTransitionEvent,
  type StateTransitionActor,
  type TaskTransitionEvent,
  type TransitionResult,
  type WorkUnitTransitionEvent,
  type WorkflowStepTransitionEvent,
  type WorkflowTransitionEvent,
} from "../state-machines.js";
import {
  type CreateMediaProjectInput,
  type CreateMediaProjectAssetInput,
  type CreateMediaJobInput,
  type CreateMediaSceneInput,
  type CreateMediaSceneRunInput,
  type ListMediaJobsOptions,
  type MediaJobExecutionHandle,
  type MediaJob,
  type MediaProject,
  type MediaProjectAsset,
  type MediaScene,
  type MediaSceneRun,
  type UpdateMediaProjectInput,
  type UpdateMediaJobStatusInput,
  type UpdateMediaSceneInput,
  type UpsertMediaJobExecutionHandleInput,
} from "../media-types.js";
import {
  type CreateMediaWorkflowConnectionInput,
  type CreateMediaWorkflowDefinitionInput,
  type CreateMediaWorkflowVersionInput,
  type ListMediaWorkflowDefinitionsOptions,
  type MediaWorkflowConnection,
  type MediaWorkflowConnectionCheckAdmission,
  type MediaWorkflowConnectionCheckPublication,
  type MediaWorkflowConnectionCheckState,
  type MediaWorkflowConnectionCheckTicket,
  type MediaWorkflowConnectionHealth,
  type MediaWorkflowDefinition,
  type MediaWorkflowVersion,
  type UpdateMediaWorkflowConnectionInput,
  type UpdateMediaWorkflowDefinitionInput,
} from "../media-workflow-types.js";
import {
  type CreateOrReuseConversationMediaJobInput,
  type CreateOrReuseConversationMediaJobResult,
} from "../media-generation-routing-types.js";
import {
  type CreateMemoryConsolidationJobInput,
  type ListMemoryConsolidationJobsOptions,
  type MemoryConsolidationJob,
  type UpdateMemoryConsolidationJobInput,
} from "../memory-consolidation-types.js";
import {
  type CreateMcpServerInput,
  type ListMcpServersOptions,
  type ListMcpToolsOptions,
  type McpAuthorityRevision,
  type McpRuntimeStatusSnapshot,
  type McpServer,
  type McpServerStatus,
  type McpTool,
  type ReplaceMcpServerToolInput,
  type ReplaceTeammateMcpBindingInput,
  type TeammateMcpBinding,
  type UpdateMcpServerInput,
} from "../mcp-types.js";
import type {
  CommitMcpMetadataResult,
  CommitMcpMetadataResultInput,
  McpMetadataRequestKind,
  McpMetadataRequestTicket,
} from "../mcp-metadata-types.js";
import type {
  CommitCuaDriverActivationInput,
  CommitCuaDriverActivationResult,
  CuaDriverActivationState,
} from "../cua-driver-activation-types.js";
import {
  type CreateManagedPluginEventInput,
  type CreateManagedPluginRuntimeSnapshotInput,
  type ListManagedPluginEventsOptions,
  type ListManagedPluginsOptions,
  type ManagedPluginContributionRecord,
  type ManagedPluginEvent,
  type ManagedPluginHealthSnapshot,
  type ManagedPluginPackageRecord,
  type ManagedPluginRecord,
  type ManagedPluginRuntimeSnapshot,
  type UpdateManagedPluginInput,
  type UpsertManagedPluginPackageInput,
  type UpsertManagedPluginContributionInput,
  type UpsertManagedPluginInput,
} from "../plugin-manager-types.js";
import {
  type AutomationDraft,
  type AutomationDraftConfirmationResult,
  type AutomationDefinition,
  type AutomationRun,
  type CreateAutomationDefinitionInput,
  type CreateAutomationDraftInput,
  type CreateAutomationRunInput,
  type ListAutomationDefinitionsOptions,
  type ListAutomationDraftsOptions,
  type ListAutomationRunsOptions,
  type UpdateAutomationDefinitionInput,
  type UpdateAutomationDraftInput,
  type UpdateAutomationRunInput,
} from "../automation-types.js";
import type {
  AutomationMonitorSnapshot,
  RecordAutomationMonitorSnapshotInput,
  RecordAutomationMonitorSnapshotResult,
} from "../automation-monitor-types.js";
import {
  type CreateWorkItemInput,
  type CreateWorkItemResult,
  type ListWorkItemsOptions,
  type UpsertWorkItemInput,
  type WorkItem,
  type WorkItemClaimBlocker,
  type WorkItemClaimRequest,
  type WorkItemCompleteRequest,
  type WorkItemControlAction,
  type WorkItemControlRequest,
  type WorkItemControlResult,
  type WorkItemFailRequest,
  type WorkItemHeartbeatRequest,
  type WorkItemReleaseRequest,
  type WorkItemRouteRequest,
} from "../work-item-types.js";
import {
  type ApplyMemoryReviewActionInput,
  type CreateMemoryObjectInput,
  type CreateMemoryReviewDecisionInput,
  type CreateUsedMemoryEventInput,
  type ListMemoryObjectsOptions,
  type ListMemoryPromotionInboxOptions,
  type ListUsedMemoryEventsOptions,
  type MemoryObject,
  type MemoryObjectUpdateInput,
  type MemoryPromotionInboxItem,
  type MemoryRecallRequest,
  type MemoryRecallResult,
  type MemoryReviewActionRecord,
  type MemoryReviewDecision,
  type MemoryReviewPolicy,
  type MemoryReviewPolicyUpdateInput,
  type MemorySelfImprovingMetadata,
  type ListMemorySelfImprovingMetadataOptions,
  type UsedMemoryEvent,
  type UpsertMemorySelfImprovingMetadataInput,
} from "../memory-types.js";
import {
  type CreateGovernanceNotificationInput,
  type GovernanceNotification,
  type GovernanceNotificationSummary,
  type ListGovernanceNotificationsOptions,
  type UpdateGovernanceNotificationDeliveryInput,
  type UpsertGovernanceNotificationResult,
} from "../governance-notification-types.js";
import { redactSecrets } from "../redaction.js";
import { applySqliteRunStoreMigrations, configureSqliteRunStoreDatabase } from "./sqlite/migrations.js";
import { SqliteTeammateDirectSubmissionStore } from "./sqlite/teammate-direct-submission-store.js";
import { withSqliteRunStoreMigrationLock } from "./sqlite/migration-coordinator.js";
import {
  CONTINUITY_V2_MIGRATION_ID,
  CONTINUITY_V2_RECOVERY_MANIFEST_NAME,
  createContinuityMigrationRecoveryPoint,
  verifyContinuityMigrationRecoveryPoint,
} from "./sqlite/continuity-recovery.js";
import {
  applyContinuityV2StorageMigration,
  CONTINUITY_V2_STORAGE_MIGRATION_VERSION,
} from "./sqlite/continuity-v2-migration.js";
import { applyChannelIntentV2Migration } from "./sqlite/channel-intent-v2-migration.js";
import { applyChannelIntentExecutionPlanMigration } from "./sqlite/channel-intent-execution-plan-migration.js";
import { applyChannelParticipantManifestMigration } from "./sqlite/channel-participant-manifest-migration.js";
import { applyChannelDelegatedStepRequirementMigration } from "./sqlite/channel-delegated-step-requirement-migration.js";
import { applyChannelEvidencePublicationMigration } from "./sqlite/channel-evidence-publication-migration.js";
import { applyControlPlaneReplayStateMigration } from "./sqlite/control-plane-replay-state-migration.js";
import { applyApprovalResumeBasisMigration } from "./sqlite/approval-resume-basis-migration.js";
import { applyChannelParticipantAuthorityMigration } from "./sqlite/channel-participant-authority-migration.js";
import { applyChannelProposalBlockerMigration } from "./sqlite/channel-proposal-blocker-migration.js";
import { applyRuntimeAttemptFenceMigration } from "./sqlite/runtime-attempt-fence-migration.js";
import { applyNativeExecutionMigration, applyNativeAcpCorrelationMigration, applyNativeHostEffectMigration, applyNativeHostReplyMigration, applyNativeHostTerminalMigration, applyNativeOpenClawSessionMigration, applyNativeAttemptCompletionMigration } from "./sqlite/native-execution-migration.js";
import { SqliteNativeExecutionStore } from "./sqlite/native-execution-store.js";
import type { NativeExecutionStore } from "../native-execution-types.js";
import {
  isJsonRecord,
  isRecord,
  nullableUpdate,
  omitUndefined,
  parseJson,
  rollbackOwnedSqliteTransaction,
  readBoolean,
  readNullableNumber,
  readNullableString,
  readNumber,
  readString,
} from "./sqlite/helpers.js";
import { SqliteAutomationStore } from "./sqlite/automation-store.js";
import { SqliteAutomationEventStore } from "./sqlite/automation-event-store.js";
import type { AutomationEventStore } from "../automation-event-types.js";
import { SqliteProviderStore } from "./sqlite/provider-store.js";
import { SqliteProviderCheckPublicationStore } from "./sqlite/provider-check-publication-store.js";
import { applyProviderCheckMigration } from "./sqlite/provider-check-migration.js";
import { applyMediaWorkflowCheckMigration } from "./sqlite/media-workflow-check-migration.js";
import { applyAvailabilityIncidentProvenanceMigration } from "./sqlite/availability-incident-provenance-migration.js";
import type { ProviderCheckPublicationStore, ProviderCheckRequestTicket, ProviderCheckSource } from "../provider-check-publication-types.js";
import { SqliteMcpStore } from "./sqlite/mcp-store.js";
import { SqliteMcpMetadataPublicationStore } from "./sqlite/mcp-metadata-publication-store.js";
import { applyMcpMetadataMigration } from "./sqlite/mcp-metadata-migration.js";
import { SqliteManagedPluginStore } from "./sqlite/managed-plugin-store.js";
import { SqliteCuaDriverActivationStore } from "./sqlite/cua-driver-activation-store.js";
import { SqliteChromeBrowserCredentialStore } from "./sqlite/chrome-browser-credential-store.js";
import { SqliteConversationItemStore } from "./sqlite/conversation-item-store.js";
import { SqliteConversationTurnIngestStore } from "./sqlite/conversation-turn-ingest-store.js";
import { SqliteConversationAcceptedInputStore } from "./sqlite/conversation-accepted-input-store.js";
import { SqliteTeammateDirectInputStore } from "./sqlite/teammate-direct-input-store.js";
import { SqliteNormalConversationForkStore } from "./sqlite/normal-conversation-fork-store.js";
import { SqliteConversationPreparedInputStore } from "./sqlite/conversation-prepared-input-store.js";
import { applyConversationAcceptedInputMigration } from "./sqlite/conversation-accepted-input-migration.js";
import { applyConversationEmptyForkMigration } from "./sqlite/conversation-empty-fork-migration.js";
import { applyUserInputMigration } from "./sqlite/user-input-migration.js";
import { SqliteUserInputStore } from "./sqlite/user-input-store.js";
import { SqliteUserInputTranscriptStore } from "./sqlite/user-input-transcript-store.js";
import { applyUserInputWaitMigration } from "./sqlite/user-input-wait-migration.js";
import { SqliteUserInputWaitStore } from "./sqlite/user-input-wait-store.js";
import { SqliteUserInputWaitCancellationStore } from "./sqlite/user-input-wait-cancellation-store.js";
import { SqliteUserInputDeliveryStore } from "./sqlite/user-input-delivery-store.js";
import { SqliteUserInputPreparationStore } from "./sqlite/user-input-preparation-store.js";
import { SqliteUserInputHostContinuationStore } from "./sqlite/user-input-host-continuation-store.js";
import { SqliteUserInputPrestartRecoveryStore } from "./sqlite/user-input-prestart-recovery-store.js";
import { prepareUserInputWorkflowStepAdmissionRecovery, hasUserInputWorkflowTaskRunLineage } from "./sqlite/user-input-workflow-step-admission.js";
import { applyUserInputDeliveryMigration } from "./sqlite/user-input-delivery-migration.js";
import { readSqliteSnapshot, withSqliteSnapshotParentTransaction } from "./sqlite/read-snapshot.js";
import { SqliteConversationThreadTopologyStore } from "./sqlite/conversation-thread-topology-store.js";
import { SqliteMediaStore } from "./sqlite/media-store.js";
import { SqliteMediaWorkflowStore } from "./sqlite/media-workflow-store.js";
import { SqliteApprovalPolicyStore } from "./sqlite/approval-policy-store.js";
import { SqliteApprovalRequestStore } from "./sqlite/approval-request-store.js";
import { SqliteApprovalPostCommitStore } from "./sqlite/approval-postcommit-store.js";
import { SqliteApprovalCheckpointStore } from "./sqlite/approval-checkpoint-store.js";
import { SqliteApprovalResumeStore } from "./sqlite/approval-resume-store.js";
import { SqliteArtifactStore } from "./sqlite/artifact-store.js";
import { SqliteControlPlaneStore } from "./sqlite/control-plane-store.js";
import { SqliteRunEventStore } from "./sqlite/run-event-store.js";
import { SqliteHostCommandJournalStore } from "./sqlite/host-command-journal-store.js";
import { SqliteHostOperationJournalStore } from "./sqlite/host-operation-journal-store.js";
import { SqliteHostAttemptCompletionStore } from "./sqlite/host-attempt-completion-store.js";
import { SqliteDelegationCompletionEvidenceStore } from "./sqlite/delegation-completion-evidence.js";
import { SqliteRunTerminalIntentStore, hasPendingRunTerminalIntent } from "./sqlite/run-terminal-intent-store.js";
import { applyRunTerminalIntentMigration } from "./sqlite/run-terminal-intent-migration.js";
import { SqliteRunSuspensionStore, hasPendingRunSuspension } from "./sqlite/run-suspension-store.js";
import { applyRunSuspensionMigration } from "./sqlite/run-suspension-migration.js";
import { SqliteRunSuspensionStopStore } from "./sqlite/run-suspension-stop-store.js";
import { applyRunSuspensionStopMigration } from "./sqlite/run-suspension-stop-migration.js";
import { SqliteRunSuspensionActivationStore } from "./sqlite/run-suspension-activation-store.js";
import { applyRunSuspensionActivationMigration } from "./sqlite/run-suspension-activation-migration.js";
import { SqliteRunSuspensionStartStore } from "./sqlite/run-suspension-start-store.js";
import { applyRunSuspensionStartMigration } from "./sqlite/run-suspension-start-migration.js";
import { applyRunSuspensionDelegatedMigration } from "./sqlite/run-suspension-delegated-migration.js";
import { SqliteRunSuspensionDelegatedStore } from "./sqlite/run-suspension-delegated-store.js";
import { SqliteRunFinalSettlementStore } from "./sqlite/run-final-settlement-store.js";
import { applyRunFinalSettlementMigration } from "./sqlite/run-final-settlement-migration.js";
import { sealHostCompactionResourceBoundary } from "./sqlite/host-compaction-resource-boundary.js";
import { assertHostLaunchPreflight } from "./sqlite/host-launch-preflight.js";
import { SqliteHostMediaOperationStore } from "./sqlite/host-media-operation-store.js";
import { SqliteHostOfficeLocalStore } from "./sqlite/host-office-local-store.js";
import { SqliteHostOfficeLocalDirectoryV2Store } from "./sqlite/host-office-local-directory-v2-store.js";
import { SqliteRunInterventionStore } from "./sqlite/run-intervention-store.js";
import { SqliteRunSessionStore } from "./sqlite/run-session-store.js";
import { SqliteLingThreadMetadataCoordinator } from "./sqlite/ling-thread-metadata-coordinator.js";
import { SqliteLingThreadSearchStore } from "./sqlite/ling-thread-search-store.js";
import { SqliteLingThreadStore } from "./sqlite/ling-thread-store.js";
import { SqliteProposedPlanActionStore } from "./sqlite/proposed-plan-action-store.js";
import type { ApplyProposedPlanArtifactActionInput, ProposedPlanArtifactActionResult } from "../proposed-plan-mutation.js";
import { SqliteLingThreadCleanupStore } from "./sqlite/ling-thread-cleanup-store.js";
import { SqliteLingTurnStore } from "./sqlite/ling-turn-store.js";
import { SqliteTerminalReportStore } from "./sqlite/terminal-report-store.js";
import { SqliteTerminalReportPublicationStore } from "./sqlite/terminal-report-publication-store.js";
import { SqliteStateTransitionStore } from "./sqlite/state-transition-store.js";
import { SqliteResourceLeaseStore } from "./sqlite/resource-lease-store.js";
import { SqliteRuntimeSemaphoreStore } from "./sqlite/runtime-semaphore-store.js";
import { SqliteRuntimeRecoveryCoordinator } from "./sqlite/runtime-recovery-coordinator.js";
import { SqliteRuntimeWorkUnitStore } from "./sqlite/runtime-work-unit-store.js";
import { SqliteRunnerContinuationStore } from "./sqlite/runner-continuation-store.js";
import { SqliteHarnessToolExecutionStore } from "./sqlite/harness-tool-execution-store.js";
import { SqliteHarnessDiagnosticsStore } from "./sqlite/harness-diagnostics-store.js";
import { SqliteRunEvaluationStore } from "./sqlite/run-evaluation-store.js";
import { SqliteRunEvaluationTaskStore } from "./sqlite/run-evaluation-task-store.js";
import { applyRunEvaluationTaskMigration } from "./sqlite/run-evaluation-task-migration.js";
import { SqliteRunEvaluationQaStore } from "./sqlite/run-evaluation-qa-store.js";
import { applyRunEvaluationQaMigration } from "./sqlite/run-evaluation-qa-migration.js";
import { SqliteRunEvaluationHumanStore } from "./sqlite/run-evaluation-human-store.js";
import { SqliteRunEvaluationHumanReadStore } from "./sqlite/run-evaluation-human-read-store.js";
import { applyRunEvaluationHumanMigration } from "./sqlite/run-evaluation-human-migration.js";
import { SqliteDelegationStore } from "./sqlite/delegation-store.js";
import { SqliteHarnessCommitCoordinator } from "./sqlite/harness-commit-coordinator.js";
import { applyRunnerContinuationMigration } from "./sqlite/runner-continuation-migration.js";
import { applyRunCompactionCheckpointMigration } from "./sqlite/run-compaction-checkpoint-migration.js";
import { applyHarnessToolExecutionMigration } from "./sqlite/harness-tool-execution-migration.js";
import { applyRunEvaluationMigration } from "./sqlite/run-evaluation-migration.js";
import { applyDelegationMigration } from "./sqlite/delegation-migration.js";
import { applyHarnessReliabilityMigration } from "./sqlite/harness-reliability-migration.js";
import { applyHarnessRetentionIndexMigration } from "./sqlite/harness-retention-index-migration.js";
import { applyHarnessRecoveryIndexMigration } from "./sqlite/harness-recovery-index-migration.js";
import { applyDelegationBudgetMigration } from "./sqlite/delegation-budget-migration.js";
import { appendWorkItemCollaboration } from "../work-item-collaboration.js";
import { applyDelegationInstructionMigration } from "./sqlite/delegation-instruction-migration.js";
import { SqliteDelegationWriteStore } from "./sqlite/delegation-write-store.js";
import { SqliteDelegationLifecycleStore } from "./sqlite/delegation-lifecycle-store.js";
import { captureDelegationHostStoreBinding } from "../delegation-host-store-bridge.js";
import type { DelegationHostStoreBinding } from "../delegation-host-store-binding-types.js";
import { SqliteHarnessProjectionCheckpointStore } from "./sqlite/harness-projection-checkpoint-store.js";
import { SqliteHarnessArtifactRetentionStore } from "./sqlite/harness-artifact-retention-store.js";
import { SqliteUserProfileStore } from "./sqlite/user-profile-store.js";
import { SqliteWorkspaceSettingsStore } from "./sqlite/workspace-settings-store.js";
import { SqliteSkillRegistryStore } from "./sqlite/skill-registry-store.js";
import { SqliteSkillRegressionStore } from "./sqlite/skill-regression-store.js";
import { SqliteSkillCandidateStore } from "./sqlite/skill-candidate-store.js";
import { SqliteSkillUsageStore } from "./sqlite/skill-usage-store.js";
import { SqliteProcedureObservationStore } from "./sqlite/procedure-observation-store.js";
import { SqliteTaskStore } from "./sqlite/task-store.js";
import { SqliteTeammateDirectStore } from "./sqlite/teammate-direct-store.js";
import { SqliteCompanionStore } from "./sqlite/companion-store.js";
import { SqliteTeammateAssociationStore } from "./sqlite/teammate-association-store.js";
import { SqliteTeammateCoreStore } from "./sqlite/teammate-core-store.js";
import { SqliteTeammateBootstrapCoordinator } from "./sqlite/teammate-bootstrap-coordinator.js";
import { SqliteTeammateCleanupStore } from "./sqlite/teammate-cleanup-store.js";
import { SqliteAiCouncilStore } from "./sqlite/ai-council-store.js";
import { SqliteMemoryConsolidationStore } from "./sqlite/memory-consolidation-store.js";
import { SqliteMemoryObjectStore } from "./sqlite/memory-object-store.js";
import { SqliteMemoryReviewStore } from "./sqlite/memory-review-store.js";
import { SqliteMemoryRetrievalStore } from "./sqlite/memory-retrieval-store.js";
import { SqliteGovernanceNotificationStore } from "./sqlite/governance-notification-store.js";
import { SqliteChannelReferenceValidator } from "./sqlite/channel-reference-validator.js";
import { SqliteChannelRouteDecisionStore } from "./sqlite/channel-route-decision-store.js";
import { SqliteChannelIntentDecisionStore } from "./sqlite/channel-intent-decision-store.js";
import { SqliteChannelProposalStore } from "./sqlite/channel-proposal-store.js";
import { SqliteChannelAssetStore } from "./sqlite/channel-asset-store.js";
import { SqliteConversationAssetStore } from "./sqlite/conversation-asset-store.js";
import { SqliteConversationRevisionStore } from "./sqlite/conversation-revision-store.js";
import { SqliteConversationContextStore } from "./sqlite/conversation-context-store.js";
import { SqliteConversationContextViewLineageStore } from "./sqlite/conversation-context-view-lineage-store.js";
import { SqliteRemoteAccessStore } from "./sqlite/remote-access-store.js";
import { SqliteChannelCollaborationStore } from "./sqlite/channel-collaboration-store.js";
import { SqliteConversationContextSummaryStore } from "./sqlite/conversation-context-summary-store.js";
import { SqliteChannelProtocolStore } from "./sqlite/channel-protocol-store.js";
import { SqliteChannelPlaybookStore } from "./sqlite/channel-playbook-store.js";
import { SqliteChannelWorkflowStore } from "./sqlite/channel-workflow-store.js";
import { SqliteChannelWorkflowStartStore } from "./sqlite/channel-workflow-start-store.js";
import { SqliteWorkflowStepAdmissionStore } from "./sqlite/workflow-step-admission-store.js";
import { applyWorkflowStepAdmissionMigration } from "./sqlite/workflow-step-admission-migration.js";
import { applyWorkflowIsolationMigration } from "./sqlite/workflow-isolation-migration.js";
import { applyWorkflowIsolationResultsMigration } from "./sqlite/workflow-isolation-results-migration.js";
import { applyWorkflowIntegrationCoordinatorMigration } from "./sqlite/workflow-integration-coordinator-migration.js";
import { applyWorkflowMergeApprovalMigration } from "./sqlite/workflow-merge-approval-migration.js";
import { applyWorkflowMergeApplyMigration } from "./sqlite/workflow-merge-apply-migration.js";
import { applyWorkflowWorktreeCleanupMigration } from "./sqlite/workflow-worktree-cleanup-migration.js";
import { applyWorkflowParallelParentMigration } from "./sqlite/workflow-parallel-parent-migration.js";
import { applyWorkflowIsolationSelectionMigration } from "./sqlite/workflow-isolation-selection-migration.js";
import { applyWorkflowTemplateRegistryMigration } from "./sqlite/workflow-template-registry-migration.js";
import { applyWorkflowConflictRecoveryMigration } from "./sqlite/workflow-conflict-recovery-migration.js";
import { applyRuntimeConcurrencyPolicyMigration } from "./sqlite/runtime-concurrency-policy-migration.js";
import { applyRuntimeConcurrencyPolicyActivationMigration } from "./sqlite/runtime-concurrency-policy-activation-migration.js";
import { applyRuntimeDelegationCapacityAdmissionMigration } from "./sqlite/runtime-delegation-capacity-admission-migration.js";
import { SqliteRuntimeConcurrencyPolicyStore } from "./sqlite/runtime-concurrency-policy-store.js";
import { SqliteRuntimeRunQueueStore } from "./sqlite/runtime-run-queue-store.js";
import { SqliteRuntimeHostCapacityStore } from "./sqlite/runtime-host-capacity-store.js";
import { captureRuntimeHostCapacityStoreBinding, type RuntimeHostCapacityStoreBinding } from "../runtime-host-capacity-store-bridge.js";
import { applyRuntimeRunQueueMigration } from "./sqlite/runtime-run-queue-migration.js";
import { applyRuntimeHostCapacityMigration } from "./sqlite/runtime-host-capacity-migration.js";
import { applyRuntimeDelegationSpawnAdmissionMigration } from "./sqlite/runtime-delegation-spawn-admission-migration.js";
import { applyRuntimeHostCapacityContinuationMigration } from "./sqlite/runtime-host-capacity-continuation-migration.js";
import { captureHostRunCapacityWorkspaceIdentity, openHostCapacityWorkspaceDatabase } from "../host-run-capacity-workspace-identity.js";
import { registerSqliteWorkflowTemplateRegistryStore } from "./sqlite/workflow-template-registry-store.js";
import { registerSqliteWorkflowConflictRecoveryStore } from "./sqlite/workflow-conflict-recovery-store.js";
import { applyAutomationEventMigration } from "./sqlite/automation-event-migration.js";
import { applyAgentCompletionMigration } from "./sqlite/agent-completion-migration.js";
import { registerSqliteGoalSupervisionStore } from "./sqlite/goal-supervision-store.js";
import { registerSqliteNodeRerunStore } from "./sqlite/node-rerun-store.js";
import { registerSqliteWorkflowUserCreationStore } from "./sqlite/workflow-user-creation-store.js";
import { createSqliteWorkflowIsolationStore, registerSqliteWorkflowIsolationStore } from "./sqlite/workflow-isolation-store.js";
import { createSqliteWorkflowIntegrationCoordinatorStore, registerSqliteWorkflowIntegrationCoordinatorStore } from "./sqlite/workflow-integration-coordinator-store.js";
import { registerSqliteWorkflowWorktreeCleanupStore } from "./sqlite/workflow-worktree-cleanup-store.js";
import { SqliteChannelWorkflowPreApprovalStore } from "./sqlite/channel-workflow-pre-approval-store.js";
import { SqliteChannelTeamEvidenceStore } from "./sqlite/channel-team-evidence-store.js";
import { SqliteChannelTeamLifecycleStore } from "./sqlite/channel-team-lifecycle-store.js";
import { SqliteChannelTeamPatternStore } from "./sqlite/channel-team-pattern-store.js";
import { SqliteChannelTeamSnapshotStore } from "./sqlite/channel-team-snapshot-store.js";
import { SqliteChannelCoreStore } from "./sqlite/channel-core-store.js";
import { SqliteExternalWorkStore } from "./sqlite/external-work-store.js";
import { SqliteExternalWorkActionStore } from "./sqlite/external-work-action-store.js";
import { SqliteExternalWorkCiTriageStore } from "./sqlite/external-work-ci-triage-store.js";
import { SqliteExternalWorkSchedulerStore } from "./sqlite/external-work-scheduler-store.js";
import { SqliteExternalWorkWorkflowCoordinator } from "./sqlite/external-work-workflow-coordinator.js";
import { SqliteWorkItemStore } from "./sqlite/work-item-store.js";
import { SqliteWorkItemEvidenceStore } from "./sqlite/work-item-evidence-store.js";
import { SqliteScheduledCoordinationStore } from "./sqlite/scheduled-coordination-store.js";
import { SqliteAppServerStateStore } from "./sqlite/app-server-state-store.js";
import { SqliteNativeWorkIntakeStore } from "./sqlite/native-work-intake-store.js";
import { SqliteWorkspaceProvenanceStore } from "./sqlite/workspace-provenance-store.js";
import { SqlitePostCompactionUndoStore } from "./sqlite/post-compaction-undo-store.js";
import { SqliteWorkspaceSnapshotStore } from "./sqlite/workspace-snapshot-store.js";
import { parseNullableChannelWorkspaceBinding, parseNullableDirectWorkspaceBinding } from "./sqlite/workspace-binding-parsers.js";
import { SqliteRunCompactionCheckpointStore } from "./sqlite/run-compaction-checkpoint-store.js";
import { SqliteRunProgressCheckpointStore } from "./sqlite/run-progress-checkpoint-store.js";
import { readRunCompactionSuspensionWitness } from "./sqlite/run-compaction-suspension-witness.js";
import { applyRunProgressCheckpointMigration } from "./sqlite/run-progress-checkpoint-migration.js";
import { applyConversationContextViewLineageMigration } from "./sqlite/conversation-context-view-lineage-migration.js";
import { captureOriginalOfficeHostBridgeReader, type OriginalOfficeHostBridgeReader } from "../original-office-host-bridge.js";

import { applyConversationVisualizationMigration, getConversationVisualization, getConversationVisualizationChunk, saveConversationVisualization } from "./sqlite/conversation-visualization-store.js";

export interface SqliteRunStoreOptions {
  readonly cwd: string;
  readonly paths?: LingStackRuntimePaths;
  /** Fixed trusted startup only; not serialized config, a provider or a replaceable runtime callback. */
  readonly originalOfficeHostBridge?: OriginalOfficeHostBridgeReader;
  /** Fixed trusted startup only; no writer is published on RunStore. */
  readonly delegationHostBinding?: DelegationHostStoreBinding;
  /** Fixed trusted startup only; workspace journals remain outside RunStore. */
  readonly runtimeHostCapacityBinding?: RuntimeHostCapacityStoreBinding;
  /** Migration fixtures only. Production callers must never bypass the authority cutover. */
  readonly deferContinuityV2MigrationForTest?: boolean;
  /** Migration fixtures only. Creates a pre-119 database for packaged upgrade tests. */
  readonly deferContinuityV2ReleaseMigrationsForTest?: boolean;
}

export class SqliteRunStore implements RunStore {
  readonly paths: LingStackRuntimePaths;
  private readonly database: DatabaseSync;
  private readonly memoryWiki: SqliteMemoryWikiStore;
  private readonly memoryDerivatives: SqliteMemoryDerivativeStore;
  private readonly learningReviews: SqliteLearningReviewStore;
  private readonly legacyContinuityFixtureMode: boolean;
  private readonly automations: SqliteAutomationStore;
  private readonly automationEvents: SqliteAutomationEventStore;
  private readonly providers: SqliteProviderStore;
  private readonly providerChecks: SqliteProviderCheckPublicationStore;
  private readonly mcps: SqliteMcpStore;
  private readonly mcpMetadata: SqliteMcpMetadataPublicationStore;
  private readonly managedPlugins: SqliteManagedPluginStore;
  private readonly cuaDriverActivation: SqliteCuaDriverActivationStore;
  private readonly chromeBrowserCredentials: SqliteChromeBrowserCredentialStore;
  private readonly mediaJobs: SqliteMediaStore;
  private readonly mediaWorkflows: SqliteMediaWorkflowStore;
  private readonly approvalPolicies: SqliteApprovalPolicyStore;
  private readonly approvalCheckpoints: SqliteApprovalCheckpointStore;
  private readonly approvalResumes: SqliteApprovalResumeStore;
  private readonly approvalRequests: SqliteApprovalRequestStore;
  private readonly approvalPostCommit: SqliteApprovalPostCommitStore;
  private readonly nativeExecutions: SqliteNativeExecutionStore;
  private readonly artifacts: SqliteArtifactStore;
  private readonly controlPlane: SqliteControlPlaneStore;
  private readonly runEvents: SqliteRunEventStore;
  private readonly hostCommandJournal: SqliteHostCommandJournalStore;
  private readonly hostOperationJournal: SqliteHostOperationJournalStore;
  private readonly hostAttemptCompletions: SqliteHostAttemptCompletionStore;
  private readonly delegationCompletionEvidence: SqliteDelegationCompletionEvidenceStore;
  private readonly hostMediaOperations: SqliteHostMediaOperationStore;
  private readonly hostOfficeLocal: SqliteHostOfficeLocalStore;
  private readonly hostOfficeLocalDirectoryV2: SqliteHostOfficeLocalDirectoryV2Store;
  private readonly runInterventions: SqliteRunInterventionStore;
  private readonly runSessions: SqliteRunSessionStore;
  private readonly lingThreadMetadata: SqliteLingThreadMetadataCoordinator;
  private readonly lingThreadSearch: SqliteLingThreadSearchStore;
  private readonly lingThreads: SqliteLingThreadStore;
  private readonly proposedPlanActions: SqliteProposedPlanActionStore;
  private readonly lingThreadCleanup: SqliteLingThreadCleanupStore;
  private readonly lingTurns: SqliteLingTurnStore;
  private readonly terminalReports: SqliteTerminalReportStore;
  private readonly terminalReportPublication: SqliteTerminalReportPublicationStore;
  private readonly conversationRevisions: SqliteConversationRevisionStore;
  private readonly remoteAccess: SqliteRemoteAccessStore;
  private readonly stateTransitions: SqliteStateTransitionStore;
  private readonly resourceLeases: SqliteResourceLeaseStore;
  private readonly runtimeSemaphores: SqliteRuntimeSemaphoreStore;
  private readonly runtimeConcurrencyPolicies: SqliteRuntimeConcurrencyPolicyStore;
  private readonly runtimeRunQueue: SqliteRuntimeRunQueueStore;
  private readonly runtimeRecovery: SqliteRuntimeRecoveryCoordinator;
  private readonly runtimeWorkUnits: SqliteRuntimeWorkUnitStore;
  private readonly nodeRerunApprovals: SqliteNodeRerunApprovalStore;
  private readonly nodeRerunIntents: SqliteNodeRerunIntentStore;
  private readonly nodeRerunTargets: SqliteNodeRerunTargetStore;
  private readonly nodeRerunCancellation: SqliteNodeRerunCancellationStore;
  private readonly nodeRerunReadiness: SqliteNodeRerunReadinessStore;
  private readonly runnerContinuations: SqliteRunnerContinuationStore;
  private readonly harnessToolExecutions: SqliteHarnessToolExecutionStore;
  private readonly harnessDiagnostics: SqliteHarnessDiagnosticsStore;
  private readonly runEvaluations: SqliteRunEvaluationStore;
  private readonly runEvaluationTasks: SqliteRunEvaluationTaskStore;
  private readonly runEvaluationQa: SqliteRunEvaluationQaStore;
  private readonly runEvaluationHuman: SqliteRunEvaluationHumanStore;
  private readonly runEvaluationHumanRead: SqliteRunEvaluationHumanReadStore;
  private readonly delegations: SqliteDelegationStore;
  private readonly harnessProjections: SqliteHarnessProjectionCheckpointStore;
  private readonly harnessArtifactRetention: SqliteHarnessArtifactRetentionStore;
  private readonly harnessCommits: SqliteHarnessCommitCoordinator;
  private readonly userProfile: SqliteUserProfileStore;
  private readonly workspaceSettings: SqliteWorkspaceSettingsStore;
  private readonly skillRegistry: SqliteSkillRegistryStore;
  private skillPackTransactionDepth = 0;
  private readonly skillRegression: SqliteSkillRegressionStore;
  private readonly skillCandidates: SqliteSkillCandidateStore;
  private readonly skillUsage: SqliteSkillUsageStore;
  private readonly procedureObservations: SqliteProcedureObservationStore;
  private readonly tasks: SqliteTaskStore;
  private readonly teammateDirect: SqliteTeammateDirectStore;
  private readonly companions: SqliteCompanionStore;
  private readonly teammateAssociations: SqliteTeammateAssociationStore;
  private readonly aiTeammates: SqliteTeammateCoreStore;
  private readonly teammateBootstrap: SqliteTeammateBootstrapCoordinator;
  private readonly teammateCleanup: SqliteTeammateCleanupStore;
  private readonly aiCouncils: SqliteAiCouncilStore;
  private readonly memoryConsolidation: SqliteMemoryConsolidationStore;
  private readonly memoryObjects: SqliteMemoryObjectStore;
  private readonly memoryReviews: SqliteMemoryReviewStore;
  private readonly memoryRetrieval: SqliteMemoryRetrievalStore;
  private readonly governanceNotifications: SqliteGovernanceNotificationStore;
  private readonly channelReferences: SqliteChannelReferenceValidator;
  private readonly conversationItems: SqliteConversationItemStore;
  private readonly conversationTurnIngest: SqliteConversationTurnIngestStore;
  private readonly conversationAcceptedInput: SqliteConversationAcceptedInputStore;
  private readonly teammateDirectInput: SqliteTeammateDirectInputStore;
  private readonly conversationPreparedInput: SqliteConversationPreparedInputStore;
  private readonly userInput: SqliteUserInputStore;
  private readonly userInputTranscript: SqliteUserInputTranscriptStore;
  private readonly userInputWait: SqliteUserInputWaitStore;
  private readonly userInputWaitCancellation: SqliteUserInputWaitCancellationStore;
  private readonly userInputDelivery: SqliteUserInputDeliveryStore;
  private readonly userInputPreparation: SqliteUserInputPreparationStore;
  private readonly userInputContinuation: SqliteUserInputHostContinuationStore;
  private readonly userInputPrestartRecovery: SqliteUserInputPrestartRecoveryStore;
  private readonly conversationThreadTopology: SqliteConversationThreadTopologyStore;
  private readonly conversationContext: SqliteConversationContextStore;
  private readonly conversationContextViewLineage: SqliteConversationContextViewLineageStore;
  private readonly channelRouteDecisions: SqliteChannelRouteDecisionStore;
  private readonly channelIntentDecisions: SqliteChannelIntentDecisionStore;
  private readonly channelProposals: SqliteChannelProposalStore;
  private readonly workSummary: SqliteWorkSummaryStore;
  private readonly codeAssessments: SqliteCodeAssessmentStore;
  private readonly codeAssessmentComments: SqliteCodeAssessmentCommentsStore;
  private readonly channelAssets: SqliteChannelAssetStore;
  private readonly conversationAssets: SqliteConversationAssetStore;
  private readonly channelCollaborations: SqliteChannelCollaborationStore;
  private readonly conversationContextSummaries: SqliteConversationContextSummaryStore;
  private readonly channelProtocols: SqliteChannelProtocolStore;
  private readonly channelPlaybooks: SqliteChannelPlaybookStore;
  private readonly channelWorkflows: SqliteChannelWorkflowStore;
  private readonly channelWorkflowStarts: SqliteChannelWorkflowStartStore;
  private readonly workflowStepAdmissions: SqliteWorkflowStepAdmissionStore;
  private readonly channelWorkflowPreApprovals: SqliteChannelWorkflowPreApprovalStore;
  private readonly channelTeamEvidence: SqliteChannelTeamEvidenceStore;
  private readonly channelTeamLifecycle: SqliteChannelTeamLifecycleStore;
  private readonly channelTeamPatterns: SqliteChannelTeamPatternStore;
  private readonly channelTeamSnapshots: SqliteChannelTeamSnapshotStore;
  private readonly channelCore: SqliteChannelCoreStore;
  private readonly channelSessions: SqliteChannelSessionStore;
  private readonly externalWork: SqliteExternalWorkStore;
  private readonly externalWorkActions: SqliteExternalWorkActionStore;
  private readonly externalWorkCiTriage: SqliteExternalWorkCiTriageStore;
  private readonly externalWorkScheduler: SqliteExternalWorkSchedulerStore;
  private readonly externalWorkWorkflows: SqliteExternalWorkWorkflowCoordinator;
  private readonly workItems: SqliteWorkItemStore;
  private readonly workItemEvidence: SqliteWorkItemEvidenceStore;
  private readonly scheduledCoordination: SqliteScheduledCoordinationStore;
  private readonly appServerState: SqliteAppServerStateStore;
  private readonly nativeIntake: SqliteNativeWorkIntakeStore;
  private readonly workspaceProvenance: SqliteWorkspaceProvenanceStore;
  private readonly postCompactionUndo: SqlitePostCompactionUndoStore;
  private readonly workspaceSnapshots: SqliteWorkspaceSnapshotStore;
  private readonly runCompactionCheckpoints: SqliteRunCompactionCheckpointStore;
  private readonly runProgressCheckpoints: SqliteRunProgressCheckpointStore;
  private readonly retireDelegationHost?: () => void;
  private readonly retireRuntimeHostCapacity?: () => void;

  constructor(options: SqliteRunStoreOptions) {
    const runtimeHostCapacity = options.runtimeHostCapacityBinding === undefined ? undefined
      : captureRuntimeHostCapacityStoreBinding(options.runtimeHostCapacityBinding, this);
    this.retireRuntimeHostCapacity = runtimeHostCapacity?.retire;
    let openedDatabase: DatabaseSync | undefined;
    try {
    const originalOfficeHostBridge = options.originalOfficeHostBridge === undefined ? undefined
      : captureOriginalOfficeHostBridgeReader(options.originalOfficeHostBridge, this);
    const delegationHost = options.delegationHostBinding === undefined ? undefined
      : captureDelegationHostStoreBinding(options.delegationHostBinding, this);
    this.retireDelegationHost = delegationHost?.retire;
    this.paths = options.paths ?? resolveRuntimePaths(options.cwd);
    this.legacyContinuityFixtureMode = options.deferContinuityV2MigrationForTest === true;
    ensureRuntimePaths(this.paths);
    const existed = existsSync(this.paths.databasePath);
    this.database = openedDatabase = openHostCapacityWorkspaceDatabase(this.paths.databasePath);
    this.conversationItems = new SqliteConversationItemStore({ database: this.database });
    this.workspaceProvenance = new SqliteWorkspaceProvenanceStore({ database: this.database });
    this.postCompactionUndo = new SqlitePostCompactionUndoStore({ database: this.database });
    this.workspaceSnapshots = new SqliteWorkspaceSnapshotStore({ database: this.database });
    this.runCompactionCheckpoints = new SqliteRunCompactionCheckpointStore({ database: this.database });
    this.conversationTurnIngest = new SqliteConversationTurnIngestStore(
      { database: this.database },
      this.conversationItems,
      this,
      (threadId, body) => {
        if (this.hasMigration(CHANNEL_SESSION_MIGRATION_VERSION)) this.channelSessions.nameFromFirstMessage(threadId, body);
      },
    );
    this.conversationContext = new SqliteConversationContextStore({ database: this.database });
    this.conversationContextViewLineage = new SqliteConversationContextViewLineageStore({ database: this.database });
    this.conversationAcceptedInput = new SqliteConversationAcceptedInputStore({ database: this.database }, this.conversationTurnIngest);
    this.teammateDirectInput = new SqliteTeammateDirectInputStore({ database: this.database }, this.conversationTurnIngest);
    this.conversationPreparedInput = new SqliteConversationPreparedInputStore({ database: this.database }, this.conversationAcceptedInput);
    this.automationEvents = new SqliteAutomationEventStore({ database: this.database }, this);
    this.automations = new SqliteAutomationStore({ database: this.database }, {
      createLingThread: (input, now) => this.createLingThread(input, now),
      getLingThread: (id) => this.getLingThread(id),
      getChannel: (id) => this.getChannel(id),
    });
    this.providers = new SqliteProviderStore({ database: this.database });
    this.nodeRerunIntents = new SqliteNodeRerunIntentStore({ database: this.database }, this);
    this.nodeRerunApprovals = new SqliteNodeRerunApprovalStore({ database: this.database }, {
      getNodeRerunIntent: id => this.getNodeRerunIntent(id),
      getApprovalRequest: id => this.getApprovalRequest(id),
      createApproval: (input, basis) => this.approvalRequests.createNodeRerunApprovalRequest(input, basis),
    });
    this.mcps = new SqliteMcpStore(
      { database: this.database },
      { getAiTeammate: (id) => this.getAiTeammate(id) },
    );
    this.managedPlugins = new SqliteManagedPluginStore({ database: this.database });
    this.cuaDriverActivation = new SqliteCuaDriverActivationStore({
      database: this.database,
      managedPlugins: this.managedPlugins,
      mcps: this.mcps,
    });
    this.chromeBrowserCredentials = new SqliteChromeBrowserCredentialStore(this.database);
    this.mediaJobs = new SqliteMediaStore({ database: this.database });
    this.mediaWorkflows = new SqliteMediaWorkflowStore({ database: this.database });
    this.approvalPolicies = new SqliteApprovalPolicyStore({ database: this.database });
    this.approvalCheckpoints = new SqliteApprovalCheckpointStore({ database: this.database });
    this.approvalPostCommit = new SqliteApprovalPostCommitStore(this.database);
    this.approvalRequests = new SqliteApprovalRequestStore(
      { database: this.database },
      {
        hasRun: (id) => Boolean(this.getRun(id)),
        hasMediaJob: (id) => Boolean(this.getMediaJob(id)),
        hasExternalWorkAction: (id) => Boolean(this.getExternalWorkAction(id)),
        getNodeRerunIntent: (id) => this.getNodeRerunIntent(id),
        hasWorkflowStep: (id) => Boolean(this.getChannelWorkflowStep(id)),
        createApprovalCheckpoint: (approval, now) => {
          this.approvalCheckpoints.createApprovalCheckpoint({ approval }, now);
        },
        syncApprovalCheckpointForApproval: (approval, now) => {
          this.approvalCheckpoints.syncApprovalCheckpointForApproval(approval, now);
        },
        rebuildLingThreadMetadataForApproval: (approval, now) => this.tryRebuildLingThreadMetadataForApproval(approval, now),
        assertWorkspaceSnapshotFence: (cwd) => this.assertWorkspaceSnapshotFence(cwd),
      },
    );
    this.nativeExecutions = new SqliteNativeExecutionStore({ database: this.database }, {
      artifacts: { artifactsDir: this.paths.artifactsDir,
        createArtifact: input => this.createArtifact(input), getArtifact: id => this.getArtifact(id) },
      wait: {
        getRun: id => this.getRun(id),
        getWorkUnit: id => this.getWorkUnit(id),
        getWorkUnitAttempt: id => this.getWorkUnitAttempt(id),
        transitionRunStatus: input => this.runSessions.transitionRunStatus(input),
        transitionWorkUnitStatus: input => this.transitionWorkUnitStatus(input),
        updateWorkUnitAttemptStatus: input => this.updateWorkUnitAttemptStatus(input),
        getLingThread: id => this.getLingThread(id),
        updateLingThread: (id, input, now) => this.updateLingThread(id, input, now),
        expireApprovalRequest: (id, input, now) => this.expireApprovalRequest(id, input, now),
        appendEvent: (id, type, data) => this.appendEvent(id, type, data),
      },
      createApprovalRequest: (input, now) => this.createApprovalRequest(input, now),
      getApprovalRequest: (id) => this.getApprovalRequest(id),
      cancelApprovalRequest: (id, now) => { this.cancelApprovalRequest(id, {}, now); },
      assertWorkspaceSnapshotFence: (cwd) => this.assertWorkspaceSnapshotFence(cwd),
    });
    this.artifacts = new SqliteArtifactStore(
      { database: this.database },
      {
        hasRun: (id) => Boolean(this.getRun(id)),
        hasMediaJob: (id) => Boolean(this.getMediaJob(id)),
        hasExternalWorkRecord: (id) => Boolean(this.getExternalWorkRecord(id)),
        rebuildLingThreadMetadataForRun: (runId, now) => this.tryRebuildLingThreadMetadataForRun(runId, now),
      },
    );
    this.controlPlane = new SqliteControlPlaneStore({ database: this.database });
    this.providerChecks = new SqliteProviderCheckPublicationStore(this.database, this.providers, this.controlPlane);
    this.mcpMetadata = new SqliteMcpMetadataPublicationStore(this.database, this.mcps, this.controlPlane);
    this.userInput = new SqliteUserInputStore({ database: this.database }, this.conversationItems, this.controlPlane, this);
    this.userInputTranscript = new SqliteUserInputTranscriptStore({ database: this.database }, this,
      (threadId, deliveryId) => this.userInputContinuation.readReceiptWithinTransaction(threadId, deliveryId));
    this.userInputWait = new SqliteUserInputWaitStore({ database: this.database }, this.controlPlane, this);
    this.userInputWaitCancellation = new SqliteUserInputWaitCancellationStore({ database: this.database }, this.controlPlane, this);
    this.userInputDelivery = new SqliteUserInputDeliveryStore({ database: this.database }, this.controlPlane, this);
    this.userInputPreparation = new SqliteUserInputPreparationStore({ database: this.database }, this.userInputDelivery, this);
    this.stateTransitions = new SqliteStateTransitionStore({ database: this.database });
    this.resourceLeases = new SqliteResourceLeaseStore({ database: this.database }, this);
    this.runtimeSemaphores = new SqliteRuntimeSemaphoreStore({ database: this.database }, this);
    this.runtimeConcurrencyPolicies = new SqliteRuntimeConcurrencyPolicyStore({ database: this.database });
    const hostCapacityWorkspace = { cwd: options.cwd, databasePath: this.paths.databasePath };
    const hostCapacityJournals = new Map<string, SqliteRuntimeHostCapacityStore>();
    const hostCapacityJournal = (workspaceId: string): SqliteRuntimeHostCapacityStore => {
      if (typeof workspaceId !== "string" || !this.database.prepare("SELECT 1 FROM workspaces WHERE id=?").get(workspaceId))
        throw new Error("runtime_host_capacity.workspace_unknown");
      let journal = hostCapacityJournals.get(workspaceId);
      if (!journal) {
        journal = new SqliteRuntimeHostCapacityStore({ database: this.database }, this,
          captureHostRunCapacityWorkspaceIdentity({ workspaceId, ...hostCapacityWorkspace }));
        hostCapacityJournals.set(workspaceId, journal);
      }
      return journal;
    };
    this.runtimeRunQueue = new SqliteRuntimeRunQueueStore({ database: this.database }, this, this.runtimeSemaphores, hostCapacityJournal);
    this.runtimeWorkUnits = new SqliteRuntimeWorkUnitStore(
      { database: this.database },
      {
        findStateTransitionByIdempotency: (entityType, entityId, idempotencyKey) =>
          this.findStateTransitionByIdempotency(entityType, entityId, idempotencyKey),
        recordStateTransitionEvent: (input) => this.recordStateTransitionEvent(input),
        renewResourceLeasesForAttempt: (fence, renewal) =>
          this.resourceLeases.renewResourceLeasesForAttempt(fence, renewal),
        renewRuntimeSemaphoreSlotsForAttempt: (fence, renewal) =>
          this.runtimeSemaphores.renewRuntimeSemaphoreSlotsForAttempt(fence, renewal),
        releaseResourceLeasesForAttempt: (fence, releasedAt, releaseReason) =>
          this.resourceLeases.releaseResourceLeasesForAttempt(fence, releasedAt, releaseReason),
        releaseRuntimeSemaphoreSlotsForAttempt: (fence, releasedAt, releaseReason) =>
          this.runtimeSemaphores.releaseRuntimeSemaphoreSlotsForAttempt(fence, releasedAt, releaseReason),
      },
    );
    const rootSuspensionStartScope = Object.freeze({});
    this.runnerContinuations = new SqliteRunnerContinuationStore(
      { database: this.database },
      this.runtimeWorkUnits,
      { getArtifact: (id) => this.getArtifact(id) },
      rootSuspensionStartScope,
    );
    this.harnessToolExecutions = new SqliteHarnessToolExecutionStore(
      { database: this.database },
      this.runtimeWorkUnits,
      {
        getRun: (id) => this.getRun(id),
        getArtifact: (id) => this.getArtifact(id),
        getApprovalRequest: (id) => this.getApprovalRequest(id),
        getRunnerContinuation: (id) => this.getRunnerContinuation(id),
      },
    );
    this.harnessDiagnostics = new SqliteHarnessDiagnosticsStore({ database: this.database });
    this.runEvaluations = new SqliteRunEvaluationStore(
      { database: this.database },
      {
        getRun: (id) => this.getRun(id),
        getArtifact: (id) => this.getArtifact(id),
      },
    );
    this.runEvaluationTasks = new SqliteRunEvaluationTaskStore(
      { database: this.database },
      {
        getRun: (id) => this.getRun(id),
        getRunEvaluation: (id) => this.getRunEvaluation(id),
        getArtifact: (id) => this.getArtifact(id),
        isQaTask: (id) => Boolean(this.runEvaluationQa.getRunEvaluationQaEnrollment(id)),
        onDispatchUnknownWithinTransaction: (attemptId, now) => this.runEvaluationQa.quarantineWithinTransaction(attemptId, now),
      },
    );
    this.runEvaluationQa = new SqliteRunEvaluationQaStore({ database: this.database }, this.runEvaluationTasks, this.paths.cwd, (id) => this.getArtifact(id));
    this.runEvaluationHuman = new SqliteRunEvaluationHumanStore({ database: this.database }, this.runEvaluationTasks, this.runEvaluationQa, this.controlPlane, (id) => this.getArtifact(id));
    this.runEvaluationHumanRead = new SqliteRunEvaluationHumanReadStore({ database: this.database }, this.runEvaluationTasks, this.runEvaluationQa, this.runEvaluationHuman, this.controlPlane, (id) => this.getArtifact(id));
    this.delegations = new SqliteDelegationStore({ database: this.database });
    this.harnessProjections = new SqliteHarnessProjectionCheckpointStore({ database: this.database });
    this.harnessArtifactRetention = new SqliteHarnessArtifactRetentionStore({ database: this.database });
    this.runProgressCheckpoints = new SqliteRunProgressCheckpointStore({ database: this.database }, this, this.artifacts);
    const suspensionPreparationScope = Object.freeze({});
    this.harnessCommits = new SqliteHarnessCommitCoordinator(
      { database: this.database },
      this.runnerContinuations,
      this.runtimeWorkUnits,
      {
        listArtifacts: id => this.listArtifacts(id),
        getLatestRunCompactionCheckpoint: id => this.getLatestRunCompactionCheckpoint(id),
        getLatestWorkspaceProvenanceWatermark: id => this.getLatestWorkspaceProvenanceWatermark(id),
        getRun: (id) => this.getRun(id),
        getArtifact: (id) => this.getArtifact(id),
        getTask: (id) => this.getTask(id),
        transitionRunStatus: (input) => this.transitionRunStatus(input),
        transitionTaskStatus: (input) => this.transitionTaskStatus(input),
        transitionWorkUnitStatus: (input) => this.transitionWorkUnitStatus(input),
        appendRuntimeEvent: (input) => this.appendRuntimeEvent(input),
        releaseResourceLeasesForAttempt: (fence, releasedAt, releaseReason) =>
          this.releaseResourceLeasesForAttempt(fence, releasedAt, releaseReason),
        releaseRuntimeSemaphoreSlotsForAttempt: (fence, releasedAt, releaseReason) =>
          this.releaseRuntimeSemaphoreSlotsForAttempt(fence, releasedAt, releaseReason),
      },
      this.runProgressCheckpoints,
      suspensionPreparationScope,
    );
    this.lingThreads = new SqliteLingThreadStore(
      { database: this.database },
      {
        rebuildLingThreadMetadata: (threadId, now) => this.tryRebuildLingThreadMetadata(threadId, now),
        getUserInputWait: (threadId, requestId) => this.getUserInputWait(threadId, requestId),
      },
    );
    this.proposedPlanActions = new SqliteProposedPlanActionStore({ database: this.database }, this,
      workflowId => this.hasTable("app_server_state") && Boolean(this.appServerState.get("work_item_workflow", workflowId)));
    this.conversationThreadTopology = new SqliteConversationThreadTopologyStore(
      { database: this.database },
      {
        createLingThread: (input, now) => this.lingThreads.createLingThread(input, now),
        getLingThread: (threadId) => this.lingThreads.getLingThread(threadId),
        createConversationContextSnapshotWithinTransaction: (input, now) =>
          this.conversationContext.createConversationContextSnapshotWithinTransaction(input, now),
      },
    );
    this.lingThreadCleanup = new SqliteLingThreadCleanupStore(
      { database: this.database },
      { getLingThread: (threadId) => this.getLingThread(threadId) },
    );
    this.lingTurns = new SqliteLingTurnStore(
      { database: this.database },
      {
        getUserInputWait: (threadId, requestId) => this.getUserInputWait(threadId, requestId),
        getLingThread: (threadId) => this.getLingThread(threadId),
        getRun: (runId) => this.getRun(runId),
        rebuildLingThreadMetadata: (threadId, now) => this.tryRebuildLingThreadMetadata(threadId, now),
        rebuildLingThreadMetadataForTurn: (turnId, now) => this.tryRebuildLingThreadMetadataForTurn(turnId, now),
        findStateTransitionByIdempotency: (entityType, entityId, idempotencyKey) =>
          this.findStateTransitionByIdempotency(entityType, entityId, idempotencyKey),
        recordStateTransitionEvent: (input) => this.recordStateTransitionEvent(input),
      },
    );
    this.terminalReports = new SqliteTerminalReportStore({ database: this.database });
    this.conversationRevisions = new SqliteConversationRevisionStore(
      { database: this.database },
      this.conversationItems,
      this.conversationTurnIngest,
    );
    this.remoteAccess = new SqliteRemoteAccessStore(
      { database: this.database },
      this.conversationTurnIngest,
      this.conversationThreadTopology,
    );
    this.lingThreadMetadata = new SqliteLingThreadMetadataCoordinator(
      { database: this.database },
      {
        getLingThread: (threadId) => this.getLingThread(threadId),
        getLingTurn: (turnId) => this.getLingTurn(turnId),
        getRun: (runId) => this.getRun(runId),
        listLingThreads: (options) => this.listLingThreads(options),
        listLingTurns: (options) => this.listLingTurns(options),
        listRuns: (options) => this.listRuns(options),
        listApprovalRequests: (options) => this.listApprovalRequests(options),
        listArtifacts: (runId) => this.listArtifacts(runId),
        readLatestRunActionActivityAt: (runIds) => this.runEvents.readLatestRunActionActivityAt(runIds),
      },
    );
    this.lingThreadSearch = new SqliteLingThreadSearchStore(
      { database: this.database },
      { listLingThreads: (options) => this.listLingThreads(options) },
    );
    this.runSessions = new SqliteRunSessionStore(
      { database: this.database },
      this.paths,
      {
        insertLingTurnRun: (turnId, runId, role, createdAt) => this.lingTurns.insertLingTurnRun(turnId, runId, role, createdAt),
        reconcileLingTurnStatus: (turnId, now) => this.reconcileLingTurnStatus(turnId, now),
        rebuildLingThreadMetadata: (threadId, now) => this.tryRebuildLingThreadMetadata(threadId, now),
        findStateTransitionByIdempotency: (entityType, entityId, idempotencyKey) =>
          this.findStateTransitionByIdempotency(entityType, entityId, idempotencyKey),
        recordStateTransitionEvent: (input) => this.recordStateTransitionEvent(input),
        reconcileLingTurnStatusForRun: (runId, now) => this.lingTurns.reconcileLingTurnStatusForRun(runId, now),
        updateLinkedWorkUnitRunId: (workUnitId, runId, now) => this.runtimeWorkUnits.updateLinkedRunId(workUnitId, runId, now),
        recordRunSelection: (run) => this.recordRunSkillUsage(run, "selected", run.createdAt),
        assertWorkspaceSnapshotFence: (cwd) => this.assertWorkspaceSnapshotFence(cwd),
        getDelegationCompletionEvidence: (input) => this.getDelegationCompletionEvidence(input),
        checkWorkItemAdmission: (threadId, turnId, request, automaticIntakeReceiptId) => {
          const snapshot = request as { idempotencyKey?: string; normalConversationPreparedRequestRef?: { id: string; fingerprint: string } } | null;
          const workItem = this.checkWorkItemConversationAdmission(threadId, snapshot?.idempotencyKey, automaticIntakeReceiptId);
          if (workItem && !workItem.runId) {
            const turn = turnId ? this.getLingTurn(turnId) : undefined;
            const prepared = turn?.sourceItemId && this.getConversationPreparedInput(turn.sourceItemId, "request");
            if (!prepared || prepared.threadId !== threadId || prepared.id !== snapshot?.normalConversationPreparedRequestRef?.id
              || prepared.fingerprint !== snapshot?.normalConversationPreparedRequestRef?.fingerprint) {
              throw new Error("work_item_dispatch_intent_required");
            }
          }
          return workItem;
        },
        linkWorkItemRun: (workItem, runId, now) => this.workItems.linkFirstConversationRun(workItem, runId, now,
          { store: this.controlPlane, cwd: this.paths.cwd }),
      },
    );
    this.nodeRerunTargets = new SqliteNodeRerunTargetStore({ database: this.database }, this,
      this.runSessions, this.runtimeWorkUnits, this.paths.cwd,
      runtimeHostCapacity ? hostCapacityJournal : undefined);
    this.nodeRerunCancellation = new SqliteNodeRerunCancellationStore({ database: this.database }, this, this.runtimeWorkUnits, hostCapacityJournal);
    this.nodeRerunReadiness = new SqliteNodeRerunReadinessStore({ database: this.database }, this);
    this.userInputContinuation = new SqliteUserInputHostContinuationStore({ database: this.database }, this,
      this.userInputDelivery, this.userInputPreparation, this.runSessions, this.runtimeWorkUnits, this.controlPlane,
      runtimeHostCapacity ? hostCapacityJournal : undefined);
    this.userInputPrestartRecovery = new SqliteUserInputPrestartRecoveryStore(
      { database: this.database },
      (threadId, deliveryId) => this.userInputContinuation.readBindingWithinTransaction(threadId, deliveryId),
      (runId) => this.runSessions.getRun(runId),
      (input, binding) => prepareUserInputWorkflowStepAdmissionRecovery({ database: this.database }, this, this.workflowStepAdmissions,
        this.userInputPreparation.seedWithinTransaction(input.claim.threadId, input.claim.deliveryId), input, binding),
    );
    this.runEvents = new SqliteRunEventStore(
      { database: this.database },
      {
        getRun: (runId) => this.getRun(runId),
        rebuildLingThreadMetadata: (threadId, now) => this.tryRebuildLingThreadMetadata(threadId, now),
      },
    );
    this.hostCommandJournal = new SqliteHostCommandJournalStore({ database: this.database }, id => this.getRun(id));
    this.hostOperationJournal = new SqliteHostOperationJournalStore({ database: this.database });
    this.hostAttemptCompletions = new SqliteHostAttemptCompletionStore({ database: this.database }, this);
    this.delegationCompletionEvidence = new SqliteDelegationCompletionEvidenceStore({ database: this.database }, this);
    this.hostMediaOperations = new SqliteHostMediaOperationStore({ database: this.database }, this.hostOperationJournal);
    this.hostOfficeLocal = new SqliteHostOfficeLocalStore({ database: this.database }, this.hostOperationJournal);
    this.hostOfficeLocalDirectoryV2 = new SqliteHostOfficeLocalDirectoryV2Store({ database: this.database }, this.hostOperationJournal, originalOfficeHostBridge, this);
    this.runInterventions = new SqliteRunInterventionStore(
      { database: this.database },
      {
        getRun: (runId) => this.getRun(runId),
        getConversationItem: (itemId) => this.getConversationItem(itemId),
        getLingThread: (threadId) => this.getLingThread(threadId),
        getConversationAttachment: (attachmentId) => this.getConversationAttachment(attachmentId),
        assertAttachmentInChannel: (channelId, attachmentId) => this.assertAttachmentInChannel(channelId, attachmentId),
        assertLinkPreviewInChannel: (channelId, linkPreviewId) => this.assertLinkPreviewInChannel(channelId, linkPreviewId),
      },
    );
    this.runtimeRecovery = new SqliteRuntimeRecoveryCoordinator({
      workflowStepStartReadStore: this,
      settleChannelWorkflowStepStartFailure: (input) => this.settleChannelWorkflowStepStartFailure(input),
      expireResourceLeases: (now) => this.expireResourceLeases(now),
      listRecoverableRunIds: () => this.runSessions.listRecoverableRunIds(),
      hasTerminalRunEvent: (runId) => this.runEvents.hasTerminalEvent(runId),
      appendRunEvent: (runId, type, data) => this.appendEvent(runId, type, data),
      markRunFailed: (runId, endedAt, errorMessage) => this.markRunFailed(runId, endedAt, errorMessage),
      getRun: (runId) => this.getRun(runId),
      getWorkUnit: (workUnitId) => this.getWorkUnit(workUnitId),
      getWorkUnitAttempt: (attemptId) => this.getWorkUnitAttempt(attemptId),
      hasPendingRunTerminalIntent: (source) => this.hasPendingRunTerminalIntent(source),
      hasPendingRunSuspension: (source) => this.hasPendingRunSuspension(source),
      hasRuntimeRunQueueCustody: (runId) => this.hasRuntimeRunQueueCustody(runId),
      getUserInputContinuationBinding: (threadId, deliveryId) =>
        this.getUserInputContinuationBinding(threadId, deliveryId),
      getUserInputContinuationReceipt: (threadId, deliveryId) =>
        this.getUserInputContinuationReceipt(threadId, deliveryId),
      findWorkUnitAttemptTerminalAudit: (attempt) => this.runtimeWorkUnits.findWorkUnitAttemptTerminalAudit(attempt),
      getLingThread: (threadId) => this.getLingThread(threadId),
      updateLingThread: (threadId, input, now) => this.updateLingThread(threadId, input, now),
      listRecoverableChannelWorkflows: () => this.channelWorkflows.listRecoverableChannelWorkflows(),
      hasWorkflowIsolationRound: (workflowId) => Boolean(this.database.prepare(
        "SELECT 1 FROM workflow_integration_rounds WHERE workflow_id=? LIMIT 1").get(workflowId)),
      listChannelWorkflowSteps: (options) => this.listChannelWorkflowSteps(options),
      getApprovalRequest: (id) => this.getApprovalRequest(id),
      resolveChannelWorkflowStepPreApproval: (input) => this.resolveChannelWorkflowStepPreApproval(input),
      listApprovalRequests: (options) => this.listApprovalRequests(options),
      getApprovalCheckpointForApproval: (approvalId) => this.getApprovalCheckpointForApproval(approvalId),
      transitionChannelWorkflowStepStatus: (input) => this.transitionChannelWorkflowStepStatus(input),
      getChannelWorkflow: (workflowId) => this.getChannelWorkflow(workflowId),
      transitionChannelWorkflowStatus: (input) => this.transitionChannelWorkflowStatus(input),
    });
    this.userProfile = new SqliteUserProfileStore({ database: this.database });
    this.workspaceSettings = new SqliteWorkspaceSettingsStore({ database: this.database });
    this.memoryWiki = new SqliteMemoryWikiStore({ database: this.database });
    this.memoryDerivatives = new SqliteMemoryDerivativeStore({ database: this.database });
    this.learningReviews = new SqliteLearningReviewStore({ database: this.database });
    this.skillRegistry = new SqliteSkillRegistryStore({ database: this.database });
    this.skillRegression = new SqliteSkillRegressionStore({ database: this.database });
    this.skillCandidates = new SqliteSkillCandidateStore({ database: this.database });
    this.skillUsage = new SqliteSkillUsageStore({ database: this.database });
    this.procedureObservations = new SqliteProcedureObservationStore({ database: this.database });
    this.tasks = new SqliteTaskStore({ database: this.database });
    this.teammateDirect = new SqliteTeammateDirectStore(
      { database: this.database },
      { getAiTeammate: (id) => this.getAiTeammate(id) },
    );
    this.companions = new SqliteCompanionStore(
      { database: this.database },
      { getAiTeammate: (id) => this.getAiTeammate(id) },
    );
    this.teammateAssociations = new SqliteTeammateAssociationStore(
      { database: this.database },
      {
        getAiTeammate: (id) => this.getAiTeammate(id),
        getChannel: (id) => this.getChannel(id),
        hasTable: (tableName) => this.hasTable(tableName),
      },
    );
    this.aiTeammates = new SqliteTeammateCoreStore(
      { database: this.database },
      {
        ensureDefaultTeammateMemoryScopes: (teammateId, now) => this.ensureDefaultTeammateMemoryScopes(teammateId, now),
        ensureDefaultTeammateMemoryScopesForAll: (now) => this.ensureDefaultTeammateMemoryScopesForAll(now),
        getTeammatePrivateAttachment: (id) => this.getTeammatePrivateAttachment(id),
      },
    );
    this.teammateCleanup = new SqliteTeammateCleanupStore(
      { database: this.database },
      {
        getAiTeammate: (id) => this.getAiTeammate(id),
        assertWorkspaceSnapshotFence: () => this.assertWorkspaceSnapshotFence(this.paths.cwd),
        listHostCommandWriteBlockers: (cwd) => this.listHostCommandWriteBlockers(cwd),
      },
    );
    this.aiCouncils = new SqliteAiCouncilStore(
      { database: this.database },
      {
        getAiTeammate: (id) => this.getAiTeammate(id),
        getChannel: (id) => this.getChannel(id),
        hasTable: (tableName) => this.hasTable(tableName),
      },
    );
    this.teammateBootstrap = new SqliteTeammateBootstrapCoordinator(
      { database: this.database },
      {
        hasTable: (tableName) => this.hasTable(tableName),
        getAiTeammate: (id) => this.getAiTeammate(id),
        createAiTeammate: (input, now) => this.createAiTeammate(input, now),
        listTeammateSkillBindings: (teammateId) => this.listTeammateSkillBindings(teammateId),
        replaceTeammateSkillBindings: (teammateId, bindings, now) =>
          this.replaceTeammateSkillBindings(teammateId, bindings, now),
        ensureDefaultTeammateMemoryScopes: (teammateId, now) =>
          this.teammateAssociations.ensureDefaultTeammateMemoryScopes(teammateId, now),
        ensureDefaultTeammateMemoryScopesForAll: (now) =>
          this.teammateAssociations.ensureDefaultTeammateMemoryScopesForAll(now),
      },
    );
    this.memoryConsolidation = new SqliteMemoryConsolidationStore({ database: this.database });
    this.memoryObjects = new SqliteMemoryObjectStore({ database: this.database });
    this.memoryReviews = new SqliteMemoryReviewStore(
      { database: this.database },
      {
        getMemoryObject: (id) => this.getMemoryObject(id),
        listMemoryObjects: (options) => this.listMemoryObjects(options),
        updateMemoryObject: (id, input, now) => this.updateMemoryObject(id, input, now),
      },
    );
    this.memoryRetrieval = new SqliteMemoryRetrievalStore({ database: this.database });
    this.governanceNotifications = new SqliteGovernanceNotificationStore({ database: this.database });
    this.channelReferences = new SqliteChannelReferenceValidator({
      getChannel: (channelId) => this.getChannel(channelId),
      getConversationItem: (itemId) => this.getConversationItem(itemId),
      getChannelAttachment: (attachmentId) => this.getChannelAttachment(attachmentId),
      getChannelLinkPreview: (linkPreviewId) => this.getChannelLinkPreview(linkPreviewId),
      getTask: (taskId) => this.getTask(taskId),
      getRun: (runId) => this.getRun(runId),
      getWorkUnit: (workUnitId) => this.getWorkUnit(workUnitId),
      getWorkUnitAttempt: (attemptId) => this.getWorkUnitAttempt(attemptId),
      getChannelWorkflow: (workflowId) => this.getChannelWorkflow(workflowId),
      getChannelWorkflowStep: (workflowStepId) => this.getChannelWorkflowStep(workflowStepId),
      getChannelExecutionProposal: (proposalId) => this.getChannelExecutionProposal(proposalId),
      getChannelDecision: (decisionId) => this.getChannelDecision(decisionId),
      getChannelHandoff: (handoffId) => this.getChannelHandoff(handoffId),
      getWorkflowHandoffIntent: (intentId) => this.getWorkflowHandoffIntent(intentId),
      getWorkflowSelectorDecision: (decisionId) => this.getWorkflowSelectorDecision(decisionId),
      getChannelContextSummary: (contextSummaryId) => this.getChannelContextSummary(contextSummaryId),
      getAiTeammate: (teammateId) => this.getAiTeammate(teammateId),
      getApprovalRequest: (approvalId) => this.getApprovalRequest(approvalId),
    });
    this.channelRouteDecisions = new SqliteChannelRouteDecisionStore(
      { database: this.database },
      {
        hasChannel: (id) => Boolean(this.getChannel(id)),
        getConversationItem: (id) => this.getConversationItem(id),
      },
    );
    this.channelIntentDecisions = new SqliteChannelIntentDecisionStore(
      { database: this.database },
      {
        assertItemInChannel: (channelId, itemId) => this.assertItemInChannel(channelId, itemId),
        assertProposalInChannel: (channelId, proposalId) => this.assertProposalInChannel(channelId, proposalId),
        assertWorkflowInChannel: (channelId, workflowId) => this.assertWorkflowInChannel(channelId, workflowId),
        hasAiTeammate: (id) => Boolean(this.getAiTeammate(id)),
        getConversationItem: (id) => this.getConversationItem(id),
        getEffectiveTurnContextAssignment: (turnId) => this.getEffectiveTurnContextAssignment(turnId),
        getEffectiveConversationItem: (id) => this.getEffectiveConversationItem(id),
        listConversationItemsForSegment: (input) => this.listConversationItemsForSegment(input),
      },
    );
    this.channelProposals = new SqliteChannelProposalStore(
      { database: this.database },
      {
        hasChannel: (id) => Boolean(this.getChannel(id)),
        getConversationItem: (id) => this.getConversationItem(id),
      },
    );
    this.workSummary = new SqliteWorkSummaryStore({ database: this.database });
    this.codeAssessments = new SqliteCodeAssessmentStore({ database: this.database });
    this.codeAssessmentComments = new SqliteCodeAssessmentCommentsStore({ database: this.database }, this.codeAssessments);
    this.channelAssets = new SqliteChannelAssetStore(
      { database: this.database },
      {
        hasChannel: (id) => Boolean(this.getChannel(id)),
        getConversationItem: (id) => this.getConversationItem(id),
      },
    );
    this.conversationAssets = new SqliteConversationAssetStore(
      { database: this.database },
      {
        hasLingThread: (id) => Boolean(this.getLingThread(id)),
        hasLingTurn: (id) => Boolean(this.getLingTurn(id)),
      },
    );
    this.channelCollaborations = new SqliteChannelCollaborationStore(
      { database: this.database },
      {
        assertChannelExists: (channelId) => this.assertChannelExists(channelId),
        assertSourceRefsInChannel: (channelId, input) => this.assertSourceRefsInChannel(channelId, input),
        assertAttachmentInChannel: (channelId, attachmentId) => this.assertAttachmentInChannel(channelId, attachmentId),
        assertLinkPreviewInChannel: (channelId, linkPreviewId) => this.assertLinkPreviewInChannel(channelId, linkPreviewId),
      },
    );
    this.conversationContextSummaries = new SqliteConversationContextSummaryStore(
      { database: this.database },
      {
        assertChannelExists: (channelId) => this.assertChannelExists(channelId),
        assertItemInChannel: (channelId, itemId) => this.assertItemInChannel(channelId, itemId),
        assertTaskInChannel: (channelId, taskId) => this.assertTaskInChannel(channelId, taskId),
        getConversationItem: (itemId) => this.getConversationItem(itemId),
        getLingThread: (threadId) => this.getLingThread(threadId),
        resolveChannelRootThread: (channelId, now) => {
          const channel = this.getChannel(channelId);
          if (!channel) throw new Error(`Channel not found: ${channelId}`);
          return this.resolveOrCreateConversationThread({
            surfaceKind: "channel_root",
            channelId,
            title: `${channel.name} conversation`,
            objective: `Root conversation for ${channel.name}.`,
          }, now).thread;
        },
        assertDecisionInChannel: (channelId, decisionId) => {
          const decision = this.getChannelDecision(decisionId);
          if (!decision) throw new Error(`Channel decision not found: ${decisionId}`);
          if (decision.channelId !== channelId) throw new Error(`Decision does not belong to channel: ${decisionId}`);
        },
      },
    );
    this.channelProtocols = new SqliteChannelProtocolStore(
      { database: this.database },
      {
        assertChannelExists: (channelId) => this.assertChannelExists(channelId),
        assertChannelProtocolSourceRefsInChannel: (channelId, sourceRefs) => this.assertChannelProtocolSourceRefsInChannel(channelId, sourceRefs),
      },
    );
    this.channelPlaybooks = new SqliteChannelPlaybookStore(
      { database: this.database },
      { assertChannelExists: (channelId) => this.assertChannelExists(channelId) },
    );
    this.channelWorkflows = new SqliteChannelWorkflowStore(
      { database: this.database },
      {
        assertChannelExists: (channelId) => this.assertChannelExists(channelId),
        assertHandoffInChannel: (channelId, handoffId) => this.assertHandoffInChannel(channelId, handoffId),
        assertContextSummaryInChannel: (channelId, contextSummaryId) => this.assertContextSummaryInChannel(channelId, contextSummaryId),
        assertTaskInChannel: (channelId, taskId) => this.assertTaskInChannel(channelId, taskId),
        assertRunInChannel: (channelId, runId) => this.assertRunInChannel(channelId, runId),
        assertWorkflowCoordinationRefsInChannel: (channelId, refs) => this.assertWorkflowCoordinationRefsInChannel(channelId, refs),
        assertWorkflowSelectorTargetsInChannel: (channelId, input) => this.assertWorkflowSelectorTargetsInChannel(channelId, input),
        assertWorkflowPacketSourceRefsInChannel: (channelId, sourceRefs) => this.assertWorkflowPacketSourceRefsInChannel(channelId, sourceRefs),
        findStateTransitionByIdempotency: (entityType, entityId, idempotencyKey) =>
          this.findStateTransitionByIdempotency(entityType, entityId, idempotencyKey),
        recordStateTransitionEvent: (input) => this.recordStateTransitionEvent(input),
        releaseResourceLeasesForWorkflowStep: (workflowStepId, releasedAt) =>
          this.releaseResourceLeasesForOwner("workflow_step", workflowStepId, releasedAt),
        releaseResourceLease: (id, ownerType, ownerId, now) => this.releaseResourceLease(id, ownerType, ownerId, now),
        workflowStepStartReadStore: this,
        getDelegationCompletionEvidence: (input) => this.getDelegationCompletionEvidence(input),
        getChannelIntentDecision: (id) => this.getChannelIntentDecision(id),
        getRun: (id) => this.getRun(id),
        listEvents: (runId, options) => this.listEvents(runId, options),
        countEvents: (runId) => this.countEvents(runId),
        listApprovalRequests: (options) => this.listApprovalRequests(options),
        getArtifact: (id) => this.getArtifact(id),
        listArtifacts: (runId) => this.listArtifacts(runId),
      },
    );
    this.workflowStepAdmissions = new SqliteWorkflowStepAdmissionStore({ database: this.database }, this, this.runtimeSemaphores,
      (taskId, runId) => hasUserInputWorkflowTaskRunLineage({ database: this.database }, this,
        (threadId, deliveryId) => this.userInputContinuation.readBindingWithinTransaction(threadId, deliveryId),
        (threadId, deliveryId) => this.userInputPreparation.seedWithinTransaction(threadId, deliveryId), taskId, runId));
    this.channelWorkflowStarts = new SqliteChannelWorkflowStartStore({ database: this.database }, this,
      this.workflowStepAdmissions, runtimeHostCapacity ? hostCapacityJournal : undefined);
    registerSqliteWorkflowIsolationStore(this, { database: this.database }, this, this.paths.cwd);
    registerSqliteWorkflowIntegrationCoordinatorStore(this, { database: this.database }, this, this.paths.cwd);
    registerSqliteWorkflowConflictRecoveryStore(this, { database: this.database });
    registerSqliteNodeRerunStore(this, { database: this.database });
    registerSqliteGoalSupervisionStore(this, { database: this.database });
    registerSqliteWorkflowUserCreationStore(this, { database: this.database }, {
      resolveThread: (input, now) => this.conversationThreadTopology.resolveOrCreateWithinTransaction(input, now),
      appendInput: (input, now) => this.conversationTurnIngest.appendUserTurnWithinTransaction(input, now),
    });
    registerSqliteWorkflowWorktreeCleanupStore(this, { database: this.database }, this,
      createSqliteWorkflowIsolationStore(this), createSqliteWorkflowIntegrationCoordinatorStore(this));
    registerSqliteWorkflowTemplateRegistryStore(this, { database: this.database });
    this.channelWorkflowPreApprovals = new SqliteChannelWorkflowPreApprovalStore({ database: this.database }, this);
    this.terminalReportPublication = new SqliteTerminalReportPublicationStore(
      { database: this.database },
      {
        cwd: this.paths.cwd,
        getTerminalReport: (id) => this.getTerminalReport(id),
        commitTerminalReport: (input) => this.commitTerminalReport(input),
        normalReadStore: this,
        getChannelWorkflow: (id) => this.getChannelWorkflow(id),
        listChannelWorkflowSteps: (workflowId) => this.listChannelWorkflowSteps({ workflowId, complete: true }),
        completionReadStore: this,
        getLingTurn: (id) => this.getLingTurn(id),
        getConversationItem: (id) => this.getConversationItem(id),
        getConversationItemByIdempotencyKey: (threadId, idempotencyKey) =>
          this.getConversationItemByIdempotencyKey(threadId, idempotencyKey),
        appendConversationItemWithinTransaction: (input, now) =>
          this.conversationItems.appendConversationItemWithinTransaction(input, now),
        findStateTransitionByIdempotency: (entityType, entityId, idempotencyKey) =>
          this.findStateTransitionByIdempotency(entityType, entityId, idempotencyKey),
        recordStateTransitionEvent: (input) => this.recordStateTransitionEvent(input),
        getControlPlaneEventByIdempotency: (workspaceId, idempotencyKey) =>
          this.getControlPlaneEventByIdempotency(workspaceId, idempotencyKey),
        appendControlPlaneEventWithinTransaction: (input, now) =>
          this.controlPlane.appendControlPlaneEventWithinTransaction(input, now),
      },
    );
    this.channelCore = new SqliteChannelCoreStore(
      { database: this.database },
      { ensureLingAgentChannelMemberships: (now, channelId) => this.ensureLingAgentChannelMemberships(now, channelId) },
    );
    this.channelSessions = new SqliteChannelSessionStore(this.database, {
      createChannel: (input, now) => this.channelCore.createChannel(input, now),
      getBranch: (id) => this.channelCore.getChannelBranch(id),
      updateBranch: (id, input, now) => this.channelCore.updateChannelBranch(id, input, now),
      deleteBranch: (id) => this.channelCore.deleteChannelBranch(id),
      getChannel: (id) => this.channelCore.getChannel(id),
      createLingThread: (input, now) => this.lingThreads.createLingThread(input, now),
      getLingThread: (id) => this.lingThreads.getLingThread(id),
      updateLingThread: (id, input, now) => this.lingThreads.updateLingThread(id, input, now),
      createChannelBranch: (input, now) => this.channelCore.createChannelBranch(input, now),
      resolveOrCreateConversationThreadWithinTransaction: (input, now) =>
        this.conversationThreadTopology.resolveOrCreateWithinTransaction(input, now),
    });
    this.channelTeamEvidence = new SqliteChannelTeamEvidenceStore(
      { database: this.database },
      { assertChannelExists: (channelId) => this.assertChannelExists(channelId) },
    );
    this.channelTeamLifecycle = new SqliteChannelTeamLifecycleStore({ database: this.database });
    this.channelTeamPatterns = new SqliteChannelTeamPatternStore(
      { database: this.database },
      { assertChannelExists: (channelId) => this.assertChannelExists(channelId) },
    );
    this.channelTeamSnapshots = new SqliteChannelTeamSnapshotStore(
      { database: this.database },
      { assertChannelExists: (channelId) => this.assertChannelExists(channelId) },
    );
    this.externalWork = new SqliteExternalWorkStore(
      { database: this.database },
      { assertChannelExists: (channelId) => this.assertChannelExists(channelId) },
    );
    this.externalWorkActions = new SqliteExternalWorkActionStore(
      { database: this.database },
      {
        assertChannelExists: (channelId) => this.assertChannelExists(channelId),
        getExternalWorkRecord: (id) => this.getExternalWorkRecord(id),
        denyPendingApproval: (id, reason, now) => this.denyApprovalRequest(id, { reason, resolvedBy: "local-user" }, now),
      },
    );
    this.externalWorkCiTriage = new SqliteExternalWorkCiTriageStore(
      { database: this.database },
      {
        assertChannelExists: (channelId) => this.assertChannelExists(channelId),
        getExternalWorkRecord: (id) => this.getExternalWorkRecord(id),
      },
    );
    this.externalWorkScheduler = new SqliteExternalWorkSchedulerStore(
      { database: this.database },
      {
        assertChannelExists: (channelId) => this.assertChannelExists(channelId),
        hasExternalWorkRecord: (id) => Boolean(this.getExternalWorkRecord(id)),
      },
    );
    this.externalWorkWorkflows = new SqliteExternalWorkWorkflowCoordinator({
      assertChannelExists: (channelId) => this.assertChannelExists(channelId),
      getChannel: (channelId) => this.getChannel(channelId),
      getExternalWorkRecordByIdempotency: (sourceKind, idempotencyKey) =>
        this.getExternalWorkRecordByIdempotency(sourceKind, idempotencyKey),
      createExternalWorkRecord: (record) => this.externalWork.createExternalWorkRecord(record),
      getChannelWorkflow: (workflowId) => this.getChannelWorkflow(workflowId),
      createChannelWorkflow: (input, now) => this.createChannelWorkflow(input, now),
      getChannelWorkflowStep: (workflowStepId) => this.getChannelWorkflowStep(workflowStepId),
      createChannelWorkflowStep: (input, now) => this.createChannelWorkflowStep(input, now),
    });
    this.workItems = new SqliteWorkItemStore(
      { database: this.database },
      {
        assertChannelExists: (channelId) => this.assertChannelExists(channelId),
        hasAiTeammate: (id) => Boolean(this.getAiTeammate(id)),
        getProposedPlanArtifact: (id) => this.getProposedPlanArtifact(id),
        getChannelWorkflow: (id) => this.getChannelWorkflow(id),
        getChannelWorkflowStep: (id) => this.getChannelWorkflowStep(id),
        listChannelWorkflowSteps: (options) => this.listChannelWorkflowSteps(options),
        getLingThreadGoal: (id) => this.getLingThreadGoal(id),
        getWorkItemEvidence: (id) => this.getWorkItemEvidence(id),
        listWorkItemEvidence: (options) => this.listWorkItemEvidence(options),
        getTask: (id) => this.getTask(id),
        getAutomationRun: (id) => this.getAutomationRun(id),
        getRun: (id) => this.getRun(id),
        getArtifact: (id) => this.getArtifact(id),
        getProviderConfigurationSnapshot: (id) => this.getProviderConfigurationSnapshot(id),
      },
    );
    this.workItemEvidence = new SqliteWorkItemEvidenceStore({ database: this.database });
    this.appServerState = new SqliteAppServerStateStore({ database: this.database }, this.controlPlane);
    this.nativeIntake = new SqliteNativeWorkIntakeStore({ database: this.database }, this.appServerState,
      this.workItems, this.controlPlane, this.tasks, this.automations);
    this.scheduledCoordination = new SqliteScheduledCoordinationStore({ database: this.database }, this.appServerState,
      this.automations, this.workItemEvidence, this.controlPlane, this);
    this.approvalResumes = new SqliteApprovalResumeStore(
      { database: this.database },
      {
        getApprovalRequest: (id) => this.getApprovalRequest(id),
        getApprovalCheckpoint: (id) => this.getApprovalCheckpoint(id),
        updateApprovalCheckpointStatus: (id, input, now) => this.updateApprovalCheckpointStatus(id, input, now),
        getRun: (id) => this.getRun(id),
        transitionRunStatus: (input) => this.transitionRunStatus(input),
        getWorkUnit: (id) => this.getWorkUnit(id),
        transitionWorkUnitStatus: (input) => this.transitionWorkUnitStatus(input),
        getWorkUnitAttempt: (id) => this.getWorkUnitAttempt(id),
        createWorkUnitAttempt: (input) => this.createWorkUnitAttempt(input),
        createWorkUnitAttemptWithinTransaction: (input) => this.createWorkUnitAttemptWithinTransaction(input),
        prepareContinuationAndAttemptWithinTransaction: (input) =>
          this.harnessCommits.prepareContinuationAndAttemptWithinTransaction(input),
        failRunnerContinuationPreparationWithinTransaction: (input) =>
          this.runnerContinuations.failPreparationWithinTransaction(input),
        finishRunnerContinuationWithinTransaction: (input) =>
          this.runnerContinuations.finishRunnerContinuationWithinTransaction(input),
        updateWorkUnitAttemptStatus: (input) => this.updateWorkUnitAttemptStatus(input),
        releaseRuntimeSemaphoreSlotsForAttempt: (fence, releasedAt, releaseReason) =>
          this.releaseRuntimeSemaphoreSlotsForAttempt(fence, releasedAt, releaseReason),
        appendRuntimeEvent: (input) => this.appendRuntimeEvent(input),
        appendTerminalRuntimeAudit: (input) => this.appendTerminalRuntimeAudit(input),
        appendControlPlaneEventWithinTransaction: (input, now) =>
          this.controlPlane.appendControlPlaneEventWithinTransaction(input, now),
        getTask: (id) => this.getTask(id),
        transitionTaskStatus: (input) => this.transitionTaskStatus(input),
        releaseResourceLeasesForAttempt: (fence, releasedAt, releaseReason) =>
          this.releaseResourceLeasesForAttempt(fence, releasedAt, releaseReason),
        getDefaultControlPlaneScope: () => ({ workspaceId: DEFAULT_WORKSPACE_ID, cwd: this.paths.cwd }),
      },
      runtimeHostCapacity ? hostCapacityJournal : undefined,
    );
    try {
      withSqliteRunStoreMigrationLock(this.paths.rootDir, () => {
        configureSqliteRunStoreDatabase(this.database);
        applySqliteRunStoreMigrations({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
          hasTable: (tableName) => this.hasTable(tableName),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        if (!options.deferContinuityV2MigrationForTest) {
          applyWorkspacePermissionMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            hasTable: (tableName) => this.hasTable(tableName),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
        }
        applyRunnerIdMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          hasTable: (tableName) => this.hasTable(tableName),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyApprovalResumeBasisMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        if (!options.deferContinuityV2MigrationForTest) {
          this.applyContinuityV2AuthorityCutover();
          applyConversationAcceptedInputMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
            hasTable: (tableName) => this.hasTable(tableName),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyConversationEmptyForkMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
            hasTable: (tableName) => this.hasTable(tableName),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyChannelIntentV2Migration({
            database: this.database,
            appliedAt: new Date().toISOString(),
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyChannelIntentExecutionPlanMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyChannelParticipantManifestMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyChannelDelegatedStepRequirementMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyChannelEvidencePublicationMigration({
            database: this.database,
            artifactsDir: this.paths.artifactsDir,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          // Legacy manifest repair may rebuild channel_intent_decisions. Create
          // its dependent ledger only after those parent-table repairs finish.
          applyChannelPendingOperationMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyChannelPendingAuthorityMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyWorkSummaryMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyControlPlaneReplayStateMigration({
            database: this.database,
            now: new Date().toISOString(),
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
        }
        if (!options.deferContinuityV2ReleaseMigrationsForTest) {
          // These columns must be added after the Continuity v2 cutover because that
          // migration may rebuild channel_workflow_steps from the legacy schema.
          applyChannelParticipantAuthorityMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyChannelProposalBlockerMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
        }
        if (!options.deferContinuityV2ReleaseMigrationsForTest) {
          // Runtime fencing precedes the structured user-input domain migration.
          // It must run after the base runtime tables and after the Continuity/approval
          // migrations so every existing Attempt projection can be backfilled atomically.
          applyRuntimeAttemptFenceMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyRunnerContinuationMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyRunCompactionCheckpointMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyRunProgressCheckpointMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyHarnessToolExecutionMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyRunEvaluationMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          if (!options.deferContinuityV2MigrationForTest) {
            applyUserInputMigration({
              database: this.database,
              hasMigration: (version) => this.hasMigration(version),
              hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
              hasTable: (tableName) => this.hasTable(tableName),
              recordMigration: (version, name) => this.recordMigration(version, name),
            });
            applyUserInputWaitMigration({
              database: this.database,
              hasMigration: (version) => this.hasMigration(version),
              hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
              hasTable: (tableName) => this.hasTable(tableName),
              recordMigration: (version, name) => this.recordMigration(version, name),
            });
            applyUserInputDeliveryMigration({
              database: this.database,
              hasMigration: (version) => this.hasMigration(version),
              hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
              hasTable: (tableName) => this.hasTable(tableName),
              recordMigration: (version, name) => this.recordMigration(version, name),
            });
          }
          // Delegation owns the next free version (154), not the historical 138
          // reservation already used by channel-proposal CAS. No child is backfilled.
          applyDelegationMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyMcpMetadataMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyProviderCheckMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyAvailabilityIncidentProvenanceMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyRunEvaluationTaskMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyRunEvaluationQaMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyRunEvaluationHumanMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyMediaWorkflowCheckMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          for (const applyMigration of [
            applyNativeExecutionMigration,
            applyNativeAcpCorrelationMigration,
            applyNativeHostEffectMigration,
            applyNativeHostReplyMigration,
            applyNativeHostTerminalMigration,
            applyNativeOpenClawSessionMigration,
            applyNativeAttemptCompletionMigration,
            applyDelegationBudgetMigration,
            applyHarnessReliabilityMigration,
            applyDelegationInstructionMigration,
            applyHarnessRetentionIndexMigration,
            applyHarnessRecoveryIndexMigration,
            applyRunSuspensionMigration,
            applyRunSuspensionStopMigration,
            applyRunSuspensionActivationMigration,
            applyRunSuspensionStartMigration,
            applyRunSuspensionDelegatedMigration,
            applyRunFinalSettlementMigration,
            applyRunTerminalIntentMigration,
          ]) {
            // Historical Continuity fixtures have no sealed artifact columns yet.
            // Normal startup installs retention after the authority cutover above.
            if (options.deferContinuityV2MigrationForTest
              && (applyMigration === applyHarnessReliabilityMigration || applyMigration === applyHarnessRetentionIndexMigration
                || applyMigration === applyHarnessRecoveryIndexMigration || applyMigration === applyRunTerminalIntentMigration
                || applyMigration === applyRunSuspensionMigration || applyMigration === applyRunSuspensionStopMigration
                || applyMigration === applyRunSuspensionActivationMigration || applyMigration === applyRunSuspensionStartMigration
                || applyMigration === applyRunSuspensionDelegatedMigration || applyMigration === applyRunFinalSettlementMigration)) continue;
            applyMigration({
              database: this.database,
              hasMigration: (version) => this.hasMigration(version),
              hasTable: (tableName) => this.hasTable(tableName),
              hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
              recordMigration: (version, name) => this.recordMigration(version, name),
            });
          }
        }
        if (!options.deferContinuityV2MigrationForTest && !options.deferContinuityV2ReleaseMigrationsForTest) {
          applyChannelSessionMigration({
            database: this.database,
            backupPath: `${this.paths.databasePath}.pre-channel-sessions-v${CHANNEL_SESSION_MIGRATION_VERSION}.backup`,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
        }
        applyWorkflowStepAdmissionMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyWorkflowIsolationMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyWorkflowIsolationResultsMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyWorkflowIntegrationCoordinatorMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyWorkflowMergeApprovalMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyWorkflowMergeApplyMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyWorkflowWorktreeCleanupMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyWorkflowParallelParentMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyWorkflowIsolationSelectionMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyWorkflowTemplateRegistryMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyWorkflowConflictRecoveryMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyRuntimeConcurrencyPolicyMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyRuntimeConcurrencyPolicyActivationMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyRuntimeDelegationCapacityAdmissionMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyRuntimeRunQueueMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyRuntimeHostCapacityMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyRuntimeDelegationSpawnAdmissionMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyRuntimeHostCapacityContinuationMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyAutomationEventMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyAgentCompletionMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyConversationContextViewLineageMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyNodeRerunIntentMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyNodeRerunApprovalMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyNodeRerunTargetMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyRuntimeHostCapacityNodeRerunMigration({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        if (!options.deferContinuityV2MigrationForTest) {
          applyCodeAssessmentMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
          applyCodeAssessmentCommentsMigration({
            database: this.database,
            hasMigration: (version) => this.hasMigration(version),
            recordMigration: (version, name) => this.recordMigration(version, name),
          });
        }
        applyAppServerMigrations({
          database: this.database,
          hasMigration: (version) => this.hasMigration(version),
          hasColumn: (tableName, columnName) => this.hasColumn(tableName, columnName),
          hasTable: (tableName) => this.hasTable(tableName),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
        applyConversationVisualizationMigration({
          database: this.database,
          hasMigration: version => this.hasMigration(version),
          recordMigration: (version, name) => this.recordMigration(version, name),
        });
      });
    } catch (error) {
      this.database.close();
      throw error;
    }
    this.ensureDefaultWorkspace();
    this.approvalPolicies.ensureDefaultApprovalPolicy();
    this.ensureDefaultAiTeammates();

    if (!existed) {
      this.database.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    }
    if (delegationHost) {
      const writer = new SqliteDelegationWriteStore({ database: this.database }, {
      ...delegationHost.readers,
      getRun: (id) => this.getRun(id),
      getWorkItemProviderAdmissionBlocker: (runId, tokens, now) =>
        this.workItems.getWorkflowProviderAdmissionBlocker(runId, tokens, now, this.appServerState),
      getWorkUnit: (id) => this.getWorkUnit(id),
      createRunWithinTransaction: (input) => this.runSessions.createRunWithinTransaction(input),
      createWorkUnitWithinTransaction: (input) => this.runtimeWorkUnits.createWorkUnit(input),
      linkWorkUnitRunWithinTransaction: (id, runId, now) => this.runtimeWorkUnits.updateLinkedRunId(id, runId, now),
      createArtifactWithinTransaction: (input) => this.artifacts.createArtifactWithinTransaction(input),
      getArtifact: (id) => this.getArtifact(id),
      });
      const delegatedSuspensionScope = Object.freeze({});
      let delegatedSuspensions: SqliteRunSuspensionDelegatedStore;
      const lifecycle = new SqliteDelegationLifecycleStore({ database: this.database }, {
        getRun: (id) => this.getRun(id), getWorkUnit: (id) => this.getWorkUnit(id),
        getWorkUnitAttempt: (id) => this.getWorkUnitAttempt(id),
        getDelegationStep: (id) => this.getDelegationStep(id),
        getDelegationBudgetReservation: (id) => writer.getDelegationBudgetReservation(id),
        transitionRunStatus: (input) => this.transitionRunStatus(input),
        transitionWorkUnitStatus: (input) => this.transitionWorkUnitStatus(input),
        updateWorkUnitAttemptStatus: (input) => this.updateWorkUnitAttemptStatus(input),
        appendRuntimeEvent: (input) => this.appendRuntimeEvent(input),
        createWorkUnitAttemptWithinTransaction: (input) => this.runtimeWorkUnits.createWorkUnitAttemptWithinTransaction(input),
        getHostAttemptCompletion: (source) => this.getHostAttemptCompletion(source),
        appendTerminalRuntimeAudit: (input) => this.appendTerminalRuntimeAudit(input),
        releaseResourceLeasesForAttempt: (...args) => this.releaseResourceLeasesForAttempt(...args),
        releaseRuntimeSemaphoreSlotsForAttempt: (...args) => this.releaseRuntimeSemaphoreSlotsForAttempt(...args),
        bindDelegationSourceWithinTransaction: input => hostCapacityJournal(this.getWorkUnit(input.source.workUnitId)?.workspaceId ?? DEFAULT_WORKSPACE_ID)
          .bindDelegationSourceWithinTransaction(input),
        consumeDelegationDispatchGateWithinTransaction: input => hostCapacityJournal(this.getWorkUnit(input.source.workUnitId)?.workspaceId ?? DEFAULT_WORKSPACE_ID)
          .consumeDispatchGateWithinTransaction(input),
        createArtifactWithinTransaction: (input) => this.artifacts.createArtifactWithinTransaction(input),
        getArtifact: (id) => this.getArtifact(id),
        assertDispatchAuthorityWithinTransaction: (input) => writer.assertDelegatedChildDispatchAuthorityWithinTransaction(input),
        readRunnerStartObservation: delegationHost.readers.readRunnerStartObservation,
        readExecutionPreparation: delegationHost.readers.readExecutionPreparation,
        commitSuspensionStartWithinTransaction: input => delegatedSuspensions.commitStartWithinTransaction(input),
      }, delegatedSuspensionScope);
      const terminalIntents = new SqliteRunTerminalIntentStore({ database: this.database }, {
        getRun: id => this.getRun(id), getWorkUnit: id => this.getWorkUnit(id), getWorkUnitAttempt: id => this.getWorkUnitAttempt(id),
        getHostAttemptCompletion: source => this.getHostAttemptCompletion(source),
        getDelegationCompletionEvidence: input => this.getDelegationCompletionEvidence(input),
        transitionRunExecutionStatus: input => this.transitionRunExecutionStatus(input),
        transitionWorkUnitStatus: input => this.transitionWorkUnitStatus(input), updateWorkUnitAttemptStatus: input => this.updateWorkUnitAttemptStatus(input),
        appendTerminalRuntimeAudit: input => this.appendTerminalRuntimeAudit(input), getTask: id => this.getTask(id),
        transitionTaskStatus: input => this.transitionTaskStatus(input), appendEvent: (...args) => this.appendEvent(...args),
        getArtifact: id => this.getArtifact(id), createArtifactWithinTransaction: input => this.artifacts.createArtifactWithinTransaction(input),
        appendControlPlaneEventWithinTransaction: (input, now) => this.controlPlane.appendControlPlaneEventWithinTransaction(input, now),
        getControlPlaneEventByIdempotency: (...args) => this.getControlPlaneEventByIdempotency(...args),
        releaseResourceLeasesForAttempt: (...args) => this.releaseResourceLeasesForAttempt(...args),
        releaseRuntimeSemaphoreSlotsForAttempt: (...args) => this.releaseRuntimeSemaphoreSlotsForAttempt(...args),
        sealDelegatedTerminalWithinTransaction: input => {
          const rows = this.database.prepare("SELECT id FROM delegation_budget_reservations WHERE child_run_id=? LIMIT 2").all(input.runId);
          if (rows.length !== 1) throw new Error("run_terminal_intent_delegation_lineage_invalid");
          const reservationId = String(rows[0]!.id);
          writer.settleDelegatedChildWithinTransaction({ reservationId, receipt: input.receipt, now: input.now });
          lifecycle.commitDelegatedChildTerminalWithinTransaction({ reservationId, sourceFence: input.sourceFence, now: input.now });
        },
      });
      const finalSettlements = new SqliteRunFinalSettlementStore({ database: this.database }, {
        getRun: id => this.getRun(id), getWorkUnit: id => this.getWorkUnit(id), getWorkUnitAttempt: id => this.getWorkUnitAttempt(id),
        getApprovalPolicy: () => this.getApprovalPolicy(), getLingThread: id => this.getLingThread(id), getChannel: id => this.getChannel(id),
        getProviderPreset: id => this.getProviderPreset(id), getAiTeammate: id => this.getAiTeammate(id),
        listTeammateSkillBindings: id => this.listTeammateSkillBindings(id), getSkillRegistryEntry: id => this.getSkillRegistryEntry(id),
        getLatestWorkspaceProvenanceWatermark: id => this.getLatestWorkspaceProvenanceWatermark(id),
        listEvents: (...args) => this.listEvents(...args), listHarnessToolExecutions: id => this.listHarnessToolExecutions(id),
        listHostCommandWriteBlockers: cwd => this.listHostCommandWriteBlockers(cwd), listApprovalRequests: options => this.listApprovalRequests(options),
        createArtifactWithinTransaction: input => this.artifacts.createArtifactWithinTransaction(input),
        readFinalSettlementObservation: delegationHost.readers.readFinalSettlementObservation,
      });
      const suspensions = new SqliteRunSuspensionStore({ database: this.database }, {
        getRun: id => this.getRun(id), getWorkUnit: id => this.getWorkUnit(id), getWorkUnitAttempt: id => this.getWorkUnitAttempt(id),
        getApprovalPolicy: () => this.getApprovalPolicy(), getLingThread: id => this.getLingThread(id), getChannel: id => this.getChannel(id),
        getProviderPreset: id => this.getProviderPreset(id), getAiTeammate: id => this.getAiTeammate(id),
        listTeammateSkillBindings: id => this.listTeammateSkillBindings(id), getSkillRegistryEntry: id => this.getSkillRegistryEntry(id),
        getLatestWorkspaceProvenanceWatermark: id => this.getLatestWorkspaceProvenanceWatermark(id),
        getArtifact: id => this.getArtifact(id), createArtifactWithinTransaction: input => this.artifacts.createArtifactWithinTransaction(input),
        readRunProgressCheckpointForRecovery: input => this.readRunProgressCheckpointForRecovery(input),
        listEvents: (...args) => this.listEvents(...args), listHarnessToolExecutions: id => this.listHarnessToolExecutions(id),
        listHostCommandWriteBlockers: cwd => this.listHostCommandWriteBlockers(cwd), listApprovalRequests: options => this.listApprovalRequests(options),
        getChannelWorkflowStep: id => this.getChannelWorkflowStep(id), getChannelWorkflow: id => this.getChannelWorkflow(id),
      });
      const suspensionStops = new SqliteRunSuspensionStopStore({ database: this.database }, {
        getRun: id => this.getRun(id), getWorkUnit: id => this.getWorkUnit(id), getWorkUnitAttempt: id => this.getWorkUnitAttempt(id),
        getApprovalPolicy: () => this.getApprovalPolicy(), getLingThread: id => this.getLingThread(id), getChannel: id => this.getChannel(id),
        getProviderPreset: id => this.getProviderPreset(id), getAiTeammate: id => this.getAiTeammate(id),
        listTeammateSkillBindings: id => this.listTeammateSkillBindings(id), getSkillRegistryEntry: id => this.getSkillRegistryEntry(id),
        getLatestWorkspaceProvenanceWatermark: id => this.getLatestWorkspaceProvenanceWatermark(id),
        createArtifactWithinTransaction: input => this.artifacts.createArtifactWithinTransaction(input),
        getRunSuspension: id => suspensions.getRunSuspension(id),
        readRunProgressCheckpointForRecovery: input => this.readRunProgressCheckpointForRecovery(input),
        listEvents: (...args) => this.listEvents(...args), listHarnessToolExecutions: id => this.listHarnessToolExecutions(id),
        listHostCommandWriteBlockers: cwd => this.listHostCommandWriteBlockers(cwd), listApprovalRequests: options => this.listApprovalRequests(options),
        getChannelWorkflowStep: id => this.getChannelWorkflowStep(id), getChannelWorkflow: id => this.getChannelWorkflow(id),
        getHostAttemptCompletion: source => this.getHostAttemptCompletion(source), getDelegationCompletionEvidence: input => this.getDelegationCompletionEvidence(input),
        transitionWorkUnitStatus: input => this.transitionWorkUnitStatus(input), updateWorkUnitAttemptStatus: input => this.updateWorkUnitAttemptStatus(input),
        appendTerminalRuntimeAudit: input => this.appendTerminalRuntimeAudit(input), findWorkUnitAttemptTerminalAudit: attempt => this.runtimeWorkUnits.findWorkUnitAttemptTerminalAudit(attempt),
        releaseResourceLeasesForAttempt: (...args) => this.releaseResourceLeasesForAttempt(...args),
        releaseRuntimeSemaphoreSlotsForAttempt: (...args) => this.releaseRuntimeSemaphoreSlotsForAttempt(...args),
        requestDelegatedChildInterruptWithinTransaction: input => lifecycle.requestDelegatedChildInterruptWithinTransaction(input),
        commitDelegatedChildInterruptedWithinTransaction: (...args) => lifecycle.commitDelegatedChildInterruptedWithinTransaction(...args),
      });
      const suspensionActivations = new SqliteRunSuspensionActivationStore({ database: this.database }, {
        getRun: id => this.getRun(id), getWorkUnit: id => this.getWorkUnit(id), getWorkUnitAttempt: id => this.getWorkUnitAttempt(id),
        getArtifact: id => this.getArtifact(id), transitionWorkUnitStatus: input => this.transitionWorkUnitStatus(input),
        appendRuntimeEvent: input => this.appendRuntimeEvent(input),
        assertStoppedWithinTransaction: input => suspensionStops.assertStoppedWithinTransaction(input),
        getRunSuspension: id => suspensions.getRunSuspension(id),
        assertAuthorityWithinTransaction: input => writer.assertRootSuspensionAuthorityWithinTransaction(input,
          delegationHost.readers.readRootSuspensionRecoveryAuthority),
        prepareWithinTransaction: input => this.harnessCommits.prepareContinuationAndAttemptWithinTransaction(input, suspensionPreparationScope),
        claimWithinTransaction: input => this.runnerContinuations.claimRunnerContinuationWithinTransaction(input),
        createArtifactWithinTransaction: input => this.artifacts.createArtifactWithinTransaction(input),
        assertRootStartProofWithinTransaction: (...args) => suspensions.assertRootStartProofWithinTransaction(...args),
      });
      const suspensionStarts = new SqliteRunSuspensionStartStore({ database: this.database }, {
        getRun: id => this.getRun(id), getWorkUnit: id => this.getWorkUnit(id), getWorkUnitAttempt: id => this.getWorkUnitAttempt(id),
        getRunnerContinuation: id => this.getRunnerContinuation(id), getTask: id => this.getTask(id),
        transitionTaskStatus: input => this.transitionTaskStatus(input), transitionWorkUnitStatus: input => this.transitionWorkUnitStatus(input),
        appendRuntimeEvent: input => this.appendRuntimeEvent(input), readObservation: delegationHost.readers.readRootSuspensionStartObservation,
        assertActivationWithinTransaction: (...args) => suspensionActivations.assertRootStartWithinTransaction(...args),
        assertAuthorityWithinTransaction: input => writer.assertRootSuspensionAuthorityWithinTransaction(input,
          delegationHost.readers.readRootSuspensionStartAuthority),
        startWithinTransaction: input => this.runnerContinuations.startRunnerContinuationWithinTransaction(input, rootSuspensionStartScope),
        createArtifactWithinTransaction: input => this.artifacts.createArtifactWithinTransaction(input),
      });
      delegatedSuspensions = new SqliteRunSuspensionDelegatedStore({ database: this.database }, {
        getRun: id => this.getRun(id), getWorkUnit: id => this.getWorkUnit(id), getWorkUnitAttempt: id => this.getWorkUnitAttempt(id),
        appendRuntimeEvent: input => this.appendRuntimeEvent(input), getRunSuspension: id => suspensions.getRunSuspension(id),
        assertStoppedWithinTransaction: input => suspensionStops.assertStoppedWithinTransaction(input),
        readRuntimeWithinTransaction: id => lifecycle.readSuspendedChildWithinTransaction(id, delegatedSuspensionScope),
        getPreparation: id => lifecycle.getDelegatedChildPreparation(id),
        assertRecoveryAuthority: input => writer.assertDelegatedSuspensionAuthorityWithinTransaction(input, delegationHost.readers.readDelegatedSuspensionRecoveryAuthority),
        assertStartAuthority: input => writer.assertDelegatedSuspensionAuthorityWithinTransaction(input, delegationHost.readers.readCurrentAuthority),
        resumeWithinTransaction: (input, onTarget) => lifecycle.resumeDelegatedChildWithinTransaction(input, delegatedSuspensionScope, onTarget),
        assertStartProof: (...args) => suspensions.assertDelegatedStartProofWithinTransaction(...args),
        getReservation: id => writer.getDelegationBudgetReservation(id), createArtifactWithinTransaction: input => this.artifacts.createArtifactWithinTransaction(input),
      });
      delegationHost.install({
        getRootDelegationBudget: writer.getRootDelegationBudget.bind(writer),
        getDelegationBudgetReservation: writer.getDelegationBudgetReservation.bind(writer),
        getDelegationBudgetCharge: writer.getDelegationBudgetCharge.bind(writer),
        freezeRootDelegationBudget: writer.freezeRootDelegationBudget.bind(writer),
        prepareDelegatedChild: writer.prepareDelegatedChild.bind(writer),
        reserveModelInvocation: writer.reserveModelInvocation.bind(writer),
        settleModelInvocation: writer.settleModelInvocation.bind(writer),
        settleDelegatedChild: writer.settleDelegatedChild.bind(writer),
        claimDelegatedChild: lifecycle.claimDelegatedChild.bind(lifecycle),
        prepareDelegatedChildAdmission: lifecycle.prepareDelegatedChildAdmission.bind(lifecycle),
        commitDelegatedChildClaim: lifecycle.commitDelegatedChildClaim.bind(lifecycle),
        consumeDelegatedChildDispatchGate: lifecycle.consumeDelegatedChildDispatchGate.bind(lifecycle),
        commitDelegatedChildStart: lifecycle.commitDelegatedChildStart.bind(lifecycle),
        appendDelegationInstruction: lifecycle.appendDelegationInstruction.bind(lifecycle),
        classifyDelegatedChildRecovery: lifecycle.classifyDelegatedChildRecovery.bind(lifecycle),
        requestDelegatedChildInterrupt: lifecycle.requestDelegatedChildInterrupt.bind(lifecycle),
        commitDelegatedChildInterrupted: lifecycle.commitDelegatedChildInterrupted.bind(lifecycle),
        resumeDelegatedChild: lifecycle.resumeDelegatedChild.bind(lifecycle),
        commitDelegatedChildTerminal: lifecycle.commitDelegatedChildTerminal.bind(lifecycle),
        commitDelegatedChildPreparation: lifecycle.commitDelegatedChildPreparation.bind(lifecycle),
        getDelegatedChildPreparation: lifecycle.getDelegatedChildPreparation.bind(lifecycle),
        listDelegatedRecoveryCandidates: lifecycle.listDelegatedRecoveryCandidates.bind(lifecycle),
        prepareRunTerminalIntent: terminalIntents.prepareRunTerminalIntent.bind(terminalIntents),
        getRunTerminalIntent: terminalIntents.getRunTerminalIntent.bind(terminalIntents),
        listUnfinishedRunTerminalIntents: terminalIntents.listUnfinishedRunTerminalIntents.bind(terminalIntents),
        reconcileRunTerminalIntent: terminalIntents.reconcileRunTerminalIntent.bind(terminalIntents),
        acknowledgeRunTerminalIntent: terminalIntents.acknowledgeRunTerminalIntent.bind(terminalIntents),
        requestRunSuspension: suspensions.requestRunSuspension.bind(suspensions),
        sealRunSuspension: suspensions.sealRunSuspension.bind(suspensions),
        getRunSuspensionForAttempt: suspensions.getRunSuspensionForAttempt.bind(suspensions),
        getRunSuspension: suspensions.getRunSuspension.bind(suspensions),
        beginRunSuspensionStop: suspensionStops.beginRunSuspensionStop.bind(suspensionStops),
        commitRunSuspensionStopped: suspensionStops.commitRunSuspensionStopped.bind(suspensionStops),
        getRunSuspensionStop: suspensionStops.getRunSuspensionStop.bind(suspensionStops),
        readStoppedCompactionSuspensionRecovery: suspensionStops.readStoppedCompactionSuspensionRecovery.bind(suspensionStops),
        readStoppedFinalSettlementRecovery: suspensionStops.readStoppedFinalSettlementRecovery.bind(suspensionStops),
        commitRunFinalSettlement: finalSettlements.commitRunFinalSettlement.bind(finalSettlements),
        activateRootRunSuspension: suspensionActivations.activateRootRunSuspension.bind(suspensionActivations),
        getRootRunSuspensionActivation: suspensionActivations.getRootRunSuspensionActivation.bind(suspensionActivations),
        acknowledgeRootRunSuspensionStart: suspensionStarts.acknowledgeRootRunSuspensionStart.bind(suspensionStarts),
        getRootRunSuspensionStart: suspensionStarts.getRootRunSuspensionStart.bind(suspensionStarts),
        activateDelegatedRunSuspension: delegatedSuspensions.activateDelegatedRunSuspension.bind(delegatedSuspensions),
        getDelegatedRunSuspensionActivation: delegatedSuspensions.getDelegatedRunSuspensionActivation.bind(delegatedSuspensions),
        getDelegatedRunSuspensionStart: delegatedSuspensions.getDelegatedRunSuspensionStart.bind(delegatedSuspensions),
      });
    }
    runtimeHostCapacity?.install(hostCapacityJournal);
    } catch (error) {
      this.retireRuntimeHostCapacity?.();
      this.retireDelegationHost?.();
      if (openedDatabase?.isOpen) openedDatabase.close();
      throw error;
    }
  }

  createLingThread(input: CreateLingThreadInput, now: string): LingThread {
    return this.lingThreads.createLingThread(input, now);
  }

  resolveNativeExecutionGeneration(...args: Parameters<NativeExecutionStore["resolveNativeExecutionGeneration"]>) {
    return this.nativeExecutions.resolveNativeExecutionGeneration(...args);
  }

  reserveNativeExecution(...args: Parameters<NativeExecutionStore["reserveNativeExecution"]>) {
    return this.nativeExecutions.reserveNativeExecution(...args);
  }

  getNativeExecutionBinding(id: string) { return this.nativeExecutions.getNativeExecutionBinding(id); }
  getNativeSubmission(id: string) { return this.nativeExecutions.getNativeSubmission(id); }
  listNativeAttemptSubmissions(...args: Parameters<NativeExecutionStore["listNativeAttemptSubmissions"]>) {
    return this.nativeExecutions.listNativeAttemptSubmissions(...args);
  }
  listUnresolvedNativeSubmissions(limit?: number) { return this.nativeExecutions.listUnresolvedNativeSubmissions(limit); }

  bindNativeExecutionSession(...args: Parameters<NativeExecutionStore["bindNativeExecutionSession"]>) {
    return this.nativeExecutions.bindNativeExecutionSession(...args);
  }

  prepareNativeOpenClawSession(...args: Parameters<NativeExecutionStore["prepareNativeOpenClawSession"]>) {
    return this.nativeExecutions.prepareNativeOpenClawSession(...args);
  }

  beginNativeSubmission(...args: Parameters<NativeExecutionStore["beginNativeSubmission"]>) {
    return this.nativeExecutions.beginNativeSubmission(...args);
  }

  acceptNativeSubmission(...args: Parameters<NativeExecutionStore["acceptNativeSubmission"]>) {
    return this.nativeExecutions.acceptNativeSubmission(...args);
  }

  markNativeSubmissionUnknown(...args: Parameters<NativeExecutionStore["markNativeSubmissionUnknown"]>) {
    return this.nativeExecutions.markNativeSubmissionUnknown(...args);
  }

  finishNativeSubmission(...args: Parameters<NativeExecutionStore["finishNativeSubmission"]>) {
    return this.nativeExecutions.finishNativeSubmission(...args);
  }

  createNativeApproval(...args: Parameters<NativeExecutionStore["createNativeApproval"]>) {
    return this.nativeExecutions.createNativeApproval(...args);
  }

  getNativeApprovalCorrelation(id: string) { return this.nativeExecutions.getNativeApprovalCorrelation(id); }

  reserveNativeHostAction(...args: Parameters<NativeExecutionStore["reserveNativeHostAction"]>) {
    return this.nativeExecutions.reserveNativeHostAction(...args);
  }

  getNativeHostAction(id: string) { return this.nativeExecutions.getNativeHostAction(id); }
  listNativeHostOperations(actionId: string) { return this.nativeExecutions.listNativeHostOperations(actionId); }

  claimNativeHostOperation(...args: Parameters<NativeExecutionStore["claimNativeHostOperation"]>) {
    return this.nativeExecutions.claimNativeHostOperation(...args);
  }

  settleNativeHostOperation(...args: Parameters<NativeExecutionStore["settleNativeHostOperation"]>) {
    return this.nativeExecutions.settleNativeHostOperation(...args);
  }

  recordNativeHostTerminalStart(...args: Parameters<NativeExecutionStore["recordNativeHostTerminalStart"]>) {
    return this.nativeExecutions.recordNativeHostTerminalStart(...args);
  }

  settleNativeHostTerminalExit(...args: Parameters<NativeExecutionStore["settleNativeHostTerminalExit"]>) {
    return this.nativeExecutions.settleNativeHostTerminalExit(...args);
  }

  assertNativeHostTerminalReply(...args: Parameters<NativeExecutionStore["assertNativeHostTerminalReply"]>) {
    return this.nativeExecutions.assertNativeHostTerminalReply(...args);
  }

  assertNativeHostOperationReply(...args: Parameters<NativeExecutionStore["assertNativeHostOperationReply"]>) {
    return this.nativeExecutions.assertNativeHostOperationReply(...args);
  }

  observeNativeHostOperationReply(...args: Parameters<NativeExecutionStore["observeNativeHostOperationReply"]>) {
    return this.nativeExecutions.observeNativeHostOperationReply(...args);
  }

  synchronizeNativeApprovalWait(...args: Parameters<NativeExecutionStore["synchronizeNativeApprovalWait"]>) {
    return this.nativeExecutions.synchronizeNativeApprovalWait(...args);
  }

  publishNativeApprovalDecision(...args: Parameters<NativeExecutionStore["publishNativeApprovalDecision"]>) {
    return this.nativeExecutions.publishNativeApprovalDecision(...args);
  }

  appendNativeRunEvents(...args: Parameters<NativeExecutionStore["appendNativeRunEvents"]>) {
    return this.nativeExecutions.appendNativeRunEvents(...args);
  }

  claimNativeApprovalReply(...args: Parameters<NativeExecutionStore["claimNativeApprovalReply"]>) {
    return this.nativeExecutions.claimNativeApprovalReply(...args);
  }

  settleNativeApprovalReply(...args: Parameters<NativeExecutionStore["settleNativeApprovalReply"]>) {
    return this.nativeExecutions.settleNativeApprovalReply(...args);
  }

  resolveNativeApprovalRequest(...args: Parameters<NativeExecutionStore["resolveNativeApprovalRequest"]>) {
    return this.nativeExecutions.resolveNativeApprovalRequest(...args);
  }

  resolveOrCreateConversationThread(
    input: import("../conversation-thread-topology-types.js").ResolveOrCreateConversationThreadInput,
    now: string,
  ): import("../conversation-thread-topology-types.js").ResolveOrCreateConversationThreadResult {
    return this.conversationThreadTopology.resolveOrCreate(input, now);
  }

  commitRemoteConversationSend(
    input: import("../remote-access-types.js").CommitRemoteConversationSendInput,
    now: string,
  ): import("../remote-access-types.js").CommitRemoteConversationSendResult {
    return this.remoteAccess.commitRemoteConversationSend(input, now);
  }

  getRemoteCommandReceipt(
    commandId: string,
  ): import("../remote-access-types.js").RemoteCommandReceipt | undefined {
    return this.remoteAccess.getRemoteCommandReceipt(commandId);
  }

  compactRemoteCommandReceipts(now: string): { readonly compacted: number; readonly purged: number } {
    return this.remoteAccess.compactRemoteCommandReceipts(now);
  }

  listRemoteDispatchIntents(
    options?: import("../remote-access-types.js").ListRemoteDispatchIntentsOptions,
  ): import("../remote-access-types.js").RemoteDispatchIntent[] {
    return this.remoteAccess.listRemoteDispatchIntents(options);
  }

  claimRemoteDispatchIntent(
    intentId: string,
    input: { readonly workerId: string; readonly claimExpiresAt: string },
    now: string,
  ): import("../remote-access-types.js").RemoteDispatchIntent | undefined {
    return this.remoteAccess.claimRemoteDispatchIntent(intentId, input, now);
  }

  completeRemoteDispatchIntent(
    intentId: string,
    now: string,
  ): import("../remote-access-types.js").RemoteDispatchIntent | undefined {
    return this.remoteAccess.completeRemoteDispatchIntent(intentId, now);
  }

  failRemoteDispatchIntent(
    intentId: string,
    errorMessage: string,
    retryAt: string,
    now: string,
  ): import("../remote-access-types.js").RemoteDispatchIntent | undefined {
    return this.remoteAccess.failRemoteDispatchIntent(intentId, errorMessage, retryAt, now);
  }

  listRemoteProjectionOutbox(
    options?: import("../remote-access-types.js").ListRemoteProjectionOutboxOptions,
  ): import("../remote-access-types.js").RemoteProjectionOutboxRecord[] {
    return this.remoteAccess.listRemoteProjectionOutbox(options);
  }

  getRemoteProjectionEntityVersion(
    input: import("../remote-access-types.js").RemoteProjectionEntityVersionInput,
  ): import("../remote-access-types.js").RemoteProjectionEntityVersion {
    return this.remoteAccess.getRemoteProjectionEntityVersion(input);
  }

  getLatestConversationActivitySeq(
    input: import("../remote-access-types.js").RemoteConversationActivityInput,
  ): number {
    return this.remoteAccess.getLatestConversationActivitySeq(input);
  }

  markRemoteProjectionOutboxProcessed(activitySeqs: readonly number[], now: string): number {
    return this.remoteAccess.markRemoteProjectionOutboxProcessed(activitySeqs, now);
  }

  getConversationReadState(
    input: Omit<import("../remote-access-types.js").MarkConversationReadInput, "throughActivitySeq">,
    now: string,
  ): import("../remote-access-types.js").ConversationReadState {
    return this.remoteAccess.getConversationReadState(input, now);
  }

  markConversationRead(
    input: import("../remote-access-types.js").MarkConversationReadInput,
    now: string,
  ): import("../remote-access-types.js").ConversationReadState {
    return this.remoteAccess.markConversationRead(input, now);
  }

  commitConversationMessageEdit(
    input: import("../conversation-revision-types.js").CommitConversationMessageEditInput,
    now: string,
  ): import("../conversation-revision-types.js").CommitConversationMessageEditResult {
    return this.conversationRevisions.commitConversationMessageEdit(input, now);
  }

  listConversationMessageRevisions(
    options: import("../conversation-revision-types.js").ListConversationMessageRevisionsOptions,
  ): import("../conversation-revision-types.js").ConversationMessageRevision[] {
    return this.conversationRevisions.listConversationMessageRevisions(options);
  }

  getConversationTurnSupersession(
    id: string,
  ): import("../conversation-revision-types.js").ConversationTurnSupersession | undefined {
    return this.conversationRevisions.getConversationTurnSupersession(id);
  }

  getConversationTurnSupersessionByIdempotency(
    idempotencyKey: string,
  ): import("../conversation-revision-types.js").ConversationTurnSupersession | undefined {
    return this.conversationRevisions.getConversationTurnSupersessionByIdempotency(idempotencyKey);
  }

  listConversationTurnSupersessions(
    options?: import("../conversation-revision-types.js").ListConversationTurnSupersessionsOptions,
  ): import("../conversation-revision-types.js").ConversationTurnSupersession[] {
    return this.conversationRevisions.listConversationTurnSupersessions(options);
  }

  updateConversationTurnSupersession(
    id: string,
    input: {
      readonly replacementTurnId?: string | null;
      readonly replacementStatus?: import("../conversation-revision-types.js").ConversationReplacementStatus;
      readonly failureReason?: string | null;
    },
    now: string,
  ): import("../conversation-revision-types.js").ConversationTurnSupersession | undefined {
    return this.conversationRevisions.updateConversationTurnSupersession(id, input, now);
  }

  getLingThread(threadId: string): LingThread | undefined {
    return this.lingThreads.getLingThread(threadId);
  }

  hardDeleteLingThread(
    threadId: string,
    input: HardDeleteLingThreadInput,
    now: string,
  ): HardDeleteLingThreadResult | undefined {
    return this.lingThreadCleanup.hardDeleteLingThread(threadId, input, now);
  }

  listLingThreadWorkItemDependencies(threadId: string): readonly string[] {
    const thread = this.getLingThread(threadId);
    return thread ? this.lingThreadCleanup.listWorkItemDependencies(threadId, thread.workspaceId) : [];
  }

  findLingThreadByOwner(input: {
    readonly kind: LingThreadKind;
    readonly surfaceKind?: LingThread["surfaceKind"];
    readonly anchorItemId?: string;
    readonly taskId?: string;
    readonly workflowStepId?: string;
    readonly externalWorkId?: string;
    readonly teammateId?: string;
    readonly channelId?: string;
  }): LingThread | undefined {
    return this.lingThreads.findLingThreadByOwner(input);
  }

  listWorkSummaryPullRequests(): import("@ling-stack/contracts").WorkSummaryPullRequestBinding[] {
    return this.workSummary.listPullRequests();
  }

  attachWorkSummaryPullRequest(url: string, now: string): void {
    this.workSummary.attachPullRequest(url, now);
  }

  detachWorkSummaryPullRequest(url: string): void {
    this.workSummary.detachPullRequest(url);
  }

  createCodeAssessment(input: Parameters<CodeAssessmentStore["createCodeAssessment"]>[0]) {
    return this.codeAssessments.createCodeAssessment(input);
  }
  getCodeAssessment(id: string) { return this.codeAssessments.getCodeAssessment(id); }
  listCodeAssessments(input?: Parameters<CodeAssessmentStore["listCodeAssessments"]>[0]) { return this.codeAssessments.listCodeAssessments(input); }
  bindCodeAssessmentRun(id: string, runId: string, now: string, phase?: Parameters<CodeAssessmentStore["bindCodeAssessmentRun"]>[3]) { return this.codeAssessments.bindCodeAssessmentRun(id, runId, now, phase); }
  completeCodeAssessmentThreatModel(id: string, input: Parameters<CodeAssessmentStore["completeCodeAssessmentThreatModel"]>[1]) { return this.codeAssessments.completeCodeAssessmentThreatModel(id, input); }
  advanceCodeAssessmentPhase(id: string, input: Parameters<CodeAssessmentStore["advanceCodeAssessmentPhase"]>[1]) { return this.codeAssessments.advanceCodeAssessmentPhase(id, input); }
  recordCodeAssessmentFreshness(id: string, freshness: Parameters<CodeAssessmentStore["recordCodeAssessmentFreshness"]>[1]) { return this.codeAssessments.recordCodeAssessmentFreshness(id, freshness); }
  finishCodeAssessment(id: string, input: Parameters<CodeAssessmentStore["finishCodeAssessment"]>[1]) { return this.codeAssessments.finishCodeAssessment(id, input); }
  setCodeFindingDisposition(assessmentId: string, findingId: string, input: Parameters<CodeAssessmentStore["setCodeFindingDisposition"]>[2]) { return this.codeAssessments.setCodeFindingDisposition(assessmentId, findingId, input); }
  createCodeAssessmentComment(assessmentId: string, findingId: string, input: Parameters<CodeAssessmentCommentsStore["createCodeAssessmentComment"]>[2]) { return this.codeAssessmentComments.createCodeAssessmentComment(assessmentId, findingId, input); }
  listCodeAssessmentComments(assessmentId: string, findingId: string) { return this.codeAssessmentComments.listCodeAssessmentComments(assessmentId, findingId); }

  listLingThreads(options: ListLingThreadsOptions = {}): LingThread[] {
    return this.lingThreads.listLingThreads(options);
  }

  searchLingThreads(options: ListLingThreadsOptions & { readonly q: string }): SearchLingThreadsResult {
    return this.lingThreadSearch.searchLingThreads(options);
  }

  updateLingThread(threadId: string, input: UpdateLingThreadInput, now: string): LingThread | undefined {
    return this.hasMigration(CHANNEL_SESSION_MIGRATION_VERSION)
      ? this.channelSessions.updateThread(threadId, input, now) : this.lingThreads.updateLingThread(threadId, input, now);
  }

  getLingThreadConversationMode(threadId: string): ConversationModeState | undefined {
    return this.lingThreads.getLingThreadConversationMode(threadId);
  }

  updateLingThreadConversationMode(
    threadId: string,
    input: UpdateLingThreadConversationModeInput,
    now: string,
  ): ConversationModeState | undefined {
    return this.lingThreads.updateLingThreadConversationMode(threadId, input, now);
  }

  getLingThreadGoal(threadId: string): LingThreadGoal | undefined {
    return this.lingThreads.getLingThreadGoal(threadId);
  }

  createLingThreadGoal(input: CreateLingThreadGoalInput, now: string): LingThreadGoal {
    return this.lingThreads.createLingThreadGoal(input, now);
  }

  replaceLingThreadGoal(input: CreateLingThreadGoalInput, now: string): LingThreadGoal {
    return this.lingThreads.replaceLingThreadGoal(input, now);
  }

  updateLingThreadGoal(goalId: string, input: UpdateLingThreadGoalInput, now: string): LingThreadGoal | undefined {
    return this.lingThreads.updateLingThreadGoal(goalId, input, now);
  }

  clearLingThreadGoal(threadId: string, now: string): LingThreadGoal | undefined {
    return this.lingThreads.clearLingThreadGoal(threadId, now);
  }

  getProposedPlanArtifact(planId: string): ProposedPlanArtifact | undefined {
    return this.lingThreads.getProposedPlanArtifact(planId);
  }

  listProposedPlanArtifacts(options: ListProposedPlanArtifactsOptions): ProposedPlanArtifact[] {
    return this.lingThreads.listProposedPlanArtifacts(options);
  }

  upsertProposedPlanArtifact(input: CreateProposedPlanArtifactInput, now: string): ProposedPlanArtifact {
    return this.lingThreads.upsertProposedPlanArtifact(input, now);
  }

  updateProposedPlanArtifact(planId: string, input: UpdateProposedPlanArtifactInput, now: string): ProposedPlanArtifact | undefined {
    return this.lingThreads.updateProposedPlanArtifact(planId, input, now);
  }

  applyProposedPlanArtifactAction(planId: string, input: ApplyProposedPlanArtifactActionInput, now: string): ProposedPlanArtifactActionResult {
    return this.proposedPlanActions.applyProposedPlanArtifactAction(planId, input, now);
  }

  rebuildLingThreadMetadata(threadId: string, now: string): LingThread | undefined {
    return this.lingThreadMetadata.rebuildLingThreadMetadata(threadId, now);
  }

  rebuildLingThreadMetadataForRun(runId: string, now: string): LingThread | undefined {
    return this.lingThreadMetadata.rebuildLingThreadMetadataForRun(runId, now);
  }

  createLingTurn(input: CreateLingTurnInput, now: string): LingTurn {
    return this.lingTurns.createLingTurn(input, now);
  }

  getLingTurn(turnId: string): LingTurn | undefined {
    return this.lingTurns.getLingTurn(turnId);
  }

  listLingTurns(options: ListLingTurnsOptions): LingTurn[] {
    return this.lingTurns.listLingTurns(options);
  }

  linkRunToLingTurn(input: LinkRunToLingTurnInput): LingTurnRun {
    return this.lingTurns.linkRunToLingTurn(input);
  }

  getLingTurnForRun(runId: string): LingTurn | undefined {
    return this.lingTurns.getLingTurnForRun(runId);
  }

  listLingTurnRuns(turnId: string): LingTurnRun[] {
    return this.lingTurns.listLingTurnRuns(turnId);
  }

  reconcileLingTurnStatus(turnId: string, now: string): LingTurn | undefined {
    return this.lingTurns.reconcileLingTurnStatus(turnId, now);
  }

  transitionLingTurnStatus(input: TransitionLingTurnStatusInput): TransitionResult<LingTurnStatus> {
    return this.lingTurns.transitionLingTurnStatus(input);
  }

  createTerminalReportDraft(input: CreateLingTerminalReportInput, now: string): LingTerminalReportRecord {
    return this.terminalReports.createTerminalReportDraft(input, now);
  }

  getTerminalReport(id: string): LingTerminalReportRecord | undefined {
    return this.terminalReports.getTerminalReport(id);
  }

  getTerminalReportForSource(
    sourceKind: TerminalReportSourceKind,
    sourceId: string,
    generation = 1,
    workspaceId?: string,
  ): LingTerminalReportRecord | undefined {
    return this.terminalReports.getTerminalReportForSource(sourceKind, sourceId, generation, workspaceId);
  }

  listTerminalReports(options: ListLingTerminalReportsOptions = {}): LingTerminalReportRecord[] {
    return this.terminalReports.listTerminalReports(options);
  }

  updateTerminalReportDraft(input: UpdateLingTerminalReportDraftInput): LingTerminalReportRecord {
    return this.terminalReports.updateTerminalReportDraft(input);
  }

  commitTerminalReport(input: CommitLingTerminalReportInput): LingTerminalReportRecord {
    return this.terminalReports.commitTerminalReport(input);
  }

  markTerminalReportPublished(input: MarkLingTerminalReportPublishedInput): LingTerminalReportRecord {
    return this.terminalReports.markTerminalReportPublished(input);
  }

  commitTerminalReportPublication(
    input: Parameters<RunStore["commitTerminalReportPublication"]>[0],
  ): ReturnType<RunStore["commitTerminalReportPublication"]> {
    const result = this.terminalReportPublication.commitTerminalReportPublication(input);
    if (result.ok) this.tryRebuildLingThreadMetadataForTurn(result.sourceTurnId, input.now);
    return result;
  }

  failTerminalReport(input: FailLingTerminalReportInput): LingTerminalReportRecord {
    return this.terminalReports.failTerminalReport(input);
  }

  createRun(input: CreateRunInput): RunSession {
    return this.runSessions.createRun(input);
  }

  markRunStarted(runId: string, startedAt: string): void {
    this.runSessions.markRunStarted(runId, startedAt);
    this.recordRunSkillUsage(this.getRun(runId), "started", startedAt);
  }

  markRunWaitingForApproval(runId: string, updatedAt: string): void {
    this.runSessions.markRunWaitingForApproval(runId, updatedAt);
  }

  markRunRunning(runId: string, updatedAt: string): void {
    this.runSessions.markRunRunning(runId, updatedAt);
  }

  markRunSucceeded(runId: string, endedAt: string, summaryPath?: string): void {
    this.runSessions.markRunSucceeded(runId, endedAt, summaryPath);
    this.recordRunSkillUsage(this.getRun(runId), "succeeded", endedAt);
  }

  markRunFailed(runId: string, endedAt: string, errorMessage: string, summaryPath?: string): void {
    this.runSessions.markRunFailed(runId, endedAt, errorMessage, summaryPath);
    this.recordRunSkillUsage(this.getRun(runId), "failed", endedAt, errorMessage);
  }

  markRunCancelled(runId: string, endedAt: string, summaryPath?: string): void {
    this.runSessions.markRunCancelled(runId, endedAt, summaryPath);
    this.recordRunSkillUsage(this.getRun(runId), "cancelled", endedAt);
  }

  appendEvent<K extends RunEventType>(
    runId: string,
    type: K,
    data: RunEventDataByType[K],
    now?: string,
  ): Extract<RunEventEnvelope, { readonly type: K }> {
    return this.runEvents.appendEvent(runId, type, data, now);
  }

  appendApprovalDecisionEvent(...args: Parameters<RunStore["appendApprovalDecisionEvent"]>)
    : ReturnType<RunStore["appendApprovalDecisionEvent"]> {
    return this.runEvents.appendApprovalDecisionEvent(...args);
  }

  appendControlPlaneEvent(input: AppendControlPlaneEventInput, now: string): ControlPlaneEvent {
    return this.controlPlane.appendControlPlaneEvent(input, now);
  }

  prepareHostCommandExecution(input: Parameters<RunStore["prepareHostCommandExecution"]>[0]): ReturnType<RunStore["prepareHostCommandExecution"]> {
    return this.hostCommandJournal.prepareHostCommandExecution(input);
  }

  settleHostCommandExecution(...args: Parameters<RunStore["settleHostCommandExecution"]>): ReturnType<RunStore["settleHostCommandExecution"]> {
    return this.hostCommandJournal.settleHostCommandExecution(...args);
  }

  launchHostCommandExecution<T>(ticket: Parameters<RunStore["launchHostCommandExecution"]>[0], launch: () => T,
    assertMayLaunch?: () => void): T {
    return this.hostCommandJournal.launchHostCommandExecution(ticket, launch, assertMayLaunch);
  }

  launchTrackedHostCommandExecution<T>(operation: Parameters<RunStore["launchTrackedHostCommandExecution"]>[0],
    command: Parameters<RunStore["launchTrackedHostCommandExecution"]>[1], launch: () => T, assertMayLaunch?: () => void): T {
    // Check the real callback before wrapping it: an async wrapper must never
    // start an OS effect outside the synchronous Host transaction.
    if (typeof launch !== "function" || Object.prototype.toString.call(launch) === "[object AsyncFunction]") {
      throw Object.assign(new TypeError("command_launcher_must_be_synchronous"), { code: "command_launcher_must_be_synchronous" });
    }
    return this.hostOperationJournal.launchHostOperation(operation, () =>
      this.hostCommandJournal.launchWithinHostOperation(command, operation.operationId, launch), () => {
      this.hostCommandJournal.assertMayLaunchWithinHostOperation(command, operation.operationId);
      // Keep the original callback observable: a void wrapper must not hide an
      // async assertion or convert a returned decision into launch authority.
      assertHostLaunchPreflight(this.database, assertMayLaunch);
    });
  }

  listHostCommandWriteBlockers(cwd: string): ReturnType<RunStore["listHostCommandWriteBlockers"]> {
    return this.hostCommandJournal.listHostCommandWriteBlockers(cwd);
  }

  admitHostOperation(input: Parameters<RunStore["admitHostOperation"]>[0]): ReturnType<RunStore["admitHostOperation"]> {
    return this.hostOperationJournal.admitHostOperation(input);
  }

  trackHostAttemptCompletion(...args: Parameters<RunStore["trackHostAttemptCompletion"]>): ReturnType<RunStore["trackHostAttemptCompletion"]> {
    return this.hostAttemptCompletions.trackHostAttemptCompletion(...args);
  }

  getHostAttemptCompletion(...args: Parameters<RunStore["getHostAttemptCompletion"]>): ReturnType<RunStore["getHostAttemptCompletion"]> {
    return this.hostAttemptCompletions.getHostAttemptCompletion(...args);
  }

  getDelegationCompletionEvidence(...args: Parameters<RunStore["getDelegationCompletionEvidence"]>): ReturnType<RunStore["getDelegationCompletionEvidence"]> {
    return this.delegationCompletionEvidence.getDelegationCompletionEvidence(...args);
  }

  releaseHostAttemptResources(...args: Parameters<RunStore["releaseHostAttemptResources"]>): void {
    this.hostAttemptCompletions.releaseHostAttemptResources(...args);
  }

  sealHostCompactionResourceBoundary(input: Parameters<RunStore["sealHostCompactionResourceBoundary"]>[0]): string | undefined {
    return sealHostCompactionResourceBoundary({ database: this.database }, this, input);
  }

  bindHostOperationEvidence(...args: Parameters<RunStore["bindHostOperationEvidence"]>): ReturnType<RunStore["bindHostOperationEvidence"]> {
    return this.hostOperationJournal.bindHostOperationEvidence(...args);
  }

  launchHostOperation<T>(ticket: Parameters<RunStore["launchHostOperation"]>[0], launch: () => T): T {
    return this.hostOperationJournal.launchHostOperation(ticket, launch);
  }

  continueHostOperationEffect<T>(ticket: Parameters<RunStore["continueHostOperationEffect"]>[0], effect: () => T, mode: "forward" | "cleanup" = "forward"): T {
    return this.hostOperationJournal.continueHostOperationEffect(ticket, effect, mode);
  }

  settleHostOperation(...args: Parameters<RunStore["settleHostOperation"]>): ReturnType<RunStore["settleHostOperation"]> {
    return this.hostOperationJournal.settleHostOperation(...args);
  }

  getHostOperation(...args: Parameters<RunStore["getHostOperation"]>): ReturnType<RunStore["getHostOperation"]> {
    return this.hostOperationJournal.getHostOperation(...args);
  }

  listHostOperations(...args: Parameters<RunStore["listHostOperations"]>): ReturnType<RunStore["listHostOperations"]> {
    return this.hostOperationJournal.listHostOperations(...args);
  }

  listHostOperationBlockers(...args: Parameters<RunStore["listHostOperationBlockers"]>): ReturnType<RunStore["listHostOperationBlockers"]> {
    return this.hostOperationJournal.listHostOperationBlockers(...args);
  }

  prepareHostMediaExecution(...args: Parameters<RunStore["prepareHostMediaExecution"]>): ReturnType<RunStore["prepareHostMediaExecution"]> {
    return this.hostMediaOperations.prepareHostMediaExecution(...args);
  }
  prepareHostOfficeLocalExecution(...args: Parameters<RunStore["prepareHostOfficeLocalExecution"]>): ReturnType<RunStore["prepareHostOfficeLocalExecution"]> {
    return this.hostOfficeLocal.prepareHostOfficeLocalExecution(...args);
  }
  prepareHostOfficeLocalEffect(...args: Parameters<RunStore["prepareHostOfficeLocalEffect"]>): ReturnType<RunStore["prepareHostOfficeLocalEffect"]> {
    return this.hostOfficeLocal.prepareHostOfficeLocalEffect(...args);
  }
  beginHostOfficeLocalWriterObservation(...args: Parameters<RunStore["beginHostOfficeLocalWriterObservation"]>): void {
    return this.hostOfficeLocal.beginHostOfficeLocalWriterObservation(...args);
  }
  launchHostOfficeLocalEffect<T>(ticket: Parameters<RunStore["launchHostOfficeLocalEffect"]>[0], effectId: string, effect: () => T): T {
    return this.hostOfficeLocal.launchHostOfficeLocalEffect(ticket, effectId, effect);
  }
  recordHostOfficeLocalObservation(...args: Parameters<RunStore["recordHostOfficeLocalObservation"]>): ReturnType<RunStore["recordHostOfficeLocalObservation"]> {
    return this.hostOfficeLocal.recordHostOfficeLocalObservation(...args);
  }
  getHostOfficeLocalExecution(...args: Parameters<RunStore["getHostOfficeLocalExecution"]>): ReturnType<RunStore["getHostOfficeLocalExecution"]> {
    return this.hostOfficeLocal.getHostOfficeLocalExecution(...args);
  }
  listHostOfficeLocalEffects(...args: Parameters<RunStore["listHostOfficeLocalEffects"]>): ReturnType<RunStore["listHostOfficeLocalEffects"]> {
    return this.hostOfficeLocal.listHostOfficeLocalEffects(...args);
  }
  sealHostOfficeLocalTerminal(...args: Parameters<RunStore["sealHostOfficeLocalTerminal"]>): ReturnType<RunStore["sealHostOfficeLocalTerminal"]> {
    return this.hostOfficeLocal.sealHostOfficeLocalTerminal(...args);
  }
  getHostOfficeLocalTerminal(...args: Parameters<RunStore["getHostOfficeLocalTerminal"]>): ReturnType<RunStore["getHostOfficeLocalTerminal"]> {
    return this.hostOfficeLocal.getHostOfficeLocalTerminal(...args);
  }
  getHostOfficeLocalNoStartReceipt(...args: Parameters<RunStore["getHostOfficeLocalNoStartReceipt"]>): ReturnType<RunStore["getHostOfficeLocalNoStartReceipt"]> {
    return this.hostOfficeLocal.getHostOfficeLocalNoStartReceipt(...args);
  }
  settleHostOfficeLocalExecution(...args: Parameters<RunStore["settleHostOfficeLocalExecution"]>): ReturnType<RunStore["settleHostOfficeLocalExecution"]> {
    return this.hostOfficeLocal.settleHostOfficeLocalExecution(...args);
  }
  prepareHostOfficeLocalDirectoryExecutionV2(...args: Parameters<RunStore["prepareHostOfficeLocalDirectoryExecutionV2"]>): ReturnType<RunStore["prepareHostOfficeLocalDirectoryExecutionV2"]> {
    return this.hostOfficeLocalDirectoryV2.prepare(...args);
  }
  bindHostOfficeLocalDirectoryScopeAuthorityV2(...args: Parameters<RunStore["bindHostOfficeLocalDirectoryScopeAuthorityV2"]>): void {
    this.hostOfficeLocalDirectoryV2.bindScopeAuthority(...args);
  }
  closeHostOfficeLocalDirectoryWindowV2(...args: Parameters<RunStore["closeHostOfficeLocalDirectoryWindowV2"]>): ReturnType<RunStore["closeHostOfficeLocalDirectoryWindowV2"]> {
    return this.hostOfficeLocalDirectoryV2.closeWindow(...args);
  }
  settleHostOfficeLocalDirectoryExecutionV2(...args: Parameters<RunStore["settleHostOfficeLocalDirectoryExecutionV2"]>): ReturnType<RunStore["settleHostOfficeLocalDirectoryExecutionV2"]> {
    return this.hostOfficeLocalDirectoryV2.settle(...args);
  }
  prepareHostOfficeLocalDirectoryEffectV2(...args: Parameters<RunStore["prepareHostOfficeLocalDirectoryEffectV2"]>): ReturnType<RunStore["prepareHostOfficeLocalDirectoryEffectV2"]> {
    return this.hostOfficeLocalDirectoryV2.prepareEffect(...args);
  }
  launchHostOfficeLocalDirectoryEffectV2<T>(ticket: Parameters<RunStore["launchHostOfficeLocalDirectoryEffectV2"]>[0], effectId: string, effect: () => T): T {
    return this.hostOfficeLocalDirectoryV2.launchEffect(ticket, effectId, effect);
  }
  recordHostOfficeLocalDirectoryObservationV2(...args: Parameters<RunStore["recordHostOfficeLocalDirectoryObservationV2"]>): ReturnType<RunStore["recordHostOfficeLocalDirectoryObservationV2"]> {
    return this.hostOfficeLocalDirectoryV2.recordObservation(...args);
  }
  getHostOfficeLocalDirectoryExecutionV2(...args: Parameters<RunStore["getHostOfficeLocalDirectoryExecutionV2"]>): ReturnType<RunStore["getHostOfficeLocalDirectoryExecutionV2"]> {
    return this.hostOfficeLocalDirectoryV2.getExecution(...args);
  }
  listHostOfficeLocalDirectoryEffectsV2(...args: Parameters<RunStore["listHostOfficeLocalDirectoryEffectsV2"]>): ReturnType<RunStore["listHostOfficeLocalDirectoryEffectsV2"]> {
    return this.hostOfficeLocalDirectoryV2.listEffects(...args);
  }
  sealHostOfficeLocalDirectoryTerminalV2(...args: Parameters<RunStore["sealHostOfficeLocalDirectoryTerminalV2"]>): ReturnType<RunStore["sealHostOfficeLocalDirectoryTerminalV2"]> {
    return this.hostOfficeLocalDirectoryV2.sealTerminal(...args);
  }
  getHostOfficeLocalDirectoryTerminalV2(...args: Parameters<RunStore["getHostOfficeLocalDirectoryTerminalV2"]>): ReturnType<RunStore["getHostOfficeLocalDirectoryTerminalV2"]> {
    return this.hostOfficeLocalDirectoryV2.getTerminal(...args);
  }
  bindHostMediaChildExecution(...args: Parameters<RunStore["bindHostMediaChildExecution"]>): ReturnType<RunStore["bindHostMediaChildExecution"]> {
    return this.hostMediaOperations.bindHostMediaChildExecution(...args);
  }
  prepareHostMediaEffect(...args: Parameters<RunStore["prepareHostMediaEffect"]>): ReturnType<RunStore["prepareHostMediaEffect"]> {
    return this.hostMediaOperations.prepareHostMediaEffect(...args);
  }
  launchHostMediaEffect<T>(ticket: Parameters<RunStore["launchHostMediaEffect"]>[0], effectId: string, send: () => T): T {
    return this.hostMediaOperations.launchHostMediaEffect(ticket, effectId, send);
  }
  getHostMediaExecution(...args: Parameters<RunStore["getHostMediaExecution"]>): ReturnType<RunStore["getHostMediaExecution"]> {
    return this.hostMediaOperations.getHostMediaExecution(...args);
  }
  listHostMediaEffects(...args: Parameters<RunStore["listHostMediaEffects"]>): ReturnType<RunStore["listHostMediaEffects"]> {
    return this.hostMediaOperations.listHostMediaEffects(...args);
  }
  recordHostMediaResponse(...args: Parameters<RunStore["recordHostMediaResponse"]>): ReturnType<RunStore["recordHostMediaResponse"]> {
    return this.hostMediaOperations.recordHostMediaResponse(...args);
  }
  recordHostMediaSubmission(...args: Parameters<RunStore["recordHostMediaSubmission"]>): ReturnType<RunStore["recordHostMediaSubmission"]> {
    return this.hostMediaOperations.recordHostMediaSubmission(...args);
  }
  recordHostMediaSubmissionAndExecutionHandle(...args: Parameters<RunStore["recordHostMediaSubmissionAndExecutionHandle"]>): ReturnType<RunStore["recordHostMediaSubmissionAndExecutionHandle"]> {
    return this.hostMediaOperations.recordHostMediaSubmissionAndExecutionHandle(...args);
  }
  recordHostMediaTerminal(...args: Parameters<RunStore["recordHostMediaTerminal"]>): ReturnType<RunStore["recordHostMediaTerminal"]> {
    return this.hostMediaOperations.recordHostMediaTerminal(...args);
  }
  recordHostMediaArtifactManifest(...args: Parameters<RunStore["recordHostMediaArtifactManifest"]>): ReturnType<RunStore["recordHostMediaArtifactManifest"]> {
    return this.hostMediaOperations.recordHostMediaArtifactManifest(...args);
  }
  finalizeHostMediaExecution(...args: Parameters<RunStore["finalizeHostMediaExecution"]>): ReturnType<RunStore["finalizeHostMediaExecution"]> {
    return this.hostMediaOperations.finalizeHostMediaExecution(...args);
  }
  recordHostMediaEffectNoStart(...args: Parameters<RunStore["recordHostMediaEffectNoStart"]>): ReturnType<RunStore["recordHostMediaEffectNoStart"]> {
    return this.hostMediaOperations.recordHostMediaEffectNoStart(...args);
  }

  appendExecutionEvent<K extends RunEventType>(runId: string, sourceFence: RuntimeAttemptFenceV1, type: K,
    data: RunEventDataByType[K], now?: string)
    : Extract<RunEventEnvelope, { readonly type: K }> {
    return this.runEvents.appendExecutionEvent(runId, sourceFence, type, data, now);
  }

  isCurrentRunExecutionOwner(runId: string, sourceFence: RuntimeAttemptFenceV1, allowCleanup = false): boolean {
    return isCurrentRunExecutionOwner({ database: this.database }, runId, sourceFence, allowCleanup);
  }

  transitionRunExecutionStatus(input: Parameters<RunStore["transitionRunExecutionStatus"]>[0]): TransitionResult<RunStatus> {
    const result = this.runSessions.transitionRunExecutionStatus(input);
    if (result.ok && !result.duplicate) {
      const run = this.getRun(input.runId);
      if (result.to === "running") this.recordRunSkillUsage(run, "started", input.now, input.reason);
      else if (result.to === "succeeded" || result.to === "failed" || result.to === "cancelled") {
        this.recordRunSkillUsage(run, result.to, input.now, input.errorMessage ?? input.reason);
      }
    }
    return result;
  }

  appendIgnoredRunnerCompletionEvent(runId: string, data: RunEventDataByType["stale_runner_completion_ignored"], now?: string)
    : Extract<RunEventEnvelope, { readonly type: "stale_runner_completion_ignored" }> {
    return this.runEvents.appendIgnoredRunnerCompletionEvent(runId, data, now);
  }

  getControlPlaneEventByIdempotency(workspaceId: string, idempotencyKey: string): ControlPlaneEvent | undefined {
    return this.controlPlane.getControlPlaneEventByIdempotency(workspaceId, idempotencyKey);
  }

  listControlPlaneEvents(options: ListControlPlaneEventsOptions): ControlPlaneEvent[] {
    return this.controlPlane.listControlPlaneEvents(options);
  }

  getLatestControlPlaneEventSeq(workspaceId: string): number {
    return this.controlPlane.getLatestControlPlaneEventSeq(workspaceId);
  }

  getControlPlaneReplayState(workspaceId: string): ReturnType<RunStore["getControlPlaneReplayState"]> {
    return this.controlPlane.getControlPlaneReplayState(workspaceId);
  }

  readControlPlaneReplayWindow(
    input: Parameters<RunStore["readControlPlaneReplayWindow"]>[0],
  ): ReturnType<RunStore["readControlPlaneReplayWindow"]> {
    return this.controlPlane.readControlPlaneReplayWindow(input);
  }

  getRun(runId: string): RunSession | undefined {
    return this.runSessions.getRun(runId);
  }

  listRuns(options: ListRunsOptions = {}): RunSession[] {
    return this.runSessions.listRuns(options);
  }

  listActiveRunScopes(): Pick<RunSession, "id" | "cwd">[] {
    return this.runSessions.listActiveRunScopes();
  }

  listEvents(runId: string, options: ListRunEventsOptions = {}): RunEventEnvelope[] {
    return this.runEvents.listEvents(runId, options);
  }

  getLatestRunCompactionStart(runId: string): Extract<RunEventEnvelope, { readonly type: "context_compaction_start" }> | undefined {
    return this.runEvents.getLatestRunCompactionStart(runId);
  }

  readSnapshot<T>(read: () => T): T {
    return readSqliteSnapshot(this.database, read);
  }

  prepareNodeRerunIntent(input: Parameters<RunStore["prepareNodeRerunIntent"]>[0]) {
    return this.nodeRerunIntents.prepareNodeRerunIntent(input);
  }

  requestNodeRerunApproval(input: Parameters<RunStore["requestNodeRerunApproval"]>[0]) {
    return this.nodeRerunApprovals.requestNodeRerunApproval(input);
  }

  getNodeRerunApprovalBasis(approvalId: string) {
    return this.nodeRerunApprovals.getNodeRerunApprovalBasis(approvalId);
  }

  getNodeRerunIntent(id: string) {
    return this.nodeRerunIntents.getNodeRerunIntent(id);
  }

  prepareNodeRerunTarget(input: Parameters<RunStore["prepareNodeRerunTarget"]>[0]) {
    return this.nodeRerunTargets.prepareNodeRerunTarget(input);
  }

  dispatchNodeRerunTarget(input: Parameters<RunStore["dispatchNodeRerunTarget"]>[0]) {
    return this.nodeRerunTargets.dispatchNodeRerunTarget(input);
  }

  getNodeRerunTarget(recordId: string) {
    return this.nodeRerunTargets.getNodeRerunTarget(recordId);
  }

  getNodeRerunGeneration(recordId: string) {
    return this.nodeRerunTargets.getNodeRerunGeneration(recordId);
  }

  cancelPreparedNodeRerunTarget(input: Parameters<RunStore["cancelPreparedNodeRerunTarget"]>[0]) {
    return this.nodeRerunCancellation.cancelPreparedNodeRerunTarget(input);
  }

  requestDispatchedNodeRerunTargetStop(input: Parameters<RunStore["requestDispatchedNodeRerunTargetStop"]>[0]) {
    return this.nodeRerunCancellation.requestDispatchedNodeRerunTargetStop(input);
  }

  readNodeRerunTargetReadiness(input: Parameters<RunStore["readNodeRerunTargetReadiness"]>[0]) {
    return this.nodeRerunReadiness.readNodeRerunTargetReadiness(input);
  }

  countEvents(runId: string): number {
    return this.runEvents.countEvents(runId);
  }

  createWorkspaceMutationRecord(input: CreateWorkspaceMutationRecordInput): WorkspaceMutationRecord {
    return this.workspaceProvenance.createWorkspaceMutationRecord(input);
  }

  createWorkspaceMutationRecords(inputs: readonly CreateWorkspaceMutationRecordInput[]): WorkspaceMutationRecord[] {
    return this.workspaceProvenance.createWorkspaceMutationRecords(inputs);
  }

  getWorkspaceMutationRecord(id: string): WorkspaceMutationRecord | undefined {
    return this.workspaceProvenance.getWorkspaceMutationRecord(id);
  }

  listWorkspaceMutationRecords(options: ListWorkspaceMutationRecordsOptions = {}): WorkspaceMutationRecord[] {
    return this.workspaceProvenance.listWorkspaceMutationRecords(options);
  }

  getLatestWorkspaceProvenanceWatermark(workspaceId?: string): string {
    return this.workspaceProvenance.getLatestWorkspaceProvenanceWatermark(workspaceId);
  }

  commitRunProgressCheckpoint(input: Parameters<RunStore["commitRunProgressCheckpoint"]>[0]) {
    return this.runProgressCheckpoints.commitRunProgressCheckpoint(input);
  }

  listPendingDelegationInstructionIds(input: Parameters<RunStore["listPendingDelegationInstructionIds"]>[0]) {
    return this.runProgressCheckpoints.listPendingDelegationInstructionIds(input);
  }

  readRunProgressCheckpointForRecovery(input: Parameters<RunStore["readRunProgressCheckpointForRecovery"]>[0]) {
    return this.runProgressCheckpoints.readRunProgressCheckpointForRecovery(input);
  }

  readRunCompactionSuspensionWitness(input: Parameters<RunStore["readRunCompactionSuspensionWitness"]>[0]) {
    return readRunCompactionSuspensionWitness({ database: this.database }, this, input);
  }

  createCompactionCheckpoint(input: CreateCompactionCheckpointInput): CompactionCheckpoint {
    return this.workspaceProvenance.createCompactionCheckpoint(input);
  }

  getCompactionCheckpoint(id: string): CompactionCheckpoint | undefined {
    return this.workspaceProvenance.getCompactionCheckpoint(id);
  }

  listCompactionCheckpoints(options: ListCompactionCheckpointsOptions = {}): CompactionCheckpoint[] {
    return this.workspaceProvenance.listCompactionCheckpoints(options);
  }

  createRunCompactionCheckpoint(input: CreateRunCompactionCheckpointInput): RunCompactionCheckpointV1 {
    return this.runCompactionCheckpoints.create(input);
  }

  getRunCompactionCheckpoint(id: string): RunCompactionCheckpointV1 | undefined {
    return this.runCompactionCheckpoints.get(id);
  }

  getLatestRunCompactionCheckpoint(runId: string): RunCompactionCheckpointV1 | undefined {
    return this.runCompactionCheckpoints.getLatestForRun(runId);
  }

  listRunCompactionCheckpoints(options: ListRunCompactionCheckpointsOptions = {}): RunCompactionCheckpointV1[] {
    return this.runCompactionCheckpoints.list(options);
  }

  transitionRunCompactionCheckpoint(input: TransitionRunCompactionCheckpointInput): RunCompactionCheckpointV1 | undefined {
    return this.runCompactionCheckpoints.transition(input);
  }

  createPostCompactionUndoRecord(input: CreatePostCompactionUndoRecordInput): PostCompactionUndoRecord {
    return this.postCompactionUndo.create(input);
  }

  getPostCompactionUndoRecord(id: string): PostCompactionUndoRecord | undefined {
    return this.postCompactionUndo.get(id);
  }

  listPostCompactionUndoRecords(options: ListPostCompactionUndoRecordsOptions = {}): PostCompactionUndoRecord[] {
    return this.postCompactionUndo.list(options);
  }

  updatePostCompactionUndoRecord(input: UpdatePostCompactionUndoRecordInput): PostCompactionUndoRecord | undefined {
    return this.postCompactionUndo.update(input);
  }

  createWorkspaceSnapshotManifest(input: CreateWorkspaceSnapshotManifestInput): WorkspaceSnapshotManifest {
    return this.workspaceSnapshots.createManifest(input);
  }

  commitWorkspaceSnapshot(input: CreateWorkspaceSnapshotManifestInput, entries: readonly CreateWorkspaceSnapshotEntryInput[]): { readonly manifest: WorkspaceSnapshotManifest; readonly entries: readonly WorkspaceSnapshotEntry[] } {
    return this.workspaceSnapshots.createManifestWithEntries(input, entries);
  }

  getWorkspaceSnapshotManifest(id: string): WorkspaceSnapshotManifest | undefined {
    return this.workspaceSnapshots.getManifest(id);
  }

  listWorkspaceSnapshotManifests(options: ListWorkspaceSnapshotManifestsOptions = {}): WorkspaceSnapshotManifest[] {
    return this.workspaceSnapshots.listManifests(options);
  }

  createWorkspaceSnapshotEntries(inputs: readonly CreateWorkspaceSnapshotEntryInput[]): WorkspaceSnapshotEntry[] {
    return this.workspaceSnapshots.createEntries(inputs);
  }

  listWorkspaceSnapshotEntries(manifestId: string): WorkspaceSnapshotEntry[] {
    return this.workspaceSnapshots.listEntries(manifestId);
  }

  getWorkspaceSnapshotBlob(sha256: string): WorkspaceSnapshotBlob | undefined {
    return this.workspaceSnapshots.getBlob(sha256);
  }

  listWorkspaceSnapshotBlobs(): WorkspaceSnapshotBlob[] {
    return this.workspaceSnapshots.listBlobs();
  }

  upsertWorkspaceSnapshotBlob(input: WorkspaceSnapshotBlob): WorkspaceSnapshotBlob {
    return this.workspaceSnapshots.upsertBlob(input);
  }

  createWorkspaceSnapshotRestoreAnchor(input: CreateWorkspaceSnapshotRestoreAnchorInput): WorkspaceSnapshotRestoreAnchor {
    return this.workspaceSnapshots.createAnchor(input);
  }

  getWorkspaceSnapshotRestoreAnchor(id: string): WorkspaceSnapshotRestoreAnchor | undefined {
    return this.workspaceSnapshots.getAnchor(id);
  }

  createSnapshotRestoreRequest(input: CreateSnapshotRestoreRequestInput): SnapshotRestoreRequest {
    return this.workspaceSnapshots.createRestoreRequest(input);
  }

  createSnapshotRestoreConfirmation(input: CreateSnapshotRestoreConfirmationInput): SnapshotRestoreConfirmation {
    return this.workspaceSnapshots.createConfirmation(input);
  }

  getSnapshotRestoreConfirmation(id: string): SnapshotRestoreConfirmation | undefined {
    return this.workspaceSnapshots.getConfirmation(id);
  }

  resolveSnapshotRestoreConfirmation(id: string, state: "confirmed" | "denied" | "expired", now: string): SnapshotRestoreConfirmation | undefined {
    return this.workspaceSnapshots.resolveConfirmation(id, state, now);
  }

  getSnapshotRestoreRequest(id: string): SnapshotRestoreRequest | undefined {
    return this.workspaceSnapshots.getRestoreRequest(id);
  }

  listSnapshotRestoreRequests(options: ListSnapshotRestoreRequestsOptions = {}): SnapshotRestoreRequest[] {
    return this.workspaceSnapshots.listRestoreRequests(options);
  }

  getSnapshotRestoreRequestByIdempotency(workspaceId: string, idempotencyKey: string): SnapshotRestoreRequest | undefined {
    return this.workspaceSnapshots.getRestoreRequestByIdempotency(workspaceId, idempotencyKey);
  }

  updateSnapshotRestoreRequest(input: UpdateSnapshotRestoreRequestInput): SnapshotRestoreRequest | undefined {
    return this.workspaceSnapshots.updateRestoreRequest(input);
  }

  createSnapshotRestoreJournalEntries(inputs: readonly CreateSnapshotRestoreJournalEntryInput[]): SnapshotRestoreJournalEntry[] {
    return this.workspaceSnapshots.createJournalEntries(inputs);
  }

  listSnapshotRestoreJournalEntries(options: ListSnapshotRestoreJournalOptions): SnapshotRestoreJournalEntry[] {
    return this.workspaceSnapshots.listJournalEntries(options);
  }

  updateSnapshotRestoreJournalEntry(input: UpdateSnapshotRestoreJournalEntryInput): SnapshotRestoreJournalEntry | undefined {
    return this.workspaceSnapshots.updateJournalEntry(input);
  }

  claimSnapshotRestoreFence(input: Parameters<RunStore["claimSnapshotRestoreFence"]>[0]): number | undefined {
    return this.workspaceSnapshots.claimRestoreFence(input);
  }

  acquireWorkspaceSnapshotFence(workspaceId: string, ownerRequestId: string, now: string): number {
    return this.workspaceSnapshots.acquireFence(workspaceId, ownerRequestId, now);
  }

  getWorkspaceSnapshotFence(workspaceId: string): { readonly epoch: number; readonly ownerRequestId?: string } {
    return this.workspaceSnapshots.getFence(workspaceId);
  }

  releaseWorkspaceSnapshotFence(workspaceId: string, ownerRequestId: string, now: string, expectedEpoch?: number): boolean {
    return this.workspaceSnapshots.releaseFence(workspaceId, ownerRequestId, now, expectedEpoch);
  }

  finalizeManagedWorktreeBindingWithinFence(input: Parameters<RunStore["finalizeManagedWorktreeBindingWithinFence"]>[0]): boolean {
    return this.withWorkspaceBindingWrite(() => {
      const fence = this.workspaceSnapshots.getFence(DEFAULT_WORKSPACE_ID);
      if (!input.ownerRequestId || !Number.isSafeInteger(input.expectedEpoch) || input.expectedEpoch < 1
        || fence.ownerRequestId !== input.ownerRequestId || fence.epoch !== input.expectedEpoch) {
        throw new Error("Workspace worktree binding fence was superseded.");
      }
      const table = input.ownerKind === "channel" ? "channels" : "teammate_direct_threads";
      const row = this.database.prepare(`SELECT workspace_binding_json FROM ${table} WHERE workspace_id = ? AND id = ?`)
        .get(DEFAULT_WORKSPACE_ID, input.ownerId);
      const storedBinding = row ? readNullableString(row, "workspace_binding_json") : undefined;
      const current = input.ownerKind === "channel" ? parseNullableChannelWorkspaceBinding(storedBinding)
        : parseNullableDirectWorkspaceBinding(storedBinding);
      if (current?.mode !== "managed_worktree" || input.binding.mode !== "managed_worktree"
        || current.worktreePath !== input.binding.worktreePath || current.branchName !== input.binding.branchName) return false;
      return input.ownerKind === "channel"
        ? Boolean(this.channelCore.updateChannel(input.ownerId, { workspaceBinding: input.binding }, input.now))
        : Boolean(this.teammateDirect.updateTeammateDirectThreadWorkspace(input.ownerId, input.binding, input.now));
    });
  }

  expireWorkspaceSnapshotManifest(id: string, now: string): WorkspaceSnapshotManifest | undefined {
    return this.workspaceSnapshots.expireManifest(id, now);
  }

  deleteWorkspaceSnapshotManifest(id: string): boolean {
    return this.workspaceSnapshots.deleteManifest(id);
  }

  deleteWorkspaceSnapshotBlob(sha256: string): boolean {
    return this.workspaceSnapshots.deleteBlob(sha256);
  }

  assertWorkspaceSnapshotFence(_cwd: string): void {
    const fence = this.workspaceSnapshots.getFence(DEFAULT_WORKSPACE_ID);
    if (fence.ownerRequestId) throw new Error(`Workspace restore fence is active at epoch ${fence.epoch}.`);
  }

  private withWorkspaceBindingWrite<T>(mutate: () => T): T {
    this.database.exec("SAVEPOINT workspace_binding_write");
    try {
      // Hold the writer across fence reads and owner changes, including caller-owned transactions.
      this.database.exec("UPDATE channels SET updated_at = updated_at WHERE 0");
      const result = mutate();
      this.database.exec("RELEASE workspace_binding_write");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK TO workspace_binding_write; RELEASE workspace_binding_write");
      throw error;
    }
  }

  private withWorkspaceSnapshotFence<T>(mutate: () => T): T {
    return this.withWorkspaceBindingWrite(() => {
      this.assertWorkspaceSnapshotFence(this.paths.cwd);
      return mutate();
    });
  }

  createRunIntervention(input: CreateRunInterventionInput, now: string): RunIntervention {
    return this.runInterventions.createRunIntervention(input, now);
  }

  getRunIntervention(interventionId: string): RunIntervention | undefined {
    return this.runInterventions.getRunIntervention(interventionId);
  }

  listRunInterventions(options: ListRunInterventionsOptions = {}): RunIntervention[] {
    return this.runInterventions.listRunInterventions(options);
  }

  listPendingConversationInterventionSources(): string[] {
    return this.runInterventions.listPendingConversationInterventionSources();
  }

  claimNextRunIntervention(input: ClaimNextRunInterventionInput): RunIntervention | undefined {
    return this.runInterventions.claimNextRunIntervention(input);
  }

  listPriorRunInterventionReplyMessages(input: ListPriorRunInterventionReplyMessagesInput): ChannelMessage[] {
    return this.runInterventions.listPriorRunInterventionReplyMessages(input);
  }

  updateRunInterventionStatus(input: UpdateRunInterventionStatusInput): RunIntervention | undefined {
    return this.runInterventions.updateRunInterventionStatus(input);
  }

  cancelRunIntervention(interventionId: string, now: string, reason?: string): RunIntervention | undefined {
    return this.runInterventions.cancelRunIntervention(interventionId, now, reason);
  }

  createWorkUnit(input: CreateWorkUnitInput): WorkUnit {
    return this.runtimeWorkUnits.createWorkUnit(input);
  }

  getWorkUnit(workUnitId: string): WorkUnit | undefined {
    return this.runtimeWorkUnits.getWorkUnit(workUnitId);
  }

  listWorkUnits(options: ListWorkUnitsOptions = {}): WorkUnit[] {
    return this.runtimeWorkUnits.listWorkUnits(options);
  }

  findWorkUnitByIdempotency(input: {
    readonly kind: WorkUnit["kind"];
    readonly ownerType: string;
    readonly ownerId: string;
    readonly idempotencyKey: string;
  }): WorkUnit | undefined {
    return this.runtimeWorkUnits.findWorkUnitByIdempotency(input);
  }

  linkRunToWorkUnit(runId: string, workUnitId: string, now: string): RunSession | undefined {
    return this.runSessions.linkRunToWorkUnit(runId, workUnitId, now);
  }

  transitionWorkUnitStatus(
    input: Parameters<RunStore["transitionWorkUnitStatus"]>[0],
  ): TransitionResult<WorkUnitStatus> {
    return this.runtimeWorkUnits.transitionWorkUnitStatus(input);
  }

  withCancellationFence<T>(input: Parameters<RunStore["withCancellationFence"]>[0],
    mutate: (target: { readonly run?: RunSession; readonly workUnit?: WorkUnit }) => T): T {
    return withCancellationFence<T>(this.database, this, input, mutate);
  }

  createWorkUnitAttempt(input: CreateWorkUnitAttemptInput): WorkUnitAttempt {
    return this.runtimeWorkUnits.createWorkUnitAttempt(input);
  }

  private createWorkUnitAttemptWithinTransaction(input: CreateWorkUnitAttemptInput): WorkUnitAttempt {
    return this.runtimeWorkUnits.createWorkUnitAttemptWithinTransaction(input);
  }

  getWorkUnitAttempt(attemptId: string): WorkUnitAttempt | undefined {
    return this.runtimeWorkUnits.getWorkUnitAttempt(attemptId);
  }

  listWorkUnitAttempts(workUnitId: string): WorkUnitAttempt[] {
    return this.runtimeWorkUnits.listWorkUnitAttempts(workUnitId);
  }

  getRunnerContinuation(
    id: string,
  ): import("@ling-stack/contracts").RunnerContinuationV1 | undefined {
    return this.runnerContinuations.getRunnerContinuation(id);
  }

  findRunnerContinuationByIdempotencyKey(
    idempotencyKey: string,
  ): import("@ling-stack/contracts").RunnerContinuationV1 | undefined {
    return this.runnerContinuations.findRunnerContinuationByIdempotencyKey(idempotencyKey);
  }

  listRunnerContinuations(
    runId: string,
  ): readonly import("@ling-stack/contracts").RunnerContinuationV1[] {
    return this.runnerContinuations.listRunnerContinuations(runId);
  }

  listClaimableRunnerContinuations(
    input: import("../harness/continuations.js").ListClaimableRunnerContinuationsInput,
  ): readonly import("@ling-stack/contracts").RunnerContinuationV1[] {
    return this.runnerContinuations.listClaimableRunnerContinuations(input);
  }

  prepareContinuationAndAttempt(
    input: import("../harness/continuations.js").PrepareContinuationInput,
  ): import("../harness/continuations.js").PreparedContinuation {
    return this.harnessCommits.prepareContinuationAndAttempt(input);
  }

  commitExistingRunContinuation(
    input: import("../harness/continuations.js").CommitExistingRunContinuationInput,
  ): import("../harness/continuations.js").CommitExistingRunContinuationResult {
    return this.harnessCommits.commitExistingRunContinuation(input);
  }

  commitExistingRunContinuationPreparationFailure(
    input: import("../harness/continuations.js").CommitExistingRunContinuationPreparationFailureInput,
  ): import("../harness/continuations.js").CommitExistingRunContinuationPreparationFailureResult {
    return this.harnessCommits.commitExistingRunContinuationPreparationFailure(input);
  }

  commitStaleRunRecoveryFailure(
    input: import("../harness/continuations.js").CommitStaleRunRecoveryFailureInput,
  ): import("../harness/continuations.js").CommitStaleRunRecoveryFailureResult {
    return this.harnessCommits.commitStaleRunRecoveryFailure(input);
  }

  reprepareContinuationAndAttempt(
    input: import("../harness/continuations.js").ReprepareContinuationInput,
  ): import("../harness/continuations.js").PreparedContinuation {
    return this.harnessCommits.reprepareContinuationAndAttempt(input);
  }

  deferRunnerContinuation(
    input: import("../harness/continuations.js").DeferRunnerContinuationInput,
  ): import("../harness/continuations.js").RunnerContinuationMutationResult {
    return this.runnerContinuations.deferRunnerContinuation(input);
  }

  claimRunnerContinuation(
    input: import("../harness/continuations.js").ClaimRunnerContinuationInput,
  ): import("../harness/continuations.js").RunnerContinuationMutationResult {
    return this.runnerContinuations.claimRunnerContinuation(input);
  }

  startRunnerContinuation(
    input: import("../harness/continuations.js").StartRunnerContinuationInput,
  ): import("../harness/continuations.js").RunnerContinuationMutationResult {
    return this.runnerContinuations.startRunnerContinuation(input);
  }

  finishRunnerContinuation(
    input: import("../harness/continuations.js").FinishRunnerContinuationInput,
  ): import("../harness/continuations.js").RunnerContinuationMutationResult {
    return this.runnerContinuations.finishRunnerContinuation(input);
  }

  getHarnessToolExecution(
    id: string,
  ): import("@ling-stack/contracts").HarnessToolExecutionV1 | undefined {
    return this.harnessToolExecutions.getHarnessToolExecution(id);
  }

  queryHarnessDiagnostics(
    ...args: Parameters<RunStore["queryHarnessDiagnostics"]>
  ): ReturnType<RunStore["queryHarnessDiagnostics"]> {
    return this.harnessDiagnostics.queryHarnessDiagnostics(...args);
  }

  queryWorkUnitHarnessDiagnosticScope(
    ...args: Parameters<RunStore["queryWorkUnitHarnessDiagnosticScope"]>
  ): ReturnType<RunStore["queryWorkUnitHarnessDiagnosticScope"]> {
    return this.harnessDiagnostics.queryWorkUnitHarnessDiagnosticScope(...args);
  }

  getHarnessDiagnosticAttempt(
    ...args: Parameters<RunStore["getHarnessDiagnosticAttempt"]>
  ): ReturnType<RunStore["getHarnessDiagnosticAttempt"]> {
    return this.harnessDiagnostics.getHarnessDiagnosticAttempt(...args);
  }

  findHarnessToolExecution(
    attemptId: string,
    toolCallId: string,
  ): import("@ling-stack/contracts").HarnessToolExecutionV1 | undefined {
    return this.harnessToolExecutions.findHarnessToolExecution(attemptId, toolCallId);
  }

  listHarnessToolExecutions(
    runId: string,
  ): readonly import("@ling-stack/contracts").HarnessToolExecutionV1[] {
    return this.harnessToolExecutions.listHarnessToolExecutions(runId);
  }

  prepareHarnessToolExecution(
    input: import("../harness/tool-executions.js").PrepareHarnessToolExecutionInput,
  ): import("../harness/tool-executions.js").PreparedHarnessToolExecution {
    return this.harnessToolExecutions.prepareHarnessToolExecution(input);
  }

  resolveHarnessToolApproval(
    input: import("../harness/tool-executions.js").ResolveHarnessToolApprovalInput,
  ): import("../harness/tool-executions.js").HarnessToolExecutionMutationResult {
    return this.harnessToolExecutions.resolveHarnessToolApproval(input);
  }

  claimHarnessToolExecution(
    input: import("../harness/tool-executions.js").ClaimHarnessToolExecutionInput,
  ): import("../harness/tool-executions.js").HarnessToolExecutionMutationResult {
    return this.harnessToolExecutions.claimHarnessToolExecution(input);
  }

  startHarnessToolExecution(
    input: import("../harness/tool-executions.js").StartHarnessToolExecutionInput,
  ): import("../harness/tool-executions.js").HarnessToolExecutionMutationResult {
    return this.harnessToolExecutions.startHarnessToolExecution(input);
  }

  finishHarnessToolExecution(
    input: import("../harness/tool-executions.js").FinishHarnessToolExecutionInput,
  ): import("../harness/tool-executions.js").HarnessToolExecutionMutationResult {
    return this.harnessToolExecutions.finishHarnessToolExecution(input);
  }

  failApprovedHarnessToolExecution(
    input: import("../harness/tool-executions.js").FailApprovedHarnessToolExecutionInput,
  ): import("../harness/tool-executions.js").HarnessToolExecutionMutationResult {
    return this.harnessToolExecutions.failApprovedHarnessToolExecution(input);
  }

  reconcileAbandonedHarnessToolExecutions(
    input: import("../harness/tool-executions.js").ReconcileAbandonedHarnessToolExecutionsInput,
  ): readonly import("@ling-stack/contracts").HarnessToolExecutionV1[] {
    return this.harnessToolExecutions.reconcileAbandonedHarnessToolExecutions(input);
  }

  reconcileAbandonedHarnessToolExecutionsPage(
    input: import("../harness/tool-executions.js").ReconcileAbandonedHarnessToolExecutionsPageInput,
  ): import("../harness/tool-executions.js").HarnessToolExecutionRecoveryPage {
    return this.harnessToolExecutions.reconcileAbandonedHarnessToolExecutionsPage(input);
  }

  getHarnessProjectionCheckpoint(...args: Parameters<RunStore["getHarnessProjectionCheckpoint"]>): ReturnType<RunStore["getHarnessProjectionCheckpoint"]> {
    return this.harnessProjections.getHarnessProjectionCheckpoint(...args);
  }

  reconcileHarnessProjectionPage(...args: Parameters<RunStore["reconcileHarnessProjectionPage"]>): ReturnType<RunStore["reconcileHarnessProjectionPage"]> {
    return this.harnessProjections.reconcileHarnessProjectionPage(...args);
  }

  queryHarnessProjection(...args: Parameters<RunStore["queryHarnessProjection"]>): ReturnType<RunStore["queryHarnessProjection"]> {
    return this.harnessProjections.queryHarnessProjection(...args);
  }

  enrollHarnessArtifactRetention(...args: Parameters<RunStore["enrollHarnessArtifactRetention"]>): ReturnType<RunStore["enrollHarnessArtifactRetention"]> {
    return this.harnessArtifactRetention.enrollHarnessArtifactRetention(...args);
  }

  pinHarnessArtifact(...args: Parameters<RunStore["pinHarnessArtifact"]>): ReturnType<RunStore["pinHarnessArtifact"]> {
    return this.harnessArtifactRetention.pinHarnessArtifact(...args);
  }

  releaseHarnessArtifactPin(...args: Parameters<RunStore["releaseHarnessArtifactPin"]>): ReturnType<RunStore["releaseHarnessArtifactPin"]> {
    return this.harnessArtifactRetention.releaseHarnessArtifactPin(...args);
  }

  getHarnessArtifactRetention(...args: Parameters<RunStore["getHarnessArtifactRetention"]>): ReturnType<RunStore["getHarnessArtifactRetention"]> {
    return this.harnessArtifactRetention.getHarnessArtifactRetention(...args);
  }

  collectHarnessArtifactBodies(...args: Parameters<RunStore["collectHarnessArtifactBodies"]>): ReturnType<RunStore["collectHarnessArtifactBodies"]> {
    return this.harnessArtifactRetention.collectHarnessArtifactBodies(...args);
  }

  getDelegationStep(...args: Parameters<RunStore["getDelegationStep"]>): ReturnType<RunStore["getDelegationStep"]> {
    return this.delegations.getDelegationStep(...args);
  }

  listDelegationChildren(...args: Parameters<RunStore["listDelegationChildren"]>): ReturnType<RunStore["listDelegationChildren"]> {
    return this.delegations.listDelegationChildren(...args);
  }

  listDelegationMessages(...args: Parameters<RunStore["listDelegationMessages"]>): ReturnType<RunStore["listDelegationMessages"]> {
    return this.delegations.listDelegationMessages(...args);
  }

  queryDelegationChildren(...args: Parameters<RunStore["queryDelegationChildren"]>): ReturnType<RunStore["queryDelegationChildren"]> {
    return this.delegations.queryDelegationChildren(...args);
  }

  queryDelegationMessages(...args: Parameters<RunStore["queryDelegationMessages"]>): ReturnType<RunStore["queryDelegationMessages"]> {
    return this.delegations.queryDelegationMessages(...args);
  }

  getRunEvaluation(id: string): import("@ling-stack/contracts").RunEvaluationV1 | undefined {
    return this.runEvaluations.getRunEvaluation(id);
  }

  getRunEvaluationQaScope(...args: Parameters<RunStore["getRunEvaluationQaScope"]>): ReturnType<RunStore["getRunEvaluationQaScope"]> {
    return this.runEvaluationQa.getRunEvaluationQaScope(...args);
  }
  getRunEvaluationHumanIntent(...args: Parameters<RunStore["getRunEvaluationHumanIntent"]>): ReturnType<RunStore["getRunEvaluationHumanIntent"]> {
    return this.runEvaluationHuman.getRunEvaluationHumanIntent(...args);
  }
  listRunEvaluationHumanEnrollments(...args: Parameters<RunStore["listRunEvaluationHumanEnrollments"]>): ReturnType<RunStore["listRunEvaluationHumanEnrollments"]> {
    return this.runEvaluationHumanRead.listRunEvaluationHumanEnrollments(...args);
  }
  readRunEvaluationHumanReportSource(...args: Parameters<RunStore["readRunEvaluationHumanReportSource"]>): ReturnType<RunStore["readRunEvaluationHumanReportSource"]> {
    return this.runEvaluationHumanRead.readRunEvaluationHumanReportSource(...args);
  }
  getRunEvaluationHumanHead(...args: Parameters<RunStore["getRunEvaluationHumanHead"]>): ReturnType<RunStore["getRunEvaluationHumanHead"]> {
    return this.runEvaluationHuman.getRunEvaluationHumanHead(...args);
  }
  getRunEvaluationHumanEvent(...args: Parameters<RunStore["getRunEvaluationHumanEvent"]>): ReturnType<RunStore["getRunEvaluationHumanEvent"]> {
    return this.runEvaluationHuman.getRunEvaluationHumanEvent(...args);
  }
  listRunEvaluationHumanEvents(...args: Parameters<RunStore["listRunEvaluationHumanEvents"]>): ReturnType<RunStore["listRunEvaluationHumanEvents"]> {
    return this.runEvaluationHuman.listRunEvaluationHumanEvents(...args);
  }
  createRunEvaluationHumanIntent(...args: Parameters<RunStore["createRunEvaluationHumanIntent"]>): ReturnType<RunStore["createRunEvaluationHumanIntent"]> {
    return this.runEvaluationHuman.createRunEvaluationHumanIntent(...args);
  }
  commitRunEvaluationHumanIntent(...args: Parameters<RunStore["commitRunEvaluationHumanIntent"]>): ReturnType<RunStore["commitRunEvaluationHumanIntent"]> {
    return this.runEvaluationHuman.commitRunEvaluationHumanIntent(...args);
  }
  getRunEvaluationQaBatch(...args: Parameters<RunStore["getRunEvaluationQaBatch"]>): ReturnType<RunStore["getRunEvaluationQaBatch"]> {
    return this.runEvaluationQa.getRunEvaluationQaBatch(...args);
  }
  getRunEvaluationQaEnrollment(...args: Parameters<RunStore["getRunEvaluationQaEnrollment"]>): ReturnType<RunStore["getRunEvaluationQaEnrollment"]> {
    return this.runEvaluationQa.getRunEvaluationQaEnrollment(...args);
  }
  getRunEvaluationQaRequest(...args: Parameters<RunStore["getRunEvaluationQaRequest"]>): ReturnType<RunStore["getRunEvaluationQaRequest"]> {
    return this.runEvaluationQa.getRunEvaluationQaRequest(...args);
  }
  getRunEvaluationQaRequestForTask(...args: Parameters<RunStore["getRunEvaluationQaRequestForTask"]>): ReturnType<RunStore["getRunEvaluationQaRequestForTask"]> {
    return this.runEvaluationQa.getRunEvaluationQaRequestForTask(...args);
  }
  listRunEvaluationQaRequestsForEvaluation(...args: Parameters<RunStore["listRunEvaluationQaRequestsForEvaluation"]>): ReturnType<RunStore["listRunEvaluationQaRequestsForEvaluation"]> {
    return this.runEvaluationQa.listRunEvaluationQaRequestsForEvaluation(...args);
  }
  listClaimableRunEvaluationQaTasks(...args: Parameters<RunStore["listClaimableRunEvaluationQaTasks"]>): ReturnType<RunStore["listClaimableRunEvaluationQaTasks"]> {
    return this.runEvaluationQa.listClaimableRunEvaluationQaTasks(...args);
  }
  createRunEvaluationQaBatch(...args: Parameters<RunStore["createRunEvaluationQaBatch"]>): ReturnType<RunStore["createRunEvaluationQaBatch"]> {
    return this.runEvaluationQa.createRunEvaluationQaBatch(...args);
  }
  enrollRunEvaluationQaTask(...args: Parameters<RunStore["enrollRunEvaluationQaTask"]>): ReturnType<RunStore["enrollRunEvaluationQaTask"]> {
    return this.runEvaluationQa.enrollRunEvaluationQaTask(...args);
  }
  admitRunEvaluationQaRequest(...args: Parameters<RunStore["admitRunEvaluationQaRequest"]>): ReturnType<RunStore["admitRunEvaluationQaRequest"]> {
    return this.runEvaluationQa.admitRunEvaluationQaRequest(...args);
  }
  completeRunEvaluationQaRequest(...args: Parameters<RunStore["completeRunEvaluationQaRequest"]>): ReturnType<RunStore["completeRunEvaluationQaRequest"]> {
    return this.runEvaluationQa.completeRunEvaluationQaRequest(...args);
  }
  markRunEvaluationQaRequestUnknown(...args: Parameters<RunStore["markRunEvaluationQaRequestUnknown"]>): ReturnType<RunStore["markRunEvaluationQaRequestUnknown"]> {
    return this.runEvaluationQa.markRunEvaluationQaRequestUnknown(...args);
  }
  reconcileRunEvaluationQaScope(...args: Parameters<RunStore["reconcileRunEvaluationQaScope"]>): ReturnType<RunStore["reconcileRunEvaluationQaScope"]> {
    return this.runEvaluationQa.reconcileRunEvaluationQaScope(...args);
  }
  releaseRunEvaluationQaLane(...args: Parameters<RunStore["releaseRunEvaluationQaLane"]>): ReturnType<RunStore["releaseRunEvaluationQaLane"]> {
    return this.runEvaluationQa.releaseRunEvaluationQaLane(...args);
  }
  getRunEvaluationTask(...args: Parameters<RunStore["getRunEvaluationTask"]>): ReturnType<RunStore["getRunEvaluationTask"]> {
    return this.runEvaluationTasks.getRunEvaluationTask(...args);
  }

  getRunEvaluationTaskAttempt(...args: Parameters<RunStore["getRunEvaluationTaskAttempt"]>): ReturnType<RunStore["getRunEvaluationTaskAttempt"]> {
    return this.runEvaluationTasks.getRunEvaluationTaskAttempt(...args);
  }

  getRunEvaluationTaskResult(...args: Parameters<RunStore["getRunEvaluationTaskResult"]>): ReturnType<RunStore["getRunEvaluationTaskResult"]> {
    return this.runEvaluationTasks.getRunEvaluationTaskResult(...args);
  }

  enqueueRunEvaluationTask(...args: Parameters<RunStore["enqueueRunEvaluationTask"]>): ReturnType<RunStore["enqueueRunEvaluationTask"]> {
    return this.runEvaluationTasks.enqueueRunEvaluationTask(...args);
  }

  listClaimableRunEvaluationTasks(...args: Parameters<RunStore["listClaimableRunEvaluationTasks"]>): ReturnType<RunStore["listClaimableRunEvaluationTasks"]> {
    return this.runEvaluationTasks.listClaimableRunEvaluationTasks(...args);
  }

  claimRunEvaluationTask(...args: Parameters<RunStore["claimRunEvaluationTask"]>): ReturnType<RunStore["claimRunEvaluationTask"]> {
    return this.runEvaluationTasks.claimRunEvaluationTask(...args);
  }

  renewRunEvaluationTaskLease(...args: Parameters<RunStore["renewRunEvaluationTaskLease"]>): ReturnType<RunStore["renewRunEvaluationTaskLease"]> {
    return this.runEvaluationTasks.renewRunEvaluationTaskLease(...args);
  }

  admitRunEvaluationTaskDispatch(...args: Parameters<RunStore["admitRunEvaluationTaskDispatch"]>): ReturnType<RunStore["admitRunEvaluationTaskDispatch"]> {
    return this.runEvaluationTasks.admitRunEvaluationTaskDispatch(...args);
  }

  completeRunEvaluationTask(...args: Parameters<RunStore["completeRunEvaluationTask"]>): ReturnType<RunStore["completeRunEvaluationTask"]> {
    return this.runEvaluationTasks.completeRunEvaluationTask(...args);
  }

  finishRunEvaluationTaskBeforeDispatch(...args: Parameters<RunStore["finishRunEvaluationTaskBeforeDispatch"]>): ReturnType<RunStore["finishRunEvaluationTaskBeforeDispatch"]> {
    return this.runEvaluationTasks.finishRunEvaluationTaskBeforeDispatch(...args);
  }

  markRunEvaluationTaskDispatchUnknown(...args: Parameters<RunStore["markRunEvaluationTaskDispatchUnknown"]>): ReturnType<RunStore["markRunEvaluationTaskDispatchUnknown"]> {
    return this.runEvaluationTasks.markRunEvaluationTaskDispatchUnknown(...args);
  }

  reconcileExpiredRunEvaluationTaskAttempt(...args: Parameters<RunStore["reconcileExpiredRunEvaluationTaskAttempt"]>): ReturnType<RunStore["reconcileExpiredRunEvaluationTaskAttempt"]> {
    return this.runEvaluationTasks.reconcileExpiredRunEvaluationTaskAttempt(...args);
  }

  reconcileExpiredRunEvaluationTaskAttemptsPage(...args: Parameters<RunStore["reconcileExpiredRunEvaluationTaskAttemptsPage"]>): ReturnType<RunStore["reconcileExpiredRunEvaluationTaskAttemptsPage"]> {
    return this.runEvaluationTasks.reconcileExpiredRunEvaluationTaskAttemptsPage(...args);
  }

  getRunEvaluationGrade(id: string): import("@ling-stack/contracts").RunEvaluationGradeV1 | undefined {
    return this.runEvaluations.getRunEvaluationGrade(id);
  }

  findRunEvaluationByIdempotencyKey(
    idempotencyKey: string,
  ): import("@ling-stack/contracts").RunEvaluationV1 | undefined {
    return this.runEvaluations.findRunEvaluationByIdempotencyKey(idempotencyKey);
  }

  listRunEvaluations(
    input: import("../harness/evaluations.js").ListRunEvaluationsInput = {},
  ): readonly import("@ling-stack/contracts").RunEvaluationV1[] {
    return this.runEvaluations.listRunEvaluations(input);
  }

  listClaimableRunEvaluations(
    input: import("../harness/evaluations.js").ListClaimableRunEvaluationsInput,
  ): readonly import("@ling-stack/contracts").RunEvaluationV1[] {
    return this.runEvaluations.listClaimableRunEvaluations(input);
  }

  listRunEvaluationGrades(
    evaluationId: string,
  ): readonly import("@ling-stack/contracts").RunEvaluationGradeV1[] {
    return this.runEvaluations.listRunEvaluationGrades(evaluationId);
  }

  enqueueRunEvaluation(
    input: import("../harness/evaluations.js").EnqueueRunEvaluationInput,
  ): import("../harness/evaluations.js").EnqueuedRunEvaluation {
    return this.runEvaluations.enqueueRunEvaluation(input);
  }

  claimRunEvaluation(
    input: import("../harness/evaluations.js").ClaimRunEvaluationInput,
  ): import("../harness/evaluations.js").RunEvaluationMutationResult {
    return this.runEvaluations.claimRunEvaluation(input);
  }

  startRunEvaluation(
    input: import("../harness/evaluations.js").StartRunEvaluationInput,
  ): import("../harness/evaluations.js").RunEvaluationMutationResult {
    return this.runEvaluations.startRunEvaluation(input);
  }

  requeueRunEvaluation(
    input: import("../harness/evaluations.js").RequeueRunEvaluationInput,
  ): import("../harness/evaluations.js").RunEvaluationMutationResult {
    return this.runEvaluations.requeueRunEvaluation(input);
  }

  failRunEvaluation(
    input: import("../harness/evaluations.js").FailRunEvaluationInput,
  ): import("../harness/evaluations.js").RunEvaluationMutationResult {
    return this.runEvaluations.failRunEvaluation(input);
  }

  completeRunEvaluation(
    input: import("../harness/evaluations.js").CompleteRunEvaluationInput,
  ): import("../harness/evaluations.js").CompleteRunEvaluationResult {
    return this.runEvaluations.completeRunEvaluation(input);
  }

  appendRunEvaluationGrade(
    input: import("../harness/evaluations.js").AppendRunEvaluationGradeInput,
  ): import("../harness/evaluations.js").AppendRunEvaluationGradeResult {
    return this.runEvaluations.appendRunEvaluationGrade(input);
  }

  updateWorkUnitAttemptStatus(
    input: Parameters<RunStore["updateWorkUnitAttemptStatus"]>[0],
  ): WorkUnitAttempt | undefined {
    return this.runtimeWorkUnits.updateWorkUnitAttemptStatus(input);
  }

  transitionWorkUnitAttemptTerminal(
    input: Parameters<RunStore["transitionWorkUnitAttemptTerminal"]>[0],
  ): boolean {
    return this.runtimeWorkUnits.transitionWorkUnitAttemptTerminal(input);
  }

  appendRuntimeEvent(input: AppendRuntimeEventInput): RuntimeEvent {
    return this.runtimeWorkUnits.appendRuntimeEvent(input);
  }

  appendTerminalRuntimeAudit(input: AppendTerminalRuntimeAuditInput): RuntimeEvent {
    return this.runtimeWorkUnits.appendTerminalRuntimeAudit(input);
  }

  appendRuntimeDiagnosticEvent(input: AppendRuntimeDiagnosticEventInput): RuntimeEvent {
    return this.runtimeWorkUnits.appendRuntimeDiagnosticEvent(input);
  }

  listRuntimeEvents(workUnitId: string, options: ListRuntimeEventsOptions = {}): RuntimeEvent[] {
    return this.runtimeWorkUnits.listRuntimeEvents(workUnitId, options);
  }

  recordRuntimeHeartbeat(input: RecordRuntimeHeartbeatInput): RuntimeHeartbeat {
    return this.runtimeWorkUnits.recordRuntimeHeartbeat(input);
  }

  acquireRuntimeSemaphoreSlot(input: AcquireRuntimeSemaphoreSlotInput): RuntimeSemaphoreSlot | undefined {
    return this.runtimeSemaphores.acquireRuntimeSemaphoreSlot(input);
  }

  ensureRuntimeSemaphoreSlotForAttemptWithinTransaction(input: AcquireRuntimeSemaphoreSlotInput):
    ReturnType<SqliteRuntimeSemaphoreStore["ensureRuntimeSemaphoreSlotForAttemptWithinTransaction"]> {
    return this.runtimeSemaphores.ensureRuntimeSemaphoreSlotForAttemptWithinTransaction(input);
  }

  acquireRuntimeSemaphoreSlots(inputs: readonly AcquireRuntimeSemaphoreSlotInput[]): AcquireRuntimeSemaphoreSlotsResult {
    return this.runtimeSemaphores.acquireRuntimeSemaphoreSlots(inputs);
  }

  getRuntimeConcurrencyPolicy(workspaceId: string): import("../runtime-concurrency-policy.js").RuntimeConcurrencyPolicy | undefined {
    return this.runtimeConcurrencyPolicies.getRuntimeConcurrencyPolicy(workspaceId);
  }

  installRuntimeConcurrencyPolicy(input: import("../runtime-concurrency-policy.js").InstallRuntimeConcurrencyPolicyInput): import("../runtime-concurrency-policy.js").InstallRuntimeConcurrencyPolicyResult {
    return this.runtimeConcurrencyPolicies.installRuntimeConcurrencyPolicy(input);
  }

  getRuntimeRunQueueEntry(runId: string): ReturnType<RunStore["getRuntimeRunQueueEntry"]> {
    return this.runtimeRunQueue.getRuntimeRunQueueEntry(runId);
  }

  enqueueRuntimeRun(input: Parameters<RunStore["enqueueRuntimeRun"]>[0]): ReturnType<RunStore["enqueueRuntimeRun"]> {
    return this.runtimeRunQueue.enqueueRuntimeRun(input);
  }

  claimNextRuntimeRun(input: Parameters<RunStore["claimNextRuntimeRun"]>[0]): ReturnType<RunStore["claimNextRuntimeRun"]> {
    return this.runtimeRunQueue.claimNextRuntimeRun(input);
  }

  deferRuntimeQueuedRun(input: Parameters<RunStore["deferRuntimeQueuedRun"]>[0]): boolean {
    return this.runtimeRunQueue.deferRuntimeQueuedRun(input);
  }

  dispatchRuntimeQueuedRun(input: Parameters<RunStore["dispatchRuntimeQueuedRun"]>[0]): ReturnType<RunStore["dispatchRuntimeQueuedRun"]> {
    return this.runtimeRunQueue.dispatchRuntimeQueuedRun(input);
  }

  hasRuntimeRunQueueCustody(runId: string): boolean {
    return this.runtimeRunQueue.hasRuntimeRunQueueCustody(runId);
  }

  renewRuntimeSemaphoreSlotsForAttempt(fence: RuntimeAttemptFenceV1, renewal: RuntimeResourceRenewal): number {
    return this.runtimeSemaphores.renewRuntimeSemaphoreSlotsForAttempt(fence, renewal);
  }

  releaseRuntimeSemaphoreSlotsForAttempt(
    fence: RuntimeAttemptFenceV1,
    releasedAt: string,
    releaseReason: string,
  ): number {
    return this.runtimeSemaphores.releaseRuntimeSemaphoreSlotsForAttempt(fence, releasedAt, releaseReason);
  }

  expireRuntimeSemaphoreSlots(now: string): number {
    return this.runtimeSemaphores.expireRuntimeSemaphoreSlots(now);
  }

  listRuntimeSemaphoreSlots(options: ListRuntimeSemaphoreSlotsOptions = {}): RuntimeSemaphoreSlot[] {
    return this.runtimeSemaphores.listRuntimeSemaphoreSlots(options);
  }

  createArtifact(input: CreateRunArtifactInput): RunArtifact {
    return this.artifacts.createArtifact(input);
  }

  getArtifact(artifactId: string): RunArtifact | undefined {
    return this.artifacts.getArtifact(artifactId);
  }

  listArtifacts(runId: string): RunArtifact[] {
    return this.artifacts.listArtifacts(runId);
  }

  listMediaJobArtifacts(mediaJobId: string): RunArtifact[] {
    return this.artifacts.listMediaJobArtifacts(mediaJobId);
  }

  listExternalWorkArtifacts(externalWorkId: string): RunArtifact[] {
    return this.artifacts.listExternalWorkArtifacts(externalWorkId);
  }

  recoverStaleRuns(now: string): number {
    return this.runtimeRecovery.recoverStaleRuns(now);
  }

  hasPendingRunTerminalIntent(source: import("../host-operation-journal-types.js").HostOperationSource): boolean {
    return hasPendingRunTerminalIntent({ database: this.database }, source);
  }

  hasPendingRunSuspension(source: { readonly runId: string } & import("../runtime-supervisor-types.js").RuntimeAttemptFenceV1): boolean {
    return hasPendingRunSuspension({ database: this.database }, source);
  }

  recoverStaleChannelWorkflows(now: string): number {
    return this.runtimeRecovery.recoverStaleChannelWorkflows(now);
  }

  listStateTransitionEvents(options: ListStateTransitionEventsOptions = {}): StateTransitionEvent[] {
    return this.stateTransitions.listStateTransitionEvents(options);
  }

  recordStateTransitionEvent(input: CreateStateTransitionEventInput): StateTransitionEvent {
    return this.stateTransitions.recordStateTransitionEvent(input);
  }

  findStateTransitionByIdempotency(
    entityType: StateTransitionEvent["entityType"],
    entityId: string,
    idempotencyKey: string,
  ): StateTransitionEvent | undefined {
    return this.stateTransitions.findStateTransitionByIdempotency(entityType, entityId, idempotencyKey);
  }

  transitionTaskStatus(input: {
    readonly taskId: string;
    readonly expectedStatus?: TaskStatus;
    readonly event: TaskTransitionEvent;
    readonly actor: StateTransitionActor;
    readonly reason?: string;
    readonly idempotencyKey?: string;
    readonly now: string;
    readonly currentRunId?: string | null;
    readonly assigneeTeammateId?: string | null;
  }): TransitionResult<TaskStatus> {
    // Compose with approval-owned transactions without publishing the Task
    // status before its audit/idempotency fact, or committing a caller's work.
    this.database.exec("SAVEPOINT task_status_transition");
    try {
      const result = this.transitionTaskStatusWithinTransaction(input);
      this.database.exec("RELEASE task_status_transition");
      return result;
    } catch (error) {
      try {
        this.database.exec("ROLLBACK TO task_status_transition");
      } catch (rollbackError) {
        // RELEASE could commit unknown partial writes after a failed rollback.
        throw new AggregateError([error, rollbackError], "Task status transition rollback failed.", { cause: error });
      }
      try {
        this.database.exec("RELEASE task_status_transition");
      } catch (releaseError) {
        throw new AggregateError([error, releaseError], "Task status transition savepoint cleanup failed.", { cause: error });
      }
      throw error;
    }
  }

  private transitionTaskStatusWithinTransaction(input: Parameters<RunStore["transitionTaskStatus"]>[0]): TransitionResult<TaskStatus> {
    const task = this.getTask(input.taskId);
    if (!task) {
      return { ok: false, code: "stale_transition", currentStatus: input.expectedStatus ?? "cancelled" };
    }
    if (input.idempotencyKey) {
      const existing = this.findStateTransitionByIdempotency("task", input.taskId, input.idempotencyKey);
      if (existing) {
        return { ok: true, from: task.status, to: task.status, duplicate: true };
      }
    }

    const result = transitionTask({
      entityId: input.taskId,
      currentStatus: task.status,
      expectedStatus: input.expectedStatus,
      event: input.event,
      actor: input.actor,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
    });
    if (!result.ok) {
      return result;
    }

    const update = this.database
      .prepare(`
        UPDATE tasks
        SET
          status = ?,
          current_run_id = ?,
          assignee_teammate_id = ?,
          updated_at = ?
        WHERE id = ? AND status = ?
      `)
      .run(
        result.to,
        input.currentRunId === undefined ? task.currentRunId ?? null : input.currentRunId,
        input.assigneeTeammateId === undefined ? task.assigneeTeammateId ?? null : input.assigneeTeammateId,
        input.now,
        input.taskId,
        result.from,
      );
    if (Number(update.changes) === 0) {
      const current = this.getTask(input.taskId);
      return { ok: false, code: "stale_transition", currentStatus: current?.status ?? task.status };
    }

    this.recordStateTransitionEvent({
      workspaceId: task.workspaceId,
      entityType: "task",
      entityId: input.taskId,
      fromStatus: result.from,
      toStatus: result.to,
      event: input.event,
      actor: input.actor,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      createdAt: input.now,
    });
    return result;
  }

  transitionRunStatus(input: {
    readonly runId: string;
    readonly expectedStatus?: RunStatus;
    readonly event: RunTransitionEvent;
    readonly actor: StateTransitionActor;
    readonly reason?: string;
    readonly idempotencyKey?: string;
    readonly now: string;
    readonly startedAt?: string;
    readonly endedAt?: string | null;
    readonly summaryPath?: string | null;
    readonly errorMessage?: string | null;
  }): TransitionResult<RunStatus> {
    const result = this.runSessions.transitionRunStatus(input);
    if (result.ok && !result.duplicate) {
      const run = this.getRun(input.runId);
      if (result.to === "running") {
        this.recordRunSkillUsage(run, "started", input.now, input.reason);
      } else if (result.to === "succeeded" || result.to === "failed" || result.to === "cancelled") {
        this.recordRunSkillUsage(run, result.to, input.now, input.errorMessage ?? input.reason);
      }
    }
    return result;
  }

  acquireResourceLease(input: CreateResourceLeaseInput): ResourceLease | undefined {
    return this.resourceLeases.acquireResourceLease(input);
  }

  renewResourceLeasesForAttempt(fence: RuntimeAttemptFenceV1, renewal: RuntimeResourceRenewal): number {
    return this.resourceLeases.renewResourceLeasesForAttempt(fence, renewal);
  }

  releaseResourceLeasesForAttempt(
    fence: RuntimeAttemptFenceV1,
    releasedAt: string,
    releaseReason: string,
  ): number {
    return this.resourceLeases.releaseResourceLeasesForAttempt(fence, releasedAt, releaseReason);
  }

  releaseResourceLeasesForOwner(ownerType: ResourceLeaseOwnerLevelType, ownerId: string, releasedAt: string): number {
    return this.resourceLeases.releaseResourceLeasesForOwner(ownerType, ownerId, releasedAt);
  }

  releaseResourceLease(id: string, ownerType: ResourceLeaseOwnerLevelType, ownerId: string, releasedAt: string): number {
    return this.resourceLeases.releaseResourceLease(id, ownerType, ownerId, releasedAt);
  }

  expireResourceLeases(now: string): number {
    return this.resourceLeases.expireResourceLeases(now);
  }

  listResourceLeases(options: ListResourceLeasesOptions = {}): ResourceLease[] {
    return this.resourceLeases.listResourceLeases(options);
  }

  getBlockingResourceLease(resourceType: ResourceLease["resourceType"], resourceKey: string): ResourceLease | undefined {
    return this.resourceLeases.getBlockingResourceLease(resourceType, resourceKey);
  }

  getUserProfile(now: string): UserProfile {
    return this.userProfile.getUserProfile(now);
  }

  updateUserProfile(input: UpdateUserProfileInput, now: string): UserProfile {
    return this.userProfile.updateUserProfile(input, now);
  }

  getWorkspaceSettings(): WorkspaceSettings {
    return this.workspaceSettings.getWorkspaceSettings();
  }

  listWorkspaceIds(): readonly string[] {
    return this.database.prepare("SELECT id FROM workspaces ORDER BY id")
      .all()
      .map(row => readString(row, "id"));
  }

  updateWorkspaceSettings(input: UpdateWorkspaceSettingsInput, now: string): WorkspaceSettings {
    return this.workspaceSettings.updateWorkspaceSettings(input, now);
  }

  createChannelSession(input: CreateChannelSessionInput, now: string) { return this.channelSessions.create(input, now); }
  repairChannelSessionDirectory(channelId: string, branchId: string, now: string) {
    return this.channelSessions.repairDirectory(channelId, branchId, now);
  }
  getChannelSession(channelId: string, threadId: string) { return this.channelSessions.get(channelId, threadId); }
  listChannelSessions(channelId: string, options?: ListChannelSessionsOptions) { return this.channelSessions.list(channelId, options); }
  updateChannelSession(channelId: string, threadId: string, input: UpdateChannelSessionRequest, now: string) {
    return this.channelSessions.update(channelId, threadId, input, now);
  }

  createChannel(input: CreateChannelInput, now: string): Channel {
    const create = () => this.hasMigration(CHANNEL_SESSION_MIGRATION_VERSION)
      ? this.channelSessions.createChannel(input, now) : this.channelCore.createChannel(input, now);
    return input.workspaceBinding || input.boundPath ? this.withWorkspaceSnapshotFence(create) : create();
  }

  getChannel(id: string): Channel | undefined {
    return this.channelCore.getChannel(id);
  }

  listChannels(options: ListChannelsOptions = {}): Channel[] {
    return this.channelCore.listChannels(options);
  }

  updateChannel(id: string, input: ChannelUpdateInput, now: string): Channel | undefined {
    return this.withWorkspaceSnapshotFence(() => this.channelCore.updateChannel(id, input, now));
  }

  deleteChannel(id: string): boolean {
    return this.withWorkspaceSnapshotFence(() => {
      if (this.channelCore.getChannel(id)?.workspaceBinding?.mode === "managed_worktree") {
        throw new Error("Channel owns a managed worktree. Resolve its worktree and recovery snapshots before deleting the channel.");
      }
      return this.channelCore.deleteChannel(id);
    });
  }

  createChannelBranch(input: CreateChannelBranchInput, now: string): ChannelBranch {
    if (!input.conversationThread && !this.hasMigration(CHANNEL_SESSION_MIGRATION_VERSION)) return this.channelCore.createChannelBranch(input, now);
    if (this.hasMigration(CHANNEL_SESSION_MIGRATION_VERSION)) return this.channelSessions.registerDirectory(input, now);
    throw new Error("channel_branch_creation_unavailable");
  }

  getChannelBranch(id: string): ChannelBranch | undefined {
    return this.channelCore.getChannelBranch(id);
  }

  listChannelBranches(options: ListChannelBranchesOptions = {}): ChannelBranch[] {
    return this.channelCore.listChannelBranches(options);
  }

  updateChannelBranch(id: string, input: ChannelBranchUpdateInput, now: string): ChannelBranch | undefined {
    return this.hasMigration(CHANNEL_SESSION_MIGRATION_VERSION)
      ? this.channelSessions.updateLegacyBranch(id, input, now) : this.channelCore.updateChannelBranch(id, input, now);
  }

  deleteChannelBranch(id: string): boolean {
    return this.hasMigration(CHANNEL_SESSION_MIGRATION_VERSION)
      ? this.channelSessions.deleteLegacyBranch(id, new Date().toISOString()) : this.channelCore.deleteChannelBranch(id);
  }

  createChannelTeamEvidenceItem(input: CreateChannelTeamEvidenceItemInput, now: string): ChannelTeamEvidenceItem {
    return this.channelTeamEvidence.createChannelTeamEvidenceItem(input, now);
  }

  getChannelTeamEvidenceItem(id: string): ChannelTeamEvidenceItem | undefined {
    return this.channelTeamEvidence.getChannelTeamEvidenceItem(id);
  }

  listChannelTeamEvidenceItems(options: ListChannelTeamEvidenceItemsOptions): ChannelTeamEvidenceItem[] {
    return this.channelTeamEvidence.listChannelTeamEvidenceItems(options);
  }

  updateChannelTeamEvidenceItem(
    id: string,
    input: UpdateChannelTeamEvidenceItemInput,
    now: string,
  ): ChannelTeamEvidenceItem | undefined {
    return this.channelTeamEvidence.updateChannelTeamEvidenceItem(id, input, now);
  }

  listFoldedChannelTeamEvidenceForTurn(options: ListFoldedChannelTeamEvidenceForTurnOptions): FoldedExpertsReadModel {
    return this.channelTeamEvidence.listFoldedChannelTeamEvidenceForTurn(options);
  }

  createReliabilityIncident(input: CreateReliabilityIncidentInput, now: string): ReliabilityIncident {
    return this.channelTeamLifecycle.createReliabilityIncident(input, now);
  }

  listReliabilityIncidents(options: ListReliabilityIncidentsOptions = {}): ReliabilityIncident[] {
    return this.channelTeamLifecycle.listReliabilityIncidents(options);
  }

  createAvailabilityIncident(input: CreateAvailabilityIncidentInput, now: string): AvailabilityIncident {
    return this.channelTeamLifecycle.createAvailabilityIncident(input, now);
  }

  listAvailabilityIncidents(options: ListAvailabilityIncidentsOptions = {}): AvailabilityIncident[] {
    return this.channelTeamLifecycle.listAvailabilityIncidents(options);
  }

  createProviderRuntimeAvailabilityIncident(input: CreateProviderRuntimeAvailabilityIncidentInput, now: string): AvailabilityIncident {
    return this.channelTeamLifecycle.createProviderRuntimeAvailabilityIncident(input, now);
  }

  listAvailabilityIncidentCandidates(options: ListAvailabilityIncidentCandidatesOptions): AvailabilityIncidentCandidatePage {
    return this.channelTeamLifecycle.listAvailabilityIncidentCandidates(options);
  }

  createChannelTeamPattern(input: CreateChannelTeamPatternInput, now: string): ChannelTeamPattern {
    return this.channelTeamPatterns.createChannelTeamPattern(input, now);
  }

  getChannelTeamPattern(id: string): ChannelTeamPattern | undefined {
    return this.channelTeamPatterns.getChannelTeamPattern(id);
  }

  listChannelTeamPatterns(options: ListChannelTeamPatternsOptions): ChannelTeamPattern[] {
    return this.channelTeamPatterns.listChannelTeamPatterns(options);
  }

  listActiveChannelTeamProvisionalRules(options: ListActiveChannelTeamProvisionalRulesOptions): ChannelTeamPattern[] {
    return this.channelTeamPatterns.listActiveChannelTeamProvisionalRules(options);
  }

  updateChannelTeamPattern(
    id: string,
    input: UpdateChannelTeamPatternInput,
    now: string,
  ): ChannelTeamPattern | undefined {
    return this.channelTeamPatterns.updateChannelTeamPattern(id, input, now);
  }

  expireChannelTeamPatterns(now: string): number {
    return this.channelTeamPatterns.expireChannelTeamPatterns(now);
  }

  createChannelTeamSnapshot(input: CreateChannelTeamSnapshotInput, now: string): ChannelTeamSnapshot {
    return this.channelTeamSnapshots.createChannelTeamSnapshot(input, now);
  }

  getChannelTeamSnapshot(id: string): ChannelTeamSnapshot | undefined {
    return this.channelTeamSnapshots.getChannelTeamSnapshot(id);
  }

  listChannelTeamSnapshots(options: ListChannelTeamSnapshotsOptions): ChannelTeamSnapshot[] {
    return this.channelTeamSnapshots.listChannelTeamSnapshots(options);
  }

  createChannelTeamEvaluationRun(input: CreateChannelTeamEvaluationRunInput, now: string): ChannelTeamEvaluationRun {
    return this.channelTeamSnapshots.createChannelTeamEvaluationRun(input, now);
  }

  getChannelTeamEvaluationRun(id: string): ChannelTeamEvaluationRun | undefined {
    return this.channelTeamSnapshots.getChannelTeamEvaluationRun(id);
  }

  listChannelTeamEvaluationRuns(options: ListChannelTeamEvaluationRunsOptions): ChannelTeamEvaluationRun[] {
    return this.channelTeamSnapshots.listChannelTeamEvaluationRuns(options);
  }

  createTask(input: CreateTaskInput, now: string): Task {
    return this.tasks.createTask(input, now);
  }

  getTask(id: string): Task | undefined {
    return this.tasks.getTask(id);
  }

  listTasks(options: ListTasksOptions = {}): Task[] {
    return this.tasks.listTasks(options);
  }

  updateTask(id: string, input: TaskUpdateInput, now: string): Task | undefined {
    return this.tasks.updateTask(id, input, now);
  }

  deleteTask(id: string): boolean {
    return this.tasks.deleteTask(id);
  }

  createAiTeammate(input: CreateAiTeammateInput, now: string): AiTeammate {
    return this.aiTeammates.createAiTeammate(input, now);
  }

  getAiTeammate(id: string): AiTeammate | undefined {
    return this.aiTeammates.getAiTeammate(id);
  }

  listAiTeammates(options: ListAiTeammatesOptions = {}): AiTeammate[] {
    return this.aiTeammates.listAiTeammates(options);
  }

  readAiTeammates(options: ListAiTeammatesOptions = {}): AiTeammate[] {
    return this.aiTeammates.readAiTeammates(options);
  }

  updateAiTeammate(id: string, input: AiTeammateUpdateInput, now: string): AiTeammate | undefined {
    return this.aiTeammates.updateAiTeammate(id, input, now);
  }

  disableAiTeammate(id: string, now: string): AiTeammate | undefined {
    return this.aiTeammates.disableAiTeammate(id, now);
  }

  hardDeleteAiTeammate(id: string, input: HardDeleteAiTeammateInput, now: string): HardDeleteAiTeammateResult | undefined {
    return this.teammateCleanup.hardDeleteAiTeammate(id, input, now);
  }

  createCompanion(input: CreateCompanionInput, now: string): CompanionProfile {
    return this.companions.createCompanion(input, now);
  }

  getCompanion(id: string): CompanionProfile | undefined {
    return this.companions.getCompanion(id);
  }

  listCompanions(options: ListCompanionsOptions = {}): CompanionProfile[] {
    return this.companions.listCompanions(options);
  }

  updateCompanion(id: string, input: UpdateCompanionInput, now: string): CompanionProfile | undefined {
    return this.companions.updateCompanion(id, input, now);
  }

  disableCompanion(id: string, now: string): CompanionProfile | undefined {
    return this.companions.disableCompanion(id, now);
  }

  getCompanionState(companionId: string): CompanionState | undefined {
    return this.companions.getCompanionState(companionId);
  }

  listCompanionEvents(options: ListCompanionEventsOptions): CompanionEvent[] {
    return this.companions.listCompanionEvents(options);
  }

  listCompanionEventsPage(options: ListCompanionEventsOptions): CompanionEventPage {
    return this.companions.listCompanionEventsPage(options);
  }

  recordCompanionInteraction(input: RecordCompanionInteractionInput, now: string): RecordCompanionInteractionResult {
    return this.companions.recordCompanionInteraction(input, now);
  }

  recordCompanionEvent(input: RecordCompanionEventInput, now: string): CompanionEvent {
    return this.companions.recordCompanionEvent(input, now);
  }

  getAiCouncil(id: string): AiCouncil | undefined {
    return this.aiCouncils.getAiCouncil(id);
  }

  listAiCouncils(options: ListAiCouncilsOptions = {}): AiCouncil[] {
    return this.aiCouncils.listAiCouncils(options);
  }

  createAiCouncil(input: CreateAiCouncilInput, now: string): AiCouncil {
    return this.aiCouncils.createAiCouncil(input, now);
  }

  cloneAiCouncil(sourceCouncilId: string, input: CloneAiCouncilInput, now: string): AiCouncil {
    return this.aiCouncils.cloneAiCouncil(sourceCouncilId, input, now);
  }

  updateAiCouncil(id: string, input: UpdateAiCouncilInput, now: string): AiCouncil | undefined {
    return this.aiCouncils.updateAiCouncil(id, input, now);
  }

  getAiCouncilHealthReport(generatedAt: string, options: AiCouncilHealthReportOptions = {}): AiCouncilHealthReport {
    return this.aiCouncils.getAiCouncilHealthReport(generatedAt, options);
  }

  listAiCouncilMembers(councilId: string): AiCouncilMember[] {
    return this.aiCouncils.listAiCouncilMembers(councilId);
  }

  replaceAiCouncilMembers(
    councilId: string,
    members: readonly ReplaceAiCouncilMemberInput[],
    now: string,
  ): AiCouncilMember[] {
    return this.aiCouncils.replaceAiCouncilMembers(councilId, members, now);
  }

  getChannelCouncilPolicy(channelId: string): ChannelCouncilPolicy | undefined {
    return this.aiCouncils.getChannelCouncilPolicy(channelId);
  }

  upsertChannelCouncilPolicy(
    channelId: string,
    input: UpsertChannelCouncilPolicyInput,
    now: string,
  ): ChannelCouncilPolicy {
    return this.aiCouncils.upsertChannelCouncilPolicy(channelId, input, now);
  }

  getEffectiveChannelCouncil(channelId: string): EffectiveChannelCouncilProjection | undefined {
    return this.aiCouncils.getEffectiveChannelCouncil(channelId);
  }

  listTeammateChannelMemberships(teammateId: string): TeammateChannelMembership[] {
    return this.teammateAssociations.listTeammateChannelMemberships(teammateId);
  }

  replaceTeammateChannelMemberships(
    teammateId: string,
    memberships: readonly ReplaceTeammateChannelMembershipInput[],
    now: string,
  ): TeammateChannelMembership[] {
    return this.teammateAssociations.replaceTeammateChannelMemberships(teammateId, memberships, now);
  }

  listTeammateSkillBindings(teammateId: string): TeammateSkillBinding[] {
    return this.teammateAssociations.listTeammateSkillBindings(teammateId);
  }

  replaceTeammateSkillBindings(
    teammateId: string,
    bindings: readonly ReplaceTeammateSkillBindingInput[],
    now: string,
  ): TeammateSkillBinding[] {
    return this.teammateAssociations.replaceTeammateSkillBindings(teammateId, bindings, now);
  }

  listSkillRegistryEntries(options: ListSkillRegistryOptions = {}): SkillRegistryEntry[] {
    return this.skillRegistry.listSkillRegistryEntries(options);
  }

  getSkillRegistryEntry(id: string): SkillRegistryEntry | undefined {
    return this.skillRegistry.getSkillRegistryEntry(id);
  }

  listSkillSourceSnapshots(options: ListSkillSourceSnapshotOptions = {}): SkillSourceSnapshot[] {
    return this.skillRegistry.listSkillSourceSnapshots(options);
  }

  getSkillSourceSnapshot(skillId: string, options: Pick<ListSkillSourceSnapshotOptions, "reviewStatus" | "includeArchived"> = {}): SkillSourceSnapshot | undefined {
    return this.skillRegistry.getSkillSourceSnapshot(skillId, options);
  }

  getSkillSourceSnapshotById(id: string): SkillSourceSnapshot | undefined {
    return this.skillRegistry.getSkillSourceSnapshotById(id);
  }

  upsertSkillSourceSnapshot(input: CreateSkillSourceSnapshotInput, now: string): SkillSourceSnapshot {
    return this.skillRegistry.upsertSkillSourceSnapshot(input, now);
  }

  publishSkillSourceBatch(input: PublishSkillSourceBatchInput, now: string): PublishedSkillSourceBatch {
    return this.skillRegistry.publishSkillSourceBatch(input, now, this.skillPackTransactionDepth > 0);
  }

  archiveSkillSourceSnapshot(skillId: string, now: string): SkillSourceSnapshot | undefined {
    return this.skillRegistry.archiveSkillSourceSnapshot(skillId, now);
  }

  rollbackSkillSourceSnapshot(snapshotId: string, now: string): SkillSourceSnapshot | undefined {
    return this.skillRegistry.rollbackSkillSourceSnapshot(snapshotId, now);
  }

  getOfficialSkillSourceSubscription(): OfficialSkillSourceSubscription | undefined {
    return this.skillRegistry.getOfficialSkillSourceSubscription();
  }

  upsertOfficialSkillSourceSubscription(input: UpsertOfficialSkillSourceSubscriptionInput, now: string): OfficialSkillSourceSubscription {
    return this.skillRegistry.upsertOfficialSkillSourceSubscription(input, now);
  }

  getSkillSourceUpgradePolicy(now?: string): SkillSourceUpgradePolicy {
    return this.skillRegistry.getSkillSourceUpgradePolicy(now);
  }

  updateSkillSourceUpgradePolicy(input: UpdateSkillSourceUpgradePolicyInput, now: string): SkillSourceUpgradePolicy {
    return this.skillRegistry.updateSkillSourceUpgradePolicy(input, now);
  }

  upsertSkillSourceArtifact(input: CreateSkillSourceArtifactInput, now: string): SkillSourceArtifact {
    return this.skillRegistry.upsertSkillSourceArtifact(input, now);
  }

  getSkillSourceArtifact(id: string): SkillSourceArtifact | undefined {
    return this.skillRegistry.getSkillSourceArtifact(id);
  }

  listSkillSourceArtifacts(options: ListSkillSourceArtifactOptions = {}): SkillSourceArtifact[] {
    return this.skillRegistry.listSkillSourceArtifacts(options);
  }

  upsertSkillCompiledRuntimeView(input: CreateSkillCompiledRuntimeViewInput, now: string): SkillCompiledRuntimeViewRecord {
    return this.skillRegistry.upsertSkillCompiledRuntimeView(input, now);
  }

  getSkillCompiledRuntimeView(id: string): SkillCompiledRuntimeViewRecord | undefined {
    return this.skillRegistry.getSkillCompiledRuntimeView(id);
  }

  listSkillCompiledRuntimeViews(options: ListSkillCompiledRuntimeViewOptions = {}): SkillCompiledRuntimeViewRecord[] {
    return this.skillRegistry.listSkillCompiledRuntimeViews(options);
  }

  archiveSkillCompiledRuntimeView(id: string, now: string): SkillCompiledRuntimeViewRecord | undefined {
    return this.skillRegistry.archiveSkillCompiledRuntimeView(id, now);
  }

  createSkillRegressionRun(input: CreateSkillRegressionRunInput, now: string): SkillRegressionRun {
    return this.skillRegression.createSkillRegressionRun(input, now);
  }

  getSkillRegressionRun(id: string): SkillRegressionRun | undefined {
    return this.skillRegression.getSkillRegressionRun(id);
  }

  listSkillRegressionRuns(options: ListSkillRegressionRunsOptions = {}): SkillRegressionRun[] {
    return this.skillRegression.listSkillRegressionRuns(options);
  }

  createSkillImportDraft(input: CreateSkillImportDraftInput, now: string): SkillImportDraft {
    return this.skillRegistry.createSkillImportDraft(input, now);
  }

  getSkillImportDraft(id: string): SkillImportDraft | undefined {
    return this.skillRegistry.getSkillImportDraft(id);
  }

  publishSkillImportDraft(id: string, now: string): SkillRegistryEntry[] {
    return this.skillRegistry.publishSkillImportDraft(id, now);
  }

  publishSkillRevisionDraft(input: PublishSkillRevisionDraftInput, now: string): SkillRegistryEntry {
    return this.skillRegistry.publishSkillRevisionDraft(input, now);
  }

  getLearningReviewPolicy(...args: Parameters<LearningReviewStore["getLearningReviewPolicy"]>): ReturnType<LearningReviewStore["getLearningReviewPolicy"]> {
    return this.learningReviews.getLearningReviewPolicy(...args);
  }

  updateLearningReviewPolicy(...args: Parameters<LearningReviewStore["updateLearningReviewPolicy"]>): ReturnType<LearningReviewStore["updateLearningReviewPolicy"]> {
    return this.learningReviews.updateLearningReviewPolicy(...args);
  }

  enqueueLearningReview(...args: Parameters<LearningReviewStore["enqueueLearningReview"]>): ReturnType<LearningReviewStore["enqueueLearningReview"]> {
    return this.learningReviews.enqueueLearningReview(...args);
  }

  getLearningReviewJob(...args: Parameters<LearningReviewStore["getLearningReviewJob"]>): ReturnType<LearningReviewStore["getLearningReviewJob"]> {
    return this.learningReviews.getLearningReviewJob(...args);
  }

  listLearningReviewJobs(...args: Parameters<LearningReviewStore["listLearningReviewJobs"]>): ReturnType<LearningReviewStore["listLearningReviewJobs"]> {
    return this.learningReviews.listLearningReviewJobs(...args);
  }

  claimLearningReviewJob(...args: Parameters<LearningReviewStore["claimLearningReviewJob"]>): ReturnType<LearningReviewStore["claimLearningReviewJob"]> {
    return this.learningReviews.claimLearningReviewJob(...args);
  }

  reserveLearningReviewModelRequest(...args: Parameters<LearningReviewStore["reserveLearningReviewModelRequest"]>): ReturnType<LearningReviewStore["reserveLearningReviewModelRequest"]> {
    return this.learningReviews.reserveLearningReviewModelRequest(...args);
  }

  finishLearningReviewJob(...args: Parameters<LearningReviewStore["finishLearningReviewJob"]>): ReturnType<LearningReviewStore["finishLearningReviewJob"]> {
    return this.learningReviews.finishLearningReviewJob(...args);
  }

  cancelLearningReviewJob(...args: Parameters<LearningReviewStore["cancelLearningReviewJob"]>): ReturnType<LearningReviewStore["cancelLearningReviewJob"]> {
    return this.learningReviews.cancelLearningReviewJob(...args);
  }

  listSkillDefinitionRevisions(skillId: string, limit?: number): SkillDefinitionRevision[] {
    return this.skillRegistry.listSkillDefinitionRevisions(skillId, limit);
  }

  drainSkillDefinitionRevisionNotices(cwd: string, now: string, limit?: number): ControlPlaneEvent[] {
    return drainSkillDefinitionRevisionNotices({ database: this.database }, cwd, now,
      (input, at) => this.controlPlane.appendControlPlaneEventWithinTransaction(input, at), limit);
  }

  getSkillDefinitionRevision(skillId: string, revisionId?: string): SkillDefinitionRevision | undefined {
    return this.skillRegistry.getSkillDefinitionRevision(skillId, revisionId);
  }

  undoSkillDefinitionRevision(skillId: string, input: SkillDefinitionUndoRequest, now: string) {
    return this.skillRegistry.undoSkillDefinitionRevision(skillId, input, now);
  }

  archiveSkillRegistryEntry(id: string, now: string): SkillRegistryEntry | undefined {
    return this.skillRegistry.archiveSkillRegistryEntry(id, now);
  }

  hardDeleteSkillRegistryEntry(id: string): SkillHardDeleteResult {
    return this.skillRegistry.hardDeleteSkillRegistryEntry(id);
  }

  createSkillCandidate(input: CreateSkillCandidateInput, now: string): SkillCandidate {
    return this.skillCandidates.createSkillCandidate(input, now);
  }

  getSkillCandidate(id: string): SkillCandidate | undefined {
    return this.skillCandidates.getSkillCandidate(id);
  }

  listSkillCandidates(options: ListSkillCandidatesOptions = {}): SkillCandidate[] {
    return this.skillCandidates.listSkillCandidates(options);
  }

  listSkillCandidateReviewRecords(candidateId: string): SkillCandidateReviewRecord[] {
    return this.skillCandidates.listSkillCandidateReviewRecords(candidateId);
  }

  applySkillCandidateReviewAction(
    input: ApplySkillCandidateReviewActionInput,
    now: string,
  ): { readonly candidate: SkillCandidate; readonly action: SkillCandidateReviewRecord } {
    return this.skillCandidates.applySkillCandidateReviewAction(input, now);
  }

  markSkillCandidatePublished(candidateId: string, now: string): SkillCandidate {
    return this.skillCandidates.markSkillCandidatePublished(candidateId, now);
  }

  createProcedureObservation(input: CreateProcedureObservationInput, now: string): ProcedureObservation {
    return this.procedureObservations.createProcedureObservation(input, now);
  }

  getProcedureObservationByJobKey(jobKey: string, workspaceId?: string): ProcedureObservation | undefined {
    return this.procedureObservations.getProcedureObservationByJobKey(jobKey, workspaceId);
  }

  withProcedureObservationJobTransaction<T>(mutate: (events: Pick<RunStore, "appendControlPlaneEvent">) => T): T {
    if (Object.prototype.toString.call(mutate) === "[object AsyncFunction]") throw new TypeError("Procedure observation commits must be synchronous");
    return this.procedureObservations.withProcedureObservationJobTransaction(() => mutate({
      appendControlPlaneEvent: (input, now) => this.controlPlane.appendControlPlaneEventWithinTransaction(input, now),
    }));
  }

  listProcedureObservations(options: ListProcedureObservationsOptions = {}): ProcedureObservation[] {
    return this.procedureObservations.listProcedureObservations(options);
  }

  listProcedureObservationClusters(options: ListProcedureObservationClustersOptions = {}): ProcedureObservationCluster[] {
    return this.procedureObservations.listProcedureObservationClusters(options);
  }

  getProcedureObservationCluster(id: string, workspaceId?: string): ProcedureObservationCluster | undefined {
    return this.procedureObservations.getProcedureObservationCluster(id, workspaceId);
  }

  createCandidateGenerationDecision(input: CreateCandidateGenerationDecisionInput, now: string): CandidateGenerationDecision {
    return this.procedureObservations.createCandidateGenerationDecision(input, now);
  }

  listCandidateGenerationDecisions(options: ListCandidateGenerationDecisionsOptions = {}): CandidateGenerationDecision[] {
    return this.procedureObservations.listCandidateGenerationDecisions(options);
  }

  appendSkillUsageEvent(input: CreateSkillUsageEventInput, now: string): SkillUsageEvent {
    return this.skillUsage.appendSkillUsageEvent(input, now);
  }

  listSkillUsageEvents(options: ListSkillUsageEventsOptions = {}): SkillUsageEvent[] {
    return this.skillUsage.listSkillUsageEvents(options);
  }

  listSkillUsageStats(options: ListSkillUsageStatsOptions = {}): SkillUsageStats[] {
    return this.skillUsage.listSkillUsageStats(options);
  }

  private recordRunSkillUsage(
    run: RunSession | undefined,
    kind: Extract<SkillUsageEventKind, "selected" | "started" | "succeeded" | "failed" | "cancelled">,
    now: string,
    reason?: string | null,
  ): void {
    if (!run?.selectedSkillId || run.status === "yielded") {
      return;
    }
    this.skillUsage.appendSkillUsageEvent({
      skillId: run.selectedSkillId,
      runId: run.id,
      teammateId: run.teammateId,
      channelId: run.channelId,
      kind,
      reason: reason ?? undefined,
    }, now);
  }

  listTeammateMemoryScopes(teammateId: string): TeammateMemoryScope[] {
    return this.teammateAssociations.listTeammateMemoryScopes(teammateId);
  }

  replaceTeammateMemoryScopes(
    teammateId: string,
    scopes: readonly ReplaceTeammateMemoryScopeInput[],
    now: string,
  ): TeammateMemoryScope[] {
    return this.teammateAssociations.replaceTeammateMemoryScopes(teammateId, scopes, now);
  }

  createMemoryConsolidationJob(input: CreateMemoryConsolidationJobInput, now: string): MemoryConsolidationJob {
    return this.memoryConsolidation.createMemoryConsolidationJob(input, now);
  }

  getMemoryConsolidationJob(id: string): MemoryConsolidationJob | undefined {
    return this.memoryConsolidation.getMemoryConsolidationJob(id);
  }

  listMemoryConsolidationJobs(options: ListMemoryConsolidationJobsOptions = {}): MemoryConsolidationJob[] {
    return this.memoryConsolidation.listMemoryConsolidationJobs(options);
  }

  updateMemoryConsolidationJob(id: string, input: UpdateMemoryConsolidationJobInput, now: string): MemoryConsolidationJob | undefined {
    return this.memoryConsolidation.updateMemoryConsolidationJob(id, input, now);
  }

  createMemoryObject(input: CreateMemoryObjectInput, now: string): MemoryObject {
    return writeMemoryWithSearchIndex(this.database, () => this.memoryObjects.createMemoryObject(input, now));
  }

  getMemoryObject(id: string): MemoryObject | undefined {
    return this.memoryObjects.getMemoryObject(id);
  }

  listMemoryObjects(options: ListMemoryObjectsOptions = {}): MemoryObject[] {
    return this.memoryObjects.listMemoryObjects(options);
  }

  updateMemoryObject(id: string, input: MemoryObjectUpdateInput, now: string): MemoryObject | undefined {
    return writeMemoryWithSearchIndex(this.database, () => this.memoryObjects.updateMemoryObject(id, input, now));
  }

  getMemorySelfImprovingMetadata(memoryId: string): MemorySelfImprovingMetadata | undefined {
    return this.memoryObjects.getMemorySelfImprovingMetadata(memoryId);
  }

  upsertMemorySelfImprovingMetadata(input: UpsertMemorySelfImprovingMetadataInput): MemorySelfImprovingMetadata {
    return this.memoryObjects.upsertMemorySelfImprovingMetadata(input);
  }

  listMemorySelfImprovingMetadata(options: ListMemorySelfImprovingMetadataOptions = {}): MemorySelfImprovingMetadata[] {
    return this.memoryObjects.listMemorySelfImprovingMetadata(options);
  }

  getMemoryReviewPolicy(workspaceId = DEFAULT_WORKSPACE_ID): MemoryReviewPolicy {
    return this.memoryReviews.getMemoryReviewPolicy(workspaceId);
  }

  updateMemoryReviewPolicy(input: MemoryReviewPolicyUpdateInput, now: string): MemoryReviewPolicy {
    return this.memoryReviews.updateMemoryReviewPolicy(input, now);
  }

  recordMemoryReviewDecision(input: CreateMemoryReviewDecisionInput, now: string): MemoryReviewDecision {
    return this.memoryReviews.recordMemoryReviewDecision(input, now);
  }

  getLatestMemoryReviewDecision(memoryId: string): MemoryReviewDecision | undefined {
    return this.memoryReviews.getLatestMemoryReviewDecision(memoryId);
  }

  listMemoryPromotionInbox(options: ListMemoryPromotionInboxOptions = {}): MemoryPromotionInboxItem[] {
    return this.memoryReviews.listMemoryPromotionInbox(options);
  }

  applyMemoryReviewAction(input: ApplyMemoryReviewActionInput, now: string): { readonly memory: MemoryObject; readonly action: MemoryReviewActionRecord } {
    return this.memoryReviews.applyMemoryReviewAction(input, now);
  }

  listMemoryWikiSources(...args: Parameters<MemoryWikiStore["listMemoryWikiSources"]>): ReturnType<MemoryWikiStore["listMemoryWikiSources"]> {
    return this.memoryWiki.listMemoryWikiSources(...args);
  }
  listMemoryWikiDecisions(...args: Parameters<MemoryWikiStore["listMemoryWikiDecisions"]>): ReturnType<MemoryWikiStore["listMemoryWikiDecisions"]> {
    return this.memoryWiki.listMemoryWikiDecisions(...args);
  }

  getMemoryWikiGeneration(...args: Parameters<MemoryWikiStore["getMemoryWikiGeneration"]>): ReturnType<MemoryWikiStore["getMemoryWikiGeneration"]> {
    return this.memoryWiki.getMemoryWikiGeneration(...args);
  }

  beginMemoryWikiGeneration(...args: Parameters<MemoryWikiStore["beginMemoryWikiGeneration"]>): ReturnType<MemoryWikiStore["beginMemoryWikiGeneration"]> {
    return this.memoryWiki.beginMemoryWikiGeneration(...args);
  }

  publishMemoryWikiGeneration(...args: Parameters<MemoryWikiStore["publishMemoryWikiGeneration"]>): ReturnType<MemoryWikiStore["publishMemoryWikiGeneration"]> {
    return this.memoryWiki.publishMemoryWikiGeneration(...args);
  }

  getMemoryWikiHumanBlock(...args: Parameters<MemoryWikiStore["getMemoryWikiHumanBlock"]>): ReturnType<MemoryWikiStore["getMemoryWikiHumanBlock"]> {
    return this.memoryWiki.getMemoryWikiHumanBlock(...args);
  }

  updateMemoryWikiHumanBlock(...args: Parameters<MemoryWikiStore["updateMemoryWikiHumanBlock"]>): ReturnType<MemoryWikiStore["updateMemoryWikiHumanBlock"]> {
    return this.memoryWiki.updateMemoryWikiHumanBlock(...args);
  }

  getMemorySemanticPolicy(...args: Parameters<MemoryDerivativeStore["getMemorySemanticPolicy"]>): ReturnType<MemoryDerivativeStore["getMemorySemanticPolicy"]> {
    return this.memoryDerivatives.getMemorySemanticPolicy(...args);
  }

  updateMemorySemanticPolicy(...args: Parameters<MemoryDerivativeStore["updateMemorySemanticPolicy"]>): ReturnType<MemoryDerivativeStore["updateMemorySemanticPolicy"]> {
    return this.memoryDerivatives.updateMemorySemanticPolicy(...args);
  }

  listMemoryDerivativeSources(...args: Parameters<MemoryDerivativeStore["listMemoryDerivativeSources"]>): ReturnType<MemoryDerivativeStore["listMemoryDerivativeSources"]> {
    return this.memoryDerivatives.listMemoryDerivativeSources(...args);
  }

  getMemoryDerivativeSource(...args: Parameters<MemoryDerivativeStore["getMemoryDerivativeSource"]>): ReturnType<MemoryDerivativeStore["getMemoryDerivativeSource"]> {
    return this.memoryDerivatives.getMemoryDerivativeSource(...args);
  }

  listMemoryDerivativeChanges(...args: Parameters<MemoryDerivativeStore["listMemoryDerivativeChanges"]>): ReturnType<MemoryDerivativeStore["listMemoryDerivativeChanges"]> {
    return this.memoryDerivatives.listMemoryDerivativeChanges(...args);
  }

  getMemoryDerivativeSequence(...args: Parameters<MemoryDerivativeStore["getMemoryDerivativeSequence"]>): ReturnType<MemoryDerivativeStore["getMemoryDerivativeSequence"]> {
    return this.memoryDerivatives.getMemoryDerivativeSequence(...args);
  }

  getMemorySemanticGeneration(...args: Parameters<MemoryDerivativeStore["getMemorySemanticGeneration"]>): ReturnType<MemoryDerivativeStore["getMemorySemanticGeneration"]> {
    return this.memoryDerivatives.getMemorySemanticGeneration(...args);
  }

  beginMemorySemanticGeneration(...args: Parameters<MemoryDerivativeStore["beginMemorySemanticGeneration"]>): ReturnType<MemoryDerivativeStore["beginMemorySemanticGeneration"]> {
    return this.memoryDerivatives.beginMemorySemanticGeneration(...args);
  }

  advanceMemorySemanticGeneration(...args: Parameters<MemoryDerivativeStore["advanceMemorySemanticGeneration"]>): ReturnType<MemoryDerivativeStore["advanceMemorySemanticGeneration"]> {
    return this.memoryDerivatives.advanceMemorySemanticGeneration(...args);
  }
  advanceMemorySemanticScan(...args: Parameters<MemoryDerivativeStore["advanceMemorySemanticScan"]>): ReturnType<MemoryDerivativeStore["advanceMemorySemanticScan"]> {
    return this.memoryDerivatives.advanceMemorySemanticScan(...args);
  }

  recallMemory(input: MemoryRecallRequest): MemoryRecallResult {
    return this.memoryRetrieval.recallMemory(input);
  }

  getEligibleMemoryIdsForRecall(input: MemoryRecallRequest, memoryIds: readonly string[]): readonly string[] {
    return this.memoryRetrieval.getEligibleMemoryIdsForRecall(input, memoryIds);
  }

  recordUsedMemoryEvent(input: CreateUsedMemoryEventInput, now: string): UsedMemoryEvent {
    return this.memoryRetrieval.recordUsedMemoryEvent(input, now);
  }

  listUsedMemoryEvents(options: ListUsedMemoryEventsOptions = {}): UsedMemoryEvent[] {
    return this.memoryRetrieval.listUsedMemoryEvents(options);
  }

  upsertGovernanceNotification(input: CreateGovernanceNotificationInput, now: string): UpsertGovernanceNotificationResult {
    return this.governanceNotifications.upsertGovernanceNotification(input, now);
  }

  getGovernanceNotification(id: string): GovernanceNotification | undefined {
    return this.governanceNotifications.getGovernanceNotification(id);
  }

  listGovernanceNotifications(options: ListGovernanceNotificationsOptions = {}): GovernanceNotification[] {
    return this.governanceNotifications.listGovernanceNotifications(options);
  }

  updateGovernanceNotificationDelivery(id: string, input: UpdateGovernanceNotificationDeliveryInput, now: string): GovernanceNotification | undefined {
    return this.governanceNotifications.updateGovernanceNotificationDelivery(id, input, now);
  }

  markGovernanceNotificationSeen(id: string, now: string): GovernanceNotification | undefined {
    return this.governanceNotifications.markGovernanceNotificationSeen(id, now);
  }

  dismissGovernanceNotification(id: string, now: string): GovernanceNotification | undefined {
    return this.governanceNotifications.dismissGovernanceNotification(id, now);
  }

  resolveGovernanceNotificationByDedupeKey(workspaceId: string, dedupeKey: string, now: string): GovernanceNotification | undefined {
    return this.governanceNotifications.resolveGovernanceNotificationByDedupeKey(workspaceId, dedupeKey, now);
  }

  getGovernanceNotificationSummary(workspaceId = DEFAULT_WORKSPACE_ID, generatedAt?: string): GovernanceNotificationSummary {
    return this.governanceNotifications.getGovernanceNotificationSummary(workspaceId, generatedAt);
  }

  getOrCreateTeammateDirectThread(teammateId: string, now: string): TeammateDirectThread {
    return this.teammateDirect.getOrCreateTeammateDirectThread(teammateId, now);
  }

  listTeammateDirectThreads(
    options?: import("../workspace-types.js").ListTeammateDirectThreadsOptions,
  ): TeammateDirectThread[] {
    return this.teammateDirect.listTeammateDirectThreads(options);
  }

  updateTeammateDirectThreadWorkspace(threadId: string, workspaceBinding: DirectWorkspaceBinding | null, now: string): TeammateDirectThread | undefined {
    return this.withWorkspaceSnapshotFence(() => this.teammateDirect.updateTeammateDirectThreadWorkspace(threadId, workspaceBinding, now));
  }

  listTeammateDirectMessages(options: ListTeammateDirectMessagesOptions): TeammateDirectMessage[] {
    return this.teammateDirect.listTeammateDirectMessages(options);
  }

  listTeammateDirectMessagesPage(options: ListTeammateDirectMessagesOptions): TeammateDirectMessageListPage {
    return this.teammateDirect.listTeammateDirectMessagesPage(options);
  }

  getTeammateDirectMessage(id: string): TeammateDirectMessage | undefined {
    return this.teammateDirect.getTeammateDirectMessage(id);
  }

  createTeammateDirectMessage(input: CreateTeammateDirectMessageInput, now: string): TeammateDirectMessage {
    return this.teammateDirect.createTeammateDirectMessage(input, now);
  }

  getTeammateDirectMessageRuntimeObservation(
    scope: import("../teammate-direct-message-runtime-types.js").TeammateDirectMessageRuntimeScope,
  ): import("../teammate-direct-message-runtime-types.js").TeammateDirectMessageRuntimeObservation | undefined {
    return new SqliteTeammateDirectMessageRuntimeStore({ database: this.database }, this).observe(scope);
  }

  commitTeammateDirectMessageRuntime(
    input: import("../teammate-direct-message-runtime-types.js").CommitTeammateDirectMessageRuntimeInput,
    now: string,
  ): import("../teammate-direct-message-runtime-types.js").CommitTeammateDirectMessageRuntimeResult {
    return new SqliteTeammateDirectMessageRuntimeStore({ database: this.database }, this).commit(input, now);
  }

  acceptTeammateDirectMessage(input: CreateTeammateDirectMessageInput & { readonly idempotencyKey: string; readonly requestFingerprint: string },
    now: string): { readonly message: TeammateDirectMessage; readonly created: boolean } {
    return new SqliteTeammateDirectSubmissionStore({ database: this.database }, this.teammateDirect).accept(input, now);
  }

  getTeammateDirectMessageByIdempotencyKey(teammateId: string, key: string): TeammateDirectMessage | undefined {
    return new SqliteTeammateDirectSubmissionStore({ database: this.database }, this.teammateDirect).get(teammateId, key);
  }

  updateTeammateDirectMessageRuntime(
    id: string,
    input: {
      readonly body?: string;
      readonly status?: TeammateDirectMessage["status"];
      readonly errorMessage?: string | null;
      readonly linkedRunId?: string | null;
    },
    now: string,
  ): TeammateDirectMessage | undefined {
    return this.teammateDirect.updateTeammateDirectMessageRuntime(id, input, now);
  }

  createTeammateDirectLinkPreview(input: CreateTeammateDirectLinkPreviewInput, now: string): TeammateDirectLinkPreview {
    return this.teammateDirect.createTeammateDirectLinkPreview(input, now);
  }

  getTeammateDirectLinkPreview(id: string): TeammateDirectLinkPreview | undefined {
    return this.teammateDirect.getTeammateDirectLinkPreview(id);
  }

  listTeammateDirectLinkPreviews(options: ListTeammateDirectLinkPreviewsOptions): TeammateDirectLinkPreview[] {
    return this.teammateDirect.listTeammateDirectLinkPreviews(options);
  }

  updateTeammateDirectLinkPreview(id: string, input: UpdateTeammateDirectLinkPreviewInput, now: string): TeammateDirectLinkPreview | undefined {
    return this.teammateDirect.updateTeammateDirectLinkPreview(id, input, now);
  }

  createTeammateDirectReplyIntervention(input: CreateTeammateDirectReplyInterventionInput, now: string): TeammateDirectReplyIntervention {
    return this.teammateDirect.createTeammateDirectReplyIntervention(input, now);
  }

  getTeammateDirectReplyIntervention(interventionId: string): TeammateDirectReplyIntervention | undefined {
    return this.teammateDirect.getTeammateDirectReplyIntervention(interventionId);
  }

  listTeammateDirectReplyInterventions(options: ListTeammateDirectReplyInterventionsOptions = {}): TeammateDirectReplyIntervention[] {
    return this.teammateDirect.listTeammateDirectReplyInterventions(options);
  }

  updateTeammateDirectReplyInterventionStatus(input: UpdateTeammateDirectReplyInterventionStatusInput): TeammateDirectReplyIntervention | undefined {
    return this.teammateDirect.updateTeammateDirectReplyInterventionStatus(input);
  }

  cancelTeammateDirectReplyIntervention(interventionId: string, now: string, reason?: string): TeammateDirectReplyIntervention | undefined {
    return this.teammateDirect.cancelTeammateDirectReplyIntervention(interventionId, now, reason);
  }

  createTeammatePrivateAttachment(input: CreateTeammatePrivateAttachmentInput): TeammatePrivateAttachment {
    return this.teammateDirect.createTeammatePrivateAttachment(input);
  }

  getTeammatePrivateAttachment(id: string): TeammatePrivateAttachment | undefined {
    return this.teammateDirect.getTeammatePrivateAttachment(id);
  }

  listTeammatePrivateAttachments(options: ListTeammatePrivateAttachmentsOptions): TeammatePrivateAttachment[] {
    return this.teammateDirect.listTeammatePrivateAttachments(options);
  }

  deleteTeammatePrivateAttachment(id: string): boolean {
    return this.teammateDirect.deleteTeammatePrivateAttachment(id);
  }

  saveConversationVisualization(input: Parameters<RunStore["saveConversationVisualization"]>[0]): ReturnType<RunStore["saveConversationVisualization"]> {
    return saveConversationVisualization(this.database, this, input);
  }

  getConversationVisualization(artifactId: string): ReturnType<RunStore["getConversationVisualization"]> {
    return getConversationVisualization(this.database, artifactId);
  }

  getConversationVisualizationChunk(artifactId: string, offset: number): ReturnType<RunStore["getConversationVisualizationChunk"]> {
    return getConversationVisualizationChunk(this.database, artifactId, offset);
  }

  listUnpublishedNormalNarrationRunIds(afterRunId: string, limit: number): string[] {
    return this.database.prepare(`SELECT DISTINCT run.id FROM run_sessions AS run
      JOIN ling_threads AS thread ON thread.id = run.thread_id
      JOIN ling_turn_runs AS link ON link.run_id = run.id
      JOIN ling_turns AS turn ON turn.id = link.turn_id AND turn.thread_id = thread.id
      JOIN conversation_items AS source ON source.id = turn.source_item_id AND source.kind = 'user_message'
      WHERE thread.kind = 'conversation' AND run.status IN ('succeeded', 'failed', 'cancelled')
        AND run.id > ? AND NOT EXISTS (SELECT 1 FROM conversation_items AS item WHERE item.id = 'narration:' || run.id)
      ORDER BY run.id LIMIT ?`).all(afterRunId, Number.isSafeInteger(limit) && limit > 0 ? Math.min(200, limit) : 100)
      .map(row => String(row.id));
  }

  publishNormalRunNarration(runId: string, now: string): import("../normal-run-narration-types.js").PublishNormalRunNarrationResult {
    return publishNormalRunNarration({ database: this.database }, {
      store: this, cwd: this.paths.cwd,
      appendItem: (input, timestamp) => this.conversationItems.appendConversationItemWithinTransaction(input, timestamp),
      appendEvent: (input, timestamp) => this.controlPlane.appendControlPlaneEventWithinTransaction(input, timestamp),
    }, runId, now);
  }

  appendConversationItem(
    input: import("../conversation-item-store-types.js").AppendConversationItem,
    now: string,
  ): import("@ling-stack/contracts").ConversationItemV1 {
    return this.conversationItems.appendConversationItem(input, now);
  }

  appendConversationUserTurn(
    input: import("../conversation-turn-ingest-types.js").AppendConversationUserTurnInput,
    now: string,
  ): import("../conversation-turn-ingest-types.js").AppendConversationUserTurnResult {
    const target = input.workItemTarget;
    if (!target) return this.conversationTurnIngest.appendUserTurn(input, now);

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const item = this.workItems.getWorkItem(target.workItemId);
      const owningChannel = item?.workflowId ? this.getChannelWorkflow(item.workflowId)?.channelId : item?.channelId;
      if (!item || !input.channelId || owningChannel !== input.channelId
        || item.channelId && item.channelId !== input.channelId) {
        throw new Error("work_item_target_unavailable");
      }
      if (input.dispatch) throw new Error("work_item_target_dispatch_conflict");
      const result = this.conversationTurnIngest.appendUserTurnWithinTransaction({
        ...input, domainRefs: [...(input.domainRefs ?? []), { type: "work_item", id: item.id }],
      }, now);
      const source = { type: "conversation_item", id: result.item.id, revision: String(result.item.revision) };
      const evidence = this.workItemEvidence.appendWithinTransaction({
        workItemId: item.id,
        expectedWorkItemRevision: target.expectedRevision,
        idempotencyKey: `channel-input:${result.item.id}`,
        actorId: "local-user",
        subjectRevision: String(target.expectedRevision),
        kind: "evidence_ref",
        content: "Channel message",
        visibility: "owner",
        sourceRefs: [source],
      }, now, { cwd: this.paths.cwd, store: this.controlPlane });
      if (!evidence) throw new Error("work_item_target_stale");
      if (!result.idempotentReplay) {
        const completed = this.lingTurns.transitionLingTurnStatus({
          turnId: result.turnId, expectedStatus: "open", event: "succeed",
          actor: "system", reason: "work_item_source_recorded", now,
        });
        if (!completed.ok) throw new Error("work_item_input_completion_conflict");
      }
      this.database.exec("COMMIT");
      return {
        ...result, workItemInput: {
          workItemId: item.id, evidenceId: evidence.entry.id, acceptedRevision: target.expectedRevision, sourceItemId: result.item.id,
        },
        ...(evidence.event ? { workItemInputEvent: evidence.event } : {}),
      };
    } catch (error) {
      rollbackOwnedSqliteTransaction(this.database);
      throw error;
    }
  }

  getConversationItem(id: string): import("@ling-stack/contracts").ConversationItemV1 | undefined {
    return this.conversationItems.getConversationItem(id);
  }

  appendConversationUserTurnWithAcceptedSnapshot(
    input: import("../conversation-accepted-input-types.js").AppendConversationAcceptedInput,
    capture: import("../conversation-accepted-input-types.js").CaptureConversationAcceptedInput,
    now: string,
  ): import("../conversation-accepted-input-types.js").AppendConversationAcceptedInputResult {
    return this.conversationAcceptedInput.append(input, capture, now);
  }

  getConversationAcceptedInputSnapshot(sourceItemId: string): import("../conversation-accepted-input-types.js").ConversationAcceptedInputSnapshot | undefined {
    return this.conversationAcceptedInput.get(sourceItemId);
  }

  appendTeammateDirectUserTurnWithInputSnapshot(input: Parameters<RunStore["appendTeammateDirectUserTurnWithInputSnapshot"]>[0], now: string) {
    return this.teammateDirectInput.append(input, now);
  }

  getTeammateDirectInputSnapshot(sourceItemId: string, teammateId: string) {
    return this.teammateDirectInput.get(sourceItemId, teammateId);
  }

  createNormalConversationFork(input: import("../normal-conversation-fork-types.js").CreateNormalConversationFork,
    capture: import("../normal-conversation-fork-types.js").CaptureNormalConversationFork, now: string): import("../normal-conversation-fork-types.js").CreateNormalConversationForkResult {
    return new SqliteNormalConversationForkStore({ database: this.database }, this).create(input, capture, now);
  }

  getNormalConversationForkSeed(childThreadId: string): import("../normal-conversation-fork-types.js").NormalConversationForkSeed | undefined {
    return new SqliteNormalConversationForkStore({ database: this.database }, this).get(childThreadId);
  }

  saveConversationPreparedInput(input: Parameters<RunStore["saveConversationPreparedInput"]>[0], now: string) {
    return this.conversationPreparedInput.save(input, now);
  }

  getConversationPreparedInput(sourceItemId: string, stage: Parameters<RunStore["getConversationPreparedInput"]>[1]) {
    return this.conversationPreparedInput.get(sourceItemId, stage);
  }

  createUserInputRequest(input: Parameters<RunStore["createUserInputRequest"]>[0], now: string) {
    return this.userInput.create(input, now);
  }

  getUserInputRequest(threadId: string, requestId: string) {
    return this.userInput.get(threadId, requestId);
  }

  readUserInputTranscript(input: Parameters<RunStore["readUserInputTranscript"]>[0]) {
    return this.userInputTranscript.read(input);
  }

  findRequiredUserInputForAttempt(input: Parameters<RunStore["findRequiredUserInputForAttempt"]>[0]) {
    return this.userInput.findRequired(input);
  }

  submitUserInputAnswer(input: Parameters<RunStore["submitUserInputAnswer"]>[0], now: string) {
    return this.userInput.submit(input, now);
  }

  cancelUserInputRequest(input: Parameters<RunStore["cancelUserInputRequest"]>[0], now: string) {
    return this.userInput.cancel(input, now);
  }

  listPendingUserInputDeliveries(options: Parameters<RunStore["listPendingUserInputDeliveries"]>[0]) {
    return this.userInput.listPending(options);
  }

  commitUserInputYield(input: Parameters<RunStore["commitUserInputYield"]>[0], now: string) {
    return this.userInputWait.commit(input, now);
  }

  getUserInputWait(threadId: string, requestId: string) {
    return this.userInputWait.get(threadId, requestId);
  }

  getUserInputDelivery(threadId: string, deliveryId: string) {
    return this.userInputDelivery.get(threadId, deliveryId);
  }

  getUserInputContinuationSeed(threadId: string, deliveryId: string) {
    return this.userInputDelivery.getSeed(threadId, deliveryId);
  }

  listDueUserInputDeliveries(input: Parameters<RunStore["listDueUserInputDeliveries"]>[0], now: string) {
    return this.userInputDelivery.listDue(input, now);
  }
  listUserInputDispatchCandidates(input: Parameters<RunStore["listUserInputDispatchCandidates"]>[0], now: string) {
    return this.userInputDelivery.listDispatchCandidates(input, now);
  }

  claimUserInputDelivery(input: Parameters<RunStore["claimUserInputDelivery"]>[0], now: string) {
    return this.userInputDelivery.claim(input, now);
  }

  retryUserInputDelivery(input: Parameters<RunStore["retryUserInputDelivery"]>[0], now: string) {
    return this.userInputDelivery.retry(input, now);
  }

  saveUserInputContinuationPreparation(input: Parameters<RunStore["saveUserInputContinuationPreparation"]>[0], now: string) {
    return this.userInputPreparation.save(input, now);
  }
  getUserInputContinuationPreparation(threadId: string, deliveryId: string, stage: Parameters<RunStore["getUserInputContinuationPreparation"]>[2]) {
    return this.userInputPreparation.get(threadId, deliveryId, stage);
  }
  admitUserInputContinuation(input: Parameters<RunStore["admitUserInputContinuation"]>[0], now: string) {
    return this.userInputContinuation.admit(input, now);
  }
  getUserInputContinuationBinding(threadId: string, deliveryId: string) {
    return this.userInputContinuation.getBinding(threadId, deliveryId);
  }
  acknowledgeUserInputContinuation(input: Parameters<RunStore["acknowledgeUserInputContinuation"]>[0], now: string) {
    return this.userInputContinuation.acknowledge(input, now);
  }
  getUserInputContinuationReceipt(threadId: string, deliveryId: string) {
    return this.userInputContinuation.getReceipt(threadId, deliveryId);
  }
  failUserInputContinuationStartup(input: Parameters<RunStore["failUserInputContinuationStartup"]>[0], now: string) {
    return this.userInputContinuation.failStartup(input, now);
  }
  claimUserInputContinuationRecovery(input: Parameters<RunStore["claimUserInputContinuationRecovery"]>[0], now: string) {
    return this.userInputPrestartRecovery.claim(input, now);
  }
  renewUserInputContinuationLease(input: Parameters<RunStore["renewUserInputContinuationLease"]>[0], now: string) {
    return this.userInputPrestartRecovery.renew(input, now);
  }
  deferUserInputContinuationRecovery(input: Parameters<RunStore["deferUserInputContinuationRecovery"]>[0], now: string) {
    return this.userInputPrestartRecovery.defer(input, now);
  }
  recoverUserInputContinuationPrestart(input: Parameters<RunStore["recoverUserInputContinuationPrestart"]>[0]) {
    return this.userInputPrestartRecovery.recover(input);
  }
  publishUserInputContinuationRunCreated(input: Parameters<RunStore["publishUserInputContinuationRunCreated"]>[0], now: string) {
    return this.userInputPrestartRecovery.publishRunCreated(input, now);
  }

  cancelUserInputWait(input: Parameters<RunStore["cancelUserInputWait"]>[0], now: string) {
    return this.userInputWaitCancellation.cancel(input, now);
  }

  getEffectiveConversationItem(id: string): import("@ling-stack/contracts").ConversationItemV1 | undefined {
    return this.conversationItems.getEffectiveConversationItem(id);
  }

  getConversationItemByIdempotencyKey(
    threadId: string,
    idempotencyKey: string,
  ): import("@ling-stack/contracts").ConversationItemV1 | undefined {
    return this.conversationItems.getConversationItemByIdempotencyKey(threadId, idempotencyKey);
  }

  findConversationItemByDomainRef(
    input: import("../conversation-item-store-types.js").FindConversationItemByDomainRefInput,
  ): import("@ling-stack/contracts").ConversationItemV1 | undefined {
    return this.conversationItems.findConversationItemByDomainRef(input);
  }

  listConversationItemsForTurn(
    options: import("../conversation-item-store-types.js").ListConversationItemsForTurnOptions,
  ): readonly import("@ling-stack/contracts").ConversationItemV1[] {
    return this.conversationItems.listConversationItemsForTurn(options);
  }

  listConversationItemsPage(
    options: import("../conversation-item-store-types.js").ListConversationItemsOptions,
  ): import("../conversation-item-store-types.js").ConversationItemListPage {
    return this.conversationItems.listConversationItemsPage(options);
  }

  listConversationItemsByChannelPage(
    options: import("../conversation-item-store-types.js").ListConversationItemsByChannelOptions,
  ): import("../conversation-item-store-types.js").ConversationItemChannelListPage {
    return this.conversationItems.listConversationItemsByChannelPage(options);
  }

  listConversationItemsForSegment(
    options: import("../conversation-item-store-types.js").ListConversationItemsForSegmentOptions,
  ): readonly import("@ling-stack/contracts").ConversationItemV1[] {
    return this.conversationItems.listConversationItemsForSegment(options);
  }

  updatePendingConversationItem(
    itemId: string,
    input: import("../conversation-item-store-types.js").UpdatePendingConversationItemInput,
    now: string,
  ): import("@ling-stack/contracts").ConversationItemV1 {
    return this.conversationItems.updatePendingConversationItem(itemId, input, now);
  }

  getContextSegment(id: string): import("@ling-stack/contracts").ContextSegment | undefined {
    return this.conversationContext.getContextSegment(id);
  }

  listContextSegments(
    options: import("../conversation-context-store-types.js").ListContextSegmentsOptions,
  ): readonly import("@ling-stack/contracts").ContextSegment[] {
    return this.conversationContext.listContextSegments(options);
  }

  getEffectiveTurnContextAssignment(
    turnId: string,
  ): import("@ling-stack/contracts").TurnContextAssignment | undefined {
    return this.conversationContext.getEffectiveTurnContextAssignment(turnId);
  }

  applyTurnContextAssignment(
    input: import("../conversation-context-store-types.js").ApplyTurnContextAssignmentInput,
    now: string,
  ): import("../conversation-context-store-types.js").ApplyTurnContextAssignmentResult {
    return this.conversationContext.applyTurnContextAssignment(input, now);
  }

  getConversationContextSummary(
    id: string,
  ): import("@ling-stack/contracts").ConversationContextSummary | undefined {
    return this.conversationContext.getConversationContextSummary(id);
  }

  listConversationContextSummaries(
    options: import("../conversation-context-store-types.js").ListConversationContextSummariesOptions,
  ): readonly import("@ling-stack/contracts").ConversationContextSummary[] {
    return this.conversationContext.listConversationContextSummaries(options);
  }

  commitConversationContextSummary(
    input: import("../conversation-context-store-types.js").CommitConversationContextSummaryInput,
    now: string,
  ): import("../conversation-context-store-types.js").CommitConversationContextSummaryResult {
    return this.conversationContext.commitConversationContextSummary(input, now);
  }

  createConversationContextSnapshot(
    input: import("../conversation-context-store-types.js").CreateConversationContextSnapshotInput,
    now: string,
  ): import("@ling-stack/contracts").ConversationContextSnapshot {
    return this.conversationContext.createConversationContextSnapshot(input, now);
  }

  getConversationContextSnapshot(
    id: string,
  ): import("@ling-stack/contracts").ConversationContextSnapshot | undefined {
    return this.conversationContext.getConversationContextSnapshot(id);
  }

  listConversationContextSnapshots(
    options: import("../conversation-context-store-types.js").ListConversationContextSnapshotsOptions,
  ): readonly import("@ling-stack/contracts").ConversationContextSnapshot[] {
    return this.conversationContext.listConversationContextSnapshots(options);
  }

  getConversationContextViewLineage(lineageKey: string): ConversationContextViewLineage | undefined {
    return this.conversationContextViewLineage.getConversationContextViewLineage(lineageKey);
  }

  listConversationContextViewLineages(
    options: import("../conversation-context-store-types.js").ListConversationContextViewLineagesOptions = {},
  ): readonly ConversationContextViewLineage[] {
    return this.conversationContextViewLineage.listConversationContextViewLineages(options);
  }

  upsertConversationContextViewLineage(
    input: UpsertConversationContextViewLineageInput,
    now: string,
  ): UpsertConversationContextViewLineageResult {
    return this.conversationContextViewLineage.upsertConversationContextViewLineage(input, now);
  }

  createChannelMessageRouteDecision(input: CreateChannelMessageRouteDecisionInput, now: string): ChannelMessageRouteDecision {
    if (this.legacyContinuityFixtureMode) return this.createLegacyRouteDecisionFixture(input, now);
    return this.channelRouteDecisions.createChannelMessageRouteDecision(input, now);
  }

  getChannelMessageRouteDecision(id: string): ChannelMessageRouteDecision | undefined {
    return this.channelRouteDecisions.getChannelMessageRouteDecision(id);
  }

  listChannelMessageRouteDecisions(options: ListChannelMessageRouteDecisionsOptions = {}): ChannelMessageRouteDecision[] {
    return this.channelRouteDecisions.listChannelMessageRouteDecisions(options);
  }

  updateChannelMessageRouteDecision(
    id: string,
    input: UpdateChannelMessageRouteDecisionInput,
    now: string,
  ): ChannelMessageRouteDecision | undefined {
    return this.channelRouteDecisions.updateChannelMessageRouteDecision(id, input, now);
  }

  createChannelIntentDecision(input: CreateChannelIntentDecisionInput, now: string): ChannelIntentDecision {
    if (this.legacyContinuityFixtureMode) {
      throw new Error("Channel Intent v2 is unavailable before the Continuity v2 authority cutover.");
    }
    return this.channelIntentDecisions.createChannelIntentDecision(input, now);
  }

  getChannelIntentDecision(id: string): ChannelIntentDecision | undefined {
    return this.channelIntentDecisions.getChannelIntentDecision(id);
  }

  listChannelIntentDecisions(options: ListChannelIntentDecisionsOptions = {}): ChannelIntentDecision[] {
    return this.channelIntentDecisions.listChannelIntentDecisions(options);
  }

  getChannelPendingOperationResolution(pendingDecisionId: string): import("../channel-pending-operation.js").ChannelPendingOperationResolution | undefined {
    return this.channelIntentDecisions.getChannelPendingOperationResolution(pendingDecisionId);
  }

  getChannelPendingAuthorityVersions(input: import("../channel-pending-operation.js").GetChannelPendingAuthorityVersionsInput): import("../channel-pending-operation.js").ChannelPendingAuthorityVersions {
    return getChannelPendingAuthorityVersions(this.database, input);
  }

  resolveChannelPendingOperation(input: import("../channel-pending-operation.js").ResolveChannelPendingOperationInput,
    publish: () => ChannelIntentDecision, now: string): import("../channel-pending-operation.js").ChannelPendingOperationResolved {
    if (this.legacyContinuityFixtureMode) throw new Error("channel_pending_operation.continuity_unavailable");
    return this.channelIntentDecisions.resolveChannelPendingOperation(input, publish, now);
  }

  createChannelExecutionProposal(input: CreateChannelExecutionProposalInput, now: string): ChannelExecutionProposal {
    if (this.legacyContinuityFixtureMode) return this.createLegacyExecutionProposalFixture(input, now);
    return this.channelProposals.createChannelExecutionProposal(input, now);
  }

  getChannelExecutionProposal(id: string): ChannelExecutionProposal | undefined {
    return this.channelProposals.getChannelExecutionProposal(id);
  }

  listChannelExecutionProposals(options: ListChannelExecutionProposalsOptions): ChannelExecutionProposal[] {
    return this.channelProposals.listChannelExecutionProposals(options);
  }

  updateChannelExecutionProposal(
    id: string,
    input: UpdateChannelExecutionProposalInput,
    now: string,
  ): ChannelExecutionProposal | undefined {
    return this.channelProposals.updateChannelExecutionProposal(id, input, now);
  }

  claimChannelExecutionProposal(
    id: string,
    claimId: string,
    now: string,
    claimExpiresAt: string,
  ) {
    return this.channelProposals.claimChannelExecutionProposal(id, claimId, now, claimExpiresAt);
  }

  createChannelAttachment(input: CreateChannelAttachmentInput): ChannelAttachment {
    if (this.legacyContinuityFixtureMode) {
      const attachment: ChannelAttachment = {
        id: createChannelAttachmentId(),
        workspaceId: DEFAULT_WORKSPACE_ID,
        channelId: input.channelId,
        ...(input.messageId ? { messageId: input.messageId } : {}),
        kind: input.kind,
        fileName: input.fileName,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        path: input.path,
        createdAt: input.createdAt ?? new Date().toISOString(),
      };
      this.database.prepare(`
        INSERT INTO channel_attachments (
          id, workspace_id, channel_id, message_id, kind, file_name,
          content_type, size_bytes, path, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        attachment.id,
        attachment.workspaceId,
        attachment.channelId,
        attachment.messageId ?? null,
        attachment.kind,
        attachment.fileName,
        attachment.contentType,
        attachment.sizeBytes,
        attachment.path,
        attachment.createdAt,
      );
      return attachment;
    }
    return this.channelAssets.createChannelAttachment(input);
  }

  getChannelAttachment(id: string): ChannelAttachment | undefined {
    return this.channelAssets.getChannelAttachment(id);
  }

  listChannelAttachments(options: ListChannelAttachmentsOptions): ChannelAttachment[] {
    return this.channelAssets.listChannelAttachments(options);
  }

  deleteChannelAttachment(id: string): boolean {
    return this.channelAssets.deleteChannelAttachment(id);
  }

  createConversationAttachment(input: CreateConversationAttachmentInput): ConversationAttachment {
    return this.conversationAssets.createConversationAttachment(input);
  }

  getConversationAttachment(id: string): ConversationAttachment | undefined {
    return this.conversationAssets.getConversationAttachment(id);
  }

  listConversationAttachments(options: ListConversationAttachmentsOptions): ConversationAttachment[] {
    return this.conversationAssets.listConversationAttachments(options);
  }

  assignConversationAttachment(input: AssignConversationAttachmentInput): ConversationAttachment | undefined {
    return this.conversationAssets.assignConversationAttachment(input);
  }

  deleteConversationAttachment(id: string): boolean {
    return this.conversationAssets.deleteConversationAttachment(id);
  }

  createChannelLinkPreview(input: CreateChannelLinkPreviewInput, now: string): ChannelLinkPreview {
    if (this.legacyContinuityFixtureMode) {
      const preview: ChannelLinkPreview = {
        id: createChannelLinkPreviewId(),
        workspaceId: DEFAULT_WORKSPACE_ID,
        channelId: input.channelId,
        ...(input.messageId ? { messageId: input.messageId } : {}),
        url: input.url,
        normalizedUrl: input.normalizedUrl,
        ...(input.title ? { title: input.title } : {}),
        ...(input.description ? { description: input.description } : {}),
        ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
        ...(input.siteName ? { siteName: input.siteName } : {}),
        status: input.status,
        ...(input.errorMessage ? { errorMessage: input.errorMessage } : {}),
        createdAt: now,
        updatedAt: now,
      };
      this.database.prepare(`
        INSERT INTO channel_link_previews (
          id, workspace_id, channel_id, message_id, url, normalized_url, title,
          description, image_url, site_name, status, error_message, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        preview.id,
        preview.workspaceId,
        preview.channelId,
        preview.messageId ?? null,
        preview.url,
        preview.normalizedUrl,
        preview.title ?? null,
        preview.description ?? null,
        preview.imageUrl ?? null,
        preview.siteName ?? null,
        preview.status,
        preview.errorMessage ?? null,
        now,
        now,
      );
      return preview;
    }
    return this.channelAssets.createChannelLinkPreview(input, now);
  }

  getChannelLinkPreview(id: string): ChannelLinkPreview | undefined {
    return this.channelAssets.getChannelLinkPreview(id);
  }

  listChannelLinkPreviews(options: ListChannelLinkPreviewsOptions): ChannelLinkPreview[] {
    return this.channelAssets.listChannelLinkPreviews(options);
  }

  updateChannelLinkPreview(id: string, input: UpdateChannelLinkPreviewInput, now: string): ChannelLinkPreview | undefined {
    return this.channelAssets.updateChannelLinkPreview(id, input, now);
  }

  createChannelInputMaterialization(input: CreateChannelInputMaterializationInput, now: string): ChannelInputMaterialization {
    return this.channelAssets.createChannelInputMaterialization(input, now);
  }

  getChannelInputMaterialization(id: string): ChannelInputMaterialization | undefined {
    return this.channelAssets.getChannelInputMaterialization(id);
  }

  listChannelInputMaterializations(options: ListChannelInputMaterializationsOptions): ChannelInputMaterialization[] {
    return this.channelAssets.listChannelInputMaterializations(options);
  }

  getChannelBrief(channelId: string): ChannelBrief | undefined {
    return this.channelCollaborations.getChannelBrief(channelId);
  }

  updateChannelBrief(channelId: string, input: UpdateChannelBriefInput, now: string): ChannelBrief {
    return this.channelCollaborations.updateChannelBrief(channelId, input, now);
  }

  createChannelDecision(input: CreateChannelDecisionInput, now: string): ChannelDecision {
    if (this.legacyContinuityFixtureMode) return this.createLegacyDecisionFixture(input, now);
    if (input.supersedesDecisionId) {
      return this.channelCollaborations.createOrReuseSupersedingChannelDecision(
        { ...input, supersedesDecisionId: input.supersedesDecisionId },
        now,
      ).decision;
    }
    return this.channelCollaborations.createChannelDecision(input, now);
  }

  createOrReuseSupersedingChannelDecision(
    input: CreateSupersedingChannelDecisionInput,
    now: string,
  ): CreateOrReuseSupersedingChannelDecisionResult {
    if (this.legacyContinuityFixtureMode) {
      return { decision: this.createLegacyDecisionFixture(input, now), reused: false };
    }
    return this.channelCollaborations.createOrReuseSupersedingChannelDecision(input, now);
  }

  getChannelDecision(id: string): ChannelDecision | undefined {
    return this.channelCollaborations.getChannelDecision(id);
  }

  listChannelDecisions(options: ListChannelDecisionsOptions): ChannelDecision[] {
    return this.channelCollaborations.listChannelDecisions(options);
  }

  updateChannelDecision(id: string, input: UpdateChannelDecisionInput, now: string): ChannelDecision | undefined {
    return this.channelCollaborations.updateChannelDecision(id, input, now);
  }

  rejectActiveChannelDecision(
    id: string,
    input: RejectActiveChannelDecisionInput,
    now: string,
  ): ChannelDecision | undefined {
    return this.channelCollaborations.rejectActiveChannelDecision(id, input, now);
  }

  createChannelHandoff(input: CreateChannelHandoffInput, now: string): ChannelHandoff {
    if (this.legacyContinuityFixtureMode) return this.createLegacyHandoffFixture(input, now);
    return this.channelCollaborations.createChannelHandoff(input, now);
  }

  getChannelHandoff(id: string): ChannelHandoff | undefined {
    if (this.legacyContinuityFixtureMode) return this.getLegacyHandoffFixture(id);
    return this.channelCollaborations.getChannelHandoff(id);
  }

  listChannelHandoffs(options: ListChannelHandoffsOptions): ChannelHandoff[] {
    return this.channelCollaborations.listChannelHandoffs(options);
  }

  updateChannelHandoff(id: string, input: UpdateChannelHandoffInput, now: string): ChannelHandoff | undefined {
    return this.channelCollaborations.updateChannelHandoff(id, input, now);
  }

  createWorkflowHandoffIntent(input: CreateWorkflowHandoffIntentInput, now: string): WorkflowHandoffIntent {
    return this.channelWorkflows.createWorkflowHandoffIntent(input, now);
  }

  getWorkflowHandoffIntent(id: string): WorkflowHandoffIntent | undefined {
    return this.channelWorkflows.getWorkflowHandoffIntent(id);
  }

  listWorkflowHandoffIntents(options: ListWorkflowHandoffIntentsOptions = {}): WorkflowHandoffIntent[] {
    return this.channelWorkflows.listWorkflowHandoffIntents(options);
  }

  updateWorkflowHandoffIntent(id: string, input: UpdateWorkflowHandoffIntentInput, now: string): WorkflowHandoffIntent | undefined {
    return this.channelWorkflows.updateWorkflowHandoffIntent(id, input, now);
  }

  createWorkflowSelectorDecision(input: CreateWorkflowSelectorDecisionInput, now: string): WorkflowSelectorDecision {
    return this.channelWorkflows.createWorkflowSelectorDecision(input, now);
  }

  getWorkflowSelectorDecision(id: string): WorkflowSelectorDecision | undefined {
    return this.channelWorkflows.getWorkflowSelectorDecision(id);
  }

  listWorkflowSelectorDecisions(options: ListWorkflowSelectorDecisionsOptions = {}): WorkflowSelectorDecision[] {
    return this.channelWorkflows.listWorkflowSelectorDecisions(options);
  }

  updateWorkflowSelectorDecision(id: string, input: UpdateWorkflowSelectorDecisionInput, now: string): WorkflowSelectorDecision | undefined {
    return this.channelWorkflows.updateWorkflowSelectorDecision(id, input, now);
  }

  createChannelContextSummary(input: CreateChannelContextSummaryInput, now: string): ChannelContextSummary {
    if (this.legacyContinuityFixtureMode) return this.createLegacyContextSummaryFixture(input, now);
    return this.conversationContextSummaries.createChannelContextSummary(input, now);
  }

  getChannelContextSummary(id: string): ChannelContextSummary | undefined {
    if (this.legacyContinuityFixtureMode) return this.getLegacyContextSummaryFixture(id);
    return this.conversationContextSummaries.getChannelContextSummary(id);
  }

  listChannelContextSummaries(options: ListChannelContextSummariesOptions): ChannelContextSummary[] {
    return this.conversationContextSummaries.listChannelContextSummaries(options);
  }

  updateChannelContextSummary(
    id: string,
    input: UpdateChannelContextSummaryInput,
    now: string,
  ): ChannelContextSummary | undefined {
    return this.conversationContextSummaries.updateChannelContextSummary(id, input, now);
  }

  getChannelCollaborationProtocolOverride(channelId: string): ChannelCollaborationProtocolOverride | undefined {
    return this.channelProtocols.getChannelCollaborationProtocolOverride(channelId);
  }

  upsertChannelCollaborationProtocolOverride(
    input: UpsertChannelCollaborationProtocolOverrideInput,
    now: string,
  ): ChannelCollaborationProtocolOverride {
    return this.channelProtocols.upsertChannelCollaborationProtocolOverride(input, now);
  }

  deleteChannelCollaborationProtocolOverride(channelId: string): boolean {
    return this.channelProtocols.deleteChannelCollaborationProtocolOverride(channelId);
  }

  createChannelCollaborationProtocolDraft(input: CreateChannelCollaborationProtocolDraftInput, now: string): ChannelCollaborationProtocolDraft {
    return this.channelProtocols.createChannelCollaborationProtocolDraft(input, now);
  }

  getChannelCollaborationProtocolDraft(id: string): ChannelCollaborationProtocolDraft | undefined {
    return this.channelProtocols.getChannelCollaborationProtocolDraft(id);
  }

  listChannelCollaborationProtocolDrafts(options: {
    readonly channelId: string;
    readonly status?: ChannelProtocolDraftStatus;
    readonly limit?: number;
  }): ChannelCollaborationProtocolDraft[] {
    return this.channelProtocols.listChannelCollaborationProtocolDrafts(options);
  }

  updateChannelCollaborationProtocolDraft(
    id: string,
    input: { readonly status?: ChannelProtocolDraftStatus; readonly appliedProtocolVersion?: number | null },
    now: string,
  ): ChannelCollaborationProtocolDraft | undefined {
    return this.channelProtocols.updateChannelCollaborationProtocolDraft(id, input, now);
  }

  createChannelPlaybookCandidate(input: CreateChannelPlaybookCandidateInput, now: string): ChannelPlaybookCandidate {
    return this.channelPlaybooks.createChannelPlaybookCandidate(input, now);
  }

  getChannelPlaybookCandidate(id: string): ChannelPlaybookCandidate | undefined {
    return this.channelPlaybooks.getChannelPlaybookCandidate(id);
  }

  listChannelPlaybookCandidates(options: {
    readonly channelId: string;
    readonly status?: ChannelPlaybookCandidateStatus;
    readonly limit?: number;
  }): ChannelPlaybookCandidate[] {
    return this.channelPlaybooks.listChannelPlaybookCandidates(options);
  }

  updateChannelPlaybookCandidate(
    id: string,
    input: UpdateChannelPlaybookCandidateInput,
    now: string,
  ): ChannelPlaybookCandidate | undefined {
    return this.channelPlaybooks.updateChannelPlaybookCandidate(id, input, now);
  }

  createChannelWorkflow(input: CreateChannelWorkflowInput, now: string): ChannelWorkflow {
    return this.channelWorkflows.createChannelWorkflow(input, now);
  }

  createOrReuseChannelHandoffWorkflow(
    input: CreateOrReuseChannelHandoffWorkflowInput,
    now: string,
  ): CreateOrReuseChannelHandoffWorkflowResult {
    return this.channelWorkflows.createOrReuseChannelHandoffWorkflow(input, now);
  }

  getChannelWorkflow(id: string): ChannelWorkflow | undefined {
    return this.channelWorkflows.getChannelWorkflow(id);
  }

  getChannelWorkflowForHandoff(channelId: string, sourceHandoffId: string): ChannelWorkflow | undefined {
    return this.channelWorkflows.getChannelWorkflowForHandoff(channelId, sourceHandoffId);
  }

  listChannelWorkflows(options: ListChannelWorkflowsOptions): ChannelWorkflow[] {
    return this.channelWorkflows.listChannelWorkflows(options);
  }

  updateChannelWorkflow(id: string, input: UpdateChannelWorkflowInput, now: string): ChannelWorkflow | undefined {
    return this.channelWorkflows.updateChannelWorkflow(id, input, now);
  }

  transitionChannelWorkflowStatus(input: {
    readonly workflowId: string;
    readonly expectedStatus?: ChannelWorkflowStatus;
    readonly event: WorkflowTransitionEvent;
    readonly actor: StateTransitionActor;
    readonly reason?: string;
    readonly idempotencyKey?: string;
    readonly now: string;
  }): TransitionResult<ChannelWorkflowStatus> {
    return this.channelWorkflows.transitionChannelWorkflowStatus(input);
  }

  commitChannelWorkflowCompletionEvaluation(
    input: Parameters<RunStore["commitChannelWorkflowCompletionEvaluation"]>[0],
  ): TransitionResult<ChannelWorkflowStatus> {
    return this.channelWorkflows.commitChannelWorkflowCompletionEvaluation(input);
  }

  commitChannelWorkflowStepFinalization(input: Parameters<RunStore["commitChannelWorkflowStepFinalization"]>[0]) {
    return this.channelWorkflows.commitChannelWorkflowStepFinalization(input);
  }

  requestChannelWorkflowStepPreApproval(input: Parameters<RunStore["requestChannelWorkflowStepPreApproval"]>[0]) {
    return this.channelWorkflowPreApprovals.requestChannelWorkflowStepPreApproval(input);
  }
  resolveChannelWorkflowStepPreApproval(input: Parameters<RunStore["resolveChannelWorkflowStepPreApproval"]>[0]) {
    return this.channelWorkflowPreApprovals.resolveChannelWorkflowStepPreApproval(input);
  }
  beginChannelWorkflowStepStart(input: Parameters<RunStore["beginChannelWorkflowStepStart"]>[0]) {
    return this.channelWorkflowStarts.beginChannelWorkflowStepStart(input);
  }
  getChannelWorkflowStepStartAdmission(...args: Parameters<RunStore["getChannelWorkflowStepStartAdmission"]>) {
    return this.workflowStepAdmissions.getChannelWorkflowStepStartAdmission(...args);
  }
  transferChannelWorkflowStepStartAdmission(input: Parameters<RunStore["transferChannelWorkflowStepStartAdmission"]>[0]) {
    return this.workflowStepAdmissions.transferChannelWorkflowStepStartAdmission(input);
  }
  resumeChannelWorkflowStepStartAdmission(input: Parameters<RunStore["resumeChannelWorkflowStepStartAdmission"]>[0]) {
    return this.workflowStepAdmissions.resumeChannelWorkflowStepStartAdmission(input);
  }
  releaseChannelWorkflowStepStartAdmission(input: Parameters<RunStore["releaseChannelWorkflowStepStartAdmission"]>[0]) {
    return this.workflowStepAdmissions.releaseChannelWorkflowStepStartAdmission(input);
  }
  commitChannelWorkflowStepRunReady(input: Parameters<RunStore["commitChannelWorkflowStepRunReady"]>[0]) {
    return this.channelWorkflowStarts.commitChannelWorkflowStepRunReady(input);
  }
  settleChannelWorkflowStepStartFailure(input: Parameters<RunStore["settleChannelWorkflowStepStartFailure"]>[0]) {
    return this.channelWorkflowStarts.settleChannelWorkflowStepStartFailure(input);
  }
  commitChannelWorkflowStepPostApproval(input: Parameters<RunStore["commitChannelWorkflowStepPostApproval"]>[0]) {
    return this.channelWorkflowStarts.commitChannelWorkflowStepPostApproval(input);
  }
  commitChannelWorkflowStepPostApprovalResolved(input: Parameters<RunStore["commitChannelWorkflowStepPostApprovalResolved"]>[0]) {
    return this.channelWorkflowStarts.commitChannelWorkflowStepPostApprovalResolved(input);
  }

  createChannelWorkflowStep(input: CreateChannelWorkflowStepInput, now: string): ChannelWorkflowStep {
    return this.channelWorkflows.createChannelWorkflowStep(input, now);
  }

  getChannelWorkflowStep(id: string): ChannelWorkflowStep | undefined {
    return this.channelWorkflows.getChannelWorkflowStep(id);
  }

  listChannelWorkflowSteps(options: ListChannelWorkflowStepsOptions): ChannelWorkflowStep[] {
    return this.channelWorkflows.listChannelWorkflowSteps(options);
  }

  updateChannelWorkflowStep(
    id: string,
    input: UpdateChannelWorkflowStepInput,
    now: string,
  ): ChannelWorkflowStep | undefined {
    return this.channelWorkflows.updateChannelWorkflowStep(id, input, now);
  }

  transitionChannelWorkflowStepStatus(input: {
    readonly workflowStepId: string;
    readonly expectedStatus?: ChannelWorkflowStepStatus;
    readonly event: WorkflowStepTransitionEvent;
    readonly actor: StateTransitionActor;
    readonly reason?: string;
    readonly idempotencyKey?: string;
    readonly now: string;
    readonly taskId?: string | null;
    readonly runId?: string | null;
    readonly blocker?: string | null;
    readonly resultSummary?: string | null;
  }): TransitionResult<ChannelWorkflowStepStatus> {
    return this.channelWorkflows.transitionChannelWorkflowStepStatus(input);
  }

  createOrReuseExternalWorkWorkflow(input: CreateExternalWorkWorkflowInput, now: string): ExternalWorkWorkflowResult {
    return this.externalWorkWorkflows.createOrReuseExternalWorkWorkflow(input, now);
  }

  getExternalWorkRecord(id: string): ExternalWorkRecord | undefined {
    return this.externalWork.getExternalWorkRecord(id);
  }

  listExternalWorkRecords(options: ListExternalWorkRecordsOptions = {}): ExternalWorkRecord[] {
    return this.externalWork.listExternalWorkRecords(options);
  }

  countExternalWorkRecords(options: Omit<ListExternalWorkRecordsOptions, "limit"> = {}): number {
    return this.externalWork.countExternalWorkRecords(options);
  }

  getExternalWorkRecordByIdempotency(sourceKind: ExternalWorkRecord["sourceKind"], idempotencyKey: string): ExternalWorkRecord | undefined {
    return this.externalWork.getExternalWorkRecordByIdempotency(sourceKind, idempotencyKey);
  }

  updateExternalWorkArtifacts(id: string, artifactIds: readonly string[], now: string): ExternalWorkRecord | undefined {
    return this.externalWork.updateExternalWorkArtifacts(id, artifactIds, now);
  }

  routeExternalWorkRecord(id: string, input: ExternalWorkRouteRequest, now: string): ExternalWorkRecord | undefined {
    return this.externalWork.routeExternalWorkRecord(id, input, now);
  }

  createExternalWorkAction(input: CreateExternalWorkActionInput, now: string): ExternalWorkAction {
    return this.externalWorkActions.createExternalWorkAction(input, now);
  }

  getExternalWorkAction(id: string): ExternalWorkAction | undefined {
    return this.externalWorkActions.getExternalWorkAction(id);
  }

  getExternalWorkActionByIdempotency(sourceKind: ExternalWorkAction["sourceKind"], idempotencyKey: string): ExternalWorkAction | undefined {
    return this.externalWorkActions.getExternalWorkActionByIdempotency(sourceKind, idempotencyKey);
  }

  listExternalWorkActions(options: ListExternalWorkActionsOptions = {}): ExternalWorkAction[] {
    return this.externalWorkActions.listExternalWorkActions(options);
  }

  countExternalWorkActions(options: Omit<ListExternalWorkActionsOptions, "limit"> = {}): number {
    return this.externalWorkActions.countExternalWorkActions(options);
  }

  updateExternalWorkAction(id: string, input: UpdateExternalWorkActionInput, now: string): ExternalWorkAction | undefined {
    return this.externalWorkActions.updateExternalWorkAction(id, input, now);
  }

  commitExternalWorkActionTransition(input: CommitExternalWorkActionTransitionInput, now: string, createEvidence?: (action: ExternalWorkAction) => readonly string[]): ExternalWorkAction | undefined {
    return this.externalWorkActions.commitExternalWorkActionTransition(input, now, createEvidence);
  }

  createExternalWorkCiTriage(input: CreateExternalWorkCiTriageInput, now: string): ExternalWorkCiTriageRecord {
    return this.externalWorkCiTriage.createExternalWorkCiTriage(input, now);
  }

  getExternalWorkCiTriage(id: string): ExternalWorkCiTriageRecord | undefined {
    return this.externalWorkCiTriage.getExternalWorkCiTriage(id);
  }

  getExternalWorkCiTriageByFailureKey(
    sourceKind: ExternalWorkCiTriageRecord["sourceKind"],
    failureKey: string,
  ): ExternalWorkCiTriageRecord | undefined {
    return this.externalWorkCiTriage.getExternalWorkCiTriageByFailureKey(sourceKind, failureKey);
  }

  listExternalWorkCiTriage(options: ListExternalWorkCiTriageOptions = {}): ExternalWorkCiTriageRecord[] {
    return this.externalWorkCiTriage.listExternalWorkCiTriage(options);
  }

  countExternalWorkCiTriage(options: Omit<ListExternalWorkCiTriageOptions, "limit"> = {}): number {
    return this.externalWorkCiTriage.countExternalWorkCiTriage(options);
  }

  updateExternalWorkCiTriage(
    id: string,
    input: UpdateExternalWorkCiTriageInput,
    now: string,
  ): ExternalWorkCiTriageRecord | undefined {
    return this.externalWorkCiTriage.updateExternalWorkCiTriage(id, input, now);
  }

  upsertExternalWorkSchedulerState(input: UpsertExternalWorkSchedulerStateInput, now: string): ExternalWorkSchedulerState {
    return this.externalWorkScheduler.upsertExternalWorkSchedulerState(input, now);
  }

  getExternalWorkSchedulerState(externalWorkId: string): ExternalWorkSchedulerState | undefined {
    return this.externalWorkScheduler.getExternalWorkSchedulerState(externalWorkId);
  }

  findActiveExternalWorkSchedulerState(sourceKey: string, subjectKey: string): ExternalWorkSchedulerState | undefined {
    return this.externalWorkScheduler.findActiveExternalWorkSchedulerState(sourceKey, subjectKey);
  }

  listExternalWorkSchedulerStates(options: ListExternalWorkSchedulerStatesOptions = {}): ExternalWorkSchedulerState[] {
    return this.externalWorkScheduler.listExternalWorkSchedulerStates(options);
  }

  updateExternalWorkSchedulerState(
    externalWorkId: string,
    input: UpdateExternalWorkSchedulerStateInput,
    now: string,
  ): ExternalWorkSchedulerState | undefined {
    return this.externalWorkScheduler.updateExternalWorkSchedulerState(externalWorkId, input, now);
  }

  upsertWorkItem(input: UpsertWorkItemInput, now: string): WorkItem {
    return this.workItems.upsertWorkItem(input, now);
  }

  createTaskWithIntake(...args: Parameters<RunStore["createTaskWithIntake"]>) {
    return this.nativeIntake.createTask(...args);
  }

  createAutomationRunWithIntake(...args: Parameters<RunStore["createAutomationRunWithIntake"]>) {
    return this.nativeIntake.createAutomationRun(...args);
  }

  retryNativeWorkIntake(...args: Parameters<RunStore["retryNativeWorkIntake"]>) {
    return this.nativeIntake.retry(...args);
  }

  listNativeWorkIntakeReceipts(...args: Parameters<RunStore["listNativeWorkIntakeReceipts"]>) {
    return this.nativeIntake.list(...args);
  }

  createWorkItem(input: CreateWorkItemInput, now: string, eventCwd = this.paths.cwd): CreateWorkItemResult {
    return this.workItems.createWorkItem(input, now, this.appServerState, { store: this.controlPlane, cwd: eventCwd });
  }

  commitWorkItemGitHubDelivery(input: Parameters<RunStore["commitWorkItemGitHubDelivery"]>[0], eventCwd = this.paths.cwd,
    retainReceipt?: Parameters<RunStore["commitWorkItemGitHubDelivery"]>[2]) {
    return this.workItems.commitGitHubDelivery(input, this.appServerState, { store: this.controlPlane, cwd: eventCwd }, retainReceipt);
  }

  getWorkItem(id: string): WorkItem | undefined {
    return this.workItems.getWorkItem(id);
  }

  listWorkItems(options: ListWorkItemsOptions = {}, now?: string): WorkItem[] {
    return this.workItems.listWorkItems(options, now);
  }

  routeWorkItem(id: string, input: WorkItemRouteRequest, now: string): WorkItem | undefined {
    return this.workItems.routeWorkItem(id, input, now);
  }

  acceptWorkItem(id: string, input: import("../work-item-types.js").WorkItemAcceptanceRequest, now: string, eventCwd = this.paths.cwd): import("../work-item-types.js").WorkItemAcceptanceResult | undefined {
    return this.workItems.acceptWorkItem(id, input, now, this.appServerState, { store: this.controlPlane, cwd: eventCwd });
  }

  bindWorkItemWorkflow(input: import("@ling-stack/contracts").LingAppServerWorkItemWorkflowBindParams, now: string,
    previousWorkflowSettled?: (workflowId: string, retainedRunIds: ReadonlySet<string>) => boolean) {
    return this.workItems.bindWorkflow(input, now, this.appServerState, { store: this.controlPlane, cwd: this.paths.cwd }, previousWorkflowSettled);
  }

  admitWorkItemDeliberationWorkflow(input: Parameters<RunStore["admitWorkItemDeliberationWorkflow"]>[0], now: string) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const item = this.getWorkItem(input.workItemId);
      if (item?.revision !== input.expectedWorkItemRevision || this.getWorkItemEvidence(input.roundId)) {
        this.database.exec("COMMIT");
        return undefined;
      }
      const result = withSqliteSnapshotParentTransaction(this.database, () => {
        const append = (entry: Parameters<typeof appendWorkItemCollaboration>[1]) => appendWorkItemCollaboration({
          getWorkItem: id => this.getWorkItem(id),
          listWorkItemEvidence: options => this.listWorkItemEvidence(options),
          appendWorkItemEvidence: (input, createdAt, event) => this.workItemEvidence.appendWithinTransaction(input, createdAt,
            event ? { ...event, store: this.controlPlane } : undefined),
        }, entry, now, this.paths.cwd);
        const evaluation = input.evaluation && append(input.evaluation);
        if (input.evaluation && evaluation?.status !== "appended") throw new Error("work_item_deliberation_evaluation_stale");
        const { workflow, binding, round } = input.compile();
        const appended = append({ ...round, assertCurrent: input.assertCurrent });
        if (appended?.status !== "appended") throw new Error("work_item_deliberation_round_admission_changed");
        const linked = this.appServerState.putWithinTransaction({ kind: "work_item_deliberation_workflow", recordId: workflow.id,
          expectedRevision: 0, payload: { binding } }, now);
        if (!linked) throw new Error("work_item_deliberation_workflow_already_linked");
        if (binding.automatic) {
          const { decisionId, policyRevision } = binding.automatic;
          const prior = this.appServerState.get("work_item_deliberation_admission", decisionId);
          const admission = this.appServerState.putWithinTransaction({ kind: "work_item_deliberation_admission", recordId: decisionId,
            expectedRevision: prior?.revision ?? 0, payload: { roundId: binding.roundId, policyRevision } }, now);
          if (!admission) throw new Error("work_item_deliberation_admission_stale");
        }
        if (input.scheduledDecision && evaluation) {
          this.scheduledCoordination.completeEvaluationWithinTransaction(input.scheduledDecision, evaluation.record.id,
            appended.workItemRevision, now);
        }
        return { ...appended, ...(evaluation?.event ? { evaluationEvent: evaluation.event } : {}) };
      });
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      rollbackOwnedSqliteTransaction(this.database);
      throw error;
    }
  }

  applyWorkItemDeliberationDecision(...[input, application, now, event]: Parameters<RunStore["applyWorkItemDeliberationDecision"]>) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = this.workItemEvidence.appendWithinTransaction(input, now, { ...event, store: this.controlPlane });
      if (result?.status === "appended") {
        const previous = this.appServerState.get("work_item_deliberation_application", application.stepId);
        const updated = this.appServerState.putWithinTransaction({ kind: "work_item_deliberation_application",
          recordId: application.stepId, expectedRevision: previous?.revision ?? 0, payload: application,
        }, now);
        if (!updated) throw new Error("work_item_deliberation_application_stale");
      }
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      rollbackOwnedSqliteTransaction(this.database);
      throw error;
    }
  }

  getWorkItemWorkflowAdmissionBlocker(workflowId: string, step?: ChannelWorkflowStep, executionRunId?: string): string | undefined {
    if (!this.hasMigration(APP_SERVER_STATE_MIGRATION_VERSION) && !this.hasTable("app_server_state")) return undefined;
    return this.workItems.getWorkflowAdmissionBlocker(workflowId, this.appServerState, step, executionRunId);
  }

  getWorkItemStageRetryBudget(step: ChannelWorkflowStep) {
    if (!this.hasMigration(APP_SERVER_STATE_MIGRATION_VERSION) && !this.hasTable("app_server_state")) return undefined;
    return this.workItems.getStageRetryBudget(step, this.appServerState);
  }

  getWorkItemWorkflowUsage(item: WorkItem, now: string) {
    return this.workItems.getWorkflowUsage(item, this.appServerState, now);
  }

  getWorkItemStageProgress(item: WorkItem, step: ChannelWorkflowStep) {
    return this.workItems.getStageProgress(item, step, this.appServerState);
  }

  getWorkItemWorkflowStepDecision(step: ChannelWorkflowStep) {
    return this.workItems.getWorkflowStepDecision(step, this.appServerState);
  }

  listActiveWorkItemWorkflowIds(limit: number): readonly string[] {
    return this.workItems.listActiveWorkflowIds(limit);
  }

  applyWorkItemPlanChange(input: import("../work-item-types.js").WorkItemPlanChangeInput, now: string, cwd = this.paths.cwd) {
    return this.workItems.applyPlanChange(input, now, this.appServerState, { store: this.controlPlane, cwd });
  }

  checkWorkItemConversationAdmission(threadId: string, submissionKey: unknown, automaticIntakeReceiptId?: string): WorkItem | undefined {
    return this.workItems.checkConversationAdmission(threadId, submissionKey, this.appServerState, automaticIntakeReceiptId);
  }

  claimWorkItem(
    id: string,
    input: WorkItemClaimRequest,
    now: string,
  ): { readonly workItem: WorkItem; readonly claimToken?: string; readonly blocker?: WorkItemClaimBlocker } | undefined {
    return this.workItems.claimWorkItem(id, input, now, this.appServerState);
  }

  heartbeatWorkItem(id: string, input: WorkItemHeartbeatRequest, now: string): WorkItem | undefined {
    return this.workItems.heartbeatWorkItem(id, input, now);
  }

  releaseWorkItem(id: string, input: WorkItemReleaseRequest, now: string): WorkItem | undefined {
    return this.workItems.releaseWorkItem(id, input, now);
  }

  completeWorkItem(id: string, input: WorkItemCompleteRequest, now: string): WorkItem | undefined {
    return this.workItems.completeWorkItem(id, input, now);
  }

  failWorkItem(id: string, input: WorkItemFailRequest, now: string): WorkItem | undefined {
    return this.workItems.failWorkItem(id, input, now);
  }

  appendWorkItemEvidence(input: import("../work-item-evidence-types.js").AppendWorkItemEvidenceInput, now: string, event?: import("../work-item-evidence-types.js").WorkItemEvidenceEventOptions): import("../work-item-evidence-types.js").AppendWorkItemEvidenceResult | undefined {
    return this.workItemEvidence.appendWorkItemEvidence(input, now, event ? { ...event, store: this.controlPlane } : undefined);
  }

  getWorkItemEvidence(id: string): import("../work-item-evidence-types.js").WorkItemEvidenceEntry | undefined {
    return this.workItemEvidence.getWorkItemEvidence(id);
  }

  findWorkItemEvidenceByKey(workItemId: string, idempotencyKey: string): import("../work-item-evidence-types.js").WorkItemEvidenceEntry | undefined {
    return this.workItemEvidence.findWorkItemEvidenceByKey(workItemId, idempotencyKey);
  }

  listWorkItemEvidence(options: import("../work-item-evidence-types.js").ListWorkItemEvidenceOptions): import("../work-item-evidence-types.js").WorkItemEvidenceEntry[] {
    return this.workItemEvidence.listWorkItemEvidence(options);
  }

  getAppServerState(kind: import("../app-server-state-types.js").AppServerStateKind, recordId: string, workspaceId?: string): import("../app-server-state-types.js").AppServerStateRecord | undefined {
    return this.appServerState.get(kind, recordId, workspaceId);
  }

  findAppServerStateByIdempotencyKey(kind: import("../app-server-state-types.js").AppServerStateKind, idempotencyKey: string, workspaceId?: string): import("../app-server-state-types.js").AppServerStateRecord | undefined {
    return this.appServerState.findByIdempotencyKey(kind, idempotencyKey, workspaceId);
  }

  listAppServerState(kind?: import("../app-server-state-types.js").AppServerStateKind, workspaceId?: string): import("../app-server-state-types.js").AppServerStateRecord[] {
    return this.appServerState.list(kind, workspaceId);
  }

  getLatestVerificationState(threadId?: string): import("../app-server-state-types.js").AppServerStateRecord | undefined {
    return this.appServerState.latestVerification(threadId);
  }

  listPendingGitHubIntakeDispatches(updatedBefore: string, limit: number): import("../app-server-state-types.js").AppServerStateRecord[] {
    return this.appServerState.pendingGitHubIntakeDispatches(updatedBefore, limit);
  }

  putAppServerState(input: import("../app-server-state-types.js").PutAppServerStateInput, now: string, publication?: AppendControlPlaneEventInput): import("../app-server-state-types.js").PutAppServerStateResult | undefined {
    return this.appServerState.put(input, now, publication);
  }

  writeWorkItemDeviceState<T>(write: (store: import("../work-item-device-bridge.js").WorkItemDeviceMutationStore) => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = withSqliteSnapshotParentTransaction(this.database, () => write({
        getWorkItem: id => this.getWorkItem(id),
        getAppServerState: (...args) => this.appServerState.get(...args),
        findAppServerStateByIdempotencyKey: (...args) => this.appServerState.findByIdempotencyKey(...args),
        listAppServerState: (...args) => this.appServerState.list(...args),
        updateDeviceEffect: (...args) => this.workItems.updateDeviceEffectWithinTransaction(...args),
        putAppServerState: (input, now, publication) => {
          const result = this.appServerState.putWithinTransaction(input, now);
          if (!result || result.status === "replayed" || !publication) return result;
          return { ...result, event: this.controlPlane.appendControlPlaneEventWithinTransaction(publication, now) };
        },
      }));
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      rollbackOwnedSqliteTransaction(this.database);
      throw error;
    }
  }

  deleteAppServerState(kind: import("../app-server-state-types.js").AppServerStateKind, recordId: string, workspaceId?: string): boolean {
    return this.appServerState.delete(kind, recordId, workspaceId);
  }

  transferAppServerHandoffGoal(handoffId: string, threadId: string, now: string): ReturnType<RunStore["transferAppServerHandoffGoal"]> {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const retained = this.appServerState.get("handoff_goal_transfer", handoffId);
      if (retained) {
        const transfer = retained.payload as import("@ling-stack/contracts").LingAppServerHandoffGoalTransfer;
        if (transfer.threadId !== threadId) throw new Error("handoff_goal_stale");
        this.database.exec("COMMIT");
        return { transfer, events: [] };
      }
      const record = this.appServerState.get("handoff", handoffId)?.payload as { handoff: import("@ling-stack/contracts").LingAppServerHandoff } | undefined;
      const handoff = record?.handoff;
      if (!handoff?.goal) {
        this.database.exec("COMMIT");
        return undefined;
      }
      const source = this.getLingThread(handoff.sourceThreadId);
      const goal = this.getLingThreadGoal(handoff.sourceThreadId);
      const child = this.getNormalConversationForkSeed(threadId);
      const childThread = child && this.getLingThread(threadId);
      const [turn] = this.listLingTurns({ threadId: handoff.sourceThreadId, orderBy: "createdAt", limit: 1 });
      if (!source || source.archivedAt || source.activeRunId || turn?.id !== handoff.sourceTurnId
        || turn.updatedAt !== handoff.sourceTurnRevision || turn.lastRunId !== handoff.sourceRunId
        || !goal || goal.id !== handoff.goal.id || goal.updatedAt !== handoff.goal.updatedAt
        || this.getLingThreadGoal(threadId) || !child || !childThread || childThread.activeRunId || childThread.archivedAt
        || child.threadId !== source.id || child.turnId !== turn.id || child.sourceRunId !== turn.lastRunId) {
        throw new Error("handoff_goal_stale");
      }
      if (this.database.prepare(`SELECT 1 FROM run_interventions i JOIN run_sessions r ON r.id=i.source_run_id
        WHERE r.thread_id=? AND i.status IN ('queued','cancelling_source','starting_continuation') LIMIT 1`).get(source.id)) {
        throw new Error("handoff_goal_busy");
      }
      const updated = this.database.prepare(`UPDATE ling_thread_goals SET thread_id=?, updated_at=?
        WHERE id=? AND thread_id=? AND updated_at=?`).run(threadId, now, goal.id, source.id, goal.updatedAt);
      if (updated.changes !== 1) throw new Error("handoff_goal_stale");
      const transfer = { goalId: goal.id, sourceThreadId: source.id, threadId, sourceGoalRevision: goal.updatedAt, transferredAt: now };
      this.appServerState.putWithinTransaction({ kind: "handoff_goal_transfer", recordId: handoffId, expectedRevision: 0, payload: transfer }, now);
      const events = [source.id, threadId].map(affectedThreadId => this.controlPlane.appendControlPlaneEventWithinTransaction({
        workspaceId: goal.workspaceId, cwd: this.paths.cwd, domain: "runs", entityType: "thread_goal", entityId: goal.id,
        action: "thread.goal.updated", data: { threadId: affectedThreadId, goalId: goal.id, handoffId,
          ...(affectedThreadId === threadId ? { status: goal.status, revision: now } : { transferred: true }) },
      }, now));
      this.database.exec("COMMIT");
      return { transfer, events };
    } catch (error) {
      rollbackOwnedSqliteTransaction(this.database);
      throw error;
    }
  }

  pauseWorkItem(id: string, input: WorkItemControlRequest, now: string): WorkItem | undefined {
    return this.workItems.pauseWorkItem(id, input, now);
  }

  resumeWorkItem(id: string, input: WorkItemControlRequest, now: string): WorkItem | undefined {
    return this.workItems.resumeWorkItem(id, input, now);
  }

  cancelWorkItem(id: string, input: WorkItemControlRequest, now: string): WorkItem | undefined {
    return this.workItems.cancelWorkItem(id, input, now);
  }

  applyWorkItemControl(id: string, action: WorkItemControlAction, input: WorkItemControlRequest, now: string, eventCwd = this.paths.cwd): WorkItemControlResult {
    return this.workItems.applyWorkItemControl(id, action, input, now, this.appServerState, { store: this.controlPlane, cwd: eventCwd });
  }

  createProviderPreset(input: ProviderPresetInput, now: string): ProviderPreset {
    return this.providers.createProviderPreset(input, now);
  }

  getProviderPreset(id: string): ProviderPreset | undefined {
    return this.providers.getProviderPreset(id);
  }

  listProviderPresets(options: ListProviderPresetsOptions = {}): ProviderPreset[] {
    return this.providers.listProviderPresets(options);
  }

  updateProviderPreset(id: string, input: ProviderPresetUpdateInput, now: string): ProviderPreset | undefined {
    return this.providers.updateProviderPreset(id, input, now);
  }

  recordProviderCheckResult(id: string, result: ProviderCheckResult): ProviderPreset | undefined {
    return this.providers.recordProviderCheckResult(id, result);
  }

  getProviderCheckAuthority(id: string): ReturnType<ProviderCheckPublicationStore["getProviderCheckAuthority"]> {
    return this.providerChecks.getProviderCheckAuthority(id);
  }

  getProviderConfigurationSnapshot(id: string): ReturnType<ProviderCheckPublicationStore["getProviderConfigurationSnapshot"]> {
    return this.providerChecks.getProviderConfigurationSnapshot(id);
  }

  beginProviderCheckRequest(id: string, source: ProviderCheckSource, pendingCheck?: ProviderCheckResult): ReturnType<ProviderCheckPublicationStore["beginProviderCheckRequest"]> {
    return this.providerChecks.beginProviderCheckRequest(id, source, pendingCheck);
  }

  commitProviderCheckResult(ticket: ProviderCheckRequestTicket, result: ProviderCheckResult, cwd: string): ReturnType<ProviderCheckPublicationStore["commitProviderCheckResult"]> {
    return this.providerChecks.commitProviderCheckResult(ticket, result, cwd);
  }

  deleteProviderPreset(id: string): boolean {
    return this.providers.deleteProviderPreset(id);
  }

  setProviderSecret(providerId: string, secretValue: string, now: string): void {
    this.providers.setProviderSecret(providerId, secretValue, now);
  }

  getProviderSecret(providerId: string): string | undefined {
    return this.providers.getProviderSecret(providerId);
  }

  hasProviderSecret(providerId: string): boolean {
    return this.providers.hasProviderSecret(providerId);
  }

  deleteProviderSecret(providerId: string): boolean {
    return this.providers.deleteProviderSecret(providerId);
  }

  createMcpServer(input: CreateMcpServerInput, now: string): McpServer {
    return this.mcps.createMcpServer(input, now);
  }

  getMcpServer(id: string): McpServer | undefined {
    return this.mcps.getMcpServer(id);
  }

  getMcpAuthorityRevision(serverId: string): McpAuthorityRevision | undefined {
    return this.mcps.getMcpAuthorityRevision(serverId);
  }

  beginMcpMetadataRequest(serverId: string, kind: McpMetadataRequestKind): McpMetadataRequestTicket | undefined {
    return this.mcpMetadata.beginMcpMetadataRequest(serverId, kind);
  }

  commitMcpMetadataResult(input: CommitMcpMetadataResultInput): CommitMcpMetadataResult {
    return this.mcpMetadata.commitMcpMetadataResult(input);
  }

  listMcpServers(options: ListMcpServersOptions = {}): McpServer[] {
    return this.mcps.listMcpServers(options);
  }

  updateMcpServer(id: string, input: UpdateMcpServerInput, now: string): McpServer | undefined {
    return this.mcps.updateMcpServer(id, input, now);
  }

  updateMcpServerStatus(id: string, status: McpServerStatus, now: string): McpServer | undefined {
    return this.mcps.updateMcpServerStatus(id, status, now);
  }

  ensureCuaDriverActivationState(pluginId: string, now: string): CuaDriverActivationState {
    return this.cuaDriverActivation.ensureCuaDriverActivationState(pluginId, now);
  }

  getCuaDriverActivationState(pluginId: string): CuaDriverActivationState | undefined {
    return this.cuaDriverActivation.getCuaDriverActivationState(pluginId);
  }

  commitCuaDriverActivation(input: CommitCuaDriverActivationInput): CommitCuaDriverActivationResult {
    return this.cuaDriverActivation.commitCuaDriverActivation(input);
  }

  upsertChromeBrowserCredential(
    input: UpsertChromeBrowserCredentialInput,
    now: string,
  ): ChromeBrowserCredentialRecord {
    return this.chromeBrowserCredentials.upsertChromeBrowserCredential(input, now);
  }

  getChromeBrowserCredential(
    workspaceId: string,
    pluginId: string,
    extensionId: string,
  ): ChromeBrowserCredentialRecord | undefined {
    return this.chromeBrowserCredentials.getChromeBrowserCredential(workspaceId, pluginId, extensionId);
  }

  listChromeBrowserCredentials(
    workspaceId: string,
    pluginId: string,
  ): ChromeBrowserCredentialRecord[] {
    return this.chromeBrowserCredentials.listChromeBrowserCredentials(workspaceId, pluginId);
  }

  revokeChromeBrowserCredentials(workspaceId: string, pluginId: string, now: string): number {
    return this.chromeBrowserCredentials.revokeChromeBrowserCredentials(workspaceId, pluginId, now);
  }

  upsertMcpStatusSnapshot(snapshot: McpRuntimeStatusSnapshot, now: string): McpRuntimeStatusSnapshot {
    return this.mcps.upsertMcpStatusSnapshot(snapshot, now);
  }

  getMcpStatusSnapshot(serverId: string, now?: string): McpRuntimeStatusSnapshot | undefined {
    return this.mcps.getMcpStatusSnapshot(serverId, now);
  }

  deleteMcpStatusSnapshot(serverId: string): boolean {
    return this.mcps.deleteMcpStatusSnapshot(serverId);
  }

  countLegacyMcpServerSecrets(serverId?: string): number {
    return this.mcps.countLegacyMcpServerSecrets(serverId);
  }

  listLegacyMcpServerSecretNames(serverId: string): readonly string[] {
    return this.mcps.listLegacyMcpServerSecretNames(serverId);
  }

  deleteMcpServer(id: string): boolean {
    return this.mcps.deleteMcpServer(id);
  }

  setMcpServerSecret(serverId: string, secretName: string, secretValue: string, now: string): void {
    this.mcps.setMcpServerSecret(serverId, secretName, secretValue, now);
  }

  getMcpServerSecret(serverId: string, secretName: string): string | undefined {
    return this.mcps.getMcpServerSecret(serverId, secretName);
  }

  hasMcpServerSecret(serverId: string, secretName: string): boolean {
    return this.mcps.hasMcpServerSecret(serverId, secretName);
  }

  deleteMcpServerSecret(serverId: string, secretName: string): boolean {
    return this.mcps.deleteMcpServerSecret(serverId, secretName);
  }

  replaceMcpServerTools(serverId: string, tools: readonly ReplaceMcpServerToolInput[], now: string): McpTool[] {
    return this.mcps.replaceMcpServerTools(serverId, tools, now);
  }

  listMcpTools(options: ListMcpToolsOptions = {}): McpTool[] {
    return this.mcps.listMcpTools(options);
  }

  replaceTeammateMcpBindings(
    teammateId: string,
    bindings: readonly ReplaceTeammateMcpBindingInput[],
    now: string,
  ): TeammateMcpBinding[] {
    return this.mcps.replaceTeammateMcpBindings(teammateId, bindings, now);
  }

  upsertLingAgentChromeBrowserBinding(enabled: boolean, now: string): TeammateMcpBinding {
    return this.mcps.upsertLingAgentChromeBrowserBinding(enabled, now);
  }

  upsertLingAgentBuiltInMcpBinding(serverId: string, enabled: boolean, now: string): TeammateMcpBinding {
    return this.mcps.upsertLingAgentBuiltInMcpBinding(serverId, enabled, now);
  }

  listTeammateMcpBindings(teammateId: string): TeammateMcpBinding[] {
    return this.mcps.listTeammateMcpBindings(teammateId);
  }

  createAutomationDefinition(input: CreateAutomationDefinitionInput, now: string): AutomationDefinition {
    return this.automations.createAutomationDefinition(input, now);
  }

  getAutomationDefinition(automationId: string): AutomationDefinition | undefined {
    return this.automations.getAutomationDefinition(automationId);
  }

  listAutomationDefinitions(options: ListAutomationDefinitionsOptions = {}): AutomationDefinition[] {
    return this.automations.listAutomationDefinitions(options);
  }

  updateAutomationDefinition(
    automationId: string,
    input: UpdateAutomationDefinitionInput,
    now: string,
  ): AutomationDefinition | undefined {
    return this.automations.updateAutomationDefinition(automationId, input, now);
  }

  archiveAutomationDefinition(automationId: string, now: string): AutomationDefinition | undefined {
    return this.automations.archiveAutomationDefinition(automationId, now);
  }

  createAutomationDraft(input: CreateAutomationDraftInput, now: string): AutomationDraft {
    return this.automations.createAutomationDraft(input, now);
  }

  getAutomationDraft(draftId: string): AutomationDraft | undefined {
    return this.automations.getAutomationDraft(draftId);
  }

  listAutomationDrafts(options: ListAutomationDraftsOptions = {}): AutomationDraft[] {
    return this.automations.listAutomationDrafts(options);
  }

  updateAutomationDraft(draftId: string, input: UpdateAutomationDraftInput, now: string): AutomationDraft | undefined {
    return this.automations.updateAutomationDraft(draftId, input, now);
  }

  discardAutomationDraft(draftId: string, now: string): AutomationDraft | undefined {
    return this.automations.discardAutomationDraft(draftId, now);
  }

  confirmAutomationDraft(expectedDraft: AutomationDraft, now: string): AutomationDraftConfirmationResult {
    return this.automations.confirmAutomationDraft(expectedDraft, now);
  }

  createAutomationRun(input: CreateAutomationRunInput, now: string): AutomationRun {
    return this.automations.createAutomationRun(input, now);
  }

  getAutomationCoordinationSchedule(automationId: string) {
    return this.scheduledCoordination.schedule(automationId);
  }

  configureAutomationCoordination(input: Parameters<RunStore["configureAutomationCoordination"]>[0], now: string) {
    return this.scheduledCoordination.configure(input, now);
  }

  admitScheduledCoordination(input: Parameters<RunStore["admitScheduledCoordination"]>[0], now: string, cwd = this.paths.cwd) {
    return this.scheduledCoordination.admit(input, now, cwd);
  }

  readScheduledCoordinationRound(recordId: string) {
    return this.scheduledCoordination.readRound(recordId);
  }

  getCurrentScheduledCoordinationAutomationDigest(recordId: string) {
    const round = this.scheduledCoordination.readRound(recordId);
    return round && this.scheduledCoordination.currentAutomationDigest(round);
  }

  findScheduledCoordinationRound(automationRunId: string) {
    return this.scheduledCoordination.findRound(automationRunId);
  }

  listOpenScheduledCoordinationRounds() {
    return this.scheduledCoordination.listOpenRounds();
  }

  closeScheduledCoordination(input: Parameters<RunStore["closeScheduledCoordination"]>[0], now: string, cwd = this.paths.cwd) {
    return this.scheduledCoordination.close(input, now, cwd);
  }

  registerScheduledCoordinationDecision(...args: Parameters<RunStore["registerScheduledCoordinationDecision"]>) {
    return this.scheduledCoordination.registerDecision(...args);
  }

  readScheduledCoordinationDecisions(workItemId: string, roundId: string) {
    return this.scheduledCoordination.readDecisions(workItemId, roundId);
  }

  listPendingScheduledCoordinationDecisionRounds(limit: number) {
    return this.scheduledCoordination.listPendingDecisionRounds(limit);
  }

  getPendingScheduledCoordinationDecision(roundId: string) {
    return this.scheduledCoordination.pendingDecision(roundId);
  }

  settleScheduledCoordinationDecision(...args: Parameters<RunStore["settleScheduledCoordinationDecision"]>) {
    return this.scheduledCoordination.settleDecision(...args);
  }

  appendScheduledCoordinationEvaluation(...args: Parameters<RunStore["appendScheduledCoordinationEvaluation"]>) {
    return this.scheduledCoordination.appendEvaluation(...args);
  }

  getAutomationRun(automationRunId: string): AutomationRun | undefined {
    const run = this.automations.getAutomationRun(automationRunId);
    const round = run && this.findScheduledCoordinationRound(run.id);
    return run && round ? { ...run, coordinationRoundId: round.recordId } : run;
  }

  findAutomationRunByIdempotencyKey(idempotencyKey: string): AutomationRun | undefined {
    return this.automations.findAutomationRunByIdempotencyKey(idempotencyKey);
  }

  listAutomationRuns(options: ListAutomationRunsOptions = {}): AutomationRun[] {
    return this.automations.listAutomationRuns(options).map(run => {
      const round = this.findScheduledCoordinationRound(run.id);
      return round ? { ...run, coordinationRoundId: round.recordId } : run;
    });
  }

  updateAutomationRun(automationRunId: string, input: UpdateAutomationRunInput, now: string): AutomationRun | undefined {
    return this.automations.updateAutomationRun(automationRunId, input, now);
  }

  getAutomationMonitorSnapshot(automationId: string): AutomationMonitorSnapshot | undefined {
    return this.automations.getAutomationMonitorSnapshot(automationId);
  }

  recordAutomationMonitorSnapshot(
    input: RecordAutomationMonitorSnapshotInput,
    now: string,
  ): RecordAutomationMonitorSnapshotResult {
    return this.automations.recordAutomationMonitorSnapshot(input, now);
  }

  putAutomationEventSource(...args: Parameters<AutomationEventStore["putAutomationEventSource"]>): ReturnType<AutomationEventStore["putAutomationEventSource"]> {
    return this.automationEvents.putAutomationEventSource(...args);
  }
  getAutomationEventSource(...args: Parameters<AutomationEventStore["getAutomationEventSource"]>): ReturnType<AutomationEventStore["getAutomationEventSource"]> {
    return this.automationEvents.getAutomationEventSource(...args);
  }
  listAutomationEventSources(...args: Parameters<AutomationEventStore["listAutomationEventSources"]>): ReturnType<AutomationEventStore["listAutomationEventSources"]> {
    return this.automationEvents.listAutomationEventSources(...args);
  }
  acceptAutomationEvent(...args: Parameters<AutomationEventStore["acceptAutomationEvent"]>): ReturnType<AutomationEventStore["acceptAutomationEvent"]> {
    return this.automationEvents.acceptAutomationEvent(...args);
  }
  listAutomationEvents(...args: Parameters<AutomationEventStore["listAutomationEvents"]>): ReturnType<AutomationEventStore["listAutomationEvents"]> {
    return this.automationEvents.listAutomationEvents(...args);
  }
  getAutomationEvent(...args: Parameters<AutomationEventStore["getAutomationEvent"]>): ReturnType<AutomationEventStore["getAutomationEvent"]> {
    return this.automationEvents.getAutomationEvent(...args);
  }
  claimAutomationEventDispatch(...args: Parameters<AutomationEventStore["claimAutomationEventDispatch"]>): ReturnType<AutomationEventStore["claimAutomationEventDispatch"]> {
    return this.automationEvents.claimAutomationEventDispatch(...args);
  }
  finishAutomationEventDispatch(...args: Parameters<AutomationEventStore["finishAutomationEventDispatch"]>): ReturnType<AutomationEventStore["finishAutomationEventDispatch"]> {
    return this.automationEvents.finishAutomationEventDispatch(...args);
  }
  listAutomationEventDispatches(...args: Parameters<AutomationEventStore["listAutomationEventDispatches"]>): ReturnType<AutomationEventStore["listAutomationEventDispatches"]> {
    return this.automationEvents.listAutomationEventDispatches(...args);
  }
  getAutomationEventDispatch(...args: Parameters<AutomationEventStore["getAutomationEventDispatch"]>): ReturnType<AutomationEventStore["getAutomationEventDispatch"]> {
    return this.automationEvents.getAutomationEventDispatch(...args);
  }
  getAutomationRunResultText(...args: Parameters<AutomationEventStore["getAutomationRunResultText"]>): ReturnType<AutomationEventStore["getAutomationRunResultText"]> {
    return this.automationEvents.getAutomationRunResultText(...args);
  }
  reconcileAutomationDeliveries(...args: Parameters<AutomationEventStore["reconcileAutomationDeliveries"]>): ReturnType<AutomationEventStore["reconcileAutomationDeliveries"]> {
    return this.automationEvents.reconcileAutomationDeliveries(...args);
  }
  claimAutomationDelivery(...args: Parameters<AutomationEventStore["claimAutomationDelivery"]>): ReturnType<AutomationEventStore["claimAutomationDelivery"]> {
    return this.automationEvents.claimAutomationDelivery(...args);
  }
  settleAutomationDelivery(...args: Parameters<AutomationEventStore["settleAutomationDelivery"]>): ReturnType<AutomationEventStore["settleAutomationDelivery"]> {
    return this.automationEvents.settleAutomationDelivery(...args);
  }
  reconcileAutomationDelivery(...args: Parameters<AutomationEventStore["reconcileAutomationDelivery"]>): ReturnType<AutomationEventStore["reconcileAutomationDelivery"]> {
    return this.automationEvents.reconcileAutomationDelivery(...args);
  }
  listAutomationDeliveries(...args: Parameters<AutomationEventStore["listAutomationDeliveries"]>): ReturnType<AutomationEventStore["listAutomationDeliveries"]> {
    return this.automationEvents.listAutomationDeliveries(...args);
  }

  listManagedPlugins(options: ListManagedPluginsOptions = {}): ManagedPluginRecord[] {
    return this.managedPlugins.listManagedPlugins(options);
  }

  getManagedPlugin(pluginId: string): ManagedPluginRecord | undefined {
    return this.managedPlugins.getManagedPlugin(pluginId);
  }

  commitManagedSkillPackChange(write: () => void): void {
    this.database.exec("BEGIN IMMEDIATE");
    this.skillPackTransactionDepth += 1;
    try {
      write();
      this.database.exec("COMMIT");
    } catch (error) {
      rollbackOwnedSqliteTransaction(this.database);
      throw error;
    } finally {
      this.skillPackTransactionDepth -= 1;
    }
  }

  upsertManagedPlugin(input: UpsertManagedPluginInput, now: string): ManagedPluginRecord {
    return this.managedPlugins.upsertManagedPlugin(input, now);
  }

  updateManagedPlugin(pluginId: string, input: UpdateManagedPluginInput, now: string): ManagedPluginRecord | undefined {
    return this.managedPlugins.updateManagedPlugin(pluginId, input, now);
  }

  replaceManagedPluginContributions(
    pluginId: string,
    contributions: readonly UpsertManagedPluginContributionInput[],
    now: string,
  ): ManagedPluginContributionRecord[] {
    return this.managedPlugins.replaceManagedPluginContributions(pluginId, contributions, now);
  }

  listManagedPluginContributions(pluginId?: string): ManagedPluginContributionRecord[] {
    return this.managedPlugins.listManagedPluginContributions(pluginId);
  }

  upsertManagedPluginHealthSnapshot(snapshot: ManagedPluginHealthSnapshot, now: string): ManagedPluginHealthSnapshot {
    return this.managedPlugins.upsertManagedPluginHealthSnapshot(snapshot, now);
  }

  getManagedPluginHealthSnapshot(pluginId: string, now?: string): ManagedPluginHealthSnapshot | undefined {
    return this.managedPlugins.getManagedPluginHealthSnapshot(pluginId, now);
  }

  appendManagedPluginEvent(input: CreateManagedPluginEventInput, now: string): ManagedPluginEvent {
    return this.managedPlugins.appendManagedPluginEvent(input, now);
  }

  listManagedPluginEvents(options: ListManagedPluginEventsOptions = {}): ManagedPluginEvent[] {
    return this.managedPlugins.listManagedPluginEvents(options);
  }

  upsertManagedPluginPackage(input: UpsertManagedPluginPackageInput, now: string): ManagedPluginPackageRecord {
    return this.managedPlugins.upsertManagedPluginPackage(input, now);
  }

  markManagedPluginPackageUninstalled(pluginId: string, now: string): ManagedPluginPackageRecord | undefined {
    return this.managedPlugins.markManagedPluginPackageUninstalled(pluginId, now);
  }

  getManagedPluginPackage(pluginId: string): ManagedPluginPackageRecord | undefined {
    return this.managedPlugins.getManagedPluginPackage(pluginId);
  }

  listManagedPluginPackages(options: { readonly status?: ManagedPluginPackageRecord["status"] } = {}): ManagedPluginPackageRecord[] {
    return this.managedPlugins.listManagedPluginPackages(options);
  }

  createManagedPluginRuntimeSnapshot(input: CreateManagedPluginRuntimeSnapshotInput): ManagedPluginRuntimeSnapshot {
    return this.managedPlugins.createManagedPluginRuntimeSnapshot(input);
  }

  getManagedPluginRuntimeSnapshot(id: string): ManagedPluginRuntimeSnapshot | undefined {
    return this.managedPlugins.getManagedPluginRuntimeSnapshot(id);
  }

  getManagedPluginRuntimeSnapshotForRun(runId: string): ManagedPluginRuntimeSnapshot | undefined {
    return this.managedPlugins.getManagedPluginRuntimeSnapshotForRun(runId);
  }

  createMediaJob(input: CreateMediaJobInput, now: string): MediaJob {
    return this.mediaJobs.createMediaJob(input, now);
  }

  createOrReuseConversationMediaJob(
    input: CreateOrReuseConversationMediaJobInput,
    now: string,
  ): CreateOrReuseConversationMediaJobResult {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const executionAdmission = assertConversationMediaExecutionAdmission(this.database, input);
      const existingWorkUnit = this.runtimeWorkUnits.findWorkUnitByIdempotency({
        kind: "media_job",
        ownerType: "conversation_run",
        ownerId: input.runId,
        idempotencyKey: input.idempotencyKey,
      });
      if (existingWorkUnit) {
        assertReusableConversationMediaExecutionAdmission(existingWorkUnit, input, executionAdmission);
        const existingJob = existingWorkUnit.linkedMediaJobId
          ? this.mediaJobs.getMediaJob(existingWorkUnit.linkedMediaJobId)
          : undefined;
        if (!existingJob) {
          throw new Error(`Conversation media work unit is missing its media job: ${existingWorkUnit.id}`);
        }
        this.database.exec("COMMIT");
        return { mediaJob: existingJob, workUnit: existingWorkUnit, reused: true };
      }

      const mediaJob = this.mediaJobs.createMediaJob(input.mediaJob, now);
      const workUnit = this.runtimeWorkUnits.createWorkUnit({
        workspaceId: DEFAULT_WORKSPACE_ID,
        kind: "media_job",
        ownerType: "conversation_run",
        ownerId: input.runId,
        channelId: input.channelId,
        teammateId: input.teammateId,
        providerPresetId: mediaJob.providerPresetId,
        idempotencyKey: input.idempotencyKey,
        createdByActor: "user",
        request: {
          source: "conversation_media_tool",
          toolCallId: input.toolCallId,
          target: input.target,
          mediaJobId: mediaJob.id,
          operation: mediaJob.operation,
          ...(executionAdmission ? { executionAdmission } : {}),
        },
        linkedRunId: input.runId,
        linkedMessageId: input.linkedMessageId,
        linkedMediaJobId: mediaJob.id,
        now,
      }, executionAdmission);
      this.database.exec("COMMIT");
      return { mediaJob, workUnit, reused: false };
    } catch (error) {
      rollbackOwnedSqliteTransaction(this.database);
      throw error;
    }
  }

  getMediaJob(id: string): MediaJob | undefined {
    return this.mediaJobs.getMediaJob(id);
  }

  listMediaJobs(options: ListMediaJobsOptions = {}): MediaJob[] {
    return this.mediaJobs.listMediaJobs(options);
  }

  updateMediaJobStatus(id: string, input: UpdateMediaJobStatusInput, now: string): MediaJob | undefined {
    return this.mediaJobs.updateMediaJobStatus(id, input, now);
  }

  createMediaProject(input: CreateMediaProjectInput, now: string): MediaProject {
    return this.mediaJobs.createMediaProject(input, now);
  }

  getMediaProject(id: string): MediaProject | undefined {
    return this.mediaJobs.getMediaProject(id);
  }

  listMediaProjects(): MediaProject[] {
    return this.mediaJobs.listMediaProjects();
  }

  updateMediaProject(id: string, input: UpdateMediaProjectInput, now: string): MediaProject | undefined {
    return this.mediaJobs.updateMediaProject(id, input, now);
  }

  deleteMediaProject(id: string): boolean {
    return this.mediaJobs.deleteMediaProject(id);
  }

  createMediaProjectAsset(input: CreateMediaProjectAssetInput, now: string): MediaProjectAsset {
    return this.mediaJobs.createMediaProjectAsset(input, now);
  }

  getMediaProjectAsset(id: string): MediaProjectAsset | undefined {
    return this.mediaJobs.getMediaProjectAsset(id);
  }

  listMediaProjectAssets(projectId: string): MediaProjectAsset[] {
    return this.mediaJobs.listMediaProjectAssets(projectId);
  }

  findMediaProjectAssetByChecksum(projectId: string, checksum: string): MediaProjectAsset | undefined {
    return this.mediaJobs.findMediaProjectAssetByChecksum(projectId, checksum);
  }

  deleteMediaProjectAsset(id: string): boolean {
    return this.mediaJobs.deleteMediaProjectAsset(id);
  }

  createMediaScene(input: CreateMediaSceneInput, now: string): MediaScene {
    return this.mediaJobs.createMediaScene(input, now);
  }

  getMediaScene(id: string): MediaScene | undefined {
    return this.mediaJobs.getMediaScene(id);
  }

  listMediaScenes(projectId: string): MediaScene[] {
    return this.mediaJobs.listMediaScenes(projectId);
  }

  updateMediaScene(id: string, input: UpdateMediaSceneInput, now: string): MediaScene | undefined {
    return this.mediaJobs.updateMediaScene(id, input, now);
  }

  reorderMediaScenes(projectId: string, sceneIds: readonly string[], now: string): MediaScene[] {
    return this.mediaJobs.reorderMediaScenes(projectId, sceneIds, now);
  }

  deleteMediaScene(id: string): boolean {
    return this.mediaJobs.deleteMediaScene(id);
  }

  createMediaSceneRun(input: CreateMediaSceneRunInput, now: string): MediaSceneRun {
    return this.mediaJobs.createMediaSceneRun(input, now);
  }

  listMediaSceneRuns(options: { readonly projectId?: string; readonly sceneId?: string }): MediaSceneRun[] {
    return this.mediaJobs.listMediaSceneRuns(options);
  }

  getMediaSceneRun(id: string): MediaSceneRun | undefined {
    return this.mediaJobs.getMediaSceneRun(id);
  }

  getMediaSceneRunByMediaJobId(mediaJobId: string): MediaSceneRun | undefined {
    return this.mediaJobs.getMediaSceneRunByMediaJobId(mediaJobId);
  }

  upsertMediaJobExecutionHandle(input: UpsertMediaJobExecutionHandleInput, now: string): MediaJobExecutionHandle {
    return this.mediaJobs.upsertMediaJobExecutionHandle(input, now);
  }

  getMediaJobExecutionHandle(mediaJobId: string): MediaJobExecutionHandle | undefined {
    return this.mediaJobs.getMediaJobExecutionHandle(mediaJobId);
  }

  listMediaJobExecutionHandles(): MediaJobExecutionHandle[] {
    return this.mediaJobs.listMediaJobExecutionHandles();
  }

  deleteMediaJobExecutionHandle(mediaJobId: string): boolean {
    return this.mediaJobs.deleteMediaJobExecutionHandle(mediaJobId);
  }

  createMediaWorkflowConnection(input: CreateMediaWorkflowConnectionInput, now: string): MediaWorkflowConnection {
    return this.mediaWorkflows.createConnection(input, now);
  }

  getMediaWorkflowConnection(id: string): MediaWorkflowConnection | undefined {
    return this.mediaWorkflows.getConnection(id);
  }

  getMediaWorkflowConnectionCheckState(id: string): MediaWorkflowConnectionCheckState | undefined {
    return this.mediaWorkflows.getConnectionCheckState(id);
  }

  beginMediaWorkflowConnectionCheck(id: string): MediaWorkflowConnectionCheckAdmission | undefined {
    return this.mediaWorkflows.beginConnectionCheck(id);
  }

  commitMediaWorkflowConnectionCheck(ticket: MediaWorkflowConnectionCheckTicket, health: MediaWorkflowConnectionHealth, now: string): MediaWorkflowConnectionCheckPublication {
    return this.mediaWorkflows.commitConnectionCheck(ticket, health, now);
  }

  listMediaWorkflowConnections(): MediaWorkflowConnection[] {
    return this.mediaWorkflows.listConnections();
  }

  updateMediaWorkflowConnection(id: string, input: UpdateMediaWorkflowConnectionInput, now: string): MediaWorkflowConnection | undefined {
    return this.mediaWorkflows.updateConnection(id, input, now);
  }

  deleteMediaWorkflowConnection(id: string): boolean {
    return this.mediaWorkflows.deleteConnection(id);
  }

  createMediaWorkflowDefinition(input: CreateMediaWorkflowDefinitionInput, now: string): MediaWorkflowDefinition {
    return this.mediaWorkflows.createDefinition(input, now);
  }

  getMediaWorkflowDefinition(id: string): MediaWorkflowDefinition | undefined {
    return this.mediaWorkflows.getDefinition(id);
  }

  listMediaWorkflowDefinitions(options: ListMediaWorkflowDefinitionsOptions = {}): MediaWorkflowDefinition[] {
    return this.mediaWorkflows.listDefinitions(options);
  }

  updateMediaWorkflowDefinition(id: string, input: UpdateMediaWorkflowDefinitionInput, now: string): MediaWorkflowDefinition | undefined {
    return this.mediaWorkflows.updateDefinition(id, input, now);
  }

  deleteMediaWorkflowDefinition(id: string): boolean {
    return this.mediaWorkflows.deleteDefinition(id);
  }

  createMediaWorkflowVersion(input: CreateMediaWorkflowVersionInput, now: string): MediaWorkflowVersion {
    return this.mediaWorkflows.createVersion(input, now);
  }

  getMediaWorkflowVersion(id: string): MediaWorkflowVersion | undefined {
    return this.mediaWorkflows.getVersion(id);
  }

  listMediaWorkflowVersions(workflowDefinitionId: string): MediaWorkflowVersion[] {
    return this.mediaWorkflows.listVersions(workflowDefinitionId);
  }

  setMediaWorkflowVersionTestJob(id: string, mediaJobId: string): MediaWorkflowVersion | undefined {
    return this.mediaWorkflows.setVersionTestJob(id, mediaJobId);
  }

  createApprovalRequest(input: CreateApprovalRequestInput, now: string): ApprovalRequest {
    return this.approvalRequests.createApprovalRequest(input, now);
  }

  createExecutionApprovalRequest(input: CreateApprovalRequestInput & { readonly runId: string }, sourceFence: RuntimeAttemptFenceV1, now: string): ApprovalRequest {
    return this.approvalRequests.createExecutionApprovalRequest(input, sourceFence, now);
  }

  getApprovalRequest(id: string): ApprovalRequest | undefined {
    return this.approvalRequests.getApprovalRequest(id);
  }

  listApprovalPostCommitEffects(options: Parameters<RunStore["listApprovalPostCommitEffects"]>[0] = {}) {
    return this.approvalPostCommit.list(options);
  }

  claimApprovalPostCommitEffect(
    approvalId: string,
    effectKind: Parameters<RunStore["claimApprovalPostCommitEffect"]>[1],
    input: Parameters<RunStore["claimApprovalPostCommitEffect"]>[2],
    now: string,
  ) {
    return this.approvalPostCommit.claim(approvalId, effectKind, input, now);
  }

  settleApprovalPostCommitEffect(
    approvalId: string,
    effectKind: Parameters<RunStore["settleApprovalPostCommitEffect"]>[1],
    input: Parameters<RunStore["settleApprovalPostCommitEffect"]>[2],
    now: string,
  ) {
    return this.approvalPostCommit.settle(approvalId, effectKind, input, now);
  }

  recoverExpiredApprovalPostCommitClaim(
    approvalId: string,
    effectKind: Parameters<RunStore["recoverExpiredApprovalPostCommitClaim"]>[1],
    input: Parameters<RunStore["recoverExpiredApprovalPostCommitClaim"]>[2],
    now: string,
  ) {
    return this.approvalPostCommit.recoverExpiredClaim(approvalId, effectKind, input, now);
  }

  quarantineMediaApprovalSubmission(approvalId: string, mediaJobId: string, now: string) {
    return this.approvalPostCommit.quarantineMediaSubmission(approvalId, mediaJobId, now);
  }

  listApprovalRequests(options: ListApprovalRequestsOptions = {}): ApprovalRequest[] {
    return this.approvalRequests.listApprovalRequests(options);
  }

  approveApprovalRequest(id: string, input: ResolveApprovalRequestInput, now: string): ApprovalRequest | undefined {
    return this.approvalRequests.approveApprovalRequest(id, input, now);
  }

  resolveApprovalBySystemReviewer(
    input: import("../approval-types.js").ResolveApprovalBySystemReviewerInput,
    now: string,
  ): import("../approval-types.js").ResolveApprovalBySystemReviewerResult {
    return this.approvalRequests.resolveApprovalBySystemReviewer(input, now);
  }

  isRecoverableApprovalReviewOwner(approvalId: string, sourceFence: RuntimeAttemptFenceV1): boolean {
    return this.approvalRequests.isRecoverableApprovalReviewOwner(approvalId, sourceFence);
  }

  denyApprovalRequest(id: string, input: ResolveApprovalRequestInput, now: string): ApprovalRequest | undefined {
    return this.approvalRequests.denyApprovalRequest(id, input, now);
  }

  expireApprovalRequest(id: string, input: ResolveApprovalRequestInput, now: string): ApprovalRequest | undefined {
    return this.approvalRequests.expireApprovalRequest(id, input, now);
  }

  cancelApprovalRequest(id: string, input: ResolveApprovalRequestInput, now: string): ApprovalRequest | undefined {
    return this.approvalRequests.cancelApprovalRequest(id, input, now);
  }

  listApprovalCommandRules(options: { readonly includeRevoked?: boolean } = {}): ApprovalCommandRule[] {
    return this.approvalRequests.listApprovalCommandRules(options);
  }

  findMatchingApprovalCommandRule(toolName: "bash", argv: readonly string[], cwd?: string): ApprovalCommandRule | undefined {
    return this.approvalRequests.findMatchingApprovalCommandRule(toolName, argv, cwd ?? this.paths.cwd);
  }

  revokeApprovalCommandRule(id: string, now: string): ApprovalCommandRule | undefined {
    return this.approvalRequests.revokeApprovalCommandRule(id, now);
  }

  createApprovalCheckpoint(input: CreateApprovalCheckpointInput, now: string): LingApprovalCheckpoint {
    return this.approvalCheckpoints.createApprovalCheckpoint(input, now);
  }

  getApprovalCheckpoint(id: string): LingApprovalCheckpoint | undefined {
    return this.approvalCheckpoints.getApprovalCheckpoint(id);
  }

  getApprovalCheckpointForApproval(approvalId: string): LingApprovalCheckpoint | undefined {
    return this.approvalCheckpoints.getApprovalCheckpointForApproval(approvalId);
  }

  listApprovalCheckpoints(options: ListApprovalCheckpointsOptions = {}): LingApprovalCheckpoint[] {
    return this.approvalCheckpoints.listApprovalCheckpoints(options);
  }

  updateApprovalCheckpointStatus(
    id: string,
    input: UpdateApprovalCheckpointStatusInput,
    now: string,
  ): LingApprovalCheckpoint | undefined {
    return this.approvalCheckpoints.updateApprovalCheckpointStatus(id, input, now);
  }

  commitApprovalResumeClaim(input: CommitApprovalResumeClaimInput): CommitApprovalResumeClaimResult {
    return this.approvalResumes.commitApprovalResumeClaim(input);
  }

  commitApprovalResumeSuspension(
    input: CommitApprovalResumeSuspensionInput,
  ): CommitApprovalResumeSuspensionResult {
    return this.approvalResumes.commitApprovalResumeSuspension(input);
  }

  commitApprovalResumeTerminal(input: CommitApprovalResumeTerminalInput): CommitApprovalResumeTerminalResult {
    return this.approvalResumes.commitApprovalResumeTerminal(input);
  }

  getApprovalPolicy(): ApprovalPolicy {
    return this.approvalPolicies.getApprovalPolicy();
  }

  updateApprovalPolicy(input: ApprovalPolicyUpdateInput, now: string): ApprovalPolicy {
    return this.approvalPolicies.updateApprovalPolicy(input, now);
  }

  close(): void {
    this.retireRuntimeHostCapacity?.();
    this.retireDelegationHost?.();
    this.hostOfficeLocalDirectoryV2.retireBridge();
    if (this.database.isOpen) {
      this.database.close();
    }
  }

  private ensureDefaultWorkspace(): void {
    const now = new Date().toISOString();
    this.database
      .prepare(`
        INSERT INTO workspaces (id, name, default_provider_preset_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
      `)
      .run(DEFAULT_WORKSPACE_ID, "Default Workspace", null, now, now);
  }

  private ensureDefaultAiTeammates(): void {
    this.teammateBootstrap.ensureDefaultAiTeammates();
    this.aiCouncils.ensureBuiltinDevelopmentCouncil(new Date().toISOString());
  }

  private hasMigration(version: number): boolean {
    return Boolean(this.database.prepare("SELECT version FROM schema_migrations WHERE version = ?").get(version));
  }

  private hasColumn(tableName: string, columnName: string): boolean {
    return this.database
      .prepare(`PRAGMA table_info(${tableName})`)
      .all()
      .some((row) => readString(row, "name") === columnName);
  }

  private hasTable(tableName: string): boolean {
    return Boolean(
      this.database
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(tableName),
    );
  }

  private recordMigration(version: number, name: string): void {
    this.database
      .prepare("INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)")
      .run(version, name, new Date().toISOString());
  }

  private applyContinuityV2AuthorityCutover(): void {
    if (this.hasMigration(CONTINUITY_V2_STORAGE_MIGRATION_VERSION)) return;
    const appliedAt = new Date().toISOString();
    const recoveryDirectory = join(this.paths.rootDir, "recovery", CONTINUITY_V2_MIGRATION_ID);
    const manifestPath = join(recoveryDirectory, CONTINUITY_V2_RECOVERY_MANIFEST_NAME);
    this.database.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    if (existsSync(manifestPath)) {
      verifyContinuityMigrationRecoveryPoint(manifestPath, this.paths.databasePath);
    } else {
      createContinuityMigrationRecoveryPoint({
        database: this.database,
        databasePath: this.paths.databasePath,
        recoveryDirectory,
        createdAt: appliedAt,
      });
    }
    applyContinuityV2StorageMigration({
      database: this.database,
      appliedAt,
      hasMigration: (version) => this.hasMigration(version),
      recordMigration: (version, name) => this.recordMigration(version, name),
    });
  }

  private createLegacyDecisionFixture(input: CreateChannelDecisionInput, now: string): ChannelDecision {
    const decision: ChannelDecision = {
      id: createChannelDecisionId(), workspaceId: DEFAULT_WORKSPACE_ID, channelId: input.channelId,
      ...(input.sourceMessageId ? { sourceMessageId: input.sourceMessageId } : {}),
      ...(input.sourceTaskId ? { sourceTaskId: input.sourceTaskId } : {}),
      ...(input.sourceRunId ? { sourceRunId: input.sourceRunId } : {}),
      title: input.title, decision: input.decision, rationale: input.rationale ?? "",
      alternatives: input.alternatives ?? [], status: input.status ?? "active",
      ...(input.supersedesDecisionId ? { supersedesDecisionId: input.supersedesDecisionId } : {}),
      createdBy: input.createdBy, createdAt: now, updatedAt: now,
    };
    this.database.prepare(`
      INSERT INTO channel_decisions (
        id, workspace_id, channel_id, source_message_id, source_task_id, source_run_id,
        title, decision, rationale, alternatives_json, status, supersedes_decision_id,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      decision.id, decision.workspaceId, decision.channelId, decision.sourceMessageId ?? null,
      decision.sourceTaskId ?? null, decision.sourceRunId ?? null, decision.title,
      decision.decision, decision.rationale, JSON.stringify(decision.alternatives), decision.status,
      decision.supersedesDecisionId ?? null, decision.createdBy, now, now,
    );
    return decision;
  }

  private createLegacyHandoffFixture(input: CreateChannelHandoffInput, now: string): ChannelHandoff {
    const handoff: ChannelHandoff = {
      id: createChannelHandoffId(), workspaceId: DEFAULT_WORKSPACE_ID, channelId: input.channelId,
      ...(input.sourceMessageId ? { sourceMessageId: input.sourceMessageId } : {}),
      ...(input.sourceTaskId ? { sourceTaskId: input.sourceTaskId } : {}),
      ...(input.sourceRunId ? { sourceRunId: input.sourceRunId } : {}),
      fromParticipantId: input.fromParticipantId, fromParticipantLabel: input.fromParticipantLabel,
      toParticipantId: input.toParticipantId, toParticipantLabel: input.toParticipantLabel,
      reason: input.reason, requiredInput: input.requiredInput, expectedOutput: input.expectedOutput,
      status: input.status ?? "proposed", createdBy: input.createdBy, createdAt: now, updatedAt: now,
    };
    this.database.prepare(`
      INSERT INTO channel_handoffs (
        id, workspace_id, channel_id, source_message_id, source_task_id, source_run_id,
        from_participant_id, from_participant_label, to_participant_id, to_participant_label,
        reason, required_input, expected_output, status, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      handoff.id, handoff.workspaceId, handoff.channelId, handoff.sourceMessageId ?? null,
      handoff.sourceTaskId ?? null, handoff.sourceRunId ?? null, handoff.fromParticipantId,
      handoff.fromParticipantLabel, handoff.toParticipantId, handoff.toParticipantLabel,
      handoff.reason, handoff.requiredInput, handoff.expectedOutput, handoff.status,
      handoff.createdBy, now, now,
    );
    return handoff;
  }

  private createLegacyExecutionProposalFixture(
    input: CreateChannelExecutionProposalInput,
    now: string,
  ): ChannelExecutionProposal {
    const proposal: ChannelExecutionProposal = {
      id: createChannelExecutionProposalId(), revision: 1, workspaceId: DEFAULT_WORKSPACE_ID,
      channelId: input.channelId, sourceMessageId: input.sourceMessageId,
      proposedByTeammateId: input.proposedByTeammateId, title: input.title, prompt: input.prompt,
      assigneeTeammateId: input.assigneeTeammateId, acceptanceCriteria: input.acceptanceCriteria ?? [],
      collaborationSteps: input.collaborationSteps ?? [], requiredTools: input.requiredTools ?? [],
      ...(input.riskSummary ? { riskSummary: input.riskSummary } : {}),
      ...(input.responseLanguage ? { responseLanguage: input.responseLanguage } : {}),
      ...(input.shaping ? { shaping: input.shaping } : {}), status: input.status ?? "draft",
      ...(input.linkedTaskId ? { linkedTaskId: input.linkedTaskId } : {}),
      ...(input.linkedRunId ? { linkedRunId: input.linkedRunId } : {}),
      ...(input.linkedWorkflowId ? { linkedWorkflowId: input.linkedWorkflowId } : {}),
      ...(input.errorMessage ? { errorMessage: input.errorMessage } : {}), createdAt: now, updatedAt: now,
    };
    this.database.prepare(`
      INSERT INTO channel_execution_proposals (
        id, revision, workspace_id, channel_id, source_message_id, proposed_by_teammate_id,
        title, prompt, assignee_teammate_id, acceptance_criteria_json,
        collaboration_steps_json, required_tools_json, risk_summary, response_language,
        shaping_json, status, linked_task_id, linked_run_id, linked_workflow_id,
        error_message, confirmation_claim_id, confirmation_claim_expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      proposal.id, proposal.revision, proposal.workspaceId, proposal.channelId, proposal.sourceMessageId,
      proposal.proposedByTeammateId, proposal.title, proposal.prompt, proposal.assigneeTeammateId,
      JSON.stringify(proposal.acceptanceCriteria), JSON.stringify(proposal.collaborationSteps),
      JSON.stringify(proposal.requiredTools), proposal.riskSummary ?? null, proposal.responseLanguage ?? null,
      proposal.shaping ? JSON.stringify(proposal.shaping) : null, proposal.status,
      proposal.linkedTaskId ?? null, proposal.linkedRunId ?? null, proposal.linkedWorkflowId ?? null,
      proposal.errorMessage ?? null, null, null, now, now,
    );
    return proposal;
  }

  private createLegacyRouteDecisionFixture(
    input: CreateChannelMessageRouteDecisionInput,
    now: string,
  ): ChannelMessageRouteDecision {
    const decision: ChannelMessageRouteDecision = {
      schemaVersion: 1, id: createChannelMessageRouteDecisionId(), workspaceId: DEFAULT_WORKSPACE_ID,
      channelId: input.channelId, sourceMessageId: input.sourceMessageId,
      ...(input.replyMessageId ? { replyMessageId: input.replyMessageId } : {}),
      mode: input.mode, action: input.action,
      ...(input.selectedTeammateId ? { selectedTeammateId: input.selectedTeammateId } : {}),
      ...(input.selectedProviderPresetId ? { selectedProviderPresetId: input.selectedProviderPresetId } : {}),
      ...(input.confidence !== undefined ? { confidence: input.confidence } : {}), reason: input.reason,
      alternativesConsidered: input.alternativesConsidered ?? [],
      ...(input.contextPack ? { contextPack: input.contextPack } : {}), status: input.status,
      createdBy: input.createdBy, ...(input.errorMessage ? { errorMessage: input.errorMessage } : {}),
      createdAt: now, updatedAt: now,
    };
    this.database.prepare(`
      INSERT INTO channel_message_route_decisions (
        id, schema_version, workspace_id, channel_id, source_message_id, reply_message_id,
        mode, action, selected_teammate_id, selected_provider_preset_id, confidence,
        reason, alternatives_json, context_pack_json, status, created_by, error_message,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      decision.id, decision.schemaVersion, decision.workspaceId, decision.channelId,
      decision.sourceMessageId, decision.replyMessageId ?? null, decision.mode, decision.action,
      decision.selectedTeammateId ?? null, decision.selectedProviderPresetId ?? null,
      decision.confidence ?? null, decision.reason, JSON.stringify(decision.alternativesConsidered),
      decision.contextPack ? JSON.stringify(decision.contextPack) : null, decision.status,
      decision.createdBy, decision.errorMessage ?? null, now, now,
    );
    return decision;
  }

  private createLegacyContextSummaryFixture(
    input: CreateChannelContextSummaryInput,
    now: string,
  ): ChannelContextSummary {
    const summary: ChannelContextSummary = {
      id: createChannelContextSummaryId(), workspaceId: DEFAULT_WORKSPACE_ID,
      channelId: input.channelId, targetType: input.targetType, targetId: input.targetId,
      sourceMessageIds: input.sourceMessageIds ?? [], decisionIds: input.decisionIds ?? [],
      summary: input.summary, acceptanceCriteria: input.acceptanceCriteria ?? [],
      openQuestions: input.openQuestions ?? [], authorType: input.authorType,
      ...(input.authorId ? { authorId: input.authorId } : {}), createdAt: now, updatedAt: now,
    };
    this.database.prepare(`
      INSERT INTO channel_context_summaries (
        id, workspace_id, channel_id, target_type, target_id, source_message_ids_json,
        decision_ids_json, summary, acceptance_criteria_json, open_questions_json,
        author_type, author_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      summary.id, summary.workspaceId, summary.channelId, summary.targetType, summary.targetId,
      JSON.stringify(summary.sourceMessageIds), JSON.stringify(summary.decisionIds), summary.summary,
      JSON.stringify(summary.acceptanceCriteria), JSON.stringify(summary.openQuestions),
      summary.authorType, summary.authorId ?? null, now, now,
    );
    return summary;
  }

  private getLegacyHandoffFixture(id: string): ChannelHandoff | undefined {
    const row = this.database.prepare("SELECT * FROM channel_handoffs WHERE id = ?").get(id) as
      | Record<string, import("node:sqlite").SQLOutputValue>
      | undefined;
    if (!row) return undefined;
    return {
      id: readString(row, "id"), workspaceId: readString(row, "workspace_id"),
      channelId: readString(row, "channel_id"),
      ...(readNullableString(row, "source_message_id") ? { sourceMessageId: readNullableString(row, "source_message_id") } : {}),
      ...(readNullableString(row, "source_task_id") ? { sourceTaskId: readNullableString(row, "source_task_id") } : {}),
      ...(readNullableString(row, "source_run_id") ? { sourceRunId: readNullableString(row, "source_run_id") } : {}),
      fromParticipantId: readString(row, "from_participant_id"),
      fromParticipantLabel: readString(row, "from_participant_label"),
      toParticipantId: readString(row, "to_participant_id"),
      toParticipantLabel: readString(row, "to_participant_label"),
      reason: readString(row, "reason"), requiredInput: readString(row, "required_input"),
      expectedOutput: readString(row, "expected_output"), status: readString(row, "status") as ChannelHandoff["status"],
      createdBy: readString(row, "created_by"), createdAt: readString(row, "created_at"),
      updatedAt: readString(row, "updated_at"),
    };
  }

  private getLegacyContextSummaryFixture(id: string): ChannelContextSummary | undefined {
    const row = this.database.prepare("SELECT * FROM channel_context_summaries WHERE id = ?").get(id) as
      | Record<string, import("node:sqlite").SQLOutputValue>
      | undefined;
    if (!row) return undefined;
    const sourceMessageIds = parseJson(readString(row, "source_message_ids_json"));
    const decisionIds = parseJson(readString(row, "decision_ids_json"));
    const acceptanceCriteria = parseJson(readString(row, "acceptance_criteria_json"));
    const openQuestions = parseJson(readString(row, "open_questions_json"));
    if (!Array.isArray(sourceMessageIds) || !Array.isArray(decisionIds) || !Array.isArray(acceptanceCriteria) || !Array.isArray(openQuestions)) {
      throw new Error(`Invalid legacy context summary fixture: ${id}`);
    }
    return {
      id: readString(row, "id"), workspaceId: readString(row, "workspace_id"),
      channelId: readString(row, "channel_id"),
      targetType: readString(row, "target_type") as ChannelContextSummary["targetType"],
      targetId: readString(row, "target_id"), sourceMessageIds: sourceMessageIds as readonly string[],
      decisionIds: decisionIds as readonly string[], summary: readString(row, "summary"),
      acceptanceCriteria: acceptanceCriteria as readonly string[], openQuestions: openQuestions as readonly string[],
      authorType: readString(row, "author_type") as ChannelContextSummary["authorType"],
      ...(readNullableString(row, "author_id") ? { authorId: readNullableString(row, "author_id") } : {}),
      createdAt: readString(row, "created_at"), updatedAt: readString(row, "updated_at"),
    };
  }

  private assertChannelExists(channelId: string): void {
    this.channelReferences.assertChannelExists(channelId);
  }

  private assertItemInChannel(channelId: string, itemId: string): void {
    this.channelReferences.assertItemInChannel(channelId, itemId);
  }

  private assertAttachmentInChannel(channelId: string, attachmentId: string): void {
    this.channelReferences.assertAttachmentInChannel(channelId, attachmentId);
  }

  private assertLinkPreviewInChannel(channelId: string, linkPreviewId: string): void {
    this.channelReferences.assertLinkPreviewInChannel(channelId, linkPreviewId);
  }

  private assertTaskInChannel(channelId: string, taskId: string): void {
    this.channelReferences.assertTaskInChannel(channelId, taskId);
  }

  private assertRunInChannel(channelId: string, runId: string): void {
    this.channelReferences.assertRunInChannel(channelId, runId);
  }

  private assertWorkflowInChannel(channelId: string, workflowId: string): void {
    this.channelReferences.assertWorkflowInChannel(channelId, workflowId);
  }

  private assertProposalInChannel(channelId: string, proposalId: string): void {
    this.channelReferences.assertProposalInChannel(channelId, proposalId);
  }

  private assertWorkflowStepInChannel(channelId: string, workflowStepId: string): void {
    this.channelReferences.assertWorkflowStepInChannel(channelId, workflowStepId);
  }

  private assertDecisionInChannel(channelId: string, decisionId: string): void {
    this.channelReferences.assertDecisionInChannel(channelId, decisionId);
  }

  private assertHandoffInChannel(channelId: string, handoffId: string): void {
    this.channelReferences.assertHandoffInChannel(channelId, handoffId);
  }

  private assertWorkflowHandoffIntentInChannel(channelId: string, intentId: string): void {
    this.channelReferences.assertWorkflowHandoffIntentInChannel(channelId, intentId);
  }

  private assertWorkflowSelectorDecisionInChannel(channelId: string, decisionId: string): void {
    this.channelReferences.assertWorkflowSelectorDecisionInChannel(channelId, decisionId);
  }

  private assertContextSummaryInChannel(channelId: string, contextSummaryId: string): void {
    this.channelReferences.assertContextSummaryInChannel(channelId, contextSummaryId);
  }

  private assertSourceRefsInChannel(
    channelId: string,
    input: { readonly sourceMessageId?: string; readonly sourceTaskId?: string; readonly sourceRunId?: string },
  ): void {
    this.channelReferences.assertSourceRefsInChannel(channelId, input);
  }

  private assertWorkflowCoordinationRefsInChannel(
    channelId: string,
    refs: {
      readonly workflowId?: string;
      readonly workflowStepId?: string;
      readonly runId?: string;
      readonly messageId?: string;
      readonly handoffId?: string;
    },
  ): void {
    this.channelReferences.assertWorkflowCoordinationRefsInChannel(channelId, refs);
  }

  private ensureLingAgentChannelMemberships(now: string, channelId?: string): void {
    this.teammateBootstrap.ensureLingAgentChannelMemberships(now, channelId);
  }

  private ensureDefaultTeammateMemoryScopesForAll(now: string): void {
    this.teammateBootstrap.ensureDefaultTeammateMemoryScopesForAll(now);
  }

  private ensureDefaultTeammateMemoryScopes(teammateId: string, now: string): void {
    this.teammateBootstrap.ensureDefaultTeammateMemoryScopes(teammateId, now);
  }

  private assertWorkflowSelectorTargetsInChannel(
    channelId: string,
    input: Pick<CreateWorkflowSelectorDecisionInput, "workflowId" | "selectedWorkflowStepId" | "selectedTeammateId" | "selectedHandoffIntentId">,
  ): void {
    this.channelReferences.assertWorkflowSelectorTargetsInChannel(channelId, input);
  }

  private assertWorkflowPacketSourceRefsInChannel(channelId: string, sourceRefs: readonly WorkflowPacketSourceRef[]): void {
    this.channelReferences.assertWorkflowPacketSourceRefsInChannel(channelId, sourceRefs);
  }

  private assertChannelProtocolSourceRefsInChannel(channelId: string, sourceRefs: readonly ChannelProtocolSourceRef[]): void {
    this.channelReferences.assertChannelProtocolSourceRefsInChannel(channelId, sourceRefs);
  }

  private tryRebuildLingThreadMetadata(threadId: string | undefined, now: string): void {
    this.lingThreadMetadata.tryRebuildLingThreadMetadata(threadId, now);
  }

  private tryRebuildLingThreadMetadataForRun(runId: string | undefined, now: string): void {
    this.lingThreadMetadata.tryRebuildLingThreadMetadataForRun(runId, now);
  }

  private tryRebuildLingThreadMetadataForTurn(turnId: string | undefined, now: string): void {
    this.lingThreadMetadata.tryRebuildLingThreadMetadataForTurn(turnId, now);
  }

  private tryRebuildLingThreadMetadataForApproval(approval: ApprovalRequest | undefined, now: string): void {
    this.lingThreadMetadata.tryRebuildLingThreadMetadataForApproval(approval, now);
  }

}

export function createSqliteRunStore(cwd: string, paths?: LingStackRuntimePaths): SqliteRunStore {
  return new SqliteRunStore({ cwd, paths });
}

export function createLegacySqliteRunStoreForMigrationTest(
  cwd: string,
  paths?: LingStackRuntimePaths,
): SqliteRunStore {
  return new SqliteRunStore({ cwd, paths, deferContinuityV2MigrationForTest: true });
}

export function createPreContinuityV2ReleaseSqliteRunStoreForMigrationTest(
  cwd: string,
  paths?: LingStackRuntimePaths,
): SqliteRunStore {
  return new SqliteRunStore({ cwd, paths, deferContinuityV2ReleaseMigrationsForTest: true });
}

function normalizeOptionalOwnerId(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
