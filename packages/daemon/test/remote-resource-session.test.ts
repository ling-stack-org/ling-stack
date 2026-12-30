import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { WebSocket } from "ws";

import {
  REMOTE_RESOURCE_DELIVERY_FEATURE,
  type RemoteAccessPolicySummaryV1,
  type RemoteClientFrameV1,
  type RemoteResourcePreparationV1,
  type RemoteResourceSelectionV1,
  type RemoteResourceRelayBindingV1,
  type RemoteResourceReceiptV1,
} from "@ling-stack/contracts";
import { encodeBase64Url } from "@ling-stack/remote-protocol";
import { RemoteGatewaySession, type RemoteGatewaySessionOptions } from "../dist/features/remote-access/session.js";
import type { RemoteConversationFacade } from "../dist/features/remote-access/conversation-facade.js";

const now = "2026-12-28T10:00:00.000Z";
const bytes = new Uint8Array([0x42]);
const bindingSelection: RemoteResourceSelectionV1 = {
  action: "activate",
  workspaceBindingId: "binding-1",
  deliveryId: "delivery-1",
  resourceId: "device.mobile.profile",
  revision: "rev-1",
  artifactDigest: `sha256:${"0".repeat(64)}`,
  binding: { runtimeId: "phone-1", runtimeKind: "mobile", platform: "android", channel: "mobile_app" },
};

class ControlledWebSocket extends EventEmitter {
  readonly readyState = WebSocket.OPEN;
  readonly bufferedAmount = 0;
  readonly frames: unknown[] = [];
  closed?: { code?: number; reason?: string };

  send(value: string): void {
    this.frames.push(JSON.parse(value) as unknown);
  }

  close(code?: number, reason?: string): void {
    this.closed = { code, reason };
  }
}

const policy = (capabilities: RemoteAccessPolicySummaryV1["capabilities"]): RemoteAccessPolicySummaryV1 => ({
  version: 1,
  workspaceId: "workspace-1",
  workspaceBindingId: "binding-1",
  policyVersion: 1,
  conversationAccess: { mode: "all_in_workspace", kinds: ["channel", "conversation", "teammate_direct"] },
  capabilities,
});

function frame(type: RemoteClientFrameV1["type"], payload: Record<string, unknown>, clientSeq: number): string {
  return JSON.stringify({
    version: 1,
    type,
    messageId: `message-${clientSeq}`,
    gatewayId: "gateway-1",
    sessionId: "session-1",
    sentAt: now,
    clientSeq,
    expiresAt: "2026-12-28T10:00:30.000Z",
    payload,
  });
}

function createSession(
  socket: ControlledWebSocket,
  capabilities: RemoteAccessPolicySummaryV1["capabilities"],
  hooks: {
    readonly prepare?: RemoteGatewaySessionOptions["prepareResourceDelivery"];
    readonly read?: RemoteGatewaySessionOptions["readResourceChunk"];
    readonly complete?: RemoteGatewaySessionOptions["completeResourceDelivery"];
    readonly negotiated?: boolean;
  } = {},
): RemoteGatewaySession {
  return new RemoteGatewaySession({
    socket: socket as unknown as WebSocket,
    authenticated: {
      sessionId: "session-1",
      device: {
        deviceId: "phone-1",
        displayName: "Test phone",
        platform: "android",
        publicKeyJwk: { kty: "EC", crv: "P-256", x: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", y: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE" },
        publicKeyFingerprint: "fingerprint-1",
        deviceEpoch: 1,
        pairedAt: now,
      },
      resume: [],
      authenticatedAt: now,
      negotiatedFeatures: hooks.negotiated === false ? [] : [REMOTE_RESOURCE_DELIVERY_FEATURE],
    },
    gatewayId: "gateway-1",
    facade: {} as unknown as RemoteConversationFacade,
    prepareResourceDelivery: hooks.prepare,
    readResourceChunk: hooks.read,
    completeResourceDelivery: hooks.complete,
    policy: policy(capabilities),
    now: () => now,
  });
}

async function flush(): Promise<void> {
  await new Promise<void>(resolve => setImmediate(resolve));
  await new Promise<void>(resolve => setImmediate(resolve));
}

function completed(socket: ControlledWebSocket, commandId: string): Record<string, any> | undefined {
  return socket.frames.find(frame => {
    const value = frame as Record<string, any>;
    return value.type === "command.completed" && value.payload.commandId === commandId;
  }) as Record<string, any> | undefined;
}

function failed(socket: ControlledWebSocket, commandId: string): Record<string, any> | undefined {
  return socket.frames.find(frame => {
    const value = frame as Record<string, any>;
    return value.type === "command.failed" && value.payload.commandId === commandId;
  }) as Record<string, any> | undefined;
}

function createHooks() {
  const calls: string[] = [];
  const binding: RemoteResourceRelayBindingV1 = {
    selection: bindingSelection,
    operationId: "operation-1",
    transferId: "transfer-1",
    totalBytes: bytes.byteLength,
    expiresAt: "2026-12-28T10:05:00.000Z",
  };
  const preparation = { binding, delivery: {} } as unknown as RemoteResourcePreparationV1;
  const prepare: NonNullable<RemoteGatewaySessionOptions["prepareResourceDelivery"]> = async (selection, scope) => {
    calls.push(`prepare:${selection.deliveryId}:${scope.sessionId}:${scope.workspaceBindingId}`);
    return preparation;
  };
  const read: NonNullable<RemoteGatewaySessionOptions["readResourceChunk"]> = async (current, offset, scope) => {
    calls.push(`read:${current.operationId}:${offset}:${scope.deviceId}`);
    return { binding: current, offset, bytesBase64Url: encodeBase64Url(bytes) };
  };
  const complete: NonNullable<RemoteGatewaySessionOptions["completeResourceDelivery"]> = async (receipt, scope) => {
    calls.push(`complete:${receipt.verified}:${scope.deviceEpoch}`);
    return { operationId: receipt.binding.operationId, deliveryId: receipt.binding.selection.deliveryId, state: "active" };
  };
  return { calls, binding, preparation, prepare, read, complete };
}

test("resource commands negotiate the feature, enforce capabilities, and stream prepare/read/complete over one session", async () => {
  const hooks = createHooks();
  const socket = new ControlledWebSocket();
  createSession(socket, ["device.read", "device.approve"], hooks);

  socket.emit("message", frame("device.resource.prepare", { commandId: "prepare-1", workspaceId: "workspace-1", selection: bindingSelection }, 1), false);
  await flush();
  const prepareResult = completed(socket, "prepare-1")?.payload.result as { kind: string; preparation: RemoteResourcePreparationV1 };
  assert.equal(prepareResult.kind, "device_resource_preparation");
  assert.equal(prepareResult.preparation.binding.operationId, "operation-1");

  socket.emit("message", frame("device.resource.read_chunk", {
    commandId: "read-1", workspaceId: "workspace-1", binding: hooks.binding, offset: 0,
  }, 2), false);
  await flush();
  const readResult = completed(socket, "read-1")?.payload.result as { kind: string; chunk: { bytesBase64Url: string } };
  assert.equal(readResult.kind, "device_resource_chunk");
  assert.deepEqual(Buffer.from(readResult.chunk.bytesBase64Url, "base64url"), Buffer.from(bytes));

  const receipt: RemoteResourceReceiptV1 = { binding: hooks.binding, verified: true };
  socket.emit("message", frame("device.resource.complete", { commandId: "complete-1", workspaceId: "workspace-1", receipt }, 3), false);
  await flush();
  assert.deepEqual(completed(socket, "complete-1")?.payload.result, {
    kind: "device_resource_ack", operationId: "operation-1", deliveryId: "delivery-1", state: "active",
  });
  assert.deepEqual(hooks.calls, ["prepare:delivery-1:session-1:binding-1", "read:operation-1:0:phone-1", "complete:true:1"]);
});

test("resource command gates fail closed when negotiation, capability, or workspace scope is wrong", async () => {
  const noNegotiationHooks = createHooks();
  const noNegotiation = new ControlledWebSocket();
  createSession(noNegotiation, ["device.read", "device.approve"], { ...noNegotiationHooks, negotiated: false });
  noNegotiation.emit("message", frame("device.resource.prepare", { commandId: "old-1", workspaceId: "workspace-1", selection: bindingSelection }, 1), false);
  await flush();
  assert.equal(noNegotiation.closed?.code, 1008);
  assert.equal(noNegotiationHooks.calls.length, 0);

  const noApproveHooks = createHooks();
  const noApprove = new ControlledWebSocket();
  createSession(noApprove, ["device.read"], { ...noApproveHooks, negotiated: true });
  noApprove.emit("message", frame("device.resource.prepare", { commandId: "denied-1", workspaceId: "workspace-1", selection: bindingSelection }, 1), false);
  await flush();
  assert.equal(failed(noApprove, "denied-1")?.payload.error.code, "capability_not_allowed");
  assert.equal(noApproveHooks.calls.length, 0);

  const wrongWorkspaceHooks = createHooks();
  const wrongWorkspace = new ControlledWebSocket();
  createSession(wrongWorkspace, ["device.read", "device.approve"], { ...wrongWorkspaceHooks, negotiated: true });
  wrongWorkspace.emit("message", frame("device.resource.prepare", { commandId: "scope-1", workspaceId: "other-workspace", selection: bindingSelection }, 1), false);
  await flush();
  assert.equal(failed(wrongWorkspace, "scope-1")?.payload.error.code, "workspace_not_allowed");
  assert.equal(wrongWorkspaceHooks.calls.length, 0);
});
