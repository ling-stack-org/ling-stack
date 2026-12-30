import { deviceGraphActionId, deviceGraphFingerprint } from "./device-graph-fingerprint.js";

import {
  isDeviceTaskGraphDispatchReceiptV1,
  isDeviceTaskGraphRuntimeRouteV1,
  isDeviceTaskGraphTargetBindingV1,
  type DeviceTaskGraphDispatchReceiptStatusV1,
  type DeviceTaskGraphDispatchReceiptV1,
  type DeviceTaskGraphRuntimeRouteStatusV1,
  type DeviceTaskGraphRuntimeRouteV1,
  type DeviceGraphOwnerKindV1,
  type DeviceTaskGraphNodeV1,
} from "@ling-stack/contracts";

import {
  DeviceTaskGraphCoordinator,
  sameTargetBinding,
  type DeviceTaskGraphCoordinatorManagerV1,
  type DeviceTaskGraphCoordinatorOptionsV1,
  type DeviceTaskGraphDispatchOptionsV1,
  type DeviceTaskGraphDispatchReportV1,
  type DeviceTaskGraphExecutionOutcomeV1,
  type DeviceTaskGraphCancellationOutcomeV1,
  type DeviceTaskGraphExecutorV1,
  type DeviceTaskGraphTargetBindingResolverV1,
} from "./device-task-graph-coordinator.js";
import {
  DeviceTaskGraphError,
  type DeviceTaskGraphLeaseV1,
  type DeviceTaskGraphRecordV1,
} from "./device-task-graph.js";

export type DeviceTaskGraphRuntimeErrorCode =
  | "invalid_route"
  | "route_not_found"
  | "route_conflict"
  | "route_inactive"
  | "idempotency_conflict"
  | "receipt_invalid";

export class DeviceTaskGraphRuntimeError extends Error {
  constructor(readonly code: DeviceTaskGraphRuntimeErrorCode, message: string) {
    super(message);
    this.name = "DeviceTaskGraphRuntimeError";
  }
}

interface RuntimeRouteBindingV1 {
  readonly route: DeviceTaskGraphRuntimeRouteV1;
  readonly executor: DeviceTaskGraphExecutorV1;
}

const routeKey = (ownerKind: DeviceGraphOwnerKindV1, ownerId: string): string =>
  `${ownerKind}\u0000${ownerId}`;

/**
 * Process-local route table. A route replacement must use a new revision so
 * requests already in flight can be fenced when they return.
 */
export class InMemoryDeviceTaskGraphRuntimeRouteRegistry {
  readonly #routes = new Map<string, RuntimeRouteBindingV1>();

  register(route: DeviceTaskGraphRuntimeRouteV1, executor: DeviceTaskGraphExecutorV1): DeviceTaskGraphRuntimeRouteV1 {
    if (!isDeviceTaskGraphRuntimeRouteV1(route)
      || route.ownerKind !== executor.ownerKind
      || route.ownerId !== executor.ownerId) {
      throw new DeviceTaskGraphRuntimeError("invalid_route", "runtime route and executor identity do not match");
    }
    const key = routeKey(route.ownerKind, route.ownerId);
    const existing = this.#routes.get(key);
    if (existing && existing.route.routeRevision === route.routeRevision) {
      throw new DeviceTaskGraphRuntimeError("route_conflict", `route revision is already registered: ${key}`);
    }
    this.#routes.set(key, { route: { ...route }, executor });
    return { ...route };
  }

  replace(route: DeviceTaskGraphRuntimeRouteV1, executor: DeviceTaskGraphExecutorV1): DeviceTaskGraphRuntimeRouteV1 {
    return this.register(route, executor);
  }

  get(ownerKind: DeviceGraphOwnerKindV1, ownerId: string): RuntimeRouteBindingV1 | undefined {
    const value = this.#routes.get(routeKey(ownerKind, ownerId));
    return value && { route: { ...value.route }, executor: value.executor };
  }

  list(): readonly RuntimeRouteBindingV1[] {
    return [...this.#routes.values()].map(value => ({ route: { ...value.route }, executor: value.executor }));
  }

  setStatus(
    ownerKind: DeviceGraphOwnerKindV1,
    ownerId: string,
    status: DeviceTaskGraphRuntimeRouteStatusV1,
    routeRevision: string,
    updatedAt: string,
  ): DeviceTaskGraphRuntimeRouteV1 {
    const current = this.#routes.get(routeKey(ownerKind, ownerId));
    if (!current) throw new DeviceTaskGraphRuntimeError("route_not_found", `runtime route is not registered: ${ownerKind}/${ownerId}`);
    return this.register({
      ...current.route,
      status,
      routeRevision,
      updatedAt,
    }, current.executor);
  }
}

interface DispatchJournalBeginInputV1 {
  readonly actionId: string;
  readonly graphId: string;
  readonly nodeId: string;
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  readonly idempotencyKey: string;
  readonly routeRevision: string;
  readonly attemptId: string;
  readonly leaseId: string;
  readonly payload: unknown;
  readonly issuedAt: string;
}

export interface DeviceTaskGraphDispatchReceiptStoreV1 {
  get(actionId: string): DeviceTaskGraphDispatchReceiptV1 | undefined;
  list(): readonly DeviceTaskGraphDispatchReceiptV1[];
  insert(receipt: DeviceTaskGraphDispatchReceiptV1): boolean;
  replace(receipt: DeviceTaskGraphDispatchReceiptV1, expected: DeviceTaskGraphDispatchReceiptV1): boolean;
}

export class DeviceTaskGraphDispatchJournal {
  constructor(private readonly receipts: DeviceTaskGraphDispatchReceiptStoreV1) {}

  get(actionId: string): DeviceTaskGraphDispatchReceiptV1 | undefined {
    const receipt = this.receipts.get(actionId);
    return receipt && { ...receipt, resultRefs: [...receipt.resultRefs] };
  }

  list(): readonly DeviceTaskGraphDispatchReceiptV1[] {
    return this.receipts.list().map(receipt => ({ ...receipt, resultRefs: [...receipt.resultRefs] }));
  }

  begin(input: DispatchJournalBeginInputV1): { readonly receipt: DeviceTaskGraphDispatchReceiptV1; readonly created: boolean } {
    const fingerprint = deviceGraphFingerprint(input.payload);
    const receipt: DeviceTaskGraphDispatchReceiptV1 = {
      schemaVersion: "1.0",
      actionId: input.actionId,
      graphId: input.graphId,
      nodeId: input.nodeId,
      ownerKind: input.ownerKind,
      ownerId: input.ownerId,
      idempotencyKey: input.idempotencyKey,
      fingerprint,
      routeRevision: input.routeRevision,
      status: "pending",
      resultRefs: [],
      issuedAt: input.issuedAt,
      attemptId: input.attemptId,
      leaseId: input.leaseId,
    };
    if (!isDeviceTaskGraphDispatchReceiptV1(receipt)) {
      throw new DeviceTaskGraphRuntimeError("receipt_invalid", `dispatch intent is invalid: ${input.actionId}`);
    }
    if (this.receipts.insert(receipt)) return { receipt: { ...receipt, resultRefs: [] }, created: true };
    const existing = this.require(input.actionId);
    if (existing.graphId !== input.graphId || existing.nodeId !== input.nodeId
      || existing.ownerKind !== input.ownerKind || existing.ownerId !== input.ownerId
      || existing.idempotencyKey !== input.idempotencyKey || existing.fingerprint !== fingerprint) {
      throw new DeviceTaskGraphRuntimeError("idempotency_conflict", `action id was reused with different input: ${input.actionId}`);
    }
    return { receipt: existing, created: false };
  }

  settle(
    actionId: string,
    status: Exclude<DeviceTaskGraphDispatchReceiptStatusV1, "pending">,
    resultRefs: readonly string[],
    completedAt: string,
  ): DeviceTaskGraphDispatchReceiptV1 {
    for (;;) {
      const current = this.require(actionId);
      const refs = [...new Set([...current.resultRefs, ...resultRefs])];
      if (current.status !== "pending" && refs.length === current.resultRefs.length) return current;
      const receipt: DeviceTaskGraphDispatchReceiptV1 = {
        ...current,
        status: current.status === "pending" ? status : current.status,
        resultRefs: refs,
        completedAt: current.completedAt ?? completedAt,
      };
      if (!isDeviceTaskGraphDispatchReceiptV1(receipt)) {
        throw new DeviceTaskGraphRuntimeError("receipt_invalid", `dispatch receipt is invalid: ${actionId}`);
      }
      if (this.receipts.replace(receipt, current)) return { ...receipt, resultRefs: [...receipt.resultRefs] };
    }
  }

  reconcile(
    actionId: string,
    status: Exclude<DeviceTaskGraphDispatchReceiptStatusV1, "pending" | "unknown">,
    resultRefs: readonly string[],
    completedAt: string,
  ): DeviceTaskGraphDispatchReceiptV1 {
    const current = this.require(actionId);
    if (current.status === status && resultRefs.every(ref => current.resultRefs.includes(ref))) return current;
    if (current.status !== "unknown") {
      throw new DeviceTaskGraphRuntimeError("receipt_invalid", `only unknown receipts can be reconciled: ${actionId}`);
    }
    const receipt: DeviceTaskGraphDispatchReceiptV1 = {
      ...current,
      status,
      resultRefs: [...new Set([...current.resultRefs, ...resultRefs])],
      completedAt,
    };
    if (!isDeviceTaskGraphDispatchReceiptV1(receipt) || !this.receipts.replace(receipt, current)) {
      throw new DeviceTaskGraphRuntimeError("receipt_invalid", `reconciled receipt is invalid or stale: ${actionId}`);
    }
    return { ...receipt, resultRefs: [...receipt.resultRefs] };
  }

  private require(actionId: string): DeviceTaskGraphDispatchReceiptV1 {
    const receipt = this.get(actionId);
    if (!receipt) throw new DeviceTaskGraphRuntimeError("receipt_invalid", `dispatch receipt is not known: ${actionId}`);
    return receipt;
  }
}

export class InMemoryDeviceTaskGraphDispatchJournal extends DeviceTaskGraphDispatchJournal {
  constructor() {
    const records = new Map<string, DeviceTaskGraphDispatchReceiptV1>();
    super({
      get: id => records.get(id),
      list: () => [...records.values()],
      insert: receipt => {
        if (records.has(receipt.actionId)) return false;
        records.set(receipt.actionId, receipt);
        return true;
      },
      replace: (receipt, expected) => {
        if (JSON.stringify(records.get(receipt.actionId)) !== JSON.stringify(expected)) return false;
        records.set(receipt.actionId, receipt);
        return true;
      },
    });
  }
}

export interface DeviceTaskGraphRuntimeRouterOptionsV1 {
  readonly leaseId?: DeviceTaskGraphCoordinatorOptionsV1["leaseId"];
  readonly resolveTargetBinding?: DeviceTaskGraphTargetBindingResolverV1;
  readonly registry?: InMemoryDeviceTaskGraphRuntimeRouteRegistry;
  readonly journal?: DeviceTaskGraphDispatchJournal;
  readonly now?: () => string;
}

export type DeviceTaskGraphRuntimeDispatchOptionsV1 = DeviceTaskGraphDispatchOptionsV1;

/**
 * Dispatches graph nodes through route revisions and an idempotency journal.
 * The executor is called only while the route is active. If the route changes
 * while the call is in flight, the returned node outcome is fenced to unknown;
 * its receipt can then be reconciled with fresh device evidence.
 */
export class DeviceTaskGraphRuntimeRouter {
  readonly registry: InMemoryDeviceTaskGraphRuntimeRouteRegistry;
  readonly journal: DeviceTaskGraphDispatchJournal;
  readonly now: () => string;
  readonly #manager: DeviceTaskGraphCoordinatorManagerV1;
  readonly #coordinator: DeviceTaskGraphCoordinator;
  readonly #resolveTargetBinding?: DeviceTaskGraphTargetBindingResolverV1;
  readonly #leaseNow: () => string;

  constructor(
    manager: DeviceTaskGraphCoordinatorManagerV1 & { readonly dispatchJournal?: DeviceTaskGraphDispatchJournal; readonly now?: () => string },
    options: DeviceTaskGraphRuntimeRouterOptionsV1 = {},
  ) {
    this.#manager = manager;
    this.registry = options.registry ?? new InMemoryDeviceTaskGraphRuntimeRouteRegistry();
    this.journal = options.journal ?? manager.dispatchJournal ?? new InMemoryDeviceTaskGraphDispatchJournal();
    this.now = options.now ?? manager.now ?? (() => new Date().toISOString());
    this.#leaseNow = manager.now ?? this.now;
    this.#resolveTargetBinding = options.resolveTargetBinding;
    this.#coordinator = new DeviceTaskGraphCoordinator(manager, {
      leaseId: options.leaseId,
      resolveTargetBinding: options.resolveTargetBinding,
      wrapExecutor: executor => this.wrap(executor),
    });
  }

  registerRoute(route: DeviceTaskGraphRuntimeRouteV1, executor: DeviceTaskGraphExecutorV1): DeviceTaskGraphRuntimeRouteV1 {
    return this.registry.register(route, executor);
  }

  async dispatchReady(
    graphId: string,
    options: DeviceTaskGraphRuntimeDispatchOptionsV1 = {},
  ): Promise<DeviceTaskGraphDispatchReportV1> {
    const ready = this.#manager.ready(graphId)
      .filter(node => options.onlyNodeId === undefined || node.id === options.onlyNodeId);
    const executors = new Map(this.registry.list().map(({ executor }) => [routeKey(executor.ownerKind, executor.ownerId), executor]));
    for (const node of ready) {
      const key = routeKey(node.ownerKind, node.ownerId);
      if (!executors.has(key)) executors.set(key, unavailableExecutor(node.ownerKind, node.ownerId));
    }
    return this.#coordinator.dispatchReady(graphId, [...executors.values()], options);
  }

  async cancelRunning(graphId: string, nodeId: string): Promise<DeviceTaskGraphRecordV1> {
    const current = this.#manager.get(graphId);
    const node = current.nodes.find(candidate => candidate.id === nodeId);
    if (!node) throw new DeviceTaskGraphError("not_found", `node is not known: ${nodeId}`);
    const executor = this.registry.get(node.ownerKind, node.ownerId)?.executor ?? unavailableExecutor(node.ownerKind, node.ownerId);
    return this.#coordinator.cancelRunning(graphId, nodeId, executor);
  }

  retryUnknown(graphId: string, nodeId: string, recoveryEvidenceRef: string): DeviceTaskGraphRecordV1 {
    const receipt = this.journal.get(this.actionId(graphId, nodeId));
    if (!receipt || receipt.graphId !== graphId || receipt.nodeId !== nodeId) {
      throw new DeviceTaskGraphError("recovery_required", "a missing dispatch intent requires reconciliation before another action");
    }
    return this.#manager.retryUnknown(graphId, nodeId, recoveryEvidenceRef);
  }

  reconcileUnknown(
    graphId: string,
    nodeId: string,
    status: Extract<DeviceTaskGraphDispatchReceiptStatusV1, "verified" | "partial" | "failed" | "cancelled">,
    resultRefs: readonly string[] = [],
  ): DeviceTaskGraphRecordV1 {
    const actionId = this.actionId(graphId, nodeId);
    const node = this.#manager.get(graphId).nodes.find(candidate => candidate.id === nodeId);
    if (node?.status !== "unknown") throw new DeviceTaskGraphError("invalid_transition", `node is not unknown: ${nodeId}`);
    if (!resultRefs.length || new Set(resultRefs).size !== resultRefs.length
      || resultRefs.some(ref => typeof ref !== "string" || !ref.length || ref.length > 512)) {
      throw new DeviceTaskGraphError("recovery_required", "reconciliation requires valid evidence references");
    }
    const receipt = this.journal.get(actionId);
    if (receipt && (receipt.graphId !== graphId || receipt.nodeId !== nodeId
      || receipt.ownerKind !== node.ownerKind || receipt.ownerId !== node.ownerId)) {
      throw new DeviceTaskGraphRuntimeError("idempotency_conflict", `receipt belongs to another action: ${actionId}`);
    }
    if (receipt?.status === "pending") this.journal.settle(actionId, "unknown", [], this.now());
    if (receipt) this.journal.reconcile(actionId, status, resultRefs, this.now());
    return this.#manager.reconcileUnknown(graphId, nodeId, status, resultRefs);
  }

  private actionId(graphId: string, nodeId: string): string {
    const id = deviceGraphActionId(graphId, nodeId);
    const legacy = `${graphId}:${nodeId}`;
    if (legacy === id || legacy.length > 256) return id;
    const existing = this.journal.get(legacy);
    return existing?.graphId === graphId && existing.nodeId === nodeId ? legacy : id;
  }

  private leaseCurrent(lease: DeviceTaskGraphLeaseV1): boolean {
    if (!(Date.parse(lease.expiresAt) > Date.parse(this.#leaseNow()))) {
      // Persist the expired lease before complete() can reject the late response.
      this.#manager.ready(lease.graphId);
      return false;
    }
    return this.#manager.get(lease.graphId).leases.some(active =>
      active.nodeId === lease.nodeId && active.leaseId === lease.leaseId && active.attemptId === lease.attemptId
      && active.ownerKind === lease.ownerKind && active.ownerId === lease.ownerId && active.expiresAt === lease.expiresAt);
  }

  private replay(
    receipt: DeviceTaskGraphDispatchReceiptV1, node: DeviceTaskGraphNodeV1, lease: DeviceTaskGraphLeaseV1,
  ): DeviceTaskGraphExecutionOutcomeV1 {
    if (receipt.status === "unknown" || receipt.status === "pending") return outcomeFromReceipt(receipt);
    // Unbound legacy actions used a delimiter-based key and had no target-bound attempt contract.
    const legacy = !node.targetBinding && receipt.actionId !== deviceGraphActionId(lease.graphId, node.id);
    if (!legacy && (receipt.attemptId !== lease.attemptId || receipt.leaseId !== lease.leaseId)) return { status: "unknown" };
    const route = this.registry.get(node.ownerKind, node.ownerId)?.route;
    if (route?.status !== "active" || route.routeRevision !== receipt.routeRevision || !this.leaseCurrent(lease)) {
      return { status: "unknown" };
    }
    // The coordinator's normal target guard runs only when calling the owner.
    if (node.targetBinding) {
      const current = this.#resolveTargetBinding?.(this.#manager.get(lease.graphId).graph, structuredClone(node));
      if (!isDeviceTaskGraphTargetBindingV1(current) || !sameTargetBinding(node.targetBinding, current)) return { status: "unknown" };
    }
    return outcomeFromReceipt(receipt);
  }

  private wrap(executor: DeviceTaskGraphExecutorV1): DeviceTaskGraphExecutorV1 {
    const { ownerKind, ownerId } = executor;
    const routeRevision = this.registry.get(ownerKind, ownerId)?.route.routeRevision ?? "unavailable";
    return {
      ownerKind,
      ownerId,
      dispatch: async ({ node, lease }) => {
        const actionId = this.actionId(lease.graphId, node.id);
        const current = this.registry.get(ownerKind, ownerId);
        const begin = this.journal.begin({
          actionId,
          graphId: lease.graphId,
          nodeId: node.id,
          ownerKind,
          ownerId,
          idempotencyKey: actionId,
          routeRevision,
          attemptId: lease.attemptId,
          leaseId: lease.leaseId,
          payload: actionPayload(node),
          issuedAt: this.now(),
        });
        if (!begin.created) return this.replay(begin.receipt, node, lease);
        if (!this.leaseCurrent(lease) || !current || current.route.status !== "active" || current.route.routeRevision !== routeRevision) {
          return outcomeFromReceipt(this.journal.settle(actionId, "unknown", [], this.now()));
        }
        let outcome: DeviceTaskGraphExecutionOutcomeV1;
        try {
          outcome = await executor.dispatch({ node, lease, idempotencyKey: actionId, routeRevision });
        } catch {
          outcome = { status: "unknown" };
        }
        const after = this.registry.get(ownerKind, ownerId);
        if (!this.leaseCurrent(lease) || !after || after.route.status !== "active" || after.route.routeRevision !== routeRevision) {
          outcome = { status: "unknown", resultRefs: outcome.resultRefs };
        }
        return outcomeFromReceipt(this.journal.settle(actionId, outcome.status, outcome.resultRefs ?? [], this.now()));
      },
      cancel: executor.cancel
        ? async ({ node, lease }) => {
          const actionId = this.actionId(lease.graphId, node.id);
          const receipt = this.journal.get(actionId);
          if (receipt && (receipt.leaseId !== lease.leaseId || receipt.attemptId !== lease.attemptId)) return { status: "unknown" };
          if (receipt && receipt.status !== "pending") return this.replay(receipt, node, lease);
          if (!receipt && node.targetBinding) return { status: "unknown" };
          const finish = (outcome: DeviceTaskGraphCancellationOutcomeV1) => receipt
            ? outcomeFromReceipt(this.journal.settle(actionId, outcome.status, outcome.resultRefs ?? [], this.now()))
            : outcome;
          const expectedRevision = receipt?.routeRevision ?? routeRevision;
          const current = this.registry.get(ownerKind, ownerId);
          if (!this.leaseCurrent(lease) || !current || current.route.status !== "active" || current.route.routeRevision !== expectedRevision) {
            return finish({ status: "unknown" });
          }
          let outcome: DeviceTaskGraphCancellationOutcomeV1;
          try {
            outcome = await executor.cancel!({
              node, lease, idempotencyKey: `${actionId}:cancel`, routeRevision: expectedRevision,
            });
          } catch {
            outcome = { status: "unknown" };
          }
          const after = this.registry.get(ownerKind, ownerId);
          if (!this.leaseCurrent(lease) || !after || after.route.status !== "active" || after.route.routeRevision !== expectedRevision) {
            outcome = { status: "unknown", resultRefs: outcome.resultRefs };
          }
          return finish(outcome);
        }
        : undefined,
    };
  }
}

/** Recompute the dispatch identity from the recorded node, excluding mutable execution state. */
export function deviceGraphDispatchFingerprint(node: DeviceTaskGraphNodeV1): string {
  return deviceGraphFingerprint(actionPayload(node));
}

function actionPayload(node: DeviceTaskGraphNodeV1): Record<string, unknown> {
  return {
    id: node.id,
    kind: node.kind,
    ownerKind: node.ownerKind,
    ownerId: node.ownerId,
    targetDeviceId: node.targetDeviceId,
    ...(node.targetBinding && { targetBinding: node.targetBinding }),
    capabilityId: node.capabilityId,
    dependencyNodeIds: node.dependencyNodeIds,
    approvalId: node.approvalId,
  };
}

function outcomeFromReceipt(receipt: DeviceTaskGraphDispatchReceiptV1): DeviceTaskGraphExecutionOutcomeV1 {
  if (receipt.status === "pending") return { status: "unknown", resultRefs: receipt.resultRefs };
  return { status: receipt.status, resultRefs: receipt.resultRefs };
}

function unavailableExecutor(ownerKind: DeviceGraphOwnerKindV1, ownerId: string): DeviceTaskGraphExecutorV1 {
  return {
    ownerKind,
    ownerId,
    async dispatch(): Promise<DeviceTaskGraphExecutionOutcomeV1> {
      return { status: "unknown" };
    },
    async cancel(): Promise<DeviceTaskGraphCancellationOutcomeV1> {
      return { status: "unknown" };
    },
  };
}
