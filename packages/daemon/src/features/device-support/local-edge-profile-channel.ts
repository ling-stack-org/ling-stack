import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

import { isDeviceProfileV1, type DeviceResourceDeliveryRecordV1 } from "@ling-stack/contracts";
import type { DeviceResourceChannelExecutorV1, DeviceResourceChannelVerificationV1, DeviceResourceRegistry, DeviceResourceDeliveryManager, DeviceLifecycleManager, EdgeRuntimeManager } from "@ling-stack/core";

import { createLocalEdgeProfileUpgrade } from "./local-edge-profile-upgrade.js";
import type { DeviceRuntimeUpgradeExecutorRegistry } from "./device-runtime-upgrade-routes.js";
import type { DeviceResourceChannelExecutorRegistry } from "./device-resource-routes.js";

export interface LocalEdgeProfileConfig {
  readonly runtimeId: string;
  readonly ownerScope: string;
  readonly publicKeyFingerprint: string;
  readonly runtimeEpoch: number;
  readonly allowedLicenseSpdxIds: readonly string[];
}

export function createLocalEdgeProfileChannel(
  config: unknown, databasePath: string, edge: EdgeRuntimeManager, registry: DeviceResourceRegistry,
  deliveries: DeviceResourceDeliveryManager, lifecycle: DeviceLifecycleManager,
): DeviceResourceChannelExecutorRegistry & { upgrades: DeviceRuntimeUpgradeExecutorRegistry } {
  if (!isRecord(config) || !hasOnlyKeys(config, ["runtimeId", "ownerScope", "publicKeyFingerprint", "runtimeEpoch", "allowedLicenseSpdxIds"])) {
    throw new Error("Invalid local Edge profile binding");
  }
  const pin = config as unknown as LocalEdgeProfileConfig;
  if ([pin.runtimeId, pin.ownerScope, pin.publicKeyFingerprint].some(field => typeof field !== "string" || !field.length || field.length > 256 || field.trim() !== field)
    || !Number.isSafeInteger(pin.runtimeEpoch) || pin.runtimeEpoch < 1 || !Array.isArray(pin.allowedLicenseSpdxIds)
    || !pin.allowedLicenseSpdxIds.length || pin.allowedLicenseSpdxIds.length > 128
    || pin.allowedLicenseSpdxIds.some(id => typeof id !== "string" || !id.length || id.length > 128 || id.trim() !== id)
    || new Set(pin.allowedLicenseSpdxIds).size !== pin.allowedLicenseSpdxIds.length) {
    throw new Error("Local Edge profile binding needs an enrolled identity, epoch and allowed licenses");
  }
  const binding = { runtimeId: pin.runtimeId, ownerScope: pin.ownerScope, publicKeyFingerprint: pin.publicKeyFingerprint,
    runtimeEpoch: pin.runtimeEpoch, allowedLicenseSpdxIds: [...pin.allowedLicenseSpdxIds] };
  const assertEnrolled = () => {
    const record = edge.assertDispatchable(binding.runtimeId);
    const { identity } = record;
    if (identity.ownerScope !== binding.ownerScope || identity.publicKeyFingerprint !== binding.publicKeyFingerprint
      || identity.runtimeEpoch !== binding.runtimeEpoch) throw new Error("Local Edge enrollment differs from its startup binding");
    return record;
  };
  const run = (command: string, delivery: DeviceResourceDeliveryRecordV1, bytes?: Uint8Array, previous?: string) => {
    const identity = command === "discard" ? undefined : assertEnrolled().identity;
    if (bytes && bytes.length > 256 * 1024) throw new Error("Edge profile exceeds 256 KiB");
    const args = [fileURLToPath(new URL("./local-edge-profile-worker.js", import.meta.url)), databasePath,
      command, delivery.deliveryId, JSON.stringify(binding), identity?.kind ?? "", ...(previous ? [previous] : [])];
    return new Promise<string>((resolve, reject) => {
      const child = execFile(process.execPath, args, { timeout: 10_000, killSignal: "SIGKILL", maxBuffer: 512 * 1024,
        env: { ELECTRON_RUN_AS_NODE: "1", ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) } },
      (error, stdout, stderr) => {
        if (error) {
          const detail = /^(?:Error|TypeError|SyntaxError): ([^\r\n]+)/m.exec(stderr)?.[1];
          reject(new Error(detail ?? "Local Edge profile process failed", { cause: error }));
        } else resolve(stdout);
      });
      child.stdin!.on("error", reject);
      child.stdin!.end(bytes);
    });
  };
  async function readActive(delivery: DeviceResourceDeliveryRecordV1) {
    const profile: unknown = JSON.parse(await run("read", delivery));
    assertEnrolled();
    const current = registry.read(delivery.resourceId);
    if (current?.state !== "active" || current.manifest.revision !== delivery.revision
      || current.manifest.digest !== delivery.artifactDigest || !registry.verifySignature(delivery.manifest)) {
      throw new Error("Edge profile resource or publisher is inactive");
    }
    if (!isDeviceProfileV1(profile)) throw new Error("Local Edge process returned an invalid device profile");
    return profile;
  }
  async function readPrevious(delivery: DeviceResourceDeliveryRecordV1) {
    const current = registry.read(delivery.resourceId);
    const previous = current?.previousRevision && registry.store.readRevision(delivery.resourceId, current.previousRevision);
    if (!previous || !registry.verifySignature(previous.manifest)) throw new Error("Previous Edge profile signature could not be verified");
    const result: { deliveryId?: unknown; profile?: unknown } = JSON.parse(await run("previous", delivery, undefined, previous.manifest.revision));
    assertEnrolled();
    if (typeof result.deliveryId !== "string" || !isDeviceProfileV1(result.profile) || !registry.verifySignature(previous.manifest)) {
      throw new Error("Previous Edge profile lacks verified installation evidence");
    }
    return { deliveryId: result.deliveryId, profile: result.profile };
  }
  const executor: DeviceResourceChannelExecutorV1 = {
    async activate({ delivery, artifactBytes }) { await run("install", delivery, artifactBytes); },
    async verify({ delivery }) {
      const proof: DeviceResourceChannelVerificationV1 = JSON.parse(await run("verify", delivery));
      assertEnrolled();
      return proof;
    },
    async abortActivation({ delivery }) { await run("discard", delivery); },
    async rollback({ delivery }) { await readPrevious(delivery); },
    readActiveProfile: readActive,
  };
  const upgrade = createLocalEdgeProfileUpgrade(deliveries, lifecycle, { executor, readActive, readPrevious, enrolled: assertEnrolled });
  return {
    get: (id, kind, resourceKind) => id === binding.runtimeId && kind === "edge"
      && (resourceKind === undefined || resourceKind === "profile") ? executor : undefined,
    upgrades: { get: (id, kind, resourceKind) => id === binding.runtimeId && kind === "edge"
      && (resourceKind === undefined || resourceKind === "profile") ? upgrade : undefined },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = new Set(allowed);
  return Object.keys(value).every(key => keys.has(key));
}
