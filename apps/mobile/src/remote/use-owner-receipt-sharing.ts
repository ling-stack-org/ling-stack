import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { RemoteBindingV1, RemoteSessionClient } from "@ling-stack/remote-client";

import { AsyncStorageMobileDeviceExecutionStorage } from "../device/mobile-device-execution";
import { MobileOwnerReceiptOutbox, receiptBindingScope, type OwnerReceiptShare, type ReceiptDeliverySession } from "../device/mobile-owner-receipt-outbox";
import { mobileRemoteBindingStore } from "../platform/remote-storage";
import { nativeSecureDeviceKeyAdapter } from "../platform/secure-device-key/native-adapter";

const outbox = new MobileOwnerReceiptOutbox(AsyncStorage, new AsyncStorageMobileDeviceExecutionStorage());

export function useOwnerReceiptSharing(binding: RemoteBindingV1 | undefined, client: RemoteSessionClient | undefined, online: boolean, workspace?: string) {
  const workspaceId = workspace ?? binding?.workspaceBindingId;
  const scope = binding?.status === "active" && workspaceId ? receiptBindingScope(binding, workspaceId) : undefined;
  const [view, setView] = useState<{ scope: string; rows: readonly OwnerReceiptShare[] }>();
  const [error, setError] = useState<{ scope: string; text: string }>();
  const wake = useRef<() => void>(() => {});
  const current = useRef({ scope, client });
  current.current = { scope, client };

  useEffect(() => {
    if (!binding || !scope || !client) return;
    const pair = { ...binding, workspaceBindingId: workspaceId };
    const remote = client;
    let live = true;
    let flushing = false;
    let again = false;
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const valid = () => live && current.current.scope === scope && current.current.client === remote;
    const refresh = async () => {
      const id = ++revision;
      const rows = await outbox.list(scope);
      if (valid() && revision === id) setView({ scope, rows });
      return rows;
    };
    const session: ReceiptDeliverySession = {
      binding: pair,
      isActive: () => valid() && AppState.currentState === "active",
      async prepare(task) {
        const prepared = await remote.prepareOwnerReceiptDelivery(task);
        if (prepared.status !== "ready") return { status: prepared.status };
        const { collaboration, server, mobile, pc, relay } = prepared;
        if (mobile.peerId !== task.mobileOwnerId || collaboration.pcId !== pc.peerId || collaboration.mobileId !== mobile.peerId) {
          throw new Error("回执通道身份与所选协作不一致。");
        }
        return { status: "ready", collaboration, mobileEpoch: mobile.peerEpoch, pcEpoch: pc.peerEpoch,
          async send(envelope, authorized, authorizationSignal) {
            if (!authorized()) return;
            const control = await remote.connectOwnerReceiptControl({ pinnedIdentity: server, peerId: mobile.peerId, peerEpoch: mobile.peerEpoch });
            try {
              const adapter = await remote.connectOwnerReceiptRelay({ client: control, relay, authorizationSignal, authorization: () => authorized() ? {
                collaborationId: collaboration.collaborationId, serverId: server.serverId,
                pcId: pc.peerId, pcEpoch: pc.peerEpoch, mobileId: mobile.peerId, mobileEpoch: mobile.peerEpoch,
              } : undefined });
              const detach = adapter.onEnvelope(() => {});
              try { await adapter.send(envelope); }
              finally { detach(); }
            } finally { await control.close(); }
          },
        };
      },
      async sign(bytes) {
        const stored = await mobileRemoteBindingStore.read();
        if (!valid() || stored?.status !== "active" || receiptBindingScope(stored) !== scope) throw new Error("手机配对已变更。");
        return nativeSecureDeviceKeyAdapter.sign(stored.deviceKeyId, bytes);
      },
    };
    const tick = async () => {
      if (!valid()) return;
      if (flushing) { again = true; return; }
      clearTimeout(timer);
      flushing = true;
      let retry = false;
      try {
        if (online && remote.supportsOwnerReceiptDelivery && AppState.currentState === "active") await outbox.flush(session);
        const rows = await refresh();
        retry = rows.some(row => row.status === "queued" || row.status === "awaiting_pc");
        if (valid()) setError(undefined);
      } catch {
        retry = true;
        if (valid()) setError({ scope, text: "回执暂未送达，连接恢复后会重试。" });
      } finally {
        flushing = false;
        if (valid() && online && remote.supportsOwnerReceiptDelivery && AppState.currentState === "active" && (retry || again)) {
          timer = setTimeout(() => void tick(), again ? 0 : 10_000);
        }
        again = false;
      }
    };
    wake.current = () => { void tick(); };
    const unsubscribe = outbox.subscribe(() => { void refresh().catch(() => {
      if (valid()) setError({ scope, text: "无法加载待发回执。" });
    }); });
    const appState = AppState.addEventListener("change", next => { if (next === "active") void tick(); });
    void tick();
    return () => { live = false; clearTimeout(timer); unsubscribe(); appState.remove(); wake.current = () => {}; };
  }, [binding, client, online, scope, workspaceId]);

  return {
    rows: scope && view?.scope === scope ? view.rows : [],
    error: scope && error?.scope === scope ? error.text : undefined,
    async share(ownerId: string, taskId: string, revision: number, selectedScope: string) {
      if (!scope || selectedScope !== scope || current.current.scope !== selectedScope) throw new Error("已绑定的 PC 已变化，请重新确认。");
      await outbox.select(scope, ownerId, taskId, revision);
      wake.current();
    },
    async cancel(row: OwnerReceiptShare) {
      if (!scope || current.current.scope !== scope) throw new Error("已绑定的 PC 已变化。");
      await outbox.cancel(scope, row.task);
    },
    scope,
    retry: () => wake.current(),
  };
}
