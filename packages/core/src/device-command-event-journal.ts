import { createHash } from "node:crypto";
import {
  isDeviceActionResultV1,
  isDeviceEventEnvelopeV1,
  isDeviceVerificationResultV1,
  type DeviceActionResultV1,
  type DeviceEventEnvelopeV1,
  type DeviceEventKindV1,
  type DeviceEventOwnerKindV1,
  type DeviceVerificationResultV1,
  type DeviceTaskAttemptV1,
} from "@ling-stack/contracts";
import type { DeviceEventAppendResult } from "./device-events.js";

/**
 * The owner runtime records command receipts and verification in the same
 * ordered stream that carries state and health events. Native adapters only
 * provide typed results; they do not construct peer-facing event envelopes.
 */
export interface DeviceCommandEventStreamV1 {
  readonly generation: number;
  readonly lastSequence: number;
  append(event: DeviceEventEnvelopeV1): DeviceEventAppendResult;
}

export interface DeviceCommandEventJournalOptionsV1 {
  readonly stream: DeviceCommandEventStreamV1;
  readonly streamId: string;
  readonly ownerKind: DeviceEventOwnerKindV1;
  readonly ownerId: string;
  readonly now?: () => string;
  readonly provenance?: readonly string[];
}

export interface DeviceCommandEventInputV1 {
  readonly attemptId: string;
  readonly targetDeviceId: string;
  readonly action: DeviceActionResultV1;
}

export interface DeviceCommandVerificationEventInputV1 {
  readonly attemptId: string;
  readonly targetDeviceId: string;
  readonly action: DeviceActionResultV1;
  readonly verification: DeviceVerificationResultV1;
}

export class DeviceCommandEventJournalError extends Error {
  constructor(
    readonly code: "invalid_input" | "action_mismatch" | "sequence_gap",
    message: string,
  ) {
    super(message);
    this.name = "DeviceCommandEventJournalError";
  }
}

export function deviceCommandEventStreamId(ownerKind: DeviceEventOwnerKindV1, ownerId: string): string {
  const key = `${ownerKind}:${ownerId}`;
  return key.length <= 128 && key.trim() === key ? key : `${ownerKind}-sha256:${createHash("sha256").update(ownerId).digest("hex")}`;
}

export class DeviceCommandEventJournal {
  readonly #stream: DeviceCommandEventStreamV1;
  readonly #streamId: string;
  readonly #ownerKind: DeviceEventOwnerKindV1;
  readonly #ownerId: string;
  readonly #now: () => string;
  readonly #provenance: readonly string[];

  constructor(options: DeviceCommandEventJournalOptionsV1) {
    if (!isBoundedText(options.streamId, 128) || !isDeviceId(options.ownerId)) {
      throw new DeviceCommandEventJournalError("invalid_input", "command event stream identity is invalid");
    }
    if (!Number.isSafeInteger(options.stream.generation) || options.stream.generation < 1
      || !Number.isSafeInteger(options.stream.lastSequence) || options.stream.lastSequence < 0) {
      throw new DeviceCommandEventJournalError("invalid_input", "command event stream cursor is invalid");
    }
    if (options.provenance !== undefined
      && (!Array.isArray(options.provenance) || options.provenance.length > 32 || !options.provenance.every(item => isBoundedText(item, 256)))) {
      throw new DeviceCommandEventJournalError("invalid_input", "command event provenance is invalid");
    }
    this.#stream = options.stream;
    this.#streamId = options.streamId;
    this.#ownerKind = options.ownerKind;
    this.#ownerId = options.ownerId;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#provenance = [...(options.provenance ?? [])];
  }

  appendAttempt(attempt: DeviceTaskAttemptV1): void {
    if (attempt.ownerKind !== this.#ownerKind || attempt.ownerId !== this.#ownerId || attempt.receipt?.actionId !== attempt.actionId) {
      throw new DeviceCommandEventJournalError("action_mismatch", "attempt does not belong to the command event owner and action");
    }
    const input = { attemptId: attempt.attemptId, targetDeviceId: attempt.targetDeviceId, action: attempt.receipt };
    this.appendActionReceipt(input);
    if (attempt.verification) this.appendVerification({ ...input, verification: attempt.verification });
  }

  appendActionReceipt(input: DeviceCommandEventInputV1): DeviceEventAppendResult {
    this.assertActionInput(input);
    return this.append(this.buildEvent({
      kind: "action_receipt",
      attemptId: input.attemptId,
      subjectId: input.attemptId,
      occurredAt: input.action.finishedAt ?? input.action.startedAt,
      payload: {
        source: "device_command",
        actionId: input.action.actionId,
        targetDeviceId: input.targetDeviceId,
        status: input.action.status,
        startedAt: input.action.startedAt,
        ...(input.action.finishedAt === undefined ? {} : { finishedAt: input.action.finishedAt }),
        observationIds: [...input.action.observationIds],
        ...(input.action.errorCode === undefined ? {} : { errorCode: input.action.errorCode }),
        ...(input.action.redactedDetails === undefined ? {} : { redactedDetails: input.action.redactedDetails }),
      },
    }));
  }

  appendVerification(input: DeviceCommandVerificationEventInputV1): DeviceEventAppendResult {
    this.assertActionInput(input);
    if (!isDeviceVerificationResultV1(input.verification) || input.verification.actionId !== input.action.actionId) {
      throw new DeviceCommandEventJournalError("action_mismatch", "verification belongs to another action");
    }
    return this.append(this.buildEvent({
      kind: "verification",
      attemptId: input.attemptId,
      subjectId: input.attemptId,
      occurredAt: input.verification.checkedAt,
      payload: {
        source: "device_command",
        actionId: input.verification.actionId,
        targetDeviceId: input.targetDeviceId,
        status: input.verification.status,
        checkedAt: input.verification.checkedAt,
        observationIds: [...input.verification.observationIds],
        ...(input.verification.reason === undefined ? {} : { reason: input.verification.reason }),
      },
    }));
  }

  private assertActionInput(input: DeviceCommandEventInputV1): void {
    if (!isDeviceId(input.attemptId) || !isDeviceId(input.targetDeviceId)
      || !isDeviceActionResultV1(input.action)) {
      throw new DeviceCommandEventJournalError("invalid_input", "command event action input is invalid");
    }
  }

  private buildEvent(input: {
    readonly kind: Extract<DeviceEventKindV1, "action_receipt" | "verification">;
    readonly attemptId: string;
    readonly subjectId: string;
    readonly occurredAt: string;
    readonly payload: DeviceEventEnvelopeV1["payload"];
  }): DeviceEventEnvelopeV1 {
    const receivedAt = this.#now();
    if (!isTimestamp(input.occurredAt) || !isTimestamp(receivedAt)) {
      throw new DeviceCommandEventJournalError("invalid_input", "command event timestamps are invalid");
    }
    const sequence = this.#stream.lastSequence + 1;
    const generation = this.#stream.generation;
    const key = `${this.#streamId}:${sequence}`;
    const eventId = generation === 1 && key.length <= 128 ? key
      : createHash("sha256").update(JSON.stringify([this.#streamId, generation, sequence])).digest("hex");
    const event: DeviceEventEnvelopeV1 = {
      schemaVersion: "1.0",
      eventId,
      streamId: this.#streamId,
      ownerKind: this.#ownerKind,
      ownerId: this.#ownerId,
      generation,
      sequence,
      subjectKind: "attempt",
      subjectId: input.subjectId,
      kind: input.kind,
      occurredAt: input.occurredAt,
      receivedAt,
      provenance: ["device-command", this.#ownerId.length <= 250 ? `owner:${this.#ownerId}` : this.#streamId, ...this.#provenance],
      redactionClass: "sensitive",
      ...(input.attemptId.length <= 128 && { attemptId: input.attemptId }),
      payload: input.payload,
    };
    if (!isDeviceEventEnvelopeV1(event)) {
      throw new DeviceCommandEventJournalError("invalid_input", "command event does not satisfy the D17 envelope");
    }
    return event;
  }

  private append(event: DeviceEventEnvelopeV1): DeviceEventAppendResult {
    const result = this.#stream.append(event);
    if (result.status === "gap") {
      throw new DeviceCommandEventJournalError("sequence_gap", `command event stream expected sequence ${result.expectedSequence}`);
    }
    return result;
  }
}

function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512;
}

function isBoundedText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
