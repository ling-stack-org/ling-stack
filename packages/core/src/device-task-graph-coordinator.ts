import { deviceGraphActionId } from "./device-graph-fingerprint.js";
import { randomUUID } from "node:crypto";
import {
  isDeviceTaskGraphTargetBindingV1,
  type DeviceGraphOwnerKindV1,
  type DeviceTaskGraphNodeV1,
  type DeviceTaskGraphNodeStatusV1,
  type DeviceTaskGraphTargetBindingV1,
  type DeviceTaskGraphV1,
} from "@ling-stack/contracts";

import {
  DeviceTaskGraphError,
  type DeviceTaskGraphLeaseV1,
  type DeviceTaskGraphRecordV1,
} from "./device-task-graph.js";

export interface DeviceTaskGraphExecutorV1 {
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  dispatch(input: {
    readonly node: DeviceTaskGraphNodeV1;
    readonly lease: DeviceTaskGraphLeaseV1;
    /** Stable action identity used by cross-runtime idempotency journals. */
    readonly idempotencyKey?: string;
    /** Route revision observed before the owner call started. */
    readonly routeRevision?: string;
  }): Promise<DeviceTaskGraphExecutionOutcomeV1>;
  cancel?(input: {
    readonly node: DeviceTaskGraphNodeV1;
    readonly lease: DeviceTaskGraphLeaseV1;
    readonly idempotencyKey?: string;
    readonly routeRevision?: string;
  }): Promise<DeviceTaskGraphCancellationOutcomeV1>;
}

export type DeviceTaskGraphExecutionOutcomeV1 = {
  readonly status: Extract<DeviceTaskGraphNodeStatusV1, "verified" | "partial" | "failed" | "unknown" | "cancelled">;
  readonly resultRefs?: readonly string[];
};

/** A cancellation may race an already committed owner result. */
export type DeviceTaskGraphCancellationOutcomeV1 = DeviceTaskGraphExecutionOutcomeV1;

export type DeviceTaskGraphTargetBindingResolverV1 = (
  graph: DeviceTaskGraphV1,
  node: DeviceTaskGraphNodeV1,
) => DeviceTaskGraphTargetBindingV1 | undefined;

export interface DeviceTaskGraphCoordinatorOptionsV1 {
  readonly resolveTargetBinding?: DeviceTaskGraphTargetBindingResolverV1;
  /** Wrap fenced owner calls with routing and receipt handling. */
  readonly wrapExecutor?: (executor: DeviceTaskGraphExecutorV1) => DeviceTaskGraphExecutorV1;
  readonly leaseId?: (graphId: string, nodeId: string, owner: DeviceTaskGraphExecutorV1) => string;
}

export interface DeviceTaskGraphDispatchReportV1 {
  readonly graph: DeviceTaskGraphRecordV1;
  readonly dispatchedNodeIds: readonly string[];
  readonly skippedNodeIds: readonly string[];
}

export interface DeviceTaskGraphDispatchOptionsV1 {
  /** A delegated lease selects exactly one node among otherwise ready siblings. */
  readonly onlyNodeId?: string;
  /** Restrict one dispatch pass to the first ready nodes in graph order. */
  readonly maxNodes?: number;
}

/**
 * Coordinates ready graph nodes with the runtime that owns each node. The
 * executor returns a typed terminal outcome; an exception leaves the lease
 * running so expiry recovery can mark the effect unknown.
 */
export class DeviceTaskGraphCoordinator {
  readonly #manager: DeviceTaskGraphCoordinatorManagerV1;
  readonly #options: DeviceTaskGraphCoordinatorOptionsV1;
  readonly #leaseId: (graphId: string, nodeId: string, owner: DeviceTaskGraphExecutorV1) => string;

  constructor(manager: DeviceTaskGraphCoordinatorManagerV1, options: DeviceTaskGraphCoordinatorOptionsV1 = {}) {
    this.#manager = manager;
    this.#options = options;
    this.#leaseId = options.leaseId ?? (() => randomUUID());
  }

  async dispatchReady(
    graphId: string,
    executors: readonly DeviceTaskGraphExecutorV1[],
    options: DeviceTaskGraphDispatchOptionsV1 = {},
  ): Promise<DeviceTaskGraphDispatchReportV1> {
    if (options.maxNodes !== undefined
      && (!Number.isSafeInteger(options.maxNodes) || options.maxNodes <= 0)) {
      throw new DeviceTaskGraphError("invalid_transition", "dispatch node limit must be a positive integer");
    }
    const byOwner = new Map<string, DeviceTaskGraphExecutorV1>();
    for (const executor of executors) {
      const key = ownerKey(executor.ownerKind, executor.ownerId);
      if (byOwner.has(key)) throw new DeviceTaskGraphError("invalid_transition", `duplicate executor owner: ${executor.ownerKind}/${executor.ownerId}`);
      byOwner.set(key, this.prepareExecutor(graphId, executor));
    }
    const allReady = this.#manager.ready(graphId)
      .filter(node => options.onlyNodeId === undefined || node.id === options.onlyNodeId);
    const ready = options.maxNodes === undefined ? allReady : allReady.slice(0, options.maxNodes);
    const dispatchedNodeIds: string[] = [];
    const skippedNodeIds: string[] = [];
    for (const node of ready) {
      const executor = byOwner.get(ownerKey(node.ownerKind, node.ownerId));
      if (!executor) {
        skippedNodeIds.push(node.id);
        continue;
      }
      let lease: DeviceTaskGraphLeaseV1;
      try {
        lease = this.#manager.acquire(graphId, node.id, executor.ownerKind, executor.ownerId, this.#leaseId(graphId, node.id, executor));
      } catch (error) {
        // Another dispatcher can claim later siblings while an earlier owner call is in flight.
        if (!(error instanceof DeviceTaskGraphError) || error.code !== "dependency_blocked") throw error;
        skippedNodeIds.push(node.id);
        continue;
      }
      const idempotencyKey = deviceGraphActionId(graphId, node.id);
      const outcome = await executor.dispatch({ node, lease, idempotencyKey });
      validateOutcome(outcome);
      try {
        this.#manager.complete(graphId, node.id, lease.leaseId, outcome.status, outcome.resultRefs ?? []);
      } catch (error) {
        // Expiry, cancellation or a competing owner response may have already settled this lease.
        if (error instanceof DeviceTaskGraphError && error.code === "lease_expired") {
          const current = this.#manager.get(graphId).nodes.find(candidate => candidate.id === node.id);
          if (current?.attemptId === lease.attemptId && current.status !== "running") {
            skippedNodeIds.push(node.id);
            continue;
          }
        }
        throw error;
      }
      dispatchedNodeIds.push(node.id);
    }
    return { graph: this.#manager.get(graphId), dispatchedNodeIds, skippedNodeIds };
  }

  async cancelRunning(
    graphId: string,
    nodeId: string,
    executor: DeviceTaskGraphExecutorV1,
  ): Promise<DeviceTaskGraphRecordV1> {
    const current = this.#manager.get(graphId);
    const node = current.nodes.find((candidate) => candidate.id === nodeId);
    const lease = current.leases.find((candidate) => candidate.nodeId === nodeId);
    if (!node || !lease) throw new DeviceTaskGraphError("lease_expired", `running node lease is missing: ${nodeId}`);
    if (node.ownerKind !== executor.ownerKind || node.ownerId !== executor.ownerId) {
      throw new DeviceTaskGraphError("lease_conflict", `cancellation owner does not match node owner: ${nodeId}`);
    }
    const owner = this.prepareExecutor(graphId, executor);
    if (!owner.cancel) throw new DeviceTaskGraphError("invalid_transition", `executor cannot cancel node: ${nodeId}`);
    const outcome = await owner.cancel({ node, lease, idempotencyKey: `${deviceGraphActionId(graphId, nodeId)}:cancel` });
    validateOutcome(outcome);
    const latest = this.#manager.get(graphId);
    const settled = latest.nodes.find(candidate => candidate.id === nodeId);
    if (settled?.attemptId === lease.attemptId && settled.status !== "running") return latest;
    if (outcome.status === "cancelled") return this.#manager.cancel(graphId, nodeId, lease.leaseId, outcome.resultRefs ?? []);
    return this.#manager.complete(graphId, nodeId, lease.leaseId, outcome.status, outcome.resultRefs ?? []);
  }

  private prepareExecutor(graphId: string, executor: DeviceTaskGraphExecutorV1): DeviceTaskGraphExecutorV1 {
    const guard = async <T extends DeviceTaskGraphExecutionOutcomeV1 | DeviceTaskGraphCancellationOutcomeV1>(
      node: DeviceTaskGraphNodeV1,
      invoke: () => Promise<T>,
    ): Promise<T | { status: "unknown"; resultRefs?: readonly string[] }> => {
      if (!node.targetBinding) return invoke();
      const selected = { ...node.targetBinding };
      const selectedNode = structuredClone(node);
      const isCurrent = () => {
        const current = this.#options.resolveTargetBinding?.(this.#manager.get(graphId).graph, selectedNode);
        return isDeviceTaskGraphTargetBindingV1(current) && sameTargetBinding(selected, current);
      };
      if (!isCurrent()) return { status: "unknown" };
      const outcome = await invoke();
      return isCurrent() ? outcome : { status: "unknown", resultRefs: outcome.resultRefs };
    };
    const cancel = executor.cancel?.bind(executor);
    const fenced: DeviceTaskGraphExecutorV1 = {
      ownerKind: executor.ownerKind,
      ownerId: executor.ownerId,
      dispatch: input => guard(input.node, () => executor.dispatch(input)),
      cancel: cancel && (input => guard(input.node, () => cancel(input))),
    };
    return this.#options.wrapExecutor?.(fenced) ?? fenced;
  }

  retryUnknown(graphId: string, nodeId: string, recoveryEvidenceRef: string): DeviceTaskGraphRecordV1 {
    return this.#manager.retryUnknown(graphId, nodeId, recoveryEvidenceRef);
  }
}

export interface DeviceTaskGraphCoordinatorManagerV1 {
  ready(graphId: string): readonly DeviceTaskGraphNodeV1[];
  acquire(graphId: string, nodeId: string, ownerKind: DeviceGraphOwnerKindV1, ownerId: string, leaseId: string): DeviceTaskGraphLeaseV1;
  complete(graphId: string, nodeId: string, leaseId: string, status: Exclude<DeviceTaskGraphNodeStatusV1, "planned" | "ready" | "running">, resultRefs?: readonly string[]): DeviceTaskGraphRecordV1;
  reconcileUnknown(graphId: string, nodeId: string, status: Extract<DeviceTaskGraphNodeStatusV1, "verified" | "partial" | "failed" | "cancelled">, resultRefs?: readonly string[]): DeviceTaskGraphRecordV1;
  cancel(graphId: string, nodeId: string, leaseId?: string, resultRefs?: readonly string[]): DeviceTaskGraphRecordV1;
  retryUnknown(graphId: string, nodeId: string, recoveryEvidenceRef: string): DeviceTaskGraphRecordV1;
  get(graphId: string): DeviceTaskGraphRecordV1;
}

export function sameTargetBinding(selected: DeviceTaskGraphTargetBindingV1, current: DeviceTaskGraphTargetBindingV1): boolean {
  return selected.deviceId === current.deviceId && selected.ownerScope === current.ownerScope
    && selected.identityRevision === current.identityRevision && selected.topologyRevision === current.topologyRevision
    && selected.lifecycleRevision === current.lifecycleRevision
    && selected.componentId === current.componentId && selected.componentRevision === current.componentRevision
    && selected.connectionId === current.connectionId && selected.connectionRevision === current.connectionRevision
    && selected.capabilitySnapshotId === current.capabilitySnapshotId && selected.capabilityDigest === current.capabilityDigest
    && selected.profileRevision === current.profileRevision
    && selected.authorizationRevision === current.authorizationRevision;
}

function ownerKey(ownerKind: DeviceGraphOwnerKindV1, ownerId: string): string {
  return `${ownerKind}\u0000${ownerId}`;
}

function validateOutcome(outcome: DeviceTaskGraphExecutionOutcomeV1): void {
  if (!outcome || !["verified", "partial", "failed", "unknown", "cancelled"].includes(outcome.status)) {
    throw new DeviceTaskGraphError("invalid_transition", "executor returned an invalid graph outcome");
  }
  if (outcome.resultRefs !== undefined
    && (new Set(outcome.resultRefs).size !== outcome.resultRefs.length
      || outcome.resultRefs.some((value) => typeof value !== "string" || value.length === 0 || value.length > 512))) {
    throw new DeviceTaskGraphError("invalid_transition", "executor result references are invalid");
  }
}
