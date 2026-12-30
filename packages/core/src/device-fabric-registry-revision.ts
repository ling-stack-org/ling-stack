import type { DeviceGraphConnectionAliasV1, DeviceGraphIdentityV1 } from "@ling-stack/contracts";

import { sameFabricRecord } from "./device-fabric-revision-store.js";

export function permitsFabricIdentity(
  current: DeviceGraphIdentityV1 | undefined, next: DeviceGraphIdentityV1, expected?: string,
): boolean {
  if (!current) return expected === undefined;
  if (expected !== undefined && sameFabricRecord(current, next)) return true;
  return current.ownerScope === next.ownerScope
    && current.identityRevision === (expected ?? next.identityRevision)
    && (current.kind === next.kind || current.identityRevision !== next.identityRevision);
}

export function permitsFabricConnection(
  current: DeviceGraphConnectionAliasV1 | undefined, next: DeviceGraphConnectionAliasV1, expected?: string,
): boolean {
  if (!current) return expected === undefined;
  if (expected !== undefined && sameFabricRecord(current, next)) return true;
  if (current.deviceId !== next.deviceId || current.connectionRevision !== (expected ?? next.connectionRevision)
    || Date.parse(current.observedAt) > Date.parse(next.observedAt)) return false;
  if (current.connectionRevision !== next.connectionRevision) return true;
  return current.executionHostId === next.executionHostId && current.endpointRef === next.endpointRef
    && current.transport === next.transport && current.adapterId === next.adapterId
    && current.authorizationScope === next.authorizationScope
    && (current.status === "available" || next.status !== "available")
    && (current.status !== "revoked" || next.status === "revoked");
}
