import assert from "node:assert/strict";
import test from "node:test";

import type { RemoteBindingV1, RemoteClientState } from "@ling-stack/remote-client";
import { resolveMobileDeveloperSessionScope } from "../src/features/developer/mobile-developer-session.ts";

const binding = {
  version: 1,
  status: "active",
  gatewayId: "gateway-1",
  deviceId: "phone-1",
  workspaceBindingId: "binding-1",
} as RemoteBindingV1;

const state = {
  connection: "connected",
  workspaceBindingId: "binding-1",
  workspace: { workspaceId: "workspace-1", workspaceBindingId: "binding-1", displayName: "Ling PC", policyVersion: 1 },
  conversations: {}, details: {}, pendingSends: {},
} as RemoteClientState;

test("Mobile developer scope derives only from an active connected pairing", () => {
  assert.deepEqual(resolveMobileDeveloperSessionScope(binding, state), {
    ownerDeviceId: "phone-1", workspaceId: "workspace-1", workspaceBindingId: "binding-1",
    gatewayId: "gateway-1", targetDeviceId: "phone-1",
  });
  assert.throws(() => resolveMobileDeveloperSessionScope(binding, { ...state, connection: "disconnected" } as RemoteClientState), /scope_unavailable/);
  assert.throws(() => resolveMobileDeveloperSessionScope({ ...binding, status: "revoked" } as RemoteBindingV1, state), /scope_unavailable/);
  assert.throws(() => resolveMobileDeveloperSessionScope(binding, { ...state, workspaceBindingId: "other-binding" } as RemoteClientState), /workspace_binding_unavailable|workspace_binding_changed/);
});
