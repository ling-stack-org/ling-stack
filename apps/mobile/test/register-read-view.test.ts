import assert from "node:assert/strict";
import test from "node:test";
import type { RemoteAccessPolicySummaryV1, RemoteRegisterReadReviewV1 } from "@ling-stack/contracts";
import { createInitialRemoteClientState, reduceRemoteClientState } from "@ling-stack/remote-client";
import { registerReadView } from "../src/features/device/register-read-view.ts";

const policy: RemoteAccessPolicySummaryV1 = {
  version: 1, workspaceId: "workspace", workspaceBindingId: "pairing", policyVersion: 1,
  conversationAccess: { mode: "all_in_workspace", kinds: ["conversation"] },
  capabilities: ["conversation.read", "device.read", "device.approve", "device.revoke"],
};
const pending: RemoteRegisterReadReviewV1 = {
  taskId: "task", actionId: "action", targetLabel: "bench", endpointLabel: "localhost:502",
  unitId: 1, functionCode: 3, address: 10, quantity: 1, shareReading: true,
  status: "awaiting_approval", expiresAt: "2026-12-26T10:30:00.000Z",
  approval: { capabilitySnapshotId: "cap", connectionRevision: "revision", normalizedInputDigest: "a".repeat(64) },
};
const previous = { sessionId: "old", rows: [pending] };
const syncedAt = "2026-12-26T10:20:00.000Z";
const state = reduceRemoteClientState({
  ...createInitialRemoteClientState(), policy, workspaceBindingId: policy.workspaceBindingId, connection: "connected",
}, { type: "register_read_history", reads: previous.rows, syncedAt });

test("offline register status has no live review, endpoint, approval or reading", () => {
  for (const connection of ["connecting", "disconnected", "reconnecting"] as const) {
    assert.deepEqual(registerReadView({ ...state, connection }, "old", previous), {
      history: { syncedAt, rows: [{
        taskId: "task", targetLabel: "bench", unitId: 1, functionCode: 3, address: 10, quantity: 1, status: "awaiting_approval",
      }] },
    });
  }
});

test("a new review session replaces the historical view, including an empty authoritative list", () => {
  assert.deepEqual(registerReadView(state, "new", previous), { history: state.registerReadHistory });
  const current = { sessionId: "new", rows: [{ ...pending, approval: undefined, status: "succeeded" as const, values: [4218] }] };
  assert.deepEqual(registerReadView(state, "new", current), { current: current.rows });
  assert.deepEqual(registerReadView(state, "new", { sessionId: "new", rows: [] }), { current: [] });
  const refreshed = reduceRemoteClientState(state, { type: "register_read_history", reads: current.rows, syncedAt });
  assert.equal(refreshed.registerReadHistory?.rows[0]?.status, "succeeded");
  assert.ok(!JSON.stringify(refreshed.registerReadHistory).includes("4218"));
});

test("no old review is visible across revocation, workspace change or missing review authority", () => {
  assert.deepEqual(registerReadView({ ...state, connection: "revoked" }, "old", previous), {});
  assert.deepEqual(registerReadView({ ...state, workspaceBindingId: "other" }, "old", previous), {});
  assert.deepEqual(registerReadView(state, undefined, previous), {});
  for (const capability of ["device.read", "device.approve"] as const) {
    const restricted = { ...state, policy: { ...policy, capabilities: [capability] } };
    assert.deepEqual(registerReadView(restricted, "old", previous), {});
  }
});
