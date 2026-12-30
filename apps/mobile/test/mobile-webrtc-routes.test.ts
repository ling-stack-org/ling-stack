import assert from "node:assert/strict";
import test from "node:test";
import type { RemoteWebRtcProfileV1 } from "@ling-stack/contracts";
import { createInitialRemoteClientState, type RemoteSessionClient } from "@ling-stack/remote-client";
import { directWebRtcRouteMetadataDigestV1, turnWebRtcRouteMetadataDigestV1 } from "@ling-stack/remote-protocol";
import { mobileWebRtcRoutes } from "../src/remote/webrtc-routes.ts";

function setup(stunUrls: string[] = [], turnUrls: string[] = [], abortAt?: "profile" | "connection" | "control" | "lease" | "session") {
  const lifetime = new AbortController();
  const log: string[] = [];
  function record(stage: string) {
    log.push(stage);
    if (stage === abortAt) lifetime.abort();
  }
  const profile = {
    stunUrls, turnUrls, server: { serverId: "pinned" },
    pcEnrollment: { peerId: "pc" }, mobileEnrollment: { peerId: "mobile", peerEpoch: 2 },
  } as unknown as RemoteWebRtcProfileV1;
  const client: Parameters<ReturnType<typeof mobileWebRtcRoutes>>[0] = {
    state: { ...createInitialRemoteClientState(), connection: "connected" },
    async readPairedWebRtcProfile() { record("profile"); return profile; },
    async connectOwnerReceiptControl(options) {
      assert.equal(options.signal, lifetime.signal);
      assert.equal(options.pinnedIdentity, profile.server);
      assert.equal(options.peerEpoch, 2);
      assert.equal(options.peerId, "mobile");
      record("control");
      return {
        async requestRouteLease(input: { kind: string; routeMetadataDigest: string }) {
          assert.equal(input.routeMetadataDigest, input.kind === "turn_relay"
            ? turnWebRtcRouteMetadataDigestV1(turnUrls) : directWebRtcRouteMetadataDigestV1(stunUrls));
          record("lease");
          return { routeId: input.kind };
        },
        async createSignalingSession(input: { routeId: string; responderPeerId: string }) {
          assert.equal(input.responderPeerId, "pc");
          record("session");
          return { sessionId: "session-" + input.routeId };
        },
        async close() { record("close"); },
      } as unknown as Awaited<ReturnType<RemoteSessionClient["connectOwnerReceiptControl"]>>;
    },
  };
  const routes = mobileWebRtcRoutes(async () => {
    record("connection");
    return () => { throw new Error("native connection belongs to the selected route"); };
  });
  return { routes, client, log, signal: lifetime.signal };
}

test("a host-only profile creates a LAN lease lazily and refreshes it on reconnect", async () => {
  const { routes, client, log, signal } = setup();
  const reconnecting = { ...client, state: createInitialRemoteClientState() };
  assert.deepEqual(await routes(reconnecting, signal), []);
  const factories = await routes(client, signal);
  assert.equal(factories.length, 1);
  assert.deepEqual(log, ["profile"]);
  const first = await factories[0](signal);
  assert.equal(first?.lease.routeId, "lan_direct");
  assert.deepEqual(first?.stunUrls, []);
  await first?.client.close();
  const second = await (await routes(reconnecting, signal))[0](signal);
  assert.notEqual(first?.client, second?.client);
  assert.equal(log.filter(stage => stage === "lease").length, 2);
  assert.equal(log.filter(stage => stage === "profile").length, 1);
  await second?.client.close();
});

test("the TURN candidate has its own control and digest and never includes STUN", async () => {
  const { routes, client, log, signal } = setup(["stun:localhost:3478"], ["turns:localhost:443?transport=tcp"]);
  const [direct, relay] = await routes(client, signal);
  const first = await direct(signal);
  assert.equal(first?.lease.routeId, "cross_network_direct");
  assert.equal(first?.turnUrls, undefined);
  assert.deepEqual(log, ["profile", "connection", "control", "lease", "session"]);
  await first?.client.close();
  const second = await relay(signal);
  assert.equal(second?.lease.routeId, "turn_relay");
  assert.equal(second?.stunUrls, undefined);
  assert.notEqual(first?.client, second?.client);
  assert.deepEqual(second?.turnUrls, ["turns:localhost:443?transport=tcp"]);
  await second?.client.close();
});

const stages = ["profile", "connection", "control", "lease", "session"] as const;
for (const stage of stages) {
  test(`aborting after ${stage} stops mobile signaling and releases acquired control`, async () => {
    const { routes, client, log, signal } = setup([], [], stage);
    await assert.rejects(async () => {
      const candidates = await routes(client, signal);
      await candidates[0](signal);
    }, { name: "AbortError" });
    const completed = stages.slice(0, stages.indexOf(stage) + 1);
    assert.deepEqual(log, completed.includes("control") ? [...completed, "close"] : completed);
  });
}
