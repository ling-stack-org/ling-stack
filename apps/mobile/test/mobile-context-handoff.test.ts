import assert from "node:assert/strict";
import test from "node:test";
import type { DeviceContextRuntimeHandoffV1 } from "@ling-stack/contracts";
import {
  runtimeHandoffPayloadDigest,
  type RemoteBindingV1,
  type RemoteContextHandoffExportInput,
} from "@ling-stack/remote-client";
import {
  clearContextHandoffStorage,
  createMobileContextHandoff,
} from "../src/remote/mobile-context-handoff.ts";

const at = "2026-12-27T10:01:00.000Z";
const later = "2026-12-27T10:02:00.000Z";
const expiresAt = "2026-12-27T10:05:00.000Z";
const handoffPrefix = "ling.device.context.handoff.v1.";

class MemoryStorage {
  readonly values = new Map<string, string>();
  readonly removedKeys: string[] = [];

  async getAllKeys(): Promise<readonly string[]> {
    return [...this.values.keys()];
  }

  async getItem(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.removedKeys.push(key);
    this.values.delete(key);
  }
}

function binding(overrides: Partial<RemoteBindingV1> = {}): RemoteBindingV1 {
  return {
    version: 1,
    status: "active",
    gatewayId: "gateway-1",
    gatewayOrigin: "https://pc.example",
    gatewayIdentityPublicKeyJwk: { kty: "EC", crv: "P-256", x: "x", y: "y" },
    gatewayIdentityFingerprint: "gateway-fp",
    deviceId: "mobile-1",
    deviceKeyId: "key-1",
    deviceEpoch: 1,
    pairedAt: "2026-12-27T09:00:00.000Z",
    workspaceBindingId: "workspace-1",
    routingRevision: 0,
    ...overrides,
  };
}

function handoff(overrides: Partial<Omit<DeviceContextRuntimeHandoffV1, "payloadDigest">> = {}): DeviceContextRuntimeHandoffV1 {
  const base = {
    schemaVersion: "1.0" as const,
    handoffId: "handoff-1",
    sourceRuntimeId: "gateway-1",
    targetRuntimeId: "mobile-1",
    createdAt: "2026-12-27T10:00:00.000Z",
    expiresAt,
    contextPack: {
      schemaVersion: "1.0" as const,
      id: "context-1",
      revision: "r1",
      goal: "read device",
      provider: "model" as const,
      targetDeviceIds: ["device-1"],
      ownerBindings: [{ ownerKind: "mobile" as const, ownerId: "mobile-1", targetDeviceIds: ["device-1"] }],
      relationships: [],
      capabilitySnapshots: [],
      facts: [],
      policyRefs: [],
      safetyRefs: [],
      evidenceRefs: [],
      budget: { maxTokens: 100, maxBytes: 10_000, usedTokens: 1, usedBytes: 4 },
      builtAt: "2026-12-27T10:00:00.000Z",
      sourceDigest: "sha256:input",
    },
    plan: {
      schemaVersion: "1.0" as const,
      planId: "plan-1",
      contextPackId: "context-1",
      provider: "model" as const,
      revision: "r1",
      state: "succeeded" as const,
      inputDigest: "sha256:plan",
      evidenceRefs: [],
      createdAt: "2026-12-27T10:00:00.000Z",
      updatedAt: "2026-12-27T10:00:00.000Z",
    },
  } satisfies Omit<DeviceContextRuntimeHandoffV1, "payloadDigest">;
  const unsigned = { ...base, ...overrides };
  return { ...unsigned, payloadDigest: runtimeHandoffPayloadDigest(unsigned) };
}

function handoffKey(storage: MemoryStorage): string {
  const key = [...storage.values.keys()].find(value => value.startsWith(handoffPrefix));
  assert.ok(key, "expected a staged handoff key");
  return key;
}

function readStored(storage: MemoryStorage, key = handoffKey(storage)): DeviceContextRuntimeHandoffV1 {
  const raw = storage.values.get(key);
  assert.ok(raw);
  return JSON.parse(raw) as DeviceContextRuntimeHandoffV1;
}

function makeClient(exported: DeviceContextRuntimeHandoffV1, options: {
  readonly onImport?: (value: DeviceContextRuntimeHandoffV1) => Promise<void> | void;
  readonly failImports?: number;
} = {}) {
  const calls: Array<{ kind: "export" | "import"; value: unknown }> = [];
  let failures = options.failImports ?? 0;
  return {
    calls,
    async exportContextHandoff(_planId: string, input: RemoteContextHandoffExportInput) {
      calls.push({ kind: "export", value: input });
      return exported;
    },
    async importContextHandoff(value: DeviceContextRuntimeHandoffV1, runtimeId: string, now: string) {
      calls.push({ kind: "import", value: { value, runtimeId, now } });
      await options.onImport?.(value);
      if (failures > 0) {
        failures -= 1;
        throw new Error("lost_ack");
      }
      return value.plan;
    },
  };
}

function create(
  storage: MemoryStorage,
  currentBinding: RemoteBindingV1,
  client: ReturnType<typeof makeClient>,
  options: { readonly now?: () => string; readonly isCurrent?: () => boolean } = {},
) {
  return createMobileContextHandoff({
    binding: currentBinding,
    client,
    readBinding: async () => currentBinding,
    isCurrent: options.isCurrent ?? (() => true),
    storage,
    now: options.now ?? (() => at),
  });
}

test("offline cold start restores a staged handoff from shared storage", async () => {
  const storage = new MemoryStorage();
  const currentBinding = binding();
  const value = handoff();
  const first = create(storage, currentBinding, makeClient(value));
  const exported = await first.export("plan-1", {
    handoffId: value.handoffId,
    sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId,
    createdAt: value.createdAt,
    expiresAt: value.expiresAt,
  });
  await first.stage(exported);

  const restarted = create(storage, currentBinding, makeClient(value));
  assert.deepEqual(await restarted.pending(), value);
});

test("handoff storage is isolated by pairing scope and clear removes every scope", async () => {
  const storage = new MemoryStorage();
  const firstBinding = binding();
  const firstValue = handoff();
  const first = create(storage, firstBinding, makeClient(firstValue));
  await first.stage(await first.export("plan-1", {
    handoffId: firstValue.handoffId, sourceRuntimeId: firstBinding.gatewayId,
    targetRuntimeId: firstBinding.deviceId, createdAt: firstValue.createdAt, expiresAt: firstValue.expiresAt,
  }));

  const variants = [
    { workspaceBindingId: "workspace-2" },
    { gatewayId: "gateway-2" },
    { deviceEpoch: 2 },
    { gatewayIdentityFingerprint: "different-fp" },
    { routingRevision: 1 },
  ];
  for (const variant of variants) {
    const candidateBinding = binding(variant);
    const candidate = create(storage, candidateBinding, makeClient(firstValue));
    assert.equal(await candidate.pending(), undefined);
  }

  const secondBinding = binding({ workspaceBindingId: "workspace-2" });
  const secondValue = handoff({ handoffId: "handoff-2" });
  const second = create(storage, secondBinding, makeClient(secondValue));
  await second.stage(await second.export("plan-1", {
    handoffId: secondValue.handoffId, sourceRuntimeId: secondBinding.gatewayId,
    targetRuntimeId: secondBinding.deviceId, createdAt: secondValue.createdAt, expiresAt: secondValue.expiresAt,
  }));
  await storage.setItem("ling.mobile.other.v1.keep", "keep");
  await clearContextHandoffStorage(storage);
  assert.deepEqual([...storage.values], [["ling.mobile.other.v1.keep", "keep"]]);
});

test("revoked bindings and stale current checks fail closed for every operation", async () => {
  const revokedBinding = binding({ status: "revoked" });
  const revokedValue = handoff();
  const revoked = create(new MemoryStorage(), revokedBinding, makeClient(revokedValue));
  await assert.rejects(revoked.pending(), /context_handoff_unavailable/u);
  await assert.rejects(revoked.export("plan-1", {
    handoffId: revokedValue.handoffId, sourceRuntimeId: revokedBinding.gatewayId,
    targetRuntimeId: revokedBinding.deviceId, createdAt: revokedValue.createdAt, expiresAt: revokedValue.expiresAt,
  }), /context_handoff_unavailable/u);
  await assert.rejects(revoked.stage(revokedValue), /invalid_context_handoff_source/u);
  await assert.rejects(revoked.consume(), /context_handoff_unavailable/u);

  let current = true;
  const storage = new MemoryStorage();
  const activeBinding = binding();
  const value = handoff();
  const stale = create(storage, activeBinding, makeClient(value), { isCurrent: () => current });
  const exported = await stale.export("plan-1", {
    handoffId: value.handoffId, sourceRuntimeId: activeBinding.gatewayId,
    targetRuntimeId: activeBinding.deviceId, createdAt: value.createdAt, expiresAt: value.expiresAt,
  });
  current = false;
  await assert.rejects(stale.pending(), /context_handoff_unavailable/u);
  await assert.rejects(stale.export("plan-1", {
    handoffId: value.handoffId, sourceRuntimeId: activeBinding.gatewayId,
    targetRuntimeId: activeBinding.deviceId, createdAt: value.createdAt, expiresAt: value.expiresAt,
  }), /context_handoff_unavailable/u);
  await assert.rejects(stale.stage(exported), /context_handoff_unavailable/u);
  await assert.rejects(stale.consume(), /context_handoff_unavailable/u);
});

test("staging accepts only the authenticated export object and rejects tampering", async () => {
  const storage = new MemoryStorage();
  const currentBinding = binding();
  const value = handoff();
  const wrapper = create(storage, currentBinding, makeClient(value));
  const exported = await wrapper.export("plan-1", {
    handoffId: value.handoffId, sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId, createdAt: value.createdAt, expiresAt: value.expiresAt,
  });
  await assert.rejects(wrapper.stage(structuredClone(exported)), /invalid_context_handoff_source/u);
  const forgedUnsigned = { ...value, contextPack: { ...value.contextPack, goal: "forged" } };
  const forged = { ...forgedUnsigned, payloadDigest: runtimeHandoffPayloadDigest(forgedUnsigned) };
  await assert.rejects(wrapper.stage(forged), /invalid_context_handoff_source/u);

  await wrapper.stage(exported);
  const key = handoffKey(storage);
  await storage.setItem(key, JSON.stringify({ ...exported, contextPack: { ...exported.contextPack, goal: "tampered" } }));
  await assert.rejects(wrapper.pending(), /context runtime handoff digest does not match the payload/u);

  const directionalStorage = new MemoryStorage();
  const directionalValue = handoff({ sourceRuntimeId: "gateway-other" });
  const directional = create(directionalStorage, currentBinding, makeClient(directionalValue));
  const directionalExport = await directional.export("plan-1", {
    handoffId: directionalValue.handoffId, sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId, createdAt: directionalValue.createdAt, expiresAt: directionalValue.expiresAt,
  });
  await assert.rejects(directional.stage(directionalExport), /invalid_context_handoff_source/u);
  const valid = handoff({ handoffId: "directional-valid" });
  const validWrapper = create(directionalStorage, currentBinding, makeClient(valid));
  await validWrapper.stage(await validWrapper.export("plan-1", {
    handoffId: valid.handoffId, sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId, createdAt: valid.createdAt, expiresAt: valid.expiresAt,
  }));
  const validKey = handoffKey(directionalStorage);
  const wrongDirectionUnsigned = { ...valid, sourceRuntimeId: currentBinding.deviceId, targetRuntimeId: currentBinding.gatewayId };
  await directionalStorage.setItem(validKey, JSON.stringify({
    ...wrongDirectionUnsigned,
    payloadDigest: runtimeHandoffPayloadDigest(wrongDirectionUnsigned),
  }));
  await assert.rejects(directional.pending(), /invalid_context_handoff/u);
});

test("expired handoffs are rejected on stage and cleaned on pending", async () => {
  const storage = new MemoryStorage();
  const currentBinding = binding();
  const expired = handoff({ expiresAt: at });
  const wrapper = create(storage, currentBinding, makeClient(expired));
  const exported = await wrapper.export("plan-1", {
    handoffId: expired.handoffId, sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId, createdAt: expired.createdAt, expiresAt: expired.expiresAt,
  });
  await assert.rejects(wrapper.stage(exported), /context runtime handoff has expired/u);

  const live = handoff();
  const liveWrapper = create(storage, currentBinding, makeClient(live));
  await liveWrapper.stage(await liveWrapper.export("plan-1", {
    handoffId: live.handoffId, sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId, createdAt: live.createdAt, expiresAt: live.expiresAt,
  }));
  const key = handoffKey(storage);
  const expiredInStorage = handoff({ expiresAt: at });
  await storage.setItem(key, JSON.stringify(expiredInStorage));
  assert.equal(await liveWrapper.pending(), undefined);
  assert.equal(storage.values.has(key), false);
});

test("consume checks the expected digest and preserves records when acknowledgement changes", async () => {
  const storage = new MemoryStorage();
  const currentBinding = binding();
  const value = handoff();
  const client = makeClient(value);
  const wrapper = create(storage, currentBinding, client);
  await wrapper.stage(await wrapper.export("plan-1", {
    handoffId: value.handoffId, sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId, createdAt: value.createdAt, expiresAt: value.expiresAt,
  }));
  await assert.rejects(wrapper.consume(at, "sha256:" + "0".repeat(64)), /context_handoff_changed/u);
  assert.equal(client.calls.filter(call => call.kind === "import").length, 0);

  let mutated: DeviceContextRuntimeHandoffV1 | undefined;
  const mutationStorage = new MemoryStorage();
  const mutationValue = handoff({ handoffId: "handoff-mutation" });
  const mutationClient = makeClient(mutationValue, {
    onImport: async () => {
      const key = handoffKey(mutationStorage);
      mutated = handoff({ handoffId: mutationValue.handoffId, expiresAt: "2026-12-27T10:06:00.000Z" });
      await mutationStorage.setItem(key, JSON.stringify(mutated));
    },
  });
  const mutationWrapper = create(mutationStorage, currentBinding, mutationClient);
  await mutationWrapper.stage(await mutationWrapper.export("plan-1", {
    handoffId: mutationValue.handoffId, sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId, createdAt: mutationValue.createdAt, expiresAt: mutationValue.expiresAt,
  }));
  await assert.rejects(mutationWrapper.consume(), /context_handoff_changed/u);
  assert.ok(mutated);
  assert.deepEqual(await mutationWrapper.pending(), mutated);
});

test("concurrent consume calls delete once, keep other scopes, and retry after a lost acknowledgement", async () => {
  const storage = new MemoryStorage();
  const currentBinding = binding();
  const first = handoff({ handoffId: "handoff-first" });
  const second = handoff({ handoffId: "handoff-second", createdAt: "2026-12-27T10:00:30.000Z" });
  let releaseImport: (() => void) | undefined;
  const importGate = new Promise<void>(resolve => { releaseImport = resolve; });
  const client = makeClient(first, { onImport: async () => importGate });
  const wrapper = create(storage, currentBinding, client);
  await wrapper.stage(await wrapper.export("plan-1", {
    handoffId: first.handoffId, sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId, createdAt: first.createdAt, expiresAt: first.expiresAt,
  }));
  const secondWrapper = create(storage, currentBinding, makeClient(second));
  await secondWrapper.stage(await secondWrapper.export("plan-1", {
    handoffId: second.handoffId, sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId, createdAt: second.createdAt, expiresAt: second.expiresAt,
  }));
  const foreignStorage = new MemoryStorage();
  const foreignBinding = binding({ workspaceBindingId: "workspace-foreign" });
  const foreignValue = handoff({ handoffId: "handoff-foreign" });
  const foreign = create(foreignStorage, foreignBinding, makeClient(foreignValue));
  await foreign.stage(await foreign.export("plan-1", {
    handoffId: foreignValue.handoffId, sourceRuntimeId: foreignBinding.gatewayId,
    targetRuntimeId: foreignBinding.deviceId, createdAt: foreignValue.createdAt, expiresAt: foreignValue.expiresAt,
  }));
  const foreignKey = handoffKey(foreignStorage);
  await storage.setItem(foreignKey, foreignStorage.values.get(foreignKey)!);
  await storage.setItem("ling.mobile.other.v1.keep", "keep");

  const pending = await Promise.all([wrapper.pending(), wrapper.pending()]);
  assert.deepEqual(pending, [first, first]);
  const consumes = [wrapper.consume(), wrapper.consume()];
  await new Promise(resolve => setImmediate(resolve));
  releaseImport?.();
  assert.deepEqual(await Promise.all(consumes), [first.plan, first.plan]);
  assert.equal(storage.removedKeys.filter(key => key.includes(encodeURIComponent(first.handoffId))).length, 1);
  assert.equal((await wrapper.pending())?.handoffId, second.handoffId);
  assert.equal(storage.values.get("ling.mobile.other.v1.keep"), "keep");
  assert.ok(storage.values.has(foreignKey));

  const retryStorage = new MemoryStorage();
  const retryValue = handoff({ handoffId: "handoff-retry" });
  const retryClient = makeClient(retryValue, { failImports: 1 });
  const retry = create(retryStorage, currentBinding, retryClient);
  await retry.stage(await retry.export("plan-1", {
    handoffId: retryValue.handoffId, sourceRuntimeId: currentBinding.gatewayId,
    targetRuntimeId: currentBinding.deviceId, createdAt: retryValue.createdAt, expiresAt: retryValue.expiresAt,
  }));
  await assert.rejects(retry.consume(), /lost_ack/u);
  assert.equal((await retry.pending())?.handoffId, retryValue.handoffId);
  assert.deepEqual(await retry.consume(), retryValue.plan);
  assert.equal(retryStorage.values.size, 0);
});
