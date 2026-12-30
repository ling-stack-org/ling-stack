import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  MobileDeviceExecutionOwner,
  SqliteMobileDeviceExecutionJournal,
} from "../dist/index.js";

test("sqlite mobile execution journal survives owner restart with an uncertain attempt", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-mobile-execution-"));
  const databasePath = join(directory, "mobile.sqlite");
  try {
    const firstJournal = new SqliteMobileDeviceExecutionJournal({ databasePath });
    const first = new MobileDeviceExecutionOwner({ ownerId: "phone-1", journal: firstJournal });
    first.createTask({
      taskId: "task-1",
      targetDeviceId: "device-1",
      binding: {
        transport: "lan",
        protocol: "modbus_tcp",
        endpointRef: "lan://device-1:502",
        connectionRevision: "connection-1",
        protocolProfile: {
          schemaVersion: "1.0",
          host: "device-1",
          port: 502,
          unitId: 1,
          profileRevision: "profile-1",
        },
        requiresOsPermission: false,
        requiresTargetAuthorization: true,
        networkScoped: true,
      },
    });
    first.authorizeTarget("task-1");
    first.connect("task-1");
    first.beginAction("task-1", {
      attemptId: "attempt-1",
      actionId: "read-register",
      capabilitySnapshotId: "snapshot-1",
      requiresApproval: false,
      approved: false,
    });
    const suspended = first.suspend("task-1");
    assert.equal(suspended.taskStatus, "unknown");
    firstJournal.close();

    const secondJournal = new SqliteMobileDeviceExecutionJournal({ databasePath });
    const second = new MobileDeviceExecutionOwner({ ownerId: "phone-1", journal: secondJournal });
    assert.equal(second.restore("task-1").taskStatus, "unknown");
    assert.equal(second.restore("task-1").currentAttempt?.attemptId, "attempt-1");
    assert.equal(secondJournal.list("phone-1").length, 1);
    assert.equal(second.reconcileUnknown("task-1", "verified", ["observation-1"]).taskStatus, "succeeded");
    secondJournal.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
