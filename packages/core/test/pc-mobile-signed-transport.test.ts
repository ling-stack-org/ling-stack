import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  InMemoryPcMobileSignedTransportStore,
  PcMobileSignedTransportError,
  PcMobileSignedTransportManager,
  pcMobileSignedTransportSigningBytesV1,
  type PcMobileSignedTransportStoreV1,
} from "../dist/pc-mobile-signed-transport.js";
import { SqlitePcMobileSignedTransportStore } from "../dist/storage/sqlite/pc-mobile-signed-transport-store.js";
import type { PcMobileSignedTransportEnvelopeV1, PcMobileSignedTransportUnsignedV1 } from "@ling-stack/contracts";

const task = {
  taskId: "task-1",
  mobileOwnerId: "mobile-1",
  targetDeviceId: "device-1",
  targetConnectionRevision: "connection-1",
  mobileJournalRevision: 2,
} as const;

const collaboration = {
  schemaVersion: "1.0" as const,
  collaborationId: "collab-1",
  state: "accepted" as const,
  task,
  pcId: "pc-1",
  mobileId: "mobile-1",
  lastMobileRevision: 2,
  lastPcSequence: 0,
  updatedAt: "2026-11-30T16:00:00.000Z",
};

function fixture(store: PcMobileSignedTransportStoreV1 = new InMemoryPcMobileSignedTransportStore()) {
  const epochs = new Map([["pc-1", 3], ["mobile-1", 7]]);
  const signer = {
    sign: (unsigned: Parameters<typeof pcMobileSignedTransportSigningBytesV1>[0]) =>
      createHash("sha256").update(pcMobileSignedTransportSigningBytesV1(unsigned)).digest("base64url"),
  };
  const manager = new PcMobileSignedTransportManager({
    store,
    resolvePeerEpoch: peerId => epochs.get(peerId),
    verifier: {
      verify: (unsigned, signature) => signer.sign(unsigned) === signature,
    },
  });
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
  const envelope = manager.createEnvelope({
    transportId: "transport-1",
    collaborationId: "collab-1",
    senderId: "pc-1",
    senderKind: "pc",
    senderEpoch: 3,
    recipientId: "mobile-1",
    recipientKind: "mobile",
    recipientEpoch: 7,
    sequence: 1,
    nonce: "nonce-1",
    task,
    message,
    signer,
  });
  return { manager, envelope, signer, epochs };
}

test("signed transport canonicalizes, verifies and deduplicates a bound message", () => {
  const f = fixture();
  const bytesA = pcMobileSignedTransportSigningBytesV1(unsigned(f.envelope));
  const bytesB = pcMobileSignedTransportSigningBytesV1(unsigned({ ...f.envelope, signature: "different" }));
  assert.deepEqual(bytesA, bytesB);
  assert.deepEqual(f.manager.accept(f.envelope, collaboration), f.envelope.message);
  assert.deepEqual(f.manager.accept(f.envelope, collaboration), f.envelope.message);
});

test("signed transport rejects stale epochs, changed targets and replay conflicts", () => {
  const f = fixture();
  assert.throws(() => f.manager.accept({ ...f.envelope, senderEpoch: 2 }, collaboration), (error: unknown) => error instanceof PcMobileSignedTransportError && error.code === "epoch_mismatch");
  const changedTarget: PcMobileSignedTransportEnvelopeV1 = {
    ...f.envelope,
    targetDeviceId: "other-device",
    message: { ...f.envelope.message, task: { ...task, targetDeviceId: "other-device" } },
    signature: "",
  };
  const changedTargetSigned = { ...changedTarget, signature: f.signer.sign(unsigned(changedTarget)) };
  assert.throws(() => f.manager.accept(changedTargetSigned, collaboration), (error: unknown) => error instanceof PcMobileSignedTransportError && error.code === "target_changed");
  f.manager.accept(f.envelope, collaboration);
  const changedPayload = {
    ...f.envelope,
    nonce: "nonce-2",
    message: { ...f.envelope.message, messageId: "message-2" },
  };
  const changedSigned = { ...changedPayload, signature: f.signer.sign(unsigned(changedPayload)) };
  assert.throws(() => f.manager.accept(changedSigned, collaboration), (error: unknown) => error instanceof PcMobileSignedTransportError && error.code === "sequence_conflict");
});

test("signed transport detects an existing nonce bound to a different message", () => {
  const f = fixture();
  f.manager.accept(f.envelope, collaboration);
  const conflicting: PcMobileSignedTransportEnvelopeV1 = {
    ...f.envelope,
    message: { ...f.envelope.message, messageId: "message-other" },
    signature: "",
  };
  const conflictingSigned = { ...conflicting, signature: f.signer.sign(unsigned(conflicting)) };
  assert.throws(() => f.manager.accept(conflictingSigned, collaboration), (error: unknown) => error instanceof PcMobileSignedTransportError && error.code === "replay_conflict");
});

test("sqlite signed transport store reopens nonce and sender sequence fences", () => {
  const directory = mkdtempSync(join(tmpdir(), "pc-mobile-signed-transport-"));
  const databasePath = join(directory, "signed.sqlite");
  try {
    const firstStore = new SqlitePcMobileSignedTransportStore({ databasePath });
    const first = fixture(firstStore);
    first.manager.accept(first.envelope, collaboration);
    firstStore.enqueueOutgoing(first.envelope);
    assert.deepEqual(firstStore.listPendingOutgoingCollaborations("pc-1"), ["collab-1"]);
    firstStore.close();

    const secondStore = new SqlitePcMobileSignedTransportStore({ databasePath });
    const second = fixture(secondStore);
    assert.equal(secondStore.readLastSequence("collab-1", "pc-1"), 1);
    assert.equal(secondStore.readLastOutgoingSequence("collab-1", "pc-1"), 1);
    assert.equal(secondStore.listPendingOutgoing("collab-1", "pc-1").length, 1);
    secondStore.markOutgoingDelivered("transport-1");
    assert.equal(secondStore.listPendingOutgoing("collab-1", "pc-1").length, 0);
    assert.deepEqual(second.manager.accept(second.envelope, collaboration), second.envelope.message);
    const stale = { ...second.envelope, nonce: "nonce-2", sequence: 1, message: { ...second.envelope.message, messageId: "message-stale" } };
    const staleSigned = { ...stale, signature: second.signer.sign(unsigned(stale)) };
    assert.throws(() => second.manager.accept(staleSigned, collaboration), (error: unknown) => error instanceof PcMobileSignedTransportError && error.code === "sequence_conflict");
    secondStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function unsigned(envelope: PcMobileSignedTransportEnvelopeV1): PcMobileSignedTransportUnsignedV1 {
  const { signature: _signature, ...value } = envelope;
  return value;
}
