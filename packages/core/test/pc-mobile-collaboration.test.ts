import test from "node:test";
import assert from "node:assert/strict";
import { PcMobileCollaborationManager, PcMobileCollaborationError } from "../dist/pc-mobile-collaboration.js";

const task = { taskId: "task-1", mobileOwnerId: "mobile-1", targetDeviceId: "device-1", targetConnectionRevision: "conn-1", mobileJournalRevision: 1 } as const;
const artifact = { artifactId: "app-1", contentSha256: "b".repeat(64), createdAt: "2026-11-29T00:00:00.000Z" } as const;
test("PC assists while Mobile owns the task and receipts", () => {
  const manager = new PcMobileCollaborationManager();
  manager.create("c", "pc-1", "mobile-1", task, "2026-11-29T00:00:00.000Z");
  manager.accept("c", 1, "2026-11-29T00:00:01.000Z");
  manager.offerArtifact("c", artifact, "transfer-1", "2026-11-29T01:00:00.000Z", "2026-11-29T00:00:02.000Z");
  manager.recordReceipt("c", { taskId: "task-1", attemptId: "a", actionId: "install", status: "unknown", mobileJournalRevision: 2, observedAt: "2026-11-29T00:00:03.000Z" }, "2026-11-29T00:00:03.000Z");
  assert.equal(manager.get("c").state, "unknown");
  assert.throws(() => manager.accept("c", 1, "2026-11-29T00:00:04.000Z"), (error: unknown) => error instanceof PcMobileCollaborationError && error.code === "stale_revision");
});

test("collaboration message sequences advance when a receipt is applied", () => {
  const manager = new PcMobileCollaborationManager();
  manager.create("c-seq", "pc-1", "mobile-1", task, "2026-11-29T00:00:00.000Z");
  const message = {
    schemaVersion: "1.0" as const,
    messageId: "message-1",
    kind: "receipt" as const,
    collaborationId: "c-seq",
    senderId: "pc-1",
    sequence: 1,
    task,
    payload: { taskId: "task-1", attemptId: "attempt-1", actionId: "install", status: "unknown" as const, mobileJournalRevision: 2, observedAt: "2026-11-29T00:00:02.000Z" },
    createdAt: "2026-11-29T00:00:02.000Z",
  };
  manager.applyMessage(message, "2026-11-29T00:00:02.000Z");
  assert.equal(manager.get("c-seq").lastPcSequence, 1);
  assert.throws(() => manager.applyMessage({ ...message, messageId: "message-2" }, "2026-11-29T00:00:03.000Z"), (error: unknown) =>
    error instanceof PcMobileCollaborationError && error.code === "stale_revision");
});

test("project artifact offers remain bound to the PC project workspace and Mobile authorization revision", () => {
  const manager = new PcMobileCollaborationManager();
  const projectTask = {
    ...task,
    workspaceBindingId: "workspace-1",
    projectAction: { actionId: "build-1", workspaceId: "workspace-1", kind: "build" as const },
    mobileAuthorizationRevision: "target-auth-4",
  } as const;
  manager.create("project-c", "pc-1", "mobile-1", projectTask, "2026-11-29T00:00:00.000Z");
  const offer = manager.offerArtifact("project-c", artifact, "transfer-project", "2026-11-29T01:00:00.000Z", "2026-11-29T00:00:01.000Z");
  assert.equal(offer.sourceWorkspaceId, "workspace-1");
  assert.throws(() => manager.applyMessage({
    schemaVersion: "1.0", messageId: "project-wrong-workspace", kind: "artifact_offer", collaborationId: "project-c", senderId: "pc-1", sequence: 1,
    task: { ...projectTask, projectAction: { ...projectTask.projectAction, workspaceId: "workspace-2" } },
    payload: offer, createdAt: "2026-11-29T00:00:02.000Z",
  }, "2026-11-29T00:00:02.000Z"), /Invalid PC-Mobile collaboration message/u);
});
