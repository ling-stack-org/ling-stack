import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import {
  isDeviceGraphProposalV1, isDeviceLifecycleDispatchableV1,
  type DeviceActionRequestV1, type DeviceGraphProposalV1, type DeviceTaskGraphNodeV1,
} from "@ling-stack/contracts";
import {
  DEFAULT_WORKSPACE_ID, DeviceFabricRuntime, DeviceFabricTargetResolver, DurableDeviceTaskGraphManager,
  DeviceTaskGraphRuntimeRouter, ModbusTcpDeviceAdapterError, sameTargetBinding, SqliteDeviceTaskGraphStore,
  type DeviceCapabilityBroker, type DeviceContextManager, type DeviceFabricCapabilityChoice, type DeviceFabricTargetSelection,
  type DeviceLifecycleStore, type SqliteDeviceFabricStore, type DeviceTaskGraphExecutionOutcomeV1,
} from "@ling-stack/core";

import { RegisterReadGraphTrace } from "./register-read-graph-trace.js";
import { HttpError } from "../../errors.js";
import { type ModbusRegisterReadTasks, parseRegisterRead } from "./modbus-register-read-tasks.js";

interface ReviewedRead {
  nodeId: string;
  targetId: string;
  expectedConnectionRevision: string;
  address: number;
  quantity: number;
}

interface GraphReview {
  modelPlanId?: string;
  proposal: DeviceGraphProposalV1;
  contextRevision: string;
  contextSourceDigest: string;
  reads: ReviewedRead[];
}

const owner = { ownerKind: "daemon" as const, ownerId: "daemon" };

function row(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textId(value: unknown): value is string {
  return typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= 512;
}

export function parseGraphReview(value: unknown): GraphReview {
  if (!row(value) || Object.keys(value).some(key => !["proposal", "contextRevision", "contextSourceDigest", "reads", "modelPlanId"].includes(key))
    || (value.modelPlanId !== undefined && !textId(value.modelPlanId))
    || !isDeviceGraphProposalV1(value.proposal) || !textId(value.contextRevision) || !textId(value.contextSourceDigest)
    || !Array.isArray(value.reads) || value.reads.length === 0 || value.reads.length !== value.proposal.nodes.length) {
    throw new HttpError(400, "invalid_graph_review", "A reviewed proposal and one local register selection per node are required.");
  }
  const proposal = value.proposal;
  const seen = new Set<string>();
  const reads = value.reads.map(raw => {
    if (!row(raw) || Object.keys(raw).some(key => !["nodeId", "targetId", "expectedConnectionRevision", "address", "quantity"].includes(key))
      || !textId(raw.nodeId) || !textId(raw.targetId) || seen.has(raw.nodeId)) {
      throw new HttpError(400, "invalid_selection", "A register selection must identify one unique proposal node.");
    }
    const node = proposal.nodes.find(node => node.id === raw.nodeId);
    if (!node || node.kind !== "observation" || node.ownerId !== owner.ownerId || node.ownerKind !== owner.ownerKind) {
      throw new HttpError(409, "unsupported_node", "This executor accepts PC-owned register observation nodes.");
    }
    const input = parseRegisterRead({ requestId: "review", capabilityId: node.capabilityId,
      expectedConnectionRevision: raw.expectedConnectionRevision, address: raw.address, quantity: raw.quantity });
    seen.add(raw.nodeId);
    return { nodeId: raw.nodeId, targetId: raw.targetId, expectedConnectionRevision: input.expectedConnectionRevision,
      address: input.address, quantity: input.quantity };
  }).sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  return { proposal, reads, ...(value.modelPlanId && { modelPlanId: value.modelPlanId }), contextRevision: value.contextRevision, contextSourceDigest: value.contextSourceDigest };
}

function readId(graphId: string, nodeId: string): string {
  return `graph.${createHash("sha256").update(JSON.stringify([graphId, nodeId])).digest("hex")}`;
}

/** Hosts reviewed register observations on the local broker and records their graph and owner receipts separately. */
export class RegisterReadGraphs {
  readonly manager: DurableDeviceTaskGraphManager;
  private readonly traces: RegisterReadGraphTrace;
  private readonly fabric: DeviceFabricRuntime;
  private readonly resolver: DeviceFabricTargetResolver;
  private readonly router: DeviceTaskGraphRuntimeRouter;

  constructor(
    private readonly context: DeviceContextManager, private readonly fabricStore: SqliteDeviceFabricStore,
    private readonly lifecycle: DeviceLifecycleStore, private readonly broker: DeviceCapabilityBroker,
    private readonly reads: ModbusRegisterReadTasks,
  ) {
    const database = broker.store.database;
    this.traces = new RegisterReadGraphTrace(broker.store);
    this.manager = new DurableDeviceTaskGraphManager({ store: new SqliteDeviceTaskGraphStore({ database }), now: broker.now });
    database.exec(`CREATE TABLE IF NOT EXISTS modbus_register_graph_reviews (
      graph_id TEXT PRIMARY KEY REFERENCES device_task_graphs(graph_id), review_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS modbus_register_graph_children (
      task_id TEXT PRIMARY KEY, graph_id TEXT NOT NULL REFERENCES modbus_register_graph_reviews(graph_id), node_id TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_modbus_graph_node_child ON modbus_register_graph_children(graph_id,node_id);
    `);
    this.fabric = new DeviceFabricRuntime({ store: fabricStore });
    this.resolver = new DeviceFabricTargetResolver({
      ownerScope: DEFAULT_WORKSPACE_ID, fabric: this.fabric, lifecycle, support: broker.store, adapters: broker.adapters, now: broker.now,
      connectionPermission: (principal, kind, connection, capability) =>
        principal === DEFAULT_WORKSPACE_ID && kind === "daemon" && connection.authorizationScope === "modbus.read_registers"
          && this.reads.permitsRead(connection.endpointRef, connection.connectionRevision, capability) ? connection.connectionRevision : undefined,
    });
    this.router = new DeviceTaskGraphRuntimeRouter(this.manager, { resolveTargetBinding: this.resolver.resolveTargetBinding, now: broker.now });
    this.router.registerRoute({ schemaVersion: "1.0", ...owner, routeRevision: "local-register-read:1", status: "active", updatedAt: broker.now() },
      { ...owner, dispatch: ({ node, lease }) => this.execute(lease.graphId, node) });
  }

  async inspect(targetId: string, expectedRevision: string, bind: boolean) {
    const inspected = await this.reads.inspectTarget(targetId, expectedRevision);
    if (!bind) return inspected;
    const choices: DeviceFabricCapabilityChoice[] = [];
    this.fabricStore.writeRegistry(() => { choices.push(...this.bind(inspected, targetId)); });
    const semanticChoices = choices.map(({ capability, selection, binding }) => ({ semanticVerb: capability.semanticVerb, selection, binding }));
    return { ...inspected, connectionId: `${inspected.profile.device.id}:tcp`, semanticChoices };
  }

  private bind(inspected: Awaited<ReturnType<ModbusRegisterReadTasks["inspectTarget"]>>, targetId: string): DeviceFabricCapabilityChoice[] {
    const { profile, snapshot } = inspected;
    const deviceId = profile.device.id;
    const enrollment = this.lifecycle.get(deviceId);
    if (!enrollment || enrollment.ownership.ownerScope !== DEFAULT_WORKSPACE_ID || enrollment.kind !== profile.device.kind
      || enrollment.profile.adapterId !== profile.adapterId || enrollment.profile.adapterVersion !== profile.adapterVersion
      || enrollment.profile.revision !== profile.profileRevision || !isDeviceLifecycleDispatchableV1(enrollment, this.broker.now())) {
      throw new HttpError(409, "target_not_enrolled", "Enroll the selected profile in this workspace before binding a graph target.");
    }
    const current = this.fabric.getIdentity(deviceId);
    if (current && (current.id !== deviceId || current.ownerScope !== DEFAULT_WORKSPACE_ID || current.kind !== profile.device.kind)) {
      throw new HttpError(409, "target_changed", "The device identity belongs to a different target or owner.");
    }
    const connectionId = `${deviceId}:tcp`;
    const previous = this.fabric.getConnection(connectionId);
    if (previous && (previous.deviceId !== deviceId || previous.adapterId !== profile.adapterId || previous.executionHostId !== owner.ownerId
      || previous.transport !== "tcp" || previous.endpointRef !== targetId || previous.authorizationScope !== "modbus.read_registers" || previous.status !== "available")) {
      throw new HttpError(409, "target_changed", "The existing connection cannot be used for this selection.");
    }
    if (!current || current.lifecycleRevision !== enrollment.lifecycleRevision) {
      this.fabric.registerIdentity({
        ...current, schemaVersion: "1.0", id: deviceId, kind: profile.device.kind, ownerScope: DEFAULT_WORKSPACE_ID,
        displayName: current?.displayName ?? targetId, identityRevision: `register:${enrollment.lifecycleRevision}`,
        lifecycleRevision: enrollment.lifecycleRevision,
      }, current?.identityRevision);
    }
    if (!previous || previous.connectionRevision !== snapshot.connectionRevision) {
      this.fabric.bindConnectionAlias({ schemaVersion: "1.0", id: connectionId, deviceId, adapterId: profile.adapterId,
        transport: "tcp", endpointRef: targetId, executionHostId: owner.ownerId, authorizationScope: "modbus.read_registers",
        connectionRevision: snapshot.connectionRevision, status: "available", observedAt: this.broker.now() }, previous?.connectionRevision);
    }
    const choices: DeviceFabricCapabilityChoice[] = [];
    for (const verb of new Set(snapshot.capabilities.map(item => item.semanticVerb))) {
      const result = this.resolver.resolveSemantic(DEFAULT_WORKSPACE_ID, { ...owner, deviceId, connectionId }, verb);
      if (result.status === "available") choices.push(...result.choices);
    }
    if (!choices.length) {
      throw new HttpError(409, "target_not_authorized", "An active workspace grant and a current register capability are required.");
    }
    if (choices.some(choice => choice.binding.capabilitySnapshotId !== snapshot.snapshotId
      || !snapshot.capabilities.some(item => isDeepStrictEqual(item, choice.capability)))) {
      throw new HttpError(409, "target_changed", "The registered capabilities changed during binding.");
    }
    return choices;
  }

  create(review: GraphReview) {
    const graphId = review.proposal.proposalId;
    const db = this.broker.store.database;
    db.exec("BEGIN IMMEDIATE");
    try {
      const prior = this.review(graphId);
      if (prior && !isDeepStrictEqual(prior, review)) throw new HttpError(409, "graph_conflict", "The graph ID belongs to a different reviewed request.");
      if (!prior) {
        const plan = review.modelPlanId ? this.context.store.readPlan(review.modelPlanId) : undefined;
        if (review.modelPlanId && (plan?.state !== "succeeded" || plan.provider !== "model" || !plan.modelBinding
          || plan.proposalId !== graphId || plan.contextPackId !== review.proposal.contextPackId
          || plan.revision !== review.contextRevision || plan.inputDigest !== review.contextSourceDigest)) {
          throw new HttpError(409, "plan_conflict", "The supplied planning journal does not identify this reviewed proposal.");
        }
        const targets = new Map<string, DeviceFabricTargetSelection>();
        for (const read of review.reads) {
          const node = review.proposal.nodes.find(node => node.id === read.nodeId)!;
          const deviceId = node.targetDeviceId;
          const profile = deviceId && this.broker.store.getDevice(deviceId);
          const connectionId = `${deviceId}:tcp`;
          const connection = this.fabric.getConnection(connectionId);
          if (!profile || !deviceId || !node.capabilityId || connection?.endpointRef !== read.targetId
            || !this.reads.permitsRead(read.targetId, profile.profileRevision, node.capabilityId, read.expectedConnectionRevision)) {
            throw new HttpError(409, "target_changed", "The selected catalog target or revision differs from the reviewed device.");
          }
          targets.set(node.id, { ...owner, deviceId, connectionId, capabilityId: node.capabilityId });
        }
        this.context.createTaskGraph({ ...review, requestingPrincipal: DEFAULT_WORKSPACE_ID,
          coordinatingHostKind: owner.ownerKind, coordinatingHostId: owner.ownerId, targets }, this.manager, this.resolver);
        db.prepare("INSERT INTO modbus_register_graph_reviews VALUES(?,?)").run(graphId, JSON.stringify(review));
        const child = db.prepare("INSERT INTO modbus_register_graph_children VALUES(?,?,?)");
        for (const read of review.reads) child.run(`modbus-read:${readId(graphId, read.nodeId)}`, graphId, read.nodeId);
        this.traces.sync(this.manager.get(graphId), plan);
      }
      const graph = this.get(graphId);
      db.exec("COMMIT");
      return graph;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  get(graphId: string) {
    if (!this.review(graphId)) throw new HttpError(404, "missing_graph", "The register read graph is unavailable.");
    return this.manager.get(graphId);
  }

  trace(graphId: string) {
    return this.traces.read(this.get(graphId));
  }

  conformance(graphId: string) {
    return this.traces.report(this.get(graphId));
  }

  async dispatch(graphId: string) {
    this.get(graphId);
    this.manager.ready(graphId);
    for (const node of this.manager.get(graphId).nodes.filter(node => node.status === "unknown")) {
      const outcome = this.outcome(graphId, node);
      if (outcome && outcome.status !== "unknown" && outcome.resultRefs?.length) {
        this.router.reconcileUnknown(graphId, node.id, outcome.status, outcome.resultRefs);
      }
    }
    const report = await this.router.dispatchReady(graphId);
    this.traces.sync(report.graph);
    return report;
  }

  authorizeChild(request: DeviceActionRequestV1): void {
    if (!request.taskId.startsWith("modbus-read:graph.")) return;
    const child = this.broker.store.database.prepare("SELECT graph_id,node_id FROM modbus_register_graph_children WHERE task_id=?").get(request.taskId);
    if (child) {
      const graph = this.get(String(child.graph_id));
      const node = graph.nodes.find(node => node.id === child.node_id);
      const read = this.review(graph.graph.id)?.reads.find(read => read.nodeId === child.node_id);
      const lease = graph.leases.find(lease => lease.nodeId === child.node_id);
      const current = node && this.resolver.resolveTargetBinding(graph.graph, node);
      if (node?.status === "running" && node.targetBinding && current && sameTargetBinding(node.targetBinding, current)
        && lease && lease.attemptId === node.attemptId && Date.parse(lease.expiresAt) > Date.parse(this.broker.now())
        && read && this.matchesRequest(request, node, read)) return;
    }
    throw new ModbusTcpDeviceAdapterError("target_changed", "The reviewed graph target or owner lease is no longer current.");
  }

  private review(graphId: string): GraphReview | undefined {
    const entry = this.broker.store.database.prepare("SELECT review_json FROM modbus_register_graph_reviews WHERE graph_id=?").get(graphId);
    return entry ? parseGraphReview(JSON.parse(String(entry.review_json))) : undefined;
  }

  private async execute(graphId: string, node: DeviceTaskGraphNodeV1): Promise<DeviceTaskGraphExecutionOutcomeV1> {
    const read = this.review(graphId)?.reads.find(read => read.nodeId === node.id);
    if (!read || !node.targetBinding || (node.capabilityId !== "modbus.read_holding_registers" && node.capabilityId !== "modbus.read_input_registers")) {
      throw new HttpError(409, "target_changed", "The reviewed register selection is unavailable.");
    }
    const requestId = readId(graphId, node.id);
    await this.reads.create(read.targetId, { requestId, expectedConnectionRevision: read.expectedConnectionRevision,
      capabilityId: node.capabilityId, address: read.address, quantity: read.quantity, approval: "local", shareReading: false },
    node.targetBinding.capabilitySnapshotId);
    const childId = `modbus-read:${requestId}`;
    const attempt = this.broker.store.getActiveAttempt(childId);
    if (attempt?.attempt.status === "prepared") await this.broker.execute(attempt.request);
    return this.outcome(graphId, node) ?? { status: "unknown", resultRefs: [childId] };
  }

  private matchesRequest(request: DeviceActionRequestV1, node: DeviceTaskGraphNodeV1, read: ReviewedRead): boolean {
    const input = request.normalizedInput;
    return row(input) && input.address === read.address && input.quantity === read.quantity
      && request.targetDeviceId === node.targetDeviceId && request.capabilityId === node.capabilityId
      && request.capabilitySnapshotId === node.targetBinding?.capabilitySnapshotId
      && request.actionId === `${request.taskId}:read` && request.idempotencyKey === request.taskId;
  }

  private outcome(graphId: string, node: DeviceTaskGraphNodeV1): DeviceTaskGraphExecutionOutcomeV1 | undefined {
    const id = `modbus-read:${readId(graphId, node.id)}`;
    const store = this.broker.store;
    const task = store.getTask(id);
    if (!task) return;
    const resultRefs = [id];
    const read = this.review(graphId)?.reads.find(read => read.nodeId === node.id);
    const record = store.getAttemptByIdempotency(id, id);
    if (!read || !record || task.ownerKind !== owner.ownerKind || task.ownerId !== owner.ownerId
      || task.targetDeviceIds.length !== 1 || task.targetDeviceIds[0] !== node.targetDeviceId
      || !this.matchesRequest(record.request, node, read)) return { status: "unknown", resultRefs };
    const { attempt, request } = record;
    if (attempt.taskId !== id || attempt.actionId !== request.actionId || attempt.targetDeviceId !== node.targetDeviceId
      || attempt.ownerId !== owner.ownerId || attempt.ownerKind !== owner.ownerKind) return { status: "unknown", resultRefs };
    if (task.status === "succeeded" && attempt.status === "completed" && attempt.receipt?.status === "completed"
      && attempt.receipt.actionId === request.actionId && attempt.receipt.observationIds.length === 1) {
      const observation = store.listObservations(id).find(item => item.id === attempt.receipt!.observationIds[0]);
      const value = observation?.value;
      if (observation?.source === node.capabilityId && observation?.subjectId === node.targetDeviceId && observation?.quality === "good"
        && row(value) && row(request.normalizedInput) && value.unitId === request.normalizedInput.unitId && value.address === read.address
        && value.functionCode === (node.capabilityId === "modbus.read_holding_registers" ? 3 : 4)
        && Array.isArray(value.values) && value.values.length === read.quantity
        && value.values.every(v => Number.isInteger(v) && v >= 0 && v <= 65535)) {
        return { status: "verified", resultRefs: [id, observation.id] };
      }
    }
    if ((task.status === "failed" || task.status === "cancelled") && attempt.status === task.status) return { status: task.status, resultRefs };
    return { status: "unknown", resultRefs };
  }
}
