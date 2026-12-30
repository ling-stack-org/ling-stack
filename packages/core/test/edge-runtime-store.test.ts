import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  EdgeRuntimeManager,
  SqliteEdgeRuntimeStore,
  SqliteEdgeRuntimeStoreError,
} from "../dist/index.js";

const identity = {
  runtimeId: "edge-1", ownerScope: "workspace-1", kind: "linux_edge" as const,
  publicKeyFingerprint: "fingerprint-1", contractMajor: 1 as const, runtimeVersion: "0.1.0", runtimeEpoch: 1,
};
const grant = {
  grantId: "grant-1", runtimeId: "edge-1", ownerScope: "workspace-1",
  issuedAt: "2026-11-29T12:00:00.000Z", expiresAt: "2026-11-29T12:01:00.000Z", challengeNonce: "nonce-1", allowedTransports: ["rs485" as const],
};
const proof = { runtimeId: "edge-1", publicKeyFingerprint: "fingerprint-1", challengeNonce: "nonce-1", verifiedAt: "2026-11-29T12:00:00.000Z" };

test("SQLite rejects a receipt inconsistent with a durable Edge dispatch intent", t => {
  const store = new SqliteEdgeRuntimeStore();
  t.after(() => store.close());
  const intent = {
    runtimeId: identity.runtimeId, runtimeEpoch: identity.runtimeEpoch, operationId: "write", idempotencyKey: "write-once",
    bindingId: "binding", deviceId: "target", connectionRevision: "revision", kind: "execute", leaseId: "lease",
    fingerprint: "sha256:" + "f".repeat(64), issuedAt: grant.issuedAt, status: "in_flight",
  } as const;
  store.writeOperationIntent(intent);
  const byKey = () => store.readOperationIntent(identity.runtimeId, intent.idempotencyKey);
  const byOperation = () => store.readOperationIntentByOperationId(identity.runtimeId, intent.operationId);
  assert.deepEqual(byKey(), intent);
  const result = {
    schemaVersion: "1.0", operationId: intent.operationId, runtimeId: intent.runtimeId, runtimeEpoch: intent.runtimeEpoch,
    leaseId: intent.leaseId, status: "completed", startedAt: intent.issuedAt, finishedAt: "2026-11-29T12:00:05.000Z", journalHead: 1,
  } as const;
  const replace = store.database.prepare("UPDATE edge_runtime_operation_intents SET operation_status=?,result_json=?");
  const invalidStorage = (error: unknown) => error instanceof SqliteEdgeRuntimeStoreError && error.code === "invalid_storage";
  for (const [status, receipt] of [
    ["in_flight", result], ["uncertain", result], ["completed", null],
    ["completed", { ...result, operationId: "foreign" }], ["completed", { ...result, leaseId: "foreign" }],
    ["completed", { ...result, runtimeId: "foreign" }], ["completed", { ...result, runtimeEpoch: 2 }],
    ["completed", { ...result, schemaVersion: "2.0" }], ["completed", { ...result, finishedAt: "2026-11-29T11:59:59.000Z" }],
  ] as const) {
    replace.run(status, receipt === null ? null : JSON.stringify(receipt));
    assert.throws(byKey, invalidStorage);
    assert.throws(byOperation, invalidStorage);
  }
  const completed = { ...intent, status: "completed", result } as const;
  store.updateOperationIntent(completed);
  assert.deepEqual(byOperation(), completed);
});

test("sqlite edge runtime store reopens enrollment, bridge, health, and revoke state", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-edge-runtime-"));
  const databasePath = join(directory, "edge.sqlite");
  try {
    const firstStore = new SqliteEdgeRuntimeStore({ databasePath });
    const first = new EdgeRuntimeManager({ store: firstStore, now: () => "2026-11-29T12:00:02.000Z" });
    first.enroll(identity, grant, proof);
    first.bind("edge-1", {
      bindingId: "binding-1", runtimeId: "edge-1", deviceId: "device-1", transport: "rs485",
      channelRef: "usb://adapter-1/channel-0", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-1", active: true,
    });
    first.updateHealth("edge-1", { status: "online", observedAt: "2026-11-29T12:00:02.000Z", journalHead: 4, activeLeaseCount: 1 });
    firstStore.close();

    const secondStore = new SqliteEdgeRuntimeStore({ databasePath });
    const second = new EdgeRuntimeManager({ store: secondStore, now: () => "2026-11-29T12:00:03.000Z" });
    assert.equal(second.assertDispatchable("edge-1").health.journalHead, 4);
    assert.equal(secondStore.list("workspace-1").length, 1);
    assert.equal(second.revoke("edge-1").health.status, "revoked");
    secondStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
