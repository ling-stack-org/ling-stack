import { createHash } from "node:crypto";
import {
  isDeviceLifecycleDispatchableV1,
  matchesDeviceFirmwareRange,
  type CapabilityDescriptorV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceGraphConnectionAliasV1,
  type DeviceGraphOwnerKindV1,
  type DeviceTaskGraphNodeV1,
  type DeviceTaskGraphTargetBindingV1,
  type DeviceTaskGraphV1,
} from "@ling-stack/contracts";

import { deviceGraphFingerprint } from "./device-graph-fingerprint.js";
import { sameFabricRecord } from "./device-fabric-revision-store.js";
import type { DeviceFabricRuntime } from "./device-fabric-runtime.js";
import type { DeviceAdapterRegistry } from "./device-support.js";
import type { DeviceLifecycleStore } from "./device-lifecycle.js";
import type { SqliteDeviceSupportStore } from "./storage/sqlite/device-support-store.js";

export function deviceCapabilityBindingDigest(snapshot: DeviceCapabilitySnapshotV1, capability: CapabilityDescriptorV1): string {
  return deviceGraphFingerprint({
    contractMajor: snapshot.contractMajor, adapterId: snapshot.adapterId, adapterVersion: snapshot.adapterVersion,
    capability: JSON.parse(JSON.stringify(capability)),
  });
}

export interface DeviceFabricTargetSelection {
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  readonly deviceId: string;
  readonly connectionId: string;
  readonly capabilityId: string;
  readonly componentId?: string;
}

export type DeviceFabricTargetRoute = Omit<DeviceFabricTargetSelection, "capabilityId">;

export interface DeviceFabricCapabilityChoice {
  readonly selection: DeviceFabricTargetSelection;
  readonly binding: DeviceTaskGraphTargetBindingV1;
  readonly adapterId: string;
  readonly adapterVersion: string;
  readonly transport: DeviceGraphConnectionAliasV1["transport"];
  readonly capability: CapabilityDescriptorV1;
  readonly observedAt: string;
  readonly freshnessUntil: string;
}

export type DeviceFabricCapabilityResolution =
  | { readonly status: "available"; readonly choices: readonly DeviceFabricCapabilityChoice[] }
  | { readonly status: "unsupported" | "unavailable" | "stale" };

export interface DeviceFabricTargetAuthority {
  readonly ownerScope: string;
  readonly fabric: DeviceFabricRuntime;
  readonly lifecycle: Pick<DeviceLifecycleStore, "get">;
  readonly support: Pick<SqliteDeviceSupportStore, "getDevice" | "getConnectionRevision" | "getLatestCapabilitySnapshot">;
  /** Local executors can check the installed adapter in addition to the persisted snapshot. */
  readonly adapters?: Pick<DeviceAdapterRegistry, "get">;
  /** The executor returns its current permission revision for this principal, route and capability. */
  readonly connectionPermission: (
    principal: string, ownerKind: DeviceGraphOwnerKindV1, connection: DeviceGraphConnectionAliasV1, capabilityId: string,
  ) => string | undefined;
  readonly now?: () => string;
}

/** Resolves an executor's current target from its local Fabric, profile, grants and adapter snapshot. */
export class DeviceFabricTargetResolver {
  constructor(private readonly authority: DeviceFabricTargetAuthority) {}

  resolve(principal: string, selection: DeviceFabricTargetSelection): DeviceTaskGraphTargetBindingV1 | undefined {
    const result = this.lookup(principal, selection, { id: selection.capabilityId });
    return result.status === "available" ? result.choices[0]?.binding : undefined;
  }

  /** Return every permitted implementation on the selected route. Discovery never approves or dispatches it. */
  resolveSemantic(principal: string, route: DeviceFabricTargetRoute, semanticVerb: string): DeviceFabricCapabilityResolution {
    return this.lookup(principal, route, { semanticVerb });
  }

  private lookup(
    principal: string, route: DeviceFabricTargetRoute, query: { id: string } | { semanticVerb: string },
  ): DeviceFabricCapabilityResolution {
    const { fabric, lifecycle, support, ownerScope, adapters } = this.authority;
    const { deviceId, ownerId, ownerKind, connectionId, componentId } = route;
    const now = this.authority.now?.() ?? new Date().toISOString();
    const at = Date.parse(now);
    if (!Number.isFinite(at)) return { status: "unavailable" };
    const identity = fabric.getIdentity(deviceId);
    const connection = fabric.getConnection(connectionId);
    if (!identity || identity.id !== deviceId || identity.ownerScope !== ownerScope
      || !connection || connection.deviceId !== deviceId || connection.executionHostId !== ownerId
      || connection.status !== "available") return { status: "unavailable" };

    const topologyRevision = fabric.getTopologyRevision(deviceId);
    if (topologyRevision === undefined) return { status: "unavailable" };
    const record = lifecycle.get(deviceId);
    if (!record || record.deviceId !== deviceId || record.kind !== identity.kind
      || record.ownership.ownerScope !== ownerScope || record.lifecycleRevision !== identity.lifecycleRevision
      || !isDeviceLifecycleDispatchableV1(record, now)
      || ["offline", "incompatible"].includes(record.health.state)) return { status: "unavailable" };
    const grants = record.accessGrants.filter(grant => grant.principalId === principal);
    const grant = grants[0];
    if (grants.length !== 1 || !grant || (grant.expiresAt && Date.parse(grant.expiresAt) <= at)) return { status: "unavailable" };

    const profile = support.getDevice(deviceId);
    if (!profile || profile.device.id !== deviceId || profile.device.kind !== identity.kind || profile.device.ownerScope !== ownerScope
      || (profile.device.runtimeOwnerId !== undefined && profile.device.runtimeOwnerId !== ownerId)
      || ["revoked", "retired", "offline"].includes(profile.device.lifecycleStatus)
      || profile.adapterId !== connection.adapterId || profile.adapterId !== record.profile.adapterId
      || profile.adapterVersion !== record.profile.adapterVersion || profile.profileRevision !== record.profile.revision
      || !profile.transports.includes(connection.transport)
      || !profile.connectionRefs.some(ref => ref === connection.id || ref === connection.endpointRef)) return { status: "unavailable" };

    const component = componentId === undefined ? undefined : fabric.getComponent(ownerScope, componentId);
    if (componentId !== undefined && (!component || component.deviceId !== deviceId)) return { status: "unavailable" };

    const snapshot = support.getLatestCapabilitySnapshot(deviceId);
    if (!snapshot || snapshot.deviceId !== deviceId) return { status: "unavailable" };
    if (snapshot.adapterId !== profile.adapterId || snapshot.adapterVersion !== profile.adapterVersion
      || snapshot.connectionRevision !== connection.connectionRevision || snapshot.connectionRevision !== support.getConnectionRevision(deviceId)
      || !(Date.parse(snapshot.observedAt) <= at && at < Date.parse(snapshot.freshnessUntil))) return { status: "stale" };

    const manifest = adapters?.get(profile.adapterId)?.manifest;
    if (adapters && !manifest) return { status: "unavailable" };
    if (manifest && (manifest.adapterId !== snapshot.adapterId || manifest.adapterVersion !== snapshot.adapterVersion
      || manifest.contractMajor !== snapshot.contractMajor)) return { status: "stale" };
    const model = profile.device.model ?? identity.model;
    const firmware = profile.device.firmwareVersion ?? identity.firmwareVersion ?? record.health.firmwareVersion;
    if ((identity.model !== undefined && identity.model !== model)
      || (identity.firmwareVersion !== undefined && identity.firmwareVersion !== firmware)
      || (record.health.firmwareVersion !== undefined && record.health.firmwareVersion !== firmware)) return { status: "stale" };
    if (manifest && (!manifest.supportedDeviceKinds.includes(identity.kind) || !manifest.supportedTransports.includes(connection.transport)
      || (manifest.supportedModels && (!model || !manifest.supportedModels.includes(model))))) return { status: "unsupported" };
    const enrolledRange = record.profile.firmwareRange;
    for (const ranges of [profile.supportedFirmwareRanges, manifest?.supportedFirmwareRanges, enrolledRange && [enrolledRange]]) {
      if (!ranges) continue;
      if (!firmware || firmware === "unknown") return { status: "unavailable" };
      if (!ranges.some(range => matchesDeviceFirmwareRange(firmware, range))) return { status: "unsupported" };
    }

    const declared = manifest && new Map(manifest.capabilities.map(item => [item.id, item]));
    if ((manifest && declared?.size !== manifest.capabilities.length)
      || new Set(snapshot.capabilities.map(item => item.id)).size !== snapshot.capabilities.length) return { status: "unavailable" };

    const choices: DeviceFabricCapabilityChoice[] = [];
    let supported = false;
    for (const capability of snapshot.capabilities) {
      const capabilityId = capability.id;
      if ("id" in query ? capabilityId !== query.id : capability.semanticVerb !== query.semanticVerb) continue;
      if (!capability.supportedDeviceKinds.includes(identity.kind) || !capability.supportedTransports.includes(connection.transport)
        || (component && !component.capabilityRefs?.includes(capabilityId))) continue;
      if (declared && !sameFabricRecord(declared.get(capabilityId), capability)) return { status: "stale" };
      supported = true;
      if (grant.readOnly && capability.sideEffect !== "read_only") continue;
      const permission = this.authority.connectionPermission(principal, ownerKind, connection, capabilityId);
      if (!permission?.trim()) continue;
      const authorizationRevision = createHash("sha256").update(JSON.stringify([
        principal, grant.revision, grant.scope, grant.readOnly, record.ownership.revision, record.credential.revision,
        connection.authorizationScope, connection.endpointRef, connection.transport, connection.adapterId, permission,
      ])).digest("hex");
      const binding = {
        ownerScope, deviceId, identityRevision: identity.identityRevision, topologyRevision, lifecycleRevision: record.lifecycleRevision,
        connectionId, connectionRevision: connection.connectionRevision, profileRevision: profile.profileRevision,
        capabilitySnapshotId: snapshot.snapshotId, capabilityDigest: deviceCapabilityBindingDigest(snapshot, capability), authorizationRevision,
        ...(component && { componentId: component.id, componentRevision: component.componentRevision }),
      };
      choices.push({
        selection: { ownerKind, ownerId, deviceId, connectionId, capabilityId, ...(component && { componentId: component.id }) },
        binding, adapterId: snapshot.adapterId, adapterVersion: snapshot.adapterVersion, transport: connection.transport,
        capability, observedAt: snapshot.observedAt, freshnessUntil: snapshot.freshnessUntil,
      });
    }
    if (!choices.length) return { status: supported ? "unavailable" : "unsupported" };
    return { status: "available", choices };
  }

  readonly resolveTargetBinding = (graph: DeviceTaskGraphV1, node: DeviceTaskGraphNodeV1): DeviceTaskGraphTargetBindingV1 | undefined => {
    if (!node.targetBinding || !node.targetDeviceId || !node.capabilityId) return undefined;
    return this.resolve(graph.requestingPrincipal, {
      ownerKind: node.ownerKind, ownerId: node.ownerId, deviceId: node.targetDeviceId,
      capabilityId: node.capabilityId, connectionId: node.targetBinding.connectionId, componentId: node.targetBinding.componentId,
    });
  };
}
