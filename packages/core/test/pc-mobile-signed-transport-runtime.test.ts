import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  PcMobileCollaborationManager,
  PcMobileSignedTransportManager,
  PcMobileSignedTransportRuntime,
  PcMobileSignedTransportRuntimeError,
  SqlitePcMobileCollaborationStore,
  SqlitePcMobileSignedTransportStore,
  pcMobileSignedTransportSigningBytesV1,
  type PcMobileSignedTransportChannelV1,
} from "../dist/index.js";
import type { PcMobileSignedTransportEnvelopeV1, PcMobileSignedTransportUnsignedV1 } from "@ling-stack/contracts";

const task = {
  taskId: "task-runtime-1",
  mobileOwnerId: "mobile-runtime-1",
  targetDeviceId: "device-runtime-1",
  targetConnectionRevision: "connection-runtime-1",
  mobileJournalRevision: 3,
} as const;

function signer() {
  return {
    sign: (unsigned: PcMobileSignedTransportUnsignedV1) => createHash("sha256").update(pcMobileSignedTransportSigningBytesV1(unsigned)).digest("base64url"),
  };
}

function setup() {
  const epochs = new Map([["pc-runtime-1", 5], ["mobile-runtime-1", 8]]);
  const pcCollaboration = new PcMobileCollaborationManager();
  const mobileCollaboration = new PcMobileCollaborationManager();
  const pcTransport = new PcMobileSignedTransportManager({
    resolvePeerEpoch: peerId => epochs.get(peerId),
    verifier: { verify: (unsigned, signature) => signer().sign(unsigned) === signature },
  });
  const mobileTransport = new PcMobileSignedTransportManager({
    resolvePeerEpoch: peerId => epochs.get(peerId),
    verifier: { verify: (unsigned, signature) => signer().sign(unsigned) === signature },
  });
  pcCollaboration.create("collaboration-runtime-1", "pc-runtime-1", "mobile-runtime-1", task, "2026-11-30T17:00:00.000Z");
  mobileCollaboration.create("collaboration-runtime-1", "pc-runtime-1", "mobile-runtime-1", task, "2026-11-30T17:00:00.000Z");
  let pcId = 0;
  const mobile = new PcMobileSignedTransportRuntime({
    peer: { id: "mobile-runtime-1", kind: "mobile", epoch: 8 },
    signer: signer(),
    collaboration: mobileCollaboration,
    transport: mobileTransport,
    resolvePeerEpoch: peerId => epochs.get(peerId),
    createId: kind => `${kind}-mobile`,
  });
  const pc = new PcMobileSignedTransportRuntime({
    peer: { id: "pc-runtime-1", kind: "pc", epoch: 5 },
    signer: signer(),
    collaboration: pcCollaboration,
    transport: pcTransport,
    resolvePeerEpoch: peerId => epochs.get(peerId),
    createId: kind => `${kind}-pc-${++pcId}`,
  });
  return { pc, mobile, pcCollaboration, mobileCollaboration, epochs };
}

class InMemoryPeerChannel implements PcMobileSignedTransportChannelV1 {
  peer?: InMemoryPeerChannel;
  #listener?: (envelope: PcMobileSignedTransportEnvelopeV1) => void;

  async send(envelope: PcMobileSignedTransportEnvelopeV1): Promise<void> {
    const peer = this.peer;
    if (!peer || !peer.#listener) throw new Error("peer channel is offline");
    peer.#listener(envelope);
  }

  onEnvelope(listener: (envelope: PcMobileSignedTransportEnvelopeV1) => void): () => void {
    this.#listener = listener;
    return () => {
      if (this.#listener === listener) this.#listener = undefined;
    };
  }
}

function peerChannels(): readonly [InMemoryPeerChannel, InMemoryPeerChannel] {
  const left = new InMemoryPeerChannel();
  const right = new InMemoryPeerChannel();
  left.peer = right;
  right.peer = left;
  return [left, right];
}

test("PC runtime queues, signs and delivers to the Mobile runtime", async () => {
  const f = setup();
  const delivered: PcMobileSignedTransportEnvelopeV1[] = [];
  await f.pc.connect({
    send: async envelope => {
      delivered.push(envelope);
      assert.equal(f.pcCollaboration.get("collaboration-runtime-1").lastPcSequence, 1, "the sender projects before a reentrant channel delivery");
      f.mobile.receive(envelope);
    },
  });
  const envelope = await f.pc.sendMessage({
    schemaVersion: "1.0",
    messageId: "runtime-message-1",
    kind: "proposal",
    collaborationId: "collaboration-runtime-1",
    task,
  });
  assert.equal(envelope.sequence, 1);
  assert.equal(delivered.length, 1);
  assert.equal(f.pc.pending("collaboration-runtime-1"), 0);
  assert.equal(f.mobileCollaboration.get("collaboration-runtime-1").lastPcSequence, 1);
});

test("injected duplex peer channel wires receive, reconnect and durable replay", async () => {
  const f = setup();
  const [pcChannel, mobileChannel] = peerChannels();
  await f.mobile.connect(mobileChannel);
  await f.pc.connect(pcChannel);

  await f.pc.sendMessage({
    schemaVersion: "1.0",
    messageId: "runtime-message-duplex-1",
    kind: "proposal",
    collaborationId: "collaboration-runtime-1",
    task,
  });
  assert.equal(f.mobileCollaboration.get("collaboration-runtime-1").lastPcSequence, 1);

  f.pc.disconnect();
  f.mobile.disconnect();
  await f.pc.sendMessage({
    schemaVersion: "1.0",
    messageId: "runtime-message-duplex-2",
    kind: "proposal",
    collaborationId: "collaboration-runtime-1",
    task,
  });
  assert.equal(f.pc.pending("collaboration-runtime-1"), 1);

  const [reconnectedPcChannel, reconnectedMobileChannel] = peerChannels();
  await f.mobile.connect(reconnectedMobileChannel);
  await f.pc.connect(reconnectedPcChannel);
  assert.equal(f.pc.pending("collaboration-runtime-1"), 0);
  assert.equal(f.mobileCollaboration.get("collaboration-runtime-1").lastPcSequence, 2);
});

test("replacing a peer channel fences callbacks from the old route", async () => {
  const f = setup();
  const [oldPcChannel, oldMobileChannel] = peerChannels();
  await f.mobile.connect(oldMobileChannel);
  await f.pc.connect(oldPcChannel);
  const first = await f.pc.sendMessage({
    schemaVersion: "1.0",
    messageId: "runtime-message-route-old",
    kind: "proposal",
    collaborationId: "collaboration-runtime-1",
    task,
  });
  assert.equal(f.mobileCollaboration.get("collaboration-runtime-1").lastPcSequence, 1);

  const [newPcChannel, newMobileChannel] = peerChannels();
  await f.mobile.connect(newMobileChannel);
  await f.pc.connect(newPcChannel);
  await assert.rejects(() => oldPcChannel.send(first), /peer channel is offline/);
  assert.equal(f.mobileCollaboration.get("collaboration-runtime-1").lastPcSequence, 1);
});

test("disconnect keeps the signed envelope and reconnect flushes it once", async () => {
  const f = setup();
  const delivered: PcMobileSignedTransportEnvelopeV1[] = [];
  await f.pc.connect({ send: async envelope => { delivered.push(envelope); f.mobile.receive(envelope); } });
  f.pc.disconnect();
  await f.pc.sendMessage({
    schemaVersion: "1.0",
    messageId: "runtime-message-offline",
    kind: "proposal",
    collaborationId: "collaboration-runtime-1",
    task,
  });
  assert.equal(f.pc.pending("collaboration-runtime-1"), 1);
  await f.pc.connect({ send: async envelope => { delivered.push(envelope); f.mobile.receive(envelope); } });
  assert.equal(delivered.length, 1);
  assert.equal(f.pc.pending("collaboration-runtime-1"), 0);
  await f.pc.flush();
  assert.equal(delivered.length, 1);
});

test("a failed channel leaves the envelope pending for a later reconnect", async () => {
  const f = setup();
  await f.pc.connect({ send: async () => { throw new Error("link down"); } });
  await assert.rejects(() => f.pc.sendMessage({
    schemaVersion: "1.0",
    messageId: "runtime-message-failed",
    kind: "proposal",
    collaborationId: "collaboration-runtime-1",
    task,
  }), (error: unknown) => error instanceof PcMobileSignedTransportRuntimeError && error.code === "delivery_failed");
  assert.equal(f.pc.pending("collaboration-runtime-1"), 1);
  f.pc.disconnect();
  await f.pc.connect({ send: async envelope => { f.mobile.receive(envelope); } });
  assert.equal(f.pc.pending("collaboration-runtime-1"), 0);
});

function replayFixture(t: TestContext, kind: "pc" | "mobile") {
  const dir = mkdtempSync(join(tmpdir(), "ling-pc-mobile-replay-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const databasePath = join(dir, kind + ".db");
  const pcId = "pc-runtime-1";
  const epochs = new Map([[pcId, 5], [task.mobileOwnerId, 8]]);
  const resolvePeerEpoch = (id: string) => epochs.get(id);
  const bound = { ...task, workspaceBindingId: "workspace-a", mobileAuthorizationRevision: "auth-1" };
  const open = () => {
    const records = new SqlitePcMobileCollaborationStore({ databasePath });
    const store = new SqlitePcMobileSignedTransportStore({ database: records.database });
    const collaboration = new PcMobileCollaborationManager({ persistence: records });
    const transport = new PcMobileSignedTransportManager({
      store, resolvePeerEpoch, verifier: { verify: (unsigned, signature) => signer().sign(unsigned) === signature },
    });
    const runtime = (workspaceBindingId = bound.workspaceBindingId, epoch = kind === "pc" ? 5 : 8) => new PcMobileSignedTransportRuntime({
      peer: { id: kind === "pc" ? pcId : bound.mobileOwnerId, kind, epoch, workspaceBindingId },
      collaboration, transport, resolvePeerEpoch, signer: signer(),
    });
    return { records, collaboration, runtime, store };
  };
  return { pcId, epochs, bound, open };
}

test("reopening the SQLite outbox only replays proposals with current peers, workspace and task bindings", async t => {
  const { pcId, epochs, bound, open } = replayFixture(t, "pc");
  const first = open();
  const proposals: PcMobileSignedTransportEnvelopeV1[] = [];
  try {
    const pc = first.runtime();
    for (const id of ["changed-target", "revoked-authorization", "valid"]) {
      first.collaboration.create(id, pcId, bound.mobileOwnerId, bound, new Date().toISOString());
      proposals.push(await pc.sendMessage({ schemaVersion: "1.0", messageId: id, kind: "proposal", collaborationId: id, task: bound }));
    }
  } finally {
    first.records.close();
  }
  const reopened = open();
  try {
    const delivered: PcMobileSignedTransportEnvelopeV1[] = [];
    const channel = { send: async (envelope: PcMobileSignedTransportEnvelopeV1) => { delivered.push(envelope); } };
    assert.equal(await reopened.runtime("workspace-b").connect(channel), 0);
    assert.equal(await reopened.runtime("workspace-a", 6).connect(channel), 0);
    const pc = reopened.runtime();
    epochs.set(pcId, 6);
    assert.equal(await pc.connect(channel), 0);
    epochs.set(pcId, 5);
    epochs.set(bound.mobileOwnerId, 9);
    assert.equal(await pc.flush(), 0);
    epochs.set(bound.mobileOwnerId, 8);
    assert.deepEqual(delivered, []);
    reopened.records.save({ ...reopened.collaboration.get("changed-target"), task: { ...bound, targetConnectionRevision: "new-link" } });
    reopened.records.save({ ...reopened.collaboration.get("revoked-authorization"), task: { ...bound, mobileAuthorizationRevision: "auth-2" } });
    assert.equal(await pc.flush(), 1);
    assert.deepEqual(delivered, [proposals[2]]);
    assert.equal(pc.pending("changed-target"), 1);
    assert.equal(pc.pending("revoked-authorization"), 1);
    assert.equal(pc.pending("valid"), 0);
  } finally {
    reopened.records.close();
  }
});

test("a locally rejected receipt consumes no outbox sequence and cannot be replayed after restart", async t => {
  const { pcId, bound, open } = replayFixture(t, "mobile");
  const collaborationId = "stale-receipt";
  const first = open();
  try {
    first.collaboration.create(collaborationId, pcId, bound.mobileOwnerId, bound, new Date().toISOString());
    const mobile = first.runtime();
    await assert.rejects(mobile.sendMessage({
      schemaVersion: "1.0", collaborationId, messageId: "stale", kind: "receipt", task: bound,
      payload: { taskId: bound.taskId, attemptId: "attempt", actionId: "action", status: "failed",
        mobileJournalRevision: bound.mobileJournalRevision - 1, observedAt: new Date().toISOString() },
    }), { code: "stale_revision" });
    assert.equal(mobile.pending(collaborationId), 0);
    assert.equal(first.store.readLastOutgoingSequence(collaborationId, bound.mobileOwnerId), 0);
  } finally {
    first.records.close();
  }
  const reopened = open();
  try {
    assert.equal(await reopened.runtime().connect({ send: async () => assert.fail("stale receipt was delivered") }), 0);
    assert.equal(reopened.collaboration.get(collaborationId).lastReceipt, undefined);
  } finally {
    reopened.records.close();
  }
});

test("a rolled-back SQLite projection cannot replay or prevent a committed retry with the same message ID", async t => {
  const { pcId, bound, open } = replayFixture(t, "mobile");
  const collaborationId = "interrupted-receipt";
  const first = open();
  const input = {
    schemaVersion: "1.0", collaborationId, messageId: "result", kind: "receipt", task: bound,
    payload: { taskId: bound.taskId, attemptId: "attempt", actionId: "action", status: "unknown",
      mobileJournalRevision: 4, observedAt: new Date().toISOString() },
  } as const;
  let committed: PcMobileSignedTransportEnvelopeV1;
  try {
    first.collaboration.create(collaborationId, pcId, bound.mobileOwnerId, bound, new Date().toISOString());
    const mobile = first.runtime();
    first.records.database.exec(`
      CREATE TRIGGER interrupt_projection BEFORE INSERT ON pc_mobile_applied_messages
      BEGIN SELECT RAISE(ABORT, 'projection interrupted'); END;
    `);
    await assert.rejects(mobile.sendMessage(input), /projection interrupted/);
    first.records.database.exec("DROP TRIGGER interrupt_projection");
    assert.equal(first.collaboration.get(collaborationId).lastMobileSequence, 0);
    committed = await mobile.sendMessage({ ...input, payload: { ...input.payload, status: "succeeded", mobileJournalRevision: 5 } });
  } finally {
    first.records.close();
  }
  const reopened = open();
  try {
    const delivered: PcMobileSignedTransportEnvelopeV1[] = [];
    const mobile = reopened.runtime();
    assert.equal(await mobile.connect({ send: async envelope => { delivered.push(envelope); } }), 1);
    assert.deepEqual(delivered, [committed]);
    assert.equal(await mobile.flush(), 0);
    const retained = reopened.store.listPendingOutgoing(collaborationId, bound.mobileOwnerId);
    assert.equal(retained.length, 1);
    assert.deepEqual(retained[0]?.message.payload, input.payload);
    assert.deepEqual(reopened.records.readAppliedMessage(collaborationId, input.messageId), committed.message);
  } finally {
    reopened.records.close();
  }
});

test("a stale runtime cannot queue a proposal or receive one addressed to its replacement", async () => {
  const f = setup();
  const collaborationId = "collaboration-runtime-1";
  const input = { schemaVersion: "1.0", collaborationId, kind: "proposal", messageId: "proposal", task } as const;
  f.epochs.set(f.pc.peer.id, 6);
  await assert.rejects(f.pc.sendMessage(input), { code: "epoch_mismatch" });
  assert.equal(f.pc.pending(collaborationId), 0);
  assert.equal(f.pcCollaboration.get(collaborationId).lastPcSequence, 0);
  f.epochs.set(f.pc.peer.id, 5);
  f.epochs.set(task.mobileOwnerId, 9);
  const envelope = await f.pc.sendMessage(input);
  assert.throws(() => f.mobile.receive(envelope), { code: "epoch_mismatch" });
  assert.equal(f.mobileCollaboration.get(collaborationId).lastPcSequence, 0);
});

test("an epoch change while awaiting an acknowledgment fences that queue and preserves the exact replay", async () => {
  const f = setup();
  const collaborationId = "collaboration-runtime-1";
  const input = { schemaVersion: "1.0", collaborationId, kind: "proposal", task } as const;
  const first = await f.pc.sendMessage({ ...input, messageId: "first" });
  const second = await f.pc.sendMessage({ ...input, messageId: "second" });
  const delivered: PcMobileSignedTransportEnvelopeV1[] = [];
  assert.equal(await f.pc.connect({ send: async envelope => {
    delivered.push(envelope);
    f.mobile.receive(envelope);
    f.epochs.set(task.mobileOwnerId, 9);
  } }), 0);
  assert.deepEqual(delivered, [first]);
  assert.equal(f.pc.pending(collaborationId), 2);
  const applied = f.mobileCollaboration.get(collaborationId);
  assert.equal(applied.lastPcSequence, 1);
  f.epochs.set(task.mobileOwnerId, 8);
  assert.equal(await f.pc.connect({ send: async envelope => {
    delivered.push(envelope);
    const result = f.mobile.receive(envelope);
    if (envelope.sequence === 1) assert.equal(result, applied);
  } }), 2);
  assert.deepEqual(delivered, [first, first, second]);
  assert.equal(f.pc.pending(collaborationId), 0);
  assert.equal(f.mobileCollaboration.get(collaborationId).lastPcSequence, 2);
});

test("a replacement route replays a receipt when the old route acknowledges after replacement", async () => {
  const f = setup();
  const collaborationId = "collaboration-runtime-1";
  const receipt = await f.mobile.sendMessage({
    schemaVersion: "1.0", collaborationId, messageId: "receipt", kind: "receipt", task,
    payload: { taskId: task.taskId, attemptId: "attempt", actionId: "action", status: "unknown",
      mobileJournalRevision: 4, observedAt: new Date().toISOString() },
  });
  const delivered: PcMobileSignedTransportEnvelopeV1[] = [];
  let replacement: Promise<number> | undefined;
  assert.equal(await f.mobile.connect({ send: async envelope => {
    delivered.push(envelope);
    const applied = f.pc.receive(envelope);
    replacement = f.mobile.connect({ send: async replay => {
      delivered.push(replay);
      assert.equal(f.pc.receive(replay), applied);
    } });
  } }), 0);
  assert.equal(await replacement, 1);
  assert.deepEqual(delivered, [receipt, receipt]);
  assert.equal(f.mobile.pending(collaborationId), 0);
  assert.equal(f.pcCollaboration.get(collaborationId).lastReceipt?.status, "unknown");
});

test("receive rejects envelopes addressed to another peer before applying state", () => {
  const f = setup();
  assert.throws(() => f.mobile.receive({
    schemaVersion: "1.0",
    transportId: "wrong-recipient",
    collaborationId: "collaboration-runtime-1",
    senderId: "pc-runtime-1",
    senderKind: "pc",
    senderEpoch: 5,
    recipientId: "other-mobile",
    recipientKind: "mobile",
    recipientEpoch: 8,
    sequence: 1,
    nonce: "wrong-nonce",
    targetDeviceId: task.targetDeviceId,
    targetConnectionRevision: task.targetConnectionRevision,
    createdAt: "2026-11-30T17:00:00.000Z",
    message: {
      schemaVersion: "1.0",
      messageId: "wrong-message",
      kind: "proposal",
      collaborationId: "collaboration-runtime-1",
      senderId: "pc-runtime-1",
      sequence: 1,
      task,
      createdAt: "2026-11-30T17:00:00.000Z",
    },
    signature: "invalid",
  } as PcMobileSignedTransportEnvelopeV1), (error: unknown) => error instanceof PcMobileSignedTransportRuntimeError && error.code === "not_recipient");
});
