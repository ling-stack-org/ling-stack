import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  isDeviceContextModelBindingV1,
  isDeviceGraphProposalV1,
  type DeviceContextHandoffReasonV1,
  type DeviceContextModelBindingV1,
  type DeviceContextPackV1,
  type DeviceContextPlanJournalV1,
  type DeviceContextRecoveryV1,
  type DeviceGraphProposalV1,
  type DevicePlaybookEvaluationInputV1,
} from "@ling-stack/contracts";

import { DeviceContextManager, DeviceContextManagerError, type DeviceContextPlanClaimSlot, type DeviceContextStore } from "./device-context.js";
import { deviceGraphFingerprint } from "./device-graph-fingerprint.js";

// The Daemon bounds provider calls to 90 seconds. The claim also covers result validation and persistence.
const MODEL_PLAN_LEASE_MS = 120_000;
const memoryClaims = new WeakMap<DeviceContextStore, Map<string, NonNullable<DeviceContextPlanClaimSlot["claim"]>>>();

export interface DeviceContextModelPlanRequestV1 {
  readonly pack: DeviceContextPackV1;
  readonly model: DeviceContextModelBindingV1;
}

export interface DeviceContextModelPlanResultV1 {
  readonly proposal: DeviceGraphProposalV1;
  readonly evidenceRefs?: readonly string[];
}

/** Runtime adapter for a real provider, a fixture, or a local model. */
export interface DeviceContextModelPlannerV1 {
  readonly plan: (request: DeviceContextModelPlanRequestV1) => DeviceContextModelPlanResultV1 | Promise<DeviceContextModelPlanResultV1>;
}

export interface DeviceContextRecoveryEvidenceInputV1 {
  readonly state: DeviceContextRecoveryV1["state"];
  readonly evidenceRefs: readonly string[];
}

export interface DeviceContextRunnerFallbackV1 {
  readonly planId: string;
  readonly revision: string;
  readonly input: DevicePlaybookEvaluationInputV1;
  readonly inputDigest: string;
  readonly handoffReason: DeviceContextHandoffReasonV1;
  readonly handoffEvidenceRefs: readonly string[];
  readonly recovery?: DeviceContextRecoveryEvidenceInputV1;
}

export interface DeviceContextRunnerRequestV1 {
  readonly pack: DeviceContextPackV1;
  readonly planId: string;
  readonly model: DeviceContextModelBindingV1;
  readonly planner: DeviceContextModelPlannerV1;
  readonly now: string;
  readonly fallback?: DeviceContextRunnerFallbackV1;
  readonly recovery?: DeviceContextRecoveryEvidenceInputV1;
}

export class DeviceContextRunnerError extends Error {
  constructor(readonly code: "invalid_request" | "invalid_result" | "plan_conflict", message: string) {
    super(message);
    this.name = "DeviceContextRunnerError";
  }
}

/**
 * Binds model planning to the same durable context journal used by local
 * playbooks. The planner is injected so provider failures and recovery can be
 * exercised without sending a real request.
 */
export class DeviceContextRunner {
  readonly #inflight = new Map<string, {
    request: DeviceContextRunnerRequestV1;
    result: Promise<DeviceContextPlanJournalV1>;
    expiresAt: number;
  }>();

  constructor(readonly manager: DeviceContextManager, private readonly clock = Date.now) {}

  async run(request: DeviceContextRunnerRequestV1): Promise<DeviceContextPlanJournalV1> {
    this.validateRequest(request);
    if (request.fallback?.planId === request.planId) {
      throw new DeviceContextRunnerError("invalid_request", "model and fallback plans must have different ids");
    }

    const active = this.#inflight.get(request.planId);
    if (active) {
      if (!isDeepStrictEqual(active.request.pack, request.pack) || !isDeepStrictEqual(active.request.model, request.model)
        || !isDeepStrictEqual(active.request.fallback, request.fallback) || !isDeepStrictEqual(active.request.recovery, request.recovery)) {
        throw new DeviceContextRunnerError("plan_conflict", "An active plan has different inputs.");
      }
      return this.clock() < active.expiresAt ? active.result : this.runOnce(request);
    }
    const result = Promise.resolve().then(() => this.runOnce(request));
    this.#inflight.set(request.planId, { request, result, expiresAt: this.clock() + MODEL_PLAN_LEASE_MS });
    try {
      return await result;
    } finally {
      this.#inflight.delete(request.planId);
    }
  }

  private withClaim<T>(planId: string, update: (slot: DeviceContextPlanClaimSlot) => T): T {
    const store = this.manager.store;
    if (store.withModelPlanClaim) return store.withModelPlanClaim(planId, update);
    let claims = memoryClaims.get(store);
    if (!claims) memoryClaims.set(store, claims = new Map());
    const slot: DeviceContextPlanClaimSlot = { claim: claims.get(planId) };
    const result = update(slot);
    if (slot.claim) claims.set(planId, slot.claim);
    else claims.delete(planId);
    return result;
  }

  private async runOnce(request: DeviceContextRunnerRequestV1): Promise<DeviceContextPlanJournalV1> {
    const owner = randomUUID();
    const start = this.withClaim(request.planId, slot => {
      const plan = this.preparePlan(request, slot, owner);
      return { plan, owned: slot.claim?.owner === owner };
    });
    if (!start.owned) return start.plan;

    let outcome: { result: DeviceContextModelPlanResultV1 } | { error: unknown };
    try {
      outcome = { result: await request.planner.plan({ pack: request.pack, model: request.model }) };
    } catch (error) {
      outcome = { error };
    }
    return this.withClaim(request.planId, slot => {
      const current = this.manager.store.readPlan(request.planId);
      if (!current) throw new DeviceContextRunnerError("plan_conflict", "The running plan journal is unavailable.");
      if (current.state !== "running" || slot.claim?.owner !== owner) return current;
      const expired = this.clock() >= slot.claim.expiresAt;
      delete slot.claim;
      if (expired) return this.interrupt(request, current);
      const stale = this.rejectStalePack(request, current);
      if (stale) return stale;
      if ("result" in outcome) return this.acceptModelResult(request, current, outcome.result);
      if (outcome.error instanceof DeviceContextRunnerError && outcome.error.code === "invalid_result") {
        return this.invalidModelResult(request, current);
      }
      const unknown = this.manager.updatePlan({
        ...current, state: "unknown", recovery: this.recovery(request.planId, request.recovery, request.now), updatedAt: request.now,
      });
      return request.fallback ? this.runFallback(request, unknown, "provider_error") : unknown;
    });
  }

  private preparePlan(request: DeviceContextRunnerRequestV1, slot: DeviceContextPlanClaimSlot, owner: string): DeviceContextPlanJournalV1 {
    const existing = this.manager.store.readPlan(request.planId);
    if (existing && (existing.contextPackId !== request.pack.id || existing.provider !== "model"
      || existing.revision !== request.pack.revision || existing.inputDigest !== request.pack.sourceDigest
      || (existing.modelBinding !== undefined && !isDeepStrictEqual(existing.modelBinding, request.model)))) {
      throw new DeviceContextRunnerError("plan_conflict", "The plan ID is bound to different planning inputs.");
    }
    if (existing && !existing.modelBinding) {
      if (isTerminal(existing.state)) return existing;
      if (existing.state === "running") {
        return this.manager.updatePlan({
          ...existing, state: "unknown", recovery: this.recovery(existing.planId, request.recovery, request.now),
          updatedAt: request.now,
        });
      }
      throw new DeviceContextRunnerError("plan_conflict", "The recorded plan has no model identity.");
    }
    const fallback = request.fallback;
    const existingFallback = fallback && this.manager.store.readPlan(fallback.planId);
    if (existingFallback && fallback) {
      if (!existing || existingFallback.contextPackId !== request.pack.id || existingFallback.provider !== "local_playbook"
        || existingFallback.revision !== fallback.revision || existingFallback.inputDigest !== fallback.inputDigest
        || existingFallback.handoff?.fromPlanId !== existing.planId || !isDeepStrictEqual(existingFallback.modelBinding, request.model)) {
        throw new DeviceContextRunnerError("plan_conflict", "The fallback ID is bound to different planning inputs.");
      }
      if (isTerminal(existingFallback.state)) return existingFallback;
    }
    if (existing && isTerminal(existing.state)) {
      return existing.state === "unknown" && request.fallback
        ? this.runFallback(request, existing, "interrupted")
        : existing;
    }
    const inputFingerprint = deviceGraphFingerprint([request.pack, request.model, request.fallback ?? null, request.recovery ?? null]);
    if (existing?.state === "running") {
      if (slot.claim && this.clock() < slot.claim.expiresAt) {
        if (slot.claim.inputFingerprint !== inputFingerprint) throw new DeviceContextRunnerError("plan_conflict", "An active plan has different inputs.");
        return existing;
      }
      delete slot.claim;
      return this.interrupt(request, existing);
    }

    const running: DeviceContextPlanJournalV1 = {
      schemaVersion: "1.0",
      planId: request.planId,
      contextPackId: request.pack.id,
      provider: "model",
      revision: request.pack.revision,
      modelBinding: request.model,
      state: "running",
      inputDigest: request.pack.sourceDigest,
      evidenceRefs: [...request.pack.evidenceRefs],
      createdAt: existing?.createdAt ?? request.now,
      updatedAt: request.now,
    };
    if (existing) {
      this.manager.updatePlan(running);
    } else {
      this.manager.recordPlan(running);
    }

    slot.claim = { owner, expiresAt: this.clock() + MODEL_PLAN_LEASE_MS, inputFingerprint };
    return running;
  }

  private interrupt(request: DeviceContextRunnerRequestV1, running: DeviceContextPlanJournalV1): DeviceContextPlanJournalV1 {
    const interrupted = this.manager.updatePlan({
      ...running, state: "unknown", recovery: this.recovery(running.planId, request.recovery, request.now), updatedAt: request.now,
    });
    return request.fallback ? this.runFallback(request, interrupted, "interrupted") : interrupted;
  }

  private acceptModelResult(
    request: DeviceContextRunnerRequestV1,
    running: DeviceContextPlanJournalV1,
    result: DeviceContextModelPlanResultV1,
  ): DeviceContextPlanJournalV1 {
    if (!result || !isDeviceGraphProposalV1(result.proposal)
      || result.proposal.contextPackId !== request.pack.id
      || result.proposal.provider !== "model"
      || result.proposal.observationIds.some(id => !request.pack.facts.some(fact => fact.id === id))) {
      return this.invalidModelResult(request, running);
    }
    try {
      this.manager.acceptProposal(result.proposal, request.pack);
    } catch (error) {
      if (!(error instanceof DeviceContextManagerError) || error.code !== "invalid_proposal") throw error;
      return this.invalidModelResult(request, running);
    }
    return this.manager.updatePlan({
      ...running,
      state: "succeeded",
      proposalId: result.proposal.proposalId,
      evidenceRefs: [...new Set([...running.evidenceRefs, ...(result.evidenceRefs ?? []), ...result.proposal.observationIds])],
      updatedAt: request.now,
    });
  }

  private rejectStalePack(
    request: DeviceContextRunnerRequestV1,
    running: DeviceContextPlanJournalV1,
  ): DeviceContextPlanJournalV1 | undefined {
    const current = this.manager.store.readPack(request.pack.id);
    if (current && JSON.stringify(current) === JSON.stringify(request.pack)) return undefined;
    return this.manager.updatePlan({
      ...running, state: "unknown", recovery: this.recovery(request.planId, {
        state: "unknown", evidenceRefs: ["context:pack-changed"],
      }, request.now),
    });
  }

  private runFallback(
    request: DeviceContextRunnerRequestV1,
    modelPlan: DeviceContextPlanJournalV1,
    reason: DeviceContextHandoffReasonV1,
  ): DeviceContextPlanJournalV1 {
    const fallback = request.fallback;
    if (!fallback) return modelPlan;
    if (fallback.handoffEvidenceRefs.length === 0) {
      throw new DeviceContextRunnerError("invalid_request", "fallback handoff evidence is required");
    }
    const pack = this.manager.rebuild(request.pack, "local_playbook", fallback.revision);
    const plan = this.manager.runLocalPlaybook(pack, fallback.planId, fallback.input, fallback.inputDigest, request.now);
    const recovery = fallback.recovery ?? {
      state: plan.state === "succeeded" ? "recovered" : "unknown",
      evidenceRefs: [...fallback.handoffEvidenceRefs],
    } satisfies DeviceContextRecoveryEvidenceInputV1;
    if (recovery.evidenceRefs.length === 0) {
      throw new DeviceContextRunnerError("invalid_request", "fallback recovery evidence is required");
    }
    return this.manager.updatePlan({
      ...plan,
      modelBinding: request.model,
      evidenceRefs: [...new Set([...plan.evidenceRefs, ...fallback.handoffEvidenceRefs, ...recovery.evidenceRefs])],
      handoff: {
        fromPlanId: modelPlan.planId,
        fromProvider: modelPlan.provider,
        fromRevision: modelPlan.revision,
        toPlanId: plan.planId,
        toProvider: plan.provider,
        toRevision: plan.revision,
        reason,
        evidenceRefs: [...fallback.handoffEvidenceRefs],
        handedOffAt: request.now,
      },
      recovery: {
        sourcePlanId: modelPlan.planId,
        state: recovery.state,
        evidenceRefs: [...recovery.evidenceRefs],
        recoveredAt: request.now,
      },
      updatedAt: request.now,
    });
  }

  private recovery(sourcePlanId: string, input: DeviceContextRecoveryEvidenceInputV1 | undefined, now: string): DeviceContextRecoveryV1 {
    return {
      sourcePlanId,
      state: input?.state ?? "unknown",
      evidenceRefs: [...input?.evidenceRefs ?? []],
      recoveredAt: now,
    };
  }

  private invalidModelResult(
    request: DeviceContextRunnerRequestV1,
    running: DeviceContextPlanJournalV1,
  ): DeviceContextPlanJournalV1 {
    const evidenceRef = "context:model-invalid-result";
    const unknown = this.manager.updatePlan({
      ...running,
      state: "unknown",
      evidenceRefs: [...new Set([...running.evidenceRefs, evidenceRef])],
      recovery: this.recovery(request.planId, {
        state: "unknown",
        evidenceRefs: [...new Set([...(request.recovery?.evidenceRefs ?? []), evidenceRef])],
      }, request.now),
      updatedAt: request.now,
    });
    return request.fallback ? this.runFallback(request, unknown, "invalid_result") : unknown;
  }

  private validateRequest(request: DeviceContextRunnerRequestV1): void {
    if (!request || !request.pack || request.pack.provider !== "model"
      || typeof request.planId !== "string" || request.planId.length === 0
      || !isDeviceContextModelBindingV1(request.model)
      || !request.planner || typeof request.planner.plan !== "function"
      || typeof request.now !== "string" || !Number.isFinite(Date.parse(request.now))) {
      throw new DeviceContextRunnerError("invalid_request", "model context runner request is invalid");
    }
  }
}

function isTerminal(state: DeviceContextPlanJournalV1["state"]): boolean {
  return state === "succeeded" || state === "partial" || state === "failed" || state === "unknown";
}
