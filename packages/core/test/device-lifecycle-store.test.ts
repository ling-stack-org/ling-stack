import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { DeviceLifecycleStoreError, SqliteDeviceLifecycleStore } from "../dist/storage/sqlite/device-lifecycle-store.js";

const base = {
  schemaVersion: "1.0" as const,
  deviceId: "dev-1",
  kind: "linux" as const,
  lifecycleState: "active" as const,
  lifecycleRevision: "1",
  ownership: { ownerScope: "user:u1", revision: "o1", changedAt: "2026-11-29T12:00:00Z", changedBy: "u1" },
  accessGrants: [],
  credential: { credentialId: "cred-1", revision: "c1", fingerprint: "fp", issuedAt: "2026-11-29T12:00:00Z" },
  profile: { profileId: "p1", revision: "p1", adapterId: "linux.ssh", adapterVersion: "1.0" },
  health: { state: "healthy" as const, observedAt: "2026-11-29T12:00:00Z", quality: "good" as const, runtimeVersion: "1.0", adapterVersion: "1.0", compatibilityKey: "linux:1" },
  enrolledAt: "2026-11-29T12:00:00Z",
};

test("lifecycle records survive reopen and preserve ownership and profile history", t => {
  const root = mkdtempSync(join(tmpdir(), "ling-device-lifecycle-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const databasePath = join(root, "state.sqlite");
  const first = new SqliteDeviceLifecycleStore({ databasePath });
  first.enroll(base);
  const updated = {
    ...base,
    lifecycleRevision: "2",
    ownership: { ...base.ownership, ownerScope: "user:u2", revision: "o2", changedAt: "2026-11-29T12:01:00Z" },
    profileHistory: [base.profile],
    profile: { ...base.profile, revision: "p2", adapterVersion: "1.1" },
  };
  first.save(updated, "1");
  first.close();

  const reopened = new SqliteDeviceLifecycleStore({ databasePath });
  assert.deepEqual(reopened.get("dev-1"), updated);
  assert.equal(reopened.list("user:u2").length, 1);
  reopened.close();
});

test("lifecycle save uses compare-and-swap and retirement fences dispatch", () => {
  const store = new SqliteDeviceLifecycleStore();
  store.enroll(base);
  const updated = { ...base, lifecycleRevision: "2", lifecycleState: "retired" as const, retiredAt: "2026-11-29T12:02:00Z" };
  store.save(updated, "1");
  assert.throws(() => store.save({ ...base, lifecycleRevision: "3" }, "1"), (error: unknown) =>
    error instanceof DeviceLifecycleStoreError && error.code === "revision_conflict");
  assert.throws(() => store.assertDispatchable("dev-1", "2026-11-29T12:03:00Z"), (error: unknown) =>
    error instanceof DeviceLifecycleStoreError && error.code === "not_dispatchable");
  store.close();
});
