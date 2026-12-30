import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { remoteMobileDeviceEventSnapshot } from "@ling-stack/remote-protocol";

import {
  MobileDeviceEventInboxError,
  SqliteMobileDeviceEventInbox,
  type MobileDeviceEventPeer,
  type MobileDeviceEventScope,
} from "../dist/features/remote-access/mobile-device-event-inbox.js";

const peer: MobileDeviceEventPeer = {
  gatewayId: "gateway-1", deviceId: "phone-1", deviceEpoch: 3, workspaceBindingId: "workspace-binding-1",
};
const scope: MobileDeviceEventScope = {
  ...peer, ownerId: "mobile-owner-1", taskId: "task-1", targetDeviceId: "device-1",
  connectionRevision: "connection-1", generation: 1,
};
const event = {
  ownerId: scope.ownerId, taskId: scope.taskId, targetDeviceId: scope.targetDeviceId,
  connectionRevision: scope.connectionRevision, generation: scope.generation, sequence: 1,
  kind: "action_receipt" as const, occurredAt: "2026-12-14T10:00:00.000Z",
};

test("Mobile event inbox requires the exact peer/task scope and persists ordered idempotent metadata", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-mobile-event-inbox-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const inbox = new SqliteMobileDeviceEventInbox(join(root, "events.sqlite"));
  t.after(() => inbox.close());
  assert.throws(() => inbox.append(peer, event), (error: unknown) =>
    error instanceof MobileDeviceEventInboxError && error.code === "authorization_required");
  inbox.authorize(scope);
  assert.deepEqual(inbox.list(peer), [scope]);
  assert.deepEqual(inbox.append(peer, event), { status: "appended", event });
  assert.deepEqual(inbox.append(peer, event), { status: "duplicate", event });
  assert.deepEqual(inbox.read(scope), [event]);
  assert.throws(() => inbox.append(peer, { ...event, sequence: 3 }), (error: unknown) =>
    error instanceof MobileDeviceEventInboxError && error.code === "sequence_gap");
  assert.throws(() => inbox.append(peer, { ...event, occurredAt: "2026-12-14T10:00:01.000Z" }), (error: unknown) =>
    error instanceof MobileDeviceEventInboxError && error.code === "replay_conflict");
  assert.throws(() => inbox.append({ ...peer, deviceEpoch: 4 }, { ...event, sequence: 2 }), (error: unknown) =>
    error instanceof MobileDeviceEventInboxError && error.code === "authorization_required");
  inbox.revoke(scope);
  assert.deepEqual(inbox.list(peer), []);
  assert.throws(() => inbox.read(scope), (error: unknown) =>
    error instanceof MobileDeviceEventInboxError && error.code === "authorization_required");
  inbox.authorize(scope);
  const reopened = new SqliteMobileDeviceEventInbox(join(root, "events.sqlite"));
  t.after(() => reopened.close());
  reopened.authorize(scope);
  assert.deepEqual(reopened.read(scope), [event]);
});

test("Mobile event inbox requires and verifies a generation snapshot, then rejects older-generation replay", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-mobile-event-generation-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const inbox = new SqliteMobileDeviceEventInbox(join(root, "events.sqlite"));
  t.after(() => inbox.close());
  const generationOne = scope;
  const generationTwo = { ...scope, generation: 2 };
  inbox.authorize(generationOne);
  inbox.authorize(generationTwo);
  inbox.append(peer, event);
  const streamId = `mobile:${scope.ownerId}:task:${scope.taskId}`;
  const boundary = { ...event, generation: 2, sequence: 9 };
  const snapshot = remoteMobileDeviceEventSnapshot({ ...boundary, streamId }, scope);
  const generationTwoEvent = { ...boundary, snapshot };
  const invalidSnapshot = (error: unknown) => error instanceof MobileDeviceEventInboxError && error.code === "snapshot_invalid";
  assert.throws(() => inbox.append(peer, boundary), invalidSnapshot);
  assert.throws(() => inbox.append(peer, { ...event, snapshot }), invalidSnapshot);
  for (const change of [
    { streamId: "other" }, { generation: 3 }, { lastSequence: 8 }, { snapshotId: "wrong" }, { generatedAt: "2026-12-14T10:00:03.000Z" },
  ]) {
    assert.throws(() => inbox.append(peer, { ...boundary, snapshot: { ...snapshot, ...change } }), invalidSnapshot);
  }
  for (const change of [
    { targetDeviceId: "other-target" }, { connectionRevision: "other-revision" }, { taskId: "other-task" },
    { ownerId: "other-owner" }, { kind: "approval" },
  ]) {
    inbox.authorize({ ...generationTwo, ...change });
    assert.throws(() => inbox.append(peer, { ...generationTwoEvent, ...change }), invalidSnapshot);
  }
  assert.deepEqual(inbox.read(generationTwo), []);
  inbox.database.exec(`CREATE TRIGGER fail_event BEFORE INSERT ON mobile_device_event_inbox
    WHEN NEW.generation = 2 BEGIN SELECT RAISE(ABORT, 'no storage'); END`);
  assert.throws(() => inbox.append(peer, generationTwoEvent), /no storage/);
  assert.deepEqual(inbox.append(peer, event), { status: "duplicate", event });
  inbox.database.exec("DROP TRIGGER fail_event");
  assert.deepEqual(inbox.append(peer, generationTwoEvent), { status: "appended", event: generationTwoEvent });
  const reopened = new SqliteMobileDeviceEventInbox(join(root, "events.sqlite"));
  t.after(() => reopened.close());
  reopened.authorize(generationOne);
  reopened.authorize(generationTwo);
  assert.deepEqual(reopened.append(peer, generationTwoEvent), { status: "duplicate", event: generationTwoEvent });
  for (const sequence of [1, 2]) {
    assert.throws(() => reopened.append(peer, { ...event, sequence }), { code: "generation_mismatch" });
  }
  assert.throws(() => reopened.append(peer, { ...boundary, sequence: 11 }), { code: "sequence_gap" });
  const next = { ...boundary, sequence: 10 };
  assert.equal(reopened.append(peer, next).status, "appended");
  assert.deepEqual(reopened.read(generationTwo), [generationTwoEvent, next]);
});
