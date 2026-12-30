import { createHash } from "node:crypto";

import {
  isDeviceEventEnvelopeV1,
  type DeviceEventEnvelopeV1,
  type DeviceEventKindV1,
  type EdgeBridgeBindingV1,
  type EdgeRuntimeIdentityV1,
  type EdgeRuntimeOperationRequestV1,
  type EdgeRuntimeOperationResultV1,
  type EdgeRuntimeProcessIdentityV1,
  type EdgeRuntimeCaptureV1,
  type JsonValue,
} from "@ling-stack/contracts";
import type { DeviceEventAppendResult } from "./device-events.js";
import type { EdgeTargetDiscoveryProjectionV1 } from "./edge-runtime-discovery.js";
import { deviceGraphFingerprint } from "./device-graph-fingerprint.js";
import {
  syncDeviceEventPeerDelivery,
  type DeviceEventPeerDeliveryRuntime,
  type DeviceEventPeerDeliverySyncResultV1,
  type DeviceEventPeerPageSinkV1,
} from "./device-event-peer-queue.js";

export type EdgeRuntimeEventPeerSyncResultV1 = DeviceEventPeerDeliverySyncResultV1;

/**
 * The Edge process writes its owner stream through this narrow structural
 * contract.  Both the in-memory and SQLite event stream facades satisfy it;
 * native Edge code does not need to know which storage backs the stream.
 */
export interface EdgeRuntimeEventStreamV1 {
  readonly generation: number;
  readonly lastSequence: number;
  append(event: DeviceEventEnvelopeV1): DeviceEventAppendResult;
}

export function edgeRuntimeEventStreamId(runtimeId: string): string {
  const id = `edge:${runtimeId}`;
  return id.length <= 128 ? id : `edge-sha256:${createHash("sha256").update(runtimeId).digest("hex")}`;
}

/** Bind the local observation to the enrolled host and bridge without copying the channel or input into the event. */
export function edgeObservationDigest(
  identity: EdgeRuntimeIdentityV1, binding: EdgeBridgeBindingV1, idempotencyKey: string,
  payload: EdgeRuntimeOperationRequestV1["payload"],
): string {
  const { runtimeId, runtimeEpoch, ownerScope, publicKeyFingerprint } = identity;
  return deviceGraphFingerprint({ runtimeId, runtimeEpoch, ownerScope, publicKeyFingerprint, binding, idempotencyKey, payload });
}

/** Identify the original dispatch context without publishing channel references or request data. */
export function edgeReceiptOriginDigest(
  identity: EdgeRuntimeIdentityV1, binding: EdgeBridgeBindingV1, processInstanceId: string, fingerprint: string,
): string {
  return deviceGraphFingerprint({ identity, binding, processInstanceId, fingerprint });
}

export class EdgeRuntimeEventJournalError extends Error {
  constructor(readonly code: "invalid_event" | "sequence_gap", message: string) {
    super(message);
    this.name = "EdgeRuntimeEventJournalError";
  }
}

/**
 * Converts process health and operation receipts into the shared D17 envelope
 * and appends them to the Edge-owned durable stream.  Payloads contain only
 * status and redacted receipt facts; endpoint references and bridge-specific
 * credentials never cross this boundary.
 */
export class EdgeRuntimeEventJournal {
  readonly #stream: EdgeRuntimeEventStreamV1;
  readonly #runtimeId: string;
  readonly #streamId: string;
  readonly #now: () => string;
  readonly #pending: DeviceEventEnvelopeV1[] = [];

  constructor(options: {
    readonly stream: EdgeRuntimeEventStreamV1;
    readonly runtimeId: string;
    readonly streamId?: string;
    readonly now?: () => string;
  }) {
    if (!options.runtimeId.trim()) throw new EdgeRuntimeEventJournalError("invalid_event", "edge runtime event owner is required");
    const streamId = options.streamId ?? edgeRuntimeEventStreamId(options.runtimeId);
    if (!streamId.trim() || streamId.length > 128) throw new EdgeRuntimeEventJournalError("invalid_event", "edge event stream id is invalid");
    if (!Number.isSafeInteger(options.stream.generation) || options.stream.generation < 1) {
      throw new EdgeRuntimeEventJournalError("invalid_event", "edge event stream generation is invalid");
    }
    if (!Number.isSafeInteger(options.stream.lastSequence) || options.stream.lastSequence < 0) {
      throw new EdgeRuntimeEventJournalError("invalid_event", "edge event stream sequence is invalid");
    }
    this.#stream = options.stream;
    this.#runtimeId = options.runtimeId;
    this.#streamId = streamId;
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  get streamId(): string { return this.#streamId; }
  get runtimeId(): string { return this.#runtimeId; }
  get generation(): number { return this.#stream.generation; }

  /**
   * Flush local Edge events and synchronize one redacted page through a
   * durable peer delivery runtime. The delivery scope is checked here so an
   * Edge journal cannot accidentally publish another runtime's stream.
   */
  async syncPeer(
    delivery: DeviceEventPeerDeliveryRuntime,
    sink: DeviceEventPeerPageSinkV1,
    limit = 100,
  ): Promise<DeviceEventPeerDeliverySyncResultV1> {
    this.flush();
    const state = delivery.state;
    if (state.sourceOwnerKind !== "edge" || state.sourceOwnerId !== this.#runtimeId || state.streamId !== this.#streamId) {
      throw new EdgeRuntimeEventJournalError("invalid_event", "edge event peer delivery is bound to another runtime stream");
    }
    return syncDeviceEventPeerDelivery(delivery, sink, limit);
  }

  appendProcess(identity: EdgeRuntimeProcessIdentityV1): DeviceEventAppendResult {
    if (identity.runtimeId !== this.#runtimeId) {
      throw new EdgeRuntimeEventJournalError("invalid_event", "edge process belongs to another runtime");
    }
    const event = this.buildEvent({
      kind: "health",
      subjectKind: "runtime",
      subjectId: this.#runtimeId,
      payload: {
        source: "edge_runtime_process",
        processInstanceId: identity.processInstanceId,
        runtimeEpoch: identity.runtimeEpoch,
        status: identity.status,
        heartbeatAt: identity.heartbeatAt,
        journalHead: identity.journalHead,
      } as unknown as JsonValue,
    });
    return this.append(event);
  }

  appendOperation(
    request: EdgeRuntimeOperationRequestV1,
    result: EdgeRuntimeOperationResultV1,
    observationDigest?: string,
    discovery?: EdgeTargetDiscoveryProjectionV1,
    origin?: { readonly processInstanceId: string; readonly originDigest: string },
  ): DeviceEventAppendResult {
    if (request.runtimeId !== this.#runtimeId || result.runtimeId !== this.#runtimeId) {
      throw new EdgeRuntimeEventJournalError("invalid_event", "edge operation belongs to another runtime");
    }
    const event = this.buildEvent({
      kind: "action_receipt",
      subjectKind: "runtime",
      subjectId: this.#runtimeId,
      attemptId: request.operationId,
      redactionClass: "sensitive",
      payload: {
        source: "edge_runtime_operation",
        operationId: request.operationId,
        bindingId: request.bindingId,
        deviceId: request.deviceId,
        connectionRevision: request.connectionRevision,
        operationKind: request.kind,
        ...(origin === undefined ? {} : { processInstanceId: origin.processInstanceId, originDigest: origin.originDigest }),
        ...(observationDigest === undefined ? {} : { observationDigest }),
        ...(discovery === undefined ? {} : { discovery }),
        status: result.status,
        runtimeEpoch: result.runtimeEpoch,
        leaseId: result.leaseId,
        journalHead: result.journalHead,
        ...(result.errorCode === undefined ? {} : { errorCode: result.errorCode }),
        ...(result.redactedDetails === undefined ? {} : { redactedDetails: result.redactedDetails }),
      },
    });
    return this.append(event);
  }

  appendCapture(
    request: EdgeRuntimeOperationRequestV1,
    capture: EdgeRuntimeCaptureV1,
    journalHead: number,
  ): DeviceEventAppendResult {
    if (request.runtimeId !== this.#runtimeId || capture.runtimeId !== this.#runtimeId
      || request.operationId !== capture.operationId || request.bindingId !== capture.bindingId) {
      throw new EdgeRuntimeEventJournalError("invalid_event", "edge capture belongs to another runtime operation");
    }
    const event = this.buildEvent({
      kind: "protocol_capture",
      subjectKind: "runtime",
      subjectId: this.#runtimeId,
      attemptId: request.operationId,
      redactionClass: "sensitive",
      payload: {
        source: "edge_runtime_capture",
        captureId: capture.captureId,
        operationId: request.operationId,
        bindingId: capture.bindingId,
        deviceId: capture.deviceId,
        connectionRevision: capture.connectionRevision,
        protocol: capture.protocol,
        frameCount: capture.frames.length,
        ...(capture.loss === undefined ? {} : { loss: capture.loss }),
        runtimeEpoch: capture.runtimeEpoch,
        leaseId: capture.leaseId,
        journalHead,
      } as unknown as JsonValue,
    });
    return this.append(event);
  }

  private buildEvent(input: {
    readonly kind: DeviceEventKindV1;
    readonly subjectKind: DeviceEventEnvelopeV1["subjectKind"];
    readonly subjectId: string;
    readonly attemptId?: string;
    readonly redactionClass?: DeviceEventEnvelopeV1["redactionClass"];
    readonly payload: DeviceEventEnvelopeV1["payload"];
  }): DeviceEventEnvelopeV1 {
    const occurredAt = this.#now();
    const previous = this.#pending.at(-1);
    const sequence = (previous?.sequence ?? this.#stream.lastSequence) + 1;
    const key = `${this.#streamId}:${sequence}`;
    const event: DeviceEventEnvelopeV1 = {
      schemaVersion: "1.0",
      eventId: key.length <= 128 ? key : createHash("sha256").update(key).digest("hex"),
      streamId: this.#streamId,
      ownerKind: "edge",
      ownerId: this.#runtimeId,
      generation: this.#stream.generation,
      sequence,
      subjectKind: input.subjectKind,
      subjectId: input.subjectId,
      kind: input.kind,
      occurredAt,
      receivedAt: occurredAt,
      provenance: ["edge-runtime", this.#runtimeId.length <= 248 ? `runtime:${this.#runtimeId}` : this.#streamId],
      redactionClass: input.redactionClass ?? "public",
      ...(input.attemptId === undefined ? {} : { attemptId: input.attemptId }),
      payload: input.payload,
    };
    if (!isDeviceEventEnvelopeV1(event)) {
      throw new EdgeRuntimeEventJournalError("invalid_event", "edge runtime event does not satisfy the D17 envelope");
    }
    return event;
  }

  private append(event: DeviceEventEnvelopeV1): DeviceEventAppendResult {
    this.#pending.push(event);
    return this.flush()!;
  }

  /** Retries the original envelopes after a failed or unacknowledged append. */
  flush(): DeviceEventAppendResult | undefined {
    let lastResult: DeviceEventAppendResult | undefined;
    while (this.#pending.length > 0) {
      const event = this.#pending[0]!;
      const result = this.#stream.append(event);
      if (result.status === "gap") {
        throw new EdgeRuntimeEventJournalError("sequence_gap", `edge event stream expected sequence ${result.expectedSequence}`);
      }
      if (result.status === "duplicate" && JSON.stringify(result.event) !== JSON.stringify(event)) {
        throw new EdgeRuntimeEventJournalError("invalid_event", "edge event sequence contains another envelope");
      }
      this.#pending.shift();
      lastResult = result;
    }
    return lastResult;
  }
}
