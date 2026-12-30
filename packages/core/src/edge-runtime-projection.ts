import type { EdgeBridgeBindingV1, EdgeRuntimeHealthV1, EdgeRuntimeKindV1 } from "@ling-stack/contracts";

import type { EdgeRuntimeManager } from "./edge-runtime.js";

/** Fields that a paired client may inspect without receiving endpoint details. */
export interface EdgeRuntimeRemoteBindingV1 {
  readonly bindingId: string;
  readonly runtimeId: string;
  readonly deviceId: string;
  readonly transport: EdgeBridgeBindingV1["transport"];
  readonly protocolProfileId: string;
  readonly connectionRevision: string;
  readonly active: boolean;
}

export interface EdgeRuntimeRemoteProjectionV1 {
  readonly schemaVersion: "1.0";
  readonly projection: "edge_runtime_remote";
  readonly runtimeId: string;
  readonly ownerScope: string;
  readonly kind: EdgeRuntimeKindV1;
  readonly runtimeVersion: string;
  readonly runtimeEpoch: number;
  readonly health: EdgeRuntimeHealthV1;
  readonly bindings: readonly EdgeRuntimeRemoteBindingV1[];
  readonly enrolledAt?: string;
  readonly revokedAt?: string;
}

export class EdgeRuntimeRemoteProjectionError extends Error {
  constructor(readonly code: "not_found" | "permission_denied", message: string) {
    super(message);
    this.name = "EdgeRuntimeRemoteProjectionError";
  }
}

/** Owner-scoped health and bridge projection for Mobile/PC clients. */
export class EdgeRuntimeRemoteProjection {
  constructor(readonly manager: EdgeRuntimeManager) {}

  list(ownerScope: string): readonly EdgeRuntimeRemoteProjectionV1[] {
    return this.manager.list(ownerScope).map(project);
  }

  get(ownerScope: string, runtimeId: string): EdgeRuntimeRemoteProjectionV1 {
    const runtime = this.manager.get(runtimeId);
    if (!runtime) throw new EdgeRuntimeRemoteProjectionError("not_found", `edge runtime is not enrolled: ${runtimeId}`);
    if (runtime.identity.ownerScope !== ownerScope) {
      throw new EdgeRuntimeRemoteProjectionError("permission_denied", "edge runtime belongs to another owner scope");
    }
    return project(runtime);
  }
}

function project(runtime: import("@ling-stack/contracts").EdgeRuntimeRecordV1): EdgeRuntimeRemoteProjectionV1 {
  return {
    schemaVersion: "1.0",
    projection: "edge_runtime_remote",
    runtimeId: runtime.identity.runtimeId,
    ownerScope: runtime.identity.ownerScope,
    kind: runtime.identity.kind,
    runtimeVersion: runtime.identity.runtimeVersion,
    runtimeEpoch: runtime.identity.runtimeEpoch,
    health: { ...runtime.health },
    bindings: runtime.bindings.map(binding => ({
      bindingId: binding.bindingId,
      runtimeId: binding.runtimeId,
      deviceId: binding.deviceId,
      transport: binding.transport,
      protocolProfileId: binding.protocolProfileId,
      connectionRevision: binding.connectionRevision,
      active: binding.active,
    })),
    ...(runtime.enrolledAt === undefined ? {} : { enrolledAt: runtime.enrolledAt }),
    ...(runtime.revokedAt === undefined ? {} : { revokedAt: runtime.revokedAt }),
  };
}
