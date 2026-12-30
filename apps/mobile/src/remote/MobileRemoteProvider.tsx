import { AppState, NativeModules, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  RemotePairingClient,
  RemoteSessionClient,
  createFetchRemoteHttpClient,
  createInitialRemoteClientState,
  systemRemoteClock,
  type RemoteBindingV1,
  type RemoteClientState,
  type RemotePendingPairing,
  type RemoteWebSocketLike,
} from "@ling-stack/remote-client";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  mobileArtifactStagingStorage,
  mobileRemoteBindingStore,
  mobileRemoteCacheStore,
  clearMobileDeviceContextHandoffs,
  removeConversationDrafts,
} from "../platform/remote-storage";
import type { RemoteResourceSelectionV1 } from "@ling-stack/contracts";
import { createMobileContextHandoff } from "./mobile-context-handoff";
import {
  MobileResourceChannelCoordinator,
  type MobileResourceChannelExecutorV1,
} from "../device/mobile-resource-channel-coordinator";
import { gatewayEventDelivery } from "./mobile-device-event-delivery";
import { startMobileDeviceEventSync, type MobileDeviceEventSyncOptions, type MobileDeviceEventSyncHandle } from "./mobile-device-event-sync";
import { MobileDeviceEventPeerPageSink } from "../device/mobile-device-event-peer-page-sink";
import { mobileDeviceEventStreamId } from "../device/mobile-device-event-projection";
import {
  nativePcMobileReceiptCrypto,
  nativeSecureDeviceKeyAdapter,
  nativeSecureEntropy,
} from "../platform/secure-device-key/native-adapter";
import { mobileWebRtcRoutes } from "./webrtc-routes";
import { pollForPairingAcceptance } from "./pairing-polling";

import { receiveMobileArtifact, type MobileArtifactRequest } from "./mobile-artifact-delivery";
import { useOwnerReceiptSharing } from "./use-owner-receipt-sharing";

export type MobilePairingPhase =
  | "loading"
  | "welcome"
  | "scanner"
  | "submitting"
  | "awaiting_pc"
  | "initial_sync"
  | "paired"
  | "error";

export interface MobileRemoteContextValue {
  readonly phase: MobilePairingPhase;
  readonly error?: string;
  readonly pendingPairing?: RemotePendingPairing;
  readonly binding?: RemoteBindingV1;
  readonly client?: RemoteSessionClient;
  readonly resourceChannel?: MobileResourceChannelExecutorV1;
  readonly deliverResource: (selection: RemoteResourceSelectionV1, cancellation?: AbortSignal) => Promise<{
    readonly deliveryId: string;
    readonly operationId: string;
    readonly state: "active" | "rolled_back";
  }>;
  readonly remoteState: RemoteClientState;
  readonly receiveArtifact: (request: MobileArtifactRequest) => ReturnType<typeof receiveMobileArtifact>;
  readonly ownerReceipts: ReturnType<typeof useOwnerReceiptSharing>;
  readonly contextHandoff: ReturnType<typeof createMobileContextHandoff>;
  readonly openScanner: () => void;
  readonly cancelPairing: () => void;
  readonly pairFromQr: (encodedQr: string) => Promise<void>;
  readonly retryConnection: () => Promise<void>;
  readonly unpair: () => Promise<void>;
  readonly startDeviceEventSync: (options: MobileDeviceEventSyncOptions) => MobileDeviceEventSyncHandle;
}

export type { MobileDeviceEventSyncOptions, MobileDeviceEventSyncHandle } from "./mobile-device-event-sync";

const MobileRemoteContext = createContext<MobileRemoteContextValue | undefined>(undefined);
const http = createFetchRemoteHttpClient();
let mobileEventPageStore: Promise<import("../device/mobile-device-event-peer-page-store").MobileDeviceEventPeerPageStore> | undefined;

function getMobileEventPageStore() {
  return mobileEventPageStore ??= import("../device/mobile-device-event-peer-page-sqlite").then(module => module.openMobileDeviceEventPeerPageStore());
}

export interface MobileRemoteProviderProps {
  readonly children: ReactNode;
  /** Optional runtime identity supplied by the paired Mobile runtime composition. */
  readonly resourceRuntimeId?: string;
}

export function MobileRemoteProvider({ children, resourceRuntimeId }: MobileRemoteProviderProps) {
  const [phase, setPhase] = useState<MobilePairingPhase>("loading");
  const [error, setError] = useState<string>();
  const [pendingPairing, setPendingPairing] = useState<RemotePendingPairing>();
  const [binding, setBinding] = useState<RemoteBindingV1>();
  const [client, setClient] = useState<RemoteSessionClient>();
  const [resourceChannel, setResourceChannel] = useState<MobileResourceChannelCoordinator>();
  const [remoteState, setRemoteState] = useState<RemoteClientState>(createInitialRemoteClientState());
  const ownerReceipts = useOwnerReceiptSharing(binding, client, remoteState.connection === "connected", remoteState.workspaceBindingId);
  const pairingGeneration = useRef(0);
  const sessionGeneration = useRef(0);
  const activeClient = useRef<RemoteSessionClient | undefined>(undefined);
  const unsubscribeClient = useRef<(() => void) | undefined>(undefined);
  const userUnpairing = useRef(false);
  const eventLifetime = useRef<AbortController | undefined>(undefined);
  const activeResourceChannel = useRef<MobileResourceChannelCoordinator | undefined>(undefined);
  const resourceChannelWorkspace = useRef<string | undefined>(undefined);

  const disposeActiveResourceChannel = (clearState = true) => {
    activeResourceChannel.current?.revoke();
    activeResourceChannel.current = undefined;
    resourceChannelWorkspace.current = undefined;
    if (clearState) setResourceChannel(undefined);
  };

  const installResourceChannel = (nextBinding: RemoteBindingV1, generation: number): void => {
    if (generation !== sessionGeneration.current || nextBinding.status !== "active" || !nextBinding.workspaceBindingId) return;
    if (activeResourceChannel.current && resourceChannelWorkspace.current === nextBinding.workspaceBindingId) return;
    disposeActiveResourceChannel(false);
    const nextResourceChannel = new MobileResourceChannelCoordinator({
      binding: nextBinding,
      runtimeId: resourceRuntimeId ?? nextBinding.deviceId,
      platform: Platform.OS === "android" ? "android" : "ios",
      storage: AsyncStorage,
      readBinding: () => mobileRemoteBindingStore.read(),
    });
    activeResourceChannel.current = nextResourceChannel;
    resourceChannelWorkspace.current = nextBinding.workspaceBindingId;
    setResourceChannel(nextResourceChannel);
  };

  const disposeActiveClient = (clearResourceState = true) => {
    eventLifetime.current?.abort();
    eventLifetime.current = undefined;
    unsubscribeClient.current?.();
    unsubscribeClient.current = undefined;
    activeClient.current = undefined;
    disposeActiveResourceChannel(clearResourceState);
  };

  useEffect(() => {
    let mounted = true;
    void mobileRemoteBindingStore.read()
      .then(async (stored) => {
        if (!mounted) return;
        if (!stored || stored.status !== "active") {
          setPhase("welcome");
          return;
        }
        await startSession(stored);
      })
      .catch((loadError) => {
        if (!mounted) return;
        setError(userFacingError(loadError));
        setPhase("error");
      });
    return () => {
      mounted = false;
      pairingGeneration.current += 1;
      sessionGeneration.current += 1;
      disposeActiveClient(false);
    };
  }, []);

  useEffect(() => {
    if (!client || remoteState.connection !== "connected") return;
    const refresh = () => {
      if (client !== activeClient.current || userUnpairing.current) return;
      void client.refreshWebRtcRoute().catch(routeError => {
        if (client === activeClient.current && !userUnpairing.current) setError(userFacingError(routeError));
      });
    };
    refresh();
    const listener = AppState.addEventListener("change", state => { if (state === "active") refresh(); });
    return () => listener.remove();
  }, [client, remoteState.connection]);

  const finishRemoteRevocation = async (revokedTargetPeer: string, workspaceBindingId: string | undefined): Promise<void> => {
    pairingGeneration.current += 1;
    const generation = ++sessionGeneration.current;
    disposeActiveClient();
    let draftCleanupFailed = false;
    let eventCleanupFailed = false;
    let contextHandoffCleanupFailed = false;
    if (workspaceBindingId) {
      await removeConversationDrafts(workspaceBindingId).catch(() => {
        draftCleanupFailed = true;
      });
    }
    await getMobileEventPageStore().then(store => store.clearTargetPeer(revokedTargetPeer)).catch(() => {
      eventCleanupFailed = true;
    });
    await clearMobileDeviceContextHandoffs().catch(() => {
      contextHandoffCleanupFailed = true;
    });
    if (generation !== sessionGeneration.current) return;
    setClient(undefined);
    setBinding(undefined);
    setRemoteState(createInitialRemoteClientState());
    setError(draftCleanupFailed || eventCleanupFailed || contextHandoffCleanupFailed
      ? `PC 已撤销绑定，但本地${draftCleanupFailed ? "草稿" : eventCleanupFailed ? "事件缓存" : "离线交接"}清理未完成；请重新绑定前重试。`
      : "PC 已撤销这部手机的绑定，请重新扫描配对码。");
    setPhase("welcome");
  };

  const startSession = async (nextBinding: RemoteBindingV1): Promise<void> => {
    const generation = ++sessionGeneration.current;
    disposeActiveClient();
    setBinding(nextBinding);
    installResourceChannel(nextBinding, generation);
    const nextClient = new RemoteSessionClient({
      binding: nextBinding,
      bindingStore: mobileRemoteBindingStore,
      cacheStore: mobileRemoteCacheStore,
      http,
      keys: nativeSecureDeviceKeyAdapter,
      receiptCrypto: nativePcMobileReceiptCrypto,
      entropy: nativeSecureEntropy,
      clock: systemRemoteClock,
      requestConversationVisualizations: true,
      requestDeviceRegisterReadReviews: true,
      requestOwnerReceiptDelivery: true,
      requestArtifactDelivery: true,
      requestResourceDelivery: true,
      requestMobileDeviceEvents: true,
      requestWebRtcProfile: Boolean(NativeModules.WebRTCModule),
      pairedWebRtcRouteCandidates: NativeModules.WebRTCModule ? mobileWebRtcRoutes(async () => {
        const { RTCPeerConnection } = await import("react-native-webrtc");
        return configuration => new RTCPeerConnection(configuration as never) as unknown as globalThis.RTCPeerConnection;
      }) : undefined,
      webSocketFactory: (url) => new WebSocket(url) as unknown as RemoteWebSocketLike,
    });
    activeClient.current = nextClient;
    eventLifetime.current = new AbortController();
    let observedWorkspaceBindingId = nextBinding.workspaceBindingId;
    let connected = false;
    const unsubscribe = nextClient.subscribe((nextState) => {
      if (generation !== sessionGeneration.current) return;
      if (!connected && nextState.connection === "connected") setError(undefined);
      if (nextState.connection === "disconnected" && nextState.lastError) setError(userFacingError(nextState.lastError));
      connected = nextState.connection === "connected";
      observedWorkspaceBindingId = nextState.workspaceBindingId ?? observedWorkspaceBindingId;
      setRemoteState(nextState);
      if (nextState.workspaceBindingId) {
        void mobileRemoteBindingStore.read().then((storedBinding) => {
          if (generation !== sessionGeneration.current || nextClient !== activeClient.current
            || storedBinding?.status !== "active" || storedBinding.workspaceBindingId !== nextState.workspaceBindingId) return;
          setBinding(storedBinding);
          installResourceChannel(storedBinding, generation);
        }).catch(bindingError => {
          if (generation === sessionGeneration.current && nextClient === activeClient.current) setError(userFacingError(bindingError));
        });
      }
      if (nextState.connection === "revoked" && !userUnpairing.current) {
        void finishRemoteRevocation(nextBinding.gatewayIdentityFingerprint, observedWorkspaceBindingId);
      }
    });
    const dispose = () => {
      unsubscribe();
      if (nextClient.state.connection !== "revoked") nextClient.disconnect();
    };
    unsubscribeClient.current = dispose;
    setClient(nextClient);
    await nextClient.restoreCachedState();
    if (generation !== sessionGeneration.current || unsubscribeClient.current !== dispose) return;
    const restoredBinding = await mobileRemoteBindingStore.read();
    if (generation !== sessionGeneration.current || unsubscribeClient.current !== dispose) return;
    if (restoredBinding?.status === "active") {
      setBinding(restoredBinding);
      installResourceChannel(restoredBinding, generation);
    }
    setPhase("paired");
    void nextClient.connect().catch((connectError) => {
      if (generation === sessionGeneration.current && unsubscribeClient.current === dispose) setError(userFacingError(connectError));
    });
  };

  const contextHandoff = useMemo(() => createMobileContextHandoff({
    binding, client, storage: AsyncStorage, now: systemRemoteClock.now,
    readBinding: () => mobileRemoteBindingStore.read(),
    isCurrent: () => !!client && client === activeClient.current && !userUnpairing.current,
  }), [binding, client]);

  const value = useMemo<MobileRemoteContextValue>(() => ({
    phase,
    error,
    pendingPairing,
    binding,
    client,
    resourceChannel,
    deliverResource: async (selection, cancellation) => {
      const currentClient = activeClient.current;
      const currentChannel = activeResourceChannel.current;
      if (!currentClient || !currentChannel || currentClient !== client) throw new Error("resource_delivery_unavailable");
      return await currentClient.deliverResource(selection, currentChannel, cancellation);
    },
    remoteState,
    ownerReceipts,
    contextHandoff,
    receiveArtifact: async request => {
      if (!client || activeClient.current !== client || !eventLifetime.current || userUnpairing.current
        || AppState.currentState !== "active" || !client.supportsArtifactDelivery) throw new Error("artifact_delivery_unavailable");
      const background = new AbortController();
      const listener = AppState.addEventListener("change", state => { if (state !== "active") background.abort(); });
      const signals = [background.signal, eventLifetime.current.signal];
      if (request.signal) signals.push(request.signal);
      try {
        return await receiveMobileArtifact(client, mobileArtifactStagingStorage, { ...request, signal: AbortSignal.any(signals) });
      } finally {
        listener.remove();
      }
    },
    startDeviceEventSync: input => {
      const workspaceBindingId = client?.state.workspaceBindingId;
      if (!client || client !== activeClient.current || !eventLifetime.current || binding?.status !== "active"
        || !binding.gatewayIdentityFingerprint || !workspaceBindingId) throw new Error("mobile_device_events_unavailable");
      const sink = input.sink ?? new MobileDeviceEventPeerPageSink({
        store: getMobileEventPageStore(),
        ownerId: input.ownerId,
        targetPeerId: binding.gatewayIdentityFingerprint,
        scope: {
          gatewayId: binding.gatewayId, deviceId: binding.deviceId, deviceEpoch: binding.deviceEpoch,
          workspaceBindingId, targetDeviceId: input.targetDeviceId, connectionRevision: input.connectionRevision,
        },
        streamId: mobileDeviceEventStreamId({ ownerId: input.ownerId, taskId: input.taskId }),
        generation: input.generation,
        deliver: gatewayEventDelivery(input, client),
      });
      return startMobileDeviceEventSync({ ...input, sink }, client, AppState, eventLifetime.current.signal);
    },
    openScanner: () => {
      setError(undefined);
      setPhase("scanner");
    },
    cancelPairing: () => {
      pairingGeneration.current += 1;
      setPendingPairing(undefined);
      setError(undefined);
      setPhase("welcome");
    },
    pairFromQr: async (encodedQr) => {
      const generation = ++pairingGeneration.current;
      setError(undefined);
      setPhase("submitting");
      const pairing = new RemotePairingClient({
        http,
        keys: nativeSecureDeviceKeyAdapter,
        entropy: nativeSecureEntropy,
        bindingStore: mobileRemoteBindingStore,
        clock: systemRemoteClock,
      });
      try {
        const android = Platform.OS === "android";
        const started = await pairing.begin(encodedQr, { platform: android ? "android" : "ios", displayName: android ? "我的 Android 手机" : "我的 iPhone" });
        if (generation !== pairingGeneration.current) {
          return;
        }
        setPendingPairing(started.pending);
        if (started.binding) {
          setPhase("initial_sync");
          await startSession(started.binding);
          if (generation === pairingGeneration.current) setPendingPairing(undefined);
          return;
        }
        setPhase("awaiting_pc");
        const accepted = await pollForPairingAcceptance({
          expiresAt: started.pending.qr.expiresAt,
          isActive: () => generation === pairingGeneration.current,
          submit: () => pairing.submit(started.pending),
          onTransientError: (submitError) => console.warn("mobile_remote_pairing_retry", submitError),
        });
        if (!accepted || generation !== pairingGeneration.current) {
          return;
        }
        setPhase("initial_sync");
        await startSession(accepted);
        if (generation !== pairingGeneration.current) return;
        setPendingPairing(undefined);
      } catch (pairingError) {
        if (generation !== pairingGeneration.current) {
          return;
        }
        console.error("mobile_remote_pairing_failed", pairingError);
        setError(userFacingError(pairingError));
        setPhase("error");
      }
    },
    retryConnection: async () => {
      setError(undefined);
      if (!client) {
        return;
      }
      if (client !== activeClient.current || userUnpairing.current) return;
      const attempt = client.state.connection === "connected" ? client.refreshWebRtcRoute() : client.connect();
      await attempt.catch(connectError => {
        if (client === activeClient.current) setError(userFacingError(connectError));
      });
    },
    unpair: async () => {
      pairingGeneration.current += 1;
      const generation = ++sessionGeneration.current;
      userUnpairing.current = true;
      eventLifetime.current?.abort();
      activeResourceChannel.current?.revoke();
      const cleanupErrors: unknown[] = [];
      const workspaceBindingId = binding?.workspaceBindingId ?? remoteState.workspaceBindingId;
      try {
        if (client) {
          await client.unpair();
        } else if (binding) {
          if (binding.workspaceBindingId) {
            await mobileRemoteCacheStore.remove(binding.workspaceBindingId);
          }
          await nativeSecureDeviceKeyAdapter.delete(binding.deviceKeyId).catch(() => undefined);
          await mobileRemoteBindingStore.remove();
        }
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError);
      }
      const targetPeer = binding?.gatewayIdentityFingerprint;
      if (targetPeer) {
        await getMobileEventPageStore().then(store => store.clearTargetPeer(targetPeer))
          .catch(cleanupError => cleanupErrors.push(cleanupError));
      }
      if (workspaceBindingId) {
        await removeConversationDrafts(workspaceBindingId).catch((cleanupError) => cleanupErrors.push(cleanupError));
      }
      await clearMobileDeviceContextHandoffs().catch((cleanupError) => cleanupErrors.push(cleanupError));
      if (generation !== sessionGeneration.current) return;
      disposeActiveClient();
      setClient(undefined);
      setBinding(undefined);
      setRemoteState(createInitialRemoteClientState());
      setError(cleanupErrors.length > 0 ? "本机绑定已关闭；请在 PC 设置中确认手机也已撤销。" : undefined);
      setPhase("welcome");
      userUnpairing.current = false;
    },
  }), [phase, error, pendingPairing, binding, client, resourceChannel, remoteState, ownerReceipts, contextHandoff]);

  return <MobileRemoteContext.Provider value={value}>{children}</MobileRemoteContext.Provider>;
}

export function useMobileRemote(): MobileRemoteContextValue {
  const value = useContext(MobileRemoteContext);
  if (!value) {
    throw new Error("MobileRemoteProvider is required");
  }
  return value;
}

function userFacingError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/expired/u.test(message)) {
    return "配对码已过期，请在 PC 上重新生成。";
  }
  if (/pin|signature|identity/u.test(message)) {
    return "无法验证这台 PC，请重新扫描最新配对码。";
  }
  if (/camera/u.test(message)) {
    return "无法使用相机扫描配对码。";
  }
  if (/secure_enclave|android_keystore|secure_device/u.test(message)) {
    return "无法使用这部手机的安全设备密钥。";
  }
  if (/JSON|Unexpected token|SecureStore|keychain|OSStatus|-34018|binding/i.test(message)) {
    return "无法读取本机配对信息，请检查设备安全存储后重试。";
  }
  return "请确认 PC 上的 Ling 正在运行，且手机可以访问这台 PC。";
}
