import { createHash, randomUUID } from "node:crypto";

import {
  type EdgeBridgeBindingV1,
  isEdgeRuntimeOperationRequestV1,
  isEdgeRuntimeOperationResultV1,
  isEdgeRuntimeProcessIdentityV1,
  type EdgeRuntimeOperationKindV1,
  type EdgeRuntimeOperationRequestV1,
  type EdgeRuntimeOperationResultV1,
  type EdgeRuntimeProcessIdentityV1,
  type EdgeRuntimeCaptureRequestV1,
  type EdgeRuntimeCaptureV1,
  isEdgeRuntimeCaptureRequestV1,
  createEdgeRuntimeCaptureV1,
} from "@ling-stack/contracts";

import {
  EdgeRuntimeError,
  EdgeRuntimeManager,
  type EdgeRuntimeOperationIntentV1,
  type EdgeRuntimeDispatchLeaseV1,
} from "./edge-runtime.js";
import {
  edgeObservationDigest,
  edgeReceiptOriginDigest,
  EdgeRuntimeEventJournal,
  type EdgeRuntimeEventPeerSyncResultV1,
  type EdgeRuntimeEventStreamV1,
} from "./edge-runtime-event-journal.js";
import type { DeviceEventPeerDeliveryRuntime, DeviceEventPeerPageSinkV1 } from "./device-event-peer-queue.js";
import { evaluateEdgeDiscovery, type EdgeTargetDiscoveryProjectionV1 } from "./edge-runtime-discovery.js";

export type EdgeRuntimeBridgeExecutionV1 = Pick<
  EdgeRuntimeOperationResultV1,
  "status" | "result" | "errorCode" | "redactedDetails"
>;

/** The native bridge owns the actual socket, serial, USB or GPIO operation. */
export interface EdgeRuntimeBridgeExecutorV1 {
  execute(input: EdgeRuntimeOperationRequestV1, signal?: AbortSignal): Promise<EdgeRuntimeBridgeExecutionV1>;
  capture?(input: EdgeRuntimeOperationRequestV1, signal?: AbortSignal): Promise<EdgeRuntimeBridgeCaptureExecutionV1>;
  cancel?(input: EdgeRuntimeOperationRequestV1, signal?: AbortSignal): Promise<EdgeRuntimeBridgeExecutionV1>;
  /**
   * Re-open a failed process or native transport after an uncertain receipt.
   * Implementations must reject while an operation is still in flight.
   */
  reconnect?(): void;
}

export interface EdgeRuntimeBridgeCaptureExecutionV1 extends EdgeRuntimeBridgeExecutionV1 {
  readonly capture?: EdgeRuntimeCaptureV1 | import("@ling-stack/contracts").JsonValue;
}

export interface EdgeRuntimeExecutorOptionsV1 {
  readonly manager: EdgeRuntimeManager;
  readonly runtimeId: string;
  readonly bridge: EdgeRuntimeBridgeExecutorV1;
  readonly now?: () => string;
  readonly processInstanceId?: string;
  readonly pid?: number;
  /** Overrides the enrolled runtime store's owner stream. */
  readonly eventStream?: EdgeRuntimeEventStreamV1;
  readonly eventStreamId?: string;
}

export interface EdgeRuntimeDispatchInputV1 {
  readonly operationId?: string;
  readonly bindingId: string;
  readonly deviceId?: string;
  readonly connectionRevision: string;
  readonly kind: EdgeRuntimeOperationKindV1;
  readonly idempotencyKey: string;
  readonly payload?: EdgeRuntimeOperationRequestV1["payload"];
}

export class EdgeRuntimeExecutorError extends Error {
  constructor(
    readonly code: "invalid_request" | "permission_denied" | "target_changed" | "service_unavailable" | "operation_conflict",
    message: string,
  ) {
    super(message);
    this.name = "EdgeRuntimeExecutorError";
  }
}

interface OperationState {
  readonly request: EdgeRuntimeOperationRequestV1;
  readonly lease: EdgeRuntimeDispatchLeaseV1;
  readonly fingerprint: string;
  readonly intent: EdgeRuntimeOperationIntentV1;
  readonly originDigest: string;
  readonly observationDigest?: string;
  readonly discoveryBinding?: EdgeBridgeBindingV1;
  discovery?: EdgeTargetDiscoveryProjectionV1;
  result?: EdgeRuntimeOperationResultV1;
}

/**
 * Process-local Edge execution boundary. It owns process identity and health
 * heartbeats while the injected bridge owns platform-specific I/O. A bridge
 * exception becomes an uncertain receipt and leaves the dispatch lease active;
 * a replacement process must recover that lease before another write.
 */
export class EdgeRuntimeExecutor {
  readonly manager: EdgeRuntimeManager;
  readonly runtimeId: string;
  readonly now: () => string;
  readonly #bridge: EdgeRuntimeBridgeExecutorV1;
  readonly #pid?: number;
  readonly #eventJournal?: EdgeRuntimeEventJournal;
  readonly #operations = new Map<string, OperationState>();
  readonly #captureOperations = new Map<string, { readonly fingerprint: string; readonly status: "in_flight" | "uncertain" | "completed" }>();
  #process: EdgeRuntimeProcessIdentityV1;

  constructor(options: EdgeRuntimeExecutorOptionsV1) {
    this.manager = options.manager;
    this.runtimeId = options.runtimeId;
    this.now = options.now ?? (() => new Date().toISOString());
    this.#bridge = options.bridge;
    this.#pid = options.pid;
    const storedStream = options.eventStream ? undefined : this.manager.store.openEventStream?.(this.runtimeId);
    const eventStream = options.eventStream ?? storedStream;
    this.#eventJournal = eventStream
      ? new EdgeRuntimeEventJournal({
        stream: eventStream,
        runtimeId: options.runtimeId,
        streamId: storedStream?.streamId ?? options.eventStreamId,
        now: this.now,
      })
      : undefined;
    const record = this.manager.get(options.runtimeId);
    const now = this.now();
    this.#process = {
      schemaVersion: "1.0",
      runtimeId: options.runtimeId,
      runtimeEpoch: record?.identity.runtimeEpoch ?? 1,
      processInstanceId: options.processInstanceId ?? randomUUID(),
      ...(options.pid === undefined ? {} : { pid: options.pid }),
      startedAt: now,
      heartbeatAt: now,
      status: "starting",
      journalHead: record?.health.journalHead ?? 0,
    };
  }

  get processIdentity(): EdgeRuntimeProcessIdentityV1 {
    return { ...this.#process };
  }

  start(): EdgeRuntimeProcessIdentityV1 {
    this.#eventJournal?.flush();
    if (this.#process.status === "ready") return this.processIdentity;
    const record = this.manager.get(this.runtimeId);
    if (!record) throw new EdgeRuntimeExecutorError("service_unavailable", "edge runtime is not enrolled");
    if (record.identity.runtimeEpoch !== this.#process.runtimeEpoch && this.#process.status !== "starting") {
      throw new EdgeRuntimeExecutorError("target_changed", "edge runtime epoch changed while the process was stopped");
    }
    const recovered = this.manager.recoverRuntimeAfterRestart(this.runtimeId);
    const current = this.manager.get(this.runtimeId) ?? recovered;
    if (!current) throw new EdgeRuntimeExecutorError("service_unavailable", "edge runtime disappeared during startup");
    if (["revoked", "retired"].includes(current.health.status)) {
      throw new EdgeRuntimeExecutorError("permission_denied", "revoked edge runtime cannot start an executor");
    }
    const status = current.health.status === "offline" ? "enrolled" : current.health.status;
    const observedAt = this.now();
    const healthy = this.manager.updateHealth(this.runtimeId, {
      ...current.health,
      status,
      observedAt,
      journalHead: current.health.journalHead,
      activeLeaseCount: current.health.activeLeaseCount,
    });
    this.#process = {
      ...this.#process,
      runtimeEpoch: healthy.identity.runtimeEpoch,
      startedAt: observedAt,
      heartbeatAt: observedAt,
      status: "ready",
      journalHead: healthy.health.journalHead,
    };
    this.#eventJournal?.appendProcess(this.#process);
    return this.processIdentity;
  }

  heartbeat(): EdgeRuntimeProcessIdentityV1 {
    this.assertReady();
    const current = this.requireCurrentRuntime();
    if (current.identity.runtimeEpoch !== this.#process.runtimeEpoch) {
      throw new EdgeRuntimeExecutorError("target_changed", "edge runtime epoch changed during heartbeat");
    }
    const observedAt = this.now();
    const health = this.manager.updateHealth(this.runtimeId, {
      ...current.health,
      status: current.health.status === "degraded" ? "degraded" : "online",
      observedAt,
      journalHead: Math.max(current.health.journalHead, this.#process.journalHead),
      activeLeaseCount: current.health.activeLeaseCount,
    });
    this.#process = { ...this.#process, heartbeatAt: observedAt, journalHead: health.health.journalHead };
    this.#eventJournal?.appendProcess(this.#process);
    return this.processIdentity;
  }

  /**
   * Reconnect the bridge after a process/transport failure. Any active lease
   * from the failed process is recovered as unknown before a new dispatch can
   * be admitted. The operation map is retained so an old operation id cannot
   * be replayed accidentally.
   */
  reconnect(): EdgeRuntimeProcessIdentityV1 {
    this.assertReady();
    if (!this.#bridge.reconnect) {
      throw new EdgeRuntimeExecutorError("service_unavailable", "edge bridge does not support reconnect");
    }
    this.#bridge.reconnect();
    const recovered = this.manager.recoverRuntimeAfterRestart(this.runtimeId);
    const current = recovered ?? this.requireCurrentRuntime();
    if (["revoked", "retired"].includes(current.health.status)) {
      throw new EdgeRuntimeExecutorError("permission_denied", "revoked edge runtime cannot reconnect an executor");
    }
    const observedAt = this.now();
    const health = this.manager.updateHealth(this.runtimeId, {
      ...current.health,
      // A reconnect only proves that the bridge process is available. The
      // target remains degraded until a heartbeat or operation is observed.
      status: current.health.status === "offline" ? "enrolled" : current.health.status,
      observedAt,
      journalHead: Math.max(current.health.journalHead, this.#process.journalHead),
      activeLeaseCount: current.health.activeLeaseCount,
    });
    this.#process = {
      ...this.#process,
      runtimeEpoch: health.identity.runtimeEpoch,
      heartbeatAt: observedAt,
      status: "ready",
      journalHead: health.health.journalHead,
    };
    this.#eventJournal?.appendProcess(this.#process);
    return this.processIdentity;
  }

  stop(): EdgeRuntimeProcessIdentityV1 {
    this.#eventJournal?.flush();
    if (this.#process.status === "stopped") return this.processIdentity;
    const current = this.manager.get(this.runtimeId);
    if (current && !["revoked", "retired"].includes(current.health.status)) {
      const observedAt = this.now();
      const health = this.manager.updateHealth(this.runtimeId, {
        ...current.health,
        status: "offline",
        observedAt,
        journalHead: Math.max(current.health.journalHead, this.#process.journalHead),
        activeLeaseCount: current.health.activeLeaseCount,
      });
      this.#process = { ...this.#process, heartbeatAt: observedAt, journalHead: health.health.journalHead };
    }
    this.#process = { ...this.#process, status: "stopped" };
    this.#eventJournal?.appendProcess(this.#process);
    return this.processIdentity;
  }

  /**
   * Publish one durable, redacted Edge event page after the executor has
   * reached its ready state. The delivery runtime retains an unacknowledged
   * page across transport loss and restart, so a caller may safely retry this
   * entry without dispatching the hardware operation again.
   */
  async syncEventPeer(
    delivery: DeviceEventPeerDeliveryRuntime,
    sink: DeviceEventPeerPageSinkV1,
    limit = 100,
  ): Promise<EdgeRuntimeEventPeerSyncResultV1> {
    this.assertReady();
    if (!this.#eventJournal) throw new EdgeRuntimeExecutorError("service_unavailable", "edge event journal is unavailable");
    return this.#eventJournal.syncPeer(delivery, sink, limit);
  }

  async dispatch(input: EdgeRuntimeDispatchInputV1, signal?: AbortSignal): Promise<EdgeRuntimeOperationResultV1> {
    this.assertReady();
    if (input.kind === "capture") {
      throw new EdgeRuntimeExecutorError("invalid_request", "edge capture must use the capture entry point");
    }
    const record = this.requireCurrentRuntime();
    const binding = record.bindings.find((candidate) => candidate.bindingId === input.bindingId && candidate.active);
    if (!binding) throw new EdgeRuntimeExecutorError("service_unavailable", "edge bridge binding is not active");
    if (binding.connectionRevision !== input.connectionRevision) {
      throw new EdgeRuntimeExecutorError("target_changed", "edge bridge connection revision changed");
    }
    if (input.deviceId !== undefined && input.deviceId !== binding.deviceId) {
      throw new EdgeRuntimeExecutorError("target_changed", "edge bridge target device changed");
    }
    if (input.kind === "discover" && input.payload !== undefined) {
      throw new EdgeRuntimeExecutorError("invalid_request", "edge discovery uses only the enrolled bridge binding");
    }
    const operationId = input.operationId ?? randomUUID();
    const fingerprint = operationFingerprint({
      runtimeId: this.runtimeId,
      bindingId: input.bindingId,
      deviceId: binding.deviceId,
      connectionRevision: input.connectionRevision,
      kind: input.kind,
      idempotencyKey: input.idempotencyKey,
      payload: input.payload,
    });
    const existing = this.#operations.get(operationId);
    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        throw new EdgeRuntimeExecutorError("operation_conflict", "edge operation id was reused with different input");
      }
      if (existing.result) return this.existingReceipt(existing, existing.result);
      throw new EdgeRuntimeExecutorError("operation_conflict", "edge operation is already in flight");
    }
    const durableByOperationId = this.manager.store.readOperationIntentByOperationId?.(this.runtimeId, operationId);
    const durableByIdempotency = this.manager.store.readOperationIntent?.(this.runtimeId, input.idempotencyKey);
    const durable = durableByIdempotency ?? durableByOperationId;
    if (durable) {
      if (durable.fingerprint !== fingerprint || durable.operationId !== operationId && durableByOperationId !== undefined) {
        throw new EdgeRuntimeExecutorError("operation_conflict", "edge operation id or idempotency key was reused with different input");
      }
      if (durable.result && durable.result.status !== "uncertain") {
        if (durable.kind === "discover") throw new EdgeRuntimeExecutorError("target_changed", "edge discovery requires a fresh target probe");
        return structuredClone(durable.result);
      }
      throw new EdgeRuntimeExecutorError("operation_conflict", "edge operation has no definitive receipt; reconcile by observation before retrying");
    }
    const lease = this.manager.beginDispatch(this.runtimeId, input.bindingId, input.connectionRevision, input.kind);
    const issuedAt = this.now();
    const request: EdgeRuntimeOperationRequestV1 = {
      schemaVersion: "1.0",
      operationId,
      runtimeId: this.runtimeId,
      runtimeEpoch: record.identity.runtimeEpoch,
      leaseId: lease.leaseId,
      bindingId: input.bindingId,
      deviceId: binding.deviceId,
      connectionRevision: input.connectionRevision,
      kind: input.kind,
      idempotencyKey: input.idempotencyKey,
      issuedAt,
      ...(input.payload === undefined ? {} : { payload: input.payload }),
    };
    if (!isEdgeRuntimeOperationRequestV1(request)) {
      this.manager.endDispatch(lease.leaseId);
      throw new EdgeRuntimeExecutorError("invalid_request", "edge operation request is invalid");
    }
    const intent: EdgeRuntimeOperationIntentV1 = {
      runtimeId: this.runtimeId,
      runtimeEpoch: request.runtimeEpoch,
      operationId: request.operationId,
      idempotencyKey: request.idempotencyKey,
      bindingId: request.bindingId,
      deviceId: request.deviceId,
      connectionRevision: request.connectionRevision,
      kind: request.kind,
      fingerprint,
      leaseId: request.leaseId,
      issuedAt: request.issuedAt,
      status: "in_flight",
    };
    const state: OperationState = {
      request, lease, fingerprint, intent,
      originDigest: edgeReceiptOriginDigest(record.identity, binding, this.#process.processInstanceId, fingerprint),
      ...(request.kind === "discover" && { discoveryBinding: binding }),
      ...(request.kind === "observe" && {
        observationDigest: edgeObservationDigest(record.identity, binding, request.idempotencyKey, request.payload),
      }),
    };
    try {
      this.manager.store.writeOperationIntent?.(intent);
    } catch (error) {
      try { this.manager.endDispatch(lease.leaseId, this.runtimeId); } catch { /* preserve the durable claim failure */ }
      const conflict = this.manager.store.readOperationIntent?.(this.runtimeId, input.idempotencyKey)
        ?? this.manager.store.readOperationIntentByOperationId?.(this.runtimeId, operationId);
      if (conflict && conflict.fingerprint === fingerprint && conflict.result && conflict.result.status !== "uncertain" && conflict.kind !== "discover") {
        return structuredClone(conflict.result);
      }
      if (conflict) throw new EdgeRuntimeExecutorError("operation_conflict", "edge operation is already claimed and has no definitive receipt");
      throw error;
    }
    this.#operations.set(operationId, state);
    let execution: EdgeRuntimeBridgeExecutionV1;
    try {
      execution = await this.#bridge.execute(request, signal);
    } catch {
      execution = { status: "uncertain", errorCode: "service_unavailable", redactedDetails: "edge bridge did not return a terminal receipt" };
    }
    return this.settle(state, execution, issuedAt);
  }

  async capture(input: {
    readonly operationId?: string;
    readonly captureId: string;
    readonly bindingId: string;
    readonly deviceId?: string;
    readonly connectionRevision: string;
    readonly protocol: string;
    readonly maxFrames?: number;
    readonly maxBytes?: number;
  }, signal?: AbortSignal): Promise<EdgeRuntimeCaptureV1> {
    this.assertReady();
    const record = this.requireCurrentRuntime();
    const binding = record.bindings.find(candidate => candidate.bindingId === input.bindingId && candidate.active);
    if (!binding) throw new EdgeRuntimeExecutorError("service_unavailable", "edge bridge binding is not active");
    if (binding.connectionRevision !== input.connectionRevision || (input.deviceId !== undefined && input.deviceId !== binding.deviceId)) {
      throw new EdgeRuntimeExecutorError("target_changed", "edge bridge capture target changed");
    }
    const fingerprint = JSON.stringify({ runtimeId: this.runtimeId, bindingId: input.bindingId, deviceId: binding.deviceId, connectionRevision: input.connectionRevision, protocol: input.protocol, maxFrames: input.maxFrames, maxBytes: input.maxBytes });
    const tracked = this.#captureOperations.get(input.captureId);
    if (tracked && tracked.fingerprint !== fingerprint) throw new EdgeRuntimeExecutorError("operation_conflict", "edge capture id was reused with different input");
    if (tracked && tracked.status !== "completed") throw new EdgeRuntimeExecutorError("operation_conflict", "edge capture requires a new capture id after an uncertain receipt");
    const existing = this.manager.store.getCapture(input.captureId);
    if (existing) {
      if (existing.runtimeId !== this.runtimeId || existing.bindingId !== input.bindingId || existing.connectionRevision !== input.connectionRevision
        || existing.protocol !== input.protocol) throw new EdgeRuntimeExecutorError("operation_conflict", "edge capture id was reused with different input");
      return structuredClone(existing);
    }
    const operationId = input.operationId ?? randomUUID();
    this.#captureOperations.set(input.captureId, { fingerprint, status: "in_flight" });
    const lease = this.manager.beginDispatch(this.runtimeId, input.bindingId, input.connectionRevision, "capture");
    const request: EdgeRuntimeOperationRequestV1 = {
      schemaVersion: "1.0", operationId, runtimeId: this.runtimeId, runtimeEpoch: record.identity.runtimeEpoch,
      leaseId: lease.leaseId, bindingId: input.bindingId, deviceId: binding.deviceId,
      connectionRevision: input.connectionRevision, kind: "capture", idempotencyKey: input.captureId, issuedAt: this.now(),
      payload: {
        schemaVersion: "1.0", captureId: input.captureId, protocol: input.protocol,
        ...(input.maxFrames === undefined ? {} : { maxFrames: input.maxFrames }),
        ...(input.maxBytes === undefined ? {} : { maxBytes: input.maxBytes }),
      } satisfies EdgeRuntimeCaptureRequestV1,
    };
    if (!isEdgeRuntimeCaptureRequestV1(request.payload)) {
      this.#captureOperations.delete(input.captureId);
      this.manager.endDispatch(lease.leaseId);
      throw new EdgeRuntimeExecutorError("invalid_request", "edge capture request is invalid");
    }
    if (!this.#bridge.capture) {
      this.#captureOperations.delete(input.captureId);
      this.manager.endDispatch(lease.leaseId);
      throw new EdgeRuntimeExecutorError("service_unavailable", "edge bridge does not support capture");
    }
    const startedAt = request.issuedAt;
    let execution: EdgeRuntimeBridgeCaptureExecutionV1;
    try {
      execution = await this.#bridge.capture(request, signal);
    } catch {
      execution = { status: "uncertain", errorCode: "service_unavailable", redactedDetails: "edge bridge did not return a capture receipt" };
    }
    if (execution.status !== "completed") {
      this.#captureOperations.set(input.captureId, { fingerprint, status: "uncertain" });
      if (execution.status !== "uncertain") this.manager.endDispatch(lease.leaseId);
      throw new EdgeRuntimeExecutorError("service_unavailable", execution.redactedDetails ?? "edge capture did not complete");
    }
    const capture = createEdgeRuntimeCaptureV1(request, execution.capture ?? execution.result);
    if (!capture) {
      this.#captureOperations.delete(input.captureId);
      this.manager.endDispatch(lease.leaseId);
      throw new EdgeRuntimeExecutorError("invalid_request", "edge bridge returned an invalid capture receipt");
    }
    const afterLease = this.manager.endDispatch(lease.leaseId, this.runtimeId);
    const finishedAt = this.now();
    const journalHead = Math.max(afterLease.health.journalHead, this.#process.journalHead) + 1;
    const health = this.manager.updateHealth(this.runtimeId, {
      ...afterLease.health, status: afterLease.health.status === "degraded" ? "online" : afterLease.health.status,
      observedAt: finishedAt, journalHead, activeLeaseCount: afterLease.health.activeLeaseCount, lastErrorCode: undefined,
    });
    this.#process = { ...this.#process, heartbeatAt: finishedAt, journalHead: health.health.journalHead };
    const stored = this.manager.store.saveCapture({ ...capture, createdAt: capture.createdAt || finishedAt });
    this.#captureOperations.set(input.captureId, { fingerprint, status: "completed" });
    this.#eventJournal?.appendCapture(request, stored, journalHead);
    return stored;
  }

  async cancel(operationId: string, signal?: AbortSignal): Promise<EdgeRuntimeOperationResultV1> {
    this.assertReady();
    const state = this.#operations.get(operationId);
    if (!state) throw new EdgeRuntimeExecutorError("service_unavailable", "edge operation is not known to this process");
    if (state.result && state.result.status !== "uncertain") return this.existingReceipt(state, state.result);
    if (!this.#bridge.cancel) {
      return this.settle(state, { status: "uncertain", errorCode: "service_unavailable", redactedDetails: "edge bridge does not support cancellation" }, state.request.issuedAt);
    }
    let execution: EdgeRuntimeBridgeExecutionV1;
    try {
      execution = await this.#bridge.cancel(state.request, signal);
    } catch {
      execution = { status: "uncertain", errorCode: "service_unavailable", redactedDetails: "edge bridge cancellation was not acknowledged" };
    }
    if (execution.status !== "cancelled" && execution.status !== "uncertain") {
      execution = { ...execution, status: "uncertain", errorCode: execution.errorCode ?? "service_unavailable" };
    }
    return this.settle(state, execution, state.request.issuedAt);
  }

  private existingReceipt(state: OperationState, receipt: EdgeRuntimeOperationResultV1): EdgeRuntimeOperationResultV1 {
    if (!state.discovery) return receipt;
    const { bindingId, connectionRevision, freshnessUntil } = state.discovery;
    this.manager.assertDispatchable(this.runtimeId, bindingId, connectionRevision);
    if (!this.manager.isLatestDiscovery(state.lease) || !(Date.parse(this.now()) < Date.parse(freshnessUntil))) {
      throw new EdgeRuntimeExecutorError("target_changed", "edge discovery requires a fresh target probe");
    }
    return structuredClone(receipt);
  }

  private settle(
    state: OperationState,
    execution: EdgeRuntimeBridgeExecutionV1,
    startedAt: string,
  ): EdgeRuntimeOperationResultV1 {
    const status = execution.status;
    if (!["completed", "rejected", "uncertain", "cancelled"].includes(status)) {
      execution = { status: "uncertain", errorCode: "service_unavailable", redactedDetails: "edge bridge returned an invalid receipt" };
    }
    // Dispatch and cancellation share a lease. Only new, definitive evidence
    // can resolve a previously uncertain result.
    if (state.result && (state.result.status !== "uncertain" || execution.status === "uncertain")) {
      return this.existingReceipt(state, state.result);
    }
    const current = this.requireCurrentRuntime();
    let discovery: EdgeTargetDiscoveryProjectionV1 | undefined;
    if (state.discoveryBinding) {
      const probe = evaluateEdgeDiscovery(state.request, state.discoveryBinding, execution, this.now());
      execution = probe;
      discovery = probe.result;
    }
    let afterLease = current;
    if (execution.status !== "uncertain") {
      try {
        afterLease = this.manager.endDispatch(state.lease.leaseId, this.runtimeId);
      } catch (error) {
        if (!(error instanceof EdgeRuntimeError) || error.code !== "target_changed") throw error;
        execution = {
          status: "uncertain",
          errorCode: "target_changed",
          redactedDetails: "edge runtime lease changed before the bridge receipt was committed",
        };
        afterLease = this.requireCurrentRuntime();
      }
    }
    // Releasing the lease writes its own health observation.
    const finishedAt = this.now();
    if (discovery && execution.status === "completed"
      && (!this.manager.isLatestDiscovery(state.lease) || !(Date.parse(finishedAt) < Date.parse(discovery.freshnessUntil)))) {
      execution = { status: "rejected", errorCode: "target_changed" };
    }
    const journalHead = Math.max(afterLease.health.journalHead, this.#process.journalHead) + 1;
    const health = this.manager.updateHealth(this.runtimeId, {
      ...afterLease.health,
      status: execution.status === "uncertain" ? "degraded" : (afterLease.health.status === "degraded" ? "online" : afterLease.health.status),
      observedAt: finishedAt,
      journalHead,
      activeLeaseCount: afterLease.health.activeLeaseCount,
      ...(execution.status === "uncertain" ? { lastErrorCode: execution.errorCode ?? "service_unavailable" } : { lastErrorCode: undefined }),
    });
    this.#process = { ...this.#process, heartbeatAt: finishedAt, journalHead: health.health.journalHead };
    const result: EdgeRuntimeOperationResultV1 = {
      schemaVersion: "1.0",
      operationId: state.request.operationId,
      runtimeId: this.runtimeId,
      runtimeEpoch: state.request.runtimeEpoch,
      leaseId: state.lease.leaseId,
      status: execution.status,
      startedAt,
      finishedAt,
      journalHead,
      ...(execution.result === undefined ? {} : { result: execution.result }),
      ...(execution.errorCode === undefined ? {} : { errorCode: execution.errorCode }),
      ...(execution.redactedDetails === undefined ? {} : { redactedDetails: execution.redactedDetails }),
    };
    if (!isEdgeRuntimeOperationResultV1(result)) {
      throw new EdgeRuntimeExecutorError("service_unavailable", "edge executor produced an invalid receipt");
    }
    state.result = result;
    this.manager.store.updateOperationIntent?.({
      ...state.intent,
      status: result.status,
      result,
    });
    if (discovery && result.status === "completed") state.discovery = discovery;
    this.#eventJournal?.appendOperation(state.request, result, state.observationDigest, state.discovery, {
      processInstanceId: this.#process.processInstanceId, originDigest: state.originDigest,
    });
    return state.discovery ? structuredClone(result) : result;
  }

  private assertReady(): void {
    this.#eventJournal?.flush();
    if (this.#process.status !== "ready") throw new EdgeRuntimeExecutorError("service_unavailable", "edge runtime process is not ready");
  }

  private requireCurrentRuntime() {
    const record = this.manager.get(this.runtimeId);
    if (!record) throw new EdgeRuntimeExecutorError("service_unavailable", "edge runtime is not enrolled");
    if (record.identity.runtimeEpoch !== this.#process.runtimeEpoch) {
      throw new EdgeRuntimeExecutorError("target_changed", "edge runtime epoch changed");
    }
    if (["revoked", "retired"].includes(record.health.status)) {
      throw new EdgeRuntimeExecutorError("permission_denied", "edge runtime is revoked");
    }
    return record;
  }
}

function operationFingerprint(input: {
  readonly runtimeId: string;
  readonly bindingId: string;
  readonly deviceId: string;
  readonly connectionRevision: string;
  readonly kind: EdgeRuntimeOperationKindV1;
  readonly idempotencyKey: string;
  readonly payload?: EdgeRuntimeOperationRequestV1["payload"];
}): string {
  return `sha256:${createHash("sha256").update(JSON.stringify(input)).digest("hex")}`;
}
