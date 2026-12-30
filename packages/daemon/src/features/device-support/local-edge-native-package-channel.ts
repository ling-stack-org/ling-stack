import { spawn } from "node:child_process";
import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";
import { chmod, lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

import { unzipSync } from "fflate";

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
import { isEdgeRuntimeHealthV1, isEdgeRuntimeIdentityV1 } from "@ling-stack/contracts";

import type { DeviceResourceChannelExecutorRegistry } from "./device-resource-routes.js";
import { abortLocalResourceRevision, installLocalResourceRevision, writeActivePointer } from "./local-resource-revision.js";
import { createPlatformRuntimeUpgradeTarget, type DevicePlatformRuntimeBrokerV1 } from "./platform-runtime-upgrade.js";
import type { DeviceRuntimeUpgradeExecutorRegistry } from "./device-runtime-upgrade-routes.js";

export const EDGE_NATIVE_RELEASE_SCHEMA_V1 = "ling.edge-runtime.native-release.v1" as const;

export interface LocalEdgeNativePackageChannelConfigV1 {
  readonly runtimeId: string;
  readonly runtimeKind: "edge";
  readonly platform: Extract<DeviceResourcePlatformV1, "edge" | "linux" | "macos">;
  readonly rootDirectory: string;
  readonly targetId?: string;
  readonly nodeCommand?: string;
  readonly configPath?: string;
  readonly probeTimeoutMs?: number;
  /** Optional Ed25519 SPKI/PEM trust root for native release manifests. */
  readonly publisherPublicKey?: string;
  readonly publisherKeyId?: string;
}

interface EdgeNativePackagePointerV1 {
  readonly schemaVersion: "1.0";
  readonly deliveryId: string;
  readonly runtimeId: string;
  readonly runtimeKind: "edge";
  readonly platform: LocalEdgeNativePackageChannelConfigV1["platform"];
  readonly targetId?: string;
  readonly resourceId: string;
  readonly revision: string;
  readonly artifactDigest: string;
  readonly releaseManifest: "manifest.json";
  /** Present on installations that pin the manifest for offline rollback. */
  readonly releaseManifestDigest?: string;
  readonly previous?: EdgeNativePackagePointerV1;
}

interface EdgeNativeReleaseManifestV1 {
  readonly schema: typeof EDGE_NATIVE_RELEASE_SCHEMA_V1;
  readonly artifact: "ling-edge-runtime";
  readonly version: string;
  readonly target: { readonly os: string; readonly arch: string; readonly triple: string };
  readonly runtime: {
    readonly kind: "node";
    readonly nativeBinary: true;
    readonly launcher: string;
    readonly entrypoint: string;
    readonly module: string;
  };
  readonly files: readonly { readonly path: string; readonly size: number; readonly sha256: string }[];
  readonly signature?: { readonly algorithm: "ed25519"; readonly keyId: string; readonly value: string };
  readonly acceptance: { readonly nativePackaging: true; readonly distributionSignature: "not_verified" | "ed25519" };
}

export function createLocalEdgeNativePackageChannel(
  config: unknown, deliveries?: DeviceResourceDeliveryManager, lifecycle?: DeviceLifecycleManager,
): DeviceResourceChannelExecutorRegistry & {
  readonly upgrades?: DeviceRuntimeUpgradeExecutorRegistry;
} {
  const binding = parseConfig(config);
  const executor: DeviceResourceChannelExecutorV1 = {
    activate: input => activate(binding, input),
    verify: input => verify(binding, input),
    rollback: input => rollback(binding, input),
    abortActivation: input => abortActivation(binding, input),
  };
  const upgrade = binding.configPath === undefined || deliveries === undefined ? undefined : createPlatformRuntimeUpgradeTarget({
    deliveries,
    broker: {
      runtimeId: binding.runtimeId,
      runtimeKind: "edge",
      platform: binding.platform,
      channel: "edge_runtime",
      executor,
      readHealth: input => readNativeRuntimeHealth(binding, input, lifecycle),
    },
  });
  return {
    get: (runtimeId, runtimeKind, resourceKind) => runtimeId === binding.runtimeId && runtimeKind === "edge"
      && (resourceKind === undefined || resourceKind === "edge_package") ? executor : undefined,
    ...(upgrade === undefined ? {} : {
      upgrades: { get: (id: string, kind: "edge", resourceKind?: string) => id === binding.runtimeId && kind === "edge"
        && (resourceKind === undefined || resourceKind === "edge_package") ? upgrade : undefined },
    }),
  };
}

async function activate(
  binding: LocalEdgeNativePackageChannelConfigV1,
  input: DeviceResourceChannelActivationInputV1,
): Promise<void> {
  assertBinding(input.delivery.binding, binding);
  const archive = readReleaseArchive(input, binding);
  assertReleaseTarget(archive.manifest, binding);
  const resourceDirectory = resourcePath(binding, input.delivery.resourceId);
  const revisionDirectory = join(resourceDirectory, segment(input.delivery.revision));
  const previous = await readPointer(resourceDirectory);
  const pointer = pointerFor(input.delivery, binding, archive.files["manifest.json"]);
  await installLocalResourceRevision(resourceDirectory, revisionDirectory, pointer, previous, async candidateDirectory => {
    for (const [path, bytes] of Object.entries(archive.files)) {
      const destination = safeArchiveDestination(candidateDirectory, path);
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
      await writeFile(destination, bytes, { mode: 0o600, flag: "wx" });
    }
    await chmod(join(candidateDirectory, archive.manifest.runtime.launcher), 0o700);
  });
}

async function verify(
  binding: LocalEdgeNativePackageChannelConfigV1,
  input: DeviceResourceChannelActivationInputV1,
): Promise<DeviceResourceChannelVerificationV1> {
  assertBinding(input.delivery.binding, binding);
  const archive = readReleaseArchive(input, binding);
  assertReleaseTarget(archive.manifest, binding);
  const resourceDirectory = resourcePath(binding, input.delivery.resourceId);
  const pointer = await readPointer(resourceDirectory);
  if (!pointer || !pointerMatches(pointer, input.delivery, binding)) {
    throw new Error("local Edge native package active pointer does not match the delivery");
  }
  const installed = await readFile(join(resourceDirectory, segment(pointer.revision), pointer.releaseManifest));
  if (!installed.equals(archive.files["manifest.json"]!)) {
    throw new Error("installed Edge native package manifest differs from the delivery");
  }
  await verifyInstalledFiles(resourceDirectory, pointer, archive.manifest);
  if (binding.configPath !== undefined) await probeHealth(binding, resourceDirectory, pointer, archive.manifest);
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
  binding: LocalEdgeNativePackageChannelConfigV1,
  input: DeviceResourceChannelActivationInputV1,
): Promise<void> {
  assertBinding(input.delivery.binding, binding);
  const resourceDirectory = resourcePath(binding, input.delivery.resourceId);
  const pointer = await readPointer(resourceDirectory);
  if (!pointer || !pointerMatches(pointer, input.delivery, binding) || !pointer.previous) {
    throw new Error("local Edge native package channel has no matching previous package");
  }
  await verifyRollbackTarget(resourceDirectory, pointer.previous, binding);
  await writeActivePointer(resourceDirectory, pointer.previous);
}

async function verifyRollbackTarget(
  directory: string,
  previous: EdgeNativePackagePointerV1,
  binding: LocalEdgeNativePackageChannelConfigV1,
): Promise<void> {
  const manifest = await readInstalledManifest(directory, previous, binding);
  assertReleaseTarget(manifest, binding);
  await verifyInstalledFiles(directory, previous, manifest);
}

async function abortActivation(
  binding: LocalEdgeNativePackageChannelConfigV1,
  input: DeviceResourceChannelActivationInputV1,
): Promise<void> {
  assertBinding(input.delivery.binding, binding);
  const resourceDirectory = resourcePath(binding, input.delivery.resourceId);
  const pointer = await readPointer(resourceDirectory);
  if (!pointer || !pointerMatches(pointer, input.delivery, binding)) return;
  if (pointer.previous) await verifyRollbackTarget(resourceDirectory, pointer.previous, binding);
  await abortLocalResourceRevision(resourceDirectory, join(resourceDirectory, segment(input.delivery.revision)),
    (value): value is EdgeNativePackagePointerV1 => isEdgeNativePackagePointer(value) && pointerMatches(value, input.delivery, binding)
      && value.previous?.deliveryId === pointer.previous?.deliveryId && value.previous?.revision === pointer.previous?.revision
      && value.previous?.releaseManifestDigest === pointer.previous?.releaseManifestDigest);
}

function parseConfig(value: unknown): LocalEdgeNativePackageChannelConfigV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "runtimeId", "runtimeKind", "platform", "rootDirectory", "targetId", "nodeCommand", "configPath", "probeTimeoutMs", "publisherPublicKey", "publisherKeyId",
  ])) throw new Error("Invalid local Edge native package channel binding");
  const probeTimeoutMs = value.probeTimeoutMs;
  if (!isBoundedString(value.runtimeId, 256) || value.runtimeKind !== "edge"
    || !isEdgePlatform(value.platform) || typeof value.rootDirectory !== "string" || !isAbsolute(value.rootDirectory)
    || value.rootDirectory.length > 4096 || (value.targetId !== undefined && !isBoundedString(value.targetId, 256))
    || (value.nodeCommand !== undefined && (!isBoundedString(value.nodeCommand, 4096) || !isAbsolute(value.nodeCommand)))
    || (value.configPath !== undefined && (!isBoundedString(value.configPath, 4096) || !isAbsolute(value.configPath)))
    || (value.publisherPublicKey !== undefined && !isBoundedString(value.publisherPublicKey, 8192))
    || (value.publisherKeyId !== undefined && !isKeyId(value.publisherKeyId))
    || (probeTimeoutMs !== undefined && (typeof probeTimeoutMs !== "number"
      || !Number.isSafeInteger(probeTimeoutMs) || probeTimeoutMs < 100 || probeTimeoutMs > 60_000))) {
    throw new Error("Local Edge native package channel binding is invalid");
  }
  return {
    runtimeId: value.runtimeId,
    runtimeKind: "edge",
    platform: value.platform,
    rootDirectory: value.rootDirectory,
    ...(value.targetId === undefined ? {} : { targetId: value.targetId }),
    ...(value.nodeCommand === undefined ? {} : { nodeCommand: value.nodeCommand }),
    ...(value.configPath === undefined ? {} : { configPath: value.configPath }),
    ...(value.publisherPublicKey === undefined ? {} : { publisherPublicKey: value.publisherPublicKey }),
    ...(value.publisherKeyId === undefined ? {} : { publisherKeyId: value.publisherKeyId }),
    ...(probeTimeoutMs === undefined ? {} : { probeTimeoutMs }),
  };
}

function readReleaseArchive(input: DeviceResourceChannelActivationInputV1, binding: LocalEdgeNativePackageChannelConfigV1): {
  readonly manifest: EdgeNativeReleaseManifestV1;
  readonly files: Record<string, Uint8Array>;
} {
  if (input.delivery.manifest.kind !== "edge_package") throw new Error("local Edge native package requires an edge_package manifest");
  if (deviceResourceArtifactDigestV1(input.artifactBytes) !== input.delivery.artifactDigest) {
    throw new Error("local Edge native package artifact digest does not match the delivery");
  }
  let files: Record<string, Uint8Array>;
  const entries = new Set<string>();
  try {
    files = unzipSync(input.artifactBytes, { filter({ name }) {
      if (entries.has(name)) throw new Error("duplicate Edge native package entry");
      entries.add(name);
      return true;
    } });
  } catch (error) {
    throw new Error("local Edge native package archive is invalid", { cause: error });
  }
  const manifestBytes = files["manifest.json"];
  if (!manifestBytes) throw new Error("local Edge native package manifest is missing");
  let manifest: unknown;
  try { manifest = JSON.parse(new TextDecoder().decode(manifestBytes)); }
  catch (error) { throw new Error("local Edge native package manifest is invalid", { cause: error }); }
  if (!isEdgeNativeReleaseManifest(manifest)) throw new Error("local Edge native package manifest is invalid");
  assertReleaseSignature(manifest, binding);
  for (const path of entries) safeArchiveDestination("/package", path);
  if (entries.size !== manifest.files.length + 1) throw new Error("local Edge native package file set mismatch");
  for (const file of manifest.files) {
    const bytes = files[file.path];
    if (!bytes || bytes.byteLength !== file.size || sha256(bytes) !== file.sha256) {
      throw new Error(`local Edge native package file digest mismatch: ${file.path}`);
    }
  }
  const pkg: unknown = JSON.parse(new TextDecoder().decode(files["node/package.json"]));
  if (!isRecord(pkg) || pkg.version !== manifest.version) {
    throw new Error("Edge native package version differs from the release manifest");
  }
  return { manifest, files };
}

async function readInstalledManifest(
  resourceDirectory: string,
  pointer: EdgeNativePackagePointerV1,
  binding: LocalEdgeNativePackageChannelConfigV1,
): Promise<EdgeNativeReleaseManifestV1> {
  const bytes = await readFile(join(resourceDirectory, segment(pointer.revision), pointer.releaseManifest));
  if (pointer.releaseManifestDigest !== undefined && sha256(bytes) !== pointer.releaseManifestDigest) {
    throw new Error("installed Edge native package manifest differs from its active pointer");
  }
  let parsed: unknown;
  try { parsed = JSON.parse(bytes.toString("utf8")); }
  catch (error) { throw new Error("installed Edge native package manifest is invalid", { cause: error }); }
  if (!isEdgeNativeReleaseManifest(parsed)) throw new Error("installed Edge native package manifest is invalid");
  assertReleaseSignature(parsed, binding);
  return parsed;
}

async function verifyInstalledFiles(
  resourceDirectory: string,
  pointer: EdgeNativePackagePointerV1,
  manifest: EdgeNativeReleaseManifestV1,
): Promise<void> {
  const root = join(resourceDirectory, segment(pointer.revision));
  if (!(await lstat(root)).isDirectory()) throw new Error("invalid installed Edge native package directory");
  const remaining = new Map(manifest.files.map(file => [file.path, file]));
  async function visit(directory: string, prefix: string): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = prefix + entry.name;
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(absolute, path + "/");
        continue;
      }
      if (!entry.isFile()) throw new Error(`invalid installed Edge native package entry: ${path}`);
      // The root package.json is the channel's local rollback pointer.
      if (path === "manifest.json" || path === "package.json") continue;
      const file = remaining.get(path);
      if (!file) throw new Error(`unexpected installed Edge native package file: ${path}`);
      const bytes = await readFile(absolute);
      if (bytes.byteLength !== file.size || sha256(bytes) !== file.sha256) {
        throw new Error(`installed Edge native package file digest mismatch: ${file.path}`);
      }
      remaining.delete(path);
    }
  }
  await visit(root, "");
  if (remaining.size) throw new Error("installed Edge native package file set mismatch");
}

async function probeHealth(
  binding: LocalEdgeNativePackageChannelConfigV1,
  resourceDirectory: string,
  pointer: EdgeNativePackagePointerV1,
  manifest: EdgeNativeReleaseManifestV1,
): Promise<{
  readonly identity: import("@ling-stack/contracts").EdgeRuntimeIdentityV1;
  readonly health: import("@ling-stack/contracts").EdgeRuntimeHealthV1;
}> {
  const root = join(resourceDirectory, segment(pointer.revision));
  const launcher = join(root, manifest.runtime.launcher);
  const script = join(root, manifest.runtime.entrypoint);
  const child = spawn(launcher, ["--node", binding.nodeCommand ?? process.execPath, "--script", script, "--config", binding.configPath!], {
    cwd: root,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const lines: string[] = [];
  let errorOutput = "";
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    buffer += chunk;
    for (;;) {
      const newline = buffer.indexOf("\n");
      if (newline < 0) break;
      lines.push(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", chunk => { errorOutput += chunk; });
  const timeout = binding.probeTimeoutMs ?? 10_000;
  const deadline = Date.now() + timeout;
  try {
    await waitForLine(child, lines, deadline, "started");
    child.stdin.write('{"kind":"status"}\n');
    await waitForLine(child, lines, deadline, "status");
    const status = lines.map(parseJsonLine).find(value => isRecord(value) && value.kind === "status");
    if (!isRecord(status) || !isRecord(status.runtime)
      || !isEdgeRuntimeIdentityV1(status.runtime.identity) || !isEdgeRuntimeHealthV1(status.runtime.health)) {
      throw new Error("Edge native package health probe returned an invalid runtime status");
    }
    if (status.runtime.identity.runtimeId !== binding.runtimeId) {
      throw new Error("Edge native package health probe returned a foreign runtime");
    }
    if (status.runtime.identity.runtimeVersion !== manifest.version) {
      throw new Error("Edge native package health probe version differs from the installed manifest");
    }
    child.stdin.end('{"kind":"stop"}\n');
    const exit = await waitForExit(child, deadline);
    if (exit !== 0) throw new Error(`Edge native package health probe exited with ${exit ?? "signal"}${errorOutput.trim() === "" ? "" : `: ${errorOutput.trim()}`}`);
    return { identity: status.runtime.identity, health: status.runtime.health };
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}

async function readNativeRuntimeHealth(
  binding: LocalEdgeNativePackageChannelConfigV1,
  { phase, upgrade, delivery }: Parameters<DevicePlatformRuntimeBrokerV1["readHealth"]>[0],
  lifecycle?: DeviceLifecycleManager,
): Promise<DeviceLifecycleHealthRecordV1> {
  const resourceDirectory = resourcePath(binding, delivery.resourceId);
  const pointer = await readPointer(resourceDirectory);
  if (!pointer || !pointerMatches(pointer, delivery, binding)) {
    throw new Error("local Edge native package active pointer does not match the lifecycle delivery");
  }
  const manifest = await readInstalledManifest(resourceDirectory, pointer, binding);
  assertReleaseTarget(manifest, binding);
  const profile = phase === "source" ? upgrade.sourceProfile : upgrade.targetProfile;
  const expectedVersion = phase === "source" ? upgrade.sourceHealth.runtimeVersion : upgrade.targetRuntimeVersion;
  if (manifest.version !== expectedVersion || delivery.manifest.version !== manifest.version) {
    throw new Error("Edge native package version does not match the lifecycle delivery");
  }
  await verifyInstalledFiles(resourceDirectory, pointer, manifest);
  const runtime = await probeHealth(binding, resourceDirectory, pointer, manifest);
  const device = lifecycle?.assertDispatchable(upgrade.deviceId);
  if (runtime.identity.runtimeId !== upgrade.deviceId || runtime.identity.ownerScope !== upgrade.ownerScope
    || (device && (device.ownership.ownerScope !== upgrade.ownerScope
      || device.credential.fingerprint !== runtime.identity.publicKeyFingerprint))) {
    throw new Error("Edge native package runtime identity or version does not match the lifecycle upgrade");
  }
  const healthy = runtime.health.status === "online" || runtime.health.status === "enrolled";
  return {
    state: healthy ? "healthy" : runtime.health.status === "degraded" ? "degraded" : "offline",
    observedAt: runtime.health.observedAt,
    quality: healthy ? "good" : "degraded",
    runtimeVersion: runtime.identity.runtimeVersion,
    adapterVersion: profile.adapterVersion,
    compatibilityKey: JSON.stringify([runtime.identity.kind, runtime.identity.contractMajor, profile.adapterId]),
    ...(healthy ? {} : { reason: `edge runtime reported ${runtime.health.status}` }),
  };
}

function waitForLine(child: ReturnType<typeof spawn>, lines: string[], deadline: number, kind: string): Promise<void> {
  const existing = lines.some(line => parseLineKind(line) === kind);
  if (existing) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onData = () => {
      if (lines.some(line => parseLineKind(line) === kind)) cleanup(resolve);
      else if (Date.now() >= deadline) cleanup(() => reject(new Error(`Edge native package health probe timed out waiting for ${kind}`)));
    };
    const timer = setInterval(onData, 10);
    const cleanup = (done: () => void) => { clearInterval(timer); child.removeListener("exit", onExit); done(); };
    const onExit = () => cleanup(() => reject(new Error(`Edge native package health probe exited before ${kind}`)));
    child.once("exit", onExit);
    onData();
  });
}

function waitForExit(child: ReturnType<typeof spawn>, deadline: number): Promise<number | null> {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode);
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      if (Date.now() >= deadline) {
        clearInterval(timer);
        child.kill("SIGKILL");
        reject(new Error("Edge native package health probe timed out waiting for stop"));
      }
    }, 10);
    child.once("exit", code => { clearInterval(timer); resolve(code); });
  });
}

function parseLineKind(line: string): string | undefined {
  try {
    const value: unknown = JSON.parse(line);
    return isRecord(value) && typeof value.kind === "string" ? value.kind : undefined;
  } catch { return undefined; }
}

function parseJsonLine(line: string): unknown {
  try { return JSON.parse(line); } catch { return undefined; }
}

function assertReleaseTarget(manifest: EdgeNativeReleaseManifestV1, binding: LocalEdgeNativePackageChannelConfigV1): void {
  const os = binding.platform === "linux" ? "linux" : binding.platform === "macos" ? "darwin" : process.platform;
  const expectedTriple = nativeTargetTriple(os, process.arch);
  if (expectedTriple === undefined
    || manifest.target.os !== os
    || manifest.target.arch !== process.arch
    || manifest.target.triple !== expectedTriple) {
    throw new Error("local Edge native package target does not match the channel");
  }
}

function nativeTargetTriple(os: string, arch: string): string | undefined {
  if (os === "darwin" && arch === "arm64") return "aarch64-apple-darwin";
  if (os === "darwin" && arch === "x64") return "x86_64-apple-darwin";
  if (os === "linux" && arch === "x64") return "x86_64-unknown-linux-gnu";
  if (os === "linux" && arch === "arm64") return "aarch64-unknown-linux-gnu";
  if (os === "win32" && arch === "x64") return "x86_64-pc-windows-msvc";
  return undefined;
}

function assertBinding(delivery: DeviceResourceDeliveryBindingV1, binding: LocalEdgeNativePackageChannelConfigV1): void {
  if (delivery.runtimeId !== binding.runtimeId || delivery.runtimeKind !== "edge"
    || delivery.platform !== binding.platform || delivery.channel !== "edge_runtime"
    || delivery.targetId !== binding.targetId) throw new Error("local Edge native package delivery binding does not match the channel");
}

function pointerFor(
  delivery: DeviceResourceDeliveryRecordV1, binding: LocalEdgeNativePackageChannelConfigV1, manifestBytes: Uint8Array,
): EdgeNativePackagePointerV1 {
  return {
    schemaVersion: "1.0",
    deliveryId: delivery.deliveryId,
    runtimeId: binding.runtimeId,
    runtimeKind: "edge",
    platform: binding.platform,
    ...(binding.targetId === undefined ? {} : { targetId: binding.targetId }),
    resourceId: delivery.resourceId,
    revision: delivery.revision,
    artifactDigest: delivery.artifactDigest,
    releaseManifest: "manifest.json",
    releaseManifestDigest: sha256(manifestBytes),
  };
}

function pointerMatches(pointer: EdgeNativePackagePointerV1, delivery: DeviceResourceDeliveryRecordV1, binding: LocalEdgeNativePackageChannelConfigV1): boolean {
  return pointer.schemaVersion === "1.0" && pointer.deliveryId === delivery.deliveryId
    && pointer.runtimeId === binding.runtimeId && pointer.runtimeKind === "edge" && pointer.platform === binding.platform
    && pointer.targetId === binding.targetId && pointer.resourceId === delivery.resourceId && pointer.revision === delivery.revision
    && pointer.artifactDigest === delivery.artifactDigest && pointer.releaseManifest === "manifest.json";
}

function resourcePath(binding: LocalEdgeNativePackageChannelConfigV1, resourceId: string): string {
  return join(binding.rootDirectory, segment(binding.runtimeId), segment(resourceId));
}

function segment(value: string): string {
  const encoded = encodeURIComponent(value);
  if (!value || value === "." || value === ".." || encoded.includes("/")) throw new Error("resource channel path segment is invalid");
  return encoded;
}

function safeArchiveDestination(root: string, archivePath: string): string {
  if (archivePath !== "manifest.json" && !isRuntimeFilePath(archivePath)) throw new Error("native package archive path is invalid");
  const destination = join(root, ...archivePath.split("/"));
  const relativePath = relative(root, destination);
  if (!relativePath || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) throw new Error("native package archive path escapes its root");
  return destination;
}

function isRuntimeFilePath(path: string): boolean {
  return (path.startsWith("native/") || path.startsWith("node/"))
    && !path.includes("\\") && !path.includes("\0")
    && path.split("/").every(part => part !== "" && part !== "." && part !== "..");
}

function isEdgeNativeReleaseManifest(value: unknown): value is EdgeNativeReleaseManifestV1 {
  if (!isRecord(value) || value.schema !== EDGE_NATIVE_RELEASE_SCHEMA_V1 || value.artifact !== "ling-edge-runtime"
    || !isBoundedString(value.version, 64)
    || !isRecord(value.target) || typeof value.target.os !== "string" || typeof value.target.arch !== "string" || typeof value.target.triple !== "string"
    || !isRecord(value.runtime) || value.runtime.kind !== "node" || value.runtime.nativeBinary !== true
    || typeof value.runtime.launcher !== "string" || typeof value.runtime.entrypoint !== "string" || typeof value.runtime.module !== "string"
    || !Array.isArray(value.files) || value.files.length < 4 || !isRecord(value.acceptance) || value.acceptance.nativePackaging !== true
    || (value.acceptance.distributionSignature !== "not_verified" && value.acceptance.distributionSignature !== "ed25519")) return false;
  if (!value.files.every(isReleaseFile)) return false;
  if (value.signature !== undefined && !isReleaseSignature(value.signature)) return false;
  if (value.acceptance.distributionSignature === "ed25519" && value.signature === undefined) return false;
  if (value.acceptance.distributionSignature === "not_verified" && value.signature !== undefined) return false;
  const paths = new Set(value.files.filter(file => file.size > 0).map(file => file.path));
  return new Set(value.files.map(file => file.path)).size === value.files.length
    && new Set([value.runtime.launcher, "node/package.json", value.runtime.entrypoint, value.runtime.module]).size === 4
    && paths.has(value.runtime.launcher)
    && paths.has("node/package.json")
    && paths.has(value.runtime.entrypoint)
    && paths.has(value.runtime.module)
    && value.runtime.launcher.startsWith("native/")
    && value.runtime.entrypoint.startsWith("node/")
    && value.runtime.module.startsWith("node/");
}

function assertReleaseSignature(manifest: EdgeNativeReleaseManifestV1, binding: LocalEdgeNativePackageChannelConfigV1): void {
  if (manifest.signature === undefined) {
    if (binding.publisherPublicKey !== undefined) throw new Error("local Edge native package signature is required");
    return;
  }
  if (binding.publisherPublicKey === undefined) return;
  if (binding.publisherKeyId !== undefined && manifest.signature.keyId !== binding.publisherKeyId) {
    throw new Error("local Edge native package signature key does not match the channel");
  }
  const key = createPublicKey(binding.publisherPublicKey.startsWith("spki:")
    ? `-----BEGIN PUBLIC KEY-----\n${binding.publisherPublicKey.slice("spki:".length)}\n-----END PUBLIC KEY-----`
    : binding.publisherPublicKey);
  const encoded = Buffer.from(manifest.signature.value.slice("ed25519:".length), "base64");
  if (!verifySignature(null, nativeManifestSigningBytes(manifest), key, encoded)) {
    throw new Error("local Edge native package signature could not be verified");
  }
}

function nativeManifestSigningBytes(manifest: EdgeNativeReleaseManifestV1): Buffer {
  const { signature: _signature, ...unsigned } = manifest;
  return Buffer.from(stableStringify(unsigned), "utf8");
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function isReleaseFile(value: unknown): value is { readonly path: string; readonly size: number; readonly sha256: string } {
  if (!isRecord(value)) return false;
  const path = value.path;
  const size = value.size;
  const sha256 = value.sha256;
  return typeof path === "string" && isRuntimeFilePath(path) && typeof size === "number" && Number.isSafeInteger(size) && size >= 0
    && typeof sha256 === "string" && /^[a-f0-9]{64}$/u.test(sha256);
}

function isReleaseSignature(value: unknown): value is NonNullable<EdgeNativeReleaseManifestV1["signature"]> {
  if (!isRecord(value) || value.algorithm !== "ed25519" || !isKeyId(value.keyId)
    || typeof value.value !== "string" || !/^ed25519:[A-Za-z0-9+/]+={0,2}$/u.test(value.value)) return false;
  return Buffer.from(value.value.slice("ed25519:".length), "base64").byteLength === 64;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readPointer(resourceDirectory: string): Promise<EdgeNativePackagePointerV1 | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(join(resourceDirectory, "active.json"), "utf8"));
    if (!isEdgeNativePackagePointer(parsed)) throw new Error("local Edge native package active pointer is invalid");
    return parsed;
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return undefined;
    throw error;
  }
}

function isEdgeNativePackagePointer(value: unknown): value is EdgeNativePackagePointerV1 {
  return isRecord(value) && hasOnlyKeys(value, [
    "schemaVersion", "deliveryId", "runtimeId", "runtimeKind", "platform", "targetId", "resourceId", "revision", "artifactDigest", "releaseManifest", "releaseManifestDigest", "previous",
  ]) && value.schemaVersion === "1.0" && value.runtimeKind === "edge" && value.releaseManifest === "manifest.json"
    && isBoundedString(value.deliveryId, 256) && isBoundedString(value.runtimeId, 256) && isEdgePlatform(value.platform)
    && isBoundedString(value.resourceId, 256) && isBoundedString(value.revision, 128)
    && typeof value.artifactDigest === "string" && /^sha256:[0-9a-f]{64}$/u.test(value.artifactDigest)
    && (value.releaseManifestDigest === undefined || (typeof value.releaseManifestDigest === "string" && /^[0-9a-f]{64}$/u.test(value.releaseManifestDigest)))
    && (value.targetId === undefined || isBoundedString(value.targetId, 256))
    && (value.previous === undefined || isEdgeNativePackagePointer(value.previous));
}

function isEdgePlatform(value: unknown): value is LocalEdgeNativePackageChannelConfigV1["platform"] {
  return value === "edge" || value === "linux" || value === "macos";
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength;
}

function isKeyId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value);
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
