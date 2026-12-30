import { isDeepStrictEqual } from "node:util";

import {
  isEdgeTargetDiscoveryV1, type EdgeBridgeBindingV1, type EdgeRuntimeOperationRequestV1,
} from "@ling-stack/contracts";

import { deviceCapabilityBindingDigest } from "./device-fabric-target-binding.js";
import type { EdgeRuntimeBridgeExecutionV1 } from "./edge-runtime-executor.js";

export type EdgeTargetDiscoveryProjectionV1 = {
  readonly bindingId: string;
  readonly deviceId: string;
  readonly connectionRevision: string;
  readonly protocolProfileId: string;
  readonly transport: EdgeBridgeBindingV1["transport"];
  readonly snapshotId: string;
  readonly adapterId: string;
  readonly adapterVersion: string;
  readonly contractMajor: 1;
  readonly observedAt: string;
  readonly freshnessUntil: string;
  readonly capabilities: readonly { readonly id: string; readonly schemaVersion: string; readonly digest: string }[];
};

/** The bridge is local. Only identifiers and schema digests may leave the executor. */
export function evaluateEdgeDiscovery(
  request: EdgeRuntimeOperationRequestV1, binding: EdgeBridgeBindingV1, execution: EdgeRuntimeBridgeExecutionV1,
  now: string,
): EdgeRuntimeBridgeExecutionV1 & { readonly result?: EdgeTargetDiscoveryProjectionV1 } {
  const { status, result, errorCode } = execution;
  if (status !== "completed") return { status, ...(errorCode && { errorCode }) };
  if (errorCode || !isEdgeTargetDiscoveryV1(result)
    || result.leaseId !== request.leaseId || result.runtimeEpoch !== request.runtimeEpoch) {
    return { status: "uncertain", errorCode: "service_unavailable" };
  }
  const { snapshot } = result;
  const observed = Date.parse(snapshot.observedAt);
  const expires = Date.parse(snapshot.freshnessUntil);
  const at = Date.parse(now);
  if (!isDeepStrictEqual(result.binding, binding)
    || !(Date.parse(request.issuedAt) <= observed && observed <= at && at < expires)) {
    return { status: "rejected", errorCode: "target_changed" };
  }
  const { bindingId, deviceId, protocolProfileId, transport, connectionRevision } = binding;
  const { snapshotId, adapterId, adapterVersion, contractMajor, capabilities } = snapshot;
  const identifiers = [snapshotId, adapterId, adapterVersion, ...capabilities.flatMap(item => [item.id, item.schemaVersion])];
  if (identifiers.some(id => !/^[A-Za-z0-9][A-Za-z0-9_.:+-]*$/u.test(id) || id === binding.channelRef)) {
    return { status: "rejected", errorCode: "service_unavailable" };
  }
  return {
    status: "completed",
    result: {
      bindingId, deviceId, protocolProfileId, transport, connectionRevision,
      snapshotId, adapterId, adapterVersion, contractMajor,
      observedAt: new Date(observed).toISOString(), freshnessUntil: new Date(expires).toISOString(),
      capabilities: capabilities.map(capability => ({
        id: capability.id, schemaVersion: capability.schemaVersion, digest: deviceCapabilityBindingDigest(snapshot, capability),
      })),
    },
  };
}
