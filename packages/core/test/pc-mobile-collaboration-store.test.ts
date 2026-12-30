import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PcMobileCollaborationManager } from "../dist/pc-mobile-collaboration.js";
import { PcMobileCollaborationStoreError, SqlitePcMobileCollaborationStore } from "../dist/storage/sqlite/pc-mobile-collaboration-store.js";

const record = {
  schemaVersion: "1.0" as const,
  collaborationId: "collaboration-1",
  state: "running" as const,
  task: { taskId: "task-1", mobileOwnerId: "mobile-1", targetDeviceId: "head-unit-1", targetConnectionRevision: "conn-1", mobileJournalRevision: 2 },
  pcId: "pc-1",
  mobileId: "mobile-1",
  lastMobileRevision: 2,
  lastPcSequence: 1,
  updatedAt: "2026-11-29T00:00:00.000Z",
};

test("PC-Mobile collaboration store survives reopen and deduplicates message ids", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "ling-pc-mobile-store-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = join(directory, "collaboration.sqlite");
  const first = new SqlitePcMobileCollaborationStore({ databasePath });
  try {
    const saved = first.save(record);
    assert.equal(saved.revision, 1);
    assert.equal(first.recordMessage("collaboration-1", "message-1", 1, "2026-11-29T00:00:01.000Z"), true);
    assert.equal(first.recordMessage("collaboration-1", "message-1", 1, "2026-11-29T00:00:01.000Z"), false);
  } finally {
    first.close();
  }

  const reopened = new SqlitePcMobileCollaborationStore({ databasePath });
  try {
    assert.equal(reopened.get("collaboration-1")?.task.mobileOwnerId, "mobile-1");
    assert.equal(reopened.hasMessage("collaboration-1", "message-1"), true);
  } finally {
    reopened.close();
  }
});

test("PC-Mobile collaboration store fences stale revisions and unknown collaborations", () => {
  const store = new SqlitePcMobileCollaborationStore();
  const saved = store.save(record);
  assert.throws(() => store.save({ ...record, updatedAt: "2026-11-29T00:00:02.000Z" }, saved.revision - 1), (error: unknown) =>
    error instanceof PcMobileCollaborationStoreError && error.code === "revision_conflict");
  assert.throws(() => store.recordMessage("missing", "message-1", 1, "2026-11-29T00:00:01.000Z"), (error: unknown) =>
    error instanceof PcMobileCollaborationStoreError && error.code === "not_found");
  store.close();
});

test("applying a receipt commits its exact message and owner result in one SQLite transaction", () => {
  const store = new SqlitePcMobileCollaborationStore();
  const manager = new PcMobileCollaborationManager({ persistence: store });
  manager.create(record.collaborationId, record.pcId, record.mobileId, record.task, record.updatedAt);
  const message = {
    schemaVersion: "1.0" as const, collaborationId: record.collaborationId, messageId: "receipt-1", senderId: record.mobileId,
    sequence: 1, kind: "receipt" as const, task: record.task, createdAt: record.updatedAt,
    payload: { taskId: record.task.taskId, attemptId: "attempt-1", actionId: "observe", status: "succeeded" as const,
      mobileJournalRevision: 3, observedAt: record.updatedAt },
  };
  try {
    store.database.exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON pc_mobile_applied_messages BEGIN SELECT RAISE(FAIL, 'storage interrupted'); END");
    assert.throws(() => manager.applyMessage(message, record.updatedAt), /storage interrupted/);
    assert.equal(store.getVersioned(record.collaborationId)?.revision, 1);
    assert.equal(store.hasMessage(record.collaborationId, message.messageId), false);
    assert.equal(manager.get(record.collaborationId).lastReceipt, undefined);
    store.database.exec("DROP TRIGGER fail_receipt");
    assert.equal(manager.applyMessage(message, record.updatedAt).lastReceipt?.attemptId, "attempt-1");
    assert.equal(store.getVersioned(record.collaborationId)?.revision, 2);
    const fresh = new PcMobileCollaborationManager({ persistence: store });
    assert.deepEqual(fresh.applyMessage(message, record.updatedAt).lastReceipt, message.payload);
    assert.throws(() => fresh.applyMessage({ ...message, payload: { ...message.payload, attemptId: "changed" } }, record.updatedAt), /another message/);
    assert.equal(store.getVersioned(record.collaborationId)?.revision, 2);
  } finally {
    store.close();
  }
});

test("SQLite persists independent PC and Mobile artifact sequences across reopen", () => {
  const store = new SqlitePcMobileCollaborationStore();
  const manager = new PcMobileCollaborationManager({ persistence: store });
  manager.create("artifact-collaboration", "pc-1", "mobile-1", {
    taskId: "artifact-task", mobileOwnerId: "mobile-1", workspaceBindingId: "workspace-1", targetDeviceId: "phone-1", targetConnectionRevision: "conn-1", mobileJournalRevision: 0,
  }, record.updatedAt);
  const offer = manager.offerArtifact("artifact-collaboration", {
    artifactId: "artifact-1", contentSha256: "a".repeat(64), createdAt: record.updatedAt,
  }, "transfer-1", "2026-11-29T00:05:00.000Z", record.updatedAt, 1);
  const accept = {
    schemaVersion: "1.0" as const, collaborationId: "artifact-collaboration", messageId: "accept-1", senderId: "mobile-1", sequence: 1,
    kind: "artifact_accept" as const, task: { ...manager.get("artifact-collaboration").task }, createdAt: record.updatedAt,
    payload: { transferId: offer.transferId, artifactId: offer.artifact.artifactId, sourceWorkspaceId: "workspace-1", targetDeviceId: "phone-1", targetConnectionRevision: "conn-1", acceptedAt: record.updatedAt },
  };
  manager.applyMessage(accept, record.updatedAt);
  assert.equal(manager.get("artifact-collaboration").lastMobileSequence, 1);
  const database = store.database;
  const row = database.prepare("SELECT last_mobile_sequence FROM pc_mobile_collaborations WHERE collaboration_id=?").get("artifact-collaboration") as { last_mobile_sequence: number };
  assert.equal(row.last_mobile_sequence, 1);
  const reopened = new PcMobileCollaborationManager({ persistence: store });
  assert.equal(reopened.applyMessage(accept, record.updatedAt).artifactTransfer?.state, "accepted");
  store.close();
});
