import assert from "node:assert/strict";
import test from "node:test";

import { isDeviceEventEnvelopeV1, isDeviceEventSnapshotV1 } from "../dist/index.js";

const event = {
  schemaVersion: "1.0", eventId: "event-1", streamId: "stream-1", ownerKind: "edge", ownerId: "edge-1",
  generation: 1, sequence: 1, subjectKind: "device", subjectId: "device-1", kind: "device_state",
  occurredAt: "2026-11-29T12:00:00.000Z", receivedAt: "2026-11-29T12:00:00.100Z",
  freshnessUntil: "2026-11-29T12:01:00.000Z", provenance: ["adapter-1"], redactionClass: "public", payload: { state: "online" },
} as const;

test("device event envelopes and snapshots enforce owner stream and sequence fields", () => {
  assert.equal(isDeviceEventEnvelopeV1(event), true);
  assert.equal(isDeviceEventEnvelopeV1({ ...event, payload: { secret: BigInt(1) } }), false);
  assert.equal(isDeviceEventSnapshotV1({
    schemaVersion: "1.0", snapshotId: "snapshot-1", streamId: "stream-1", generation: 1,
    lastSequence: 1, generatedAt: "2026-11-29T12:00:00.100Z", state: { status: "online" },
  }), true);
});
