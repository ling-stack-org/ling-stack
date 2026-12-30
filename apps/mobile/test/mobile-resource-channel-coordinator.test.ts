import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { DeviceResourceDeliveryRecordV1 } from "@ling-stack/contracts";
import type { RemoteBindingV1 } from "@ling-stack/remote-client";

import {
  MobileResourceChannelCoordinator,
} from "../src/device/mobile-resource-channel-coordinator.ts";
import { MobileResourceChannelError } from "../src/device/mobile-resource-channel.ts";

const now = "2026-12-28T10:00:00.000Z";
const bytes = new TextEncoder().encode("coordinator resource revision one");
const nextBytes = new TextEncoder().encode("coordinator resource revision two");

const binding: RemoteBindingV1 = {
  version: 1,
  status: "active",
  gatewayId: "gateway-fixture-1",
  gatewayOrigin: "https://ling-pc.example.test",
  gatewayIdentityPublicKeyJwk: { kty: "EC", crv: "P-256", x: "x-fixture", y: "y-fixture" },
  gatewayIdentityFingerprint: "gateway-fingerprint-1",
  deviceId: "mobile-runtime-1",
  deviceKeyId: "ling.remote.device.mobile-runtime-1",
  deviceEpoch: 7,
  pairedAt: now,
  workspaceBindingId: "workspace-binding-1",
};

function storage() {
  const values = new Map<string, string>();
  return {
    values,
    backend: {
      getItem: async (key: string) => values.get(key) ?? null,
      setItem: async (key: string, value: string) => { values.set(key, value); },
      removeItem: async (key: string) => { values.delete(key); },
    },
  };
}

function delivery(deliveryId: string, revision: string, artifactBytes: Uint8Array): DeviceResourceDeliveryRecordV1 {
  const artifactDigest = `sha256:${createHash("sha256").update(artifactBytes).digest("hex")}`;
  return {
    schemaVersion: "1.0", deliveryId, resourceId: "adapter.mobile.coordinator", revision, artifactDigest,
    manifest: {
      schemaVersion: "1.0", resourceId: "adapter.mobile.coordinator", revision, kind: "adapter", version: "1.0.0",
      contractMajor: 1, publisherId: "ling-test", digest: artifactDigest,
      signature: { algorithm: "ed25519", keyId: "test-key", value: "signature" }, license: { spdxId: "Apache-2.0" },
      platforms: ["mobile"], deviceKinds: ["other"], requiredPermissions: [], dependencies: [], createdAt: now,
    },
    compatibility: { platform: "mobile", contractMajor: 1 },
    binding: { runtimeId: "mobile-runtime-1", runtimeKind: "mobile", platform: "mobile", channel: "mobile_app" },
    state: "verified", attempt: 1, createdAt: now, updatedAt: now,
  };
}

function coordinatorFixture() {
  const state = storage();
  let current: RemoteBindingV1 | undefined = binding;
  const coordinator = new MobileResourceChannelCoordinator({
    binding,
    runtimeId: "mobile-runtime-1",
    platform: "mobile",
    storage: state.backend,
    readBinding: async () => current,
  });
  return { state, coordinator, setBinding: (next: RemoteBindingV1 | undefined) => { current = next; } };
}

test("paired Mobile coordinator activates and verifies through the existing local channel", async () => {
  const { coordinator, state } = coordinatorFixture();
  const record = delivery("delivery-1", "rev-1", bytes);
  await coordinator.activate({ delivery: record, artifactBytes: bytes });
  const verification = await coordinator.verify({ delivery: record, artifactBytes: bytes });
  assert.equal(verification.runtimeId, binding.deviceId);
  assert.equal(verification.revision, record.revision);
  assert.equal([...state.values.keys()].some(key => key.includes("candidate")), false);
});

test("coordinator restart reuses AsyncStorage and rolls back the previous verified revision", async () => {
  const state = storage();
  const first = delivery("delivery-1", "rev-1", bytes);
  const second = delivery("delivery-2", "rev-2", nextBytes);
  const create = () => new MobileResourceChannelCoordinator({
    binding, runtimeId: binding.deviceId, platform: "mobile", storage: state.backend, readBinding: async () => binding,
  });
  await create().activate({ delivery: first, artifactBytes: bytes });
  await create().activate({ delivery: second, artifactBytes: nextBytes });
  const restarted = create();
  await restarted.verify({ delivery: second, artifactBytes: nextBytes });
  await restarted.rollback({ delivery: second, artifactBytes: nextBytes });
  assert.deepEqual((await restarted.verify({ delivery: first, artifactBytes: bytes })).revision, "rev-1");
});

test("binding epoch drift rejects before touching channel storage", async () => {
  const record = delivery("delivery-1", "rev-1", bytes);
  for (const operation of ["activate", "verify", "rollback"] as const) {
    const { coordinator, state, setBinding } = coordinatorFixture();
    const before = [...state.values.entries()];
    setBinding({ ...binding, deviceEpoch: binding.deviceEpoch + 1 });
    await assert.rejects(() => coordinator[operation]({ delivery: record, artifactBytes: bytes }), MobileResourceChannelError);
    assert.deepEqual([...state.values.entries()], before);
  }
});

test("revocation and unpair invalidate all later resource channel operations", async () => {
  const { coordinator } = coordinatorFixture();
  const record = delivery("delivery-1", "rev-1", bytes);
  coordinator.revoke();
  await assert.rejects(() => coordinator.activate({ delivery: record, artifactBytes: bytes }), /revoked/u);
  const second = coordinatorFixture();
  second.setBinding(undefined);
  const before = [...second.state.values.entries()];
  await assert.rejects(() => second.coordinator.verify({ delivery: record, artifactBytes: bytes }), /no longer active/u);
  assert.deepEqual([...second.state.values.entries()], before);
});

test("revocation while the durable binding read is pending fails before storage writes", async () => {
  const state = storage();
  let releaseRead: ((value: RemoteBindingV1) => void) | undefined;
  const coordinator = new MobileResourceChannelCoordinator({
    binding,
    runtimeId: binding.deviceId,
    platform: "mobile",
    storage: state.backend,
    readBinding: () => new Promise(resolve => { releaseRead = resolve; }),
  });
  const record = delivery("delivery-pending-revoke", "rev-1", bytes);
  const operation = coordinator.activate({ delivery: record, artifactBytes: bytes });
  await new Promise(resolve => setImmediate(resolve));
  coordinator.revoke();
  releaseRead!(binding);
  await assert.rejects(() => operation, /revoked/u);
  assert.equal(state.values.size, 0);
});
