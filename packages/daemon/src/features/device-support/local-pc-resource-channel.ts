import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import {
  deviceResourceArtifactDigestV1,
  type DeviceLifecycleManager,
  type DeviceResourceDeliveryManager,
  type DeviceResourceChannelActivationInputV1,
  type DeviceResourceChannelExecutorV1,
  type DeviceResourceChannelVerificationV1,
} from "@ling-stack/core";
import type {
  DeviceLifecycleHealthRecordV1,
  DeviceResourceDeliveryBindingV1,
  DeviceResourceDeliveryRecordV1,
  DeviceResourcePlatformV1,
} from "@ling-stack/contracts";
import { isDeviceLifecycleHealthRecordV1 } from "@ling-stack/contracts";

import type { DeviceResourceChannelExecutorRegistry } from "./device-resource-routes.js";
import { abortLocalResourceRevision, installLocalResourceRevision, writeActivePointer } from "./local-resource-revision.js";
import { createPlatformRuntimeUpgradeTarget, type DevicePlatformRuntimeBrokerV1 } from "./platform-runtime-upgrade.js";
import type { DeviceRuntimeUpgradeExecutorRegistry } from "./device-runtime-upgrade-routes.js";

/**
 * Local PC package channel.
 *
 * This channel is deliberately filesystem-backed. It is the native package
 * boundary for a desktop runtime that owns a directory on the same host. The
 * daemon only writes the verified artifact and an integrity-checked pointer.
 * It never executes an entrypoint or receives credentials from the package.
 */
export interface LocalPcResourceChannelConfigV1 {
  readonly runtimeId: string;
  readonly runtimeKind: "pc";
  readonly platform: Extract<DeviceResourcePlatformV1, "pc" | "macos" | "windows" | "linux">;
  readonly rootDirectory: string;
  readonly targetId?: string;
  /** Optional absolute executable used as an independent runtime health process. */
  readonly healthCommand?: string;
  /** Arguments passed without a shell to the independent health process. */
  readonly healthArguments?: readonly string[];
  readonly healthTimeoutMs?: number;
}

interface InstalledPackagePointerV1 {
  readonly schemaVersion: "1.0";
  readonly deliveryId: string;
  readonly runtimeId: string;
  readonly runtimeKind: "pc";
  readonly platform: LocalPcResourceChannelConfigV1["platform"];
  readonly targetId?: string;
  readonly resourceId: string;
  readonly revision: string;
  readonly artifactDigest: string;
  readonly artifactFile: "artifact.bin";
  readonly previous?: InstalledPackagePointerV1;
}

export function createLocalPcResourceChannel(
  config: unknown,
  deliveries?: DeviceResourceDeliveryManager,
  lifecycle?: DeviceLifecycleManager,
): DeviceResourceChannelExecutorRegistry & { readonly upgrades?: DeviceRuntimeUpgradeExecutorRegistry } {
  const binding = parseConfig(config);
  const executor: DeviceResourceChannelExecutorV1 = {
    activate: input => activate(binding, input),
    verify: input => verify(binding, input),
    rollback: input => rollback(binding, input),
    abortActivation: input => abortActivation(binding, input),
  };
  const upgrade = deliveries === undefined || lifecycle === undefined ? undefined : createPlatformRuntimeUpgradeTarget({
    deliveries,
    broker: {
      runtimeId: binding.runtimeId,
      runtimeKind: "pc",
      platform: binding.platform,
      channel: "pc_runtime",
      executor,
      readHealth: input => readLocalPcRuntimeHealth(binding, lifecycle, input),
    } satisfies DevicePlatformRuntimeBrokerV1,
  });
  return {
    get: (runtimeId, runtimeKind, resourceKind) => runtimeId === binding.runtimeId && runtimeKind === "pc"
      && (resourceKind === undefined || resourceKind === "adapter" || resourceKind === "transport" || resourceKind === "codec")
      ? executor : undefined,
    ...(upgrade === undefined ? {} : {
      upgrades: { get: (runtimeId: string, runtimeKind: "pc", resourceKind?: string) => runtimeId === binding.runtimeId
        && runtimeKind === "pc"
        && (resourceKind === undefined || resourceKind === "adapter" || resourceKind === "transport" || resourceKind === "codec")
        ? upgrade : undefined },
    }),
  };
}

async function readLocalPcRuntimeHealth(
  binding: LocalPcResourceChannelConfigV1,
  lifecycle: DeviceLifecycleManager,
  input: Parameters<DevicePlatformRuntimeBrokerV1["readHealth"]>[0],
): Promise<import("@ling-stack/contracts").DeviceLifecycleHealthRecordV1> {
  const device = lifecycle.assertDispatchable(input.upgrade.deviceId);
  if (device.ownership.ownerScope !== input.upgrade.ownerScope) {
    throw new Error("local PC resource channel runtime owner differs from the lifecycle upgrade");
  }
  assertBinding(input.delivery.binding, binding);
  const resourceDirectory = resourcePath(binding, input.delivery.resourceId);
  const pointer = await readVerifiedRuntimePointer(resourceDirectory, input.delivery, binding);
  if (binding.healthCommand !== undefined) {
    const health = await probeLocalPcRuntimeHealth(binding, input.delivery, resourceDirectory, pointer);
    // The running probe has access to the package directory until it exits.
    await readVerifiedRuntimePointer(resourceDirectory, input.delivery, binding);
    return health;
  }
  return {
    state: "healthy",
    observedAt: new Date().toISOString(),
    quality: "good",
    runtimeVersion: input.delivery.manifest.version,
    adapterVersion: input.delivery.manifest.version,
    compatibilityKey: `pc:${binding.platform}:${input.delivery.manifest.contractMajor}`,
  };
}

async function readVerifiedRuntimePointer(
  resourceDirectory: string,
  delivery: DeviceResourceDeliveryRecordV1,
  binding: LocalPcResourceChannelConfigV1,
): Promise<InstalledPackagePointerV1> {
  const pointer = await readPointer(resourceDirectory);
  if (!pointer || !pointerMatches(pointer, delivery, binding)) {
    throw new Error("local PC resource channel active pointer does not match the lifecycle delivery");
  }
  const bytes = await readFile(join(resourceDirectory, segment(pointer.revision), pointer.artifactFile));
  if (deviceResourceArtifactDigestV1(bytes) !== pointer.artifactDigest) {
    throw new Error("local PC resource channel runtime artifact readback digest does not match the pointer");
  }
  return pointer;
}

async function activate(
  binding: LocalPcResourceChannelConfigV1,
  input: DeviceResourceChannelActivationInputV1,
): Promise<void> {
  assertBinding(input.delivery.binding, binding);
  assertArtifactDigest(input);
  const resourceDirectory = resourcePath(binding, input.delivery.resourceId);
  const revisionDirectory = join(resourceDirectory, segment(input.delivery.revision));
  const previous = await readPointer(resourceDirectory);
  await installLocalResourceRevision(resourceDirectory, revisionDirectory, pointerFor(input.delivery, binding), previous, async candidateDirectory => {
    await writeFile(join(candidateDirectory, "artifact.bin"), input.artifactBytes, { mode: 0o600, flag: "wx" });
  });
}

async function verify(
  binding: LocalPcResourceChannelConfigV1,
  input: DeviceResourceChannelActivationInputV1,
): Promise<DeviceResourceChannelVerificationV1> {
  assertBinding(input.delivery.binding, binding);
  assertArtifactDigest(input);
  const pointer = await readPointer(resourcePath(binding, input.delivery.resourceId));
  if (!pointer || !pointerMatches(pointer, input.delivery, binding)) {
    throw new Error("local PC resource channel active pointer does not match the delivery");
  }
  const bytes = await readFile(join(resourcePath(binding, input.delivery.resourceId), segment(pointer.revision), pointer.artifactFile));
  if (deviceResourceArtifactDigestV1(bytes) !== pointer.artifactDigest) {
    throw new Error("local PC resource channel artifact readback digest does not match the pointer");
  }
  return {
    verified: true,
    runtimeId: pointer.runtimeId,
    runtimeKind: pointer.runtimeKind,
    resourceId: pointer.resourceId,
    revision: pointer.revision,
    artifactDigest: pointer.artifactDigest,
  };
}

async function rollback(
  binding: LocalPcResourceChannelConfigV1,
  input: DeviceResourceChannelActivationInputV1,
): Promise<void> {
  assertBinding(input.delivery.binding, binding);
  const resourceDirectory = resourcePath(binding, input.delivery.resourceId);
  const pointer = await readPointer(resourceDirectory);
  if (!pointer || !pointerMatches(pointer, input.delivery, binding) || !pointer.previous) {
    throw new Error("local PC resource channel has no matching previous package");
  }
  const previousBytes = await readFile(join(resourceDirectory, segment(pointer.previous.revision), pointer.previous.artifactFile));
  if (deviceResourceArtifactDigestV1(previousBytes) !== pointer.previous.artifactDigest) {
    throw new Error("local PC resource channel previous package digest does not match the pointer");
  }
  await writeActivePointer(resourceDirectory, pointer.previous);
}

async function abortActivation(
  binding: LocalPcResourceChannelConfigV1,
  input: DeviceResourceChannelActivationInputV1,
): Promise<void> {
  assertBinding(input.delivery.binding, binding);
  const resourceDirectory = resourcePath(binding, input.delivery.resourceId);
  const pointer = await readPointer(resourceDirectory);
  if (!pointer || !pointerMatches(pointer, input.delivery, binding)) return;
  await abortLocalResourceRevision(resourceDirectory, join(resourceDirectory, segment(input.delivery.revision)),
    (value): value is InstalledPackagePointerV1 => isPointer(value) && pointerMatches(value, input.delivery, binding));
}

function parseConfig(value: unknown): LocalPcResourceChannelConfigV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "runtimeId", "runtimeKind", "platform", "rootDirectory", "targetId", "healthCommand", "healthArguments", "healthTimeoutMs",
  ])) {
    throw new Error("Invalid local PC resource channel binding");
  }
  const healthArgumentsValue = value.healthArguments;
  const healthTimeoutValue = value.healthTimeoutMs;
  if (!isBoundedString(value.runtimeId, 256) || value.runtimeKind !== "pc"
    || !isPcPlatform(value.platform) || typeof value.rootDirectory !== "string"
    || !isAbsolute(value.rootDirectory) || value.rootDirectory.length > 4096
    || (value.targetId !== undefined && !isBoundedString(value.targetId, 256))
    || (value.healthCommand !== undefined && (!isBoundedString(value.healthCommand, 4096) || !isAbsolute(value.healthCommand)))
    || (healthArgumentsValue !== undefined && (!Array.isArray(healthArgumentsValue) || healthArgumentsValue.length > 32
      || healthArgumentsValue.some(argument => !isBoundedString(argument, 2048))))
    || (healthTimeoutValue !== undefined && (typeof healthTimeoutValue !== "number" || !Number.isSafeInteger(healthTimeoutValue)
      || healthTimeoutValue < 100 || healthTimeoutValue > 60_000))) {
    throw new Error("Local PC resource channel binding is invalid");
  }
  if (healthArgumentsValue !== undefined && value.healthCommand === undefined) {
    throw new Error("Local PC health arguments require a health command");
  }
  const healthArguments = healthArgumentsValue as readonly string[] | undefined;
  const healthTimeoutMs = healthTimeoutValue as number | undefined;
  return {
    runtimeId: value.runtimeId,
    runtimeKind: "pc",
    platform: value.platform,
    rootDirectory: value.rootDirectory,
    ...(value.targetId === undefined ? {} : { targetId: value.targetId }),
    ...(value.healthCommand === undefined ? {} : { healthCommand: value.healthCommand }),
    ...(healthArguments === undefined ? {} : { healthArguments: [...healthArguments] }),
    ...(healthTimeoutMs === undefined ? {} : { healthTimeoutMs }),
  };
}

async function probeLocalPcRuntimeHealth(
  binding: LocalPcResourceChannelConfigV1,
  delivery: DeviceResourceDeliveryRecordV1,
  resourceDirectory: string,
  pointer: InstalledPackagePointerV1,
): Promise<DeviceLifecycleHealthRecordV1> {
  const command = binding.healthCommand;
  if (command === undefined) throw new Error("local PC health command is not configured");
  const child = spawn(command, [...(binding.healthArguments ?? [])], {
    cwd: resourceDirectory,
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const timeoutMs = binding.healthTimeoutMs ?? 10_000;
  const request = JSON.stringify({
    runtimeId: binding.runtimeId,
    runtimeKind: "pc",
    platform: binding.platform,
    resourceId: delivery.resourceId,
    revision: delivery.revision,
    artifactDigest: delivery.artifactDigest,
    artifactPath: join(resourceDirectory, segment(pointer.revision), pointer.artifactFile),
    runtimeVersion: delivery.manifest.version,
  });
  let stdout = "";
  let stderrBytes = 0;
  let outputError: Error | undefined;
  const append = (current: string, chunk: Buffer | string, limit: number): string => {
    const next = current + chunk.toString();
    if (Buffer.byteLength(next, "utf8") > limit) throw new Error("local PC health process output exceeds the limit");
    return next;
  };
  child.stdout.setEncoding("utf8");
  child.stdin.on("error", error => {
    outputError = error instanceof Error ? error : new Error(String(error));
  });
  child.stdout.on("data", chunk => {
    try { stdout = append(stdout, chunk, 64 * 1024); }
    catch (error) {
      outputError = error instanceof Error ? error : new Error(String(error));
      child.kill("SIGKILL");
    }
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderrBytes += chunk.byteLength;
    if (stderrBytes > 16 * 1024) {
      outputError = new Error("local PC health process output exceeds the limit");
      child.kill("SIGKILL");
    }
  });
  const timeout = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
  try {
    child.stdin.end(request + "\n");
    const [code, signal] = await new Promise<[number | null, NodeJS.Signals | null]>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (exitCode, exitSignal) => resolve([exitCode, exitSignal]));
    });
    if (outputError) throw outputError;
    if (code !== 0) {
      throw new Error(`local PC health process exited with ${code ?? signal ?? "signal"}`);
    }
    let parsed: unknown;
    try { parsed = JSON.parse(stdout.trim()); }
    catch (error) { throw new Error("local PC health process returned invalid JSON", { cause: error }); }
    if (!isRecord(parsed) || !isBoundedString(parsed.runtimeId, 256) || parsed.runtimeId !== binding.runtimeId
      || !isDeviceLifecycleHealthRecordV1(parsed.health)) {
      throw new Error("local PC health process returned an invalid runtime health record");
    }
    const health = parsed.health;
    if (health.runtimeVersion !== delivery.manifest.version || health.adapterVersion !== delivery.manifest.version) {
      throw new Error("local PC health process version differs from the active delivery");
    }
    return health;
  } finally {
    clearTimeout(timeout);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}

function pointerFor(delivery: DeviceResourceDeliveryRecordV1, binding: LocalPcResourceChannelConfigV1): InstalledPackagePointerV1 {
  return {
    schemaVersion: "1.0",
    deliveryId: delivery.deliveryId,
    runtimeId: binding.runtimeId,
    runtimeKind: "pc",
    platform: binding.platform,
    ...(binding.targetId === undefined ? {} : { targetId: binding.targetId }),
    resourceId: delivery.resourceId,
    revision: delivery.revision,
    artifactDigest: delivery.artifactDigest,
    artifactFile: "artifact.bin",
  };
}

function assertBinding(delivery: DeviceResourceDeliveryBindingV1, binding: LocalPcResourceChannelConfigV1): void {
  if (delivery.runtimeId !== binding.runtimeId || delivery.runtimeKind !== "pc"
    || delivery.platform !== binding.platform || delivery.channel !== "pc_runtime"
    || delivery.targetId !== binding.targetId) {
    throw new Error("local PC resource delivery binding does not match the channel");
  }
}

function assertArtifactDigest(input: DeviceResourceChannelActivationInputV1): void {
  if (deviceResourceArtifactDigestV1(input.artifactBytes) !== input.delivery.artifactDigest) {
    throw new Error("local PC resource channel artifact digest does not match the delivery");
  }
}

function pointerMatches(
  pointer: InstalledPackagePointerV1,
  delivery: DeviceResourceDeliveryRecordV1,
  binding: LocalPcResourceChannelConfigV1,
): boolean {
  return pointer.schemaVersion === "1.0" && pointer.deliveryId === delivery.deliveryId
    && pointer.runtimeId === binding.runtimeId && pointer.runtimeKind === "pc"
    && pointer.platform === binding.platform && pointer.targetId === binding.targetId
    && pointer.resourceId === delivery.resourceId && pointer.revision === delivery.revision
    && pointer.artifactDigest === delivery.artifactDigest && pointer.artifactFile === "artifact.bin";
}

function resourcePath(binding: LocalPcResourceChannelConfigV1, resourceId: string): string {
  return join(binding.rootDirectory, segment(binding.runtimeId), segment(resourceId));
}

function segment(value: string): string {
  if (!value || value === "." || value === "..") throw new Error("resource channel path segment is invalid");
  const encoded = encodeURIComponent(value);
  if (encoded === "." || encoded === ".." || encoded.includes("/")) throw new Error("resource channel path segment is invalid");
  return encoded;
}

async function readPointer(resourceDirectory: string): Promise<InstalledPackagePointerV1 | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(join(resourceDirectory, "active.json"), "utf8"));
    if (!isPointer(parsed)) throw new Error("local PC resource channel active pointer is invalid");
    return parsed;
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return undefined;
    throw error;
  }
}

function isPointer(value: unknown): value is InstalledPackagePointerV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "deliveryId", "runtimeId", "runtimeKind", "platform", "targetId", "resourceId", "revision", "artifactDigest", "artifactFile", "previous",
  ]) || value.schemaVersion !== "1.0" || value.runtimeKind !== "pc"
    || value.artifactFile !== "artifact.bin" || !isBoundedString(value.deliveryId, 256)
    || !isBoundedString(value.runtimeId, 256) || !isPcPlatform(value.platform)
    || !isBoundedString(value.resourceId, 256) || !isBoundedString(value.revision, 128)
    || typeof value.artifactDigest !== "string" || !/^sha256:[0-9a-f]{64}$/u.test(value.artifactDigest)
    || (value.targetId !== undefined && !isBoundedString(value.targetId, 256))) return false;
  return value.previous === undefined || isPointer(value.previous);
}

function isPcPlatform(value: unknown): value is LocalPcResourceChannelConfigV1["platform"] {
  return value === "pc" || value === "macos" || value === "windows" || value === "linux";
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = new Set(allowed);
  return Object.keys(value).every(key => keys.has(key));
}

function isNodeError(value: unknown): value is NodeJS.ErrnoException {
  return value instanceof Error && "code" in value && typeof value.code === "string";
}
