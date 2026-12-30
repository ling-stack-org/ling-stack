import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  ModbusTcpTargetCatalogError,
  SqliteModbusTcpTargetCatalog,
} from "../dist/storage/sqlite/modbus-tcp-target-catalog.js";

const profile = (connectionRevision: string) => ({
  schemaVersion: "1.0" as const,
  host: "192.0.2.10",
  port: 502,
  unitId: 7,
  profileRevision: "meter-v1",
  connectionRevision,
});

test("Modbus TCP target catalog survives reopen and fences profile replacement", async () => {
  const root = await mkdtemp(join(tmpdir(), "ling-modbus-target-catalog-"));
  const databasePath = join(root, "targets.sqlite");
  try {
    const first = new SqliteModbusTcpTargetCatalog({ databasePath });
    assert.deepEqual(first.registerTarget("meter", profile("connection-1"), "2026-11-29T00:00:00.000Z"), {
      targetId: "meter",
      profile: profile("connection-1"),
      lifecycleStatus: "active",
      registeredAt: "2026-11-29T00:00:00.000Z",
      updatedAt: "2026-11-29T00:00:00.000Z",
    });
    assert.throws(
      () => first.replaceTarget("meter", profile("connection-2"), "stale", "2026-11-29T00:01:00.000Z"),
      (error: unknown) => error instanceof ModbusTcpTargetCatalogError && error.code === "revision_conflict",
    );
    assert.throws(() => first.replaceTarget("meter", { ...profile("connection-1"), unitId: 17 }, "connection-1", "2026-11-29T00:01:00.000Z"), { code: "revision_conflict" });
    const replaced = first.replaceTarget("meter", profile("connection-2"), "connection-1", "2026-11-29T00:01:00.000Z");
    assert.equal(replaced.profile.connectionRevision, "connection-2");
    first.close();

    const reopened = new SqliteModbusTcpTargetCatalog({ databasePath });
    assert.equal(reopened.getTarget("meter")?.profile.connectionRevision, "connection-2");
    assert.throws(() => reopened.replaceTarget("meter", profile("connection-1"), "connection-2", "2026-11-29T00:02:00.000Z"), { code: "revision_conflict" });
    const revoked = reopened.revokeTarget("meter", "connection-2", "2026-11-29T00:02:00.000Z");
    assert.equal(revoked.lifecycleStatus, "revoked");
    assert.equal(reopened.listTargets().length, 0);
    assert.equal(reopened.listTargets({ includeRevoked: true }).length, 1);
    assert.throws(() => reopened.registerTarget("meter", profile("connection-3"), "2026-11-29T00:03:00.000Z"), {
      code: "already_revoked",
    });
    reopened.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
