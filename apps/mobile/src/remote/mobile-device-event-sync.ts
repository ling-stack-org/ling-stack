import type { RemoteSessionClient } from "@ling-stack/remote-client";
import { gatewayEventDelivery, gatewayEventKind } from "./mobile-device-event-delivery.ts";
import type { MobileAppStateSource } from "../device/mobile-device-app-state.ts";
import {
  MobileDeviceEventProjectionError,
  type MobileDeviceEventSink,
} from "../device/mobile-device-event-projection.ts";
import { MobileDeviceExecutionFacade, type MobileDeviceExecutionStorage } from "../device/mobile-device-execution.ts";

export interface MobileDeviceEventSyncOptions {
  readonly approved: true;
  readonly ownerId: string;
  readonly taskId: string;
  readonly targetDeviceId: string;
  readonly connectionRevision: string;
  readonly generation: number;
  /** Optional durable local outbox. When omitted, the caller owns delivery durability. */
  readonly sink?: MobileDeviceEventSink;
  readonly signal?: AbortSignal;
}

export interface MobileDeviceEventSyncHandle {
  state: "running" | "stopped";
  lastAcknowledgedSequence: number;
  done: Promise<void>;
  readonly stop: () => void;
}

type EventClient = Pick<RemoteSessionClient, "mobileDeviceEventSessionId" | "state" | "subscribe" | "appendMobileDeviceEvent">;

/** A local read stays private until this subscription is approved for the current Gateway session. */
export function startMobileDeviceEventSync(
  input: MobileDeviceEventSyncOptions,
  client: EventClient,
  appState: MobileAppStateSource,
  lifetime: AbortSignal,
  storage?: MobileDeviceExecutionStorage,
): MobileDeviceEventSyncHandle {
  const { ownerId, taskId, targetDeviceId, connectionRevision, generation } = input;
  const sessionId = client.mobileDeviceEventSessionId;
  const workspace = client.state.workspaceBindingId;
  if (input.approved !== true || !sessionId || !workspace || workspace !== client.state.policy?.workspaceBindingId
    || lifetime.aborted || appState.currentState !== "active") {
    throw new Error("mobile_device_events_unavailable");
  }
  const facade = new MobileDeviceExecutionFacade({ ownerId, storage });
  const local = new AbortController();
  const signal = AbortSignal.any(input.signal ? [local.signal, lifetime, input.signal] : [local.signal, lifetime]);
  const isAuthorized = () => !signal.aborted && appState.currentState === "active"
    && client.mobileDeviceEventSessionId === sessionId && client.state.workspaceBindingId === workspace
    && client.state.policy?.workspaceBindingId === workspace;
  const stop = () => local.abort();
  const unsubscribe = client.subscribe(() => { if (!isAuthorized()) stop(); });
  const listener = appState.addEventListener("change", state => { if (state !== "active") stop(); });
  const sink = input.sink ?? { append: gatewayEventDelivery(input, client) } satisfies MobileDeviceEventSink;
  const handle: MobileDeviceEventSyncHandle = {
    state: "running", lastAcknowledgedSequence: 0, stop,
    done: facade.subscribeEvents(taskId, {
      targetDeviceId, connectionRevision, signal, isAuthorized,
      sink: {
        async append(event, eventSignal) {
          if (event.generation !== generation) {
            throw new MobileDeviceEventProjectionError("generation_mismatch", "Approved generation differs from the Mobile journal.");
          }
          gatewayEventKind(event.kind);
          const status = await sink.append(event, eventSignal);
          if (!eventSignal?.aborted && isAuthorized()) handle.lastAcknowledgedSequence = event.sequence;
          return status;
        },
      },
    }).finally(() => {
      handle.state = "stopped";
      unsubscribe();
      listener.remove();
    }),
  };
  return handle;
}

export { gatewayEventKind };
