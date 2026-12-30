import type { DeviceTaskGraphRecordV1 } from "./device-task-graph.js";
import {
  DeviceTaskGraphRuntimeRouter,
} from "./device-task-graph-runtime.js";
import type { DeviceTaskGraphDispatchReportV1 } from "./device-task-graph-coordinator.js";

export interface DeviceTaskGraphSchedulerOptionsV1 {
  readonly router: DeviceTaskGraphRuntimeRouter;
  /** Returns the durable graph ids eligible for a dispatch pass. */
  readonly listGraphIds: () => readonly string[];
  /** Recovers expired leases before a new pass is selected. */
  readonly recoverExpired?: () => readonly DeviceTaskGraphRecordV1[];
  /** Maximum number of graph-owned dispatches allowed in one pass. */
  readonly maxConcurrentGraphs?: number;
}

export interface DeviceTaskGraphSchedulerFailureV1 {
  readonly graphId: string;
  readonly error: unknown;
}

export interface DeviceTaskGraphSchedulerTickV1 {
  readonly recoveredGraphIds: readonly string[];
  readonly selectedGraphIds: readonly string[];
  readonly reports: readonly DeviceTaskGraphDispatchReportV1[];
  readonly failures: readonly DeviceTaskGraphSchedulerFailureV1[];
}

/**
 * Runs explicit graph dispatch passes with a bounded number of owners in flight.
 * Each selected graph contributes one ready node per tick. A later tick is
 * required for another node, which keeps the scheduler from replaying an
 * uncertain mutation while a previous owner call is still active.
 */
export class DeviceTaskGraphScheduler {
  readonly router: DeviceTaskGraphRuntimeRouter;
  readonly listGraphIds: () => readonly string[];
  readonly recoverExpired: () => readonly DeviceTaskGraphRecordV1[];
  readonly maxConcurrentGraphs: number;
  readonly #activeGraphs = new Set<string>();

  constructor(options: DeviceTaskGraphSchedulerOptionsV1) {
    if (!Number.isSafeInteger(options.maxConcurrentGraphs ?? 1) || (options.maxConcurrentGraphs ?? 1) <= 0) {
      throw new Error("graph scheduler concurrency must be a positive integer");
    }
    this.router = options.router;
    this.listGraphIds = options.listGraphIds;
    this.recoverExpired = options.recoverExpired ?? (() => []);
    this.maxConcurrentGraphs = options.maxConcurrentGraphs ?? 1;
  }

  get activeGraphIds(): readonly string[] { return [...this.#activeGraphs]; }

  async tick(graphIds: readonly string[] = this.listGraphIds()): Promise<DeviceTaskGraphSchedulerTickV1> {
    const recovered = this.recoverExpired();
    const recoveredGraphIds = recovered.map(record => record.graph.id);
    const selectedGraphIds: string[] = [];
    const seen = new Set<string>();
    for (const graphId of graphIds) {
      if (!graphId || seen.has(graphId) || this.#activeGraphs.has(graphId)) continue;
      seen.add(graphId);
      selectedGraphIds.push(graphId);
      if (selectedGraphIds.length >= this.maxConcurrentGraphs) break;
    }
    for (const graphId of selectedGraphIds) this.#activeGraphs.add(graphId);

    const settled = await Promise.all(selectedGraphIds.map(async graphId => {
      try {
        return { graphId, report: await this.router.dispatchReady(graphId, { maxNodes: 1 }) };
      } catch (error) {
        return { graphId, error };
      } finally {
        this.#activeGraphs.delete(graphId);
      }
    }));
    const reports: DeviceTaskGraphDispatchReportV1[] = [];
    const failures: DeviceTaskGraphSchedulerFailureV1[] = [];
    for (const result of settled) {
      if (result.report !== undefined) reports.push(result.report);
      else failures.push({ graphId: result.graphId, error: result.error });
    }
    return { recoveredGraphIds, selectedGraphIds, reports, failures };
  }
}
