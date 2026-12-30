import assert from "node:assert/strict";
import test from "node:test";

import {
  isDeviceEventPeerProjectionCursorV1,
  isDeviceEventPeerProjectionEventV1,
  isDeviceEventPeerProjectionPageV1,
  isDeviceEventPeerProjectionRequestV1,
  isDeviceEventPeerProjectionSnapshotV1,
} from "../src/device-event-peer.ts";

const request = {
  schemaVersion: "1.0" as const,
  projectionId: "projection-1",
  targetPeerId: "mobile-1",
  sourceOwnerKind: "daemon" as const,
  sourceOwnerId: "daemon-1",
  streamId: "stream-1",
  generation: 1,
  afterSequence: 0,
  limit: 20,
  requestNonce: "nonce-1",
  requestedAt: "2026-11-30T12:00:00.000Z",
};

const event = {
  schemaVersion: "1.0" as const,
  eventId: "event-1",
  streamId: "stream-1",
  sourceOwnerKind: "daemon" as const,
  sourceOwnerId: "daemon-1",
  generation: 1,
  sequence: 1,
  subjectKind: "device" as const,
  subjectId: "device-1",
  kind: "telemetry" as const,
  occurredAt: "2026-11-30T12:00:00.000Z",
  receivedAt: "2026-11-30T12:00:01.000Z",
  provenance: ["mqtt-adapter"],
  redacted: false,
  payload: { value: 21.5 },
};

const page = {
  schemaVersion: "1.0" as const,
  projectionId: request.projectionId,
  targetPeerId: request.targetPeerId,
  sourceOwnerKind: request.sourceOwnerKind,
  sourceOwnerId: request.sourceOwnerId,
  streamId: request.streamId,
  generation: request.generation,
  afterSequence: 0,
  nextSequence: 1,
  hasMore: false,
  events: [event],
};

test("peer projection contracts accept a bound request, event, page and snapshot", () => {
  assert.equal(isDeviceEventPeerProjectionRequestV1(request), true);
  assert.equal(isDeviceEventPeerProjectionEventV1(event), true);
  assert.equal(isDeviceEventPeerProjectionPageV1(page), true);
  const snapshot = {
    schemaVersion: "1.0" as const,
    snapshotId: "snapshot-1",
    streamId: request.streamId,
    generation: 2,
    lastSequence: 4,
    generatedAt: "2026-11-30T12:01:00.000Z",
    redacted: true as const,
  };
  assert.equal(isDeviceEventPeerProjectionSnapshotV1(snapshot), true);
  assert.equal(isDeviceEventPeerProjectionPageV1({ ...page, snapshot }), true);
  assert.equal(isDeviceEventPeerProjectionCursorV1({
    schemaVersion: "1.0",
    projectionId: request.projectionId,
    targetPeerId: request.targetPeerId,
    sourceOwnerKind: request.sourceOwnerKind,
    sourceOwnerId: request.sourceOwnerId,
    streamId: request.streamId,
    generation: request.generation,
    lastSentSequence: page.nextSequence,
    revision: 1,
    lastRequestNonce: request.requestNonce,
    lastPage: page,
  }), true);
});

test("only redacted protocol capture metadata can cross the event peer boundary", () => {
  const capture = { ...event, kind: "protocol_capture", redacted: true, payload: { redacted: true }, provenance: ["redacted"] };
  assert.equal(isDeviceEventPeerProjectionPageV1({ ...page, events: [capture] }), true);
  assert.equal(isDeviceEventPeerProjectionEventV1({ ...capture, redacted: false }), false);
  assert.equal(isDeviceEventPeerProjectionEventV1({ ...capture, payload: { redacted: true, frames: [] } }), false);
  assert.equal(isDeviceEventPeerProjectionEventV1({ ...capture, provenance: ["local-path"] }), false);
});

test("peer projection contracts reject unknown fields and invalid cursor bounds", () => {
  assert.equal(isDeviceEventPeerProjectionRequestV1({ ...request, limit: 513 }), false);
  assert.equal(isDeviceEventPeerProjectionRequestV1({ ...request, unexpected: true }), false);
  assert.equal(isDeviceEventPeerProjectionPageV1({ ...page, nextSequence: -1 }), false);
  assert.equal(isDeviceEventPeerProjectionEventV1({ ...event, sequence: 0 }), false);
  assert.equal(isDeviceEventPeerProjectionSnapshotV1({
    schemaVersion: "1.0", snapshotId: "snapshot-1", streamId: "stream-1", generation: 1,
    lastSequence: 0, generatedAt: "invalid", redacted: true,
  }), false);
});
