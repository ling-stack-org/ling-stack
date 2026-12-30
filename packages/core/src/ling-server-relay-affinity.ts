import { createHash } from "node:crypto";

export type LingServerRelayWorkerStateV1 = "ready" | "draining";

export interface LingServerRelayWorkerSnapshotV1 {
  readonly serverId: string;
  readonly workerId: string;
  readonly state: LingServerRelayWorkerStateV1;
  readonly activeRouteCount: number;
  readonly drainDeadlineAt?: string;
}

export type LingServerRelayAffinityErrorCodeV1 =
  | "invalid_worker"
  | "worker_not_assigned"
  | "worker_draining"
  | "invalid_route";

export class LingServerRelayAffinityError extends Error {
  constructor(readonly code: LingServerRelayAffinityErrorCodeV1, message: string) {
    super(message);
    this.name = "LingServerRelayAffinityError";
  }
}

export interface LingServerRelayAffinityOptionsV1 {
  readonly serverId: string;
  readonly workerId: string;
  readonly workerIds: readonly string[];
  readonly now?: () => string;
}

/**
 * Deterministic rendezvous-hash affinity for relay routes.
 *
 * Every control worker can compute the same owner from the route id and the
 * configured worker set. Existing routes stay usable while the local worker
 * drains, while new routes are rejected after drain starts. This class does
 * not claim shared worker membership or durable failover state. Those remain a
 * deployment concern.
 */
export class LingServerRelayAffinityV1 {
  readonly #serverId: string;
  readonly #workerId: string;
  readonly #workerIds: readonly string[];
  readonly #now: () => string;
  readonly #activeRoutes = new Map<string, number>();
  #readActiveRoutes?: () => Iterable<string>;
  #state: LingServerRelayWorkerStateV1 = "ready";
  #drainDeadlineAt?: string;

  constructor(options: LingServerRelayAffinityOptionsV1) {
    if (!nonEmpty(options.serverId) || !nonEmpty(options.workerId)) {
      throw new LingServerRelayAffinityError("invalid_worker", "server and worker ids are required");
    }
    const workerIds = [...new Set(options.workerIds.filter(nonEmpty))].sort();
    if (workerIds.length === 0 || !workerIds.includes(options.workerId)) {
      throw new LingServerRelayAffinityError("invalid_worker", "worker id must be present in the worker set");
    }
    this.#serverId = options.serverId;
    this.#workerId = options.workerId;
    this.#workerIds = workerIds;
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  get workerId(): string { return this.#workerId; }
  get state(): LingServerRelayWorkerStateV1 { return this.#state; }

  ownerFor(routeId: string): string {
    assertRouteId(routeId);
    let owner = this.#workerIds[0]!;
    let best = "";
    for (const workerId of this.#workerIds) {
      const score = createHash("sha256").update(`${this.#serverId}\0${routeId}\0${workerId}`).digest("hex");
      if (score > best) {
        best = score;
        owner = workerId;
      }
    }
    return owner;
  }

  canOpen(routeId: string): boolean {
    assertRouteId(routeId);
    return this.ownerFor(routeId) === this.#workerId && this.#state === "ready";
  }

  assertCanOpen(routeId: string): void {
    assertRouteId(routeId);
    if (this.ownerFor(routeId) !== this.#workerId) {
      throw new LingServerRelayAffinityError("worker_not_assigned", "relay route belongs to another worker");
    }
    if (this.#state !== "ready") {
      throw new LingServerRelayAffinityError("worker_draining", "draining relay worker cannot accept a new route");
    }
  }

  openRoute(routeId: string): void {
    this.assertCanOpen(routeId);
    this.#activeRoutes.set(routeId, (this.#activeRoutes.get(routeId) ?? 0) + 1);
  }

  /** A listener with durable channels supplies live allocations, including those opened before restart. */
  observeActiveRoutes(read: () => Iterable<string>): () => void {
    this.#readActiveRoutes = read;
    return () => {
      if (this.#readActiveRoutes === read) this.#readActiveRoutes = undefined;
    };
  }

  assertCanUse(routeId: string): void {
    assertRouteId(routeId);
    if (this.ownerFor(routeId) !== this.#workerId) {
      throw new LingServerRelayAffinityError("worker_not_assigned", "relay route belongs to another worker");
    }
  }

  closeRoute(routeId: string): void {
    assertRouteId(routeId);
    const count = this.#activeRoutes.get(routeId) ?? 0;
    if (count <= 1) this.#activeRoutes.delete(routeId);
    else this.#activeRoutes.set(routeId, count - 1);
  }

  beginDrain(timeoutMs: number): LingServerRelayWorkerSnapshotV1 {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
      throw new LingServerRelayAffinityError("invalid_worker", "drain timeout must be a positive integer");
    }
    this.#state = "draining";
    this.#drainDeadlineAt = new Date(Date.parse(this.#now()) + timeoutMs).toISOString();
    return this.snapshot();
  }

  snapshot(): LingServerRelayWorkerSnapshotV1 {
    let activeRouteCount = 0;
    for (const count of this.#activeRoutes.values()) activeRouteCount += count;
    if (this.#readActiveRoutes) {
      for (const routeId of this.#readActiveRoutes()) {
        if (this.ownerFor(routeId) === this.#workerId) activeRouteCount++;
      }
    }
    return {
      serverId: this.#serverId,
      workerId: this.#workerId,
      state: this.#state,
      activeRouteCount,
      ...(this.#drainDeadlineAt === undefined ? {} : { drainDeadlineAt: this.#drainDeadlineAt }),
    };
  }
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function assertRouteId(routeId: string): void {
  if (!nonEmpty(routeId) || routeId.length > 256) {
    throw new LingServerRelayAffinityError("invalid_route", "relay route id is invalid");
  }
}
