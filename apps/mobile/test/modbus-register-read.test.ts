import assert from "node:assert/strict";
import test from "node:test";
import type { PcMobileSignedTransportEnvelopeV1, RemoteMobileDeviceEventV1 } from "@ling-stack/contracts";
import { createInitialRemoteClientState, type RemoteBindingV1, type RemoteClientState } from "@ling-stack/remote-client";
import { startMobileDeviceEventSync } from "../src/remote/mobile-device-event-sync.ts";
import { MobileOwnerReceiptOutbox, receiptBindingScope, type ReceiptDeliverySession } from "../src/device/mobile-owner-receipt-outbox.ts";
import { InMemoryMobileDeviceExecutionStorage } from "../src/device/mobile-device-execution.ts";
import { MobileModbusTcpBridgeFactory, type MobileModbusTcpAdapter } from "../src/device/mobile-modbus-tcp-bridge.ts";
import type { MobileDeviceTransportBridgeFactory } from "../src/device/mobile-device-transport-bridge.ts";
import { readHoldingRegister, registerReading, registerTarget, writeSingleRegister } from "../src/features/device/modbus-register-read.ts";

const form = { host: "Station.Example", port: "502", unitId: "1", address: "0" };
const taskId = "modbus_read_A";
const owner = "phone-A";

function fixture(rejectRead: boolean) {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const calls: string[] = [];
  const factory = (targetDeviceId: string) => {
    const adapter: MobileModbusTcpAdapter = {
      async connect({ host, port, unitId, connectionRevision, profileRevision }) {
        calls.push("connect");
        const record = await storage.read(taskId);
        assert.equal(record?.targetAuthorization, "granted");
        assert.equal(record.targetDeviceId, targetDeviceId);
        assert.deepEqual([host, port, unitId], ["station.example", 502, 1]);
        return { connectionRevision, profileRevision };
      },
      async execute({ action }) {
        calls.push("read");
        assert.equal(action.capabilityId, "modbus.read_holding_registers");
        assert.deepEqual(action.normalizedInput, { transactionId: 1, unitId: 1, address: 0, quantity: 1 });
        return {
          actionId: action.actionId, status: rejectRead ? "rejected" : "completed", startedAt: new Date().toISOString(),
          observationIds: rejectRead ? [] : ["first-frame"],
        };
      },
      async verify({ action }) {
        calls.push("verify");
        return { actionId: action.actionId, status: "verified", rule: { address: 0, unitId: 1, functionCode: 3, values: [0] },
          observationIds: ["readback-frame"], checkedAt: new Date().toISOString() };
      },
      async disconnect() { calls.push("disconnect"); },
    };
    return new MobileModbusTcpBridgeFactory({ targetDeviceId, adapterFactory: () => adapter });
  };
  return { calls, storage, factory };
}

test("authorized local register read closes its connection and restores a verified zero from the device journal", async () => {
  const { storage, calls, factory } = fixture(false);
  await readHoldingRegister(registerTarget(form), taskId, owner, storage, factory);
  assert.deepEqual(calls, ["connect", "read", "verify", "disconnect"]);
  const [stored] = await storage.list(owner);
  assert.ok(stored);
  assert.equal(stored.connection.state, "disconnected");
  assert.equal(registerReading(stored)?.reading?.value, 0);
  assert.equal(registerReading(stored)?.status, "已验证");
});

test("a rejected read closes its connection and keeps failure history without a register value", async () => {
  const { storage, calls, factory } = fixture(true);
  const record = await readHoldingRegister(registerTarget(form), taskId, owner, storage, factory);
  assert.deepEqual(calls, ["connect", "read", "disconnect"]);
  assert.equal(registerReading(record)?.status, "读取失败");
  assert.equal(registerReading(record)?.reading, undefined);
});

test("a Modbus write sends nothing before explicit confirmation and verifies FC03 readback after approval", async () => {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const calls: string[] = [];
  const factory = (targetDeviceId: string) => new MobileModbusTcpBridgeFactory({ targetDeviceId, adapterFactory: () => ({
    async connect(input) { calls.push("connect"); return { connectionRevision: input.connectionRevision, profileRevision: input.profileRevision }; },
    async execute({ action }) {
      calls.push("write");
      assert.equal(action.capabilityId, "modbus.write_single_register");
      assert.deepEqual(action.normalizedInput, { transactionId: 1, unitId: 1, address: 0, value: 99 });
      return { actionId: action.actionId, status: "completed", startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), observationIds: ["write-frame"] };
    },
    async verify({ action }) {
      calls.push("verify");
      return { actionId: action.actionId, status: "verified", rule: { address: 0, values: [99] }, observationIds: ["readback-frame"], checkedAt: new Date().toISOString() };
    },
    async disconnect() { calls.push("disconnect"); },
  }) });
  const target = registerTarget(form);
  const cancelled = await writeSingleRegister(target, 99, "modbus_write_cancelled", owner, storage, factory, async () => false);
  assert.deepEqual(calls, ["connect", "disconnect"]);
  assert.equal(cancelled.taskStatus, "created");
  assert.equal(cancelled.journal.some(event => event.kind === "action_approved"), false);

  const record = await writeSingleRegister(target, 99, "modbus_write_confirmed", owner, storage, factory, async ({ action }) => {
    assert.equal(action.capabilityId, "modbus.write_single_register");
    return true;
  });
  assert.deepEqual(calls, ["connect", "disconnect", "connect", "write", "verify", "disconnect"]);
  assert.equal(record.taskStatus, "succeeded");
  assert.equal(registerReading(record)?.operation, "write");
  assert.equal(registerReading(record)?.write?.value, 99);
  assert.equal(registerReading(record)?.status, "已验证");
  assert.ok(record.lastVerification);
  for (const [taskStatus, status, label] of [["failed", "failed", "写入失败"], ["unknown", "not_evaluable", "结果待确认"]] as const) {
    const lastVerification = { ...record.lastVerification, status };
    const item = registerReading({ ...record, taskStatus, lastVerification });
    assert.equal(item?.status, label);
    assert.equal(item?.write, undefined, "an expected value is not a verified reading");
  }
  assert.equal(registerReading({ ...record, lastVerification: { ...record.lastVerification, actionId: "foreign" } })?.write, undefined);
});

test("the register form accepts one endpoint and validates decimal wire addresses", () => {
  for (const fields of [{ host: "first,second" }, { host: "user@station" }, { host: "station/path" },
    { port: "65536" }, { unitId: "-1" }, { address: "1e1" }, { address: "65536" }]) {
    assert.throws(() => registerTarget({ ...form, ...fields }));
  }
  assert.equal(registerTarget({ ...form, address: "65535" }).address, 65535);
});

test("the Mobile register entry point preserves the explicit USB Ethernet route", async () => {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  let selected: { transport?: string; endpointRef?: string } | undefined;
  const factory = (_targetDeviceId: string): MobileDeviceTransportBridgeFactory => ({
    supports(binding) {
      selected = binding;
      return true;
    },
    create() {
      return {
        async connect(binding) { return { state: "connected", connectionRevision: binding.connectionRevision, changedAt: "2026-12-29T12:00:00.000Z" }; },
        async execute(action) { return { actionId: action.actionId, status: "completed", startedAt: "2026-12-29T12:00:00.000Z", finishedAt: "2026-12-29T12:00:00.000Z", observationIds: ["frame"] }; },
        async verify(action) { return { actionId: action.actionId, status: "verified", rule: { functionCode: 3, unitId: 1, address: 0, values: [7] }, observationIds: ["readback"], checkedAt: "2026-12-29T12:00:01.000Z" }; },
        async disconnect() {},
      };
    },
  });
  const record = await readHoldingRegister(registerTarget(form), "modbus_read_usb", owner, storage, factory, "usb_ethernet");
  assert.equal(record.binding.transport, "usb_ethernet");
  assert.equal(record.binding.endpointRef, "usb-ethernet://station.example:502");
  assert.equal(selected?.transport, "usb_ethernet");
  assert.equal(selected?.endpointRef, "usb-ethernet://station.example:502");
});

test("sharing a selected journal receipt waits for consent and retries the signed envelope after lost acknowledgment", async () => {
  const { storage, calls, factory } = fixture(false);
  const record = await readHoldingRegister(registerTarget(form), taskId, owner, storage, factory);
  const kv = new Map<string, string>();
  const store = {
    getItem: async (key: string) => kv.get(key) ?? null,
    setItem: async (key: string, value: string) => { kv.set(key, value); },
    getAllKeys: async () => [...kv.keys()],
  };
  const binding: RemoteBindingV1 = {
    version: 1, status: "active", gatewayId: "pc-1", gatewayOrigin: "https://pc.example",
    gatewayIdentityPublicKeyJwk: { kty: "EC", crv: "P-256", x: "x", y: "y" }, gatewayIdentityFingerprint: "pin",
    deviceId: "paired-mobile", deviceKeyId: "mobile-key", deviceEpoch: 1, pairedAt: record.updatedAt,
  };
  const scope = receiptBindingScope(binding);
  const sent: PcMobileSignedTransportEnvelopeV1[] = [];
  let approved = false, signed = 0, prepared = 0;
  const session: ReceiptDeliverySession = {
    binding, isActive: () => true,
    async prepare(task) {
      prepared++;
      if (!approved) return { status: "pending" };
      return {
        status: "ready", pcEpoch: 1, mobileEpoch: 1,
        collaboration: { schemaVersion: "1.0", collaborationId: "collaboration-1", state: "accepted",
          task, pcId: binding.gatewayId, mobileId: owner, lastMobileRevision: task.mobileJournalRevision, lastPcSequence: sent.length, updatedAt: record.updatedAt },
        async send(envelope) {
          sent.push(envelope);
          if (sent.length === 1) throw new Error("lost acknowledgment");
        },
      };
    },
    async sign() { signed++; return "signed-by-owner"; },
  };
  const outbox = new MobileOwnerReceiptOutbox(store, storage);
  await outbox.flush(session);
  assert.equal(prepared, 0);
  const revision = record.journal.at(-1)!.sequence;
  await assert.rejects(outbox.select(scope, "different-owner", taskId, revision));
  await assert.rejects(outbox.select(scope, owner, taskId, revision - 1));
  await outbox.select(scope, owner, taskId, revision);
  await outbox.flush(session);
  assert.equal((await outbox.list(scope))[0].status, "awaiting_pc");
  assert.equal(signed, 0);
  const otherPc = { ...binding, gatewayId: "different-pc" };
  await outbox.flush({ ...session, binding: otherPc });
  assert.equal(prepared, 1);
  const pending = (await outbox.list(scope))[0];
  await outbox.cancel(scope, pending.task);
  await outbox.flush(session);
  assert.equal(prepared, 1);
  assert.equal((await outbox.list(scope))[0].status, "cancelled");
  await outbox.select(scope, owner, taskId, revision);
  approved = true;
  await assert.rejects(outbox.flush(session), /手机回执待重试/);
  await assert.rejects(outbox.cancel(scope, pending.task), /已开始发送/);
  const restored = new MobileOwnerReceiptOutbox(store, storage);
  await Promise.all([restored.flush(session), restored.flush(session)]);
  assert.equal(signed, 1);
  assert.deepEqual(sent[1], sent[0]);
  assert.deepEqual(sent[1].message.payload, { status: "succeeded", actionId: record.currentAttempt!.actionId, attemptId: record.currentAttempt!.attemptId,
    taskId, mobileJournalRevision: revision, observedAt: record.updatedAt, verificationRef: "readback-frame" });
  assert.ok(!JSON.stringify(sent).includes("station.example"));
  assert.ok(!JSON.stringify(sent).includes('"values"'));
  assert.equal((await restored.list(scope))[0].status, "delivered");
  assert.deepEqual(calls, ["connect", "read", "verify", "disconnect"]);
});

async function eventSyncFixture() {
  const { storage, factory, calls } = fixture(false);
  const record = await readHoldingRegister(registerTarget(form), taskId, owner, storage, factory);
  const scope = { ownerId: owner, taskId, targetDeviceId: record.targetDeviceId,
    connectionRevision: record.binding.connectionRevision, generation: 1 };
  const selection = { ...scope, approved: true as const };
  const lifetime = new AbortController();
  const listeners = new Set<(state: RemoteClientState) => void>();
  const states = new Set<(state: string) => void>();
  const sent: RemoteMobileDeviceEventV1[] = [];
  const app = {
    currentState: "active",
    addEventListener(_type: "change", listener: (state: string) => void) {
      states.add(listener);
      return { remove() { states.delete(listener); } };
    },
  };
  const client: Parameters<typeof startMobileDeviceEventSync>[1] = {
    mobileDeviceEventSessionId: "session-1",
    state: { ...createInitialRemoteClientState(), connection: "connected", workspaceBindingId: "binding",
      policy: { version: 1, workspaceBindingId: "binding", workspaceId: "workspace", policyVersion: 1,
        capabilities: ["device.events.append"], conversationAccess: { mode: "all_in_workspace", kinds: ["conversation"] } } },
    subscribe(listener) {
      listeners.add(listener);
      listener(this.state);
      return () => listeners.delete(listener);
    },
    async appendMobileDeviceEvent(event) {
      sent.push(event);
      return event.sequence === 1 ? "duplicate" : "appended";
    },
  };
  const start = (input = selection) => startMobileDeviceEventSync(input, client, app, lifetime.signal, storage);
  return { record, scope, selection, lifetime, sent, start, app, client, listeners, states, calls };
}

test("the approved Gateway subscription reads only ordered metadata from the persisted Modbus journal", async () => {
  const { sent, scope, start, record, calls, states, listeners } = await eventSyncFixture();
  assert.equal(sent.length, 0);
  const handle = start();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(handle.lastAcknowledgedSequence, record.journal.length);
  assert.deepEqual(sent, record.journal.map((row, index) => ({
    ...scope, sequence: row.sequence, occurredAt: row.at,
    kind: ["task_transition", "approval", "device_state", "device_state", "task_transition", "action_receipt", "verification", "device_state"][index],
  })));
  handle.stop();
  await handle.done;
  assert.equal(handle.state, "stopped");
  assert.equal(listeners.size + states.size, 0);
  assert.deepEqual(calls, ["connect", "read", "verify", "disconnect"]);
});

test("event sync rejects mismatched journal generation or target and an inactive phone without sending", async () => {
  const { sent, start, selection, app, listeners, states } = await eventSyncFixture();
  await assert.rejects(start({ ...selection, generation: 2 }).done, { code: "generation_mismatch" });
  await assert.rejects(start({ ...selection, targetDeviceId: "different" }).done, { code: "target_mismatch" });
  app.currentState = "background";
  assert.throws(() => start(), /mobile_device_events_unavailable/);
  assert.equal(sent.length + listeners.size + states.size, 0);
});

test("a session replacement, workspace change, background or unpair interrupts sync before a late acknowledgement", { timeout: 3000 }, async () => {
  for (const change of ["session", "workspace", "background", "unpair"]) {
    const { start, client, states, listeners, lifetime, sent } = await eventSyncFixture();
    let release!: () => void;
    const blocked = new Promise<"appended">(resolve => { release = () => resolve("appended"); });
    let active: AbortSignal | undefined;
    client.appendMobileDeviceEvent = async (event, signal) => {
      sent.push(event);
      active = signal;
      return blocked;
    };
    const handle = start();
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(sent.length, 1);
    if (change === "unpair") lifetime.abort();
    else if (change === "background") states.forEach(listener => listener("background"));
    else {
      if (change === "session") Object.assign(client, { mobileDeviceEventSessionId: "session-2" });
      else Object.assign(client, { state: { ...client.state, workspaceBindingId: "other" } });
      listeners.forEach(listener => listener(client.state));
    }
    await handle.done;
    assert.equal(active?.aborted, true);
    release();
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(handle.lastAcknowledgedSequence, 0);
    assert.equal(sent.length, 1);
    assert.equal(listeners.size + states.size, 0);
  }
});
