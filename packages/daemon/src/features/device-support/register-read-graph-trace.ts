import { createHash } from "node:crypto";
import type {
  DeviceConformanceCaseV1,
  DeviceConformanceReportV1,
  DeviceContextPlanJournalV1,
  DeviceTraceCorrelationV1,
  DeviceTraceEventV1,
} from "@ling-stack/contracts";
import {
  DeviceConformanceManager,
  SqliteDeviceConformanceStore,
  type DeviceTaskGraphRecordV1,
  type SqliteDeviceSupportStore,
} from "@ling-stack/core";

function reference(kind: string, ...parts: string[]): string {
  return kind + "." + createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export class RegisterReadGraphTraceError extends Error {
  constructor(readonly code: "target_conflict", message: string) {
    super(message);
    this.name = "RegisterReadGraphTraceError";
  }
}

/** Projects owner journal evidence into the same database without copying register values or endpoints. */
export class RegisterReadGraphTrace {
  private readonly traces: SqliteDeviceConformanceStore;

  constructor(private readonly owner: SqliteDeviceSupportStore) {
    this.traces = new SqliteDeviceConformanceStore({ database: owner.database });
  }

  read(record: DeviceTaskGraphRecordV1): readonly DeviceTraceEventV1[] {
    return this.traces.listTraceEvents(traceFor(record.graph.id).traceId);
  }

  report(record: DeviceTaskGraphRecordV1): DeviceConformanceReportV1 {
    const events = this.read(record);
    const targetIds = [...new Set(record.nodes.map(node => node.targetDeviceId).filter((value): value is string => Boolean(value)))];
    if (targetIds.length !== 1) throw new RegisterReadGraphTraceError("target_conflict", "register graph conformance requires exactly one target device");
    const targetDeviceId = targetIds[0]!;
    const trace = { ...traceFor(record.graph.id), deviceId: targetDeviceId };
    const manager = new DeviceConformanceManager();
    for (const event of events) manager.recordTraceEvent(event);
    for (const node of record.nodes) {
      if (node.targetDeviceId !== targetDeviceId) throw new RegisterReadGraphTraceError("target_conflict", "register graph conformance target changed");
      const state: DeviceConformanceCaseV1["state"] = node.status === "verified" ? "passed"
        : node.status === "unknown" ? "unknown"
          : node.status === "planned" || node.status === "ready" || node.status === "running" ? "running"
            : "failed";
      const nodeTrace: DeviceTraceCorrelationV1 = {
        ...trace,
        nodeId: reference("node", record.graph.id, node.id),
        runtimeId: "daemon",
        deviceId: targetDeviceId,
        ...(node.targetBinding?.connectionId === undefined ? {} : { connectionId: node.targetBinding.connectionId }),
        adapterId: "registered-modbus-read",
        ...(node.attemptId === undefined ? {} : { attemptId: node.attemptId }),
      };
      const conformanceCase: DeviceConformanceCaseV1 = {
        schemaVersion: "1.0",
        caseId: reference("case", record.graph.id, node.id),
        kind: "simulation",
        state,
        trace: nodeTrace,
        targetDeviceId,
        protocol: "modbus_tcp",
        assertions: [{
          assertionId: reference("assertion", record.graph.id, node.id),
          name: "register graph node state is reconciled",
          passed: state !== "failed",
          observed: node.status,
          evidenceRefs: node.resultRefs,
        }],
        evidenceRefs: node.resultRefs,
        ...(node.attemptId === undefined ? {} : { dispatchId: node.attemptId }),
      };
      manager.recordCase(conformanceCase);
    }
    const report = manager.buildReport({
      reportId: reference("report", record.graph.id),
      generatedAt: record.graph.updatedAt,
      trace,
      runtimeId: "daemon",
      targetDeviceId,
      adapterId: "registered-modbus-read",
      transport: "modbus_tcp",
    });
    return new DeviceConformanceManager({ store: this.traces }).recordRuntimeReport(report);
  }

  sync(record: DeviceTaskGraphRecordV1, plan?: DeviceContextPlanJournalV1): readonly DeviceTraceEventV1[] {
    const db = this.owner.database;
    const graphId = record.graph.id;
    const trace = traceFor(graphId);
    const nested = db.isTransaction;
    db.exec(nested ? "SAVEPOINT register_read_graph_trace" : "BEGIN IMMEDIATE");
    try {
      const events = [...this.traces.listTraceEvents(trace.traceId)];
      const seen = new Set(events.map(event => event.eventId));
      const append = (correlation: DeviceTraceCorrelationV1, kind: DeviceTraceEventV1["kind"], source: string, occurredAt: string,
        summary: string, refs: readonly string[], attributes: DeviceTraceEventV1["attributes"] = {}) => {
        const eventId = reference("event", trace.traceId, correlation.nodeId ?? "", kind, source);
        if (seen.has(eventId)) return;
        const entry: DeviceTraceEventV1 = { schemaVersion: "1.0", eventId, sequence: (events.at(-1)?.sequence ?? -1) + 1,
          trace: correlation, kind, occurredAt, summary, refs, attributes, redacted: true };
        new DeviceConformanceManager({ store: this.traces }).recordTraceEvent(entry);
        events.push(entry);
        seen.add(eventId);
      };
      if (plan?.modelBinding) {
        const modelTrace = {
          ...trace,
          ...(plan.modelBinding.conversationId === undefined ? {} : { conversationId: plan.modelBinding.conversationId }),
          ...(plan.modelBinding.modelTurnId === undefined ? {} : { modelTurnId: plan.modelBinding.modelTurnId }),
          ...(plan.modelBinding.resourceId === undefined ? {} : { resourceId: plan.modelBinding.resourceId }),
        };
        append(modelTrace, "model_plan", plan.planId, plan.updatedAt, "The planner recorded this proposal for review.",
          [reference("plan", plan.planId), reference("context", plan.contextPackId), reference("provider", plan.modelBinding.providerRevision)]);
      }
      for (const node of record.nodes) {
        const child = db.prepare("SELECT task_id FROM modbus_register_graph_children WHERE graph_id=? AND node_id=?").get(graphId, node.id);
        const taskId = child && String(child.task_id);
        if (!taskId || !node.targetBinding) continue;
        const link = { ...trace, nodeId: reference("node", graphId, node.id), deviceId: node.targetBinding.deviceId,
          connectionId: node.targetBinding.connectionId, adapterId: "registered-modbus-read" };
        append(link, "graph_node", "selection", new Date().toISOString(), "The reviewed graph contains a selected register range.",
          [node.targetBinding.capabilitySnapshotId]);
        const attempt = this.owner.getAttemptByIdempotency(taskId, taskId);
        const ownerLink = attempt ? { ...link, attemptId: attempt.attempt.attemptId } : link;
        for (const event of this.owner.listEvents(taskId)) {
          if (event.type === "attempt_dispatched" && attempt && event.body.attemptId === attempt.attempt.attemptId) {
            append({ ...ownerLink, eventId: reference("task-event", taskId, String(event.sequence)) }, "runtime_call", String(event.sequence), event.createdAt, "The broker claimed the register read.", [taskId]);
          }
        }
        if (node.status === "verified" && attempt?.attempt.receipt?.status === "completed") {
          const observed = this.owner.listObservations(taskId).filter(item => item.subjectId === node.targetDeviceId
            && item.source === node.capabilityId && node.resultRefs?.includes(item.id) && attempt.attempt.receipt!.observationIds.includes(item.id));
          for (const item of observed) {
            append({ ...ownerLink, eventId: item.id }, "target_observation", item.id, item.observedAt, "The adapter recorded a matched Modbus register reply.",
              [item.id], { protocol: "modbus_tcp", capability: item.source });
          }
        }
        if (["verified", "unknown", "failed", "cancelled", "partial"].includes(node.status)) {
          const refs = (node.resultRefs ?? []).filter(ref => ref === taskId || /^modbus-observation:[0-9a-f]{32}$/.test(ref));
          append(ownerLink, node.status === "unknown" ? "reconciliation" : "verification", node.status, record.graph.updatedAt,
            "The graph owner recorded the observation outcome.", refs, { status: node.status });
        }
      }
      db.exec(nested ? "RELEASE register_read_graph_trace" : "COMMIT");
      return events;
    } catch (error) {
      db.exec(nested ? "ROLLBACK TO register_read_graph_trace; RELEASE register_read_graph_trace" : "ROLLBACK");
      throw error;
    }
  }
}

function traceFor(graphId: string): DeviceTraceCorrelationV1 {
  return { traceId: reference("trace", graphId), graphId: reference("graph", graphId), runtimeId: "daemon" };
}
