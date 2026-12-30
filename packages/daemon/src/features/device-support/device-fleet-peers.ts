import { randomUUID } from "node:crypto";
import { z } from "zod";

import { isDeviceLifecycleFleetSnapshotV1 } from "@ling-stack/contracts";
import { SqliteDeviceLifecycleFleetStore, type DeviceLifecycleManager } from "@ling-stack/core";
import { HttpError } from "../../errors.js";
import { daemonRequestIsAuthorized } from "../../server/request-auth.js";
import { privateCredentialFingerprint, readPrivateDeviceFile } from "./private-device-file.js";

export const FLEET_PATH = "/device-support/lifecycle/fleet";
export class FleetPeerUnavailable extends Error {}
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const identifier = z.string().min(1).max(256).refine(value => value === value.trim() && !value.includes("\0"));
export const fleetOwner = z.string().min(1).max(512).refine(value => value === value.trim() && !value.includes("\0"));
export const fleetSyncRequest = z.strictObject({ sourceRuntimeId: identifier });
const exportRequest = z.strictObject({
  schemaVersion: z.literal("1.0"), requestId: z.uuid(),
  sourceRuntimeId: identifier, targetRuntimeId: identifier, ownerScope: fleetOwner,
});
const binding = {
  runtimeId: identifier, ownerScope: fleetOwner, credentialFile: z.string().min(1).max(4096),
  expiresAt: z.iso.datetime({ offset: true }),
};
const configuration = z.strictObject({
  runtimeId: identifier,
  peers: z.array(z.discriminatedUnion("mode", [
    z.strictObject({ ...binding, mode: z.literal("publish") }),
    z.strictObject({ ...binding, mode: z.literal("pull"), baseUrl: z.string().min(1).max(4096) }),
  ])).min(1).max(64),
});

function exportEndpoint(baseUrl: string): string {
  const endpoint = new URL(baseUrl);
  const loopback = ["127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (!(endpoint.protocol === "https:" || (endpoint.protocol === "http:" && loopback))
    || endpoint.username || endpoint.password || endpoint.search || endpoint.hash
    || !/^\/device-support\/?$/.test(endpoint.pathname)) throw new Error("Invalid fleet peer endpoint");
  endpoint.pathname = FLEET_PATH + "/export";
  return endpoint.href;
}

function readPeers(path: string, managementToken?: string) {
  if (!managementToken) throw new Error("Fleet peers require authenticated Daemon management");
  const parsed = configuration.safeParse(JSON.parse(readPrivateDeviceFile(path, 64 * 1024)));
  if (!parsed.success) throw new Error("Invalid fleet peer configuration");
  const { runtimeId, peers } = parsed.data;
  const tokens = new Set([managementToken]);
  const bindings = new Set<string>();
  return peers.map(peer => {
    const token = readPrivateDeviceFile(peer.credentialFile, 8192).trim();
    const key = JSON.stringify([peer.mode, peer.runtimeId, peer.ownerScope]);
    if (!/^[!-~]{32,}$/.test(token) || tokens.has(token) || bindings.has(key) || peer.runtimeId === runtimeId) {
      throw new Error("Fleet peers require unique bindings and separate private credentials");
    }
    tokens.add(token);
    bindings.add(key);
    return {
      token, expiresAt: Date.parse(peer.expiresAt),
      endpoint: peer.mode === "pull" ? exportEndpoint(peer.baseUrl) : undefined,
      binding: {
        sourceRuntimeId: peer.mode === "pull" ? peer.runtimeId : runtimeId,
        targetRuntimeId: peer.mode === "pull" ? runtimeId : peer.runtimeId,
        ownerScope: peer.ownerScope,
      },
    };
  });
}

function forbidden(): never {
  throw new HttpError(403, "fleet_peer_forbidden", "No active fleet permission for this runtime and owner");
}

function enforceResponseBudget<T>(body: T): T {
  const bytes = Buffer.byteLength(JSON.stringify(body), "utf8");
  if (bytes > MAX_RESPONSE_BYTES) {
    throw new FleetPeerUnavailable("Fleet publication exceeds the response budget");
  }
  return body;
}

async function requestSnapshot(endpoint: string, token: string, request: z.infer<typeof exportRequest>) {
  const response = await fetch(endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(request),
  });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new Error("Fleet publication unavailable");
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > MAX_RESPONSE_BYTES) throw new Error("Fleet publication exceeds the response budget");
    chunks.push(chunk);
  }
  const result: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!result || typeof result !== "object" || Object.keys(result).length !== 2
    || !("requestId" in result) || result.requestId !== request.requestId || !("snapshot" in result)
    || !isDeviceLifecycleFleetSnapshotV1(result.snapshot) || result.snapshot.sourceRuntimeId !== request.sourceRuntimeId
    || result.snapshot.targetRuntimeId !== request.targetRuntimeId || result.snapshot.fleet.ownerScope !== request.ownerScope) {
    throw new Error("Fleet publication does not match the request");
  }
  return result.snapshot;
}

/** A peer token can request one owner's aggregate. Only management can initiate a pull or read the cache. */
export function createDeviceFleetPeers(configPath: string, managementToken: string | undefined, manager: DeviceLifecycleManager) {
  const peers = readPeers(configPath, managementToken);
  const store = new SqliteDeviceLifecycleFleetStore(manager);
  const publisher = (auth: unknown) => peers.find(peer => !peer.endpoint && peer.expiresAt > Date.now()
    && daemonRequestIsAuthorized(peer.token, auth));
  return {
    credentialFingerprints: () => peers.map(peer => privateCredentialFingerprint(peer.token)),
    acceptsCredential: (auth: unknown) => !!publisher(auth),
    publish(auth: unknown, input: unknown) {
      const peer = publisher(auth);
      const request = exportRequest.safeParse(input);
      if (!peer || !request.success || request.data.ownerScope !== peer.binding.ownerScope
        || request.data.sourceRuntimeId !== peer.binding.sourceRuntimeId
        || request.data.targetRuntimeId !== peer.binding.targetRuntimeId) forbidden();
      return enforceResponseBudget({ requestId: request.data.requestId, snapshot: store.publish(peer.binding) });
    },
    async sync(ownerScope: string, sourceRuntimeId: string) {
      const peer = peers.find(item => item.endpoint && item.binding.ownerScope === ownerScope
        && item.binding.sourceRuntimeId === sourceRuntimeId);
      if (!peer?.endpoint || peer.expiresAt <= Date.now()) forbidden();
      const request = { schemaVersion: "1.0" as const, requestId: randomUUID(), ...peer.binding };
      const snapshot = await requestSnapshot(peer.endpoint, peer.token, request).catch((cause: unknown) => {
        // Neither a remote error body nor a network exception belongs in the management response.
        throw new FleetPeerUnavailable("Could not refresh the peer fleet snapshot", { cause });
      });
      if (peer.expiresAt <= Date.now()) forbidden();
      return store.observe(peer.binding, snapshot);
    },
    list(ownerScope: string) {
      const observations = [];
      for (const peer of peers) {
        if (!peer.endpoint || peer.expiresAt <= Date.now() || peer.binding.ownerScope !== ownerScope) continue;
        const latest = store.latest(peer.binding);
        if (latest) observations.push(latest);
      }
      return observations;
    },
  };
}

export type DeviceFleetPeers = ReturnType<typeof createDeviceFleetPeers>;
