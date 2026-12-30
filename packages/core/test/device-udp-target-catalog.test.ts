import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  HardwareProtocolUdpTargetCatalogError,
  SqliteHardwareProtocolUdpTargetCatalog,
} from "../dist/index.js";

const profile = {
  schemaVersion: "1.0" as const,
  host: "192.0.2.20",
  port: 47808,
  profileRevision: "profile-1",
  connectionRevision: "connection-1",
};

test("UDP target catalog reopens profiles and fences replace/revoke revisions", async t => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ling-hardware-udp-catalog-"));
  const databasePath = join(root, "targets.sqlite");
  const first = new SqliteHardwareProtocolUdpTargetCatalog({ databasePath });
  first.registerTarget({ targetId: "bacnet", protocol: "bacnet-ip", profile }, "2026-11-29T16:00:00.000Z");
  first.close();

  const reopened = new SqliteHardwareProtocolUdpTargetCatalog({ databasePath });
  t.after(() => {
    reopened.close();
    return rm(root, { recursive: true, force: true });
  });
  assert.deepEqual(reopened.getTarget("bacnet"), {
    targetId: "bacnet",
    protocol: "bacnet-ip",
    profile,
    lifecycleStatus: "active",
    registeredAt: "2026-11-29T16:00:00.000Z",
    updatedAt: "2026-11-29T16:00:00.000Z",
  });
  assert.throws(
    () => reopened.replaceTarget({
      targetId: "bacnet", protocol: "bacnet-ip", profile: { ...profile, connectionRevision: "connection-2" },
      expectedConnectionRevision: "stale",
    }, "2026-11-29T16:01:00.000Z"),
    (error: unknown) => error instanceof HardwareProtocolUdpTargetCatalogError && error.code === "revision_conflict",
  );
  reopened.replaceTarget({
    targetId: "bacnet", protocol: "bacnet-ip", profile: { ...profile, connectionRevision: "connection-2" },
    expectedConnectionRevision: "connection-1",
  }, "2026-11-29T16:01:00.000Z");
  reopened.revokeTarget("bacnet", "connection-2", "2026-11-29T16:02:00.000Z");
  assert.equal(reopened.listTargets().length, 0);
  assert.equal(reopened.listTargets({ includeRevoked: true })[0]?.lifecycleStatus, "revoked");
});
