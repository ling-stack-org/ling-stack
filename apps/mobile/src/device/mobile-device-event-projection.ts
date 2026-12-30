import { remoteMobileDeviceEventStreamId } from "@ling-stack/remote-protocol";
import { mobileDeviceDigest } from "./mobile-device-digest.ts";
import {
  isDeviceEventEnvelopeV1,
  isDeviceEventSnapshotV1,
  isMobileDeviceExecutionRecordV1,
  isMobileDeviceJournalEventV1,
  type DeviceEventEnvelopeV1,
  type DeviceEventKindV1,
  type DeviceEventSnapshotV1,
  type MobileDeviceExecutionRecordV1,
  type MobileDeviceJournalEventV1,
} from "@ling-stack/contracts";

/**
 * Durable event sinks must treat eventId as an idempotency key.  A Mobile
 * journal can be replayed after a process restart, so a duplicate append is a
 * normal recovery result rather than a second publication.
 */
export interface MobileDeviceEventSink {
  append(event: DeviceEventEnvelopeV1, signal?: AbortSignal): Promise<"appended" | "duplicate"> | "appended" | "duplicate";
}

export const mobileDeviceEventStreamId = remoteMobileDeviceEventStreamId;

export interface MobileDeviceJournalEventProjectionInputV1 {
  readonly record: MobileDeviceExecutionRecordV1;
  readonly journalEvent: MobileDeviceJournalEventV1;
  readonly streamId: string;
  readonly generation: number;
  readonly receivedAt: string;
  readonly ownerId: string;
  readonly targetDeviceId: string;
}

export type MobileDeviceEventProjectionErrorCodeV1 =
  | "invalid_input"
  | "owner_mismatch"
  | "target_mismatch"
  | "sequence_mismatch"
  | "generation_mismatch"
  | "time_mismatch"
  | "invalid_event";

export class MobileDeviceEventProjectionError extends Error {
  readonly code: MobileDeviceEventProjectionErrorCodeV1;

  constructor(code: MobileDeviceEventProjectionErrorCodeV1, message: string) {
    super(message);
    this.code = code;
    this.name = "MobileDeviceEventProjectionError";
  }
}

/**
 * Projects one persisted Mobile journal row into the shared D17 event envelope.
 *
 * The adapter intentionally publishes only the redacted task/connection facts
 * present in the journal. Endpoint references and protocol profile details stay
 * in the Mobile task record and are never copied into a peer event payload.
 */
export function projectMobileDeviceJournalEventV1(
  input: MobileDeviceJournalEventProjectionInputV1,
): DeviceEventEnvelopeV1 {
  if (!isMobileDeviceExecutionRecordV1(input.record)) {
    throw new MobileDeviceEventProjectionError("invalid_input", "mobile execution record is invalid");
  }
  if (!isMobileDeviceJournalEventV1(input.journalEvent)) {
    throw new MobileDeviceEventProjectionError("invalid_input", "mobile journal event is invalid");
  }
  if (input.ownerId !== input.record.ownerId) {
    throw new MobileDeviceEventProjectionError("owner_mismatch", "mobile journal owner does not match the projection owner");
  }
  if (input.targetDeviceId !== input.record.targetDeviceId) {
    throw new MobileDeviceEventProjectionError("target_mismatch", "mobile journal target does not match the projection target");
  }
  if (!isBoundedText(input.streamId, 128) || !isBoundedText(input.ownerId) || !isBoundedText(input.targetDeviceId)) {
    throw new MobileDeviceEventProjectionError("invalid_input", "mobile event projection identity is invalid");
  }
  if (!Number.isSafeInteger(input.generation) || input.generation < 1) {
    throw new MobileDeviceEventProjectionError("invalid_input", "mobile event generation is invalid");
  }
  if (!isTimestamp(input.receivedAt)) {
    throw new MobileDeviceEventProjectionError("invalid_input", "mobile event receivedAt is invalid");
  }
  const persisted = input.record.journal[input.journalEvent.sequence - 1];
  if (!persisted || JSON.stringify(persisted) !== JSON.stringify(input.journalEvent)) {
    throw new MobileDeviceEventProjectionError("sequence_mismatch", "mobile journal event is not the persisted row for its sequence");
  }
  if (Date.parse(input.journalEvent.at) > Date.parse(input.receivedAt)) {
    throw new MobileDeviceEventProjectionError("time_mismatch", "mobile event occurred after it was received");
  }

  return projectRow(input);
}

function projectRow(input: MobileDeviceJournalEventProjectionInputV1): DeviceEventEnvelopeV1 {
  const row = input.journalEvent;
  if (row.connectionState.connectionRevision !== input.record.binding.connectionRevision) {
    throw new MobileDeviceEventProjectionError("target_mismatch", "mobile journal connection revision changed");
  }
  const attemptId = row.attemptId && !/^[a-zA-Z0-9._:-]{1,128}$/u.test(row.attemptId)
    ? "attempt-sha256:" + mobileDeviceDigest(row.attemptId) : row.attemptId;
  const mapping = mapJournalKind(row, attemptId, input.record);
  const payload = {
    source: "mobile_journal",
    journalKind: input.journalEvent.kind,
    taskStatus: input.journalEvent.taskStatus,
    connection: {
      state: input.journalEvent.connectionState.state,
      connectionRevision: input.journalEvent.connectionState.connectionRevision,
      ...(input.journalEvent.connectionState.errorCode === undefined
        ? {}
        : { errorCode: input.journalEvent.connectionState.errorCode }),
    },
    // Native disconnect reasons and observation labels may include endpoint or device text.
    ...(row.detail && ["completed", "accepted", "rejected", "verified", "failed", "unknown"].includes(row.detail)
      ? { detail: row.detail } : {}),
    ...(row.observationIds === undefined ? {} : { observationIds: row.observationIds.map(id =>
      /^(?:observation-\d+|mobile-modbus-observation:[0-9a-f]{1,4}:[0-9a-f]{8})$/u.test(id)
        ? id : "observation-sha256:" + mobileDeviceDigest(id)) }),
  } satisfies DeviceEventEnvelopeV1["payload"];
  const key = `${input.streamId}:${input.journalEvent.sequence}`;
  const eventId = key.length <= 128 && input.generation === 1 ? key
    : `mobile-event:${mobileDeviceDigest([input.streamId, input.generation, input.journalEvent.sequence])}`;
  const event: DeviceEventEnvelopeV1 = {
    schemaVersion: "1.0",
    eventId,
    streamId: input.streamId,
    ownerKind: "mobile",
    ownerId: input.record.ownerId,
    generation: input.generation,
    sequence: input.journalEvent.sequence,
    subjectKind: mapping.subjectKind,
    subjectId: mapping.subjectId,
    kind: mapping.kind,
    occurredAt: input.journalEvent.at,
    receivedAt: input.receivedAt,
    provenance: [
      "mobile-journal",
      input.record.ownerId.length <= 250 ? `owner:${input.record.ownerId}` : `owner-sha256:${mobileDeviceDigest(input.record.ownerId)}`,
      input.record.targetDeviceId.length <= 249 ? `target:${input.record.targetDeviceId}` : `target-sha256:${mobileDeviceDigest(input.record.targetDeviceId)}`,
      `transport:${input.record.binding.transport}`,
      `protocol:${input.record.binding.protocol}`,
    ],
    redactionClass: mapping.redactionClass,
    ...(attemptId === undefined ? {} : { attemptId }),
    payload,
  };
  if (!isDeviceEventEnvelopeV1(event)) {
    throw new MobileDeviceEventProjectionError("invalid_event", "projected Mobile event does not satisfy the D17 envelope");
  }
  return event;
}

function mapJournalKind(
  row: MobileDeviceJournalEventV1,
  attemptId: string | undefined,
  record: MobileDeviceExecutionRecordV1,
): {
  readonly kind: DeviceEventKindV1;
  readonly subjectKind: DeviceEventEnvelopeV1["subjectKind"];
  readonly subjectId: string;
  readonly redactionClass: DeviceEventEnvelopeV1["redactionClass"];
} {
  switch (row.kind) {
    case "permission_changed":
    case "target_authorization_changed":
      if ((row.kind === "permission_changed" && row.connectionState.errorCode === "permission_denied" && row.detail !== "OS permission granted")
        || (row.kind === "target_authorization_changed" && row.connectionState.errorCode === "authentication_required" && row.detail !== "target authorization granted")) {
        return { kind: "revocation", subjectKind: "task", subjectId: record.taskId, redactionClass: "sensitive" };
      }
      return { kind: "approval", subjectKind: "task", subjectId: record.taskId, redactionClass: "sensitive" };
    case "action_approved":
      return { kind: "approval", subjectKind: "task", subjectId: record.taskId, redactionClass: "sensitive" };
    case "connection_changed":
      return { kind: "device_state", subjectKind: "device", subjectId: record.targetDeviceId, redactionClass: "public" };
    case "action_receipt":
      return { kind: "action_receipt", subjectKind: "attempt", subjectId: attemptId ?? record.taskId, redactionClass: "sensitive" };
    case "verification":
    case "reconciliation":
      return { kind: "verification", subjectKind: "attempt", subjectId: attemptId ?? record.taskId, redactionClass: "sensitive" };
    case "task_created":
    case "dispatch_intent":
    case "app_suspended":
    case "app_resumed":
      return {
        kind: "task_transition",
        subjectKind: attemptId ? "attempt" : "task",
        subjectId: attemptId ?? record.taskId,
        redactionClass: "public",
      };
  }
}

function isBoundedText(value: unknown, max = 512): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/** A local reader advances only after its sink has applied the exact journal event. */
export interface MobileDeviceEventSubscription {
  readonly targetDeviceId: string;
  readonly connectionRevision: string;
  readonly signal: AbortSignal;
  readonly sink: MobileDeviceEventSink;
  readonly after?: DeviceEventEnvelopeV1 | DeviceEventSnapshotV1;
  isAuthorized(): boolean;
}

export interface MobileDeviceEventSource {
  readonly ownerId: string;
  readonly eventStreamId: (record: MobileDeviceExecutionRecordV1) => string;
  readonly eventGeneration: (record: MobileDeviceExecutionRecordV1) => number;
}

/** Receipt sharing and event replay must refer to the same persisted owner revision. */
export function mobileDeviceJournalHead(record: MobileDeviceExecutionRecordV1): number {
  const head = record.journal.at(-1);
  if (!head) return 0;
  if (head.sequence !== record.journal.length) {
    throw new MobileDeviceEventProjectionError("sequence_mismatch", "mobile task head is not the last persisted sequence");
  }
  if (head.connectionState.connectionRevision !== record.binding.connectionRevision) {
    throw new MobileDeviceEventProjectionError("target_mismatch", "mobile task head belongs to another connection");
  }
  return head.sequence;
}

/** All state and checkpoints can be reconstructed from the phone's ordered journal. */
export function mobileDeviceJournalView(source: MobileDeviceEventSource, record: MobileDeviceExecutionRecordV1) {
  const streamId = source.eventStreamId(record);
  const generation = source.eventGeneration(record);
  if (!isMobileDeviceExecutionRecordV1(record) || !isBoundedText(streamId, 128)
    || !isBoundedText(record.ownerId) || !isBoundedText(record.targetDeviceId)
    || !Number.isSafeInteger(generation) || generation < 1 || !record.journal.length) {
    throw new MobileDeviceEventProjectionError("invalid_input", "invalid mobile event stream");
  }
  if (record.ownerId !== source.ownerId) {
    throw new MobileDeviceEventProjectionError("owner_mismatch", "mobile journal belongs to another owner");
  }
  const eventAt = (sequence: number): DeviceEventEnvelopeV1 => {
    const journalEvent = record.journal[sequence - 1];
    if (!journalEvent) throw new MobileDeviceEventProjectionError("sequence_mismatch", "mobile event sequence is outside the journal");
    return projectRow({
      record, journalEvent, streamId, generation, receivedAt: journalEvent.at,
      ownerId: source.ownerId, targetDeviceId: record.targetDeviceId,
    });
  };
  const lastSequence = mobileDeviceJournalHead(record);
  const snapshot = (sequence = lastSequence): DeviceEventSnapshotV1 => {
    const event = eventAt(sequence);
    const id = mobileDeviceDigest([record.ownerId, record.taskId, record.targetDeviceId, event]);
    return {
      schemaVersion: "1.0", snapshotId: "mobile-snapshot:" + id, streamId, generation,
      lastSequence: sequence, generatedAt: event.occurredAt, state: event.payload,
    };
  };
  const resume = (after: DeviceEventEnvelopeV1 | DeviceEventSnapshotV1): number => {
    if (after.generation !== generation || after.streamId !== streamId) {
      throw new MobileDeviceEventProjectionError("generation_mismatch", "mobile event stream changed; load its current snapshot");
    }
    const isEvent = isDeviceEventEnvelopeV1(after);
    if (!isEvent && !isDeviceEventSnapshotV1(after)) {
      throw new MobileDeviceEventProjectionError("invalid_input", "invalid mobile event acknowledgement");
    }
    if (isEvent && after.ownerId !== source.ownerId) {
      throw new MobileDeviceEventProjectionError("owner_mismatch", "mobile event acknowledgement belongs to another owner");
    }
    const expected = isEvent ? eventAt(after.sequence) : snapshot(after.lastSequence);
    if (mobileDeviceDigest(after) !== mobileDeviceDigest(expected)) {
      throw new MobileDeviceEventProjectionError("sequence_mismatch", "acknowledgement does not match the persisted mobile event");
    }
    return isEvent ? after.sequence : after.lastSequence;
  };
  return { streamId, generation, lastSequence, eventAt, snapshot, resume };
}
