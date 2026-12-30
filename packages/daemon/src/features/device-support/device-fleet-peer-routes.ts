import type { IncomingMessage, ServerResponse } from "node:http";

import { DeviceLifecycleError } from "@ling-stack/core";
import { HttpError } from "../../errors.js";
import { readJsonBody } from "../../shared/request.js";
import { writePrivateJson } from "../../shared/response.js";
import { FLEET_PATH, FleetPeerUnavailable, fleetOwner, fleetSyncRequest, type DeviceFleetPeers } from "./device-fleet-peers.js";

function readRequest(request: IncomingMessage) {
  return readJsonBody(request, 8 * 1024).catch(() => {
    throw new HttpError(400, "invalid_request", "Expected a bounded JSON fleet request");
  });
}

export async function handleDeviceFleetPeerRoute(
  request: IncomingMessage, response: ServerResponse, url: URL, peers: DeviceFleetPeers,
): Promise<boolean> {
  if (!url.pathname.startsWith(FLEET_PATH + "/")) return false;
  try {
    if (request.method === "POST" && url.pathname === FLEET_PATH + "/export") {
      writePrivateJson(response, 200, peers.publish(request.headers.authorization, await readRequest(request)));
      return true;
    }
    const list = request.method === "GET" && url.pathname === FLEET_PATH + "/peers";
    const sync = request.method === "POST" && url.pathname === FLEET_PATH + "/sync";
    if (!list && !sync) return false;
    const scopes = url.searchParams.getAll("ownerScope");
    const owner = fleetOwner.safeParse(scopes[0]);
    if (scopes.length !== 1 || !owner.success) throw new HttpError(400, "invalid_owner_scope", "Expected one owner scope");
    if (list) {
      writePrivateJson(response, 200, { peers: peers.list(owner.data) });
    } else {
      const parsed = fleetSyncRequest.safeParse(await readRequest(request));
      if (!parsed.success) throw new HttpError(400, "invalid_request", "Expected only the source runtime ID");
      writePrivateJson(response, 200, await peers.sync(owner.data, parsed.data.sourceRuntimeId));
    }
    return true;
  } catch (error) {
    if (error instanceof HttpError) writePrivateJson(response, error.statusCode, { error: error.code });
    else if (error instanceof FleetPeerUnavailable) writePrivateJson(response, 502, { error: "fleet_peer_unavailable" });
    else if (error instanceof DeviceLifecycleError && error.code === "invalid_transition") {
      writePrivateJson(response, 409, { error: "fleet_snapshot_stale" });
    } else writePrivateJson(response, 500, { error: "fleet_peer_unavailable" });
    return true;
  }
}
