import {
  isDeviceTaskGraphNodeV1,
  isDeviceTaskGraphResultV1,
  isDeviceTaskGraphV1,
  type DeviceGraphOwnerKindV1,
  type DeviceTaskGraphNodeStatusV1,
  type DeviceTaskGraphNodeV1,
  type DeviceTaskGraphResultV1,
  type DeviceTaskGraphV1,
} from "@ling-stack/contracts";

import { deviceGraphFingerprint } from "./device-graph-fingerprint.js";

export function deviceGraphAttemptId(graphId: string, nodeId: string, leaseId: string): string {
  const composite = `${graphId}:${nodeId}:${leaseId}`;
  return composite.length <= 256 ? composite : `attempt.${deviceGraphFingerprint([graphId, nodeId, leaseId])}`;
}

export interface DeviceTaskGraphLeaseV1 {
  readonly graphId: string;
  readonly nodeId: string;
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  readonly leaseId: string;
  readonly attemptId: string;
  readonly expiresAt: string;
}

export interface DeviceTaskGraphRecordV1 {
  readonly graph: DeviceTaskGraphV1;
  readonly nodes: readonly DeviceTaskGraphNodeV1[];
  readonly leases: readonly DeviceTaskGraphLeaseV1[];
}

export interface DeviceTaskGraphManagerOptions {
  readonly now?: () => string;
  readonly leaseDurationMs?: number;
}

export type DeviceTaskGraphErrorCode =
  | "invalid_graph"
  | "not_found"
  | "revision_conflict"
  | "invalid_transition"
  | "lease_conflict"
  | "lease_expired"
  | "dependency_blocked"
  | "target_changed"
  | "recovery_required";

export class DeviceTaskGraphError extends Error {
  constructor(readonly code: DeviceTaskGraphErrorCode, message: string) {
    super(message);
    this.name = "DeviceTaskGraphError";
  }
}

interface MutableGraphRecord {
  graph: DeviceTaskGraphV1;
  nodes: Map<string, DeviceTaskGraphNodeV1>;
  leases: Map<string, DeviceTaskGraphLeaseV1>;
}

const TERMINAL_STATUSES: ReadonlySet<DeviceTaskGraphNodeStatusV1> = new Set([
  "verified",
  "partial",
  "failed",
  "unknown",
  "cancelled",
]);

const isTerminal = (status: DeviceTaskGraphNodeStatusV1): boolean => TERMINAL_STATUSES.has(status);

export class DeviceTaskGraphManager {
  readonly now: () => string;
  readonly leaseDurationMs: number;
  readonly #records = new Map<string, MutableGraphRecord>();

  constructor(options: DeviceTaskGraphManagerOptions = {}) {
    this.now = options.now ?? (() => new Date().toISOString());
    this.leaseDurationMs = options.leaseDurationMs ?? 30_000;
    if (!Number.isSafeInteger(this.leaseDurationMs) || this.leaseDurationMs <= 0) {
      throw new DeviceTaskGraphError("invalid_graph", "lease duration must be a positive integer");
    }
  }

  create(graph: DeviceTaskGraphV1, nodes: readonly DeviceTaskGraphNodeV1[]): DeviceTaskGraphRecordV1 {
    if (!isDeviceTaskGraphV1(graph) || this.#records.has(graph.id)) {
      throw new DeviceTaskGraphError("invalid_graph", "graph is invalid or already exists");
    }
    const nodeMap = new Map<string, DeviceTaskGraphNodeV1>();
    for (const node of nodes) {
      if (!isDeviceTaskGraphNodeV1(node) || nodeMap.has(node.id) || node.status !== "planned") {
        throw new DeviceTaskGraphError("invalid_graph", "graph node is invalid or not planned");
      }
      nodeMap.set(node.id, structuredClone(node));
    }
    if (nodeMap.size !== graph.nodeIds.length || graph.nodeIds.some((id) => !nodeMap.has(id))) {
      throw new DeviceTaskGraphError("invalid_graph", "graph node ids do not match the node records");
    }
    for (const node of nodeMap.values()) {
      if (node.dependencyNodeIds.some((dependencyId) => !nodeMap.has(dependencyId) || dependencyId === node.id)) {
        throw new DeviceTaskGraphError("invalid_graph", "graph node dependency is unknown or self-referential");
      }
    }
    const record: MutableGraphRecord = {
      graph: { ...structuredClone(graph), status: "planned", updatedAt: this.now() },
      nodes: nodeMap,
      leases: new Map(),
    };
    this.#records.set(graph.id, record);
    this.refresh(record);
    return this.snapshot(record);
  }

  /** Restore a validated durable record without replaying its prior transitions. */
  restore(recordValue: DeviceTaskGraphRecordV1): DeviceTaskGraphRecordV1 {
    assertGraphRecord(recordValue);
    if (this.#records.has(recordValue.graph.id)) {
      throw new DeviceTaskGraphError("invalid_graph", "graph is already loaded");
    }
    this.#records.set(recordValue.graph.id, {
      graph: structuredClone(recordValue.graph),
      nodes: new Map(recordValue.nodes.map(node => [node.id, structuredClone(node)])),
      leases: new Map(recordValue.leases.map(lease => [lease.nodeId, { ...lease }])),
    });
    return this.snapshot(this.require(recordValue.graph.id));
  }

  get(graphId: string): DeviceTaskGraphRecordV1 {
    return this.snapshot(this.require(graphId));
  }

  ready(graphId: string): readonly DeviceTaskGraphNodeV1[] {
    const record = this.require(graphId);
    this.expireLeases(record);
    this.refresh(record);
    return [...record.nodes.values()].filter((node) => node.status === "ready").map(node => structuredClone(node));
  }

  acquire(
    graphId: string,
    nodeId: string,
    ownerKind: DeviceGraphOwnerKindV1,
    ownerId: string,
    leaseId: string,
  ): DeviceTaskGraphLeaseV1 {
    const record = this.require(graphId);
    this.expireLeases(record);
    this.refresh(record);
    const node = this.requireNode(record, nodeId);
    if (node.ownerKind !== ownerKind || node.ownerId !== ownerId) {
      throw new DeviceTaskGraphError("lease_conflict", "node owner does not match the requested lease");
    }
    if (node.status !== "ready") {
      throw new DeviceTaskGraphError("dependency_blocked", `node is not ready: ${nodeId}`);
    }
    if (record.leases.has(nodeId)) {
      throw new DeviceTaskGraphError("lease_conflict", `node already has an active lease: ${nodeId}`);
    }
    const attemptId = deviceGraphAttemptId(graphId, nodeId, leaseId);
    const lease: DeviceTaskGraphLeaseV1 = {
      graphId,
      nodeId,
      ownerKind,
      ownerId,
      leaseId,
      attemptId,
      expiresAt: new Date(Date.parse(this.now()) + this.leaseDurationMs).toISOString(),
    };
    record.leases.set(nodeId, lease);
    record.nodes.set(nodeId, { ...node, status: "running", attemptId, revision: nextRevision(node.revision) });
    this.refresh(record);
    return { ...lease };
  }

  complete(
    graphId: string,
    nodeId: string,
    leaseId: string,
    status: Exclude<DeviceTaskGraphNodeStatusV1, "planned" | "ready" | "running">,
    resultRefs: readonly string[] = [],
  ): DeviceTaskGraphRecordV1 {
    const record = this.require(graphId);
    this.expireLeases(record);
    const node = this.requireNode(record, nodeId);
    const lease = record.leases.get(nodeId);
    if (!lease || lease.leaseId !== leaseId) {
      throw new DeviceTaskGraphError("lease_expired", `node lease is missing or expired: ${nodeId}`);
    }
    if (node.status !== "running") {
      throw new DeviceTaskGraphError("invalid_transition", `node is not running: ${nodeId}`);
    }
    if (!validResultRefs(resultRefs)) {
      throw new DeviceTaskGraphError("invalid_transition", "result references must be unique and non-empty");
    }
    record.leases.delete(nodeId);
    record.nodes.set(nodeId, { ...node, status, resultRefs: [...new Set([...node.resultRefs, ...resultRefs])], revision: nextRevision(node.revision) });
    this.refresh(record);
    return this.snapshot(record);
  }

  reconcileUnknown(
    graphId: string,
    nodeId: string,
    status: Extract<DeviceTaskGraphNodeStatusV1, "verified" | "partial" | "failed" | "cancelled">,
    resultRefs: readonly string[] = [],
  ): DeviceTaskGraphRecordV1 {
    const record = this.require(graphId);
    const node = this.requireNode(record, nodeId);
    if (node.status !== "unknown") {
      throw new DeviceTaskGraphError("invalid_transition", `node is not unknown: ${nodeId}`);
    }
    if (!validResultRefs(resultRefs)) {
      throw new DeviceTaskGraphError("invalid_transition", "result references must be unique and non-empty");
    }
    if (record.leases.has(nodeId)) record.leases.delete(nodeId);
    record.nodes.set(nodeId, { ...node, status, resultRefs: [...new Set([...node.resultRefs, ...resultRefs])], revision: nextRevision(node.revision) });
    this.refresh(record);
    return this.snapshot(record);
  }

  /** Put an unknown node back in the ready queue after explicit recovery evidence. */
  retryUnknown(
    graphId: string,
    nodeId: string,
    recoveryEvidenceRef: string,
  ): DeviceTaskGraphRecordV1 {
    const record = this.require(graphId);
    const node = this.requireNode(record, nodeId);
    if (node.status !== "unknown") {
      throw new DeviceTaskGraphError("invalid_transition", `node is not unknown: ${nodeId}`);
    }
    if (!validResultRefs([recoveryEvidenceRef])) {
      throw new DeviceTaskGraphError("recovery_required", "unknown retry requires a non-empty recovery evidence reference");
    }
    if (record.leases.has(nodeId)) record.leases.delete(nodeId);
    record.nodes.set(nodeId, {
      ...node,
      status: "ready",
      attemptId: undefined,
      resultRefs: [...new Set([...node.resultRefs, recoveryEvidenceRef])],
      revision: nextRevision(node.revision),
    });
    this.refresh(record);
    return this.snapshot(record);
  }

  /** Cancel a planned/ready node, or a running node after its owner releases the lease. */
  cancel(
    graphId: string,
    nodeId: string,
    leaseId?: string,
    resultRefs: readonly string[] = [],
  ): DeviceTaskGraphRecordV1 {
    const record = this.require(graphId);
    this.expireLeases(record);
    const node = this.requireNode(record, nodeId);
    const lease = record.leases.get(nodeId);
    if (node.status === "running") {
      if (!lease || lease.leaseId !== leaseId) {
        throw new DeviceTaskGraphError("lease_expired", `running node cancellation requires its active lease: ${nodeId}`);
      }
      record.leases.delete(nodeId);
    } else if (node.status !== "planned" && node.status !== "ready") {
      throw new DeviceTaskGraphError("invalid_transition", `node cannot be cancelled from ${node.status}: ${nodeId}`);
    } else if (leaseId !== undefined) {
      throw new DeviceTaskGraphError("lease_conflict", `non-running node cannot use a lease: ${nodeId}`);
    }
    if (!validResultRefs(resultRefs)) {
      throw new DeviceTaskGraphError("invalid_transition", "result references must be unique and non-empty");
    }
    record.nodes.set(nodeId, {
      ...node,
      status: "cancelled",
      resultRefs: [...new Set([...node.resultRefs, ...resultRefs])],
      revision: nextRevision(node.revision),
    });
    this.refresh(record);
    return this.snapshot(record);
  }

  assertTarget(graphId: string, nodeId: string, targetDeviceId: string): DeviceTaskGraphNodeV1 {
    const node = this.requireNode(this.require(graphId), nodeId);
    if (node.targetDeviceId !== targetDeviceId) {
      throw new DeviceTaskGraphError("target_changed", `node target changed: ${nodeId}`);
    }
    return structuredClone(node);
  }

  result(graphId: string): DeviceTaskGraphResultV1 {
    const record = this.require(graphId);
    this.expireLeases(record);
    this.refresh(record);
    const nodes = [...record.nodes.values()];
    if (nodes.some((node) => !isTerminal(node.status))
      && !nodes.some((node) => node.status === "unknown" || node.status === "failed" || node.status === "partial")) {
      throw new DeviceTaskGraphError("invalid_transition", "graph has unfinished nodes");
    }
    const verifiedNodeIds = nodes.filter((node) => node.status === "verified").map((node) => node.id);
    const completedNodeIds = nodes.filter((node) => node.status === "verified" || node.status === "partial").map((node) => node.id);
    const failedNodeIds = nodes.filter((node) => node.status === "failed").map((node) => node.id);
    const unknownNodeIds = nodes.filter((node) => node.status === "unknown").map((node) => node.id);
    const evidenceRefs = [...new Set(nodes.flatMap((node) => node.resultRefs))];
    const status = unknownNodeIds.length > 0
      ? "unknown"
      : failedNodeIds.length > 0
        ? "failed"
        : nodes.some((node) => node.status === "partial")
          ? "partial"
          : nodes.every((node) => node.status === "verified")
            ? "succeeded"
            : "cancelled";
    const result: DeviceTaskGraphResultV1 = {
      schemaVersion: "1.0",
      graphId,
      revision: record.graph.revision,
      status,
      verifiedNodeIds,
      completedNodeIds,
      failedNodeIds,
      unknownNodeIds,
      evidenceRefs,
      reason: status === "unknown" ? "one or more node effects require reconciliation" : undefined,
    };
    if (!isDeviceTaskGraphResultV1(result, record.graph)) {
      throw new DeviceTaskGraphError("invalid_graph", "graph result failed contract validation");
    }
    return result;
  }

  private require(graphId: string): MutableGraphRecord {
    const record = this.#records.get(graphId);
    if (!record) throw new DeviceTaskGraphError("not_found", `graph not found: ${graphId}`);
    return record;
  }

  private requireNode(record: MutableGraphRecord, nodeId: string): DeviceTaskGraphNodeV1 {
    const node = record.nodes.get(nodeId);
    if (!node) throw new DeviceTaskGraphError("not_found", `graph node not found: ${nodeId}`);
    return node;
  }

  private refresh(record: MutableGraphRecord): void {
    let nodeStatusChanged = false;
    for (const node of record.nodes.values()) {
      if (node.status !== "planned" && node.status !== "ready") continue;
      if (node.status === "planned" && this.dependenciesSatisfied(record, node)) {
        record.nodes.set(node.id, { ...node, status: "ready" });
        nodeStatusChanged = true;
      }
    }
    const statuses = [...record.nodes.values()].map((node) => node.status);
    const graphStatus = statuses.includes("running") || statuses.includes("ready") || statuses.includes("planned")
      ? statuses.some((status) => status === "running") ? "running" : "planned"
      : statuses.includes("unknown")
        ? "unknown"
        : statuses.includes("failed")
          ? "failed"
          : statuses.includes("partial")
            ? "partial"
            : statuses.every((status) => status === "verified")
              ? "succeeded"
              : "cancelled";
    if (!nodeStatusChanged && graphStatus === record.graph.status) return;
    record.graph = { ...record.graph, revision: nextRevision(record.graph.revision), status: graphStatus, updatedAt: this.now() };
  }

  private dependenciesSatisfied(record: MutableGraphRecord, node: DeviceTaskGraphNodeV1): boolean {
    return node.dependencyNodeIds.every((dependencyId) => {
      const dependency = record.nodes.get(dependencyId);
      if (!dependency) return false;
      const edge = record.graph.edges.find((candidate) => candidate.fromNodeId === dependencyId && candidate.toNodeId === node.id);
      if (!edge) return dependency.status === "verified";
      if (edge.predicate === "verified" || edge.predicate === "succeeded") return dependency.status === "verified";
      if (edge.predicate === "completed" || edge.predicate === "always") return isTerminal(dependency.status);
      return dependency.status === "verified";
    });
  }

  private expireLeases(record: MutableGraphRecord): void {
    const now = Date.parse(this.now());
    for (const [nodeId, lease] of record.leases) {
      if (Date.parse(lease.expiresAt) > now) continue;
      const node = record.nodes.get(nodeId);
      if (node?.status === "running") {
        record.nodes.set(nodeId, { ...node, status: "unknown", revision: nextRevision(node.revision) });
      }
      record.leases.delete(nodeId);
    }
  }

  private snapshot(record: MutableGraphRecord): DeviceTaskGraphRecordV1 {
    return structuredClone({
      graph: record.graph,
      nodes: [...record.nodes.values()],
      leases: [...record.leases.values()],
    });
  }
}

function nextRevision(revision: string): string {
  const numeric = Number(revision);
  return Number.isSafeInteger(numeric) && numeric >= 0 ? String(numeric + 1) : `${revision}:next`;
}

function validResultRefs(values: readonly string[]): boolean {
  return new Set(values).size === values.length
    && values.every((value) => value.length > 0 && value.length <= 512);
}

function assertGraphRecord(record: DeviceTaskGraphRecordV1): void {
  if (!record || !isDeviceTaskGraphV1(record.graph)) {
    throw new DeviceTaskGraphError("invalid_graph", "graph record is invalid");
  }
  const nodeIds = new Set(record.graph.nodeIds);
  if (record.nodes.length !== nodeIds.size
    || record.nodes.some(node => !isDeviceTaskGraphNodeV1(node) || !nodeIds.has(node.id))
    || new Set(record.nodes.map(node => node.id)).size !== record.nodes.length) {
    throw new DeviceTaskGraphError("invalid_graph", "graph record nodes are invalid");
  }
  const nodes = new Map(record.nodes.map(node => [node.id, node]));
  if (record.nodes.some(node => node.dependencyNodeIds.some(dependencyId => !nodes.has(dependencyId) || dependencyId === node.id))) {
    throw new DeviceTaskGraphError("invalid_graph", "graph record dependency is unknown or self-referential");
  }
  const leases = new Set<string>();
  for (const lease of record.leases) {
    if (leases.has(lease.nodeId)
      || lease.graphId !== record.graph.id
      || !boundedString(lease.graphId)
      || !boundedString(lease.nodeId)
      || !boundedString(lease.ownerId)
      || !boundedString(lease.leaseId)
      || !boundedString(lease.attemptId)
      || !isoTimestamp(lease.expiresAt)) {
      throw new DeviceTaskGraphError("invalid_graph", "graph record lease is invalid");
    }
    const node = nodes.get(lease.nodeId);
    if (!node || node.status !== "running" || node.ownerKind !== lease.ownerKind || node.ownerId !== lease.ownerId || node.attemptId !== lease.attemptId) {
      throw new DeviceTaskGraphError("invalid_graph", "graph record lease does not match its node");
    }
    leases.add(lease.nodeId);
  }
}

function boundedString(value: unknown, max = 1024): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

function isoTimestamp(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}
