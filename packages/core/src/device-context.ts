import { isDeepStrictEqual } from "node:util";
import {
  isDeviceCapabilitySnapshotV1,
  isDeviceContextPlanJournalV1,
  isDeviceContextRuntimeHandoffV1,
  isDeviceContextInputV1,
  isDeviceContextPackV1,
  isDeviceGraphProposalV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceContextFactV1,
  type DeviceContextInputV1,
  type DeviceContextPlanJournalV1,
  type DeviceContextRuntimeHandoffV1,
  type DeviceContextPlanStateV1,
  type DeviceContextPackV1,
  type DeviceContextProviderV1,
  type DeviceGraphOwnerKindV1,
  type DeviceGraphProposalV1,
  type DeviceTaskGraphNodeV1,
  type DevicePlaybookEvaluationInputV1,
} from "@ling-stack/contracts";
import { deviceCapabilityBindingDigest, type DeviceFabricTargetResolver, type DeviceFabricTargetSelection } from "./device-fabric-target-binding.js";
import type { DeviceTaskGraphManager, DeviceTaskGraphRecordV1 } from "./device-task-graph.js";
import { evaluateDevicePlaybook } from "./device-playbooks.js";
import { deviceGraphFingerprint } from "./device-graph-fingerprint.js";

export type DeviceContextManagerErrorCode = "invalid_input" | "budget_exceeded" | "invalid_pack" | "invalid_proposal" | "invalid_plan" | "not_found" | "plan_conflict";
export class DeviceContextManagerError extends Error {
  constructor(readonly code: DeviceContextManagerErrorCode, message: string) { super(message); this.name = "DeviceContextManagerError"; }
}

export interface DeviceContextGraphCreation {
  readonly proposal: DeviceGraphProposalV1;
  readonly contextRevision: string;
  readonly contextSourceDigest: string;
  readonly requestingPrincipal: string;
  readonly coordinatingHostKind: DeviceGraphOwnerKindV1;
  readonly coordinatingHostId: string;
  /** Connections selected by the local caller, keyed by proposal node ID. */
  readonly targets: ReadonlyMap<string, DeviceFabricTargetSelection>;
}

export interface DeviceContextRuntimeHandoffInputV1 {
  readonly handoffId: string;
  readonly sourceRuntimeId: string;
  readonly targetRuntimeId: string;
  readonly planId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface DeviceContextStore {
  readPack(packId: string): DeviceContextPackV1 | undefined;
  writePack(pack: DeviceContextPackV1): void;
  readProposal(proposalId: string): DeviceGraphProposalV1 | undefined;
  /** Insert an accepted proposal once. Replays preserve the original reviewed content. */
  writeProposal(proposal: DeviceGraphProposalV1): void;
  readPlan(planId: string): DeviceContextPlanJournalV1 | undefined;
  writePlan(plan: DeviceContextPlanJournalV1): void;
  /** Persistent stores serialize the synchronous journal update with its provider claim. */
  withModelPlanClaim?<T>(planId: string, update: (slot: DeviceContextPlanClaimSlot) => T): T;
  /** Keep a multi-record handoff import all-or-nothing for durable stores. */
  withAtomic<T>(operation: () => T): T;
}

export interface DeviceContextPlanClaimSlot {
  claim?: { readonly owner: string; readonly expiresAt: number; readonly inputFingerprint: string };
}

export class InMemoryDeviceContextStore implements DeviceContextStore {
  readonly #packs = new Map<string, DeviceContextPackV1>();
  readonly #proposals = new Map<string, DeviceGraphProposalV1>();
  readonly #plans = new Map<string, DeviceContextPlanJournalV1>();

  readPack(packId: string): DeviceContextPackV1 | undefined { return structuredClone(this.#packs.get(packId)); }
  writePack(pack: DeviceContextPackV1): void { this.#packs.set(pack.id, structuredClone(pack)); }
  readProposal(proposalId: string): DeviceGraphProposalV1 | undefined { return structuredClone(this.#proposals.get(proposalId)); }
  writeProposal(proposal: DeviceGraphProposalV1): void {
    const existing = this.#proposals.get(proposal.proposalId);
    if (existing && !isDeepStrictEqual(existing, proposal)) throw new DeviceContextManagerError("invalid_proposal", "The proposal ID already belongs to another review.");
    if (!existing) this.#proposals.set(proposal.proposalId, structuredClone(proposal));
  }
  readPlan(planId: string): DeviceContextPlanJournalV1 | undefined { return this.#plans.get(planId); }
  writePlan(plan: DeviceContextPlanJournalV1): void { this.#plans.set(plan.planId, plan); }
  withAtomic<T>(operation: () => T): T {
    const packs = new Map(this.#packs);
    const proposals = new Map(this.#proposals);
    const plans = new Map(this.#plans);
    try {
      return operation();
    } catch (error) {
      this.#packs.clear(); for (const [key, value] of packs) this.#packs.set(key, value);
      this.#proposals.clear(); for (const [key, value] of proposals) this.#proposals.set(key, value);
      this.#plans.clear(); for (const [key, value] of plans) this.#plans.set(key, value);
      throw error;
    }
  }
}

const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v), "utf8");
const tokens = (n: number) => Math.ceil(n / 4);

export class DeviceContextManager {
  readonly store: DeviceContextStore;

  constructor(options: { readonly store?: DeviceContextStore } = {}) {
    this.store = options.store ?? new InMemoryDeviceContextStore();
  }

  build(input: DeviceContextInputV1, now = input.builtAt): DeviceContextPackV1 {
    if (!isDeviceContextInputV1(input)) throw new DeviceContextManagerError("invalid_input", "context input is invalid");
    const targets = new Set(input.targetDeviceIds);
    const snapshots = input.capabilitySnapshots.filter(snapshot => targets.has(snapshot.deviceId));
    if (snapshots.some(snapshot => !isDeviceCapabilitySnapshotV1(snapshot))) throw new DeviceContextManagerError("invalid_input", "capability snapshot is invalid");
    const facts: DeviceContextFactV1[] = input.observations
      .filter(observation => targets.has(observation.subjectId))
      .map(observation => {
        const redacted = observation.redactionClass !== "public";
        return {
          id: observation.id,
          subjectId: observation.subjectId,
          value: redacted ? "[REDACTED]" : observation.value,
          source: observation.source,
          observedAt: observation.observedAt,
          freshnessUntil: observation.freshnessUntil,
          provenance: observation.provenance,
          redactionClass: redacted ? observation.redactionClass : "public",
          untrusted: true,
        };
      });
    const pack: DeviceContextPackV1 = {
      schemaVersion: "1.0", id: input.id, revision: input.revision, goal: input.goal, provider: input.provider,
      targetDeviceIds: [...input.targetDeviceIds], ownerBindings: [...input.ownerBindings ?? []], relationships: [...input.relationships ?? []], capabilitySnapshots: snapshots,
      facts, policyRefs: [...input.policyRefs ?? []], safetyRefs: [...input.safetyRefs ?? []], evidenceRefs: [...input.evidenceRefs ?? []],
      budget: { maxTokens: input.budget.maxTokens, maxBytes: input.budget.maxBytes, usedBytes: 0, usedTokens: 0 }, builtAt: now, sourceDigest: input.sourceDigest,
    };
    const usedBytes = bytes(pack); const usedTokens = tokens(usedBytes);
    if (usedBytes > input.budget.maxBytes || usedTokens > input.budget.maxTokens) throw new DeviceContextManagerError("budget_exceeded", "context pack exceeds its budget");
    const bounded = { ...pack, budget: { ...pack.budget, usedBytes, usedTokens } };
    if (!isDeviceContextPackV1(bounded)) throw new DeviceContextManagerError("invalid_pack", "built context pack is invalid");
    this.store.writePack(bounded);
    return bounded;
  }

  rebuild(pack: DeviceContextPackV1, provider: DeviceContextProviderV1, revision: string): DeviceContextPackV1 {
    if (!isDeviceContextPackV1(pack)) throw new DeviceContextManagerError("invalid_pack", "context pack is invalid");
    const rebuilt = { ...pack, provider, revision, sourceDigest: `${pack.sourceDigest}:provider:${provider}:${revision}` };
    if (!isDeviceContextPackV1(rebuilt)) throw new DeviceContextManagerError("invalid_pack", "rebuilt context pack is invalid");
    this.store.writePack(rebuilt);
    return rebuilt;
  }

  fallback(pack: DeviceContextPackV1, modelAvailable: boolean, localPlaybookId?: string): DeviceContextProviderV1 {
    if (modelAvailable) return "model";
    if (!localPlaybookId) throw new DeviceContextManagerError("invalid_input", "model unavailable and no local playbook is declared");
    return "local_playbook";
  }

  acceptProposal(proposal: DeviceGraphProposalV1, pack: DeviceContextPackV1): DeviceGraphProposalV1 {
    validateProposalContext(proposal, pack);
    this.store.writeProposal(proposal);
    return proposal;
  }

  /** Create a local graph from a reviewed, accepted proposal and current owner-authorized target selections. */
  createTaskGraph(
    request: DeviceContextGraphCreation,
    graphManager: Pick<DeviceTaskGraphManager, "create">,
    resolver: Pick<DeviceFabricTargetResolver, "resolve">,
  ): DeviceTaskGraphRecordV1 {
    if (!isDeviceGraphProposalV1(request.proposal)) throw new DeviceContextManagerError("invalid_proposal", "reviewed proposal is invalid");
    const proposal = this.store.readProposal(request.proposal.proposalId);
    if (!proposal || !isDeepStrictEqual(JSON.parse(JSON.stringify(proposal)), JSON.parse(JSON.stringify(request.proposal)))) {
      throw new DeviceContextManagerError("invalid_proposal", "reviewed graph proposal does not match the accepted record");
    }
    const pack = this.store.readPack(proposal.contextPackId);
    if (!pack || pack.revision !== request.contextRevision || pack.sourceDigest !== request.contextSourceDigest) {
      throw new DeviceContextManagerError("invalid_pack", "reviewed context revision is unavailable");
    }
    validateProposalContext(proposal, pack);
    const targetIds = new Set(proposal.nodes.filter(node => node.targetDeviceId !== undefined).map(node => node.id));
    if (request.targets.size !== targetIds.size || [...request.targets.keys()].some(id => !targetIds.has(id))) {
      throw new DeviceContextManagerError("invalid_proposal", "target selections must cover the proposed device nodes");
    }
    const nodes = proposal.nodes.map((node): DeviceTaskGraphNodeV1 => {
      const planned = { ...node, schemaVersion: "1.0" as const, revision: "1", status: "planned" as const, resultRefs: [] };
      if (!node.targetDeviceId && (node.kind === "project_work" || node.kind === "wait")) return planned;
      const selection = request.targets.get(node.id);
      if (!selection || selection.ownerKind !== node.ownerKind || selection.ownerId !== node.ownerId
        || selection.deviceId !== node.targetDeviceId || selection.capabilityId !== node.capabilityId) {
        throw new DeviceContextManagerError("invalid_proposal", `proposal node requires its selected owner, device and capability: ${node.id}`);
      }
      const binding = resolver.resolve(request.requestingPrincipal, selection);
      if (!binding || binding.deviceId !== selection.deviceId || binding.connectionId !== selection.connectionId
        || binding.componentId !== selection.componentId || !pack.capabilitySnapshots.some(snapshot => snapshot.deviceId === selection.deviceId
        && snapshot.snapshotId === binding.capabilitySnapshotId && snapshot.connectionRevision === binding.connectionRevision
        && snapshot.capabilities.some(capability => capability.id === selection.capabilityId
          && deviceCapabilityBindingDigest(snapshot, capability) === binding.capabilityDigest))) {
        throw new DeviceContextManagerError("invalid_proposal", `selected target is unavailable or its capability snapshot changed: ${node.id}`);
      }
      return { ...planned, targetBinding: binding };
    });

    const edges = [...proposal.edges];
    for (const node of nodes) {
      const incoming = proposal.edges.filter(edge => edge.toNodeId === node.id);
      const predecessors = new Set(incoming.map(edge => edge.fromNodeId));
      if (predecessors.size !== incoming.length || incoming.some(edge => !node.dependencyNodeIds.includes(edge.fromNodeId))) {
        throw new DeviceContextManagerError("invalid_proposal", `proposal edges conflict with node dependencies: ${node.id}`);
      }
      for (const predecessor of node.dependencyNodeIds) {
        if (!predecessors.has(predecessor)) edges.push({
          schemaVersion: "1.0", fromNodeId: predecessor, toNodeId: node.id, predicate: "verified",
        });
      }
    }
    return graphManager.create({
      schemaVersion: "1.0", id: proposal.proposalId, revision: "1", requestingPrincipal: request.requestingPrincipal,
      coordinatingHostKind: request.coordinatingHostKind, coordinatingHostId: request.coordinatingHostId,
      goal: proposal.goal, nodeIds: nodes.map(node => node.id), edges, status: "planned", updatedAt: proposal.generatedAt,
    }, nodes);
  }

  getPlan(planId: string): DeviceContextPlanJournalV1 {
    const plan = this.store.readPlan(planId);
    if (!plan) throw new DeviceContextManagerError("not_found", `context plan is not registered: ${planId}`);
    return plan;
  }

  /** Export only persisted, non-running planning evidence for an authenticated peer. */
  exportRuntimeHandoff(input: DeviceContextRuntimeHandoffInputV1): DeviceContextRuntimeHandoffV1 {
    const plan = this.getPlan(input.planId);
    const contextPack = this.store.readPack(plan.contextPackId);
    if (!contextPack) throw new DeviceContextManagerError("not_found", `context pack is not registered: ${plan.contextPackId}`);
    const proposal = plan.proposalId ? this.store.readProposal(plan.proposalId) : undefined;
    const unsigned = {
      schemaVersion: "1.0" as const,
      handoffId: input.handoffId,
      sourceRuntimeId: input.sourceRuntimeId,
      targetRuntimeId: input.targetRuntimeId,
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
      contextPack,
      plan,
      ...(proposal ? { proposal } : {}),
    };
    const envelope = { ...unsigned, payloadDigest: `sha256:${deviceGraphFingerprint(unsigned)}` };
    if (!isDeviceContextRuntimeHandoffV1(envelope)) {
      throw new DeviceContextManagerError("invalid_plan", "context runtime handoff is not exportable");
    }
    return envelope;
  }

  /** Import a verified handoff without replacing an incompatible local journal. */
  importRuntimeHandoff(envelope: DeviceContextRuntimeHandoffV1, runtimeId: string, now: string): DeviceContextPlanJournalV1 {
    return this.store.withAtomic(() => {
      if (!isDeviceContextRuntimeHandoffV1(envelope) || envelope.targetRuntimeId !== runtimeId) {
        throw new DeviceContextManagerError("invalid_plan", "context runtime handoff is invalid, expired, or addressed to another runtime");
      }
      const nowMs = Date.parse(now);
      if (!Number.isFinite(nowMs) || nowMs < Date.parse(envelope.createdAt) || nowMs >= Date.parse(envelope.expiresAt)) {
        throw new DeviceContextManagerError("invalid_plan", "context runtime handoff is invalid, expired, or addressed to another runtime");
      }
      const { payloadDigest, ...unsigned } = envelope;
      if (payloadDigest !== `sha256:${deviceGraphFingerprint(unsigned)}`) {
        throw new DeviceContextManagerError("invalid_plan", "context runtime handoff digest does not match the payload");
      }
      const existingPack = this.store.readPack(envelope.contextPack.id);
      if (existingPack && !isDeepStrictEqual(existingPack, envelope.contextPack)) {
        throw new DeviceContextManagerError("plan_conflict", "context runtime handoff conflicts with the local context pack");
      }
      const existingPlan = this.store.readPlan(envelope.plan.planId);
      if (existingPlan && !isDeepStrictEqual(existingPlan, envelope.plan)) {
        throw new DeviceContextManagerError("plan_conflict", "context runtime handoff conflicts with the local planning journal");
      }
      if (!existingPack) this.store.writePack(envelope.contextPack);
      if (envelope.proposal) this.acceptProposal(envelope.proposal, envelope.contextPack);
      if (!existingPlan) this.recordPlan(envelope.plan);
      return existingPlan ?? envelope.plan;
    });
  }

  recordPlan(plan: DeviceContextPlanJournalV1): DeviceContextPlanJournalV1 {
    if (!isDeviceContextPlanJournalV1(plan)) throw new DeviceContextManagerError("invalid_plan", "context plan journal is invalid");
    const existing = this.store.readPlan(plan.planId);
    if (existing && JSON.stringify(existing) !== JSON.stringify(plan)) {
      throw new DeviceContextManagerError("plan_conflict", `context plan already exists: ${plan.planId}`);
    }
    this.store.writePlan(plan);
    return plan;
  }

  /** Persist a validated state transition after an injected runner or recovery probe. */
  updatePlan(plan: DeviceContextPlanJournalV1): DeviceContextPlanJournalV1 {
    if (!isDeviceContextPlanJournalV1(plan)) throw new DeviceContextManagerError("invalid_plan", "context plan journal is invalid");
    const existing = this.store.readPlan(plan.planId);
    if (existing && existing.contextPackId !== plan.contextPackId) {
      throw new DeviceContextManagerError("plan_conflict", `context plan target already exists: ${plan.planId}`);
    }
    this.store.writePlan(plan);
    return plan;
  }

  /** Execute a declared deterministic playbook against the pack's owned evidence. */
  runLocalPlaybook(
    pack: DeviceContextPackV1,
    planId: string,
    input: DevicePlaybookEvaluationInputV1,
    inputDigest: string,
    now: string,
  ): DeviceContextPlanJournalV1 {
    if (!isDeviceContextPackV1(pack) || pack.provider !== "local_playbook") {
      throw new DeviceContextManagerError("invalid_input", "local playbook execution requires a local_playbook context pack");
    }
    if (!isDevicePlaybookEvaluationInput(input) || !pack.targetDeviceIds.includes(input.targetDeviceId)) {
      throw new DeviceContextManagerError("invalid_input", "local playbook input is not bound to the context pack");
    }
    const snapshot = pack.capabilitySnapshots.find(item => item.snapshotId === input.capabilitySnapshot.snapshotId);
    const factIds = new Set(pack.facts.map(fact => fact.id));
    if (!snapshot || input.observations.some(observation => observation.subjectId !== input.targetDeviceId || !factIds.has(observation.id))) {
      throw new DeviceContextManagerError("invalid_input", "local playbook input uses an unknown snapshot or observation");
    }
    if (typeof inputDigest !== "string" || inputDigest.length === 0 || !Number.isFinite(Date.parse(now))) {
      throw new DeviceContextManagerError("invalid_plan", "local playbook journal metadata is invalid");
    }
    const existing = this.store.readPlan(planId);
    if (existing) {
      if (existing.contextPackId !== pack.id || existing.inputDigest !== inputDigest) {
        throw new DeviceContextManagerError("plan_conflict", `context plan already exists: ${planId}`);
      }
      if (existing.state === "succeeded" || existing.state === "partial" || existing.state === "failed" || existing.state === "unknown") return existing;
    }
    const startedAt = existing?.createdAt ?? now;
    const running: DeviceContextPlanJournalV1 = {
      schemaVersion: "1.0", planId, contextPackId: pack.id, provider: "local_playbook", revision: pack.revision,
      state: "running", playbookId: input.definition.id, inputDigest,
      evidenceRefs: [...pack.evidenceRefs], createdAt: startedAt, updatedAt: now,
    };
    this.recordPlan(running);
    const report = evaluateDevicePlaybook(input);
    const state: DeviceContextPlanStateV1 = report.status;
    const completed: DeviceContextPlanJournalV1 = {
      ...running, state, report,
      evidenceRefs: [...new Set([...running.evidenceRefs, ...report.evidence.flatMap(item => item.observationIds)])],
      updatedAt: report.finishedAt,
    };
    this.store.writePlan(completed);
    return completed;
  }
}

function isDevicePlaybookEvaluationInput(value: DevicePlaybookEvaluationInputV1): boolean {
  return typeof value === "object" && value !== null && typeof value.targetDeviceId === "string"
    && typeof value.now === "string" && typeof value.modelAvailable === "boolean"
    && typeof value.targetDeviceKind === "string" && typeof value.capabilitySnapshot === "object"
    && value.capabilitySnapshot !== null && Array.isArray(value.observations);
}

function validateProposalContext(proposal: DeviceGraphProposalV1, pack: DeviceContextPackV1): void {
  if (!isDeviceContextPackV1(pack) || !isDeviceGraphProposalV1(proposal) || proposal.contextPackId !== pack.id || proposal.provider !== pack.provider) throw new DeviceContextManagerError("invalid_proposal", "proposal does not match context pack");
  const ids = new Set(proposal.nodes.map(node => node.id));
  const targets = new Set(pack.targetDeviceIds);
  const ownerBindings = pack.ownerBindings ?? [];
  const snapshots = new Map(pack.capabilitySnapshots.map(snapshot => [snapshot.deviceId, snapshot]));
  const hasBoundOwner = (node: DeviceGraphProposalV1["nodes"][number]): boolean => ownerBindings.some(binding =>
    binding.ownerKind === node.ownerKind
    && binding.ownerId === node.ownerId
    && (node.targetDeviceId === undefined || binding.targetDeviceIds.includes(node.targetDeviceId)));
  const hasBoundCapability = (node: DeviceGraphProposalV1["nodes"][number]): boolean => {
    if (node.capabilityId === undefined) return true;
    if (node.targetDeviceId === undefined) return false;
    return snapshots.get(node.targetDeviceId)?.capabilities.some(capability => capability.id === node.capabilityId) ?? false;
  };
  if (ids.size !== proposal.nodes.length
    || proposal.nodes.some(node => (node.targetDeviceId !== undefined && !targets.has(node.targetDeviceId))
      || !hasBoundOwner(node)
      || !hasBoundCapability(node)
      || node.dependencyNodeIds.some(dependencyId => !ids.has(dependencyId)))
    || proposal.edges.some(edge => !ids.has(edge.fromNodeId) || !ids.has(edge.toNodeId))) {
    throw new DeviceContextManagerError("invalid_proposal", "proposal graph is not bound to the context targets, capabilities, and owners");
  }
}
