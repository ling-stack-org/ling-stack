import { isDeviceContextRuntimeHandoffV1, type DeviceContextRuntimeHandoffV1 } from "@ling-stack/contracts";
import {
  RemoteDeviceContextHandoffQueue,
  runtimeHandoffPayloadDigest,
  type RemoteBindingV1,
  type RemoteContextHandoffExportInput,
  type RemoteDeviceContextHandoffStore,
  type RemoteSessionClient,
} from "@ling-stack/remote-client";
import { mobileDeviceDigest } from "../device/mobile-device-digest.ts";

const prefix = "ling.device.context.handoff.v1.";
type Handoff = DeviceContextRuntimeHandoffV1;
interface Storage {
  getAllKeys(): Promise<readonly string[]>;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

// AsyncStorage has no compare-and-set. Keep local read/modify/write and unpair
// ordered across provider remounts without holding the writer during HTTP.
let writer = Promise.resolve();
function local<T>(operation: () => Promise<T>): Promise<T> {
  const result = writer.then(operation);
  writer = result.then(() => undefined, () => undefined);
  return result;
}

export function clearContextHandoffStorage(storage: Storage) {
  return local(async () => {
    for (const key of await storage.getAllKeys()) {
      if (key.startsWith(prefix)) await storage.removeItem(key);
    }
  });
}

function scope(binding: RemoteBindingV1 | undefined) {
  if (binding?.status !== "active" || !binding.workspaceBindingId || !binding.gatewayIdentityFingerprint) return undefined;
  return mobileDeviceDigest([binding.gatewayId, binding.gatewayIdentityFingerprint, binding.gatewayOrigin,
    binding.deviceId, binding.deviceEpoch, binding.deviceKeyId, binding.workspaceBindingId, binding.routingRevision ?? 0]);
}

function handoffStore(storage: Storage, namespace: string, binding: RemoteBindingV1): RemoteDeviceContextHandoffStore {
  const keyFor = (id: string) => namespace + encodeURIComponent(id);
  return {
    async list() {
      const entries: Handoff[] = [];
      for (const key of await storage.getAllKeys()) {
        if (!key.startsWith(namespace)) continue;
        const raw = await storage.getItem(key);
        if (!raw) continue;
        const item: unknown = JSON.parse(raw);
        if (!isDeviceContextRuntimeHandoffV1(item) || keyFor(item.handoffId) !== key
          || item.sourceRuntimeId !== binding.gatewayId || item.targetRuntimeId !== binding.deviceId) {
          throw new Error("invalid_context_handoff");
        }
        entries.push(item);
      }
      return entries;
    },
    write: item => storage.setItem(keyFor(item.handoffId), JSON.stringify(item)),
    remove: id => storage.removeItem(keyFor(id)),
  };
}

function returnToGateway(inbound: Handoff): Handoff {
  const { payloadDigest, ...payload } = inbound;
  // The original planning journal and expiry stay intact across offline retries.
  const outbound = {
    ...payload, handoffId: "return." + payloadDigest.slice("sha256:".length),
    sourceRuntimeId: inbound.targetRuntimeId, targetRuntimeId: inbound.sourceRuntimeId,
  };
  return { ...outbound, payloadDigest: runtimeHandoffPayloadDigest(outbound) };
}

export function createMobileContextHandoff(options: {
  readonly binding?: RemoteBindingV1;
  readonly client?: Pick<RemoteSessionClient, "exportContextHandoff" | "importContextHandoff">;
  readonly readBinding: () => Promise<RemoteBindingV1 | undefined>;
  readonly isCurrent: () => boolean;
  readonly storage: Storage;
  readonly now: () => string;
}) {
  const { binding, client, storage, now } = options;
  const stamp = scope(binding);
  const store = binding && stamp ? handoffStore(storage, prefix + stamp + ".", binding) : undefined;
  const queue = binding && store ? new RemoteDeviceContextHandoffQueue({ runtimeId: binding.deviceId, store, now }) : undefined;
  // A V1 digest authenticates no sender. Only stage envelopes obtained from
  // this pairing's authenticated export, never an arbitrary re-hashed file.
  const exports = new WeakMap<Handoff, string>();
  async function current() {
    if (!stamp || !binding || !client || !queue || !store || !options.isCurrent()
      || scope(await options.readBinding()) !== stamp || !options.isCurrent()) {
      throw new Error("context_handoff_unavailable");
    }
    return { client, queue, store, binding };
  }

  async function pending() {
    return local(async () => {
      const item = await (await current()).queue.pending();
      await current();
      return item;
    });
  }

  return {
    async export(planId: string, input: RemoteContextHandoffExportInput) {
      const item = await (await current()).client.exportContextHandoff(planId, input);
      await current();
      exports.set(item, item.payloadDigest);
      return item;
    },
    async stage(handoff: Handoff) {
      if (!exports.has(handoff) || exports.get(handoff) !== handoff.payloadDigest
        || handoff.sourceRuntimeId !== binding?.gatewayId) throw new Error("invalid_context_handoff_source");
      const copy = JSON.parse(JSON.stringify(handoff)) as Handoff;
      await local(async () => {
        await (await current()).queue.stage(copy);
        await current();
      });
    },
    pending,
    async consume(at?: string, expectedDigest?: string) {
      const item = await pending();
      if (!item) return undefined;
      if (expectedDigest !== undefined && item.payloadDigest !== expectedDigest) throw new Error("context_handoff_changed");
      const active = await current();
      const plan = await active.client.importContextHandoff(returnToGateway(item), active.binding.gatewayId, at ?? now());
      await local(async () => {
        const { store } = await current();
        const saved = (await store.list()).find(entry => entry.handoffId === item.handoffId);
        await current();
        if (saved && saved.payloadDigest !== item.payloadDigest) throw new Error("context_handoff_changed");
        if (saved) await store.remove(item.handoffId);
      });
      return plan;
    },
    async import(handoff: Handoff, runtimeId: string, at: string) {
      const plan = await (await current()).client.importContextHandoff(handoff, runtimeId, at);
      await current();
      return plan;
    },
  };
}
