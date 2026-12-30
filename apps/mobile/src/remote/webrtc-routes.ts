import type { RemoteWebRtcProfileV1 } from "@ling-stack/contracts";
import type { RemoteSessionClient, RemoteWebRtcRouteFactory } from "@ling-stack/remote-client";
import {
  directWebRtcRouteMetadataDigestV1,
  turnWebRtcRouteMetadataDigestV1,
  type PairedWebRtcRouteV1,
} from "@ling-stack/remote-protocol";

type CreateConnection = PairedWebRtcRouteV1["createConnection"];
type RouteClient = Pick<RemoteSessionClient, "state" | "readPairedWebRtcProfile" | "connectOwnerReceiptControl">;

/** Keep only the pinned profile for this pairing. Leases and credentials are per attempt. */
export function mobileWebRtcRoutes(loadConnection: () => Promise<CreateConnection>) {
  let profile: RemoteWebRtcProfileV1 | undefined;
  return async (client: RouteClient, signal: AbortSignal): Promise<readonly RemoteWebRtcRouteFactory[]> => {
    signal.throwIfAborted();
    if (client.state.connection === "connected") {
      const current = await client.readPairedWebRtcProfile();
      signal.throwIfAborted();
      profile = current ?? undefined;
    }
    if (!profile) return [];
    const selected = profile;
    const direct = selected.stunUrls.length ? "cross_network_direct" : "lan_direct";
    const routes = selected.turnUrls.length ? [direct, "turn_relay"] as const : [direct] as const;
    return routes.map(kind => async lifetime => {
      lifetime.throwIfAborted();
      const createConnection = await loadConnection();
      lifetime.throwIfAborted();
      const relay = kind === "turn_relay";
      const routeMetadataDigest = relay
        ? turnWebRtcRouteMetadataDigestV1(selected.turnUrls)
        : directWebRtcRouteMetadataDigestV1(selected.stunUrls);
      const control = await client.connectOwnerReceiptControl({
        pinnedIdentity: selected.server, peerId: selected.mobileEnrollment.peerId,
        peerEpoch: selected.mobileEnrollment.peerEpoch, timeoutMs: 5_000, signal: lifetime,
      });
      try {
        lifetime.throwIfAborted();
        const lease = await control.requestRouteLease({ kind, routeMetadataDigest, ttlMs: 60_000 });
        lifetime.throwIfAborted();
        const session = await control.createSignalingSession({
          routeId: lease.routeId, responderPeerId: selected.pcEnrollment.peerId, ttlMs: 60_000,
        });
        lifetime.throwIfAborted();
        return {
          client: control, server: selected.server, pcEnrollment: selected.pcEnrollment, mobileEnrollment: selected.mobileEnrollment,
          lease, session, signal: lifetime, createConnection,
          ...(relay ? { turnUrls: selected.turnUrls } : { stunUrls: selected.stunUrls }),
        };
      } catch (error) {
        await control.close();
        throw error;
      }
    });
  };
}
