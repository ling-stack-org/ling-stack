import assert from "node:assert/strict";
import test from "node:test";

import {
  parseRemoteClientFrameV1,
  parseRemoteServerFrameV1,
} from "../dist/index.js";

const now = "2026-07-19T10:00:00.000Z";

const capability = {
  id: "pc.observe.network",
  schemaVersion: "1.0",
  semanticVerb: "inspect.network",
  inputSchema: { type: "object", additionalProperties: false },
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["pc.read_network"],
  prerequisites: ["pc.executor_reachable"],
  timeoutMs: 10_000,
  responseBytesLimit: 64 * 1024,
  idempotency: "request",
  supportedDeviceKinds: ["pc"],
  supportedTransports: ["local_process"],
} as const;

const baseFrame = {
  version: 1,
  messageId: "frame-1",
  gatewayId: "gateway-1",
  sessionId: "session-1",
  sentAt: now,
  clientSeq: 1,
  expiresAt: "2026-07-19T10:00:30.000Z",
};

test("device task commands validate exact fields and approval digest", () => {
  const commands = [
    { type: "device.list", payload: { commandId: "list-1", workspaceId: "workspace-1" } },
    { type: "device.capabilities", payload: { commandId: "caps-1", workspaceId: "workspace-1", deviceId: "pc-1" } },
    { type: "device.task.status", payload: { commandId: "status-1", workspaceId: "workspace-1", taskId: "task-1" } },
    {
      type: "device.task.approve",
      payload: {
        commandId: "approve-1", workspaceId: "workspace-1", taskId: "task-1", actionId: "action-1",
        approvalId: "approval-1", capabilitySnapshotId: "snapshot-1", connectionRevision: "connection-1",
        normalizedInputDigest: "a".repeat(64), approvalExpiresAt: "2026-07-19T10:00:20.000Z",
      },
    },
    { type: "device.task.revoke", payload: { commandId: "revoke-1", workspaceId: "workspace-1", taskId: "task-1", actionId: "action-1" } },
  ] as const;
  for (const command of commands) {
    const frame = parseRemoteClientFrameV1(JSON.stringify({ ...baseFrame, type: command.type, payload: command.payload }), { nowMs: Date.parse(now) });
    assert.equal(frame.type, command.type);
  }
  assert.throws(() => parseRemoteClientFrameV1(JSON.stringify({
    ...baseFrame,
    type: "device.task.approve",
    payload: {
      ...commands[3].payload,
      normalizedInputDigest: "not-a-digest",
    },
  }), { nowMs: Date.parse(now) }), /length|SHA-256 hex digest/u);
  assert.throws(() => parseRemoteClientFrameV1(JSON.stringify({
    ...baseFrame,
    type: "device.list",
    payload: { ...commands[0].payload, connectionRefs: ["ssh://secret"] },
  }), { nowMs: Date.parse(now) }), /unknown field/u);
});

test("device snapshots validate redacted task evidence and reject secret values", () => {
  const taskSnapshot = {
    taskId: "task-1",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    targetDeviceIds: ["pc-1"],
    status: "succeeded",
    capabilitySnapshotIds: ["snapshot-1"],
    createdAt: now,
    updatedAt: now,
    attempts: [{
      attemptId: "task-1:action-1",
      actionId: "action-1",
      targetDeviceId: "pc-1",
      ownerKind: "daemon",
      ownerId: "daemon-1",
      dispatchIntentAt: now,
      status: "completed",
      receiptStatus: "completed",
      verificationStatus: "verified",
      observationIds: ["observation-1"],
    }],
    observations: [{
      id: "observation-1",
      subjectId: "pc-1",
      source: "pc.observe.network",
      value: { connected: true },
      observedAt: now,
      receivedAt: now,
      freshnessUntil: "2026-07-19T10:05:00.000Z",
      quality: "good",
      provenance: ["pc-1"],
      redactionClass: "public",
    }],
    generatedAt: now,
  };
  const frame = {
    version: 1,
    type: "device.task_snapshot",
    messageId: "event-1",
    gatewayId: "gateway-1",
    sessionId: "session-1",
    sentAt: now,
    streamId: "stream-1",
    eventId: "event-1",
    serverSeq: 1,
    occurredAt: now,
    payload: taskSnapshot,
  };
  assert.deepEqual(parseRemoteServerFrameV1(JSON.stringify(frame)), frame);
  assert.throws(() => parseRemoteServerFrameV1(JSON.stringify({
    ...frame,
    payload: {
      ...taskSnapshot,
      observations: [{ ...taskSnapshot.observations[0], redactionClass: "sensitive" }],
    },
  })), /Sensitive observations cannot carry/u);
  assert.throws(() => parseRemoteServerFrameV1(JSON.stringify({
    ...frame,
    payload: { ...taskSnapshot, connectionRefs: ["ssh://secret"] },
  })), /unknown field/u);
});

test("device capability snapshots keep capability metadata but reject malformed descriptors", () => {
  const frame = {
    version: 1,
    type: "device.capabilities_snapshot",
    messageId: "event-2",
    gatewayId: "gateway-1",
    sessionId: "session-1",
    sentAt: now,
    streamId: "stream-1",
    eventId: "event-2",
    serverSeq: 2,
    occurredAt: now,
    payload: {
      deviceId: "pc-1",
      snapshotId: "snapshot-1",
      adapterId: "pc-target-executor",
      adapterVersion: "1.0.0",
      connectionRevision: "connection-1",
      capabilities: [capability],
      observedAt: now,
      freshnessUntil: "2026-07-19T10:05:00.000Z",
    },
  };
  assert.deepEqual(parseRemoteServerFrameV1(JSON.stringify(frame)), frame);
  assert.throws(() => parseRemoteServerFrameV1(JSON.stringify({
    ...frame,
    payload: { ...frame.payload, capabilities: [{ ...capability, secret: "token" }] },
  })), /Invalid device capability descriptor/u);
});


test("negotiated register reviews validate the scoped range, permission to share values and approval reference", () => {
  const row = { taskId: "task", actionId: "read", targetLabel: "Station 2", endpointLabel: "192.0.2.10:502", impact: "read_only",
    verification: "FC04 response", recovery: "Keep unknown", unitId: 7, functionCode: 4,
    address: 65535, quantity: 1, shareReading: false, status: "awaiting_approval", expiresAt: now,
    approval: { capabilitySnapshotId: "snapshot", connectionRevision: "rev", normalizedInputDigest: "a".repeat(64) } };
  const frame = (read: object) => ({ version: 1, type: "command.completed", messageId: "complete", gatewayId: "gateway", sessionId: "session",
    sentAt: now, requestId: "query", streamId: "control", eventId: "event", serverSeq: 1, occurredAt: now,
    payload: { commandId: "query", commandType: "device.reads.review", completedAt: now, result: { kind: "device_register_read_review", reads: [read] } } });
  assert.deepEqual(parseRemoteServerFrameV1(JSON.stringify(frame(row))), frame(row));
  for (const change of [{ quantity: 2 }, { unitId: 256 }, { functionCode: 6 }, { rawEndpoint: "private" },
    { values: [8] }, { approval: { ...row.approval, normalizedInputDigest: "old" } }]) {
    assert.throws(() => parseRemoteServerFrameV1(JSON.stringify(frame({ ...row, ...change }))));
  }
  assert.throws(() => parseRemoteClientFrameV1(JSON.stringify({ ...baseFrame, type: "device.reads.review",
    payload: { commandId: "query", workspaceId: "workspace", taskId: "unassigned" } }), { nowMs: Date.parse(now) }));
});

test("paired receipt preparation carries only the opted-in task binding and an authorized peer route", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const { fingerprintPublicJwkSync } = await import("../dist/index.js");
  const jwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey.export({ format: "jwk" }) as import("@ling-stack/contracts").RemoteP256PublicJwkV1;
  const server = { version: 1, algorithm: "ES256", serverId: "ling", origin: "https://relay.example", identityEpoch: 2,
    publicKeyJwk: jwk, publicKeyFingerprint: fingerprintPublicJwkSync(jwk) };
  const task = { mobileOwnerId: "mobile", taskId: "read-1", targetDeviceId: "target", targetConnectionRevision: "c1", mobileJournalRevision: 9 };
  const collaboration = { schemaVersion: "1.0", state: "accepted", collaborationId: "support", pcId: "pc", mobileId: "mobile",
    task, lastMobileRevision: 0, lastPcSequence: 0, updatedAt: now };
  const pc = { peerId: "pc", peerEpoch: 2 }, mobile = { peerId: "mobile", peerEpoch: 3 };
  const relay = { schemaVersion: "1.0", relayId: "relay-1", serverId: "ling", routeId: "route-1",
    initiatorPeerId: "pc", initiatorPeerEpoch: 2, responderPeerId: "mobile", responderPeerEpoch: 3,
    state: "open", createdAt: now, expiresAt: "2026-07-19T10:01:00.000Z", revision: 1,
    lastServerSequence: 0, lastInitiatorSequence: 0, lastResponderSequence: 0 };
  const ready = { status: "ready", collaboration, mobile, pc, relay, server };
  const frame = (preparation: object) => ({ version: 1, type: "command.completed", messageId: "completed", gatewayId: "gateway", sessionId: "session",
    sentAt: now, requestId: "message", streamId: "control", eventId: "event", serverSeq: 1, occurredAt: now,
    payload: { commandId: "query", commandType: "device.owner_receipt.prepare", completedAt: now, result: { kind: "device_owner_receipt_preparation", preparation } } });
  const command = { ...baseFrame, type: "device.owner_receipt.prepare", payload: { commandId: "cmd", workspaceId: "workspace", task } };
  assert.deepEqual(parseRemoteClientFrameV1(JSON.stringify(command), { nowMs: Date.parse(now) }), command);
  for (const extra of [{ values: [4218] }, { peerEpoch: 1 }, { server }]) {
    assert.throws(() => parseRemoteClientFrameV1(JSON.stringify({ ...command, payload: { ...command.payload, task: { ...task, ...extra } } }), { nowMs: Date.parse(now) }));
  }
  for (const valid of [ready, { status: "pending", collaboration }, { status: "denied", collaboration }]) {
    assert.deepEqual(parseRemoteServerFrameV1(JSON.stringify(frame(valid))), frame(valid));
  }
  for (const invalid of [{ ...ready, status: "pending" }, { ...ready, pc: { ...pc, peerEpoch: 3 } },
    { ...ready, relay: { ...relay, state: "closed", closedAt: now } }, { ...ready, relay: { ...relay, serverId: "other" } },
    { ...ready, server: { ...server, publicKeyFingerprint: "a".repeat(64) } }, { ...ready, collaboration: { ...collaboration, pendingArtifact: {} } },
    { ...ready, collaboration: { ...collaboration, lastReceipt: { attemptId: "attempt", status: "succeeded", mobileJournalRevision: 9, observedAt: now } } },
    { ...ready, collaboration: { ...collaboration, pcId: "third-party" } }]) {
    assert.throws(() => parseRemoteServerFrameV1(JSON.stringify(frame(invalid))));
  }
});

test("artifact preparation requires an explicit workspace and a bounded selection without bytes or caller-supplied routing", () => {
  const task = { mobileOwnerId: "mobile", taskId: "transfer", targetDeviceId: "target", targetConnectionRevision: "c1",
    workspaceBindingId: "workspace-a", mobileJournalRevision: 9 };
  const artifact = { artifactId: "apk", createdAt: now, contentSha256: "a".repeat(64) };
  const selection = { task, artifact, sizeBytes: 17 };
  const frame = (selection: unknown) => ({ ...baseFrame, type: "device.artifact.prepare",
    payload: { commandId: "artifact", workspaceId: "workspace", selection } });
  const parse = (value: unknown) => parseRemoteClientFrameV1(JSON.stringify(frame(value)), { nowMs: Date.parse(now) });
  assert.deepEqual(parse(selection), frame(selection));
  for (const change of [{ task: { ...task, workspaceBindingId: undefined } }, { artifact: { ...artifact, contentSha256: "bad" } },
    { sizeBytes: 0 }, { sizeBytes: 128 * 1024 * 1024 + 1 }, { bytes: "raw" }, { routeId: "route" }]) {
    assert.throws(() => parse({ ...selection, ...change }));
  }
});
