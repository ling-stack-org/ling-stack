import { isDeepStrictEqual } from "node:util";

import {
  isDeviceCapabilitySnapshotV1, isDeviceTaskGraphNodeV1, isDeviceTaskGraphTargetBindingV1, isDeviceTaskGraphV1,
  isEdgeBridgeBindingV1, isEdgeRuntimeIdentityV1,
  type DeviceCapabilitySnapshotV1, type DeviceTaskGraphDispatchReceiptV1, type DeviceTaskGraphNodeV1,
  type DeviceTaskGraphTargetBindingV1, type DeviceTaskGraphV1, type EdgeBridgeBindingV1,
  type EdgeRuntimeIdentityV1, type EdgeRuntimeOperationResultV1, type JsonValue,
} from "@ling-stack/contracts";

import { deviceCapabilityBindingDigest } from "./device-fabric-target-binding.js";
import { deviceGraphActionId, deviceGraphFingerprint } from "./device-graph-fingerprint.js";
import { deviceGraphAttemptId, DeviceTaskGraphError, type DeviceTaskGraphLeaseV1 } from "./device-task-graph.js";
import { sameTargetBinding, type DeviceTaskGraphTargetBindingResolverV1 } from "./device-task-graph-coordinator.js";
import { deviceGraphDispatchFingerprint, DeviceTaskGraphRuntimeError, DeviceTaskGraphRuntimeRouter } from "./device-task-graph-runtime.js";
import { edgeObservationDigest, edgeRuntimeEventStreamId } from "./edge-runtime-event-journal.js";
import type { EdgeRuntimeExecutor } from "./edge-runtime-executor.js";
import { SqliteDeviceEventStore } from "./storage/sqlite/device-event-store.js";
import type { DurableDeviceTaskGraphManager } from "./storage/sqlite/device-task-graph-store.js";

/** Edge operation and event identifiers are bounded to 128 characters, graph attempts to 256. */
export function edgeGraphOperationId(attemptId: string): string {
  return attemptId.length <= 128 ? attemptId : `operation.${deviceGraphFingerprint(attemptId)}`;
}

export interface EdgeGraphObservationRouterOptions {
  readonly graphs: DurableDeviceTaskGraphManager;
  readonly executor: EdgeRuntimeExecutor;
  readonly identity: EdgeRuntimeIdentityV1;
  readonly binding: EdgeBridgeBindingV1;
  readonly targetBinding: DeviceTaskGraphTargetBindingV1;
  readonly snapshot: DeviceCapabilitySnapshotV1;
  readonly capabilityId: string;
  /** Resolve current device grants and connection permission for the graph principal before and after I/O. */
  readonly resolveTargetBinding: DeviceTaskGraphTargetBindingResolverV1;
  readonly matchesReadback: (value: JsonValue) => boolean;
}

export interface LeasedEdgeObservationAssignment {
  readonly graph: DeviceTaskGraphV1;
  readonly node: DeviceTaskGraphNodeV1;
  readonly lease: DeviceTaskGraphLeaseV1;
  readonly routeRevision: string;
  readonly idempotencyKey: string;
}

/** The authenticated coordinator assigns a lease, while the Edge's independently approved graph supplies the work. */
export async function dispatchLeasedEdgeObservation(
  options: EdgeGraphObservationRouterOptions, assignment: LeasedEdgeObservationAssignment,
): Promise<DeviceTaskGraphDispatchReceiptV1> {
  const { graphs, identity, binding } = options;
  const { graph, node, lease, routeRevision, idempotencyKey } = structuredClone(assignment);
  if (!isDeviceTaskGraphV1(graph) || !isDeviceTaskGraphNodeV1(node) || !lease
    || graph.coordinatingHostKind !== "daemon" || graph.requestingPrincipal !== identity.ownerScope
    || !["planned", "running"].includes(graph.status) || !graph.nodeIds.includes(node.id)
    || node.kind !== "observation" || node.ownerKind !== "edge" || node.ownerId !== identity.runtimeId
    || node.capabilityId !== options.capabilityId || !node.targetBinding || !sameTargetBinding(node.targetBinding, options.targetBinding)
    || routeRevision !== binding.connectionRevision || idempotencyKey !== deviceGraphActionId(graph.id, node.id)) {
    throw new DeviceTaskGraphRuntimeError("invalid_route", "Edge assignment does not match the selected observation");
  }
  if (lease.graphId !== graph.id || lease.nodeId !== node.id || lease.ownerKind !== node.ownerKind || lease.ownerId !== node.ownerId
    || typeof lease.leaseId !== "string" || !lease.leaseId.trim() || lease.leaseId.length > 256
    || lease.attemptId !== deviceGraphAttemptId(graph.id, node.id, lease.leaseId)
    || !(node.status === "ready" && node.attemptId === undefined || node.status === "running" && node.attemptId === lease.attemptId)) {
    throw new DeviceTaskGraphError("lease_conflict", "Edge assignment does not identify the coordinator's leased attempt");
  }
  if (typeof lease.expiresAt !== "string" || !(Date.parse(lease.expiresAt) > Date.parse(graphs.now()))) {
    throw new DeviceTaskGraphError("lease_expired", "Coordinator observation lease is not current");
  }
  const local = graphs.get(graph.id);
  const approved = local.nodes.find(item => item.id === node.id);
  const fingerprint = deviceGraphDispatchFingerprint(node);
  // Status, revision and timestamps advance independently on each host.
  if (local.graph.id !== graph.id || local.graph.coordinatingHostKind !== graph.coordinatingHostKind
    || local.graph.coordinatingHostId !== graph.coordinatingHostId || local.graph.requestingPrincipal !== graph.requestingPrincipal
    || local.graph.goal !== graph.goal || !isDeepStrictEqual(local.graph.nodeIds, graph.nodeIds)
    || !isDeepStrictEqual(local.graph.edges, graph.edges) || !approved || deviceGraphDispatchFingerprint(approved) !== fingerprint) {
    throw new DeviceTaskGraphError("target_changed", "Edge assignment differs from the approved local graph");
  }
  const { router, resolve } = observationRoute(options, lease);
  const current = resolve(local.graph, approved);
  if (!isDeviceTaskGraphTargetBindingV1(current) || !sameTargetBinding(current, node.targetBinding)) {
    throw new DeviceTaskGraphError("target_changed", "Edge observation grant or target changed");
  }
  function readReceipt() {
    const receipt = graphs.dispatchJournal.get(idempotencyKey);
    if (!receipt) return undefined;
    const recorded = graphs.get(graph.id).nodes.find(item => item.id === node.id);
    if (receipt.actionId !== idempotencyKey || receipt.idempotencyKey !== idempotencyKey
      || receipt.graphId !== graph.id || receipt.nodeId !== node.id || receipt.fingerprint !== fingerprint
      || receipt.ownerKind !== node.ownerKind || receipt.ownerId !== node.ownerId || receipt.routeRevision !== routeRevision
      || receipt.leaseId !== lease.leaseId || receipt.attemptId !== lease.attemptId || recorded?.attemptId !== lease.attemptId
      || recorded.status !== (receipt.status === "pending" ? "running" : receipt.status)
      || !receipt.resultRefs.every(ref => recorded.resultRefs.includes(ref))) {
      throw new DeviceTaskGraphRuntimeError("idempotency_conflict", "Edge receipt belongs to a different dispatch");
    }
    return receipt;
  }
  const previous = readReceipt();
  if (previous) return previous;
  if (approved.status !== "ready" || approved.attemptId !== undefined) {
    throw new DeviceTaskGraphError("dependency_blocked", "Edge observation is not ready for dispatch");
  }
  try {
    await router.dispatchReady(graph.id, { onlyNodeId: node.id });
  } catch (error) {
    if (!(error instanceof DeviceTaskGraphError) || error.code !== "lease_expired") throw error;
    // A late bridge callback cannot complete the expired local lease.
    graphs.ready(graph.id);
  }
  const receipt = readReceipt();
  if (!receipt) throw new DeviceTaskGraphError("recovery_required", "No matching Edge observation receipt was committed");
  return receipt;
}

/** Route one pinned read capability. The executor journals its operation in the graph owner's SQLite database. */
export function createEdgeGraphObservationRouter(options: EdgeGraphObservationRouterOptions): DeviceTaskGraphRuntimeRouter {
  return observationRoute(options).router;
}

function observationRoute(options: EdgeGraphObservationRouterOptions, assigned?: DeviceTaskGraphLeaseV1) {
  const { graphs, executor, capabilityId, resolveTargetBinding, matchesReadback } = options;
  const identity = { ...options.identity };
  const binding = { ...options.binding };
  const target = { ...options.targetBinding };
  const { snapshot } = options;
  if (!isEdgeRuntimeIdentityV1(identity) || executor.runtimeId !== identity.runtimeId
    || !isEdgeBridgeBindingV1(binding) || !binding.active || binding.runtimeId !== identity.runtimeId
    || !isDeviceTaskGraphTargetBindingV1(target) || target.ownerScope !== identity.ownerScope
    || target.connectionId !== binding.bindingId || target.connectionRevision !== binding.connectionRevision
    || target.deviceId !== binding.deviceId || !isDeviceCapabilitySnapshotV1(snapshot)
    || snapshot.deviceId !== binding.deviceId || snapshot.snapshotId !== target.capabilitySnapshotId
    || snapshot.connectionRevision !== binding.connectionRevision) {
    throw new DeviceTaskGraphRuntimeError("invalid_route", "Edge observation identity, binding and capability snapshot must agree");
  }
  const selected = snapshot.capabilities.filter(item => item.id === capabilityId);
  const capability = selected[0];
  if (selected.length !== 1 || !capability || capability.sideEffect !== "read_only" || capability.approvalClass !== "allow"
    || target.capabilityDigest !== deviceCapabilityBindingDigest(snapshot, capability)) {
    throw new DeviceTaskGraphRuntimeError("invalid_route", "Edge observation requires the selected read-only capability");
  }
  const freshFrom = Date.parse(snapshot.observedAt);
  const freshUntil = Date.parse(snapshot.freshnessUntil);
  const { runtimeId } = identity;
  const events = new SqliteDeviceEventStore({ database: graphs.store.database });
  const streamId = edgeRuntimeEventStreamId(runtimeId);
  const resolve: DeviceTaskGraphTargetBindingResolverV1 = (graph, node) => {
    const at = Date.parse(graphs.now());
    if (graph.requestingPrincipal !== identity.ownerScope || node.kind !== "observation"
      || node.ownerKind !== "edge" || node.ownerId !== runtimeId || node.targetDeviceId !== binding.deviceId
      || node.capabilityId !== capabilityId || !node.targetBinding || !sameTargetBinding(node.targetBinding, target)
      || !(at >= freshFrom && at < freshUntil) || executor.processIdentity.status !== "ready"
      || (assigned && (graph.id !== assigned.graphId || node.id !== assigned.nodeId || at >= Date.parse(assigned.expiresAt)))) return undefined;
    const current = executor.manager.assertDispatchable(runtimeId, binding.bindingId, binding.connectionRevision);
    if (!isDeepStrictEqual(current.identity, identity) || current.revokedAt
      || !isDeepStrictEqual(current.bindings.find(item => item.bindingId === binding.bindingId), binding)) return undefined;
    return resolveTargetBinding(graph, node);
  };
  const router = new DeviceTaskGraphRuntimeRouter(graphs, {
    now: graphs.now, resolveTargetBinding: resolve, leaseId: assigned && (() => assigned.leaseId),
  });
  router.registerRoute({
    schemaVersion: "1.0", ownerKind: "edge", ownerId: runtimeId, routeRevision: binding.connectionRevision,
    status: "active", updatedAt: graphs.now(),
  }, {
    ownerKind: "edge", ownerId: runtimeId,
    async dispatch({ lease, idempotencyKey, node, routeRevision }) {
      // The coordinator runs target checks only for nodes carrying a binding.
      if (!node.targetBinding || !idempotencyKey || routeRevision !== binding.connectionRevision
        || (assigned && (lease.attemptId !== assigned.attemptId || lease.leaseId !== assigned.leaseId))) return { status: "unknown" };
      const cursor = events.getHead(streamId);
      if (!cursor) return { status: "unknown" };
      const operationId = edgeGraphOperationId(lease.attemptId);
      const payload = { capabilityId, capabilitySnapshotId: target.capabilitySnapshotId };
      const digest = edgeObservationDigest(identity, binding, idempotencyKey, payload);
      const operation = await executor.dispatch({
        kind: "observe", operationId, bindingId: binding.bindingId, deviceId: binding.deviceId,
        connectionRevision: binding.connectionRevision, idempotencyKey, payload,
      });
      // Expiry recovery closes the local node without attaching a late result. The event stays in the Edge journal.
      if (operation.operationId !== operationId || operation.runtimeId !== runtimeId
        || operation.runtimeEpoch !== identity.runtimeEpoch || !(Date.parse(lease.expiresAt) > Date.parse(graphs.now()))) {
        return { status: "unknown" };
      }
      const eventId = operationEvent(events, streamId, cursor, operation, binding, digest);
      if (!eventId) return { status: "unknown" };
      const resultRefs = [eventId];
      if (operation.status === "cancelled") return { status: "cancelled", resultRefs };
      if (operation.status === "rejected") return { status: "failed", resultRefs };
      if (operation.status !== "completed" || operation.errorCode || operation.result == null) return { status: "unknown", resultRefs };
      return { status: matchesReadback(operation.result) === true ? "verified" : "failed", resultRefs };
    },
  });
  return { router, resolve };
}

function operationEvent(
  events: SqliteDeviceEventStore, streamId: string, cursor: { generation: number; lastSequence: number },
  operation: EdgeRuntimeOperationResultV1, binding: EdgeBridgeBindingV1, digest: string,
): string | undefined {
  let after = cursor.lastSequence;
  for (;;) {
    const page = events.read(streamId, after);
    if (page.generation !== cursor.generation) return undefined;
    for (const event of page.events) {
      const data = event.payload;
      if (event.kind === "action_receipt" && event.streamId === streamId && event.generation === cursor.generation
        && event.sequence > cursor.lastSequence && event.attemptId === operation.operationId
        && event.ownerKind === "edge" && event.ownerId === operation.runtimeId
        && event.subjectKind === "runtime" && event.subjectId === operation.runtimeId
        && data && typeof data === "object" && "source" in data && data.source === "edge_runtime_operation"
        && data.operationKind === "observe" && data.operationId === operation.operationId && data.observationDigest === digest
        && data.leaseId === operation.leaseId && data.runtimeEpoch === operation.runtimeEpoch
        && data.bindingId === binding.bindingId && data.connectionRevision === binding.connectionRevision
        && data.deviceId === binding.deviceId && data.status === operation.status
        && data.journalHead === operation.journalHead) return event.eventId;
    }
    if (!page.hasMore) return undefined;
    after = page.nextSequence;
  }
}
