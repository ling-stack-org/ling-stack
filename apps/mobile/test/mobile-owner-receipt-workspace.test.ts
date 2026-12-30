import assert from "node:assert/strict";
import test from "node:test";
import type { MobileDeviceExecutionRecordV1, PcMobileCollaborationV1 } from "@ling-stack/contracts";
import type { RemoteBindingV1 } from "@ling-stack/remote-client";
import { InMemoryMobileDeviceExecutionStorage } from "../src/device/mobile-device-execution.ts";
import { MobileOwnerReceiptOutbox, receiptBindingScope, type ReceiptDeliverySession } from "../src/device/mobile-owner-receipt-outbox.ts";

const binding: RemoteBindingV1 = {
  version: 1,
  status: "active",
  gatewayId: "pc-workspace-test",
  gatewayOrigin: "https://pc.example",
  gatewayIdentityPublicKeyJwk: { kty: "EC", crv: "P-256", x: "x", y: "y" },
  gatewayIdentityFingerprint: "gateway-pin",
  deviceId: "mobile-workspace-test",
  deviceKeyId: "mobile-key",
  deviceEpoch: 1,
  pairedAt: "2026-12-20T10:00:00.000Z",
  workspaceBindingId: "workspace-current",
};

const record = {
  schemaVersion: "1.0",
  taskId: "workspace-task",
  ownerId: "mobile-owner",
  targetDeviceId: "target-device",
  taskStatus: "succeeded",
  foreground: "active",
  osPermission: "granted",
  targetAuthorization: "granted",
  binding: { connectionRevision: "connection-1" },
  currentAttempt: { attemptId: "attempt-1", actionId: "action-1" },
  journal: [{ sequence: 2 }],
  updatedAt: "2026-12-20T10:00:00.000Z",
} as unknown as MobileDeviceExecutionRecordV1;

const storage = {
  values: new Map<string, string>(),
  async getItem(key: string) { return this.values.get(key) ?? null; },
  async setItem(key: string, value: string) { this.values.set(key, value); },
  async getAllKeys() { return [...this.values.keys()]; },
};

test("Mobile marks a PC collaboration stale when its workspace binding differs", async () => {
  const journal = new InMemoryMobileDeviceExecutionStorage();
  await journal.write(record);
  const outbox = new MobileOwnerReceiptOutbox(storage, journal);
  const scope = receiptBindingScope(binding);
  await outbox.select(scope, record.ownerId, record.taskId, 2);
  const task = (await outbox.list(scope))[0]!.task;
  const collaboration: PcMobileCollaborationV1 = {
    schemaVersion: "1.0",
    collaborationId: "workspace-collaboration",
    state: "accepted",
    task: { ...task, workspaceBindingId: "workspace-other" },
    pcId: binding.gatewayId,
    mobileId: record.ownerId,
    lastMobileRevision: task.mobileJournalRevision,
    lastPcSequence: 0,
    updatedAt: record.updatedAt,
  };
  const session: ReceiptDeliverySession = {
    binding,
    isActive: () => true,
    async prepare() { prepared++; return { status: "ready", collaboration, pcEpoch: 1, mobileEpoch: 1, send: async () => assert.fail() }; },
    async sign() { return assert.fail(); },
  };
  let prepared = 0;
  await outbox.flush(session);
  assert.equal(prepared, 1);
  assert.equal((await outbox.list(scope))[0]!.status, "stale");
});

test("Mobile does not resend a receipt after local target authorization is revoked", async () => {
  const journal = new InMemoryMobileDeviceExecutionStorage();
  const authorized = { ...record, binding: { ...record.binding, targetAuthorizationRevision: "authorization:2" },
    targetAuthorization: "granted" as const, foreground: "active" as const, osPermission: "granted" as const };
  await journal.write(authorized);
  const outbox = new MobileOwnerReceiptOutbox(storage, journal);
  const scope = receiptBindingScope(binding);
  await outbox.select(scope, authorized.ownerId, authorized.taskId, authorized.journal.at(-1)!.sequence);
  await journal.write({ ...authorized, binding: { ...authorized.binding, targetAuthorizationRevision: "authorization:3" },
    targetAuthorization: "denied" as const, journal: [...authorized.journal, { ...authorized.journal[0], sequence: 3 }] });
  let prepared = 0;
  await outbox.flush({
    binding, isActive: () => true,
    async prepare() { prepared += 1; return { status: "pending", collaboration: {} as PcMobileCollaborationV1 }; },
    async sign() { throw new Error("must not sign revoked receipt"); },
  });
  assert.equal(prepared, 0);
  assert.equal((await outbox.list(scope))[0]!.status, "stale");
});
