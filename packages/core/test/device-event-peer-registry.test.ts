import assert from "node:assert/strict";
import test from "node:test";

import {
  AuthenticatedDeviceEventPeerDeliveryRuntimeRegistry,
  DeviceEventPeerDeliveryRuntime,
  DeviceEventPeerProjectionManager,
  InMemoryDeviceEventPeerDeliveryStateStore,
} from "../dist/index.js";

const streamId = "edge:runtime-registry";

function runtime() {
  return new DeviceEventPeerDeliveryRuntime({
    deliveryId: "delivery-registry-1",
    projectionId: "projection-registry-1",
    targetPeerId: "mobile-registry-1",
    sourceOwnerKind: "edge",
    sourceOwnerId: "edge-registry-1",
    streamId,
    source: {
      read: (id: string, afterSequence: number) => ({
        streamId: id,
        generation: 1,
        events: [],
        nextSequence: afterSequence,
        hasMore: false,
      }),
      snapshot: () => undefined,
    },
    projection: new DeviceEventPeerProjectionManager(),
    stateStore: new InMemoryDeviceEventPeerDeliveryStateStore(),
  });
}

test("authenticated peer delivery registry fences lookups by credential and expiry", () => {
  let now = "2026-11-30T12:00:00.000Z";
  const registry = new AuthenticatedDeviceEventPeerDeliveryRuntimeRegistry({ now: () => now });
  const delivery = runtime();
  const entry = registry.register({
    deliveryId: "delivery-registry-1",
    runtime: delivery,
    credential: "peer-secret",
    expiresAt: "2026-11-30T12:01:00.000Z",
  });
  assert.equal(entry.credentialFingerprint.length, 64);
  assert.equal(registry.get("delivery-registry-1"), delivery);
  assert.equal(registry.getAuthenticated("delivery-registry-1", "peer-secret"), delivery);
  assert.equal(registry.acceptsCredential("Bearer peer-secret"), true);
  assert.equal(registry.acceptsCredential("Bearer wrong-secret"), false);
  assert.equal(registry.acceptsCredential("peer-secret"), false);
  assert.equal(registry.getAuthenticated("delivery-registry-1", "wrong-secret"), undefined);
  now = "2026-11-30T12:02:00.000Z";
  assert.equal(registry.get("delivery-registry-1"), undefined);
  assert.equal(registry.getAuthenticated("delivery-registry-1", "peer-secret"), undefined);
});

test("registry rejects duplicate delivery registrations", () => {
  const registry = new AuthenticatedDeviceEventPeerDeliveryRuntimeRegistry();
  registry.register({ deliveryId: "delivery-registry-1", runtime: runtime(), credential: "peer-secret" });
  assert.throws(
    () => registry.register({ deliveryId: "delivery-registry-1", runtime: runtime(), credential: "peer-secret-2" }),
    { code: "duplicate_delivery" },
  );
});
