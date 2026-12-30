import type { TaskSupervisor } from "./features/runs/task-supervisor.js";
import type { LearningReviewCoordinator } from "./features/learning/coordinator.js";
import type {
  McpServer,
  McpRuntimeStatusSnapshot,
  ReplaceMcpServerToolInput,
  SecretPurpose,
  SecretResolver,
  SecretStatus,
  RunStore,
} from "@ling-stack/core";
import type {
  PiRunnerMcpToolCallResult,
  PiRunnerResult,
  PiRunnerRunOptions,
  PiRunnerPreparedInput,
} from "@ling-stack/runner-pi";
import type { LingExtensionRegistry } from "@ling-stack/plugin-sdk";
import type { ExternalDeviceAdapterProcessBridge } from "@ling-stack/device-adapter-sdk";
import type { ResolvedDaemonConfig } from "./config.js";
import type { DeviceFleetPeers } from "./features/device-support/device-fleet-peers.js";
import type { AutomationSchedulerRegistry } from "./features/automations/scheduler.js";
import type { LingImageVisionSummarizer } from "./features/channels/materialization/registry.js";
import type { ChannelReplyDispatchCoordinator } from "./features/channels/channel-reply-dispatch-coordinator.js";
import type { ChannelTurnDispatchWorkerRegistry } from "./features/channels/channel-turn-dispatch-worker.js";
import type { ExternalWorkBackgroundSchedulerRegistry } from "./features/external-work/background-scheduler.js";
import type { ProviderStartupRefreshService } from "./features/providers/startup-refresh.js";
import type { ProviderImportPreflightService } from "./features/providers/import-preflight.js";
import type { ProviderModelCatalogService } from "./features/providers/model-catalog-service.js";
import type { ApprovalResumeCoordinator } from "./features/runs/approval-resume-coordinator.js";
import type { UserInputDeliveryWorker } from "./features/runs/user-input-delivery-worker.js";
import type { NotificationHub } from "./features/notifications/hub.js";
import type { ImDestinationRegistry } from "./features/im-destinations/registry.js";
import type { ControlPlaneEventHub} from "./features/control-plane/events.js";
import type { ComputerUsePreviewProjection } from "@ling-stack/contracts";
import type {
  ComputerUseProjectionRegistry,
  ComputerUseProjectionRegistryOptions,
} from "./features/computer-use/registry.js";
import type { CuaDriverDesktopBridgeAuthority } from "./features/computer-use/desktop-bridge-authority.js";
import type { LockedComputerControlRegistry } from "./features/computer-use/locked-control-registry.js";
import type { ActiveDirectReplyRegistry } from "./features/teammates/direct-reply-active-registry.js";
import type { ActiveRunRegistry } from "./runtime/active-runs.js";
import type { RunStoreFactory } from "./runtime/store-registry.js";
import type { RunStoreRegistry } from "./runtime/store-registry.js";
import type { RunnerRegistry } from "./runtime/runners.js";
import type { RuntimeSupervisor } from "./runtime/supervisor.js";
import type { OfficeLocalReviewedNativeArtifact } from "./runtime/sandbox/protected-host-office-native-identity.js";
import type { StartupOptionalWarmupCoordinator } from "./startup/optional-warmups.js";
import type { StartupStateRegistry } from "./startup/state.js";
import type { BundledCuaDriverActivationService } from "./features/plugins/cua-driver-bundled-activation.js";
import type { CuaDriverPooledClientFactory } from "./features/plugins/cua-driver-client-pool.js";
import type { CuaDriverLeaseMcpClient } from "./features/plugins/cua-driver-lease-client.js";
import type { CuaDriverDaemonActivationCoordinator } from "./features/plugins/cua-driver-daemon-composition.js";
import type { RemoteAccessController } from "./features/remote-access/controller.js";
import type { RemoteReplyDispatcher } from "./features/remote-access/dispatch-worker.js";
import type { ChromeBrowserSessionController } from "./features/browser-extension/session-controller.js";
import type { ChromeBrowserPluginService } from "./features/plugins/chrome-browser.js";
import type { OfficeDriverController } from "./features/office-documents/driver-controller.js";
import type { OfficeDocumentsPluginService } from "./features/plugins/office-documents.js";
import type { WorkspaceFileCapabilityRegistry } from "./features/previews/workspace-file-capabilities.js";
import type { HostCapabilityBridgeController } from "./features/runs/host-capability-bridge-controller.js";
import type { DeveloperSessionHostBridgeController } from "./features/device-support/developer-session-host-bridge-controller.js";
import type { HostMcpOperation } from "./features/mcp/host-operation.js";
import type { HostOfficeLocalMcpOperation } from "./features/mcp/office-local-mcp-operation.js";
import type { HumanEvaluationService } from "./features/harness/evaluations/human-evaluation-service.js";
import type { RunEvaluationQaTaskWorkerActivation } from "./features/harness/evaluations/task-worker-composition.js";
import type { EngineManagementFeature, EngineManagementFeatureOptions } from "./features/execution-engines/feature.js";
import type { NativeRunDispatcher, NativeRunTargetDispatcher } from "./features/runs/native-run-dispatcher.js";
import type { CompanionReplyService } from "./features/companions/reply-service.js";
import type { CompanionSchedulerRegistry } from "./features/companions/scheduler.js";
import type { DesktopBrowserController } from "./features/desktop-browser/controller.js";
import type { DesktopBrowserPluginService } from "./features/plugins/desktop-browser.js";
import type { ModbusTcpRuntime } from "./features/device-support/modbus-tcp-runtime.js";
import type { HardwareProtocolUdpRuntime } from "./features/device-support/hardware-protocol-udp-runtime.js";
import type { MqttDeviceCommandRuntime } from "./features/device-support/mqtt-command-runtime.js";
import type { DaemonDeviceEventSourceRuntimeV1 } from "./features/device-support/device-event-source-composition.js";
import type {
  DeviceFabricRemoteProjection,
  DeviceCredentialDeliveryManager,
  DeviceCapabilityBroker,
  DeviceContextManager,
  DeviceContextRunner,
  DeviceEventPeerDeliveryRuntime,
  DeviceRecoveryExecutorRegistryV1,
  DeviceRecoveryRuntime,
  DeviceTaskGraphReceiptReplicationRuntime,
  DeviceSafetyManager,
  DeviceSecretBrokerV1,
  DeviceLifecycleManager,
  DeviceResourceDeliveryManager,
  DeviceRuntimeUpgradeManager,
  DeviceResourceArtifactTransferManager,
  SqliteDeviceResourceDeliveryStore,
  SqliteDeviceResourceArtifactTransferStore,
  DeviceResourceRegistry,
  DeviceResourcePublisherKeyManager,
  SqliteDeviceResourcePublisherKeyStore,
  EdgeRuntimeManager,
  EdgeRuntimeRemoteProjection,
  SqliteDeviceFabricStore,
  SqliteDeviceResourceRegistryStore,
  SqliteDeviceLifecycleStore,
  SqliteDeviceCredentialDeliveryStore,
  SqliteDeviceRuntimeUpgradeStore,
  SqliteDeviceContextStore,
  SqliteDeviceSafetyStore,
  SqliteDeviceRecoveryStore,
  SqliteEdgeRuntimeStore,
  SqliteDeviceSupportStore,
  DeveloperDeviceSessionManager,
  DeveloperDeviceSessionManagerOptions,
  SqliteDeveloperDeviceSessionStore,
  SqliteModbusTcpCaptureStore,
  SqliteHardwareProtocolCaptureStore,
  DeviceEventPeerIngressRuntimeV1,
  PcInstallerManager,
  PcInstallerStoreV1,
} from "@ling-stack/core";
import type { RemoteDeviceTaskFacade } from "./features/remote-access/device-task-facade.js";
import type { DeviceTaskDispatchWorker } from "./features/device-support/device-task-dispatch-worker.js";
import type { DeviceRuntimeUpgradeExecutorRegistry } from "./features/device-support/device-runtime-upgrade-routes.js";
import type { DeviceResourceChannelExecutorRegistry } from "./features/device-support/device-resource-routes.js";
import type { PcInstallerExecutorRegistryV1 } from "./features/device-support/pc-installer-routes.js";
import type { DeveloperSessionNativeExecutorRegistry } from "./features/device-support/developer-session-routes.js";
import type { DeveloperSessionNativeTools } from "./features/device-support/developer-session-native.js";

/** Per-lease bearer credentials used by native Mobile/Edge runtimes to receive transient target credentials. */
export interface DeviceCredentialDeliveryRuntimeRegistry {
  getAuthenticated(leaseId: string, credential: string): import("@ling-stack/core").DeviceCredentialDeliveryBindingV1 | undefined;
  acceptsCredential?(authorization: unknown): boolean;
  credentialFingerprints?(): readonly string[];
}

/** Installation-local peer delivery runtimes exposed by the daemon event plane. */
export interface DeviceEventPeerDeliveryRuntimeRegistry {
  get(deliveryId: string): DeviceEventPeerDeliveryRuntime | undefined;
  /** Authenticated HTTP lookup used when the registry supplies credentials. */
  getAuthenticated?(deliveryId: string, credential: string): DeviceEventPeerDeliveryRuntime | undefined;
  /** Lets the daemon's outer bearer gate delegate valid peer credentials to the route. */
  acceptsCredential?(authorization: unknown): boolean;
  credentialFingerprints?(): readonly string[];
}

/** Installation-local receiver runtimes for independently-owned event pages. */
export interface DeviceEventPeerIngressRegistry {
  getAuthenticated(inboxId: string, credential: string): DeviceEventPeerIngressRuntimeV1 | undefined;
  acceptsCredential?(authorization: unknown): boolean;
  credentialFingerprints?(): readonly string[];
}

export type { DeviceRecoveryExecutorRegistryV1 } from "@ling-stack/core";

/** Installation-local receipt replication runtimes exposed by the daemon graph plane. */
export interface DeviceTaskGraphReceiptReplicationRuntimeRegistry {
  /** An Edge credential grants only POST access to the signed receipt inbox. */
  acceptsInboxCredential?(authorization: unknown): boolean;
  credentialFingerprints?(): readonly string[];
  /** A management credential may inspect one current, reverified receipt. */
  readVerified?(authorization: unknown, actionId: string, replicationId?: string): {
    readonly envelope: import("@ling-stack/contracts").DeviceTaskGraphReceiptReplicationEnvelopeV1;
    readonly ownerScope: string;
    readonly bindingId: string;
    readonly deviceId: string;
    readonly verifiedAt: string;
  } | undefined;
  get(ownerKind: import("@ling-stack/contracts").DeviceGraphOwnerKindV1, ownerId: string): DeviceTaskGraphReceiptReplicationRuntime | undefined;
  /** Resolve both owners and the active revision from the authenticated transport. */
  resolveRoute?(request: import("node:http").IncomingMessage, operation: "publish" | "accept",
    envelope?: import("@ling-stack/contracts").DeviceTaskGraphReceiptReplicationEnvelopeV1):
    (import("@ling-stack/core").DeviceTaskGraphReceiptReplicationScopeV1 & {
      readonly routeRevision: string;
      /** Commit the authenticated channel's provenance with the exact checked envelope. */
      readonly acceptVerified?: () => import("@ling-stack/core").DeviceTaskGraphReceiptReplicationAppendResultV1;
    }) | undefined;
}

export interface RunnerAdapter {
  /** Optional capability; absence must reject prepared execution, never fabricate evidence. */
  prepareTaskInput?(options: PiRunnerRunOptions): Promise<PiRunnerPreparedInput>;
  runTask(options: PiRunnerRunOptions): Promise<PiRunnerResult>;
  resumeTask?(input: RunnerNativeResumeInputV1): Promise<PiRunnerResult>;
}

export interface RunnerNativeResumeInputV1 {
  readonly schemaVersion: 1;
  readonly runId: string;
  readonly rootRunId: string;
  readonly workUnitId: string;
  readonly attemptId: string;
  readonly sourceAttemptId: string;
  readonly runnerId: string;
  readonly runnerCapabilityRevision: string;
  readonly contextViewId: string;
  readonly workspaceIdentity: string;
  readonly policySnapshotFingerprint: string;
  readonly handleRef: string;
  /** Live Host callbacks, secrets, cancellation and current approval bridge are never persisted in the handle. */
  readonly options: PiRunnerRunOptions;
}

export interface McpBroker {
  /** Immutable daemon authority for deciding whether persisted Cua state is bundled. */
  readonly cuaDriverRuntimeAuthority?: {
    readonly enabled: boolean;
    readonly workspaceCwd: string;
    readonly platform: NodeJS.Platform;
    readonly hasCurrentLease: () => boolean;
    readonly assertLockedApprovalAllowed?: (input: {
      readonly serverId: string;
      readonly runId: string;
      readonly computerUseSessionId: string;
      readonly toolId: string;
      readonly toolCallId: string;
      readonly defaultApproval: "allow" | "ask" | "deny";
    }) => void;
  };
  checkServer(
    server: McpServer,
    options: McpBrokerOptions,
  ): Promise<{ readonly statusSnapshot: McpRuntimeStatusSnapshot }>;
  listTools(
    server: McpServer,
    options: McpBrokerOptions,
  ): Promise<{
    readonly statusSnapshot: McpRuntimeStatusSnapshot;
    readonly tools: readonly ReplaceMcpServerToolInput[];
  }>;
  callTool(
    server: McpServer,
    options: McpBrokerOptions,
    toolName: string,
    input: unknown,
  ): Promise<PiRunnerMcpToolCallResult>;
}

interface McpBrokerCommonOptions {
  readonly secretResolver: SecretResolver;
  /** Workspace authority for generation-scoped bundled providers. */
  readonly workspaceCwd?: string;
  readonly now?: () => string;
  readonly signal?: AbortSignal;
  readonly runId?: string;
  readonly toolCallId?: string;
  /** Synchronous authorization fence run after transport completion. */
  readonly assertResultCurrent?: () => void;
  readonly assertComputerReadbackAllowed?: () => void;
  readonly lockedControlExecution?: {
    readonly policyAllowed?: boolean;
    readonly runId: string;
    readonly computerUseSessionId: string;
    readonly toolCallId: string;
    readonly defaultApproval: "allow" | "ask" | "deny";
    readonly approvalId?: string;
  };
}

/** Transport and fixed local Office scopes are distinct, mutually exclusive capabilities. */
export type McpBrokerOptions = McpBrokerCommonOptions & (
  | { readonly hostOperation?: HostMcpOperation; readonly officeLocalOperation?: never }
  | { readonly hostOperation?: never; readonly officeLocalOperation: HostOfficeLocalMcpOperation }
);

export interface ExternalSecretStore extends SecretResolver {
  setSecret(ref: string, value: string, purpose?: SecretPurpose): SecretStatus;
  deleteSecret(ref: string, purpose?: SecretPurpose): SecretStatus;
}

export interface DaemonDependencies {
  /** Trusted embedding/test seam for the installation-local public model catalog. */
  readonly providerModelCatalog?: ProviderModelCatalogService;
  readonly runner?: RunnerAdapter;
  readonly runnerRegistry?: RunnerRegistry;
  readonly storeFactory?: RunStoreFactory;
  /** Optional synchronous observation of the exact production-owned Store after initialization. */
  readonly onStoreInitialized?: (cwd: string, store: RunStore) => void;
  /** Optional in-memory QA Provider authority. Absence keeps model task execution disabled. */
  readonly runEvaluationQaTaskWorker?: RunEvaluationQaTaskWorkerActivation;
  /** Authenticated bundled sources, initialized synchronously before recovery/read access. */
  readonly initializeBundledSkills?: (store: RunStore) => void;
  /** Host build selection only. Never supplied by workspace policy, HTTP or model input. */
  readonly officeLocalNativeArtifact?: OfficeLocalReviewedNativeArtifact;
  readonly extensionRegistry?: LingExtensionRegistry;
  readonly secretResolver?: SecretResolver;
  readonly externalSecretStore?: ExternalSecretStore;
  readonly externalWorkFetch?: typeof globalThis.fetch;
  readonly webFetch?: typeof globalThis.fetch;
  readonly webResolveHostAddresses?: (hostname: string) => Promise<readonly string[]>;
  readonly channelWebFetch?: typeof globalThis.fetch;
  readonly channelWebResolveHostAddresses?: (hostname: string) => Promise<readonly string[]>;
  readonly mcpBroker?: McpBroker;
  readonly cuaDriverLeaseClientFactory?: CuaDriverPooledClientFactory<CuaDriverLeaseMcpClient>;
  /** Deterministic lease deadline adapter for integration tests. */
  readonly cuaDriverLeaseScheduleDeadline?: (
    callback: () => void,
    delayMs: number,
  ) => { cancel(): void };
  readonly imageVisionSummarizer?: LingImageVisionSummarizer;
  readonly computerUseStop?: (input: {
    readonly cwd: string;
    readonly projection: ComputerUsePreviewProjection;
    readonly reason?: string;
  }) => Promise<{
    readonly accepted: boolean;
    readonly acknowledged: boolean;
    readonly reason?: string;
    readonly terminalStatus?: Extract<
      ComputerUsePreviewProjection["status"],
      "succeeded" | "failed" | "cancelled"
    >;
  }>;
  readonly desktopBridgeToken?: string;
  /**
   * Installation-scoped token for native Computer Use list/events/stream/stop
   * requests that cannot carry a browser Origin. Kept separate from the
   * descriptor bridge header at the HTTP boundary even when the alpha Desktop
   * passes the same generated secret for both capabilities.
   */
  readonly computerUseRouteToken?: string;
  readonly computerUseProjectionOptions?: ComputerUseProjectionRegistryOptions;
  readonly computerUseTargetOwnershipTimeoutMs?: number;
  readonly remoteAccessManagementCapability?: string;
  readonly remoteAccessStateDir?: string;
  readonly engineManagement?: Partial<EngineManagementFeatureOptions>;
  /** Trusted embedding/test seam. Null intentionally keeps native execution fail-closed. */
  readonly nativeRunTargetDispatcher?: NativeRunTargetDispatcher | null;
  /** Pass null only for fail-closed embedding/tests that intentionally disable Mobile send. */
  readonly remoteReplyDispatcher?: RemoteReplyDispatcher | null;
  readonly chromeBrowserExtensionIds?: readonly string[];
  readonly chromeBrowserNativeMessagingEnabled?: boolean;
  readonly chromeBrowserHostPath?: string;
  readonly chromeBrowserRuntimeDescriptorPath?: string;
  /** Optional injected device workbench; the default daemon owns a local runtime. */
  readonly modbusTcpRuntime?: ModbusTcpRuntime;
  /** Optional durable target/profile catalog for the default Modbus workbench. */
  readonly modbusTcpTargetCatalog?: import("@ling-stack/core").SqliteModbusTcpTargetCatalog;
  /** Optional durable capture journal for the default Modbus workbench. */
  readonly modbusTcpCaptureStore?: SqliteModbusTcpCaptureStore;
  /** Optional injected BACnet/IP and CoAP UDP workbench; the default daemon owns a local runtime. */
  readonly hardwareProtocolUdpRuntime?: HardwareProtocolUdpRuntime;
  /** Optional owner-scoped MQTT command runtime. Absence keeps MQTT command routes fail-closed. */
  readonly mqttDeviceCommandRuntime?: MqttDeviceCommandRuntime;
  /** Optional daemon-owned MQTT/CoAP event source runtime. */
  readonly deviceEventSourceRuntime?: DaemonDeviceEventSourceRuntimeV1;
  /** Optional durable target/profile catalog for the default BACnet/IP and CoAP workbench. */
  readonly hardwareProtocolUdpTargetCatalog?: import("@ling-stack/core").SqliteHardwareProtocolUdpTargetCatalog;
  /** Optional durable capture journal for the BACnet/IP and CoAP workbench. */
  readonly hardwareProtocolCaptureStore?: SqliteHardwareProtocolCaptureStore;
  /** Optional injected read-only semantic Device Fabric projection. */
  readonly deviceFabricProjection?: DeviceFabricRemoteProjection;
  /** Optional durable store used by the default Device Fabric projection. */
  readonly deviceFabricStore?: SqliteDeviceFabricStore;
  readonly deviceFabricIngestAuthorizer?: (sourceRuntimeId: string, ownerScope: string, authorization: string | undefined) => boolean;
  /** Optional injected edge runtime manager; the default daemon owns its durable store. */
  readonly edgeRuntimeManager?: EdgeRuntimeManager;
  /** Require P-256/ES256 enrollment proofs for the default Edge manager when enabled. */
  readonly requireCryptographicEdgeProof?: boolean;
  /** Optional durable store for enrolled edge runtimes. */
  readonly edgeRuntimeStore?: SqliteEdgeRuntimeStore;
  /** Optional injected device-task projection and approval facade. */
  readonly deviceTaskFacade?: RemoteDeviceTaskFacade;
  /** Optional durable store used by the default device-task facade. */
  readonly deviceSupportStore?: SqliteDeviceSupportStore;
  /** Optional broker used to execute approved device attempts. */
  readonly deviceCapabilityBroker?: DeviceCapabilityBroker;
  /** Explicit external adapter processes. Bindings are registered before startup discovery. */
  readonly deviceAdapterBindings?: readonly DeviceAdapterBindingV1[];
  readonly linuxSshCommandRunner?: import("@ling-stack/core").LinuxSshCommandRunner;
  /** Optional approved-attempt dispatch worker. */
  readonly deviceTaskDispatchWorker?: DeviceTaskDispatchWorker;
  /** Optional injected resource registry for adapter/profile delivery. */
  readonly deviceResourceRegistry?: DeviceResourceRegistry;
  /** Optional durable store used by the default resource registry. */
  readonly deviceResourceStore?: SqliteDeviceResourceRegistryStore;
  /** Optional publisher-key catalog used by the default resource signature verifier. */
  readonly deviceResourcePublisherKeyManager?: DeviceResourcePublisherKeyManager;
  /** Optional durable publisher-key catalog for resource signature verification. */
  readonly deviceResourcePublisherKeyStore?: SqliteDeviceResourcePublisherKeyStore;
  /** Optional injected resource artifact staging and delivery journal. */
  readonly deviceResourceDeliveryManager?: DeviceResourceDeliveryManager;
  /** Optional durable store used by the default resource delivery manager. */
  readonly deviceResourceDeliveryStore?: SqliteDeviceResourceDeliveryStore;
  /** Optional injected resumable resource artifact transfer manager. */
  readonly deviceResourceArtifactTransferManager?: DeviceResourceArtifactTransferManager;
  /** Optional durable store for resumable resource artifact transfers. */
  readonly deviceResourceArtifactTransferStore?: SqliteDeviceResourceArtifactTransferStore;
  /** Optional native Mobile/PC/Edge/target package channel executors. */
  readonly deviceResourceChannelExecutors?: DeviceResourceChannelExecutorRegistry;
  /** Optional injected lifecycle manager for durable fleet state. */
  readonly deviceLifecycleManager?: DeviceLifecycleManager;
  /** Optional durable store used by the default lifecycle manager. */
  readonly deviceLifecycleStore?: SqliteDeviceLifecycleStore;
  /** Optional injected credential delivery manager; leases remain metadata-only. */
  readonly deviceCredentialDeliveryManager?: DeviceCredentialDeliveryManager;
  /** Optional durable store used by the default credential delivery manager. */
  readonly deviceCredentialDeliveryStore?: SqliteDeviceCredentialDeliveryStore;
  /** Optional per-lease native credential delivery credentials. */
  readonly deviceCredentialDeliveryRuntime?: DeviceCredentialDeliveryRuntimeRegistry;
  /** Optional injected runtime upgrade manager; the default daemon owns its journal. */
  readonly deviceRuntimeUpgradeManager?: DeviceRuntimeUpgradeManager;
  /** Optional durable store used by the default runtime upgrade manager. */
  readonly deviceRuntimeUpgradeStore?: SqliteDeviceRuntimeUpgradeStore;
  /** Optional target runtime executors used by upgrade execute/rollback routes. */
  readonly deviceRuntimeUpgradeExecutors?: DeviceRuntimeUpgradeExecutorRegistry;
  /** Optional injected bounded device context manager. */
  readonly deviceContextManager?: DeviceContextManager;
  /** Optional durable store used by the default context manager. */
  readonly deviceContextStore?: SqliteDeviceContextStore;
  /** Optional injected safety manager for target-scoped physical action admission. */
  readonly deviceSafetyManager?: DeviceSafetyManager;
  /** Optional target-scoped secret broker; absence keeps secret resolution fail-closed. */
  readonly deviceSecretBroker?: DeviceSecretBrokerV1;
  /** Optional durable safety store. */
  readonly deviceSafetyStore?: SqliteDeviceSafetyStore;
  /** Optional injected durable recovery runtime. */
  readonly deviceRecoveryRuntime?: DeviceRecoveryRuntime;
  /** Optional durable store used by the default recovery runtime. */
  readonly deviceRecoveryStore?: SqliteDeviceRecoveryStore;
  /** Optional recovery executors bound to already-authorized targets. */
  readonly deviceRecoveryExecutors?: DeviceRecoveryExecutorRegistryV1;
  /** Optional developer-session manager; the default daemon owns its durable journal. */
  readonly developerDeviceSessionManager?: DeveloperDeviceSessionManager;
  /** Optional durable store used by the default developer-session manager. */
  readonly developerDeviceSessionStore?: SqliteDeveloperDeviceSessionStore;
  /** Host-only lookup for a supervised job recovered from the default manager's journal. */
  readonly developerExecutorLease?: DeveloperDeviceSessionManagerOptions["executorLease"];
  /** Optional native Android/iOS developer-session executors. Missing entries fail closed. */
  readonly developerSessionNativeExecutors?: DeveloperSessionNativeExecutorRegistry;
  /** Trusted host decisions for Core native tools, used only when no explicit registry is supplied. */
  readonly developerSessionNativeTools?: DeveloperSessionNativeTools;
  /** Optional source/peer event delivery runtimes. Missing registry keeps routes fail-closed. */
  readonly deviceEventPeerDeliveries?: DeviceEventPeerDeliveryRuntimeRegistry;
  /** Optional receiver-side event inboxes for independent Edge/Mobile sources. */
  readonly deviceEventPeerIngresses?: DeviceEventPeerIngressRegistry;
  /** Optional owner-scoped PC installer manager and typed target executors. */
  readonly pcInstallerManager?: PcInstallerManager;
  readonly pcInstallerStore?: PcInstallerStoreV1;
  readonly pcInstallerExecutors?: PcInstallerExecutorRegistryV1;
  /** Optional graph receipt runtimes. Missing registry keeps receipt routes fail-closed. */
  readonly deviceTaskGraphReceiptReplication?: DeviceTaskGraphReceiptReplicationRuntimeRegistry;
}

export interface DeviceAdapterBindingV1 {
  readonly adapter: ExternalDeviceAdapterProcessBridge;
  readonly ownerId: string;
  readonly connectionRef: string;
}

export interface DaemonContext {
  readonly learningReviewCoordinator?: LearningReviewCoordinator;
  readonly config: ResolvedDaemonConfig;
  readonly runnerRegistry: RunnerRegistry;
  readonly extensionRegistry: LingExtensionRegistry;
  readonly storeRegistry: RunStoreRegistry;
  readonly activeRuns: ActiveRunRegistry;
  readonly approvalResumeCoordinator: ApprovalResumeCoordinator;
  readonly userInputDeliveryWorker: UserInputDeliveryWorker;
  readonly activeDirectReplies: ActiveDirectReplyRegistry;
  readonly channelReplyDispatchCoordinator: ChannelReplyDispatchCoordinator;
  readonly channelTurnDispatchWorker: ChannelTurnDispatchWorkerRegistry;
  readonly runtimeSupervisor: RuntimeSupervisor;
  readonly secretResolver: SecretResolver;
  readonly externalSecretStore: ExternalSecretStore;
  readonly mcpBroker: McpBroker;
  readonly externalWorkFetch?: typeof globalThis.fetch;
  readonly webFetch?: typeof globalThis.fetch;
  readonly webResolveHostAddresses?: (hostname: string) => Promise<readonly string[]>;
  readonly imageVisionSummarizer?: LingImageVisionSummarizer;
  readonly backgroundSchedulers: ExternalWorkBackgroundSchedulerRegistry;
  readonly automationSchedulers: AutomationSchedulerRegistry;
  readonly automationEvents: AutomationEventWorker;
  readonly nativeWorkIntake?: import("./features/work-items/native-intake.js").NativeWorkIntake;
  readonly taskSupervisor: TaskSupervisor;
  readonly controlPlaneEvents: ControlPlaneEventHub;
  readonly notificationHub: NotificationHub;
  readonly imDestinations: ImDestinationRegistry;
  readonly providerStartupRefresh: ProviderStartupRefreshService;
  readonly providerImportPreflight: ProviderImportPreflightService;
  readonly providerModelCatalog: ProviderModelCatalogService;
  readonly startupState: StartupStateRegistry;
  readonly startupOptionalWarmups: StartupOptionalWarmupCoordinator;
  readonly computerUsePreviews: ComputerUseProjectionRegistry;
  readonly cuaDriverDesktopBridgeAuthority: CuaDriverDesktopBridgeAuthority;
  readonly lockedComputerControl?: LockedComputerControlRegistry;
  readonly cuaDriverActivationService: BundledCuaDriverActivationService;
  readonly cuaDriverActivationCoordinator: CuaDriverDaemonActivationCoordinator;
  readonly computerUseStop?: DaemonDependencies["computerUseStop"];
  readonly desktopBridgeToken?: string;
  readonly computerUseRouteToken?: string;
  readonly computerUseTargetOwnershipTimeoutMs?: number;
  readonly remoteAccess: RemoteAccessController;
  readonly engineManagement: EngineManagementFeature;
  readonly nativeRunDispatcher?: NativeRunDispatcher;
  readonly chromeBrowserSessions: ChromeBrowserSessionController;
  readonly desktopBrowser: DesktopBrowserController;
  readonly desktopBrowserPlugin: DesktopBrowserPluginService;
  readonly chromeBrowserPlugin: ChromeBrowserPluginService;
  readonly officeDriverController: OfficeDriverController;
  readonly officeDocumentsPlugin: OfficeDocumentsPluginService;
  /** Process-local transcript source grants; daemon restart invalidates all grants. */
  readonly workspaceFileCapabilities: WorkspaceFileCapabilityRegistry;
  readonly hostCapabilityBridge: HostCapabilityBridgeController;
  readonly developerSessionHostBridge: DeveloperSessionHostBridgeController;
  /** Independent private Main ingress; never an Agent/MCP or Mobile capability. */
  readonly humanEvaluations: HumanEvaluationService;
  readonly companionReplyService: CompanionReplyService;
  readonly companionSchedulers: CompanionSchedulerRegistry;
  /** Shared detached-run owner used by App Server verification/review operations. */
  readonly startCodeAssessmentRun?: import("./features/code-assessments/service.js").StartCodeAssessmentRun;
  readonly modbusTcpRuntime: ModbusTcpRuntime;
  readonly localPcTasks?: import("./features/device-support/local-pc-tasks.js").LocalPcTasks;
  readonly linuxSshTasks?: import("./features/device-support/linux-ssh-tasks.js").LinuxSshTasks;
  readonly homeAssistantTasks?: import("./features/device-support/home-assistant-tasks.js").HomeAssistantTasks;
  readonly modbusRegisterReadTasks?: import("./features/device-support/modbus-register-read-tasks.js").ModbusRegisterReadTasks;
  readonly hardwareProtocolUdpRuntime: HardwareProtocolUdpRuntime;
  readonly mqttDeviceCommandRuntime?: MqttDeviceCommandRuntime;
  readonly deviceEventSourceRuntime?: DaemonDeviceEventSourceRuntimeV1;
  readonly deviceFabricProjection: DeviceFabricRemoteProjection;
  readonly deviceFabricIngestAuthorizer?: DaemonDependencies["deviceFabricIngestAuthorizer"];
  readonly registerReadGraphs?: import("./features/device-support/register-read-graphs.js").RegisterReadGraphs;
  readonly edgeRuntimeManager: EdgeRuntimeManager;
  readonly edgeRuntimeProjection: EdgeRuntimeRemoteProjection;
  readonly deviceTaskFacade: RemoteDeviceTaskFacade;
  readonly deviceCapabilityBroker?: DeviceCapabilityBroker;
  readonly deviceTaskDispatchWorker?: DeviceTaskDispatchWorker;
  readonly deviceResourceRegistry: DeviceResourceRegistry;
  readonly deviceResourcePublisherKeyManager: DeviceResourcePublisherKeyManager;
  readonly deviceResourceDeliveryManager: DeviceResourceDeliveryManager;
  readonly deviceResourceArtifactTransferManager: DeviceResourceArtifactTransferManager;
  readonly deviceResourceChannelExecutors?: DeviceResourceChannelExecutorRegistry;
  readonly deviceLifecycleManager: DeviceLifecycleManager;
  readonly deviceFleetPeers?: DeviceFleetPeers;
  readonly deviceCredentialDeliveryManager: DeviceCredentialDeliveryManager;
  readonly deviceCredentialDeliveryRuntime?: DeviceCredentialDeliveryRuntimeRegistry;
  readonly deviceRuntimeUpgradeManager: DeviceRuntimeUpgradeManager;
  readonly deviceRuntimeUpgradeExecutors?: DeviceRuntimeUpgradeExecutorRegistry;
  readonly deviceContextManager: DeviceContextManager;
  readonly deviceContextRunner: DeviceContextRunner;
  readonly deviceSafetyManager: DeviceSafetyManager;
  readonly deviceRecoveryRuntime: DeviceRecoveryRuntime;
  readonly deviceRecoveryExecutors?: DeviceRecoveryExecutorRegistryV1;
  readonly developerDeviceSessionManager: DeveloperDeviceSessionManager;
  readonly developerSessionNativeExecutors?: DeveloperSessionNativeExecutorRegistry;
  readonly deviceEventPeerDeliveries?: DeviceEventPeerDeliveryRuntimeRegistry;
  readonly deviceEventPeerIngresses?: DeviceEventPeerIngressRegistry;
  readonly pcInstallerManager?: PcInstallerManager;
  readonly pcInstallerStore?: PcInstallerStoreV1;
  readonly pcInstallerExecutors?: PcInstallerExecutorRegistryV1;
  readonly deviceTaskGraphReceiptReplication?: DeviceTaskGraphReceiptReplicationRuntimeRegistry;
}
import type { AutomationEventWorker } from "./features/automations/event-worker.js";
