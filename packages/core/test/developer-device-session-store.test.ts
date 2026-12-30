import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DeveloperDeviceSessionStoreError, SqliteDeveloperDeviceSessionStore } from "../dist/storage/sqlite/developer-device-session-store.js";

const target = { deviceId: "head-unit-1", kind: "head_unit" as const, connectionRevision: "conn-1", profileRevision: "profile-1", authorizationRevision: "auth-1", transports: ["adb"] as const };
const session = {
  schemaVersion: "1.0" as const,
  sessionId: "session-1",
  ownerId: "mobile-1",
  workspaceId: "workspace-1",
  mode: "developer" as const,
  state: "running" as const,
  target,
  effectiveCapabilities: ["adb:install"],
  tools: [],
  jobs: [{ jobId: "job-1", kind: "install" as const, state: "running" as const, sessionId: "session-1", targetDeviceId: "head-unit-1", startedAt: "2026-11-29T00:00:00.000Z", reconnectRevision: 0, outputRefs: [] }],
  createdAt: "2026-11-29T00:00:00.000Z",
  updatedAt: "2026-11-29T00:00:00.000Z",
};

test("developer session store survives reopen and recovers in-flight jobs as unknown", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "ling-developer-session-store-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = join(directory, "sessions.sqlite");
  const first = new SqliteDeveloperDeviceSessionStore({ databasePath });
  try {
    const saved = first.save(session);
    assert.equal(saved.revision, 1);
  } finally {
    first.close();
  }

  const reopened = new SqliteDeveloperDeviceSessionStore({ databasePath });
  try {
    assert.equal(reopened.get("session-1")?.jobs[0]?.state, "running");
    const recovered = reopened.recoverInFlight("2026-11-29T00:00:05.000Z");
    assert.equal(recovered[0]?.state, "reconnecting");
    assert.equal(recovered[0]?.jobs[0]?.state, "unknown");
    assert.equal(reopened.get("session-1")?.jobs[0]?.errorCode, "unknown_outcome");
  } finally {
    reopened.close();
  }
});

test("developer session store fences stale revisions", () => {
  const store = new SqliteDeveloperDeviceSessionStore();
  const saved = store.save(session);
  assert.throws(() => store.save({ ...session, updatedAt: "2026-11-29T00:00:01.000Z" }, saved.revision - 1), (error: unknown) =>
    error instanceof DeveloperDeviceSessionStoreError && error.code === "revision_conflict");
  store.close();
});
