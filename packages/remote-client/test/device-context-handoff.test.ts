import assert from "node:assert/strict";
import test from "node:test";
import type { DeviceContextRuntimeHandoffV1 } from "@ling-stack/contracts";
import {
  RemoteDeviceContextHandoffError,
  RemoteDeviceContextHandoffQueue,
  runtimeHandoffPayloadDigest,
  type RemoteDeviceContextHandoffStore,
} from "../dist/index.js";

class MemoryHandoffStore implements RemoteDeviceContextHandoffStore {
  readonly entries = new Map<string, DeviceContextRuntimeHandoffV1>();
  async list(): Promise<readonly DeviceContextRuntimeHandoffV1[]> { return [...this.entries.values()]; }
  async write(handoff: DeviceContextRuntimeHandoffV1): Promise<void> { this.entries.set(handoff.handoffId, structuredClone(handoff)); }
  async remove(handoffId: string): Promise<void> { this.entries.delete(handoffId); }
}

function handoff(overrides: Partial<Omit<DeviceContextRuntimeHandoffV1, "payloadDigest">> = {}): DeviceContextRuntimeHandoffV1 {
  const base = {
    schemaVersion: "1.0" as const,
    handoffId: "handoff-1",
    sourceRuntimeId: "pc-1",
    targetRuntimeId: "mobile-1",
    createdAt: "2026-12-27T10:00:00.000Z",
    expiresAt: "2026-12-27T10:05:00.000Z",
    contextPack: {
      schemaVersion: "1.0" as const, id: "context-1", revision: "r1", goal: "read device", provider: "model" as const,
      targetDeviceIds: ["device-1"], ownerBindings: [{ ownerKind: "mobile" as const, ownerId: "mobile-1", targetDeviceIds: ["device-1"] }],
      relationships: [], capabilitySnapshots: [], facts: [], policyRefs: [], safetyRefs: [], evidenceRefs: [],
      budget: { maxTokens: 100, maxBytes: 10_000, usedTokens: 1, usedBytes: 4 }, builtAt: "2026-12-27T10:00:00.000Z", sourceDigest: "sha256:input",
    },
    plan: {
      schemaVersion: "1.0" as const, planId: "plan-1", contextPackId: "context-1", provider: "model" as const, revision: "r1",
      state: "succeeded" as const, inputDigest: "sha256:plan", evidenceRefs: [], createdAt: "2026-12-27T10:00:00.000Z", updatedAt: "2026-12-27T10:00:00.000Z",
    },
  } satisfies Omit<DeviceContextRuntimeHandoffV1, "payloadDigest">;
  const unsigned = { ...base, ...overrides };
  return { ...unsigned, payloadDigest: runtimeHandoffPayloadDigest(unsigned) };
}

test("offline context handoff queue verifies digest, target, ordering, and idempotent staging", async () => {
  const store = new MemoryHandoffStore();
  const queue = new RemoteDeviceContextHandoffQueue({ store, runtimeId: "mobile-1", now: () => "2026-12-27T10:01:00.000Z" });
  const first = handoff();
  const second = handoff({ handoffId: "handoff-2", createdAt: "2026-12-27T10:00:30.000Z" });
  await queue.stage(first);
  await queue.stage(first);
  await queue.stage(second);
  assert.equal((await queue.pending())?.handoffId, "handoff-1");
  await assert.rejects(queue.stage({ ...first, payloadDigest: `sha256:${"0".repeat(64)}` }), (error: unknown) => error instanceof RemoteDeviceContextHandoffError && error.code === "invalid");
  await assert.rejects(queue.stage(handoff({ targetRuntimeId: "edge-1" })), (error: unknown) => error instanceof RemoteDeviceContextHandoffError && error.code === "target_mismatch");
});

test("offline context handoff stays queued when import fails and is removed after durable import", async () => {
  const store = new MemoryHandoffStore();
  const queue = new RemoteDeviceContextHandoffQueue({ store, runtimeId: "mobile-1", now: () => "2026-12-27T10:01:00.000Z" });
  await queue.stage(handoff());
  await assert.rejects(queue.consume(async () => { throw new Error("target sqlite unavailable"); }), /target sqlite unavailable/);
  assert.equal((await queue.pending())?.handoffId, "handoff-1");
  assert.equal(await queue.consume(async value => value.plan.planId), "plan-1");
  assert.equal(await queue.pending(), undefined);
});

test("expired offline context handoffs are removed before import", async () => {
  const store = new MemoryHandoffStore();
  const queue = new RemoteDeviceContextHandoffQueue({ store, runtimeId: "mobile-1", now: () => "2026-12-27T10:06:00.000Z" });
  await assert.rejects(queue.stage(handoff()), (error: unknown) => error instanceof RemoteDeviceContextHandoffError && error.code === "expired");
  await store.write(handoff());
  assert.equal(await queue.pending(), undefined);
  assert.equal(store.entries.size, 0);
});

test("an offline context handoff expires at the exact expiry timestamp", async () => {
  const store = new MemoryHandoffStore();
  const queue = new RemoteDeviceContextHandoffQueue({
    store,
    runtimeId: "mobile-1",
    now: () => "2026-12-27T10:05:00.000Z",
  });
  await assert.rejects(queue.stage(handoff()), (error: unknown) => error instanceof RemoteDeviceContextHandoffError && error.code === "expired");
});

test("future offline context handoffs are rejected until their creation time", async () => {
  const store = new MemoryHandoffStore();
  const queue = new RemoteDeviceContextHandoffQueue({ store, runtimeId: "mobile-1", now: () => "2026-12-27T09:59:00.000Z" });
  await assert.rejects(queue.stage(handoff()), (error: unknown) => error instanceof RemoteDeviceContextHandoffError && error.code === "expired");
});

test("pending removes future-created handoffs already present in storage", async () => {
  const store = new MemoryHandoffStore();
  await store.write(handoff({ createdAt: "2026-12-27T10:05:00.000Z", expiresAt: "2026-12-27T10:10:00.000Z" }));
  const queue = new RemoteDeviceContextHandoffQueue({ store, runtimeId: "mobile-1", now: () => "2026-12-27T10:01:00.000Z" });
  assert.equal(await queue.pending(), undefined);
  assert.equal(store.entries.size, 0);
});
