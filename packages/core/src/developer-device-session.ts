import type {
  DeveloperArtifactPinV1,
  DeveloperDeviceExecutorLeaseV1,
  DeveloperDeviceSessionV1,
  DeveloperJobKindV1,
  DeveloperJobRecordV1,
  DeveloperSessionModeV1,
  DeveloperTargetPinV1,
  DeveloperToolBindingV1,
} from "@ling-stack/contracts";
import {
  isDeveloperArtifactPinV1,
  isDeveloperDeviceExecutorLeaseV1,
  isDeveloperDeviceSessionV1,
  isDeveloperJobRecordV1,
  isDeveloperTargetPinV1,
  isDeveloperToolBindingV1,
} from "@ling-stack/contracts";
import type {
  SqliteDeveloperDeviceSessionStore,
  VersionedDeveloperDeviceSessionV1,
} from "./storage/sqlite/developer-device-session-store.js";

export class DeveloperDeviceSessionError extends Error {
  constructor(readonly code: "duplicate_session" | "missing_session" | "invalid_transition" | "target_changed" | "authorization_expired" | "missing_job" | "executor_unavailable", message: string) { super(message); this.name = "DeveloperDeviceSessionError"; }
}

export interface OpenDeveloperDeviceSessionInput {
  readonly sessionId: string;
  readonly ownerId: string;
  readonly workspaceId: string;
  readonly mode: DeveloperSessionModeV1;
  readonly target: DeveloperTargetPinV1;
  readonly effectiveCapabilities: readonly string[];
  readonly tools?: readonly DeveloperToolBindingV1[];
  readonly now: string;
}

export interface DeveloperDeviceSessionPersistence {
  getVersioned(sessionId: string): VersionedDeveloperDeviceSessionV1 | undefined;
  list(): readonly VersionedDeveloperDeviceSessionV1[];
  save(session: DeveloperDeviceSessionV1, expectedRevision?: number): VersionedDeveloperDeviceSessionV1;
  recoverInFlight?(now: string): readonly DeveloperDeviceSessionV1[];
}

export interface DeveloperDeviceSessionManagerOptions {
  readonly persistence?: DeveloperDeviceSessionPersistence | SqliteDeveloperDeviceSessionStore;
  /** Trusted host lookup. Verify the live process nonce and ownership before returning a lease. */
  readonly executorLease?: (job: DeveloperJobRecordV1, session: DeveloperDeviceSessionV1) => DeveloperDeviceExecutorLeaseV1 | undefined;
}

export class DeveloperDeviceSessionManager {
  private readonly sessions = new Map<string, DeveloperDeviceSessionV1>();
  private readonly jobs = new Map<string, DeveloperJobRecordV1>();
  private readonly persistence?: DeveloperDeviceSessionPersistence;
  private readonly executorLease?: DeveloperDeviceSessionManagerOptions["executorLease"];
  private readonly revisions = new Map<string, number>();

  constructor(options: DeveloperDeviceSessionManagerOptions = {}) {
    this.persistence = options.persistence;
    this.executorLease = options.executorLease;
  }

  open(input: OpenDeveloperDeviceSessionInput): DeveloperDeviceSessionV1 {
    if (this.sessions.has(input.sessionId) || this.persistence?.getVersioned(input.sessionId)) {
      throw new DeveloperDeviceSessionError("duplicate_session", `Session already exists: ${input.sessionId}`);
    }
    const session: DeveloperDeviceSessionV1 = {
      schemaVersion: "1.0", sessionId: input.sessionId, ownerId: input.ownerId, workspaceId: input.workspaceId,
      mode: input.mode, state: "created", target: input.target, effectiveCapabilities: [...input.effectiveCapabilities],
      tools: [...(input.tools ?? [])], jobs: [], createdAt: input.now, updatedAt: input.now,
    };
    if (!isDeveloperTargetPinV1(input.target) || !input.effectiveCapabilities.every(item => typeof item === "string" && item.length > 0)
      || !(input.tools ?? []).every(isDeveloperToolBindingV1) || !isDeveloperDeviceSessionV1(session)) {
      throw new DeveloperDeviceSessionError("invalid_transition", `Invalid developer session: ${input.sessionId}`);
    }
    return this.saveSession(session);
  }

  authorize(sessionId: string, now: string): DeveloperDeviceSessionV1 { return this.update(sessionId, { state: "authorized", updatedAt: now }); }
  suspend(sessionId: string, now: string): DeveloperDeviceSessionV1 { return this.update(sessionId, { state: "suspended", updatedAt: now }); }
  revoke(sessionId: string, now: string): DeveloperDeviceSessionV1 { return this.update(sessionId, { state: "revoked", updatedAt: now }); }
  get(sessionId: string, options: { readonly refresh?: boolean } = {}): DeveloperDeviceSessionV1 {
    const current = this.sessions.get(sessionId);
    if (current && (!options.refresh || !this.persistence)) return current;
    const persisted = this.persistence?.getVersioned(sessionId);
    if (persisted) {
      this.remember(persisted.record, persisted.revision);
      return persisted.record;
    }
    throw new DeveloperDeviceSessionError("missing_session", `Unknown developer session: ${sessionId}`);
  }

  list(filters: { readonly ownerId?: string; readonly workspaceId?: string } = {}): readonly DeveloperDeviceSessionV1[] {
    const records = new Map<string, DeveloperDeviceSessionV1>();
    for (const session of this.sessions.values()) records.set(session.sessionId, session);
    for (const persisted of this.persistence?.list() ?? []) {
      this.remember(persisted.record, persisted.revision);
      records.set(persisted.record.sessionId, persisted.record);
    }
    return [...records.values()]
      .filter(session => filters.ownerId === undefined || session.ownerId === filters.ownerId)
      .filter(session => filters.workspaceId === undefined || session.workspaceId === filters.workspaceId)
      .sort((left, right) => left.sessionId.localeCompare(right.sessionId));
  }

  recoverAfterRestart(now: string): readonly DeveloperDeviceSessionV1[] {
    const recovered = this.persistence?.recoverInFlight?.(now) ?? [];
    for (const session of recovered) {
      const revision = this.persistence?.getVersioned(session.sessionId)?.revision;
      this.remember(session, revision);
    }
    return recovered;
  }

  startJob(sessionId: string, jobId: string, kind: DeveloperJobKindV1, now: string, artifact?: DeveloperArtifactPinV1): DeveloperJobRecordV1 {
    const session = this.get(sessionId);
    if (session.state !== "authorized" && session.state !== "running" && session.state !== "reconnecting") throw new DeveloperDeviceSessionError("invalid_transition", `Session is not authorized: ${sessionId}`);
    if (this.jobs.has(jobId) || this.findJob(jobId)) throw new DeveloperDeviceSessionError("invalid_transition", `Job already exists: ${jobId}`);
    if (artifact && !isDeveloperArtifactPinV1(artifact)) throw new DeveloperDeviceSessionError("invalid_transition", `Invalid artifact for ${jobId}`);
    const job: DeveloperJobRecordV1 = { jobId, kind, state: "running", sessionId, targetDeviceId: session.target.deviceId, ...(artifact ? { artifact } : {}), startedAt: now, reconnectRevision: 0, outputRefs: [] };
    if (!isDeveloperJobRecordV1(job)) throw new DeveloperDeviceSessionError("invalid_transition", `Invalid developer job: ${jobId}`);
    this.saveSession({ ...session, state: "running", jobs: [...session.jobs, job], updatedAt: now });
    return job;
  }

  completeJob(
    jobId: string,
    state: Extract<DeveloperJobRecordV1["state"], "succeeded" | "failed" | "unknown" | "cancelled">,
    now: string,
    outputRefs: readonly string[] = [],
    errorCode?: DeveloperJobRecordV1["errorCode"],
    options: { readonly continueSession?: boolean } = {},
  ): DeveloperJobRecordV1 {
    const job = this.findJob(jobId); if (!job) throw new DeveloperDeviceSessionError("missing_job", `Unknown developer job: ${jobId}`);
    if (job.state !== "running" && job.state !== "queued") throw new DeveloperDeviceSessionError("invalid_transition", `Developer job is already terminal: ${jobId}`);
    const updated = { ...job, state, finishedAt: now, outputRefs: [...outputRefs], ...(errorCode ? { errorCode } : {}) };
    if (!isDeveloperJobRecordV1(updated)) throw new DeveloperDeviceSessionError("invalid_transition", `Invalid completion for ${jobId}`);
    const session = this.get(job.sessionId);
    const jobs = session.jobs.map(item => item.jobId === jobId ? updated : item);
    const sessionState = session.state === "suspended" || session.state === "revoked" ? session.state
      : state === "succeeded" && !jobs.some(item => item.state === "running") ? (options.continueSession ? "authorized" : "completed")
      : state === "failed" ? "failed" : session.state;
    this.saveSession({ ...session, state: sessionState, jobs, updatedAt: now });
    return updated;
  }

  reconnectJob(jobId: string, target: DeveloperTargetPinV1, now: string): DeveloperJobRecordV1 {
    const sessionId = this.findJob(jobId)?.sessionId;
    if (!sessionId) throw new DeveloperDeviceSessionError("missing_job", `Unknown developer job: ${jobId}`);
    const session = this.get(sessionId, { refresh: true });
    const job = session.jobs.find(item => item.jobId === jobId && item.sessionId === sessionId);
    if (!job) throw new DeveloperDeviceSessionError("missing_job", `Unknown developer job: ${jobId}`);
    if (session.state === "revoked" || session.state === "suspended") {
      throw new DeveloperDeviceSessionError("authorization_expired", `Session is not authorized: ${session.sessionId}`);
    }
    // A reconnect is a recovery operation for a journaled uncertain attempt.
    // A still-running job belongs to its current executor and must not be
    // reattached through another caller, which could duplicate native I/O.
    if (job.state !== "unknown") {
      throw new DeveloperDeviceSessionError("invalid_transition", `Developer job is not awaiting reconnect: ${jobId}`);
    }
    if (job.targetDeviceId !== target.deviceId || session.target.deviceId !== target.deviceId
      || session.target.kind !== target.kind
      || session.target.connectionRevision !== target.connectionRevision
      || session.target.profileRevision !== target.profileRevision
      || session.target.authorizationRevision !== target.authorizationRevision
      || session.target.transports.length !== target.transports.length
      || session.target.transports.some((transport, index) => transport !== target.transports[index])) {
      throw new DeveloperDeviceSessionError("target_changed", `Pinned target changed for ${jobId}`);
    }
    const lease = this.executorLease?.(job, session);
    // The journal timestamp can originate from a client. Only the host clock determines lease validity.
    const checkedAt = Date.now();
    if (!isDeveloperDeviceExecutorLeaseV1(lease) || lease.sessionId !== sessionId || lease.jobId !== jobId
      || lease.targetDeviceId !== session.target.deviceId || lease.connectionRevision !== session.target.connectionRevision
      || Date.parse(lease.issuedAt) > checkedAt || Date.parse(lease.expiresAt) <= checkedAt) {
      throw new DeveloperDeviceSessionError("executor_unavailable", `No supervised native executor can reattach developer job: ${jobId}`);
    }
    const { finishedAt, errorCode, ...active } = job;
    const updated = { ...active, state: "running" as const, reconnectRevision: job.reconnectRevision + 1 };
    const saved = this.saveSession({ ...session, state: "running", jobs: session.jobs.map(item => item.jobId === jobId ? updated : item), updatedAt: now, lastReconciledAt: now });
    return saved.jobs.find(item => item.jobId === jobId) ?? updated;
  }

  private update(sessionId: string, patch: Partial<Pick<DeveloperDeviceSessionV1, "state" | "updatedAt" | "lastReconciledAt">>): DeveloperDeviceSessionV1 {
    const session = this.get(sessionId);
    if (session.state === "revoked" && patch.state !== "revoked") throw new DeveloperDeviceSessionError("authorization_expired", `Session is revoked: ${sessionId}`);
    const updated = { ...session, ...patch };
    if (!isDeveloperDeviceSessionV1(updated)) throw new DeveloperDeviceSessionError("invalid_transition", `Invalid developer session state: ${sessionId}`);
    return this.saveSession(updated);
  }

  private saveSession(session: DeveloperDeviceSessionV1): DeveloperDeviceSessionV1 {
    const currentRevision = this.revisions.get(session.sessionId);
    const persisted = this.persistence?.save(session, currentRevision);
    if (persisted) this.revisions.set(session.sessionId, persisted.revision);
    this.remember(session, persisted?.revision);
    return session;
  }

  private remember(session: DeveloperDeviceSessionV1, revision?: number): void {
    this.sessions.set(session.sessionId, session);
    if (revision !== undefined) this.revisions.set(session.sessionId, revision);
    for (const job of session.jobs) this.jobs.set(job.jobId, job);
  }

  private findJob(jobId: string): DeveloperJobRecordV1 | undefined {
    const inMemory = this.jobs.get(jobId);
    if (inMemory) return inMemory;
    for (const persisted of this.persistence?.list() ?? []) {
      this.remember(persisted.record, persisted.revision);
      const job = persisted.record.jobs.find(item => item.jobId === jobId);
      if (job) return job;
    }
    return undefined;
  }
}
