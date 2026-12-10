import assert from "node:assert/strict";
import test from "node:test";
import type {
  DesktopCuaDriverAvailabilityV1,
  DesktopCuaDriverLeaseRevokeV1,
  DesktopCuaDriverLeaseV1,
} from "@ling-stack/contracts";
import {
  CuaDriverAvailabilityPublisher,
  type CuaDriverAvailabilityAuthority,
} from "../dist/main/cua-driver/availability-publisher.js";
import {
  CuaDriverDesktopCoordinator,
  type CuaDriverCoordinatorSnapshot,
} from "../dist/main/cua-driver/coordinator.js";
import { createA34CoordinatorArtifactFixture } from "./support/a34-coordinator-artifact-fixture.mjs";

test("lazy coordinator restart preserves its lease and drops queued prior-generation availability", {
  skip: process.platform !== "darwin",
  timeout: 10_000,
}, async (t) => {
  const fixture = await createA34CoordinatorArtifactFixture(t);
  let markFirstReport!: () => void;
  const firstReport = new Promise<void>(resolve => { markFirstReport = resolve; });
  let releaseReports!: () => void;
  const reportGate = new Promise<void>(resolve => { releaseReports = resolve; });
  const reports: DesktopCuaDriverAvailabilityV1[] = [];
  const snapshots: CuaDriverCoordinatorSnapshot[] = [];
  const publishedLeases: DesktopCuaDriverLeaseV1[] = [];
  const revokedLeases: DesktopCuaDriverLeaseRevokeV1[] = [];
  let spawnCount = 0;
  const authority: CuaDriverAvailabilityAuthority = {
    desktopInstanceId: "desktop-a34-producer-fixture",
    desktopInstanceEpoch: 1,
    bridgeConnectionId: "bridge-a34-producer-fixture",
    daemonAuthorityEpoch: "authority-a34-producer-fixture",
    workspaceCwd: fixture.workspaceCwd,
    platform: "darwin",
    readinessDetailsV1: false,
  };
  const availabilityPublisher = new CuaDriverAvailabilityPublisher({
    authority,
    client: {
      async publish(report) {
        reports.push(report);
        if (reports.length === 1) {
          markFirstReport();
          await reportGate;
        }
      },
    },
  });
  const coordinator = new CuaDriverDesktopCoordinator({
    platform: "darwin",
    architecture: "arm64",
    resourcesPath: fixture.resourcesPath,
    userDataPath: fixture.userDataPath,
    workspaceCwd: fixture.workspaceCwd,
    daemonBaseUrl: "http://127.0.0.1:17891",
    desktopInstanceId: authority.desktopInstanceId,
    bridgeContext: { ...authority, bridgeToken: "a34-fixture-only-bridge" },
    featureFlags: {
      bundledEmbedded: { darwin: true, win32: false },
      packagedProvider: { darwin: true, win32: false },
    },
    processLifecycle: {
      lifetimeBoundary: "test-fixture",
      spawn() { spawnCount += 1; throw new Error("a34_synthetic_payload_must_not_spawn"); },
      async terminate() {},
    },
    leaseClient: {
      async publish(value) { publishedLeases.push(value); },
      async revoke(value) { revokedLeases.push(value); },
    },
    availabilityPublisher,
    onStateChanged(snapshot) { snapshots.push(snapshot); },
  });
  try {
    const first = await coordinator.enable();
    assert.equal(first.generation, 1);
    assert.equal(first.lifecycle, "active");
    assert.equal(first.providerState, "desktop_unavailable");
    await firstReport;
    assert.equal(reports[0].generation, 0);

    const restarted = await coordinator.restart("a34_permission_refresh_fixture");
    assert.equal(restarted.generation, 2);
    assert.equal(restarted.lifecycle, "active");
    assert.deepEqual(publishedLeases.map(lease => lease.generation), [1, 2]);
    assert.deepEqual(revokedLeases.map(lease => lease.generation), [1]);
    assert.ok(snapshots.some(snapshot => snapshot.lifecycle === "stopping" && snapshot.generation === 1));
    assert.ok(snapshots.some(snapshot => snapshot.lifecycle === "validating" && snapshot.generation === 1));
    assert.equal(reports.length, 1);

    releaseReports();
    await availabilityPublisher.close();
    assert.deepEqual(reports.map(report => report.generation), [0]);
    assert.equal(reports[0].providerState, "included");
    assert.ok(publishedLeases.every(lease => lease.bridgeConnectionId === authority.bridgeConnectionId));
    assert.equal(spawnCount, 0);
  } finally {
    releaseReports();
    await coordinator.shutdown();
  }
});
