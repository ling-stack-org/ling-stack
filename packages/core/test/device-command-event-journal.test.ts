import assert from "node:assert/strict";
import test from "node:test";

import { DeviceCommandEventJournal, DeviceCommandEventJournalError, InMemoryDeviceEventStream } from "../dist/index.js";

const action = {
  actionId: "action-1",
  status: "completed" as const,
  startedAt: "2026-11-30T12:00:00.000Z",
  finishedAt: "2026-11-30T12:00:01.000Z",
  observationIds: ["obs-1"],
};

test("command journal appends a redacted action receipt and verification pair", () => {
  const stream = new InMemoryDeviceEventStream();
  const journal = new DeviceCommandEventJournal({
    stream,
    streamId: "mobile:phone-1",
    ownerKind: "mobile",
    ownerId: "phone-1",
    now: () => "2026-11-30T12:00:02.000Z",
    provenance: ["mqtt:hvac"],
  });
  const receipt = journal.appendActionReceipt({ attemptId: "attempt-1", targetDeviceId: "hvac-1", action });
  const verification = journal.appendVerification({
    attemptId: "attempt-1",
    targetDeviceId: "hvac-1",
    action,
    verification: {
      actionId: "action-1",
      status: "verified",
      rule: { setpoint: 23 },
      observationIds: ["obs-2"],
      checkedAt: "2026-11-30T12:00:02.000Z",
    },
  });
  assert.equal(receipt.status, "appended");
  assert.equal(verification.status, "appended");
  const events = stream.events();
  assert.deepEqual(events.map(event => [event.kind, event.sequence]), [["action_receipt", 1], ["verification", 2]]);
  assert.equal(events[1]?.redactionClass, "sensitive");
  assert.equal((events[1]?.payload as { readonly rule?: unknown }).rule, undefined);
  assert.deepEqual((events[1]?.payload as { readonly observationIds: readonly string[] }).observationIds, ["obs-2"]);
});

test("command journal rejects mismatched verification and sequence gaps", () => {
  const stream = new InMemoryDeviceEventStream();
  const journal = new DeviceCommandEventJournal({
    stream,
    streamId: "daemon:daemon-1",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    now: () => "2026-11-30T12:00:02.000Z",
  });
  assert.throws(() => journal.appendVerification({
    attemptId: "attempt-1",
    targetDeviceId: "device-1",
    action,
    verification: {
      actionId: "action-2",
      status: "failed",
      rule: null,
      observationIds: [],
      checkedAt: "2026-11-30T12:00:02.000Z",
    },
  }), (error: unknown) => error instanceof DeviceCommandEventJournalError && error.code === "action_mismatch");

  const gapStream = {
    generation: 1,
    lastSequence: 2,
    append: () => ({ status: "gap" as const, expectedSequence: 1, event: {} as never }),
  };
  const gapJournal = new DeviceCommandEventJournal({
    stream: gapStream,
    streamId: "edge:edge-1",
    ownerKind: "edge",
    ownerId: "edge-1",
    now: () => "2026-11-30T12:00:02.000Z",
  });
  assert.throws(() => gapJournal.appendActionReceipt({ attemptId: "attempt-1", targetDeviceId: "device-1", action }), (error: unknown) => error instanceof DeviceCommandEventJournalError && error.code === "sequence_gap");
});
