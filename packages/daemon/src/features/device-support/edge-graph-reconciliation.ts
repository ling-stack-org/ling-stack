import {
  isDeviceObservationV1, isDeviceTaskGraphReceiptReplicationEnvelopeV1, isDeviceTaskGraphTargetBindingV1,
  type DeviceObservationV1, type DeviceTaskGraphNodeV1,
} from "@ling-stack/contracts";
import {
  deviceGraphActionId, deviceGraphAttemptId, deviceGraphDispatchFingerprint, deviceGraphReceiptDigest,
  DeviceTaskGraphError, DeviceTaskGraphRuntimeRouter, sameTargetBinding,
  type DeviceTaskGraphTargetBindingResolverV1, type DurableDeviceTaskGraphManager,
} from "@ling-stack/core";

export interface EdgeGraphReconciliationOptions {
  readonly graphs: DurableDeviceTaskGraphManager;
  readonly graphId: string;
  readonly nodeId: string;
  readonly baseUrl: string;
  readonly managementToken: string;
  readonly resolveTargetBinding: DeviceTaskGraphTargetBindingResolverV1;
  /** Read the coordinator's saved independent observation, without issuing another owner command. */
  readonly readObservation: (attemptId: string) => DeviceObservationV1 | undefined;
  readonly matchesReadback: (node: DeviceTaskGraphNodeV1, observation: DeviceObservationV1) => boolean;
}

function unresolved(): never {
  throw new DeviceTaskGraphError("recovery_required", "The Edge receipt and current independent observation must match the original dispatch");
}

/** Explicit PC recovery of one lost read response. The Daemon rechecks the stored signature and current enrollment. */
export async function reconcileEdgeGraphObservation(options: EdgeGraphReconciliationOptions) {
  const { graphs, graphId, nodeId, resolveTargetBinding, readObservation, matchesReadback } = options;
  const actionId = deviceGraphActionId(graphId, nodeId);
  const endpoint = new URL(options.baseUrl);
  if (!["127.0.0.1", "[::1]"].includes(endpoint.hostname) || !["http:", "https:"].includes(endpoint.protocol)
    || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || !/^\/device-support\/?$/.test(endpoint.pathname)
    || !options.managementToken.trim()) unresolved();
  endpoint.pathname = "/device-support/task-graph/receipts/read";
  const response = await fetch(endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: { "content-type": "application/json", authorization: `Bearer ${options.managementToken}` },
    body: JSON.stringify({ actionId }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    unresolved();
  }
  const proof: unknown = await response.json();
  if (!proof || typeof proof !== "object" || !("envelope" in proof) || !("verifiedAt" in proof)
    || typeof proof.verifiedAt !== "string" || !("ownerScope" in proof) || !("bindingId" in proof) || !("deviceId" in proof)) unresolved();
  const { envelope, ownerScope, bindingId, deviceId } = proof;
  const verifiedAt = Date.parse(proof.verifiedAt);
  if (!isDeviceTaskGraphReceiptReplicationEnvelopeV1(envelope) || envelope.sourceOwnerKind !== "edge"
    || envelope.targetOwnerKind !== "daemon") unresolved();
  const remote = envelope.receipt;
  if (remote.status !== "verified" || !remote.resultRefs.length || remote.actionId !== actionId
    || remote.idempotencyKey !== actionId || remote.graphId !== graphId || remote.nodeId !== nodeId
    || !remote.leaseId || remote.attemptId !== deviceGraphAttemptId(graphId, nodeId, remote.leaseId)
    || !remote.completedAt || !(Date.parse(remote.issuedAt) <= Date.parse(remote.completedAt)
      && Date.parse(remote.completedAt) <= Date.parse(envelope.issuedAt))) unresolved();

  const db = graphs.store.database;
  db.exec("BEGIN IMMEDIATE");
  try {
    const { graph, nodes } = graphs.get(graphId);
    const node = nodes.find(item => item.id === nodeId);
    const intent = graphs.dispatchJournal.get(actionId);
    if (graph.coordinatingHostKind !== "daemon" || graph.coordinatingHostId !== envelope.targetOwnerId
      || node?.kind !== "observation" || node.status !== "unknown" || node.ownerKind !== "edge"
      || node.ownerId !== remote.ownerId || node.attemptId !== remote.attemptId
      || !node.targetBinding?.capabilityDigest || node.targetBinding.ownerScope !== graph.requestingPrincipal
      || ownerScope !== graph.requestingPrincipal || bindingId !== node.targetBinding.connectionId || deviceId !== node.targetDeviceId
      || node.targetBinding.connectionRevision !== remote.routeRevision || deviceGraphDispatchFingerprint(node) !== remote.fingerprint
      || !intent || !["pending", "unknown"].includes(intent.status) || intent.actionId !== actionId
      || intent.graphId !== graphId || intent.nodeId !== nodeId || intent.ownerKind !== "edge" || intent.ownerId !== node.ownerId
      || intent.attemptId !== remote.attemptId || intent.leaseId !== remote.leaseId || intent.idempotencyKey !== actionId
      || intent.fingerprint !== remote.fingerprint || intent.routeRevision !== remote.routeRevision) unresolved();
    const current = resolveTargetBinding(graph, node);
    if (!isDeviceTaskGraphTargetBindingV1(current) || !sameTargetBinding(node.targetBinding, current)) unresolved();
    const observation = readObservation(remote.attemptId);
    const now = Date.parse(graphs.now());
    if (!isDeviceObservationV1(observation) || observation.quality !== "good" || observation.subjectId !== node.targetDeviceId
      || observation.source !== node.capabilityId || !observation.provenance.includes(remote.attemptId)
      || !observation.provenance.includes(remote.routeRevision) || remote.resultRefs.includes(observation.id)
      // Compare the PC readback with the local Daemon's proof commit, independent of the Edge clock.
      || !(Date.parse(intent.issuedAt) <= verifiedAt && verifiedAt <= Date.parse(observation.observedAt)
        && Date.parse(observation.observedAt) <= Date.parse(observation.receivedAt)
        && Date.parse(observation.receivedAt) <= now && now < Date.parse(observation.freshnessUntil))
      || matchesReadback(node, observation) !== true) unresolved();
    const router = new DeviceTaskGraphRuntimeRouter(graphs, { now: graphs.now });
    const result = router.reconcileUnknown(graphId, nodeId, "verified", [
      ...remote.resultRefs, observation.id, `edge-receipt:${deviceGraphReceiptDigest(envelope)}`,
    ]);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
