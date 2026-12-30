import test from "node:test";
import assert from "node:assert/strict";
import { isPcMobileArtifactChunkV1, isPcMobileCollaborationMessageV1, isPcMobileTaskBindingV1 } from "../dist/pc-mobile-collaboration.js";

const task = { taskId: "task-1", mobileOwnerId: "mobile-1", targetDeviceId: "device-1", targetConnectionRevision: "conn-1", mobileJournalRevision: 3 } as const;
test("PC-Mobile messages retain the phone-owned target binding", () => {
  assert.equal(isPcMobileTaskBindingV1(task), true);
  assert.equal(isPcMobileCollaborationMessageV1({ schemaVersion: "1.0", messageId: "m-1", kind: "proposal", collaborationId: "c-1", senderId: "pc-1", sequence: 1, task, createdAt: "2026-11-29T00:00:00.000Z" }), true);
  assert.equal(isPcMobileCollaborationMessageV1({ schemaVersion: "1.0", messageId: "m-1", kind: "proposal", collaborationId: "c-1", senderId: "pc-1", sequence: 0, task, createdAt: "2026-11-29T00:00:00.000Z" }), false);
  assert.equal(isPcMobileCollaborationMessageV1({ schemaVersion: "1.0", messageId: "m-2", kind: "receipt", collaborationId: "c-1", senderId: "pc-1", sequence: 1, task, payload: { status: "succeeded" }, createdAt: "2026-11-29T00:00:00.000Z" }), false);
});

test("project actions require the PC workspace and the phone authorization revision", () => {
  const projectTask = {
    ...task,
    workspaceBindingId: "workspace-1",
    projectAction: { actionId: "build-1", workspaceId: "workspace-1", kind: "build" as const },
    mobileAuthorizationRevision: "target-auth-4",
  };
  assert.equal(isPcMobileTaskBindingV1(projectTask), true);
  assert.equal(isPcMobileTaskBindingV1({ ...projectTask, projectAction: { ...projectTask.projectAction, workspaceId: "workspace-2" } }), false);
  assert.equal(isPcMobileTaskBindingV1({ ...projectTask, mobileAuthorizationRevision: undefined }), false);
  assert.equal(isPcMobileTaskBindingV1({ ...projectTask, workspaceBindingId: undefined }), false);
});

test("bounded artifact messages validate target binding and chunk limits", () => {
  const base = { transferId: "transfer-1", artifactId: "artifact-1", sourceWorkspaceId: "workspace-1", targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision };
  const chunk = { ...base, offset: 0, bytesBase64: Buffer.from("hello").toString("base64") };
  assert.equal(isPcMobileArtifactChunkV1(chunk), true);
  assert.equal(isPcMobileArtifactChunkV1({ ...chunk, targetConnectionRevision: "" }), false);
  assert.equal(isPcMobileCollaborationMessageV1({ schemaVersion: "1.0", messageId: "artifact-1", kind: "artifact_chunk", collaborationId: "c-1", senderId: "pc-1", sequence: 1, task, payload: chunk, createdAt: "2026-11-29T00:00:00.000Z" }), true);
  assert.equal(isPcMobileArtifactChunkV1({ ...chunk, bytesBase64: Buffer.alloc(64 * 1024 + 1).toString("base64") }), false);
  assert.equal(isPcMobileArtifactChunkV1({ ...chunk, offset: -1 }), false);
});
