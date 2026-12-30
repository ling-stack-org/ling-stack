import assert from "node:assert/strict";
import test from "node:test";

import { DeviceLifecycleManager, DeviceRuntimeUpgradeManager } from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";

const record = {
  schemaVersion: "1.0" as const,
  deviceId: "route-upgrade-device-1",
  kind: "linux" as const,
  lifecycleState: "active" as const,
  lifecycleRevision: "4",
  ownership: { ownerScope: "user:route-upgrade", revision: "owner-1", changedAt: "2026-11-30T12:00:00.000Z", changedBy: "route-test" },
  accessGrants: [],
  credential: { credentialId: "credential-1", revision: "credential-1", fingerprint: "fingerprint-1", issuedAt: "2026-11-30T12:00:00.000Z" },
  profile: { profileId: "profile-1", revision: "profile-1", adapterId: "linux.ssh", adapterVersion: "1.0" },
  health: { state: "healthy" as const, observedAt: "2026-11-30T12:00:00.000Z", quality: "good" as const, runtimeVersion: "1.0", adapterVersion: "1.0", compatibilityKey: "linux:1" },
  enrolledAt: "2026-11-30T12:00:00.000Z",
};

test("daemon runtime upgrade routes keep owner/device scope and execute through registered target", async t => {
  const lifecycle = new DeviceLifecycleManager({ now: () => "2026-11-30T12:01:00.000Z" });
  lifecycle.enroll(record);
  const manager = new DeviceRuntimeUpgradeManager({ lifecycle, now: () => "2026-11-30T12:01:00.000Z", createUpgradeId: () => "route-upgrade-1" });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, {
    deviceLifecycleManager: lifecycle,
    deviceRuntimeUpgradeManager: manager,
    deviceRuntimeUpgradeExecutors: {
      get: () => ({
        apply: () => undefined,
        verify: () => ({ state: "healthy" as const, observedAt: "2026-11-30T12:01:00.000Z", quality: "good" as const, runtimeVersion: "2.0", adapterVersion: "2.0", compatibilityKey: "linux:2" }),
        rollback: () => undefined,
      }),
    },
  });
  t.after(async () => { await daemon.stop(); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const owner = "user%3Aroute-upgrade";
  const plan = await fetch(`${base}/device-support/lifecycle/${record.deviceId}/upgrades?ownerScope=${owner}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ownerScope: "user:route-upgrade", deviceId: record.deviceId, expectedLifecycleRevision: "4",
      targetProfile: { profileId: "profile-2", revision: "profile-2", adapterId: "linux.ssh", adapterVersion: "2.0" },
      targetRuntimeVersion: "2.0", binding: { runtimeId: "edge-1", runtimeKind: "edge", routeRevision: "route-1" },
    }),
  });
  assert.equal(plan.status, 201);
  const upgrade = (await plan.json() as { upgrade: { upgradeId: string } }).upgrade;
  const execute = await fetch(`${base}/device-support/lifecycle/${record.deviceId}/upgrades/${upgrade.upgradeId}/execute?ownerScope=${owner}`, { method: "POST" });
  assert.equal(execute.status, 200);
  assert.equal((await execute.json() as { upgrade: { state: string } }).upgrade.state, "completed");
  const wrongOwner = await fetch(`${base}/device-support/lifecycle/${record.deviceId}/upgrades/${upgrade.upgradeId}?ownerScope=user%3Aother`);
  assert.equal(wrongOwner.status, 403);
});
