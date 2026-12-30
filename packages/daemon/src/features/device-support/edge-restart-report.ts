import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type {
  DeviceEventEnvelopeV1, EdgeBridgeBindingV1, EdgeRuntimeIdentityV1, EdgeRuntimeProcessIdentityV1,
} from "@ling-stack/contracts";
import {
  DeviceConformanceManager, edgeReceiptOriginDigest, edgeRuntimeEventStreamId,
  SqliteDeviceConformanceStore, SqliteDeviceEventStore, SqliteEdgeRuntimeStore,
  type EdgeRuntimeExecutor, type EdgeRuntimeOperationIntentV1,
} from "@ling-stack/core";

function missingEvidence(): never {
  throw new Error("edge_restart_evidence_missing");
}

/** A reconnect or heartbeat in the original process cannot attest a restart. */
function restartEvidence(
  store: SqliteEdgeRuntimeStore, process: EdgeRuntimeProcessIdentityV1, intent: EdgeRuntimeOperationIntentV1,
  identity: EdgeRuntimeIdentityV1, binding: EdgeBridgeBindingV1,
) {
  const result = intent.result;
  // SQLite validates the receipt against its intent. It must also predate this replacement.
  if (!result || !(Date.parse(result.finishedAt) <= Date.parse(process.startedAt))) missingEvidence();

  const events = new SqliteDeviceEventStore({ database: store.database, initializeSchema: false });
  const streamId = edgeRuntimeEventStreamId(process.runtimeId);
  let cursor = 0;
  let original: string | undefined;
  let receipt: DeviceEventEnvelopeV1 | undefined;
  let stopped: DeviceEventEnvelopeV1 | undefined;
  for (;;) {
    const page = events.read(streamId, cursor);
    for (const event of page.events) {
      if (event.streamId !== streamId || event.generation !== page.generation || event.sequence <= cursor
        || event.ownerKind !== "edge" || event.ownerId !== process.runtimeId
        || event.subjectKind !== "runtime" || event.subjectId !== process.runtimeId) missingEvidence();
      cursor = event.sequence;
      const data = event.payload;
      if (!data || typeof data !== "object" || !("source" in data) || data.runtimeEpoch !== process.runtimeEpoch) continue;
      if (event.kind === "action_receipt" && event.attemptId === intent.operationId && data.journalHead === result.journalHead) {
        if (receipt || data.source !== "edge_runtime_operation" || data.operationId !== intent.operationId
          || data.operationKind !== intent.kind || data.status !== result.status || data.errorCode !== result.errorCode
          || data.bindingId !== binding.bindingId || data.deviceId !== binding.deviceId
          || data.connectionRevision !== binding.connectionRevision || data.leaseId !== result.leaseId
          || typeof data.processInstanceId !== "string" || !data.processInstanceId || data.processInstanceId === process.processInstanceId
          || data.originDigest !== edgeReceiptOriginDigest(identity, binding, data.processInstanceId, intent.fingerprint)) missingEvidence();
        original = data.processInstanceId;
        receipt = event;
      }
      if (!receipt || event.kind !== "health" || data.source !== "edge_runtime_process"
        || typeof data.journalHead !== "number" || data.journalHead < result.journalHead) continue;
      if (data.status === "stopped" && data.processInstanceId === original) stopped = event;
      if (data.status === "ready" && data.processInstanceId === process.processInstanceId
        && data.heartbeatAt === process.startedAt) return { result, receipt, stopped, started: event };
    }
    if (!page.hasMore) missingEvidence();
  }
}

/** Link one durable bridge receipt to a controlled restart without dispatching or exposing bridge data. */
export function recordEdgeRestartReport(
  executor: EdgeRuntimeExecutor, bindings: readonly EdgeBridgeBindingV1[], operationId: string,
) {
  return projectRestart(executor, bindings, operationId, "controlled");
}

/** A ready replacement without a durable stop can only report an unknown outcome. */
export function recordEdgeCrashRecoveryReport(
  executor: EdgeRuntimeExecutor, bindings: readonly EdgeBridgeBindingV1[], operationId: string,
) {
  return projectRestart(executor, bindings, operationId, "unclean");
}

function projectRestart(
  executor: EdgeRuntimeExecutor, bindings: readonly EdgeBridgeBindingV1[], operationId: string,
  mode: "controlled" | "unclean",
) {
  const process = executor.processIdentity;
  const store = executor.manager.store;
  if (!(store instanceof SqliteEdgeRuntimeStore) || process.status !== "ready") missingEvidence();
  const traces = new SqliteDeviceConformanceStore({ database: store.database });
  return traces.transaction(() => {
    const { runtimeId } = process;
    const runtime = store.read(runtimeId);
    const intent = store.readOperationIntentByOperationId(runtimeId, operationId);
    const binding = bindings.find(item => item.bindingId === intent?.bindingId);
    if (!runtime?.enrolledAt || runtime.revokedAt || !["online", "enrolled", "degraded"].includes(runtime.health.status)
      || runtime.identity.runtimeId !== runtimeId || runtime.identity.runtimeEpoch !== process.runtimeEpoch
      || !intent || intent.runtimeEpoch !== process.runtimeEpoch || !binding?.active
      || intent.connectionRevision !== binding.connectionRevision || intent.deviceId !== binding.deviceId
      || !runtime.allowedTransports?.includes(binding.transport)
      || !isDeepStrictEqual(binding, runtime.bindings.find(item => item.bindingId === binding.bindingId))) missingEvidence();
    const { result, receipt, stopped, started } = restartEvidence(store, process, intent, runtime.identity, binding);
    if (mode !== (stopped ? "controlled" : "unclean")) missingEvidence();
    const manager = new DeviceConformanceManager({ store: traces });
    const key = [runtimeId, operationId, result.leaseId, process.processInstanceId];
    if (!stopped) key.unshift("crash");
    const id = createHash("sha256").update(JSON.stringify(key)).digest("hex");
    const eventPrefix = stopped ? "restart." : "crash-recovery.";
    const trace = {
      traceId: "edge-" + eventPrefix + id, runtimeId, deviceId: binding.deviceId, attemptId: operationId,
      connectionId: binding.bindingId, adapterId: "edge-runtime-process-bridge", resourceId: binding.protocolProfileId,
    };
    const refs = stopped ? [receipt.eventId, stopped.eventId, started.eventId] : [receipt.eventId, started.eventId];
    const state = !stopped || result.status === "uncertain" ? "unknown"
      : result.status === "completed" && !result.errorCode ? "passed" : "failed";
    manager.recordTraceEvent({
      schemaVersion: "1.0", eventId: "receipt." + id, sequence: 0, kind: "runtime_call",
      trace: { ...trace, eventId: receipt.eventId }, occurredAt: receipt.occurredAt,
      summary: stopped ? "The Edge bridge recorded an operation receipt."
        : "The Edge bridge recorded an operation receipt before the process disappeared.",
      refs: [receipt.eventId],
      attributes: { operation: intent.kind, status: result.status, journalHead: result.journalHead }, redacted: true,
    });
    manager.recordTraceEvent({
      schemaVersion: "1.0", eventId: eventPrefix + id, sequence: 1, kind: state === "unknown" ? "reconciliation" : "verification",
      trace: { ...trace, eventId: started.eventId }, occurredAt: started.occurredAt,
      summary: stopped ? "A replacement Edge process read the stored receipt after the original process stopped."
        : "A replacement Edge process became ready without a stopped record from the original process.",
      refs, attributes: { runtimeVersion: runtime.identity.runtimeVersion, status: result.status, ...(!stopped && { stopEvidence: false }) },
      redacted: true,
    });
    const restart = manager.recordCase({
      schemaVersion: "1.0", caseId: "case." + id, kind: "process_restart", state, trace, targetDeviceId: binding.deviceId,
      dispatchId: operationId, operationDigest: intent.fingerprint, startedAt: intent.issuedAt, finishedAt: started.occurredAt,
      assertions: [{ assertionId: "receipt." + id,
        name: stopped ? "The stored operation completed before restart" : "Crash recovery has a durable stop boundary",
        passed: state === "passed", observed: stopped ? result.status : { operationStatus: result.status, stopped: false },
        evidenceRefs: refs }],
      evidenceRefs: refs,
      ...(!stopped && { failureReason: "original_process_stop_evidence_missing" }),
    });
    // Other runtimes can append cases to the same trace after this projection.
    const projection = new DeviceConformanceManager();
    projection.recordCase(restart);
    return manager.recordRuntimeReport(projection.buildReport({
      reportId: "report." + id, generatedAt: started.occurredAt, trace, runtimeId, targetDeviceId: binding.deviceId,
      adapterId: trace.adapterId, transport: binding.transport,
    }));
  });
}
