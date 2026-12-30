import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { DeviceResourceDeliveryRecordV1 } from "@ling-stack/contracts";
import {
  MobileResourceChannelError,
  MobileResourceChannelExecutor,
  AsyncStorageMobileResourceChannelStorage,
} from "../src/device/mobile-resource-channel.ts";

const bytes = new TextEncoder().encode("mobile resource revision one");
const nextBytes = new TextEncoder().encode("mobile resource revision two");
const digest = (value: Uint8Array) => `sha256:${createHash("sha256").update(value).digest("hex")}`;
const now = "2026-12-28T10:00:00.000Z";

const manifest = (revision: string, artifactDigest: string) => ({
  schemaVersion: "1.0" as const, resourceId: "adapter.mobile.fixture", revision, kind: "adapter" as const,
  version: "1.0.0", contractMajor: 1 as const, publisherId: "ling-test",
  digest: artifactDigest, signature: { algorithm: "ed25519" as const, keyId: "test-key", value: "signature" },
  license: { spdxId: "Apache-2.0" }, platforms: ["mobile" as const], deviceKinds: ["other" as const],
  requiredPermissions: [], dependencies: [], createdAt: now,
});

function delivery(deliveryId: string, revision: string, artifactBytes: Uint8Array): DeviceResourceDeliveryRecordV1 {
  const artifactDigest = digest(artifactBytes);
  return {
    schemaVersion: "1.0", deliveryId, resourceId: "adapter.mobile.fixture", revision, artifactDigest,
    manifest: manifest(revision, artifactDigest), compatibility: { platform: "mobile", contractMajor: 1 },
    binding: { runtimeId: "mobile-runtime-1", runtimeKind: "mobile", platform: "mobile", channel: "mobile_app" },
    state: "verified", attempt: 1, createdAt: now, updatedAt: now,
  };
}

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

test("Mobile resource channel persists an active package and verifies byte readback", async () => {
  const state = storage();
  const executor = new MobileResourceChannelExecutor(
    { runtimeId: "mobile-runtime-1", runtimeKind: "mobile", platform: "mobile" },
    new AsyncStorageMobileResourceChannelStorage(state.backend),
  );
  const first = delivery("delivery-1", "rev-1", bytes);
  await executor.activate({ delivery: first, artifactBytes: bytes });
  assert.deepEqual(await executor.verify({ delivery: first, artifactBytes: bytes }), {
    verified: true, runtimeId: "mobile-runtime-1", runtimeKind: "mobile", resourceId: first.resourceId,
    revision: first.revision, artifactDigest: first.artifactDigest,
  });
  assert.equal(state.values.size, 2);
  assert.equal([...state.values.keys()].some(key => key.includes("candidate")), false);
});

test("Mobile resource channel restores the previous revision after restart and rollback", async () => {
  const state = storage();
  const binding = { runtimeId: "mobile-runtime-1", runtimeKind: "mobile" as const, platform: "mobile" as const };
  const first = delivery("delivery-1", "rev-1", bytes);
  const second = delivery("delivery-2", "rev-2", nextBytes);
  await new MobileResourceChannelExecutor(binding, new AsyncStorageMobileResourceChannelStorage(state.backend)).activate({ delivery: first, artifactBytes: bytes });
  await new MobileResourceChannelExecutor(binding, new AsyncStorageMobileResourceChannelStorage(state.backend)).activate({ delivery: second, artifactBytes: nextBytes });
  const restarted = new MobileResourceChannelExecutor(binding, new AsyncStorageMobileResourceChannelStorage(state.backend));
  await restarted.verify({ delivery: second, artifactBytes: nextBytes });
  await restarted.rollback({ delivery: second, artifactBytes: nextBytes });
  await restarted.verify({ delivery: first, artifactBytes: bytes });
  assert.equal([...state.values.keys()].some(key => key.endsWith("rev-2")), false);
});

test("Mobile resource channel removes bytes outside the active and previous revision window", async () => {
  const state = storage();
  const binding = { runtimeId: "mobile-runtime-1", runtimeKind: "mobile" as const, platform: "mobile" as const };
  const thirdBytes = new TextEncoder().encode("mobile resource revision three");
  const first = delivery("delivery-1", "rev-1", bytes);
  const second = delivery("delivery-2", "rev-2", nextBytes);
  const third = delivery("delivery-3", "rev-3", thirdBytes);
  const executor = new MobileResourceChannelExecutor(binding, new AsyncStorageMobileResourceChannelStorage(state.backend));
  await executor.activate({ delivery: first, artifactBytes: bytes });
  await executor.verify({ delivery: first, artifactBytes: bytes });
  await executor.activate({ delivery: second, artifactBytes: nextBytes });
  await executor.verify({ delivery: second, artifactBytes: nextBytes });
  await executor.activate({ delivery: third, artifactBytes: thirdBytes });
  await executor.verify({ delivery: third, artifactBytes: thirdBytes });
  assert.equal([...state.values.keys()].some(key => key.endsWith("rev-1")), false);
  assert.equal([...state.values.keys()].some(key => key.endsWith("rev-2")), true);
  assert.equal([...state.values.keys()].some(key => key.endsWith("rev-3")), true);
  assert.equal([...state.values.keys()].some(key => key.includes("candidate")), false);
});

test("Mobile resource channel keeps the active bytes when a revision returns after an intermediate upgrade", async () => {
  const state = storage();
  const binding = { runtimeId: "mobile-runtime-1", runtimeKind: "mobile" as const, platform: "mobile" as const };
  const first = delivery("delivery-a-1", "rev-a", bytes);
  const second = delivery("delivery-b", "rev-b", nextBytes);
  const returned = delivery("delivery-a-2", "rev-a", bytes);
  const executor = new MobileResourceChannelExecutor(binding, new AsyncStorageMobileResourceChannelStorage(state.backend));

  await executor.activate({ delivery: first, artifactBytes: bytes });
  await executor.verify({ delivery: first, artifactBytes: bytes });
  await executor.activate({ delivery: second, artifactBytes: nextBytes });
  await executor.verify({ delivery: second, artifactBytes: nextBytes });
  await executor.activate({ delivery: returned, artifactBytes: bytes });
  assert.equal([...state.values.keys()].some(key => key.endsWith("rev-a")), true);
  assert.equal([...state.values.keys()].some(key => key.endsWith("rev-b")), true);
  await executor.verify({ delivery: returned, artifactBytes: bytes });
  await executor.rollback({ delivery: returned, artifactBytes: bytes });
  await executor.verify({ delivery: second, artifactBytes: nextBytes });
});

test("Mobile resource channel rejects target and digest drift", async () => {
  const state = storage();
  const executor = new MobileResourceChannelExecutor(
    { runtimeId: "mobile-runtime-1", runtimeKind: "mobile", platform: "android", targetId: "phone-1" },
    new AsyncStorageMobileResourceChannelStorage(state.backend),
  );
  const record = { ...delivery("delivery-1", "rev-1", bytes), binding: { runtimeId: "mobile-runtime-1", runtimeKind: "mobile" as const, platform: "android" as const, channel: "mobile_app" as const, targetId: "phone-1" } };
  await executor.activate({ delivery: record, artifactBytes: bytes });
  await assert.rejects(() => executor.verify({ delivery: { ...record, binding: { ...record.binding, targetId: "phone-2" } }, artifactBytes: bytes }), MobileResourceChannelError);
  await assert.rejects(() => executor.activate({ delivery: { ...record, artifactDigest: digest(nextBytes) }, artifactBytes: bytes }), MobileResourceChannelError);
});

test("Mobile resource channel abort removes a first candidate without leaving an active pointer", async () => {
  const state = storage();
  const executor = new MobileResourceChannelExecutor(
    { runtimeId: "mobile-runtime-1", runtimeKind: "mobile", platform: "mobile" },
    new AsyncStorageMobileResourceChannelStorage(state.backend),
  );
  const record = delivery("delivery-1", "rev-1", bytes);
  await executor.activate({ delivery: record, artifactBytes: bytes });
  await executor.abortActivation({ delivery: record, artifactBytes: bytes });
  await assert.rejects(() => executor.verify({ delivery: record, artifactBytes: bytes }), MobileResourceChannelError);
});

test("Mobile resource channel ignores a stale abort without damaging a newer candidate", async () => {
  const state = storage();
  const binding = { runtimeId: "mobile-runtime-1", runtimeKind: "mobile" as const, platform: "mobile" as const };
  const first = delivery("delivery-stale-a", "rev-a", bytes);
  const second = delivery("delivery-stale-b", "rev-b", nextBytes);
  const executor = new MobileResourceChannelExecutor(binding, new AsyncStorageMobileResourceChannelStorage(state.backend));

  await executor.activate({ delivery: first, artifactBytes: bytes });
  await executor.verify({ delivery: first, artifactBytes: bytes });
  await executor.activate({ delivery: second, artifactBytes: nextBytes });
  await executor.abortActivation({ delivery: first, artifactBytes: bytes });
  await executor.verify({ delivery: second, artifactBytes: nextBytes });
  assert.equal([...state.values.keys()].some(key => key.endsWith("rev-b")), true);
});

test("Mobile resource channel isolates persisted bytes by workspace binding", async () => {
  const state = storage();
  const record = delivery("delivery-workspace-a", "rev-1", bytes);
  const first = new MobileResourceChannelExecutor(
    { runtimeId: "mobile-runtime-1", runtimeKind: "mobile", platform: "mobile", workspaceBindingId: "workspace-a" },
    new AsyncStorageMobileResourceChannelStorage(state.backend),
  );
  const second = new MobileResourceChannelExecutor(
    { runtimeId: "mobile-runtime-1", runtimeKind: "mobile", platform: "mobile", workspaceBindingId: "workspace-b" },
    new AsyncStorageMobileResourceChannelStorage(state.backend),
  );
  await first.activate({ delivery: record, artifactBytes: bytes });
  await first.verify({ delivery: record, artifactBytes: bytes });
  await assert.rejects(() => second.verify({ delivery: record, artifactBytes: bytes }), MobileResourceChannelError);
});

test("Mobile resource channel verifies the installed bytes instead of a retained candidate copy", async () => {
  const state = storage();
  const executor = new MobileResourceChannelExecutor(
    { runtimeId: "mobile-runtime-1", runtimeKind: "mobile", platform: "mobile", workspaceBindingId: "workspace-a" },
    new AsyncStorageMobileResourceChannelStorage(state.backend),
  );
  const record = delivery("delivery-readback", "rev-1", bytes);
  await executor.activate({ delivery: record, artifactBytes: bytes });
  const byteKey = [...state.values.keys()].find(key => key.endsWith("rev-1"));
  assert.ok(byteKey);
  state.values.set(byteKey, encodeBase64ForTest(new TextEncoder().encode("tampered installed bytes")));
  await assert.rejects(() => executor.verify({ delivery: record, artifactBytes: bytes }), /readback digest/u);
});

test("repeating an activation for the same revision preserves rollback to the previous revision", async () => {
  const state = storage();
  const binding = { runtimeId: "mobile-runtime-1", runtimeKind: "mobile" as const, platform: "mobile" as const, workspaceBindingId: "workspace-a" };
  const first = delivery("delivery-repeat-1", "rev-1", bytes);
  const second = delivery("delivery-repeat-2", "rev-2", nextBytes);
  const executor = new MobileResourceChannelExecutor(binding, new AsyncStorageMobileResourceChannelStorage(state.backend));
  await executor.activate({ delivery: first, artifactBytes: bytes });
  await executor.verify({ delivery: first, artifactBytes: bytes });
  await executor.activate({ delivery: second, artifactBytes: nextBytes });
  await executor.verify({ delivery: second, artifactBytes: nextBytes });
  await executor.activate({ delivery: second, artifactBytes: nextBytes });
  await executor.rollback({ delivery: second, artifactBytes: nextBytes });
  await executor.verify({ delivery: first, artifactBytes: bytes });
});

function encodeBase64ForTest(value: Uint8Array): string {
  return Buffer.from(value).toString("base64");
}
