import assert from "node:assert/strict";
import { REMOTE_DEVICE_REGISTER_READ_REVIEW_FEATURE as reviewFeature, REMOTE_OWNER_RECEIPT_DELIVERY_FEATURE as receiptFeature,
  REMOTE_MOBILE_DEVICE_EVENTS_FEATURE as eventFeature, type RemoteMobileDeviceEventV1 } from "@ling-stack/contracts";
import { EventEmitter } from "node:events";
import test from "node:test";
import { WebSocket } from "ws";

import type {
  RemoteAccessPolicySummaryV1,
  RemoteClientFrameV1,
  RemoteDeviceCapabilitiesSnapshotV1,
  RemoteDeviceListSnapshotV1,
  RemoteDeviceTaskSnapshotV1,
} from "@ling-stack/contracts";
import { RemoteGatewaySession, type RemoteGatewaySessionOptions } from "../dist/features/remote-access/session.js";
import type { RemoteConversationFacade } from "../dist/features/remote-access/conversation-facade.js";
import type { RemoteDeviceTaskFacade } from "../dist/features/remote-access/device-task-facade.js";

const now = "2026-07-19T10:00:00.000Z";

class ControlledWebSocket extends EventEmitter {
  readonly readyState = WebSocket.OPEN;
  readonly bufferedAmount = 0;
  readonly sent: readonly unknown[] = [];
  private readonly messages: unknown[] = [];

  send(value: string): void {
    this.messages.push(JSON.parse(value) as unknown);
  }

  closed = false;
  close(): void { this.closed = true; }

  get frames(): readonly unknown[] {
    return this.messages;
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

const listSnapshot: RemoteDeviceListSnapshotV1 = {
  workspaceId: "workspace-1",
  devices: [{
    deviceId: "pc-1",
    displayName: "Lab PC",
    kind: "pc",
    lifecycleStatus: "healthy",
    adapterId: "pc-target-executor",
    adapterVersion: "1.0.0",
    transports: ["local_process"],
    profileRevision: "profile-1",
    lastSeenAt: now,
  }],
  generatedAt: now,
};

const capabilitiesSnapshot: RemoteDeviceCapabilitiesSnapshotV1 = {
  deviceId: "pc-1",
  snapshotId: "snapshot-1",
  adapterId: "pc-target-executor",
  adapterVersion: "1.0.0",
  connectionRevision: "connection-1",
  capabilities: [],
  observedAt: now,
  freshnessUntil: "2026-07-19T10:05:00.000Z",
};

const taskSnapshot: RemoteDeviceTaskSnapshotV1 = {
  taskId: "task-1",
  ownerKind: "daemon",
  ownerId: "daemon-1",
  targetDeviceIds: ["pc-1"],
  status: "awaiting_approval",
  capabilitySnapshotIds: ["snapshot-1"],
  createdAt: now,
  updatedAt: now,
  attempts: [],
  observations: [],
  generatedAt: now,
};

function frame(type: RemoteClientFrameV1["type"], payload: Record<string, unknown>, clientSeq: number): string {
  return JSON.stringify({
    version: 1,
    type,
    messageId: `message-${clientSeq}`,
    gatewayId: "gateway-1",
    sessionId: "session-1",
    sentAt: now,
    clientSeq,
    expiresAt: "2026-07-19T10:00:30.000Z",
    payload,
  });
}

function createFacade(): RemoteDeviceTaskFacade {
  return {
    listDevices: () => listSnapshot,
    getCapabilities: () => capabilitiesSnapshot,
    getTaskStatus: () => taskSnapshot,
    approveTask: () => ({ ...taskSnapshot, status: "executing" }),
    revokeTask: () => ({ ...taskSnapshot, status: "cancelled" }),
  };
}

function createSession(socket: ControlledWebSocket, capabilities: RemoteAccessPolicySummaryV1["capabilities"], deviceTasks?: RemoteDeviceTaskFacade,
  review?: { negotiated: boolean; calls: string[] },
  receipt?: { negotiated: boolean; prepare: RemoteGatewaySessionOptions["prepareOwnerReceiptDelivery"] },
  events?: { negotiated: boolean; peer: NonNullable<RemoteGatewaySessionOptions["mobileDeviceEventPeer"]>;
    append: NonNullable<RemoteGatewaySessionOptions["appendMobileDeviceEvent"]> }): RemoteGatewaySession {
  return new RemoteGatewaySession({
    socket: socket as unknown as WebSocket,
    authenticated: {
      sessionId: "session-1",
      device: {
        deviceId: "phone-1",
        displayName: "Test phone",
        platform: "ios",
        publicKeyJwk: { kty: "EC", crv: "P-256", x: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", y: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE" },
        publicKeyFingerprint: "fingerprint-1",
        deviceEpoch: 1,
        pairedAt: now,
      },
      resume: [],
      authenticatedAt: now,
      negotiatedFeatures: [...(review?.negotiated ? [reviewFeature] as const : []), ...(receipt?.negotiated ? [receiptFeature] as const : []),
        ...(events?.negotiated ? [eventFeature] as const : [])],
    },
    gatewayId: "gateway-1",
    facade: {} as unknown as RemoteConversationFacade,
    deviceTasks,
    ...(review && { registerReads: {
      listReviews: principal => { review.calls.push(principal.workspaceId, principal.workspaceBindingId, principal.deviceId, String(principal.deviceEpoch)); return []; },
      permitsPeer: taskId => taskId === "assigned",
      approvalError: () => undefined,
    } }),
    prepareOwnerReceiptDelivery: receipt?.prepare,
    mobileDeviceEventPeer: events?.peer,
    appendMobileDeviceEvent: events?.append,
    policy: policy(capabilities),
    now: () => now,
  });
}

async function flush(): Promise<void> {
  await new Promise<void>(resolve => setImmediate(resolve));
  await new Promise<void>(resolve => setImmediate(resolve));
}

test("authenticated session routes device list, capabilities, status, approval, and revoke through the injected facade", async () => {
  const socket = new ControlledWebSocket();
  createSession(socket, ["device.read", "device.approve", "device.revoke"], createFacade());
  socket.emit("message", frame("device.list", { commandId: "list-1", workspaceId: "workspace-1" }, 1), false);
  socket.emit("message", frame("device.capabilities", { commandId: "caps-1", workspaceId: "workspace-1", deviceId: "pc-1" }, 2), false);
  socket.emit("message", frame("device.task.status", { commandId: "status-1", workspaceId: "workspace-1", taskId: "task-1" }, 3), false);
  socket.emit("message", frame("device.task.approve", {
    commandId: "approve-1", workspaceId: "workspace-1", taskId: "task-1", actionId: "action-1",
    approvalId: "approval-1", capabilitySnapshotId: "snapshot-1", connectionRevision: "connection-1",
    normalizedInputDigest: "a".repeat(64), approvalExpiresAt: "2026-07-19T10:00:20.000Z",
  }, 4), false);
  socket.emit("message", frame("device.task.revoke", { commandId: "revoke-1", workspaceId: "workspace-1", taskId: "task-1", actionId: "action-1" }, 5), false);
  await flush();
  const frames = socket.frames as Array<Record<string, any>>;
  assert.equal(frames.filter(frame => frame.type === "device.list_snapshot").length, 1);
  assert.equal(frames.filter(frame => frame.type === "device.capabilities_snapshot").length, 1);
  assert.equal(frames.filter(frame => frame.type === "device.task_snapshot").length, 3);
  assert.equal(frames.filter(frame => frame.type === "command.failed").length, 0);
  assert.equal(frames.filter(frame => frame.type === "command.completed").length, 5);
});

test("device commands fail closed without a bridge or without the matching policy capability", async () => {
  const missingBridgeSocket = new ControlledWebSocket();
  createSession(missingBridgeSocket, ["device.read"]);
  missingBridgeSocket.emit("message", frame("device.list", { commandId: "list-1", workspaceId: "workspace-1" }, 1), false);
  await flush();
  const missingFrames = missingBridgeSocket.frames as Array<Record<string, any>>;
  assert.equal(missingFrames.find(item => item.type === "command.failed")?.payload.error.code, "pc_unavailable");

  const deniedSocket = new ControlledWebSocket();
  createSession(deniedSocket, ["device.read"], createFacade());
  deniedSocket.emit("message", frame("device.task.approve", {
    commandId: "approve-1", workspaceId: "workspace-1", taskId: "task-1", actionId: "action-1",
    approvalId: "approval-1", capabilitySnapshotId: "snapshot-1", connectionRevision: "connection-1",
    normalizedInputDigest: "a".repeat(64), approvalExpiresAt: "2026-07-19T10:00:20.000Z",
  }, 1), false);
  await flush();
  const deniedFrames = deniedSocket.frames as Array<Record<string, any>>;
  assert.equal(deniedFrames.find(item => item.type === "command.failed")?.payload.error.code, "capability_not_allowed");
  assert.equal(deniedFrames.some(item => item.type === "command.accepted"), false);
});

test("device approval expiry cannot outlive the authenticated command frame", async () => {
  const socket = new ControlledWebSocket();
  createSession(socket, ["device.approve"], createFacade());
  socket.emit("message", frame("device.task.approve", {
    commandId: "approve-1", workspaceId: "workspace-1", taskId: "task-1", actionId: "action-1",
    approvalId: "approval-1", capabilitySnapshotId: "snapshot-1", connectionRevision: "connection-1",
    normalizedInputDigest: "a".repeat(64), approvalExpiresAt: "2026-07-19T10:00:31.000Z",
  }, 1), false);
  await flush();
  const frames = socket.frames as Array<Record<string, any>>;
  assert.equal(frames.find(item => item.type === "command.failed")?.payload.error.code, "command_expired");
});


test("register review requires bilateral feature negotiation, the authenticated workspace and both permissions", async () => {
  const calls: string[] = [];
  const members = ["device.read", "device.approve"] as const;
  const old = new ControlledWebSocket();
  createSession(old, members, createFacade(), { negotiated: false, calls });
  old.emit("message", frame("device.reads.review", { commandId: "old", workspaceId: "workspace-1" }, 1), false);
  await flush();
  assert.equal(old.closed, true);
  for (const permitted of [["device.approve"] as const, ["device.read"] as const, members]) {
    const socket = new ControlledWebSocket();
    createSession(socket, permitted, createFacade(), { negotiated: true, calls });
    socket.emit("message", frame("device.reads.review", { commandId: "review", workspaceId: "workspace-1" }, 1), false);
    socket.emit("message", frame("device.reads.review", { commandId: "cross", workspaceId: "elsewhere" }, 2), false);
    socket.emit("message", frame("device.task.status", { commandId: "unassigned", workspaceId: "workspace-1", taskId: "another-phone" }, 3), false);
    await flush();
    const frames = socket.frames as Array<Record<string, any>>;
    if (permitted.length === 2) {
      assert.deepEqual(frames.find(item => item.type === "command.completed")?.payload.result, { kind: "device_register_read_review", reads: [] });
      for (const id of ["cross", "unassigned"]) {
        assert.equal(frames.find(item => item.type === "command.failed" && item.payload.commandId === id)?.payload.error.code, "workspace_not_allowed");
        assert.equal(frames.some(item => item.type === "command.accepted" && item.payload.commandId === id), false);
      }
    } else {
      assert.equal(frames.find(item => item.type === "command.failed" && item.payload.commandId === "review")?.payload.error.code, "capability_not_allowed");
      assert.equal(frames.some(item => item.type === "command.accepted" && item.payload.commandId === "review"), false);
    }
  }
  assert.deepEqual(calls, ["workspace-1", "binding-1", "phone-1", "1"]);
});

test("owner receipt preparation checks the negotiated feature, active workspace and permission before it releases any binding", async () => {
  const task = { taskId: "read", mobileOwnerId: "phone-1", targetDeviceId: "target", targetConnectionRevision: "c1", mobileJournalRevision: 2 };
  const send = (socket: ControlledWebSocket, workspaceId = "workspace-1", seq = 1) =>
    socket.emit("message", frame("device.owner_receipt.prepare", { commandId: "prepare", workspaceId, task }, seq), false);
  let calls = 0;
  const prepare: NonNullable<RemoteGatewaySessionOptions["prepareOwnerReceiptDelivery"]> = async selected => {
    calls++;
    return { status: "pending", collaboration: { schemaVersion: "1.0", collaborationId: "share", state: "offered", task: selected,
      pcId: "pc", mobileId: "phone-1", lastMobileRevision: 0, lastPcSequence: 0, updatedAt: now } };
  };
  const old = new ControlledWebSocket();
  createSession(old, ["device.read"], undefined, undefined, { negotiated: false, prepare });
  send(old);
  await flush();
  assert.equal(old.closed, true);
  const denied = new ControlledWebSocket();
  createSession(denied, [], undefined, undefined, { negotiated: true, prepare });
  send(denied);
  await flush();
  assert.match(JSON.stringify(denied.frames), /capability_not_allowed/);
  const allowed = new ControlledWebSocket();
  createSession(allowed, ["device.read"], undefined, undefined, { negotiated: true, prepare });
  send(allowed, "another");
  await flush();
  assert.match(JSON.stringify(allowed.frames), /workspace_not_allowed/);
  assert.equal(calls, 0);
  send(allowed, "workspace-1", 2);
  await flush();
  assert.equal(calls, 1);
  assert.match(JSON.stringify(allowed.frames), /device_owner_receipt_preparation/);
  assert.doesNotMatch(JSON.stringify(allowed.frames), /relayId|publicKeyJwk/);
  const changed = new ControlledWebSocket();
  createSession(changed, ["device.read"], undefined, undefined, { negotiated: true, prepare: () => prepare({ ...task, targetDeviceId: "private-target" }) });
  send(changed);
  await flush();
  assert.match(JSON.stringify(changed.frames), /binding_changed/);
  assert.doesNotMatch(JSON.stringify(changed.frames), /private-target/);
});

test("mobile event append requires negotiated feature and the exact authorized peer scope", async () => {
  const calls: string[] = [];
  const peer = () => ({ gatewayId: "gateway-1", deviceId: "phone-1", deviceEpoch: 1, workspaceBindingId: "binding-1" });
  const event = {
    ownerId: "mobile-owner-1", taskId: "task-1", targetDeviceId: "device-1",
    connectionRevision: "connection-1", generation: 1, sequence: 1,
    kind: "verification" as const, occurredAt: now,
  };
  const append = (current: ReturnType<typeof peer>, value: RemoteMobileDeviceEventV1) => {
    calls.push(JSON.stringify([current, value]));
    return { status: "appended" as const, event: value };
  };
  const old = new ControlledWebSocket();
  createSession(old, ["device.events.append"], undefined, undefined, undefined, { negotiated: false, peer, append });
  old.emit("message", frame("device.events.append", { commandId: "event-old", workspaceId: "workspace-1", event }, 1), false);
  await flush();
  assert.equal(old.closed, true);

  const allowed = new ControlledWebSocket();
  createSession(allowed, ["device.events.append"], undefined, undefined, undefined, { negotiated: true, peer, append });
  allowed.emit("message", frame("device.events.append", { commandId: "event-1", workspaceId: "workspace-1", event }, 1), false);
  await flush();
  const completed = (allowed.frames as Array<Record<string, any>>).find(item =>
    item.type === "command.completed" && item.payload.commandId === "event-1");
  assert.deepEqual(completed?.payload.result, { kind: "device_event_ack", status: "appended", event });
  assert.equal(calls.length, 1);
});
