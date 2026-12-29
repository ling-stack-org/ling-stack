import assert from "node:assert/strict";
import test from "node:test";
import { ComputerUseProjectionRegistry } from "../dist/features/computer-use/registry.js";
import { buildRemoteComputerUseSnapshot } from "../dist/features/remote-access/computer-use-projection.js";

test("remote Computer Use projection strips native and provider-only fields", () => {
  const registry = new ComputerUseProjectionRegistry({ now: () => new Date("2026-12-28T10:00:00.000Z") });
  registry.upsert("/tmp/ling-workspace", {
    sessionId: "computer_use_run-1",
    conversationId: "conversation-1",
    runId: "run-secret",
    workUnitId: "work-unit-secret",
    status: "waiting_for_approval",
    target: {
      kind: "window",
      displayName: "Editor",
      applicationId: "com.example.editor",
    },
    preview: {
      descriptorId: "descriptor-secret",
      revision: 2,
      cursorAvailable: true,
    },
    approvalRequired: { approvalId: "approval-secret", summary: "需要确认" },
    lastAction: {
      schemaVersion: 1,
      actionId: "action-1",
      auditId: "audit-1",
      accepted: true,
      verification: "verified",
      delivery: "background",
      treeDiff: { added: [1], removed: [], changed: [2], truncated: false },
    },
    startedAt: "2026-12-28T09:59:00.000Z",
    updatedAt: "2026-12-28T10:00:00.000Z",
  });

  const snapshot = buildRemoteComputerUseSnapshot({
    registry,
    workspaceCwd: "/tmp/ling-workspace",
    workspaceId: "workspace-1",
    workspaceBindingId: "binding-1",
    generatedAt: "2026-12-28T10:00:01.000Z",
  });
  assert.deepEqual(snapshot, {
    workspaceId: "workspace-1",
    workspaceBindingId: "binding-1",
    generatedAt: "2026-12-28T10:00:01.000Z",
    sessions: [{
      workspaceId: "workspace-1",
      sessionId: "computer_use_run-1",
      status: "waiting_for_approval",
      target: { kind: "window", displayName: "Editor" },
      revision: 1,
      latestReceipt: {
        schemaVersion: 1,
        actionId: "action-1",
        auditId: "audit-1",
        accepted: true,
        verification: "verified",
        delivery: "background",
        treeDiff: { added: [1], removed: [], changed: [2], truncated: false },
      },
      treeDiff: { added: [1], removed: [], changed: [2], truncated: false },
      approvalRequired: { summary: "Computer Use 需要在电脑端确认" },
      updatedAt: "2026-12-28T10:00:00.000Z",
    }],
  });
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes("run-secret"), false);
  assert.equal(serialized.includes("descriptor-secret"), false);
  assert.equal(serialized.includes("approval-secret"), false);
  assert.equal(serialized.includes("com.example.editor"), false);
});
