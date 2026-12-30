import assert from "node:assert/strict";
import test from "node:test";
import { isPcMobileSignedTransportEnvelopeV1 } from "../dist/pc-mobile-signed-transport.js";

const task = {
  taskId: "task-1",
  mobileOwnerId: "mobile-1",
  targetDeviceId: "device-1",
  targetConnectionRevision: "connection-1",
  mobileJournalRevision: 2,
} as const;

const message = {
  schemaVersion: "1.0" as const,
  messageId: "message-1",
  kind: "proposal" as const,
  collaborationId: "collab-1",
  senderId: "pc-1",
  sequence: 1,
  task,
  createdAt: "2026-11-30T16:00:00.000Z",
};

test("PC-Mobile signed transport envelope binds roles, epochs and target fields", () => {
  const envelope = {
    schemaVersion: "1.0" as const,
    transportId: "transport-1",
    collaborationId: "collab-1",
    senderId: "pc-1",
    senderKind: "pc" as const,
    senderEpoch: 3,
    recipientId: "mobile-1",
    recipientKind: "mobile" as const,
    recipientEpoch: 7,
    sequence: 1,
    nonce: "nonce-1",
    targetDeviceId: task.targetDeviceId,
    targetConnectionRevision: task.targetConnectionRevision,
    createdAt: message.createdAt,
    message,
    signature: "signature-1",
  };
  assert.equal(isPcMobileSignedTransportEnvelopeV1(envelope), true);
  assert.equal(isPcMobileSignedTransportEnvelopeV1({ ...envelope, message: { ...message, senderId: "other-pc" } }), false);
  assert.equal(isPcMobileSignedTransportEnvelopeV1({ ...envelope, targetDeviceId: "other-device" }), false);
  assert.equal(isPcMobileSignedTransportEnvelopeV1({ ...envelope, recipientKind: "pc" }), false);
});
