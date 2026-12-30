import { AutomationEventWorker } from "./features/automations/event-worker.js";
import { dispatchGitHubIntake, processGitHubWebhookIntake } from "./server/app-server-github-intake.js";
import { openReadyWorkItemStageDeliberations } from "./server/app-server-collaboration.js";
import { reconcileWorkItemStageQuestionResults } from "./features/work-items/stage-question-results.js";
import { publishWorkItemWorkflowStep } from "./features/work-items/workflow-stages.js";
import { HttpError } from "./errors.js";
import { isRecord } from "./shared/validation.js";
import { NativeWorkIntake } from "./features/work-items/native-intake.js";
import { dispatchNativeAutomationIntake } from "./features/automations/native-intake.js";
import { runAutomation, type StartAutomationRunExecution } from "./features/automations/run.js";
import { startDetachedRunAndResolveReady } from "./features/runs/detached.js";
import { resolveProviderForRun } from "./features/runs/providers.js";
import { TaskSupervisor } from "./features/runs/task-supervisor.js";
import { cancelChannelWorkflow, orchestrateChannelWorkflow } from "./features/channels/orchestrator.js";
import { ensureRunCancelled } from "./features/runs/cancellation.js";
import { createWorkflowParallelCapabilityResolver } from "./features/runs/workflow-safety.js";
import { MemorySemanticService } from "./features/memory/semantic-service.js";
import { registerMemorySemanticService } from "./features/memory/semantic-registry.js";
import { LearningReviewCoordinator } from "./features/learning/coordinator.js";
import { DesktopBrowserController } from "./features/desktop-browser/controller.js";
import { DesktopBrowserPluginService } from "./features/plugins/desktop-browser.js";
import { createDesktopBrowserGenerationBroker } from "./features/plugins/desktop-browser-generation-broker.js";
import { flushSkillDefinitionRevisionNotices } from "./features/skills/revision-notices.js";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import {
  listBuiltinSkillPackExtensions,
  listBuiltinToolExtensions,
  readWorkItemDeliberationWorkflowBinding,
  createCompositeSecretResolver,
  getRunSummaryPath,
  resolveStoragePaths,
  DeviceFabricRemoteProjection,
  DeviceCapabilityBroker,
  DeviceContextManager,
  DeviceContextRunner,
  DeviceSafetyManager,
  DeviceRecoveryRuntime,
  DeviceRecoveryRuntimeError,
  DeviceLifecycleManager,
  DeviceCredentialDeliveryManager,
  DeviceResourceDeliveryManager,
  DeviceRuntimeUpgradeManager,
  DeviceResourceArtifactTransferManager,
  DeviceResourceRegistry,
  DeviceResourcePublisherKeyManager,
  SqliteDeviceFabricStore,
  SqliteDeviceResourceRegistryStore,
  SqliteDeviceResourceDeliveryStore,
  SqliteDeviceResourceArtifactTransferStore,
  SqliteDeviceResourcePublisherKeyStore,
  SqliteDeviceLifecycleStore,
  SqliteDeviceCredentialDeliveryStore,
  SqliteDeviceRuntimeUpgradeStore,
  SqliteDeviceContextStore,
  SqliteDeviceSafetyStore,
  SqliteDeviceRecoveryStore,
  DeveloperDeviceSessionManager,
  SqliteDeveloperDeviceSessionStore,
  EdgeRuntimeManager,
  EdgeRuntimeRemoteProjection,
  SqliteEdgeRuntimeStore,
  SqliteModbusTcpTargetCatalog,
  SqliteHardwareProtocolUdpTargetCatalog,
  SqliteModbusTcpCaptureStore,
  SqliteHardwareProtocolCaptureStore,
  SqliteDeviceSupportStore,
  PcInstallerManager,
  SqlitePcInstallerStore,
  type RunStore,
} from "@ling-stack/core";
import { createHostRunCapacityStore, createRuntimeHostCapacityStoreBinding } from "@ling-stack/core/runtime-host-capacity-store-bridge";
import { createPiRunner, getPiRunnerExtension } from "@ling-stack/runner-pi";
import { NotificationHub } from "./features/notifications/hub.js";
import { ImDestinationRegistry } from "./features/im-destinations/registry.js";
import {
  listBuiltinProviderExtensions,
} from "@ling-stack/providers";
import { isTerminalComputerUseStatus } from "@ling-stack/contracts";
import {
  createLingExtensionRegistry,
  type ChannelSourceExtensionMetadata,
  type LingExtensionRegistry,
} from "@ling-stack/plugin-sdk";
import {
  defaultDaemonConfig,
  resolveConfig,
  type DaemonConfig,
  type ResolvedDaemonConfig,
} from "./config.js";
import type { DaemonContext, DaemonDependencies, DeviceAdapterBindingV1, RunnerAdapter } from "./context.js";
import { AutomationSchedulerRegistry } from "./features/automations/scheduler.js";
import { reconcileAutomationRunForTerminal } from "./features/automations/run.js";
import { ExternalWorkBackgroundSchedulerRegistry } from "./features/external-work/background-scheduler.js";
import { appendControlPlaneEvent, ControlPlaneEventHub, trimOversizedEvent } from "./features/control-plane/events.js";
import {
  configureTerminalReportStore,
  recoverTerminalReports,
} from "./features/channels/terminal-report-coordinator.js";
import { ChannelReplyDispatchCoordinator } from "./features/channels/channel-reply-dispatch-coordinator.js";
import { ChannelTurnDispatchWorkerRegistry } from "./features/channels/channel-turn-dispatch-worker.js";
import { createChannelTurnDispatchExecutor, createStartOrchestratedRun } from "./features/channels/channel-turn-dispatch-executor.js";
import { maybeScheduleRunTerminalReport } from "./features/channels/terminal-report-coordinator.js";
import { reconcileAllContinuityWorkflows } from "./features/channels/workflow-reconciliation.js";
import { configureWorkflowIsolationLifecycle } from "./features/channels/workflow-isolation-lifecycle.js";
import { recoverWorkflowIsolationsAtStartup } from "./features/channels/workflow-isolation-recovery.js";
import {
  maybeQueueGoalContinuation,
  maybeStartNextRunInterventionContinuation,
} from "./features/runs/interventions.js";
import { createDefaultMcpBroker } from "./features/mcp/broker.js";
import { createSystemKeychainSecretStore } from "./features/providers/keychain-secret-store.js";
import { createEngineSecretStore, withEngineSecretResolver } from "./features/execution-engines/engine-secret-store.js";
import { ProviderStartupRefreshService } from "./features/providers/startup-refresh.js";
import { ProviderImportPreflightService } from "./features/providers/import-preflight.js";
import { ProviderModelCatalogService } from "./features/providers/model-catalog-service.js";
import { ActiveDirectReplyRegistry } from "./features/teammates/direct-reply-active-registry.js";
import { reconcileTeammateDirectRun, recoverPendingTeammateDirectMessages } from "./features/teammates/direct-message-lifecycle.js";
import { ApprovalResumeCoordinator } from "./features/runs/approval-resume-coordinator.js";
import { UserInputDeliveryWorker } from "./features/runs/user-input-delivery-worker.js";
import { createUserInputWorkflowTerminalHook } from "./features/runs/user-input-workflow-terminal.js";
import { ApprovalAutoReviewRecoveryCoordinator } from "./features/runs/approval-auto-review-recovery.js";
import { recoverApprovalPostCommitStore } from "./features/runs/approval-postcommit-recovery.js";
import { runApprovalPostCommitEffects } from "./features/runs/approval-postcommit-effects.js";
import { syncWorkflowApprovalDecision } from "./features/channels/orchestrator.js";
import { DaemonRunnerRecoveryCoordinator } from "./features/harness/continuations/daemon-recovery-coordinator.js";
import { createRuntimeHostCapacityAdmission, notifyRuntimeRunHostCapacityReleased, RuntimeRunQueueCoordinator,
  type RuntimeHostCapacityAdmission } from "./runtime/run-queue.js";
import { reconcileHarnessToolExecutionsAtStartup } from "./features/harness/tool-execution/recovery.js";
import { RunEvaluationSchedulerRegistry } from "./features/harness/evaluations/scheduler.js";
import { RunEvaluationTaskWorkerComposition } from "./features/harness/evaluations/task-worker-composition.js";
import { HarnessProjectionReconciler } from "./features/harness/reliability/projection-reconciler.js";
import { HarnessLifecycleCoordinator } from "./features/harness/reliability/lifecycle-coordinator.js";
import { HarnessArtifactRetentionService } from "./features/harness/reliability/artifact-retention-service.js";
import { assertDelegationRecoveryParentCurrent, createDelegationRuntimeRegistry, createDelegationWorkflowSelector,
  type DelegationRuntimeRegistry } from "./features/harness/delegations/runtime-registry.js";
import type { OriginalDelegationLifecycle } from "./features/harness/delegations/store-composition.js";
import {
  createDetachedRunExecutionSink,
  executeDelegatedRunRequest,
  executeExistingRunContinuation,
  executeQueuedRunRequest,
  executeUserInputContinuation,
} from "./features/runs/orchestrator.js";
import { syncLingThreadForTerminalRun } from "./features/runs/threads.js";
import { writeTerminalSummary } from "./features/runs/terminal.js";
import { resumePendingMediaJobExecutions, syncMediaJobForApprovalDecision } from "./features/media/executor.js";
import { createNativeRunDispatcher } from "./features/runs/native-run-dispatcher.js";
import { publishConversationMediaProjectionChange } from "./features/media/conversation-events.js";
import { ActiveRunRegistry } from "./runtime/active-runs.js";
import { recoverHostCapacityReservations } from "./runtime/host-capacity-recovery.js";
import { createRunShutdownCoordinator } from "./runtime/run-shutdown-coordinator.js";
import { createRunnerRegistry, DEFAULT_RUNNER_ID, LEGACY_PI_RUNNER_ID, type RunnerRegistry } from "./runtime/runners.js";
import { listNativeRunnerRegistrations } from "./runtime/native-runners.js";
import { RunStoreRegistry, type RunStoreFactory } from "./runtime/store-registry.js";
import { RuntimeSupervisor } from "./runtime/supervisor.js";
import { createOriginalOfficeDirectoryStoreFactory } from "./features/office-documents/office-local-directory-core-authority.js";
import {
  retryRuntimeWorkUnit,
  startRuntimeWorkUnit,
  transitionWorkUnitCancelled,
  transitionWorkUnitTerminal,
} from "./runtime/work-units.js";
import { routeRequest } from "./server/router.js";
import { attachRpcWebSocketServer } from "./server/rpc.js";
import { createAppServerWssListener } from "./server/app-server-wss.js";
import {
  CHROME_BROWSER_DEFAULT_EXTENSION_IDS,
  CHROME_BROWSER_PLUGIN_ID,
  CHROME_BROWSER_PRODUCTION_EXTENSION_ID,
} from "@ling-stack/contracts";
import { ChromeBrowserSessionController } from "./features/browser-extension/session-controller.js";
import { attachChromeBrowserWebSocketServer } from "./features/browser-extension/websocket-server.js";
import { createChromeBrowserNativeBroker } from "./features/browser-extension/native-broker.js";
import { shutdownAfterNativeBroker } from "./features/browser-extension/native-broker-shutdown.js";
import { ChromeBrowserPluginService, normalizeChromeBrowserStoreUrl } from "./features/plugins/chrome-browser.js";
import { createChromeBrowserGenerationBroker } from "./features/plugins/chrome-browser-generation-broker.js";
import { OfficeDriverController } from "./features/office-documents/driver-controller.js";
import { OfficeDocumentsPluginService } from "./features/plugins/office-documents.js";
import { createOfficeDocumentsGenerationBroker } from "./features/plugins/office-documents-generation-broker.js";
import { resolveDocumentProcessingPluginAvailability } from "./features/document-processing/plugin-state.js";
import { closeDocumentProcessingRuntimes } from "./features/document-processing/runtime-client.js";
import { writeJson } from "./shared/response.js";
import { StartupOptionalWarmupCoordinator } from "./startup/optional-warmups.js";
import { StartupStateRegistry } from "./startup/state.js";
import { initializeDaemonWithCleanup } from "./startup/initialization.js";
import { warmDefaultWorkspaceStartup } from "./startup/warmup.js";
import { createComputerActionOwner } from "./features/computer-use/action-owner.js";
import { ComputerUseProjectionRegistry } from "./features/computer-use/registry.js";
import { CuaDriverDesktopBridgeAuthority } from "./features/computer-use/desktop-bridge-authority.js";
import { HumanEvaluationDesktopAuthority } from "./features/harness/evaluations/human-evaluation-authority.js";
import { HumanEvaluationService } from "./features/harness/evaluations/human-evaluation-service.js";
import { createLockedControlAuditPublisher } from "./features/computer-use/locked-control-audit.js";
import { LockedComputerControlRegistry } from "./features/computer-use/locked-control-registry.js";
import {
  createDisabledLockedControlCapability,
  createPackagedLockedControlPolicy,
  lockedControlPlatformForNode,
} from "./features/computer-use/locked-control-policy.js";
import { bundledEmbeddedCuaDriverGateEnabled } from "./features/plugins/cua-driver-feature-gates.js";
import {
  CuaDriverClientPool,
  type CuaDriverPooledClientFactory,
} from "./features/plugins/cua-driver-client-pool.js";
import {
  DefaultCuaDriverLeaseMcpClientFactory,
  type CuaDriverLeaseMcpClient,
} from "./features/plugins/cua-driver-lease-client.js";
import { BundledCuaDriverActivationService } from "./features/plugins/cua-driver-bundled-activation.js";
import { CuaDriverDaemonActivationCoordinator } from "./features/plugins/cua-driver-daemon-composition.js";
import { createCuaDriverGenerationBroker } from "./features/plugins/cua-driver-generation-broker.js";
import { WorkspaceFileCapabilityRegistry } from "./features/previews/workspace-file-capabilities.js";
import { createCuaDriverDescriptor } from "./features/plugins/presets.js";
import { RemoteAccessController } from "./features/remote-access/controller.js";
import { readPairedWebRtcProfile } from "./features/remote-access/webrtc-responder.js";
import { EngineManagementFeature } from "./features/execution-engines/feature.js";
import { DefaultRemoteReplyDispatcher } from "./features/remote-access/default-reply-dispatcher.js";
import { HostCapabilityBridgeController } from "./features/runs/host-capability-bridge-controller.js";
import { executeRunRequest, type RunExecutionSink } from "./features/runs/orchestrator.js";
import { appServerRecoveryFor } from "./server/app-server-recovery.js";
import { deliberationPolicyContext, evaluateScheduledCoordinationDecision, sealCoordinationDecision } from "./server/app-server-deliberation.js";
import { CompanionReplyService } from "./features/companions/reply-service.js";
import { CompanionSchedulerRegistry } from "./features/companions/scheduler.js";
import { WorktreeMaintenanceRegistry } from "./features/workspaces/worktree-retention.js";
import { reconcileContextViewLineagesAtStartup } from "./features/channels/context-processing/context-view-recovery.js";
import { RegisterReadGraphs } from "./features/device-support/register-read-graphs.js";
import { LocalPcTasks } from "./features/device-support/local-pc-tasks.js";
import { LinuxSshTasks } from "./features/device-support/linux-ssh-tasks.js";
import { LocalDeviceSecretBroker } from "./features/device-support/local-device-secret-broker.js";
import { HomeAssistantTasks } from "./features/device-support/home-assistant-tasks.js";
import { readPcInstallerConfiguration } from "./features/device-support/pc-installer-config.js";
import { ModbusRegisterReadTasks } from "./features/device-support/modbus-register-read-tasks.js";
import { ModbusTcpRuntime } from "./features/device-support/modbus-tcp-runtime.js";
import { HardwareProtocolUdpRuntime } from "./features/device-support/hardware-protocol-udp-runtime.js";
import { MqttDeviceCommandRuntime } from "./features/device-support/mqtt-command-runtime.js";
import { createDaemonMqttDeviceCommandRuntime } from "./features/device-support/mqtt-command-config.js";
import { createDaemonDeviceEventSourceRuntime, type DaemonDeviceEventSourceRuntimeV1 } from "./features/device-support/device-event-source-composition.js";
import { SqliteDeviceTaskFacade } from "./features/remote-access/sqlite-device-task-facade.js";
import { handleDeviceResourceRoute } from "./features/device-support/device-resource-routes.js";
import { handleDeviceLifecycleRoute } from "./features/device-support/device-lifecycle-routes.js";
import { createDeviceFleetPeers } from "./features/device-support/device-fleet-peers.js";
import { handleDeviceRuntimeUpgradeRoute } from "./features/device-support/device-runtime-upgrade-routes.js";
import { handleDeviceContextRoute } from "./features/device-support/device-context-routes.js";
import { handleDeviceSafetyRoute } from "./features/device-support/device-safety-routes.js";
import { handleDeviceRecoveryRoute } from "./features/device-support/device-recovery-routes.js";
import { createReadbackRecoveryRegistry } from "./features/device-support/device-readback-recovery.js";
import { handleDeviceEventPeerRoute } from "./features/device-support/device-event-peer-routes.js";
import { handleDeviceEventPeerIngressRoute } from "./features/device-support/device-event-peer-ingress-routes.js";
import { handleDeviceTaskGraphReceiptRoute } from "./features/device-support/device-task-graph-receipt-routes.js";
import { createEdgeGraphReceiptRegistry } from "./features/device-support/edge-graph-receipts.js";
export { createEdgeGraphReceiptChannel, type EdgeGraphReceiptPin } from "./features/device-support/edge-graph-receipts.js";
export { reconcileEdgeGraphObservation, type EdgeGraphReconciliationOptions } from "./features/device-support/edge-graph-reconciliation.js";
import { handleDeveloperSessionRoute } from "./features/device-support/developer-session-routes.js";
import { createDeveloperSessionNativeExecutors } from "./features/device-support/developer-session-native.js";
import { DeveloperSessionHostBridgeController } from "./features/device-support/developer-session-host-bridge-controller.js";
import { createDesktopDeveloperSessionNativeTools } from "./features/device-support/developer-session-host-tools.js";
import { DeviceTaskDispatchWorker } from "./features/device-support/device-task-dispatch-worker.js";
import { createDaemonDeviceEventPeerDeliveryRegistry } from "./features/device-support/device-event-peer-composition.js";
import { createDaemonDeviceEventPeerIngressRegistry } from "./features/device-support/device-event-peer-ingress.js";
import { createDaemonDeviceCredentialDeliveryRuntimeRegistry } from "./features/device-support/device-credential-delivery-runtime.js";
import { privateCredentialFingerprint } from "./features/device-support/private-device-file.js";
import { RemoteResourceDeliveryCoordinator } from "./features/remote-access/resource-delivery.js";
import { handleMqttDeviceCommandRoute } from "./features/device-support/mqtt-command-routes.js";
export { sendDeviceEventPeerPage, type DeviceEventPeerSenderConfigV1, type DeviceEventPeerSenderResultV1 } from "./features/device-support/device-event-peer-sender.js";

export { defaultDaemonConfig } from "./config.js";
export type { DaemonConfig, HarnessFeatureConfig, ResolvedDaemonConfig } from "./config.js";
export * from "./features/harness/index.js";
export type { DaemonDependencies, DeviceAdapterBindingV1, DeviceCredentialDeliveryRuntimeRegistry, DeviceEventPeerDeliveryRuntimeRegistry, DeviceEventPeerIngressRegistry, DeviceRecoveryExecutorRegistryV1, DeviceTaskGraphReceiptReplicationRuntimeRegistry, ExternalSecretStore, McpBroker, RunnerAdapter, RunnerNativeResumeInputV1 } from "./context.js";
import { createLocalEdgeProfileChannel } from "./features/device-support/local-edge-profile-channel.js";
import { createLocalPcResourceChannel } from "./features/device-support/local-pc-resource-channel.js";
import { createLocalEdgeNativePackageChannel } from "./features/device-support/local-edge-native-package-channel.js";
export {
  createInjectedPlatformResourceChannel,
  type InjectedPlatformResourceChannelConfigV1,
  type InjectedPlatformResourceChannelDriverV1,
  type InjectedPlatformResourceChannelRequestV1,
} from "./features/device-support/injected-platform-resource-channel.js";
export {
  createLocalPcResourceChannel,
  type LocalPcResourceChannelConfigV1,
} from "./features/device-support/local-pc-resource-channel.js";
export {
  createLocalEdgeNativePackageChannel,
  type LocalEdgeNativePackageChannelConfigV1,
} from "./features/device-support/local-edge-native-package-channel.js";
export {
  createPlatformRuntimeUpgradeTarget,
  type DevicePlatformRuntimeBrokerV1,
  type DevicePlatformRuntimeUpgradeTargetOptionsV1,
} from "./features/device-support/platform-runtime-upgrade.js";
export { createDaemonDeviceEventPeerDeliveryRegistry } from "./features/device-support/device-event-peer-composition.js";
export { createDaemonDeviceEventPeerIngressRegistry } from "./features/device-support/device-event-peer-ingress.js";
export { createDaemonDeviceCredentialDeliveryRuntimeRegistry } from "./features/device-support/device-credential-delivery-runtime.js";
export { handleDeviceEventPeerIngressRoute } from "./features/device-support/device-event-peer-ingress-routes.js";
export type { DeviceResourceChannelExecutorRegistry } from "./features/device-support/device-resource-routes.js";
export * from "./features/device-support/modbus-tcp-runtime.js";
export * from "./features/device-support/hardware-protocol-udp-runtime.js";
export * from "./features/device-support/mqtt-command-runtime.js";
export * from "./features/device-support/mqtt-command-config.js";
export * from "./features/device-support/device-event-source-composition.js";
export { handleMqttDeviceCommandRoute } from "./features/device-support/mqtt-command-routes.js";
export { handleDeviceFabricProjectionRoute } from "./features/device-support/device-fabric-routes.js";
export { handleEdgeRuntimeRoute } from "./features/device-support/edge-runtime-routes.js";
export { SqliteDeviceTaskFacade } from "./features/remote-access/sqlite-device-task-facade.js";
export { handleDeviceResourceRoute } from "./features/device-support/device-resource-routes.js";
export { handleDeviceLifecycleRoute } from "./features/device-support/device-lifecycle-routes.js";
export { handleDeviceRuntimeUpgradeRoute } from "./features/device-support/device-runtime-upgrade-routes.js";
export { handleDeviceContextRoute } from "./features/device-support/device-context-routes.js";
export { handleDeviceSafetyRoute } from "./features/device-support/device-safety-routes.js";
export { handleDeviceRecoveryRoute } from "./features/device-support/device-recovery-routes.js";
export { handleDeviceEventPeerRoute } from "./features/device-support/device-event-peer-routes.js";
export { handleDeviceTaskGraphReceiptRoute } from "./features/device-support/device-task-graph-receipt-routes.js";
export { handleDeveloperSessionRoute, type DeveloperSessionNativeExecutorRegistry } from "./features/device-support/developer-session-routes.js";
export { createDeveloperSessionNativeExecutors, type DeveloperSessionNativeTools } from "./features/device-support/developer-session-native.js";
export { DeveloperSessionHostBridgeController } from "./features/device-support/developer-session-host-bridge-controller.js";
export { handlePcInstallerRoute, type PcInstallerExecutorRegistryV1 } from "./features/device-support/pc-installer-routes.js";
export { DeviceTaskDispatchWorker } from "./features/device-support/device-task-dispatch-worker.js";
export { LingServerControlPlaneServer } from "./features/ling-server/control-plane-server.js";
export type {
  LingServerControlPlaneAddress,
  LingServerControlPlaneServerOptions,
} from "./features/ling-server/control-plane-server.js";
export {
  createRunnerRegistry,
  DEFAULT_RUNNER_ID,
  LEGACY_PI_RUNNER_ID,
  UnsupportedRunnerError,
  normalizeRunnerId,
  resolveRunnerNativeResumeGate,
  resolveRunnerResumeCapabilities,
  resolveRunnerToolExecutionGate,
  type RegisteredRunner,
  type RunnerNativeResumeConformanceV1,
  type RunnerNativeResumeGateBlocker,
  type RunnerNativeResumeGateV1,
  type RunnerResumeCapabilitiesV1,
  type RunnerRegistry,
  type RunnerResolution,
  type RunnerResolutionInput,
  type RunnerToolExecutionConformanceV1,
  type RunnerToolExecutionGateBlocker,
  type RunnerToolExecutionGateV1,
} from "./runtime/runners.js";
export type { RunnerFallbackReason } from "@ling-stack/core";
export { ActiveRunRegistry } from "./runtime/active-runs.js";
export { ActiveDirectReplyRegistry } from "./features/teammates/direct-reply-active-registry.js";
export { ChannelReplyDispatchCoordinator } from "./features/channels/channel-reply-dispatch-coordinator.js";
export { ChannelTurnDispatchWorkerRegistry } from "./features/channels/channel-turn-dispatch-worker.js";
export { RunStoreRegistry } from "./runtime/store-registry.js";
export { RuntimeSupervisor } from "./runtime/supervisor.js";
export { StartupStateRegistry } from "./startup/state.js";
export type { RunStoreFactory } from "./runtime/store-registry.js";
export type { RunRequest } from "./features/runs/schemas.js";
export {
  bundledEmbeddedCuaDriverGateEnabled,
  cuaDriverFeatureFlagsFromConfig,
  resolveCuaDriverDistribution,
} from "./features/plugins/cua-driver-feature-gates.js";
export {
  CuaDriverLeaseRegistry,
  cuaDriverLeasePoolKey,
  type CuaDriverLeasePublishResult,
  type CuaDriverLeaseRegistryOptions,
} from "./features/plugins/cua-driver-lease.js";
export {
  CuaDriverClientPool,
  type CuaDriverPoolHandle,
  type CuaDriverPooledClient,
  type CuaDriverPooledClientFactory,
} from "./features/plugins/cua-driver-client-pool.js";
export {
  captureCuaDriverActivationFence,
  commitCurrentCuaDriverActivation,
  isCurrentCuaDriverActivationFence,
} from "./features/plugins/cua-driver-activation-fence.js";
export {
  DefaultCuaDriverLeaseMcpClientFactory,
  createCuaDriverLeaseProxyHeaders,
  deriveCuaDriverLeaseProxyToken,
  type CuaDriverLeaseClientCheckResult,
  type CuaDriverLeaseClientHealthResult,
  type CuaDriverLeaseClientListToolsResult,
  type CuaDriverLeaseMcpClient,
  type CuaDriverLeaseMcpClientFactoryOptions,
} from "./features/plugins/cua-driver-lease-client.js";
export {
  BundledCuaDriverActivationError,
  BundledCuaDriverActivationService,
  type BundledCuaDriverActivationOperation,
  type BundledCuaDriverActivationResult,
  type BundledCuaDriverResetResult,
} from "./features/plugins/cua-driver-bundled-activation.js";
export {
  CuaDriverGenerationBrokerError,
  createCuaDriverGenerationBroker,
  type CuaDriverGenerationBrokerErrorCode,
} from "./features/plugins/cua-driver-generation-broker.js";
export { CuaDriverDaemonActivationCoordinator } from "./features/plugins/cua-driver-daemon-composition.js";
export {
  ChromeBrowserSessionController,
  ChromeBrowserSessionError,
  chromeExtensionIdFromOrigin,
} from "./features/browser-extension/session-controller.js";
export { attachChromeBrowserWebSocketServer } from "./features/browser-extension/websocket-server.js";
export { createChromeBrowserNativeBroker } from "./features/browser-extension/native-broker.js";
export { handleChromeBrowserPair } from "./features/browser-extension/routes.js";
export { listenLingAppServerSocket, probeLingAppServer, runLingAppServerStdio } from "./server/app-server-local-transport.js";
export { runLingAppServerMcp } from "./server/app-server-mcp.js";
export { ChromeBrowserPluginService, createChromeBrowserDescriptor, normalizeChromeBrowserStoreUrl } from "./features/plugins/chrome-browser.js";
export { createChromeBrowserGenerationBroker, chromeBrowserTools } from "./features/plugins/chrome-browser-generation-broker.js";
export { OfficeDriverController } from "./features/office-documents/driver-controller.js";
export { OfficeDocumentsPluginService, createOfficeDocumentsDescriptor } from "./features/plugins/office-documents.js";
export { createOfficeProcessingDescriptor, createPdfDocumentsDescriptor } from "./features/plugins/document-processing.js";
export {
  reconcileContextViewLineagesAtStartup,
  type ContextViewLineageRecoveryEntry,
  type ContextViewLineageRecoveryReport,
  type ContextViewLineageRecoveryStatus,
} from "./features/channels/context-processing/context-view-recovery.js";
export {
  createOfficeDocumentsGenerationBroker,
  officeAllTools,
  officeDocumentTools,
  officeToolsForCapabilities,
} from "./features/plugins/office-documents-generation-broker.js";

export interface DaemonServer {
  readonly server: Server;
  readonly appServerWss?: Pick<Server, "address">;
  readonly config: ResolvedDaemonConfig;
  readonly extensionRegistry: LingExtensionRegistry;
  readonly startupState: StartupStateRegistry;
  readonly computerUsePreviews: ComputerUseProjectionRegistry;
  readonly remoteAccessManagement: {
    readonly acceptPairedWebRtcSession: RemoteAccessController["acceptPairedWebRtcSession"];
    readonly capability: string;
    readonly csrfToken: string;
  };
  /** Trusted embedding only. Never serialize this object into health or browser responses. */
  readonly engineManagement: EngineManagementFeature["credentials"];
  start(): Promise<void>;
  /** CLI observes the original physical drain, not a bounded media observation. */
  stop(options?: { readonly waitForOwnedDrain?: boolean }): Promise<void>;
}

export function createDaemonServer(
  config: DaemonConfig = defaultDaemonConfig,
  dependencies: DaemonDependencies = {},
): DaemonServer {
  const resolvedConfig = resolveConfig(config);
  const runnerRegistry = dependencies.runnerRegistry ?? createDefaultRunnerRegistry(dependencies.runner, resolvedConfig);
  const extensionRegistry = dependencies.extensionRegistry ?? createDefaultLingExtensionRegistry();
  const externalSecretStore = dependencies.externalSecretStore ?? createSystemKeychainSecretStore();
  const engineSecretStore = dependencies.engineManagement?.secretStore ?? createEngineSecretStore();
  const baseSecretResolver = dependencies.secretResolver
    ?? createCompositeSecretResolver({ keychainResolver: externalSecretStore });
  const secretResolver = withEngineSecretResolver(engineSecretStore, baseSecretResolver);
  const deviceSecretConfig = process.env.LING_STACK_DEVICE_SECRET_CONFIG;
  const deviceSecretBroker = dependencies.deviceSecretBroker
    ?? (deviceSecretConfig ? new LocalDeviceSecretBroker(deviceSecretConfig, baseSecretResolver) : undefined);
  const defaultStoragePaths = resolveStoragePaths(resolvedConfig.defaultWorkspaceCwd);
  const providerModelCatalog = dependencies.providerModelCatalog ?? new ProviderModelCatalogService(
    join(defaultStoragePaths.user.stateDir, "provider-model-catalog.json"), fetch, resolvedConfig.port !== 0,
  );
  // One daemon owns one installation-global Host budget. Workspace Stores only
  // receive the opaque binding below; they never open or choose this authority.
  const hostRunCapacity = createHostRunCapacityStore({
    globalDatabasePath: defaultStoragePaths.user.globalDatabasePath,
  });
  let hostRunCapacityClosed = false;
  const closeHostRunCapacity = (): void => {
    if (hostRunCapacityClosed) return;
    hostRunCapacityClosed = true;
    hostRunCapacity.close();
  };
  const runtimeHostCapacities = new WeakMap<RunStore, RuntimeHostCapacityAdmission>();
  const hostCapacityForStore = (store: RunStore): RuntimeHostCapacityAdmission => {
    const capacity = runtimeHostCapacities.get(store);
    if (!capacity) throw new Error("runtime_host_capacity.store_unbound");
    return capacity;
  };
  let constructedStoreRegistry: RunStoreRegistry | undefined;
  let ownedModbusTcpTargetCatalog: SqliteModbusTcpTargetCatalog | undefined;
  let ownedModbusTcpCaptureStore: SqliteModbusTcpCaptureStore | undefined;
  let ownedHardwareProtocolCaptureStore: SqliteHardwareProtocolCaptureStore | undefined;
  let ownedHardwareProtocolUdpTargetCatalog: SqliteHardwareProtocolUdpTargetCatalog | undefined;
  let ownedDeviceFabricStore: SqliteDeviceFabricStore | undefined;
  let ownedEdgeRuntimeStore: SqliteEdgeRuntimeStore | undefined;
  let ownedDeviceSupportStore: SqliteDeviceSupportStore | undefined;
  let ownedDeviceResourceStore: SqliteDeviceResourceRegistryStore | undefined;
  let ownedDeviceResourcePublisherKeyStore: SqliteDeviceResourcePublisherKeyStore | undefined;
  let ownedDeviceResourceDeliveryStore: SqliteDeviceResourceDeliveryStore | undefined;
  let ownedDeviceResourceArtifactTransferStore: SqliteDeviceResourceArtifactTransferStore | undefined;
  let ownedDeviceLifecycleStore: SqliteDeviceLifecycleStore | undefined;
  let ownedDeviceCredentialDeliveryStore: SqliteDeviceCredentialDeliveryStore | undefined;
  let ownedDeviceRuntimeUpgradeStore: SqliteDeviceRuntimeUpgradeStore | undefined;
  let ownedDeviceContextStore: SqliteDeviceContextStore | undefined;
  let ownedDeviceSafetyStore: SqliteDeviceSafetyStore | undefined;
  let ownedDeviceRecoveryStore: SqliteDeviceRecoveryStore | undefined;
  let ownedDeveloperDeviceSessionStore: SqliteDeveloperDeviceSessionStore | undefined;
  let ownedPcInstallerStore: SqlitePcInstallerStore | undefined;
  try {
  if (resolvedConfig.concurrency.enabled) {
    const currentPolicy = hostRunCapacity.getPolicy();
    const installed = hostRunCapacity.installPolicy({
      // Startup is an installation policy claim: an existing different limit
      // must not be silently rewritten by a second daemon.
      expectedRevision: currentPolicy?.maxConcurrentRuns === resolvedConfig.concurrency.maxConcurrentRuns
        ? currentPolicy.revision : 0,
      maxConcurrentRuns: resolvedConfig.concurrency.maxConcurrentRuns,
      installedAt: new Date().toISOString(),
    });
    if (installed.status === "changed") {
      throw new Error("runtime_host_capacity.policy_changed");
    }
  }
  const engineManagement = new EngineManagementFeature({
    userPaths: defaultStoragePaths.user,
    runnerRegistry,
    allowedOrigins: [],
    secretStore: engineSecretStore,
    secretResolver: baseSecretResolver,
    ...dependencies.engineManagement,
  });
  const externalWorkFetch = dependencies.externalWorkFetch;
  const webFetch = dependencies.webFetch ?? dependencies.channelWebFetch;
  const webResolveHostAddresses = dependencies.webResolveHostAddresses ?? dependencies.channelWebResolveHostAddresses;
  const imageVisionSummarizer = dependencies.imageVisionSummarizer;
  const baseMcpBroker = dependencies.mcpBroker ?? createDefaultMcpBroker();
  const desktopBridgeToken = dependencies.desktopBridgeToken ?? process.env.LING_DESKTOP_BRIDGE_TOKEN;
  const bundledCuaDriverEnabled = bundledEmbeddedCuaDriverGateEnabled(resolvedConfig, process.platform);
  const cuaDriverDescriptor = createCuaDriverDescriptor();
  const cuaDriverClientPool = new CuaDriverClientPool<CuaDriverLeaseMcpClient>({
    factory: dependencies.cuaDriverLeaseClientFactory
      ?? createLazyCuaDriverLeaseClientFactory(desktopBridgeToken),
  });
  const controlPlaneEvents = new ControlPlaneEventHub();
  const nativeWorkIntake = new NativeWorkIntake(resolvedConfig, controlPlaneEvents);
  const notificationHub = new NotificationHub({
    journalPath: join(defaultStoragePaths.user.rootDir, "notifications", "journal.json"),
    preferencesPath: join(defaultStoragePaths.user.rootDir, "notifications", "preferences.json"),
  });
  const imDestinations = new ImDestinationRegistry({
    storePath: join(defaultStoragePaths.user.rootDir, "notifications", "im-destinations.json"),
    secretResolver: baseSecretResolver,
  });
  notificationHub.setDeliverSink(async (record) => {
    // The registry is lazy-loaded so daemon startup does not perform an
    // optional notification I/O. Delivery is the first authority boundary;
    // wait for the persisted snapshot before selecting destinations so the
    // first post-restart notification cannot be silently dropped.
    await imDestinations.ensureLoaded();
    const destinations = imDestinations.list().filter((destination) => destination.enabled);
    if (destinations.length === 0) return;
    const message = {
      title: record.title,
      bodyMarkdown: record.body,
      severity: record.kind === "automation_run_failed" ? ("danger" as const) : ("info" as const),
    };
    await Promise.allSettled(destinations.map((destination) => imDestinations.dispatch(destination, message)));
  });
  const startupState = new StartupStateRegistry();
  const computerUsePreviews = new ComputerUseProjectionRegistry(dependencies.computerUseProjectionOptions);
  const hostCapabilityBridge = new HostCapabilityBridgeController();
  const developerSessionHostBridge = new DeveloperSessionHostBridgeController();
  const providerStartupRefresh = new ProviderStartupRefreshService({ secretResolver, controlPlaneEvents, startupState });
  const providerImportPreflight = new ProviderImportPreflightService({ secretResolver, controlPlaneEvents });
  let automationSchedulers: AutomationSchedulerRegistry;
  let automationEvents: AutomationEventWorker;
  let startupOptionalWarmups: StartupOptionalWarmupCoordinator;
  let channelTurnDispatchWorker: ChannelTurnDispatchWorkerRegistry;
  let channelTurnDispatchReady = false;
  let approvalResumeCoordinator: ApprovalResumeCoordinator | undefined;
  let companionSchedulers: CompanionSchedulerRegistry | undefined;
  const worktreeMaintenance = new WorktreeMaintenanceRegistry();
  let userInputDeliveryWorker!: UserInputDeliveryWorker;
  const answerDeliveryStores = new Set<RunStore>();
  const approvalRecoveryStores = new Set<RunStore>();
  const memorySemanticServices = new Map<RunStore, MemorySemanticService>();
  let learningReviewCoordinator: LearningReviewCoordinator | undefined;
  let approvalRecoveryTimer: ReturnType<typeof setInterval> | undefined;
  let approvalAutoReviewRecoveryCoordinator: ApprovalAutoReviewRecoveryCoordinator | undefined;
  let daemonRunnerRecoveryCoordinator: DaemonRunnerRecoveryCoordinator | undefined;
  let runtimeRunQueueCoordinator: RuntimeRunQueueCoordinator | undefined;
  let runEvaluationScheduler: RunEvaluationSchedulerRegistry | undefined;
  let harnessShuttingDown = false;
  const harnessProjectionStores = new Set<RunStore>();
  const harnessProjectionReconciler = new HarnessProjectionReconciler({ pageSize: 100, maxPagesPerDomain: 16 });
  const harnessArtifactRetention = new HarnessArtifactRetentionService({ pageSize: 100, maxPagesPerSweep: 16 });
  let harnessProjectionTimer: ReturnType<typeof setInterval> | undefined;
  const reconcileHarnessProjections = (store: RunStore): void => {
    if (harnessShuttingDown) return;
    void harnessProjectionReconciler.reconcileStore(store).catch(() => {
      if (!harnessShuttingDown) console.warn("harness_projection_reconcile_incomplete: checkpoint remains rebuildable");
    });
    void harnessArtifactRetention.collectStore(store).catch(() => {
      if (!harnessShuttingDown) console.warn("harness_artifact_retention_incomplete: enrolled bodies remain protected");
    });
  };
  const runEvaluationTaskWorkers = new RunEvaluationTaskWorkerComposition({
    activation: dependencies.runEvaluationQaTaskWorker,
  });
  // Chrome/Office plugin synchronization opens the Store during construction.
  // The same original Supervisor must exist before any default Store is opened;
  // an injected factory remains untrusted and is never retrofitted with custody.
  const runtimeSupervisor = new RuntimeSupervisor(resolvedConfig, (event) => {
    appendControlPlaneEvent(event.store, controlPlaneEvents, {
      workspaceId: event.workUnit.workspaceId,
      cwd: event.cwd,
      domain: "work_units",
      entityType: "work_unit",
      entityId: event.workUnit.id,
      action: "work_unit.transitioned",
      data: {
        previousStatus: event.previousStatus,
        status: event.status,
        reason: event.reason,
        runId: event.workUnit.linkedRunId ?? null,
        attemptId: event.workUnit.activeAttemptId ?? null,
      },
    }, event.now);
  }, dependencies.officeLocalNativeArtifact
    ? { officeLocalNativeArtifact: dependencies.officeLocalNativeArtifact }
    : undefined, resolvedConfig.concurrency.enabled
      ? hostCapacityForStore
      : undefined);
  let workspaceCustodyReady = false;
  let delegationRuntimeRegistry: DelegationRuntimeRegistry | undefined;
  const pendingDelegationStores = new Map<RunStore, OriginalDelegationLifecycle>();
  const originalDelegationStores = new WeakSet<RunStore>();
  const activeRuns = new ActiveRunRegistry();
  const pendingOwnedStores = new Map<RunStore, string>();
  const initializedOwnedStores = new WeakSet<RunStore>();
  let taskSupervisor: TaskSupervisor | undefined;
  const initializeOwnedStore = (cwd: string, store: RunStore): void => {
    if (harnessShuttingDown) throw new Error("runtime_shutting_down");
    if (initializedOwnedStores.has(store)) return;
    runtimeSupervisor.getRuntime(cwd, store);
    const recoveryNow = new Date().toISOString();
    store.recoverStaleRuns(recoveryNow);
    store.recoverStaleChannelWorkflows(recoveryNow);
    try {
      const contextRecovery = reconcileContextViewLineagesAtStartup({ store, limit: 500 });
      if (contextRecovery.scanned > 0 && (contextRecovery.reconstructed > 0
        || contextRecovery.stale > 0 || contextRecovery.blocked > 0 || contextRecovery.unsupported > 0)) {
        console.info(
          `conversation_context_view_startup_recovery: scanned=${contextRecovery.scanned}`
          + ` current=${contextRecovery.current}`
          + ` reconstructed=${contextRecovery.reconstructed}`
          + ` stale=${contextRecovery.stale}`
          + ` blocked=${contextRecovery.blocked}`
          + ` unsupported=${contextRecovery.unsupported}`,
        );
      }
    } catch {
      // Context views are rebuildable projections. A failed sweep must remain
      // observable without preventing unrelated Run recovery from starting.
      console.warn("conversation_context_view_startup_recovery_incomplete: lineage remains rebuildable");
    }
    if (resolvedConfig.concurrency.enabled) {
      const capacity = runtimeHostCapacities.get(store);
      if (capacity) {
        try {
          let observed = 0, released = 0, unknown = 0;
          for (const workspaceId of store.listWorkspaceIds()) {
            runtimeSupervisor.getRuntimeForWorkspace(cwd, store, workspaceId);
            const recovery = recoverHostCapacityReservations({ store, workspaceId,
              host: hostRunCapacity, admission: capacity, now: recoveryNow });
            observed += recovery.observed;
            released += recovery.released;
            unknown += recovery.unknown;
          }
          if (observed || released || unknown) {
            console.info(`runtime_host_capacity_startup_recovery: observed=${observed} released=${released} unknown=${unknown}`);
          }
        } catch {
          console.warn("runtime_host_capacity_startup_recovery_incomplete: held reservations remain recoverable");
        }
      }
    }
    configureWorkflowIsolationLifecycle(store, {
      trackCompletion: completion => activeRuns.trackCompletion(completion),
      isShuttingDown: () => activeRuns.isShuttingDown(),
      onSettled: ({ workflowId, operationKey }) => {
        const workflow = store.getChannelWorkflow(workflowId);
        if (!workflow) return;
        appendControlPlaneEvent(store, controlPlaneEvents, {
          workspaceId: workflow.workspaceId, cwd: store.paths.cwd,
          domain: "runs", entityType: "channel_workflow", entityId: workflowId,
          action: "channel_workflow.isolation_settled",
          data: { channelId: workflow.channelId, workflowId, operationKey },
        });
      },
    });
    dependencies.initializeBundledSkills?.(store);
    flushSkillDefinitionRevisionNotices(store, controlPlaneEvents, cwd);
    // A process may have crossed the shell side-effect boundary before the
    // daemon disappeared. Expired executing claims are never retried; they
    // become explicit unknown outcomes before any recovery dispatch runs.
    reconcileHarnessToolExecutionsAtStartup({ cwd, store, now: new Date().toISOString(), limit: 500 });
    try {
      recoverPendingTeammateDirectMessages(store, controlPlaneEvents);
    } catch {
      console.warn("teammate_direct_recovery_failed: linked pending replies remain recoverable");
    }
    approvalRecoveryStores.add(store);
    answerDeliveryStores.add(store);
    userInputDeliveryWorker.registerStore(store);
    configureNormalNarrationPublication(store, (event) => controlPlaneEvents.publish(event));
    const narrationRecovery = recoverNormalNarrationPublications(store, new Date().toISOString()).catch(() => {
      // Do not leak database/provider details, but do not hide a failed recovery sweep.
      console.warn("normal_narration_recovery_failed: pending publications remain recoverable");
    });
    activeRuns.trackCompletion(narrationRecovery);
    configureTerminalReportStore(store, {
      enabled: resolvedConfig.channels.terminalReports === true,
      runnerRegistry,
      secretResolver,
      onPublished: ({ event }) => controlPlaneEvents.publish(event),
    });
    approvalResumeCoordinator?.registerStore(store);
    approvalAutoReviewRecoveryCoordinator?.registerStore(store);
    daemonRunnerRecoveryCoordinator?.registerStore(store);
    runtimeRunQueueCoordinator?.registerStore(store);
    if (originalDelegationStores.has(store)) delegationRuntimeRegistry?.recoverStore(store);
    runEvaluationTaskWorkers.registerStore(cwd, store);
    runEvaluationScheduler?.registerStore(store);
    startupOptionalWarmups?.start(cwd, store);
    const workflowRecovery = recoverWorkflowIsolationsAtStartup(store).then(async () => {
      reconcileAllContinuityWorkflows(store, { cause: "startup" });
      if (resolvedConfig.channels.terminalReports === true) await recoverTerminalReports(store);
    }).catch(() => {
      console.warn("workflow_recovery_incomplete: unverified effects and publications remain recoverable");
    });
    activeRuns.trackCompletion(workflowRecovery);
    harnessProjectionStores.add(store);
    reconcileHarnessProjections(store);
    if (channelTurnDispatchReady) channelTurnDispatchWorker?.start(store);
    companionSchedulers?.start(cwd);
    worktreeMaintenance.registerStore(cwd, store);
    if (store.listAutomationEventSources().some(source => source.enabled)
      || store.listAppServerState("github_intake_pending").length
      || store.listPendingGitHubIntakeDispatches(new Date().toISOString(), 1).length
      || resolvedConfig.appServerGitHubSources.some(source => source.workspaceRoot === cwd && source.intake?.mode === "auto_start")
      || resolvedConfig.appServerNativeIntake.some(policy => policy.workspaceRoot === cwd)
      || store.listNativeWorkIntakeReceipts("channel_task", undefined, 1, new Date().toISOString()).length
      || store.listNativeWorkIntakeReceipts("automation_run", undefined, 1, new Date().toISOString()).length) {
      automationEvents?.start(cwd);
    }
    taskSupervisor?.start(cwd);
    learningReviewCoordinator?.registerStore(store);
    if (!memorySemanticServices.has(store)) {
      const service = new MemorySemanticService({ store, secretResolver });
      memorySemanticServices.set(store, service);
      registerMemorySemanticService(store, service);
      service.start();
    }
    initializedOwnedStores.add(store);
    pendingOwnedStores.delete(store);
  };
  const storeRegistry = new RunStoreRegistry(
    dependencies.storeFactory ?? createOriginalOfficeDirectoryStoreFactory(runtimeSupervisor, { runnerRegistry, secretResolver,
      ...(resolvedConfig.concurrency.enabled ? { createRuntimeHostCapacity: () => {
        const capacity = createRuntimeHostCapacityStoreBinding();
        return { binding: capacity.binding, bindStore: (store: RunStore) => {
          runtimeHostCapacities.set(store, createRuntimeHostCapacityAdmission({ host: hostRunCapacity, workspace: capacity.workspace,
            onReleased: () => notifyRuntimeRunHostCapacityReleased(store) }));
        } };
      } } : {}),
      onDelegationStore: (store, lifecycle) => {
        originalDelegationStores.add(store);
        if (delegationRuntimeRegistry) delegationRuntimeRegistry.registerStore(store, lifecycle);
        else pendingDelegationStores.set(store, lifecycle);
      },
    }), {
    trustedWorkspaceRoots: [resolvedConfig.defaultWorkspaceCwd],
    ...(resolvedConfig.appServerRecoveryDirectory ? {
      recoveryBlocksDispatch: (store: RunStore) => appServerRecoveryFor(resolvedConfig, store)?.blocksDispatch() === true,
    } : {}),
    recoverOnOpen: false,
    beforeRecovery: (cwd, store) => {
      if (harnessShuttingDown) throw new Error("runtime_shutting_down");
      // Every Store, including construction-time dependency stores, must pass
      // the same runtime owner admission before any recovery or registration.
      runtimeSupervisor.getRuntime(cwd, store);
    },
    onStoreInitialized: (cwd, store) => {
      dependencies.onStoreInitialized?.(cwd, store);
      pendingOwnedStores.set(store, cwd);
      if (workspaceCustodyReady) initializeOwnedStore(cwd, store);
    },
  });
  constructedStoreRegistry = storeRegistry;
  runEvaluationScheduler = new RunEvaluationSchedulerRegistry({
    enabled: resolvedConfig.harness.evaluations.mode !== "off",
  });
  const chromeBrowserSessions = new ChromeBrowserSessionController({
    workspaceCwd: resolvedConfig.defaultWorkspaceCwd,
    allowedExtensionIds: dependencies.chromeBrowserExtensionIds
      ?? readChromeBrowserExtensionIds(process.env.LING_CHROME_EXTENSION_IDS),
    getStore: (cwd) => storeRegistry.getStore(cwd),
  });
  const chromeBrowserHostPath = dependencies.chromeBrowserHostPath ?? process.env.LING_BROWSER_HOST_PATH;
  const packagedDesktop = process.env.LING_STACK_PACKAGED_DESKTOP === "1";
  const chromeBrowserPlugin = new ChromeBrowserPluginService({
    controller: chromeBrowserSessions,
    getStore: (cwd) => storeRegistry.getStore(cwd),
    storeUrl: normalizeChromeBrowserStoreUrl(process.env.LING_CHROME_EXTENSION_STORE_URL)
      ?? `https://chromewebstore.google.com/detail/${CHROME_BROWSER_PRODUCTION_EXTENSION_ID}`,
    hostPath: chromeBrowserHostPath,
    packagedDesktop,
  });
  let lastChromeBrowserProjection = "";
  chromeBrowserSessions.setStateChangeListener((cwd, snapshot) => {
    chromeBrowserPlugin.handleSessionStateChange(cwd);
    const projection = JSON.stringify({
      connected: snapshot.connected,
      hostState: snapshot.hostState,
      extensionState: snapshot.extensionState,
      transport: snapshot.transport ?? null,
      extensionVersion: snapshot.extensionVersion ?? null,
    });
    if (projection === lastChromeBrowserProjection) return;
    lastChromeBrowserProjection = projection;
    appendControlPlaneEvent(storeRegistry.getStore(cwd), controlPlaneEvents, {
      workspaceId: "workspace_default",
      cwd,
      domain: "mcp",
      entityType: "managed_plugin",
      entityId: CHROME_BROWSER_PLUGIN_ID,
      action: "chrome_browser.connection_changed",
      data: JSON.parse(projection) as Record<string, unknown>,
    });
  });
  const officeDriverController = new OfficeDriverController();
  const desktopBrowser = new DesktopBrowserController(resolvedConfig.defaultWorkspaceCwd);
  const desktopBrowserPlugin = new DesktopBrowserPluginService({ controller: desktopBrowser, getStore: cwd => storeRegistry.getStore(cwd) });
  const officeDocumentsPlugin = new OfficeDocumentsPluginService({
    controller: officeDriverController,
    getStore: (cwd) => storeRegistry.getStore(cwd),
  });
  let cuaDriverActivationCoordinator: CuaDriverDaemonActivationCoordinator | undefined;
  let lockedComputerControl: LockedComputerControlRegistry | undefined;
  const cuaDriverDesktopBridgeAuthority = new CuaDriverDesktopBridgeAuthority({
    workspaceCwd: resolvedConfig.defaultWorkspaceCwd,
    scheduleDeadline: dependencies.cuaDriverLeaseScheduleDeadline,
    onLeaseReplaced: (_previous, next) => {
      cuaDriverActivationCoordinator?.handleLeaseChanged(next);
    },
    onAuthorityRotated: () => {
      lockedComputerControl?.revoke("locked_control_authority_rotated", false);
    },
  });
  const lockedControlPlatform = lockedControlPlatformForNode();
  if (lockedControlPlatform) {
    const lockedControlAudit = createLockedControlAuditPublisher({
      storeRegistry,
      controlPlaneEvents,
    });
    lockedComputerControl = new LockedComputerControlRegistry({
      workspaceCwd: resolvedConfig.defaultWorkspaceCwd,
      policy: createPackagedLockedControlPolicy("disabled"),
      capability: createDisabledLockedControlCapability(lockedControlPlatform),
      isScopeActive: ({ workspaceCwd, runId, computerUseSessionId }) => {
        const store = storeRegistry.findStoreForRun(runId, workspaceCwd);
        const run = store?.getRun(runId);
        const projection = computerUsePreviews.get(workspaceCwd, computerUseSessionId);
        return Boolean(
          run
          && (run.status === "running" || run.status === "waiting_for_approval")
          && projection
          && !isTerminalComputerUseStatus(projection.status),
        );
      },
      isAuthorityCurrent: (identity) => cuaDriverDesktopBridgeAuthority.isCurrentHandshake(identity),
      appendAudit: (event) => lockedControlAudit.append(event),
    });
  }
  const cuaDriverActivationService = new BundledCuaDriverActivationService({
    leaseRegistry: cuaDriverDesktopBridgeAuthority.leaseRegistry,
    clientPool: cuaDriverClientPool,
    getDesktopAvailability: () => cuaDriverDesktopBridgeAuthority.getCurrentAvailability(),
  });
  cuaDriverActivationCoordinator = new CuaDriverDaemonActivationCoordinator({
    enabled: bundledCuaDriverEnabled,
    workspaceCwd: resolvedConfig.defaultWorkspaceCwd,
    storeRegistry,
    descriptor: cuaDriverDescriptor,
    leaseRegistry: cuaDriverDesktopBridgeAuthority.leaseRegistry,
    getDesktopAvailability: () => cuaDriverDesktopBridgeAuthority.getCurrentAvailability(),
    activationService: cuaDriverActivationService,
    clientPool: cuaDriverClientPool,
  });
  const chromeBrowserMcpBroker = createChromeBrowserGenerationBroker({
    baseBroker: baseMcpBroker,
    workspaceCwd: resolvedConfig.defaultWorkspaceCwd,
    controller: chromeBrowserSessions,
  });
  const officeDocumentsMcpBroker = createOfficeDocumentsGenerationBroker({
    baseBroker: chromeBrowserMcpBroker,
    workspaceCwd: resolvedConfig.defaultWorkspaceCwd,
    controller: officeDriverController,
    getDocumentProcessingAvailability: (cwd) => resolveDocumentProcessingPluginAvailability(storeRegistry.getStore(cwd), "office"),
  });
  const desktopBrowserMcpBroker = createDesktopBrowserGenerationBroker({ baseBroker: officeDocumentsMcpBroker,
    workspaceCwd: resolvedConfig.defaultWorkspaceCwd, controller: desktopBrowser, getStore: cwd => storeRegistry.getStore(cwd) });
  const mcpBroker = createCuaDriverGenerationBroker({
    baseBroker: desktopBrowserMcpBroker,
    bundledEnabled: bundledCuaDriverEnabled,
    workspaceCwd: resolvedConfig.defaultWorkspaceCwd,
    leaseRegistry: cuaDriverDesktopBridgeAuthority.leaseRegistry,
    clientPool: cuaDriverClientPool,
    actionOwner: createComputerActionOwner(resolvedConfig.defaultWorkspaceCwd, computerUsePreviews, storeRegistry, controlPlaneEvents),
    ...(lockedComputerControl ? { lockedControlRegistry: lockedComputerControl } : {}),
  });
  const backgroundSchedulers = new ExternalWorkBackgroundSchedulerRegistry(storeRegistry, secretResolver, externalWorkFetch);
  const nativeRunTargetDispatcher = dependencies.nativeRunTargetDispatcher === undefined
    ? engineManagement.runTargetDispatcher
    : dependencies.nativeRunTargetDispatcher;
  const nativeRunDispatcher = nativeRunTargetDispatcher
    ? createNativeRunDispatcher({
        runnerRegistry,
        storeRegistry,
        activeRuns,
        runtimeSupervisor,
        secretResolver,
        startupState,
        controlPlaneEvents,
        target: nativeRunTargetDispatcher,
      })
    : undefined;
  const startAutomationRun: StartAutomationRunExecution = async (request, hooks) => {
    const sink = createDetachedRunExecutionSink();
    let refusal: HttpError | undefined;
    if (hooks.assertNativeIntakeCurrent) sink.writeError = (status, body) => {
      if (isRecord(body) && typeof body.error === "string") {
        refusal = new HttpError(status, body.error, "The native intake Run could not start.");
      }
    };
    const runId = await startDetachedRunAndResolveReady(onReady => executeRunRequest(request, sink,
      runnerRegistry, storeRegistry, activeRuns, runtimeSupervisor, secretResolver, mcpBroker, {
        onRunReady: (id, info) => { hooks.onRunReady?.(id, info); onReady(id); },
        assertNativeIntakeCurrent: hooks.assertNativeIntakeCurrent,
        afterRunTerminal: hooks.afterRunTerminal, controlPlaneEvents, startupState, computerUsePreviews, nativeRunDispatcher,
      }));
    if (!runId && refusal) throw refusal;
    return runId;
  };
  automationEvents = new AutomationEventWorker(storeRegistry, imDestinations, startAutomationRun, async (store, signal) => {
      await nativeWorkIntake.dispatchTasks(store, signal, imageVisionSummarizer, (request, assertNativeIntakeCurrent) =>
        startAutomationRun(request, { assertNativeIntakeCurrent, afterRunTerminal: afterChannelRunTerminal }));
      await dispatchNativeAutomationIntake(store, storeRegistry, nativeWorkIntake, signal, input =>
        runAutomation({ ...input, storeRegistry, startRun: startAutomationRun, notificationHub }));
      const intakeContext = { config: resolvedConfig, secretResolver, externalWorkFetch, controlPlaneEvents, runnerRegistry, imageVisionSummarizer };
      await processGitHubWebhookIntake(intakeContext, store, signal);
      await dispatchGitHubIntake(intakeContext, store, signal, async (request, automaticIntakeAdmission) => {
        let refusal: HttpError | undefined;
        const sink = createDetachedRunExecutionSink();
        sink.writeError = (status, body) => {
          if (isRecord(body) && typeof body.error === "string") {
            refusal = new HttpError(status, body.error, "The automatic intake Run could not start.");
          }
        };
        const runId = await startDetachedRunAndResolveReady(onRunReady => executeRunRequest(request, sink,
          runnerRegistry, storeRegistry, activeRuns, runtimeSupervisor, secretResolver, mcpBroker, {
            onRunReady, automaticIntakeAdmission, afterRunTerminal: afterChannelRunTerminal,
            controlPlaneEvents, startupState, computerUsePreviews, nativeRunDispatcher, enableUserInputPause: true,
          }));
        if (!runId && refusal) throw refusal;
        return runId;
      });
    }, nativeWorkIntake);
  automationSchedulers = new AutomationSchedulerRegistry(
    runnerRegistry,
    storeRegistry,
    activeRuns,
    runtimeSupervisor,
    secretResolver,
    mcpBroker,
    computerUsePreviews,
    controlPlaneEvents,
    startupState,
    nativeRunDispatcher,
    notificationHub,
    nativeWorkIntake,
    {
      sealDecision: (store, cwd, input, channelId, throughEvidenceSequence, source) =>
        sealCoordinationDecision(store, cwd, input, channelId, throughEvidenceSequence, resolvedConfig.appServerDeliberationPolicies, source),
      evaluate: async (store, cwd, decision, isActive) => {
        const policy = deliberationPolicyContext(resolvedConfig, store);
        const result = await evaluateScheduledCoordinationDecision(store, decision, cwd, {
          ...policy,
          assertRecoveryReady: () => {
            if (!isActive()) throw new HttpError(409, "resume_blocked", "The coordination scheduler is stopped.");
            policy.assertRecoveryReady();
          },
        });
        if (result?.event) controlPlaneEvents.publish(trimOversizedEvent(result.event));
        if (result?.admissionEvent) {
          controlPlaneEvents.publish(trimOversizedEvent(result.admissionEvent));
          taskSupervisor?.poke(cwd);
        }
      },
    },
  );
  startupOptionalWarmups = new StartupOptionalWarmupCoordinator({
    startupState,
    providerStartupRefresh,
    automationSchedulers,
  });
  const activeDirectReplies = new ActiveDirectReplyRegistry();
  const channelReplyDispatchCoordinator = new ChannelReplyDispatchCoordinator();
  const afterChannelRunTerminal = async (terminalRun: import("@ling-stack/core").RunSession): Promise<void> => {
    const sourceRunId = terminalRun.parentRunId ?? terminalRun.id;
    const store = storeRegistry.findStoreForRun(sourceRunId, terminalRun.cwd)
      ?? storeRegistry.findStoreForRun(terminalRun.id, terminalRun.cwd);
    if (!store) return;
    try {
      reconcileAutomationRunForTerminal(store, terminalRun);
    } catch {
      console.warn("automation_run_reconciliation_failed: terminal automation state remains recoverable");
    }
    try {
      reconcileTeammateDirectRun(store, terminalRun, controlPlaneEvents);
    } catch {
      console.warn("teammate_direct_reconciliation_failed: the original reply remains recoverable");
    }
    maybeScheduleRunTerminalReport(store, terminalRun.id, { linkedRunId: terminalRun.id });
    const goalContinuation = maybeQueueGoalContinuation({ terminalRun, store, activeRuns });
    await maybeStartNextRunInterventionContinuation({
      sourceRunId: goalContinuation?.sourceRunId ?? sourceRunId,
      terminalRun,
      store,
      runnerRegistry,
      storeRegistry,
      activeRuns,
      runtimeSupervisor,
      secretResolver,
      mcpBroker,
      controlPlaneEvents,
      startupState,
      computerUsePreviews,
      nativeRunDispatcher,
    });
    daemonRunnerRecoveryCoordinator?.recoverStore(store);
  };
  const startCompanionRun = async (
    runRequest: import("./features/runs/schemas.js").RunRequest,
    sink: RunExecutionSink,
  ): Promise<string | undefined> => executeRunRequest(
    runRequest,
    sink,
    runnerRegistry,
    storeRegistry,
    activeRuns,
    runtimeSupervisor,
    secretResolver,
    mcpBroker,
    {
      afterRunTerminal: afterChannelRunTerminal,
      controlPlaneEvents,
      startupState,
      computerUsePreviews,
      hostCapabilityBridge,
      nativeRunDispatcher,
    },
  );
  const startCodeAssessmentRun = (
    runRequest: import("./features/runs/schemas.js").RunRequest,
    afterRunTerminal: (run: import("@ling-stack/core").RunSession) => Promise<void>,
    onRunReady: (runId: string) => void,
  ): Promise<string | undefined> => executeRunRequest(
    runRequest,
    createDetachedRunExecutionSink(),
    runnerRegistry,
    storeRegistry,
    activeRuns,
    runtimeSupervisor,
    secretResolver,
    mcpBroker,
    {
      onRunReady,
      afterRunTerminal,
      controlPlaneEvents,
      startupState,
      computerUsePreviews,
      hostCapabilityBridge,
      nativeRunDispatcher,
    },
  );
  const companionReplyService = new CompanionReplyService({
    startRun: startCompanionRun,
    activeRuns,
    secretResolver,
    activeDirectReplies,
    providerStartupRefresh,
    imageVisionSummarizer,
    webFetch,
    webResolveHostAddresses,
  });
  companionSchedulers = new CompanionSchedulerRegistry({
    storeRegistry,
    replyService: companionReplyService,
  });
  const channelTurnDispatchOptions = {
    config: resolvedConfig,
    storeRegistry,
    runnerRegistry,
    activeRuns,
    runtimeSupervisor,
    secretResolver,
    mcpBroker,
    controlPlaneEvents,
    startupState,
    computerUsePreviews,
    hostCapabilityBridge,
    developerSessionHostBridge,
    nativeRunDispatcher,
    replyDispatchCoordinator: channelReplyDispatchCoordinator,
    imageVisionSummarizer,
    webFetch,
    webResolveHostAddresses,
    afterRunTerminal: afterChannelRunTerminal,
  };
  taskSupervisor = new TaskSupervisor(storeRegistry, async (store, workflowId) => {
    if (storeRegistry.recoveryBlocksDispatch(store.paths.cwd)) return;
    if (readWorkItemDeliberationWorkflowBinding(store, workflowId)) {
      const blocker = store.getWorkItemWorkflowAdmissionBlocker(workflowId);
      if (blocker === "work_item_deliberation_closed" || blocker === "work_item_deliberation_deadline_expired"
        || blocker === "work_item_deliberation_workflow_stale") {
        const result = await cancelChannelWorkflow({ store, workflowId, reason: blocker, cancelRun: run => {
          const active = activeRuns.get(run.id);
          const cancelled = ensureRunCancelled({ store, runId: run.id, taskId: run.taskId, startedAt: run.startedAt,
            reason: blocker, active: Boolean(active), streamEnvelope: active?.streamEnvelope, controlPlaneEvents });
          if (!cancelled.inputWait) active?.abortController.abort();
        } });
        for (const step of result.workflowSteps) publishWorkItemWorkflowStep(store, controlPlaneEvents, step.id);
        return result;
      }
    }
    reconcileWorkItemStageQuestionResults(store, workflowId, controlPlaneEvents);
    for (const event of openReadyWorkItemStageDeliberations(store, workflowId, new Date().toISOString())) controlPlaneEvents.publish(event);
    return orchestrateChannelWorkflow({
      store, cwd: store.paths.cwd, workflowId, secretResolver, runnerRegistry,
      onDeliberationEvent: event => controlPlaneEvents.publish(event),
      resolveParallelCapability: createWorkflowParallelCapabilityResolver(runnerRegistry,
        { toolBrokerMode: () => runtimeSupervisor.getHarnessFeatures().toolBroker.mode }),
      isolationHost: { enabled: () => runtimeSupervisor.getChannelFeatures().workflowIsolatedFiles === true,
        toolBrokerMode: () => runtimeSupervisor.getHarnessFeatures().toolBroker.mode,
        maxConcurrentSteps: () => runtimeSupervisor.getConcurrencyPolicy().enabled
          ? runtimeSupervisor.getConcurrencyPolicy().isolatedWriteMaxConcurrentSteps : 2 },
      validateRunRequest: request => { resolveProviderForRun(store, request, secretResolver); },
      startRun: createStartOrchestratedRun(channelTurnDispatchOptions, store, store.paths.cwd),
    });
  }, async (store, run) => {
    const queued = maybeQueueGoalContinuation({ terminalRun: run, store, activeRuns });
    const pending = queued ?? store.listRunInterventions({ sourceRunId: run.id, status: "queued", limit: 100 })
      .find(item => item.requestedBy === "system" && item.idempotencyKey?.startsWith("goal_auto_continue:"));
    if (pending) await maybeStartNextRunInterventionContinuation({ sourceRunId: run.id, store, runnerRegistry, storeRegistry,
      activeRuns, runtimeSupervisor, secretResolver, mcpBroker, computerUsePreviews, controlPlaneEvents, startupState, nativeRunDispatcher });
  }, async (store, sourceRunId) => {
    await maybeStartNextRunInterventionContinuation({ sourceRunId, store, runnerRegistry, storeRegistry,
      activeRuns, runtimeSupervisor, secretResolver, mcpBroker, computerUsePreviews, controlPlaneEvents, startupState, nativeRunDispatcher });
  });
  // Explicit typed Host startup selection. No HTTP/model request can add an
  // ID, and a normal installation leaves dynamic producers closed by default.
  const selectedDelegationWorkflowIds = resolvedConfig.harness.delegations.selectedWorkflowIds;
  delegationRuntimeRegistry = createDelegationRuntimeRegistry({
    supervisor: runtimeSupervisor, activeRuns,
    onRunTerminal: async ({ store, run, controlPlaneEvents: terminalEvents }) => {
      for (const event of terminalEvents) controlPlaneEvents.publish(event);
      if (run.workUnitId && store.getWorkUnit(run.workUnitId)?.ownerType === "delegation_step") return;
      if ((run.status !== "failed" && run.status !== "cancelled") || !run.endedAt) {
        throw new Error("run_terminal_intent_projection_invalid");
      }
      writeTerminalSummary(getRunSummaryPath(store.paths, run.id), {
        runId: run.id, status: run.status, taskId: run.taskId,
        eventCount: store.countEvents(run.id), startedAt: run.startedAt,
        endedAt: run.endedAt, errorMessage: run.errorMessage ?? null,
      });
      if (run.threadId && store.getLingThread(run.threadId)?.activeRunId === run.id) {
        syncLingThreadForTerminalRun(store, run.id, run.endedAt);
      }
      await afterChannelRunTerminal(run);
    },
    ...(selectedDelegationWorkflowIds.length ? { isWorkflowSelected: createDelegationWorkflowSelector(selectedDelegationWorkflowIds) } : {}),
    assertRecoveryParentCurrent: input => assertDelegationRecoveryParentCurrent({ ...input, activeRuns }),
    executeDelegatedRunRequest: input => executeDelegatedRunRequest(input, createDetachedRunExecutionSink(),
      runnerRegistry, storeRegistry, activeRuns, runtimeSupervisor, secretResolver, mcpBroker, {
        controlPlaneEvents, startupState, computerUsePreviews, hostCapabilityBridge, enableUserInputPause: true,
      }),
  });
  for (const [store, lifecycle] of pendingDelegationStores) delegationRuntimeRegistry.registerStore(store, lifecycle);
  pendingDelegationStores.clear();
  userInputDeliveryWorker = new UserInputDeliveryWorker({
    activeRuns,
    runtimeSupervisor,
    execute: (input) => executeUserInputContinuation(
      input,
      createDetachedRunExecutionSink(),
      runnerRegistry,
      storeRegistry,
      activeRuns,
      runtimeSupervisor,
      secretResolver,
      mcpBroker,
      {
        controlPlaneEvents,
        startupState,
        computerUsePreviews,
        hostCapabilityBridge,
        enableUserInputPause: true,
        afterRunTerminal: createUserInputWorkflowTerminalHook(channelTurnDispatchOptions),
        onUserInputReceiverAccepted: () => input.onReceiverAccepted?.(),
      },
    ),
  });
  for (const store of answerDeliveryStores) userInputDeliveryWorker.registerStore(store);
  approvalResumeCoordinator = new ApprovalResumeCoordinator({
    runtimeSupervisor,
    activeRuns,
    runnerRegistry,
    controlPlaneEvents,
    afterRunTerminal: afterChannelRunTerminal,
    executeExistingRunContinuation: ({ cwd, runId, approvalId, preparedExecution, hostCapacity }) =>
      executeExistingRunContinuation(
        {
          cwd,
          runId,
          origin: "approval_resume",
          idempotencyDiscriminator: approvalId,
          preparedExecution,
          hostCapacity,
        },
        createDetachedRunExecutionSink(),
        runnerRegistry,
        storeRegistry,
        activeRuns,
        runtimeSupervisor,
        secretResolver,
        mcpBroker,
        {
          controlPlaneEvents,
          startupState,
          computerUsePreviews,
          hostCapabilityBridge,
          afterRunTerminal: afterChannelRunTerminal,
        },
      ),
  });
  approvalAutoReviewRecoveryCoordinator = new ApprovalAutoReviewRecoveryCoordinator({
    runtimeSupervisor,
    runnerRegistry,
    secretResolver,
    approvalResumeCoordinator,
  });
  daemonRunnerRecoveryCoordinator = new DaemonRunnerRecoveryCoordinator({
    runtimeSupervisor,
    activeRuns,
    executeExistingRunContinuation: ({ cwd, runId, origin, idempotencyDiscriminator, preparedExecution }) =>
      executeExistingRunContinuation(
        {
          cwd,
          runId,
          origin,
          idempotencyDiscriminator,
          preparedExecution,
        },
        createDetachedRunExecutionSink(),
        runnerRegistry,
        storeRegistry,
        activeRuns,
        runtimeSupervisor,
        secretResolver,
        mcpBroker,
        {
          controlPlaneEvents,
          startupState,
          computerUsePreviews,
          hostCapabilityBridge,
          afterRunTerminal: afterChannelRunTerminal,
        },
      ),
  });
  runtimeRunQueueCoordinator = new RuntimeRunQueueCoordinator({
    runtimeSupervisor, activeRuns,
    execute: ({ store, claim, executionOptions }) => executeQueuedRunRequest({ store, claim },
      createDetachedRunExecutionSink(), runnerRegistry, storeRegistry, activeRuns, runtimeSupervisor,
      secretResolver, mcpBroker, { controlPlaneEvents, startupState, computerUsePreviews, hostCapabilityBridge,
        enableUserInputPause: true, afterRunTerminal: afterChannelRunTerminal, ...executionOptions }),
  });
  for (const store of approvalRecoveryStores) runtimeRunQueueCoordinator.registerStore(store);
  channelTurnDispatchWorker = new ChannelTurnDispatchWorkerRegistry(
    runtimeSupervisor,
    createChannelTurnDispatchExecutor(channelTurnDispatchOptions),
  );
  const remoteAccessManagementCapability = dependencies.remoteAccessManagementCapability
    ?? process.env.LING_MOBILE_ACCESS_MANAGEMENT_CAPABILITY
    ?? randomBytes(32).toString("base64url");
  const remoteReplyDispatcher = dependencies.remoteReplyDispatcher === null
    ? undefined
    : dependencies.remoteReplyDispatcher ?? new DefaultRemoteReplyDispatcher({
      store: storeRegistry.getStore(resolvedConfig.defaultWorkspaceCwd),
      storeRegistry,
      runnerRegistry,
      activeRuns,
      runtimeSupervisor,
      secretResolver,
      mcpBroker,
      providerStartupRefresh,
      controlPlaneEvents,
      startupState,
      computerUsePreviews,
      nativeRunDispatcher,
    });
  ownedDeviceSupportStore = dependencies.deviceTaskFacade || dependencies.deviceSupportStore
    ? undefined
    : new SqliteDeviceSupportStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-support.sqlite"),
    });
  const deviceSupportStore = dependencies.deviceSupportStore ?? ownedDeviceSupportStore;
  const mqttCommandConfigPath = process.env.LING_STACK_MQTT_COMMAND_CONFIG;
  const mqttDeviceCommandRuntime: MqttDeviceCommandRuntime | undefined = dependencies.mqttDeviceCommandRuntime
    ?? (mqttCommandConfigPath ? createDaemonMqttDeviceCommandRuntime(mqttCommandConfigPath) : undefined);
  const deviceEventPeerConfig = process.env.LING_STACK_DEVICE_EVENT_PEER_CONFIG;
  const deviceEventPeerDeliveries = dependencies.deviceEventPeerDeliveries
    ?? (deviceEventPeerConfig && deviceSupportStore
      ? createDaemonDeviceEventPeerDeliveryRegistry(deviceEventPeerConfig, deviceSupportStore.database)
      : undefined);
  const deviceEventPeerIngressConfig = process.env.LING_STACK_DEVICE_EVENT_PEER_INGRESS_CONFIG;
  const deviceEventPeerIngresses = dependencies.deviceEventPeerIngresses
    ?? (deviceEventPeerIngressConfig && deviceSupportStore
      ? createDaemonDeviceEventPeerIngressRegistry(deviceEventPeerIngressConfig, deviceSupportStore.database)
      : undefined);
  const deviceCredentialDeliveryConfig = process.env.LING_STACK_DEVICE_CREDENTIAL_DELIVERY_CONFIG;
  const deviceCredentialDeliveryRuntime = dependencies.deviceCredentialDeliveryRuntime
    ?? (deviceCredentialDeliveryConfig
      ? createDaemonDeviceCredentialDeliveryRuntimeRegistry(deviceCredentialDeliveryConfig)
      : undefined);
  const deviceTaskFacade = dependencies.deviceTaskFacade
    ?? new SqliteDeviceTaskFacade({ store: deviceSupportStore! });
  if (deviceTaskFacade instanceof SqliteDeviceTaskFacade) deviceTaskFacade.recoverAfterRestart();
  const deviceCapabilityBroker = dependencies.deviceCapabilityBroker
    ?? (deviceSupportStore ? new DeviceCapabilityBroker({ store: deviceSupportStore }) : undefined);
  const deviceAdapterBindings = dependencies.deviceAdapterBindings ?? [];
  if (deviceAdapterBindings.length > 0 && !deviceCapabilityBroker) {
    throw new Error("device_adapter_bindings_require_device_capability_broker");
  }
  for (const binding of deviceAdapterBindings) {
    if (!binding.ownerId.trim() || !binding.connectionRef.trim()) {
      throw new Error("device_adapter_binding_owner_and_connection_are_required");
    }
    deviceCapabilityBroker!.registerAdapter(binding.adapter);
  }
  const discoverDeviceAdapterBindings = async (): Promise<void> => {
    if (!deviceCapabilityBroker) return;
    for (const binding of deviceAdapterBindings) {
      await binding.adapter.health();
      await deviceCapabilityBroker.discover(binding.adapter.manifest.adapterId, {
        connectionRef: binding.connectionRef,
        ownerId: binding.ownerId,
      });
    }
  };
  const deviceTaskDispatchWorker = dependencies.deviceTaskDispatchWorker
    ?? (deviceCapabilityBroker && deviceSupportStore
      ? new DeviceTaskDispatchWorker({ broker: deviceCapabilityBroker, store: deviceSupportStore })
      : undefined);
  let shouldStartDeviceTaskDispatch = dependencies.deviceTaskDispatchWorker !== undefined
    || (deviceCapabilityBroker?.adapters.list().length ?? 0) > 0;
  let mqttDeviceCommandRegistered = false;
  const pcInstallerConfigPath = process.env.LING_STACK_PC_INSTALLER_CONFIG;
  const pcInstallerConfiguration = !dependencies.pcInstallerManager && pcInstallerConfigPath
    ? readPcInstallerConfiguration(pcInstallerConfigPath)
    : undefined;
  ownedPcInstallerStore = dependencies.pcInstallerManager || dependencies.pcInstallerStore || !pcInstallerConfiguration
    ? undefined
    : new SqlitePcInstallerStore({ databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "pc-installers.sqlite") });
  const pcInstallerStore = dependencies.pcInstallerStore ?? ownedPcInstallerStore;
  const pcInstallerManager = dependencies.pcInstallerManager
    ?? (pcInstallerConfiguration && pcInstallerStore
      ? new PcInstallerManager({ store: pcInstallerStore, allowedScopes: pcInstallerConfiguration.allowedScopes })
      : undefined);
  if (ownedPcInstallerStore) pcInstallerManager?.recoverAfterRestart();
  ownedDeviceResourceStore = dependencies.deviceResourceRegistry || dependencies.deviceResourceStore
    ? undefined
    : new SqliteDeviceResourceRegistryStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-resources.sqlite"),
    });
  const deviceResourceStore = dependencies.deviceResourceStore ?? ownedDeviceResourceStore;
  ownedDeviceResourcePublisherKeyStore = dependencies.deviceResourcePublisherKeyManager || dependencies.deviceResourcePublisherKeyStore
    ? undefined
    : new SqliteDeviceResourcePublisherKeyStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-resource-publisher-keys.sqlite"),
    });
  const deviceResourcePublisherKeyStore = dependencies.deviceResourcePublisherKeyStore ?? ownedDeviceResourcePublisherKeyStore;
  const deviceResourcePublisherKeyManager = dependencies.deviceResourcePublisherKeyManager
    ?? new DeviceResourcePublisherKeyManager({ store: deviceResourcePublisherKeyStore });
  const deviceResourceRegistry = dependencies.deviceResourceRegistry
    ?? new DeviceResourceRegistry({
      store: deviceResourceStore,
      verifySignature: manifest => deviceResourcePublisherKeyManager.verifyManifest(manifest),
    });
  ownedDeviceResourceDeliveryStore = dependencies.deviceResourceDeliveryManager || dependencies.deviceResourceDeliveryStore
    ? undefined
    : new SqliteDeviceResourceDeliveryStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-resource-deliveries.sqlite"),
      catalogDatabase: ownedDeviceResourceStore?.database,
    });
  const deviceResourceDeliveryStore = dependencies.deviceResourceDeliveryStore ?? ownedDeviceResourceDeliveryStore;
  ownedDeviceResourceArtifactTransferStore = dependencies.deviceResourceArtifactTransferManager || dependencies.deviceResourceArtifactTransferStore
    ? undefined
    : new SqliteDeviceResourceArtifactTransferStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-resource-artifact-transfers.sqlite"),
    });
  const deviceResourceArtifactTransferStore = dependencies.deviceResourceArtifactTransferStore ?? ownedDeviceResourceArtifactTransferStore;
  const deviceResourceArtifactTransferManager = dependencies.deviceResourceArtifactTransferManager
    ?? new DeviceResourceArtifactTransferManager({ store: deviceResourceArtifactTransferStore });
  const deviceResourceDeliveryManager = dependencies.deviceResourceDeliveryManager
    ?? new DeviceResourceDeliveryManager({
      registry: deviceResourceRegistry,
      store: deviceResourceDeliveryStore,
      artifactTransferManager: deviceResourceArtifactTransferManager,
    });
  const remoteResourceDelivery = new RemoteResourceDeliveryCoordinator({
    deliveries: deviceResourceDeliveryManager,
    transfers: deviceResourceArtifactTransferManager,
  });
  ownedDeviceLifecycleStore = dependencies.deviceLifecycleManager || dependencies.deviceLifecycleStore
    ? undefined
    : new SqliteDeviceLifecycleStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-lifecycle.sqlite"),
    });
  const deviceLifecycleStore = dependencies.deviceLifecycleStore ?? ownedDeviceLifecycleStore;
  const deviceLifecycleManager = dependencies.deviceLifecycleManager
    ?? new DeviceLifecycleManager({ store: deviceLifecycleStore });
  const fleetConfig = process.env.LING_STACK_DEVICE_FLEET_PEERS_CONFIG;
  const deviceFleetPeers = fleetConfig
    ? createDeviceFleetPeers(fleetConfig, resolvedConfig.authToken, deviceLifecycleManager) : undefined;
  ownedDeviceCredentialDeliveryStore = dependencies.deviceCredentialDeliveryManager || dependencies.deviceCredentialDeliveryStore
    ? undefined
    : new SqliteDeviceCredentialDeliveryStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-credential-delivery.sqlite"),
    });
  const deviceCredentialDeliveryStore = dependencies.deviceCredentialDeliveryStore ?? ownedDeviceCredentialDeliveryStore;
  const deviceCredentialDeliveryManager = dependencies.deviceCredentialDeliveryManager
    ?? new DeviceCredentialDeliveryManager({
      lifecycle: deviceLifecycleManager,
      secretBroker: deviceSecretBroker,
      store: deviceCredentialDeliveryStore,
    });
  ownedDeviceRuntimeUpgradeStore = dependencies.deviceRuntimeUpgradeManager || dependencies.deviceRuntimeUpgradeStore
    ? undefined
    : new SqliteDeviceRuntimeUpgradeStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-runtime-upgrades.sqlite"),
      lifecycleDatabase: ownedDeviceLifecycleStore?.database,
    });
  const deviceRuntimeUpgradeStore = dependencies.deviceRuntimeUpgradeStore ?? ownedDeviceRuntimeUpgradeStore;
  const deviceRuntimeUpgradeManager = dependencies.deviceRuntimeUpgradeManager
    ?? new DeviceRuntimeUpgradeManager({ lifecycle: deviceLifecycleManager, store: deviceRuntimeUpgradeStore,
      resourceDelivery: { read: id => deviceResourceDeliveryManager.readActive(id) } });
  ownedDeviceContextStore = dependencies.deviceContextManager || dependencies.deviceContextStore
    ? undefined
    : new SqliteDeviceContextStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-context.sqlite"),
    });
  const deviceContextStore = dependencies.deviceContextStore ?? ownedDeviceContextStore;
  const deviceContextManager = dependencies.deviceContextManager
    ?? new DeviceContextManager({ store: deviceContextStore });
  ownedDeviceSafetyStore = dependencies.deviceSafetyManager || dependencies.deviceSafetyStore
    ? undefined
    : new SqliteDeviceSafetyStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-safety.sqlite"),
    });
  const deviceSafetyStore = dependencies.deviceSafetyStore ?? ownedDeviceSafetyStore;
  const deviceSafetyManager = dependencies.deviceSafetyManager
    ?? new DeviceSafetyManager({ store: deviceSafetyStore, secretBroker: deviceSecretBroker });
  ownedDeviceRecoveryStore = dependencies.deviceRecoveryRuntime || dependencies.deviceRecoveryStore
    ? undefined
    : new SqliteDeviceRecoveryStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-recovery.sqlite"),
    });
  const deviceRecoveryStore = dependencies.deviceRecoveryStore ?? ownedDeviceRecoveryStore;
  const deviceRecoveryRuntime = dependencies.deviceRecoveryRuntime
    ?? new DeviceRecoveryRuntime({
      store: deviceRecoveryStore,
      resolveAttempt(attemptId) {
        if (!deviceCapabilityBroker) {
          throw new DeviceRecoveryRuntimeError("conflict", "the device task owner is unavailable for recovery");
        }
        return deviceCapabilityBroker.recoverySource(attemptId);
      },
    });
  deviceRecoveryRuntime.recoverAfterRestart();
  ownedDeveloperDeviceSessionStore = dependencies.developerDeviceSessionManager || dependencies.developerDeviceSessionStore
    ? undefined
    : new SqliteDeveloperDeviceSessionStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "developer-device-sessions.sqlite"),
    });
  const developerDeviceSessionStore = dependencies.developerDeviceSessionStore ?? ownedDeveloperDeviceSessionStore;
  const developerDeviceSessionManager = dependencies.developerDeviceSessionManager
    ?? new DeveloperDeviceSessionManager({ persistence: developerDeviceSessionStore, executorLease: dependencies.developerExecutorLease });
  if (developerDeviceSessionStore) developerDeviceSessionManager.recoverAfterRestart(new Date().toISOString());
  ownedModbusTcpTargetCatalog = dependencies.modbusTcpRuntime || dependencies.modbusTcpTargetCatalog
    ? undefined
    : new SqliteModbusTcpTargetCatalog({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "modbus-tcp-targets.sqlite"),
    });
  const modbusTcpTargetCatalog = dependencies.modbusTcpTargetCatalog ?? ownedModbusTcpTargetCatalog;
  ownedModbusTcpCaptureStore = dependencies.modbusTcpRuntime || dependencies.modbusTcpCaptureStore
    ? undefined
    : new SqliteModbusTcpCaptureStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "modbus-tcp-captures.sqlite"),
    });
  const modbusTcpCaptureStore = dependencies.modbusTcpCaptureStore ?? ownedModbusTcpCaptureStore;
  const modbusTcpRuntime = dependencies.modbusTcpRuntime ?? new ModbusTcpRuntime({ targetCatalog: modbusTcpTargetCatalog, captureStore: modbusTcpCaptureStore });
  let registerReadGraphs: RegisterReadGraphs | undefined;
  const localPcTasks = deviceCapabilityBroker ? LocalPcTasks.fromEnvironment(deviceCapabilityBroker) : undefined;
  const linuxSshConfig = process.env.LING_STACK_LINUX_SSH_CONFIG;
  const linuxSshTasks = linuxSshConfig && deviceCapabilityBroker
    ? new LinuxSshTasks(linuxSshConfig, deviceCapabilityBroker, dependencies.linuxSshCommandRunner) : undefined;
  const homeAssistantConfig = process.env.LING_STACK_HOME_ASSISTANT_CONFIG;
  const homeAssistantTasks = homeAssistantConfig && deviceCapabilityBroker ? new HomeAssistantTasks(homeAssistantConfig, deviceCapabilityBroker, deviceSecretBroker) : undefined;
  const modbusRegisterReadTasks: ModbusRegisterReadTasks | undefined = modbusTcpTargetCatalog && deviceCapabilityBroker && !dependencies.modbusTcpRuntime
    ? new ModbusRegisterReadTasks(deviceCapabilityBroker, modbusTcpTargetCatalog, () => remoteAccess.registerReadPeer(), request => {
      if (request.taskId.startsWith("modbus-read:graph.") && !registerReadGraphs) throw new Error("Register graph host is unavailable");
      registerReadGraphs?.authorizeChild(request);
    }) : undefined;
  const webRtcPath = process.env.LING_STACK_PAIRED_WEBRTC_CONFIG;
  const remoteAccess: RemoteAccessController = new RemoteAccessController({
    pairedWebRtcProfile: config.remoteAccess?.pairedWebRtcProfile ?? (webRtcPath ? readPairedWebRtcProfile(webRtcPath) : undefined),
    store: storeRegistry.getStore(resolvedConfig.defaultWorkspaceCwd),
    stateDir: dependencies.remoteAccessStateDir ?? defaultStoragePaths.user.stateDir,
    listenerPort: resolvedConfig.remoteAccess.listenerPort,
    workspaceDisplayName: defaultStoragePaths.workspace.identity.displayName,
    managementCapability: remoteAccessManagementCapability,
    managementAllowedOrigins: resolvedConfig.remoteAccess.managementAllowedOrigins,
    dispatcher: remoteReplyDispatcher,
    deviceTasks: deviceTaskFacade,
    registerReads: modbusRegisterReadTasks,
    ...(deviceCredentialDeliveryRuntime ? {
      deviceCredentialDelivery: {
        manager: deviceCredentialDeliveryManager,
        runtime: deviceCredentialDeliveryRuntime,
      },
    } : {}),
    resourceDelivery: remoteResourceDelivery,
    contextHandoff: {
      export: (planId, input) => deviceContextManager.exportRuntimeHandoff({ ...input, planId }),
      import: (handoff, runtimeId, now) => deviceContextManager.importRuntimeHandoff(handoff, runtimeId, now),
    },
  });
  ownedHardwareProtocolUdpTargetCatalog = dependencies.hardwareProtocolUdpRuntime || dependencies.hardwareProtocolUdpTargetCatalog
    ? undefined
    : new SqliteHardwareProtocolUdpTargetCatalog({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "hardware-protocol-udp-targets.sqlite"),
    });
  const hardwareProtocolUdpTargetCatalog = dependencies.hardwareProtocolUdpTargetCatalog ?? ownedHardwareProtocolUdpTargetCatalog;
  ownedHardwareProtocolCaptureStore = dependencies.hardwareProtocolUdpRuntime || dependencies.hardwareProtocolCaptureStore
    ? undefined
    : new SqliteHardwareProtocolCaptureStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "hardware-protocol-captures.sqlite"),
    });
  const hardwareProtocolCaptureStore = dependencies.hardwareProtocolCaptureStore ?? ownedHardwareProtocolCaptureStore;
  const hardwareProtocolUdpRuntime = dependencies.hardwareProtocolUdpRuntime
    ?? new HardwareProtocolUdpRuntime({ targetCatalog: hardwareProtocolUdpTargetCatalog, captureStore: hardwareProtocolCaptureStore });
  const deviceEventSourceConfigPath = process.env.LING_STACK_DEVICE_EVENT_SOURCE_CONFIG;
  const deviceEventSourceRuntime: DaemonDeviceEventSourceRuntimeV1 | undefined = dependencies.deviceEventSourceRuntime
    ?? (deviceEventSourceConfigPath
      ? createDaemonDeviceEventSourceRuntime(
        deviceEventSourceConfigPath,
        join(defaultStoragePaths.user.stateDir, "device-support", "device-events.sqlite"),
      )
      : undefined);
  ownedDeviceFabricStore = dependencies.deviceFabricProjection || dependencies.deviceFabricStore
    ? undefined
    : new SqliteDeviceFabricStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "device-fabric.sqlite"),
    });
  const deviceFabricStore = dependencies.deviceFabricStore ?? ownedDeviceFabricStore;
  if (modbusRegisterReadTasks && deviceCapabilityBroker && deviceFabricStore) {
    registerReadGraphs = new RegisterReadGraphs(deviceContextManager, deviceFabricStore,
      deviceLifecycleManager.store, deviceCapabilityBroker, modbusRegisterReadTasks);
  }
  const deviceFabricProjection = dependencies.deviceFabricProjection
    ?? new DeviceFabricRemoteProjection({ store: deviceFabricStore! });
  const deviceFabricIngestAuthorizer = dependencies.deviceFabricIngestAuthorizer
    ?? (process.env.LING_STACK_DEVICE_FABRIC_INGEST_TOKEN ? (sourceRuntimeId: string, ownerScope: string, authorization: string | undefined) =>
      authorization === "Bearer " + process.env.LING_STACK_DEVICE_FABRIC_INGEST_TOKEN
      && sourceRuntimeId.length <= 256 && ownerScope.length <= 512 : undefined);
  ownedEdgeRuntimeStore = dependencies.edgeRuntimeManager || dependencies.edgeRuntimeStore
    ? undefined
    : new SqliteEdgeRuntimeStore({
      databasePath: join(defaultStoragePaths.user.stateDir, "device-support", "edge-runtimes.sqlite"),
    });
  const edgeRuntimeStore = dependencies.edgeRuntimeStore ?? ownedEdgeRuntimeStore;
  const edgeRuntimeManager = dependencies.edgeRuntimeManager
    ?? new EdgeRuntimeManager({
      store: edgeRuntimeStore,
      requireCryptographicProof: dependencies.requireCryptographicEdgeProof
        ?? process.env.LING_STACK_EDGE_RUNTIME_REQUIRE_CRYPTO === "1",
    });
  edgeRuntimeManager.recoverAfterRestart();
  const edgeRuntimeProjection = new EdgeRuntimeRemoteProjection(edgeRuntimeManager);
  const edgeReceiptPath = process.env.LING_STACK_EDGE_GRAPH_RECEIPTS;
  const deviceTaskGraphReceiptReplication = dependencies.deviceTaskGraphReceiptReplication
    ?? (edgeReceiptPath && edgeRuntimeStore
      ? createEdgeGraphReceiptRegistry(edgeReceiptPath, edgeRuntimeManager, edgeRuntimeStore.database,
        process.env.LING_STACK_EDGE_GRAPH_RECEIPT_TOKEN_FILE, resolvedConfig.authToken) : undefined);
  const localEdgeProfile = config.localEdgeProfile ?? (process.env.LING_STACK_LOCAL_EDGE_PROFILE
    ? JSON.parse(process.env.LING_STACK_LOCAL_EDGE_PROFILE) as unknown : undefined);
  const localEdgeProfileChannel = localEdgeProfile !== undefined && !dependencies.deviceResourceChannelExecutors
    && ownedDeviceResourceDeliveryStore ? createLocalEdgeProfileChannel(localEdgeProfile,
      join(defaultStoragePaths.user.stateDir, "device-support", "device-resource-deliveries.sqlite"),
      edgeRuntimeManager, deviceResourceRegistry, deviceResourceDeliveryManager, deviceLifecycleManager) : undefined;
  const localEdgeNativePackageConfig = process.env.LING_STACK_EDGE_NATIVE_PACKAGE_CONFIG
    ? JSON.parse(process.env.LING_STACK_EDGE_NATIVE_PACKAGE_CONFIG) as unknown : undefined;
  const localEdgeNativePackageChannel = localEdgeNativePackageConfig !== undefined && !dependencies.deviceResourceChannelExecutors
    ? createLocalEdgeNativePackageChannel(localEdgeNativePackageConfig, deviceResourceDeliveryManager, deviceLifecycleManager) : undefined;
  const localPcResourceChannelConfig = process.env.LING_STACK_LOCAL_PC_RESOURCE_CHANNEL_CONFIG
    ? JSON.parse(process.env.LING_STACK_LOCAL_PC_RESOURCE_CHANNEL_CONFIG) as unknown : undefined;
  const localPcResourceChannel = localPcResourceChannelConfig !== undefined && !dependencies.deviceResourceChannelExecutors
    ? createLocalPcResourceChannel(localPcResourceChannelConfig, deviceResourceDeliveryManager, deviceLifecycleManager) : undefined;
  const localResourceChannels = [localEdgeProfileChannel, localEdgeNativePackageChannel, localPcResourceChannel]
    .filter(channel => channel !== undefined);
  const deviceResourceChannelExecutors: DaemonContext["deviceResourceChannelExecutors"] = dependencies.deviceResourceChannelExecutors
    ?? (localResourceChannels.length === 0 ? undefined : {
      get: (runtimeId, runtimeKind, resourceKind) =>
        localResourceChannels.map(channel => channel.get(runtimeId, runtimeKind, resourceKind)).find(channel => channel !== undefined),
    });
  const workspaceFileCapabilities = new WorkspaceFileCapabilityRegistry();
  // Terminal-QA human authority is independent of CU gate, live Run or lease.
  // Construction neither enrolls an ordinary task nor authenticates any sample.
  const humanEvaluations = new HumanEvaluationService({
    authority: new HumanEvaluationDesktopAuthority({ workspaceCwd: resolvedConfig.defaultWorkspaceCwd }),
    getStore: () => storeRegistry.getStore(resolvedConfig.defaultWorkspaceCwd),
    events: controlPlaneEvents,
  });
  learningReviewCoordinator = new LearningReviewCoordinator({
    runtimeSupervisor, secretResolver, controlPlaneEvents,
    ...(resolvedConfig.appServerRecoveryDirectory ? {
      dispatchAllowed: store => {
        try { return appServerRecoveryFor(resolvedConfig, store)?.blocksDispatch() !== true; }
        catch { return false; }
      },
    } : {}),
  });
  for (const store of approvalRecoveryStores) learningReviewCoordinator.registerStore(store);
  const localRuntimeUpgradeRegistries = [localEdgeProfileChannel?.upgrades, localEdgeNativePackageChannel?.upgrades, localPcResourceChannel?.upgrades]
    .filter((value): value is NonNullable<typeof value> => value !== undefined);
  const localDeviceRuntimeUpgradeExecutors: DaemonContext["deviceRuntimeUpgradeExecutors"] = localRuntimeUpgradeRegistries.length === 0
    ? undefined
    : { get: (runtimeId, runtimeKind, resourceKind) => localRuntimeUpgradeRegistries
      .map(registry => registry.get(runtimeId, runtimeKind, resourceKind)).find(value => value !== undefined) };
  assertDeviceBearerCredentialUniqueness([
    ["daemon management", resolvedConfig.authToken ? [privateCredentialFingerprint(resolvedConfig.authToken)] : []],
    ["Fabric ingest", process.env.LING_STACK_DEVICE_FABRIC_INGEST_TOKEN
      ? [privateCredentialFingerprint(process.env.LING_STACK_DEVICE_FABRIC_INGEST_TOKEN)] : []],
    ["fleet peers", deviceFleetPeers?.credentialFingerprints?.() ?? []],
    ["event peer delivery", deviceEventPeerDeliveries?.credentialFingerprints?.() ?? []],
    ["event peer ingress", deviceEventPeerIngresses?.credentialFingerprints?.() ?? []],
    ["credential delivery", deviceCredentialDeliveryRuntime?.credentialFingerprints?.() ?? []],
    ["Edge receipt inbox", deviceTaskGraphReceiptReplication?.credentialFingerprints?.() ?? []],
  ]);
  const context: DaemonContext = {
    learningReviewCoordinator,
    config: resolvedConfig,
    runnerRegistry,
    extensionRegistry,
    storeRegistry,
    activeRuns,
    approvalResumeCoordinator,
    userInputDeliveryWorker,
    activeDirectReplies,
    channelReplyDispatchCoordinator,
    channelTurnDispatchWorker,
    runtimeSupervisor,
    secretResolver,
    externalSecretStore,
    mcpBroker,
    externalWorkFetch,
    webFetch,
    webResolveHostAddresses,
    imageVisionSummarizer,
    backgroundSchedulers,
    automationSchedulers,
    automationEvents,
    nativeWorkIntake,
    taskSupervisor,
    controlPlaneEvents,
    notificationHub,
    imDestinations,
    providerStartupRefresh,
    providerImportPreflight,
    providerModelCatalog,
    startupState,
    startupOptionalWarmups,
    computerUsePreviews,
    cuaDriverDesktopBridgeAuthority,
    lockedComputerControl,
    cuaDriverActivationService,
    cuaDriverActivationCoordinator,
    computerUseStop: dependencies.computerUseStop,
    desktopBridgeToken,
    computerUseRouteToken:
      dependencies.computerUseRouteToken
      ?? process.env.LING_COMPUTER_USE_ROUTE_TOKEN
      ?? dependencies.desktopBridgeToken
      ?? process.env.LING_DESKTOP_BRIDGE_TOKEN,
    computerUseTargetOwnershipTimeoutMs: dependencies.computerUseTargetOwnershipTimeoutMs,
    remoteAccess,
    engineManagement,
    nativeRunDispatcher,
    chromeBrowserSessions,
    desktopBrowser,
    desktopBrowserPlugin,
    chromeBrowserPlugin,
    officeDriverController,
    officeDocumentsPlugin,
    workspaceFileCapabilities,
    hostCapabilityBridge,
    developerSessionHostBridge,
    humanEvaluations,
    companionReplyService,
    companionSchedulers: companionSchedulers!,
    startCodeAssessmentRun,
    modbusTcpRuntime,
    localPcTasks,
    linuxSshTasks,
    homeAssistantTasks,
    modbusRegisterReadTasks,
    hardwareProtocolUdpRuntime,
    mqttDeviceCommandRuntime,
    deviceEventSourceRuntime,
    deviceFabricProjection,
    deviceFabricIngestAuthorizer,
    registerReadGraphs,
    edgeRuntimeManager,
    edgeRuntimeProjection,
    deviceTaskFacade,
    deviceCapabilityBroker,
    deviceTaskDispatchWorker,
    deviceResourceRegistry,
    deviceResourcePublisherKeyManager,
    deviceResourceDeliveryManager,
    deviceResourceArtifactTransferManager,
    deviceResourceChannelExecutors,
    deviceLifecycleManager,
    deviceFleetPeers,
    deviceCredentialDeliveryManager,
    deviceCredentialDeliveryRuntime,
    deviceRuntimeUpgradeManager,
    deviceRuntimeUpgradeExecutors: dependencies.deviceRuntimeUpgradeExecutors ?? localDeviceRuntimeUpgradeExecutors,
    deviceContextManager,
    deviceContextRunner: new DeviceContextRunner(deviceContextManager),
    deviceSafetyManager,
    deviceRecoveryRuntime,
    deviceRecoveryExecutors: dependencies.deviceRecoveryExecutors
      ?? (deviceCapabilityBroker && !dependencies.deviceRecoveryRuntime
        ? createReadbackRecoveryRegistry(deviceCapabilityBroker, deviceRecoveryRuntime)
        : undefined),
    developerDeviceSessionManager,
    developerSessionNativeExecutors: dependencies.developerSessionNativeExecutors
      ?? createDeveloperSessionNativeExecutors(dependencies.developerSessionNativeTools
        ?? (process.env.LING_STACK_DEVELOPER_SESSION_HOST_BRIDGE === "1"
          ? createDesktopDeveloperSessionNativeTools({ workspaceRoot: resolvedConfig.defaultWorkspaceCwd, bridge: developerSessionHostBridge })
          : undefined)),
    deviceEventPeerDeliveries,
    deviceEventPeerIngresses,
    pcInstallerManager,
    pcInstallerStore,
    pcInstallerExecutors: dependencies.pcInstallerExecutors,
    deviceTaskGraphReceiptReplication,
  };
  const server = createServer((request, response) => {
    if (harnessShuttingDown || activeRuns.isShuttingDown()) {
      writeJson(response, 503, { error: "runtime_shutting_down", message: "Runtime is shutting down." });
      return;
    }
    const completion = Promise.resolve().then(async () => {
      try {
        await routeRequest(request, response, context);
      } catch (error) {
        if (!response.headersSent) {
          writeJson(response, 500, {
            error: "internal_error",
            message: error instanceof Error ? error.message : String(error),
          });
        } else {
          response.end();
        }
      }
    });
    // Closing a socket does not cancel its async route handler.
    activeRuns.trackCompletion(completion);
  });
  const rpcWebSocketServer = attachRpcWebSocketServer(server, context);
  const appServerWss = resolvedConfig.appServerWss ? createAppServerWssListener(resolvedConfig.appServerWss, context) : undefined;
  const chromeBrowserWebSocketServer = attachChromeBrowserWebSocketServer({
    server,
    controller: chromeBrowserSessions,
    host: resolvedConfig.host,
    port: resolvedConfig.port,
    workspaceCwd: resolvedConfig.defaultWorkspaceCwd,
  });
  const chromeBrowserNativeBroker = (!packagedDesktop || chromeBrowserHostPath)
    && (dependencies.chromeBrowserNativeMessagingEnabled ?? process.env.NODE_TEST_CONTEXT === undefined)
    ? createChromeBrowserNativeBroker({
        controller: chromeBrowserSessions,
        workspaceCwd: resolvedConfig.defaultWorkspaceCwd,
        hostPath: chromeBrowserHostPath,
        ...(dependencies.chromeBrowserRuntimeDescriptorPath ?? process.env.LING_BROWSER_HOST_RUNTIME_DESCRIPTOR
          ? { descriptorPath: dependencies.chromeBrowserRuntimeDescriptorPath ?? process.env.LING_BROWSER_HOST_RUNTIME_DESCRIPTOR }
          : {}),
      })
    : undefined;

  let networkShutdown: Promise<void> | undefined;
  let appServerWssShutdown: Promise<void> | undefined;
  let remoteAccessShutdown: Promise<void> | undefined;
  let providerImportShutdown: Promise<void> | undefined;
  const runShutdown = createRunShutdownCoordinator({ activeRuns, delegations: delegationRuntimeRegistry,
    mediaExecutions: storeRegistry.mediaLocalExecutions });
  const harnessLifecycle = new HarnessLifecycleCoordinator({
    stopExternalAdmission: () => {
      harnessShuttingDown = true;
      rpcWebSocketServer.beginShutdown();
      appServerWssShutdown = appServerWss?.beginShutdown();
      learningReviewCoordinator?.beginShutdown();
      for (const service of memorySemanticServices.values()) service.beginShutdown();
      humanEvaluations.close();
      if (approvalRecoveryTimer) clearInterval(approvalRecoveryTimer);
      approvalRecoveryTimer = undefined;
      if (harnessProjectionTimer) clearInterval(harnessProjectionTimer);
      harnessProjectionTimer = undefined;
      harnessProjectionReconciler.beginShutdown();
      harnessArtifactRetention.beginShutdown();
      providerStartupRefresh.beginShutdown();
      channelTurnDispatchReady = false;
      networkShutdown = new Promise<void>((resolve, reject) => {
        if (!server.listening) { resolve(); return; }
        server.close(error => error ? reject(error) : resolve());
      });
      remoteAccessShutdown = remoteAccess.stop();
      void networkShutdown.catch(() => undefined);
      void remoteAccessShutdown.catch(() => undefined);
    },
    closeResources: async () => {
      closeDocumentProcessingRuntimes();
      await engineManagement.close();
      deviceTaskDispatchWorker?.stop();
      modbusTcpRuntime.close();
      mqttDeviceCommandRuntime?.close();
      deviceEventSourceRuntime?.close();
      ownedModbusTcpTargetCatalog?.close();
      ownedModbusTcpCaptureStore?.close();
      hardwareProtocolUdpRuntime.close();
      ownedHardwareProtocolUdpTargetCatalog?.close();
      ownedHardwareProtocolCaptureStore?.close();
      ownedDeviceFabricStore?.close();
      ownedEdgeRuntimeStore?.close();
      ownedDeviceSupportStore?.close();
      ownedDeviceResourceStore?.database.close();
      ownedDeviceResourcePublisherKeyStore?.close();
      ownedDeviceResourceDeliveryStore?.close();
      ownedDeviceResourceArtifactTransferStore?.close();
      ownedDeviceLifecycleStore?.close();
      ownedDeviceCredentialDeliveryStore?.close();
      ownedDeviceRuntimeUpgradeStore?.close();
      ownedDeviceContextStore?.database.close();
      ownedDeviceSafetyStore?.close();
      ownedDeviceRecoveryStore?.close();
      ownedDeveloperDeviceSessionStore?.close();
      ownedPcInstallerStore?.close();
      remoteAccess.close();
      runtimeSupervisor.releaseAll();
      storeRegistry.closeAll();
      closeHostRunCapacity();
      harnessProjectionStores.clear();
    },
  });
  harnessLifecycle.register({
    domain: "continuation", enabled: true,
    stopAdmission: () => {
      daemonRunnerRecoveryCoordinator.beginShutdown();
      runtimeRunQueueCoordinator?.beginShutdown();
      userInputDeliveryWorker.beginShutdown();
      approvalAutoReviewRecoveryCoordinator?.beginShutdown();
      channelTurnDispatchWorker.beginShutdown();
      backgroundSchedulers.stopAdmission();
      automationSchedulers.stopAll();
      automationEvents.stopAll();
      taskSupervisor.stopAll();
      companionSchedulers?.stopAll();
      worktreeMaintenance.stopAll();
    },
    abortOwned: () => {
      approvalAutoReviewRecoveryCoordinator?.abortOwned();
      harnessProjectionReconciler.abortOwned();
      harnessArtifactRetention.abortOwned();
    },
    settle: () => settleHarnessLifetimes([
      channelTurnDispatchWorker.close(), userInputDeliveryWorker.close(),
      daemonRunnerRecoveryCoordinator.waitForIdle(),
      runtimeRunQueueCoordinator?.waitForIdle() ?? Promise.resolve(),
      approvalAutoReviewRecoveryCoordinator?.waitForIdle() ?? Promise.resolve(),
      automationSchedulers.waitForIdle(), backgroundSchedulers.waitForIdle(),
      automationEvents.waitForIdle(), taskSupervisor.waitForIdle(),
      companionSchedulers?.waitForIdle() ?? Promise.resolve(),
      worktreeMaintenance.waitForIdle(),
      providerStartupRefresh.waitForIdle(), harnessProjectionReconciler.waitForIdle(),
      providerModelCatalog.close(),
      harnessArtifactRetention.waitForIdle(),
      learningReviewCoordinator?.drain() ?? Promise.resolve(),
      Promise.all([...memorySemanticServices.values()].map(service => service.drain())),
      runShutdown.shutdown("daemon_restart").then(() => networkShutdown),
      appServerWssShutdown ?? Promise.resolve(),
      remoteAccessShutdown ?? Promise.resolve(),
    ]),
  });
  harnessLifecycle.register({
    domain: "tool_execution", enabled: true,
    stopAdmission: () => {
      activeRuns.stopAdmission();
      storeRegistry.mediaLocalExecutions.stopAdmission();
      cuaDriverActivationCoordinator.beginShutdown();
    },
    abortOwned: async () => {
      activeDirectReplies.cancelAll();
      for (const binding of deviceAdapterBindings) binding.adapter.close();
      channelReplyDispatchCoordinator.close();
      providerImportShutdown = providerImportPreflight.shutdown();
      void providerImportShutdown.catch(() => undefined);
      try {
        await runShutdown.shutdown("daemon_restart");
      } catch (error) {
        const failures = [error];
        for (const close of [() => controlPlaneEvents.closeAll(), () => rpcWebSocketServer.close(), () => appServerWss?.close(),
          () => server.closeAllConnections()]) {
          try { close(); } catch (closeError) { failures.push(closeError); }
        }
        if (failures.length === 1) throw error;
        throw new AggregateError(failures, "runtime_shutdown_and_observer_close_failed");
      }
      await shutdownAfterNativeBroker(async () => { await chromeBrowserNativeBroker?.close(); }, async () => {
        controlPlaneEvents.closeAll();
        computerUsePreviews.closeAll();
        hostCapabilityBridge.close();
        developerSessionHostBridge.close();
        cuaDriverDesktopBridgeAuthority.clear();
        lockedComputerControl?.close();
        chromeBrowserSessions.close();
        officeDriverController.close();
        desktopBrowser.close();
        chromeBrowserWebSocketServer.close();
        rpcWebSocketServer.close();
        appServerWss?.close();
        server.closeAllConnections();
      });
    },
    settle: async () => {
      // Physical CUA pool disposal is authorized only after the original Host
      // drain has completed. Running both promises in Promise.all allowed a
      // failed drain to close the pool anyway, which violated the retained
      // store contract and made shutdown failures look nondeterministic.
      let hostDrainError: unknown;
      try {
        await runShutdown.shutdown("daemon_restart");
      } catch (error) {
        hostDrainError = error;
      }
      await settleHarnessLifetimes([
        providerImportShutdown ?? Promise.resolve(),
        storeRegistry.mediaLocalExecutions.waitForIdle(),
      ]);
      if (hostDrainError !== undefined) throw hostDrainError;
      await cuaDriverActivationCoordinator.shutdown();
    },
  });
  harnessLifecycle.register({
    domain: "evaluation", enabled: resolvedConfig.harness.evaluations.mode !== "off" || dependencies.runEvaluationQaTaskWorker !== undefined,
    stopAdmission: () => { runEvaluationTaskWorkers.stopAdmission(); runEvaluationScheduler?.beginShutdown(); },
    abortOwned: () => { runEvaluationTaskWorkers.abortOwned(); runEvaluationScheduler?.abortOwned(); },
    settle: () => settleHarnessLifetimes([runEvaluationTaskWorkers.waitForIdle(), runEvaluationScheduler?.waitForIdle() ?? Promise.resolve()]),
  });
  harnessLifecycle.register({
    domain: "delegation", enabled: delegationRuntimeRegistry.isEnabled(),
    stopAdmission: () => delegationRuntimeRegistry!.stopAdmission(),
    abortOwned: () => delegationRuntimeRegistry!.abortOwned(),
    settle: () => delegationRuntimeRegistry!.settle(),
  });

  const daemon: DaemonServer = {
    server,
    ...(appServerWss ? { appServerWss: appServerWss.server } : {}),
    config: resolvedConfig,
    extensionRegistry,
    startupState,
    computerUsePreviews,
    remoteAccessManagement: {
      acceptPairedWebRtcSession: options => remoteAccess.acceptPairedWebRtcSession(options),
      capability: remoteAccessManagementCapability,
      csrfToken: remoteAccess.csrfToken,
    },
    engineManagement: engineManagement.credentials,
    start: async () => {
      cuaDriverActivationCoordinator.resetForDaemonStart();
      await providerModelCatalog.initialize();
      if (!isLoopbackHost(resolvedConfig.host) && !resolvedConfig.authToken) {
        throw new Error(
          "daemon_bind_refused: non-loopback binds require an auth token (set LING_STACK_AUTH_TOKEN or config.authToken).",
        );
      }
      if (mqttDeviceCommandRuntime && deviceCapabilityBroker && !mqttDeviceCommandRegistered) {
        await mqttDeviceCommandRuntime.registerWithBroker(deviceCapabilityBroker);
        mqttDeviceCommandRegistered = true;
        shouldStartDeviceTaskDispatch = true;
      }
      await deviceEventSourceRuntime?.start();
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(resolvedConfig.port, resolvedConfig.host, () => {
          server.off("error", reject);
          resolve();
        });
      });
      await initializeDaemonWithCleanup(async () => {
        providerModelCatalog.start();
        const defaultStore = storeRegistry.getStore(resolvedConfig.defaultWorkspaceCwd);
        runtimeSupervisor.getRuntime(resolvedConfig.defaultWorkspaceCwd, defaultStore);
        workspaceCustodyReady = true;
        for (const [store, cwd] of [...pendingOwnedStores]) initializeOwnedStore(cwd, store);
        chromeBrowserPlugin.sync(resolvedConfig.defaultWorkspaceCwd);
        desktopBrowserPlugin.sync(resolvedConfig.defaultWorkspaceCwd);
        officeDocumentsPlugin.sync(resolvedConfig.defaultWorkspaceCwd);
        await chromeBrowserNativeBroker?.start().catch(() => {
          chromeBrowserSessions.observeNativeState({
            cwd: resolvedConfig.defaultWorkspaceCwd,
            hostState: "missing",
          });
        });
        await warmDefaultWorkspaceStartup({
          cwd: resolvedConfig.defaultWorkspaceCwd,
          startupState,
          storeRegistry,
          runnerRegistry,
          secretResolver,
        });
        await approvalAutoReviewRecoveryCoordinator.recoverStore(
          storeRegistry.getStore(resolvedConfig.defaultWorkspaceCwd),
        );
        runEvaluationScheduler.registerStore(storeRegistry.getStore(resolvedConfig.defaultWorkspaceCwd));
        daemonRunnerRecoveryCoordinator.registerStore(storeRegistry.getStore(resolvedConfig.defaultWorkspaceCwd));
        daemonRunnerRecoveryCoordinator.start();
        runtimeRunQueueCoordinator?.start();
        userInputDeliveryWorker.start();
        // Ephemeral control-plane servers are used by tests and embedded fixtures.
        // They must never claim the installation-global Remote Gateway listener.
        if (resolvedConfig.port !== 0) {
          await remoteAccess.startIfEnabled();
        }
        await appServerWss?.start();
        await discoverDeviceAdapterBindings();
        deviceTaskDispatchWorker?.start(shouldStartDeviceTaskDispatch);
        startupOptionalWarmups.start(resolvedConfig.defaultWorkspaceCwd, storeRegistry.getStore(resolvedConfig.defaultWorkspaceCwd));
        companionSchedulers?.start(resolvedConfig.defaultWorkspaceCwd);
        taskSupervisor.start(resolvedConfig.defaultWorkspaceCwd);
        channelTurnDispatchReady = true;
        channelTurnDispatchWorker.start(storeRegistry.getStore(resolvedConfig.defaultWorkspaceCwd));
        const mediaRecoveryHooks: Parameters<typeof resumePendingMediaJobExecutions>[0]["hooks"] = {
          startRuntimeWorkUnit: (input) => startRuntimeWorkUnit({ ...input, runtimeSupervisor }),
          recoverRuntimeWorkUnit: (input) => retryRuntimeWorkUnit({ ...input, runtimeSupervisor }),
          transitionRuntimeWorkUnitTerminal: (input) => {
            transitionWorkUnitTerminal(input.store, {
              workUnitId: input.workUnitId,
              attemptId: input.attemptId,
              event: input.event,
              attemptStatus: input.attemptStatus,
              runtimeEventType: input.runtimeEventType,
              actor: input.actor,
              now: input.now,
              errorCode: input.errorCode,
              errorMessage: input.errorMessage,
            });
          },
          transitionRuntimeWorkUnitCancelled: (input) => {
            transitionWorkUnitCancelled(
              input.store,
              input.workUnitId,
              input.attemptId,
              input.reason,
            );
          },
          onMediaJobProjectionChanged: (input) => {
            publishConversationMediaProjectionChange({
              store: storeRegistry.getStore(input.cwd),
              controlPlaneEvents,
              mediaJobId: input.mediaJobId,
              createdArtifactIds: input.createdArtifactIds,
            });
          },
        };
        const recoverApprovals = () => {
          for (const store of approvalRecoveryStores) {
            flushSkillDefinitionRevisionNotices(store, controlPlaneEvents, store.paths.cwd);
            if (typeof store.listApprovalPostCommitEffects !== "function") continue;
            try {
              recoverApprovalPostCommitStore({
                store, cwd: store.paths.cwd, controlPlaneEvents,
                onOwnerResolved: (approval) => runApprovalPostCommitEffects({
                  resumeRun: () => {
                    if (!approval.runId) return;
                    if (approval.status !== "approved" && approval.status !== "denied") {
                      const run = store.getRun(approval.runId);
                      if (run?.status === "waiting_for_approval") throw new Error("approval_terminal_owner_pending");
                      return;
                    }
                    const result = approval.status === "denied"
                      ? approvalResumeCoordinator!.finalizeSuspendedApprovalDenial({ store, approval })
                      : approvalResumeCoordinator!.resumeAfterApproval({ store, approval });
                    if (result.status === "blocked") throw new Error(result.reason);
                    if (result.status === "not_applicable"
                      && store.getRun(approval.runId)?.status === "waiting_for_approval") {
                      throw new Error("approval_run_owner_unreconciled");
                    }
                  },
                  syncWorkflow: () => {
                    const result = syncWorkflowApprovalDecision(store, approval);
                    if (result.status === "missing_owner") throw new Error("approval_workflow_owner_missing");
                  },
                  syncMedia: () => syncMediaJobForApprovalDecision({
                    cwd: store.paths.cwd, store, storeRegistry, secretResolver, approval,
                    now: new Date().toISOString(), hooks: mediaRecoveryHooks,
                  }),
                }),
              });
            } catch {
              console.warn("approval_postcommit_recovery_failed: durable effects remain pending");
            }
          }
        };
        recoverApprovals();
        approvalRecoveryTimer = setInterval(recoverApprovals, 10_000);
        approvalRecoveryTimer.unref();
        harnessProjectionTimer = setInterval(() => {
          for (const store of harnessProjectionStores) reconcileHarnessProjections(store);
        }, 10_000);
        harnessProjectionTimer.unref();
        resumePendingMediaJobExecutions({
          cwd: resolvedConfig.defaultWorkspaceCwd,
          storeRegistry,
          secretResolver,
          hooks: mediaRecoveryHooks,
        });
      }, () => daemon.stop());
    },
    stop: async (options) => {
      const [receipt] = await Promise.all([
        harnessLifecycle.shutdown(),
        storeRegistry.mediaLocalExecutions.waitForIdle(options?.waitForOwnedDrain === true ? undefined : 5_000),
      ]);
      if (receipt.status !== "closed") {
        throw new AggregateError(harnessLifecycle.getFailureCauses().map(failure => failure.error), "harness_shutdown_incomplete_stores_retained");
      }
    },
  };
  return daemon;
  } catch (error) {
    let cleanupError: unknown;
    const errorCode = error && typeof error === "object" && "code" in error
      ? (error as { readonly code?: unknown }).code
      : undefined;
    if (errorCode !== "runtime_already_running") {
      try {
        constructedStoreRegistry?.closeAll();
      } catch (storeCleanupError) {
        cleanupError = storeCleanupError;
      }
    }
    try {
      closeHostRunCapacity();
    } catch (hostCleanupError) {
      cleanupError = cleanupError === undefined
        ? hostCleanupError
        : new AggregateError([cleanupError, hostCleanupError], "daemon_constructor_cleanup_failed");
    }
    try {
      ownedModbusTcpTargetCatalog?.close();
      ownedModbusTcpCaptureStore?.close();
      ownedHardwareProtocolUdpTargetCatalog?.close();
      ownedHardwareProtocolCaptureStore?.close();
      ownedDeviceFabricStore?.close();
      ownedEdgeRuntimeStore?.close();
      ownedDeviceSupportStore?.close();
      ownedDeviceResourceStore?.database.close();
      ownedDeviceResourceDeliveryStore?.close();
      ownedDeviceLifecycleStore?.close();
      ownedDeviceCredentialDeliveryStore?.close();
      ownedDeviceRuntimeUpgradeStore?.close();
      ownedDeviceContextStore?.database.close();
      ownedDeviceRecoveryStore?.close();
      ownedDeveloperDeviceSessionStore?.close();
      ownedPcInstallerStore?.close();
    } catch (catalogCleanupError) {
      cleanupError = cleanupError === undefined
        ? catalogCleanupError
        : new AggregateError([cleanupError, catalogCleanupError], "daemon_constructor_cleanup_failed");
    }
    if (cleanupError !== undefined) {
      throw new AggregateError([error, cleanupError], "daemon_constructor_cleanup_incomplete", { cause: error });
    }
    throw error;
  }
}

/** Await every actual tail even if another tail fails; keep the original errors for Host diagnosis. */
async function settleHarnessLifetimes(lifetimes: readonly Promise<unknown>[]): Promise<void> {
  const settled = await Promise.allSettled(lifetimes);
  const failures = settled
    .filter((result): result is PromiseRejectedResult => result.status === "rejected")
    .map(result => result.reason as unknown);
  if (failures.length) throw new AggregateError(failures, "harness_owned_lifetime_settle_failed");
}

function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

function readChromeBrowserExtensionIds(value: string | undefined): readonly string[] {
  const configured = value?.split(",").map((item) => item.trim()).filter(Boolean) ?? [];
  return configured.length > 0 ? configured : CHROME_BROWSER_DEFAULT_EXTENSION_IDS;
}

function createLazyCuaDriverLeaseClientFactory(
  bridgeToken: string | undefined,
): CuaDriverPooledClientFactory<CuaDriverLeaseMcpClient> {
  let factory: DefaultCuaDriverLeaseMcpClientFactory | undefined;
  return {
    async connect(lease, signal) {
      const token = bridgeToken?.trim();
      if (!token) {
        throw new Error("cua_driver_desktop_bridge_token_missing");
      }
      factory ??= new DefaultCuaDriverLeaseMcpClientFactory({ bridgeToken: token });
      return factory.connect(lease, signal);
    },
  };
}

export const LOCAL_CHANNEL_SOURCE_EXTENSION_ID = "channel-source:local";

export function createDefaultRunnerRegistry(
  runner: RunnerAdapter = createPiRunner(),
  config: (Pick<ResolvedDaemonConfig, "runners" | "runtimeTools"> | Pick<DaemonConfig, "runners" | "runtimeTools">) = {},
): RunnerRegistry {
  const extension = getPiRunnerExtension();
  const piToolHydration = resolvePiRunnerToolHydrationCapability(config);
  const piSandboxBindingEnabled = config.runners?.pi?.sandboxBinding?.enabled === true;
  const piAdapterRevision = `${extension.runnerId}:${extension.manifest.version}:adapter-v1`;
  const piCapabilities = [
    ...extension.manifest.capabilities,
    ...(config.runtimeTools?.requestPermissions ? ["runtime:request-permissions"] : []),
    ...(config.runtimeTools?.unifiedExec ? ["runtime:unified-exec"] : []),
    ...(config.runtimeTools?.shellSnapshot ? ["runtime:shell-snapshot"] : []),
    ...(piToolHydration.mode === "daemon_hydrated" ? ["runtime:tool-hydration"] : []),
    ...(piSandboxBindingEnabled ? ["runtime:platform-native-sandbox"] : []),
  ];
  return createRunnerRegistry([
    {
      id: extension.runnerId,
      displayName: extension.manifest.name,
      status: "enabled",
      adapter: runner,
      executionBoundary: "embedded",
      adapterRevision: piAdapterRevision,
      aliases: [LEGACY_PI_RUNNER_ID],
      supportedProviderApis: extension.supportedProviderApis,
      supportedTools: extension.supportedTools,
      toolSideEffects: {
        read: "workspace_read",
        grep: "workspace_read",
        find: "workspace_read",
        ls: "workspace_read",
        bash: "shell",
        edit: "workspace_write",
        write: "workspace_write",
      },
      toolExecutionConformance: {
        adapterRevision: piAdapterRevision,
        curatedTools: extension.supportedTools,
        toolSideEffects: {
          read: "workspace_read",
          grep: "workspace_read",
          find: "workspace_read",
          ls: "workspace_read",
          bash: "shell",
          edit: "workspace_write",
          write: "workspace_write",
        },
        allowedSideEffects: ["workspace_read", "workspace_write", "shell"],
        nativeSideEffectMode: "daemon_brokered",
        toolSurfaceCurated: true,
        approvalBridgeVerified: true,
        sandboxBindingVerified: true,
        evidenceCommitVerified: true,
        abortPropagationVerified: true,
        attemptFencingVerified: true,
        workspaceBoundaryVerified: true,
        artifactImportVerified: true,
      },
      capabilities: piCapabilities,
      resumeCapabilities: extension.resumeCapabilities,
      nativeResumeConformance: {
        revision: `${extension.runnerId}:${extension.manifest.version}:resume-v1`,
        readinessPassed: true,
        conformancePassed: true,
        abortPropagationVerified: true,
        approvalBridgeVerified: true,
      },
      toolHydration: piToolHydration,
    },
    ...listNativeRunnerRegistrations(),
  ], DEFAULT_RUNNER_ID);
}

function resolvePiRunnerToolHydrationCapability(
  config: (Pick<ResolvedDaemonConfig, "runners"> | Pick<DaemonConfig, "runners">) = {},
) {
  const toolHydration = config.runners?.pi?.toolHydration;
  const maxHydratedToolsPerRun = readPositiveInteger(toolHydration?.maxHydratedToolsPerRun) ?? 64;
  if (toolHydration?.enabled === true && toolHydration.conformancePassed === true) {
    return {
      mode: "daemon_hydrated" as const,
      supportsNamespaceSearch: true,
      supportsToolHydration: true,
      conformance: "verified" as const,
      maxHydratedToolsPerRun,
    };
  }
  return {
    mode: "unsupported" as const,
    supportsNamespaceSearch: false,
    supportsToolHydration: false,
    conformance: "unverified" as const,
    maxHydratedToolsPerRun: 0,
  };
}

function readPositiveInteger(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

function assertDeviceBearerCredentialUniqueness(entries: readonly (readonly [string, readonly string[]])[]): void {
  const seen = new Map<string, string>();
  for (const [label, fingerprints] of entries) {
    for (const fingerprint of fingerprints) {
      const previous = seen.get(fingerprint);
      if (previous) throw new Error(`device bearer credential is reused between ${previous} and ${label}`);
      seen.set(fingerprint, label);
    }
  }
}

export function createDefaultLingExtensionRegistry(): LingExtensionRegistry {
  const registry = createLingExtensionRegistry();
  registry.register(getLocalChannelSourceExtension());
  registry.register(getPiRunnerExtension());
  for (const extension of listBuiltinToolExtensions()) {
    registry.register(extension);
  }
  for (const extension of listBuiltinSkillPackExtensions()) {
    registry.register(extension);
  }
  for (const extension of listBuiltinProviderExtensions()) {
    registry.register(extension);
  }
  return registry;
}

export function getLocalChannelSourceExtension(): ChannelSourceExtensionMetadata {
  return {
    manifest: {
      id: LOCAL_CHANNEL_SOURCE_EXTENSION_ID,
      name: "Local Channel Source",
      version: "0.1.0",
      kind: "channel-source",
      trustLevel: "internal",
      capabilities: ["channel-source:local", "source:web", "source:cli"],
    },
    sourceKind: "local",
    eventTypes: ["web", "cli", "local"],
  };
}

export async function startDaemon(
  config: DaemonConfig = defaultDaemonConfig,
  dependencies: DaemonDependencies = {},
): Promise<DaemonServer> {
  const daemon = createDaemonServer(config, dependencies);
  await daemon.start();
  return daemon;
}
import { configureNormalNarrationPublication, recoverNormalNarrationPublications } from "./features/conversations/normal-narration-publication.js";
