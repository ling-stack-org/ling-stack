import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import type { AdapterManifestV1, DeviceCapabilitySnapshotV1, DeviceProfileV1 } from "@ling-stack/contracts";
import { SqliteDeviceSupportStore } from "@ling-stack/core";
import { ExternalDeviceAdapterProcessBridge } from "@ling-stack/device-adapter-sdk";
import { createDaemonServer } from "../dist/index.js";

const child = fileURLToPath(new URL("../../device-adapter-sdk/test/adapter-child.mjs", import.meta.url));
const now = "2026-12-29T00:00:00.000Z";
const manifest: AdapterManifestV1 = {
  adapterId: "daemon.external-fixture",
  adapterVersion: "1.0.0",
  contractMajor: 1,
  supportedDeviceKinds: ["pc"],
  supportedTransports: ["local_process"],
  transportDeployments: [{ transport: "local_process", mode: "target_executor", pairing: "none", removal: "disconnect_only" }],
  requiredRuntime: "target",
  authenticationMethods: [],
  capabilities: [],
  removalBehavior: "disable_only",
};
const profile: DeviceProfileV1 = {
  device: {
    id: "daemon-external-device",
    ownerScope: "daemon-test-owner",
    displayName: "Daemon external fixture",
    kind: "pc",
    lifecycleStatus: "identified",
    profileRevision: "profile-1",
  },
  adapterId: manifest.adapterId,
  adapterVersion: manifest.adapterVersion,
  transports: ["local_process"],
  connectionRefs: ["local://daemon-fixture"],
  transportDeployments: manifest.transportDeployments,
  profileRevision: "profile-1",
  source: "adapter",
};
const snapshot: DeviceCapabilitySnapshotV1 = {
  snapshotId: "daemon-external-snapshot",
  deviceId: profile.device.id,
  adapterId: manifest.adapterId,
  adapterVersion: manifest.adapterVersion,
  contractMajor: 1,
  connectionRevision: "profile-1",
  capabilities: [],
  observedAt: now,
  freshnessUntil: "2026-12-29T00:05:00.000Z",
};
const secretResolver = {
  status(ref: string) { return { ref, kind: "env" as const, configured: false, errorCode: "secret_missing" as const }; },
  resolve(ref: string) { return { ref, configured: false, status: this.status(ref) }; },
};

test("DaemonDependencies external adapter binding registers and discovers during startup", async () => {
  const cwd = await mkdtemp(resolve(tmpdir(), "ling-stack-device-adapter-binding-"));
  const userRoot = await mkdtemp(resolve(tmpdir(), "ling-stack-device-adapter-binding-home-"));
  const previousHome = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = userRoot;
  const store = new SqliteDeviceSupportStore();
  const adapter = new ExternalDeviceAdapterProcessBridge({
    command: process.execPath,
    args: [child],
    manifest,
    env: {
      ...process.env,
      ADAPTER_CHILD_MODE: "success",
      ADAPTER_MANIFEST: JSON.stringify(manifest),
      ADAPTER_PROFILE: JSON.stringify(profile),
      ADAPTER_SNAPSHOT: JSON.stringify(snapshot),
    },
  });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd }, {
    secretResolver,
    deviceSupportStore: store,
    deviceAdapterBindings: [{ adapter, ownerId: profile.device.ownerScope, connectionRef: profile.connectionRefs[0]! }],
  });
  try {
    await daemon.start();
    assert.equal(store.getDevice(profile.device.id)?.device.lifecycleStatus, "healthy");
    assert.equal(store.getDevice(profile.device.id)?.adapterId, profile.adapterId);
    assert.deepEqual(store.getCapabilitySnapshot(snapshot.snapshotId), snapshot);
  } finally {
    await daemon.stop().catch(() => undefined);
    if (previousHome === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = previousHome;
    await rm(cwd, { recursive: true, force: true });
    await rm(userRoot, { recursive: true, force: true });
  }
});

test("Daemon startup rejects an external adapter whose health manifest differs", async () => {
  const cwd = await mkdtemp(resolve(tmpdir(), "ling-stack-device-adapter-health-"));
  const userRoot = await mkdtemp(resolve(tmpdir(), "ling-stack-device-adapter-health-home-"));
  const previousHome = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = userRoot;
  const store = new SqliteDeviceSupportStore();
  const childManifest = { ...manifest, adapterVersion: "9.9.9" };
  const adapter = new ExternalDeviceAdapterProcessBridge({
    command: process.execPath,
    args: [child],
    manifest,
    env: {
      ...process.env,
      ADAPTER_CHILD_MODE: "success",
      ADAPTER_MANIFEST: JSON.stringify(childManifest),
      ADAPTER_PROFILE: JSON.stringify(profile),
      ADAPTER_SNAPSHOT: JSON.stringify(snapshot),
    },
  });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd }, {
    secretResolver,
    deviceSupportStore: store,
    deviceAdapterBindings: [{ adapter, ownerId: profile.device.ownerScope, connectionRef: profile.connectionRefs[0]! }],
  });
  try {
    await assert.rejects(daemon.start(), /adapter health manifest differs/);
    assert.equal(store.getDevice(profile.device.id), undefined);
  } finally {
    await daemon.stop().catch(() => undefined);
    if (previousHome === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = previousHome;
    await rm(cwd, { recursive: true, force: true });
    await rm(userRoot, { recursive: true, force: true });
  }
});
