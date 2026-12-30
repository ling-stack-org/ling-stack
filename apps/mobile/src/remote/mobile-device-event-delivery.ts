import { REMOTE_MOBILE_DEVICE_EVENT_KINDS_V1, type RemoteMobileDeviceEventV1 } from "@ling-stack/contracts";
import type { RemoteSessionClient } from "@ling-stack/remote-client";
import { remoteMobileDeviceEventSnapshot } from "@ling-stack/remote-protocol";
import type { MobileDeviceEventPeerPageSinkOptions } from "../device/mobile-device-event-peer-page-sink.ts";

export function gatewayEventKind(kind: string): RemoteMobileDeviceEventV1["kind"] {
  const allowed = REMOTE_MOBILE_DEVICE_EVENT_KINDS_V1.find(candidate => candidate === kind);
  if (!allowed) throw new Error("mobile_device_event_kind_not_allowed");
  return allowed;
}

/** Keep generation-one wire metadata identical for retries from existing outboxes. */
export function gatewayEventDelivery(
  scope: Pick<RemoteMobileDeviceEventV1, "ownerId" | "taskId" | "targetDeviceId" | "connectionRevision">,
  client: Pick<RemoteSessionClient, "appendMobileDeviceEvent">,
): MobileDeviceEventPeerPageSinkOptions["deliver"] {
  const { ownerId, taskId, targetDeviceId, connectionRevision } = scope;
  return (event, signal, storedSnapshot) => {
    const snapshot = storedSnapshot ?? (event.generation > 1 ? remoteMobileDeviceEventSnapshot(event, scope) : undefined);
    return client.appendMobileDeviceEvent({
      ownerId, taskId, targetDeviceId, connectionRevision,
      generation: event.generation, sequence: event.sequence, kind: gatewayEventKind(event.kind), occurredAt: event.occurredAt,
      ...(snapshot === undefined ? {} : { snapshot }),
    }, signal);
  };
}
