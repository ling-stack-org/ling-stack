import { createHash } from "node:crypto";

import type {
  DeviceFabricComponentV1,
  DeviceFabricRelationshipV1,
  DeviceFabricRelationshipSubjectKindV1,
  DeviceGraphConnectionAliasV1,
  DeviceGraphIdentityV1,
  DeviceTwinViewV1,
  DeviceFabricRuntimeSnapshotV1,
} from "@ling-stack/contracts";

import { DeviceFabricRuntime, type DeviceFabricReadableStore } from "./device-fabric-runtime.js";

/** Connection metadata safe to expose to a paired client.
 *
 * Endpoint references and authorization scopes are intentionally omitted. A
 * client can identify the adapter and execution owner, but cannot use this
 * projection to reconstruct a target connection or credential scope.
 */
export interface DeviceFabricRemoteConnectionV1 {
  readonly schemaVersion: "1.0";
  readonly id: string;
  readonly deviceId: string;
  readonly adapterId: string;
  readonly transport: DeviceGraphConnectionAliasV1["transport"];
  readonly executionHostId: string;
  readonly connectionRevision: string;
  readonly status: DeviceGraphConnectionAliasV1["status"];
  readonly observedAt: string;
}

export interface DeviceFabricRemoteDeviceV1 {
  readonly identity: DeviceGraphIdentityV1;
  readonly connections: readonly DeviceFabricRemoteConnectionV1[];
  readonly twins: readonly DeviceTwinViewV1[];
  readonly components: readonly DeviceFabricComponentV1[];
}

export type DeviceFabricRemoteRelationshipV1 = Pick<DeviceFabricRelationshipV1,
  "id" | "kind" | "sourceId" | "sourceKind" | "targetId" | "targetKind" | "observedAt" | "validUntil" | "relationshipRevision"
>;

export interface DeviceFabricRemoteSnapshotV1 {
  readonly schemaVersion: "1.0";
  readonly projection: "device_fabric_remote";
  readonly ownerScope: string;
  readonly generatedAt: string;
  /** Content fingerprint used by clients to reject an older snapshot. */
  readonly revision: string;
  readonly devices: readonly DeviceFabricRemoteDeviceV1[];
  readonly relationships: readonly DeviceFabricRemoteRelationshipV1[];
}

export type DeviceFabricRemoteProjectionErrorCode = "invalid_owner_scope" | "not_found";

export class DeviceFabricRemoteProjectionError extends Error {
  constructor(readonly code: DeviceFabricRemoteProjectionErrorCode, message: string) {
    super(message);
    this.name = "DeviceFabricRemoteProjectionError";
  }
}

export interface DeviceFabricRemoteProjectionOptions {
  readonly store: DeviceFabricReadableStore;
  readonly now?: () => string;
}

/**
 * Builds a redacted, owner-scoped view of the semantic device fabric.
 *
 * This is a read-only projection. It never grants a connection, approval, or
 * task lease, and it resolves merged identities before exposing device rows.
 */
export class DeviceFabricRemoteProjection {
  readonly #store: DeviceFabricReadableStore;
  readonly #runtime: DeviceFabricRuntime;
  readonly #now: () => string;

  constructor(options: DeviceFabricRemoteProjectionOptions) {
    this.#store = options.store;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#runtime = new DeviceFabricRuntime({ store: this.#store, now: this.#now });
  }

  list(ownerScope: string): DeviceFabricRemoteSnapshotV1 {
    assertOwnerScope(ownerScope);
    const generatedAt = this.#now();
    const identities = this.canonicalIdentities(ownerScope);
    const identityIds = new Set(identities.map((identity) => identity.id));
    const connectionsByDevice = new Map<string, DeviceFabricRemoteConnectionV1[]>();
    for (const connection of this.#store.listConnections()) {
      const deviceId = this.#runtime.resolveDeviceId(connection.deviceId);
      if (!identityIds.has(deviceId)) continue;
      const values = connectionsByDevice.get(deviceId) ?? [];
      values.push(projectConnection(connection, deviceId));
      connectionsByDevice.set(deviceId, values);
    }
    for (const values of connectionsByDevice.values()) {
      values.sort((left, right) => left.id.localeCompare(right.id));
    }

    const twinsByDevice = new Map<string, DeviceTwinViewV1[]>();
    for (const twin of this.#store.listTwins()) {
      const source = this.#store.getConnection(twin.sourceId);
      if (!source) continue;
      const deviceId = this.#runtime.resolveDeviceId(source.deviceId);
      if (!identityIds.has(deviceId)) continue;
      const values = twinsByDevice.get(deviceId) ?? [];
      values.push(projectTwin(twin, generatedAt));
      twinsByDevice.set(deviceId, values);
    }
    for (const values of twinsByDevice.values()) {
      values.sort((left, right) => `${left.property}\u0000${left.view}`.localeCompare(`${right.property}\u0000${right.view}`));
    }

    const componentsByDevice = new Map<string, DeviceFabricComponentV1[]>();
    for (const component of this.#runtime.listComponents(ownerScope)) {
      const deviceId = this.#runtime.resolveDeviceId(component.deviceId);
      if (!identityIds.has(deviceId) || component.ownerScope !== ownerScope) continue;
      const values = componentsByDevice.get(deviceId) ?? [];
      values.push({ ...component, deviceId });
      componentsByDevice.set(deviceId, values);
    }
    for (const values of componentsByDevice.values()) values.sort((a, b) => a.id.localeCompare(b.id));

    const devices = identities.map((identity) => ({
      identity,
      connections: connectionsByDevice.get(identity.id) ?? [],
      twins: twinsByDevice.get(identity.id) ?? [],
      components: componentsByDevice.get(identity.id) ?? [],
    }));
    const visibleIds = {
      device: identityIds,
      component: new Set(devices.flatMap(device => device.components.map(component => component.id))),
      connection: new Set(devices.flatMap(device => device.connections.map(connection => connection.id))),
    };
    const visibleId = (kind: DeviceFabricRelationshipSubjectKindV1, id: string): string | undefined => {
      const projectedId = kind === "device" ? this.#runtime.resolveDeviceId(id) : id;
      return visibleIds[kind].has(projectedId) ? projectedId : undefined;
    };
    const at = Date.parse(generatedAt);
    const relationships: DeviceFabricRemoteRelationshipV1[] = [];
    for (const relation of this.#runtime.listRelationships(ownerScope)) {
      if (relation.ownerScope !== ownerScope || Date.parse(relation.observedAt) > at
        || (relation.validUntil !== undefined && Date.parse(relation.validUntil) < at)) continue;
      const sourceId = visibleId(relation.sourceKind, relation.sourceId);
      const targetId = visibleId(relation.targetKind, relation.targetId);
      if (!sourceId || !targetId || (sourceId === targetId && relation.sourceKind === relation.targetKind)) continue;
      relationships.push({
        id: relation.id, kind: relation.kind, sourceKind: relation.sourceKind, sourceId,
        targetKind: relation.targetKind, targetId, observedAt: relation.observedAt,
        ...(relation.validUntil === undefined ? {} : { validUntil: relation.validUntil }),
        relationshipRevision: relation.relationshipRevision,
      });
    }
    relationships.sort((a, b) => a.id.localeCompare(b.id));
    const body = { schemaVersion: "1.0" as const, projection: "device_fabric_remote" as const, ownerScope, devices, relationships };
    return {
      ...body,
      generatedAt,
      revision: `sha256:${createHash("sha256").update(JSON.stringify(body)).digest("hex")}`,
    };
  }

  get(ownerScope: string, deviceId: string): DeviceFabricRemoteDeviceV1 {
    assertOwnerScope(ownerScope);
    if (typeof deviceId !== "string" || deviceId.trim().length === 0) {
      throw new DeviceFabricRemoteProjectionError("not_found", "device id is required");
    }
    const resolvedId = this.#runtime.resolveDeviceId(deviceId);
    const device = this.list(ownerScope).devices.find((candidate) => candidate.identity.id === resolvedId);
    if (!device) throw new DeviceFabricRemoteProjectionError("not_found", `Device is not visible in owner scope: ${deviceId}`);
    return device;
  }

  ingest(snapshot: DeviceFabricRuntimeSnapshotV1): "applied" | "replayed" {
    return this.#runtime.ingestRuntimeSnapshot(snapshot);
  }

  private canonicalIdentities(ownerScope: string): readonly DeviceGraphIdentityV1[] {
    const identities = new Map<string, DeviceGraphIdentityV1>();
    for (const identity of this.#store.listIdentities()) {
      if (identity.ownerScope !== ownerScope) continue;
      const resolvedId = this.#runtime.resolveDeviceId(identity.id);
      const canonical = this.#store.getIdentity(resolvedId);
      if (!canonical || canonical.ownerScope !== ownerScope) continue;
      identities.set(canonical.id, { ...canonical });
    }
    return [...identities.values()].sort((left, right) => left.id.localeCompare(right.id));
  }
}

function projectConnection(connection: DeviceGraphConnectionAliasV1, deviceId: string): DeviceFabricRemoteConnectionV1 {
  return {
    schemaVersion: "1.0",
    id: connection.id,
    deviceId,
    adapterId: connection.adapterId,
    transport: connection.transport,
    executionHostId: connection.executionHostId,
    connectionRevision: connection.connectionRevision,
    status: connection.status,
    observedAt: connection.observedAt,
  };
}

function projectTwin(twin: DeviceTwinViewV1, generatedAt: string): DeviceTwinViewV1 {
  return Date.parse(twin.freshnessUntil) < Date.parse(generatedAt)
    ? { ...twin, quality: "stale", provenance: [...twin.provenance] }
    : { ...twin, provenance: [...twin.provenance] };
}

function assertOwnerScope(value: string): void {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 512) {
    throw new DeviceFabricRemoteProjectionError("invalid_owner_scope", "owner scope is required");
  }
}
