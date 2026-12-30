import { createHash } from "node:crypto";

import {
  isDeviceFabricComponentV1,
  isDeviceFabricRelationshipV1,
  isDeviceGraphConnectionAliasV1,
  isDeviceGraphIdentityV1,
  isDeviceTwinViewV1,
  type DeviceFabricComponentV1,
  type DeviceFabricRelationshipV1,
  type DeviceFabricRelationshipSubjectKindV1,
  type DeviceGraphConnectionAliasV1,
  type DeviceGraphIdentityV1,
  type DeviceTwinViewV1,
  type DeviceFabricRuntimeSnapshotV1,
  isDeviceFabricRuntimeSnapshotV1,
  canonicalDeviceFabricRuntimeSnapshotV1,
} from "@ling-stack/contracts";

import { permitsFabricConnection, permitsFabricIdentity } from "./device-fabric-registry-revision.js";
import { InMemoryFabricRevisionStore, sameFabricRecord, type DeviceFabricRelationStore } from "./device-fabric-revision-store.js";

export interface DeviceFabricStore {
  readonly relations?: DeviceFabricRelationStore;
  getIdentity(deviceId: string): DeviceGraphIdentityV1 | undefined;
  listIdentities?(): readonly DeviceGraphIdentityV1[];
  saveIdentity(identity: DeviceGraphIdentityV1, expectedRevision?: string): void;
  getConnection(connectionId: string): DeviceGraphConnectionAliasV1 | undefined;
  listConnections?(): readonly DeviceGraphConnectionAliasV1[];
  saveConnection(alias: DeviceGraphConnectionAliasV1, expectedRevision?: string): void;
  getTwin(deviceId: string, property: string, view: DeviceTwinViewV1["view"]): DeviceTwinViewV1 | undefined;
  listTwins?(deviceId?: string): readonly DeviceTwinViewV1[];
  saveTwin(deviceId: string, view: DeviceTwinViewV1): void;
  getRedirect(deviceId: string): string | undefined;
  saveRedirect(sourceDeviceId: string, targetDeviceId: string, evidence?: DeviceFabricIdentityEvidenceV1): void;
  deleteRedirect(sourceDeviceId: string, targetDeviceId?: string, evidence?: DeviceFabricIdentityEvidenceV1): void;
  getTopologyRevision?(deviceId: string): number;
  listIdentityChanges?(deviceId: string): readonly DeviceFabricIdentityChange[];
  getSnapshotIngestHead?(sourceRuntimeId: string): DeviceFabricSnapshotIngestHead | undefined;
  saveSnapshotIngestHead?(head: DeviceFabricSnapshotIngestHead): void;
  writeRegistry?(write: () => void): void;
}

export interface DeviceFabricSnapshotIngestHead {
  readonly sourceRuntimeId: string;
  readonly ownerScope: string;
  readonly sourceRevision: string;
  readonly digest: string;
  readonly generatedAt: string;
}

export function deviceFabricRuntimeSnapshotDigest(snapshot: Omit<DeviceFabricRuntimeSnapshotV1, "digest">): string {
  return "sha256:" + createHash("sha256").update(canonicalDeviceFabricRuntimeSnapshotV1(snapshot)).digest("hex");
}

/** Readable store surface required by owner-scoped Fabric projections. */
export interface DeviceFabricReadableStore extends DeviceFabricStore {
  listIdentities(): readonly DeviceGraphIdentityV1[];
  listConnections(): readonly DeviceGraphConnectionAliasV1[];
  listTwins(deviceId?: string): readonly DeviceTwinViewV1[];
}

export interface DeviceFabricRuntimeOptions {
  readonly store?: DeviceFabricStore;
  readonly now?: () => string;
}

export interface DeviceFabricRuntimeSnapshotExportInputV1 {
  readonly sourceRuntimeId: string;
  readonly ownerScope: string;
  readonly sourceRevision: string;
  readonly generatedAt?: string;
}

class InMemoryDeviceFabricStore implements DeviceFabricStore {
  readonly relations: DeviceFabricRelationStore = {
    components: new InMemoryFabricRevisionStore(record => record.componentRevision),
    relationships: new InMemoryFabricRevisionStore(record => record.relationshipRevision),
  };
  readonly #identities = new Map<string, DeviceGraphIdentityV1>();
  readonly #connections = new Map<string, DeviceGraphConnectionAliasV1>();
  readonly #twins = new Map<string, DeviceTwinViewV1>();
  readonly #retiredIdentities = new Map<string, Set<string>>();
  readonly #retiredConnections = new Map<string, Set<string>>();
  readonly #redirects = new Map<string, string>();
  readonly #changes: DeviceFabricIdentityChange[] = [];
  readonly #topologyRevisions = new Map<string, number>();
  readonly #snapshotHeads = new Map<string, DeviceFabricSnapshotIngestHead>();
  readonly #retiredSnapshots = new Map<string, Set<string>>();

  getIdentity(deviceId: string): DeviceGraphIdentityV1 | undefined {
    const value = this.#identities.get(deviceId);
    return value ? { ...value } : undefined;
  }

  listIdentities(): readonly DeviceGraphIdentityV1[] {
    return [...this.#identities.values()].map((value) => ({ ...value }));
  }

  saveIdentity(identity: DeviceGraphIdentityV1): void {
    if (!advanceRevision(this.#retiredIdentities, identity.id, this.#identities.get(identity.id)?.identityRevision, identity.identityRevision)) {
      throw new DeviceFabricRuntimeError("identity_conflict", "identity revision has already retired");
    }
    this.#identities.set(identity.id, { ...identity });
  }

  getConnection(connectionId: string): DeviceGraphConnectionAliasV1 | undefined {
    const value = this.#connections.get(connectionId);
    return value ? { ...value } : undefined;
  }

  listConnections(): readonly DeviceGraphConnectionAliasV1[] {
    return [...this.#connections.values()].map((value) => ({ ...value }));
  }

  saveConnection(alias: DeviceGraphConnectionAliasV1): void {
    if (!advanceRevision(this.#retiredConnections, alias.id, this.#connections.get(alias.id)?.connectionRevision, alias.connectionRevision)) {
      throw new DeviceFabricRuntimeError("connection_conflict", "connection revision has already retired");
    }
    this.#connections.set(alias.id, { ...alias });
  }

  getTwin(deviceId: string, property: string, view: DeviceTwinViewV1["view"]): DeviceTwinViewV1 | undefined {
    const value = this.#twins.get(twinKey(deviceId, property, view));
    return value && structuredClone(value);
  }

  listTwins(deviceId?: string): readonly DeviceTwinViewV1[] {
    return [...this.#twins.values()]
      .filter((value) => deviceId === undefined || this.#connections.get(value.sourceId)?.deviceId === deviceId)
      .map(value => structuredClone(value));
  }

  saveTwin(deviceId: string, view: DeviceTwinViewV1): void {
    this.#twins.set(twinKey(deviceId, view.property, view.view), structuredClone(view));
  }

  getRedirect(deviceId: string): string | undefined {
    return this.#redirects.get(deviceId);
  }

  saveRedirect(sourceDeviceId: string, targetDeviceId: string, evidence?: DeviceFabricIdentityEvidenceV1): void {
    if (this.#redirects.get(sourceDeviceId) === targetDeviceId) return;
    this.#redirects.set(sourceDeviceId, targetDeviceId);
    this.recordChange("merge", sourceDeviceId, targetDeviceId, evidence);
  }

  deleteRedirect(sourceDeviceId: string, targetDeviceId?: string, evidence?: DeviceFabricIdentityEvidenceV1): void {
    const current = this.#redirects.get(sourceDeviceId);
    if (targetDeviceId !== undefined && current !== targetDeviceId) {
      throw new DeviceFabricRuntimeError("merge_conflict", "identity split does not match the stored redirect");
    }
    if (current === undefined) return;
    this.#redirects.delete(sourceDeviceId);
    this.recordChange("split", sourceDeviceId, current, evidence);
  }

  private recordChange(operation: DeviceFabricIdentityChange["operation"], sourceDeviceId: string, targetDeviceId: string, evidence?: DeviceFabricIdentityEvidenceV1): void {
    const sequence = this.#changes.length + 1;
    this.#topologyRevisions.set(sourceDeviceId, sequence);
    this.#topologyRevisions.set(targetDeviceId, sequence);
    this.#changes.push({
      sequence, operation, sourceDeviceId, targetDeviceId,
      ...(evidence && { evidence: { ...evidence } }),
    });
  }

  listIdentityChanges(deviceId: string): readonly DeviceFabricIdentityChange[] {
    return structuredClone(this.#changes.filter(change => change.sourceDeviceId === deviceId || change.targetDeviceId === deviceId));
  }

  getTopologyRevision(deviceId: string): number {
    return this.#topologyRevisions.get(deviceId) ?? 0;
  }

  getSnapshotIngestHead(sourceRuntimeId: string): DeviceFabricSnapshotIngestHead | undefined {
    const head = this.#snapshotHeads.get(sourceRuntimeId);
    return head ? { ...head } : undefined;
  }

  assertCurrentRevisions(snapshot: DeviceFabricRuntimeSnapshotV1): void {
    if (this.#retiredSnapshots.get(snapshot.sourceRuntimeId)?.has(snapshot.sourceRevision)
      || snapshot.identities.some(item => this.#retiredIdentities.get(item.id)?.has(item.identityRevision))
      || snapshot.connections.some(item => this.#retiredConnections.get(item.id)?.has(item.connectionRevision))) {
      throw new DeviceFabricRuntimeError("snapshot_conflict", "snapshot includes a retired revision");
    }
  }

  saveSnapshotIngestHead(head: DeviceFabricSnapshotIngestHead): void {
    const previous = this.#snapshotHeads.get(head.sourceRuntimeId);
    advanceRevision(this.#retiredSnapshots, head.sourceRuntimeId, previous?.sourceRevision, head.sourceRevision);
    this.#snapshotHeads.set(head.sourceRuntimeId, { ...head });
  }
}

export type DeviceFabricRuntimeErrorCodeV1 =
  | "invalid_identity"
  | "invalid_connection"
  | "invalid_twin"
  | "invalid_component"
  | "invalid_relationship"
  | "component_conflict"
  | "relationship_conflict"
  | "scope_mismatch"
  | "component_not_found"
  | "relation_store_unavailable"
  | "device_not_found"
  | "connection_not_found"
  | "identity_conflict"
  | "connection_conflict"
  | "twin_conflict"
  | "merge_conflict"
  | "evidence_required"
  | "invalid_snapshot"
  | "snapshot_conflict"
  | "snapshot_stale"
  | "snapshot_scope_mismatch";

export class DeviceFabricRuntimeError extends Error {
  constructor(readonly code: DeviceFabricRuntimeErrorCodeV1, message: string) {
    super(message);
    this.name = "DeviceFabricRuntimeError";
  }
}

export interface DeviceFabricIdentityEvidenceV1 {
  readonly evidenceRef: string;
  readonly authority: string;
  readonly revision: string;
}

export interface DeviceFabricIdentityChange {
  readonly sequence: number;
  readonly operation: "merge" | "split";
  readonly sourceDeviceId: string;
  readonly targetDeviceId: string;
  readonly evidence?: DeviceFabricIdentityEvidenceV1;
}

export interface DeviceFabricTwinReadV1 {
  readonly view: DeviceTwinViewV1;
  readonly freshness: "fresh" | "stale";
}

/** Semantic identity and twin runtime backed by an injected store. */
export class DeviceFabricRuntime {
  readonly #store: DeviceFabricStore;
  readonly #now: () => string;

  constructor(options: DeviceFabricRuntimeOptions = {}) {
    this.#store = options.store ?? new InMemoryDeviceFabricStore();
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  /**
   * Exports the owner-scoped fabric state that an Edge runtime can send to a
   * Daemon. The returned digest covers the complete, deterministically ordered
   * snapshot, so a receiver can reject replayed or altered revisions before
   * applying any record.
   */
  exportRuntimeSnapshot(input: DeviceFabricRuntimeSnapshotExportInputV1): DeviceFabricRuntimeSnapshotV1 {
    if (!nonEmpty(input?.sourceRuntimeId) || !nonEmpty(input.ownerScope) || !nonEmpty(input.sourceRevision)) {
      throw new DeviceFabricRuntimeError("invalid_snapshot", "runtime snapshot export identity is invalid");
    }
    const generatedAt = input.generatedAt ?? this.#now();
    if (!Number.isFinite(Date.parse(generatedAt))) {
      throw new DeviceFabricRuntimeError("invalid_snapshot", "runtime snapshot export timestamp is invalid");
    }
    if (!this.#store.listIdentities || !this.#store.listConnections || !this.#store.listTwins) {
      throw new DeviceFabricRuntimeError("invalid_snapshot", "runtime snapshot export requires a readable fabric store");
    }
    const identities = this.#store.listIdentities().filter(identity => identity.ownerScope === input.ownerScope);
    const identityIds = new Set(identities.map(identity => identity.id));
    const connections = this.#store.listConnections().filter(connection => identityIds.has(this.resolveDeviceId(connection.deviceId)));
    const connectionIds = new Set(connections.map(connection => connection.id));
    const twins = this.#store.listTwins().filter(twin => connectionIds.has(twin.sourceId));
    const components = orderComponents(this.#store.relations?.components.list(input.ownerScope) ?? []);
    const relationships = this.#store.relations?.relationships.list(input.ownerScope) ?? [];
    const body: Omit<DeviceFabricRuntimeSnapshotV1, "digest"> = {
      schemaVersion: "1.0",
      sourceRuntimeId: input.sourceRuntimeId,
      ownerScope: input.ownerScope,
      sourceRevision: input.sourceRevision,
      generatedAt,
      identities,
      connections,
      twins,
      components,
      relationships,
    };
    const snapshot: DeviceFabricRuntimeSnapshotV1 = { ...body, digest: deviceFabricRuntimeSnapshotDigest(body) };
    if (!isDeviceFabricRuntimeSnapshotV1(snapshot)) {
      throw new DeviceFabricRuntimeError("invalid_snapshot", "runtime snapshot export is invalid");
    }
    this.validateSnapshotScope(snapshot);
    return snapshot;
  }

  registerIdentity(identity: DeviceGraphIdentityV1, expectedRevision?: string): DeviceGraphIdentityV1 {
    if (!isDeviceGraphIdentityV1(identity)) {
      throw new DeviceFabricRuntimeError("invalid_identity", "device graph identity is invalid");
    }
    const existing = this.#store.getIdentity(identity.id);
    if (!permitsFabricIdentity(existing, identity, expectedRevision)) {
      throw new DeviceFabricRuntimeError("identity_conflict", `device identity revision conflicts: ${identity.id}`);
    }
    this.#store.saveIdentity(identity, expectedRevision);
    return { ...identity };
  }

  bindConnectionAlias(alias: DeviceGraphConnectionAliasV1, expectedRevision?: string): DeviceGraphConnectionAliasV1 {
    if (!isDeviceGraphConnectionAliasV1(alias)) {
      throw new DeviceFabricRuntimeError("invalid_connection", "device graph connection alias is invalid");
    }
    const deviceId = this.resolveDeviceId(alias.deviceId);
    if (!this.#store.getIdentity(deviceId)) throw new DeviceFabricRuntimeError("device_not_found", `device identity is not registered: ${alias.deviceId}`);
    const existing = this.#store.getConnection(alias.id);
    const copy = { ...alias, deviceId };
    if (!permitsFabricConnection(existing, copy, expectedRevision)) {
      throw new DeviceFabricRuntimeError("connection_conflict", `connection alias revision conflicts: ${alias.id}`);
    }
    this.#store.saveConnection(copy, expectedRevision);
    return { ...copy };
  }

  registerComponent(component: DeviceFabricComponentV1, expectedRevision?: string): DeviceFabricComponentV1 {
    if (!isDeviceFabricComponentV1(component)) throw new DeviceFabricRuntimeError("invalid_component", "Fabric component is invalid");
    const { components } = this.requireRelations();
    this.requireScopedDevice(component.ownerScope, component.deviceId);
    if (component.parentComponentId !== undefined) {
      const parent = components.get(component.ownerScope, component.parentComponentId);
      if (!parent || parent.deviceId !== component.deviceId) {
        throw new DeviceFabricRuntimeError("component_conflict", "component parent must belong to the same device");
      }
    }
    const current = components.get(component.ownerScope, component.id);
    if (current && (current.deviceId !== component.deviceId || current.parentComponentId !== component.parentComponentId)) {
      throw new DeviceFabricRuntimeError("component_conflict", "component identity is bound to its original device and parent");
    }
    if ((current?.componentRevision !== expectedRevision && current?.componentRevision !== component.componentRevision)
      || !components.append(component, expectedRevision)) {
      throw new DeviceFabricRuntimeError("component_conflict", "component revision conflicts with the stored record");
    }
    return structuredClone(component);
  }

  recordRelationship(relationship: DeviceFabricRelationshipV1, expectedRevision?: string): DeviceFabricRelationshipV1 {
    if (!isDeviceFabricRelationshipV1(relationship)) throw new DeviceFabricRuntimeError("invalid_relationship", "Fabric relationship is invalid");
    const { relationships } = this.requireRelations();
    const { ownerScope, sourceKind, sourceId, targetKind, targetId } = relationship;
    const sourceDeviceId = this.subjectDevice(ownerScope, sourceKind, sourceId);
    const targetDeviceId = this.subjectDevice(ownerScope, targetKind, targetId);
    if (relationship.kind === "contains" && targetKind === "component") {
      const component = this.getComponent(ownerScope, targetId)!;
      if (component.deviceId !== sourceDeviceId || (sourceKind === "component" && component.parentComponentId !== sourceId)) {
        throw new DeviceFabricRuntimeError("relationship_conflict", "containment conflicts with the component parent");
      }
    }
    if (relationship.kind === "contains" && targetKind === "connection" && sourceDeviceId !== targetDeviceId) {
      throw new DeviceFabricRuntimeError("relationship_conflict", "containment conflicts with the connection device");
    }
    if (relationship.connectionId !== undefined) {
      const observedDevice = this.subjectDevice(ownerScope, "connection", relationship.connectionId);
      if (observedDevice !== sourceDeviceId && observedDevice !== targetDeviceId) {
        throw new DeviceFabricRuntimeError("relationship_conflict", "relationship connection belongs to neither endpoint");
      }
    }
    const current = relationships.get(ownerScope, relationship.id);
    if (current && Date.parse(current.observedAt) > Date.parse(relationship.observedAt)) {
      throw new DeviceFabricRuntimeError("relationship_conflict", "relationship observation precedes the current revision");
    }
    if ((current?.relationshipRevision !== expectedRevision && current?.relationshipRevision !== relationship.relationshipRevision)
      || !relationships.append(relationship, expectedRevision)) {
      throw new DeviceFabricRuntimeError("relationship_conflict", "relationship revision conflicts with the stored record");
    }
    return structuredClone(relationship);
  }

  getComponent(ownerScope: string, id: string, revision?: string): DeviceFabricComponentV1 | undefined {
    return this.#store.relations?.components.get(ownerScope, id, revision);
  }

  getRelationship(ownerScope: string, id: string, revision?: string): DeviceFabricRelationshipV1 | undefined {
    return this.#store.relations?.relationships.get(ownerScope, id, revision);
  }

  listComponents(ownerScope: string): readonly DeviceFabricComponentV1[] {
    return this.#store.relations?.components.list(ownerScope) ?? [];
  }

  listRelationships(ownerScope: string): readonly DeviceFabricRelationshipV1[] {
    return this.#store.relations?.relationships.list(ownerScope) ?? [];
  }

  applyTwinView(deviceId: string, view: DeviceTwinViewV1): DeviceTwinViewV1 {
    const resolvedDeviceId = this.requireDevice(deviceId).id;
    if (!isDeviceTwinViewV1(view)) throw new DeviceFabricRuntimeError("invalid_twin", "device twin view is invalid");
    const source = this.#store.getConnection(view.sourceId);
    if (!source) throw new DeviceFabricRuntimeError("connection_not_found", `twin source connection is not registered: ${view.sourceId}`);
    if (this.resolveDeviceId(source.deviceId) !== resolvedDeviceId) {
      throw new DeviceFabricRuntimeError("twin_conflict", "twin source belongs to another device");
    }
    const existing = this.#store.getTwin(resolvedDeviceId, view.property, view.view);
    if (existing && Date.parse(view.observedAt) < Date.parse(existing.observedAt)) {
      throw new DeviceFabricRuntimeError("twin_conflict", "twin observation is older than the stored view");
    }
    const copy = { ...view, provenance: [...view.provenance] };
    this.#store.saveTwin(resolvedDeviceId, copy);
    return { ...copy, provenance: [...copy.provenance] };
  }

  ingestRuntimeSnapshot(snapshot: DeviceFabricRuntimeSnapshotV1): "applied" | "replayed" {
    if (!isDeviceFabricRuntimeSnapshotV1(snapshot)) {
      throw new DeviceFabricRuntimeError("invalid_snapshot", "device fabric runtime snapshot is invalid");
    }
    const { digest, ...withoutDigest } = snapshot;
    if (deviceFabricRuntimeSnapshotDigest(withoutDigest) !== digest) {
      throw new DeviceFabricRuntimeError("invalid_snapshot", "device fabric runtime snapshot digest does not match");
    }
    if (!this.#store.getSnapshotIngestHead || !this.#store.saveSnapshotIngestHead
      || (!this.#store.writeRegistry && !(this.#store instanceof InMemoryDeviceFabricStore))) {
      throw new DeviceFabricRuntimeError("invalid_snapshot", "snapshot ingestion requires atomic writes and a durable revision head");
    }
    let result: "applied" | "replayed" = "applied";
    const apply = () => {
      const head = this.#store.getSnapshotIngestHead?.(snapshot.sourceRuntimeId);
      if (head) {
        if (head.ownerScope !== snapshot.ownerScope) {
          throw new DeviceFabricRuntimeError("snapshot_conflict", "snapshot source runtime changed owner scope");
        }
        if (head.sourceRevision === snapshot.sourceRevision) {
          if (head.digest === snapshot.digest) {
            result = "replayed";
            return;
          }
          throw new DeviceFabricRuntimeError("snapshot_conflict", "snapshot digest changed for an existing source revision");
        }
        if (Date.parse(snapshot.generatedAt) <= Date.parse(head.generatedAt)) {
          throw new DeviceFabricRuntimeError("snapshot_stale", "snapshot is older than the stored source runtime head");
        }
      }
      const connections = this.validateSnapshotScope(snapshot);
      const ordered = orderComponents(snapshot.components);
      this.validateSnapshotApply(snapshot, connections);
      for (const identity of snapshot.identities) this.#store.saveIdentity(identity, this.#store.getIdentity(identity.id)?.identityRevision);
      for (const connection of snapshot.connections) this.#store.saveConnection(connection, this.#store.getConnection(connection.id)?.connectionRevision);
      for (const component of ordered) {
        const current = this.#store.relations?.components.get(component.ownerScope, component.id);
        if (!this.#store.relations?.components.append(component, current?.componentRevision)) {
          throw new DeviceFabricRuntimeError("snapshot_conflict", "component revision conflicts: " + component.id);
        }
      }
      for (const relationship of snapshot.relationships) {
        const current = this.#store.relations?.relationships.get(relationship.ownerScope, relationship.id);
        if (!this.#store.relations?.relationships.append(relationship, current?.relationshipRevision)) {
          throw new DeviceFabricRuntimeError("snapshot_conflict", "relationship revision conflicts: " + relationship.id);
        }
      }
      for (const twin of snapshot.twins) {
        this.applyTwinView(connections.get(twin.sourceId)!.deviceId, twin);
      }
      this.#store.saveSnapshotIngestHead?.({
        sourceRuntimeId: snapshot.sourceRuntimeId, ownerScope: snapshot.ownerScope,
        sourceRevision: snapshot.sourceRevision, digest: snapshot.digest, generatedAt: snapshot.generatedAt,
      });
    };
    if (this.#store.writeRegistry) this.#store.writeRegistry(apply);
    else apply();
    return result;
  }

  private validateSnapshotScope(snapshot: DeviceFabricRuntimeSnapshotV1): ReadonlyMap<string, DeviceGraphConnectionAliasV1> {
    const identities = uniqueSnapshotRecords(snapshot.identities, "identity");
    const connections = uniqueSnapshotRecords(snapshot.connections, "connection");
    const componentById = uniqueSnapshotRecords(snapshot.components, "component");
    const relationships = uniqueSnapshotRecords(snapshot.relationships, "relationship");
    if (snapshot.identities.some(identity => identity.ownerScope !== snapshot.ownerScope)
      || snapshot.components.some(component => component.ownerScope !== snapshot.ownerScope || !identities.has(component.deviceId))
      || snapshot.relationships.some(relationship => relationship.ownerScope !== snapshot.ownerScope)
      || snapshot.connections.some(connection => !identities.has(connection.deviceId))) {
      throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "snapshot records are outside the declared owner scope");
    }
    const twinDestinations = new Set<string>();
    for (const twin of snapshot.twins) {
      const connection = connections.get(twin.sourceId);
      if (!connection) throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "twin source connection is not present in snapshot");
      const deviceId = this.resolveDeviceId(connection.deviceId);
      if (deviceId !== connection.deviceId && this.#store.getIdentity(deviceId)?.ownerScope !== snapshot.ownerScope) {
        throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "twin destination belongs to another owner scope");
      }
      const key = twinKey(deviceId, twin.property, twin.view);
      if (twinDestinations.has(key)) throw new DeviceFabricRuntimeError("snapshot_conflict", "duplicate twin destination in snapshot");
      twinDestinations.add(key);
    }
    for (const relationship of relationships.values()) {
      const sourceDeviceId = snapshotSubjectDevice(relationship.sourceKind, relationship.sourceId, identities, connections, componentById);
      const targetDeviceId = snapshotSubjectDevice(relationship.targetKind, relationship.targetId, identities, connections, componentById);
      if (relationship.kind === "contains" && relationship.targetKind === "component") {
        const component = componentById.get(relationship.targetId)!;
        if (component.deviceId !== sourceDeviceId
          || (relationship.sourceKind === "component" && component.parentComponentId !== relationship.sourceId)) {
          throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "snapshot containment relationship conflicts with its component parent");
        }
      }
      if (relationship.kind === "contains" && relationship.targetKind === "connection" && sourceDeviceId !== targetDeviceId) {
        throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "snapshot containment relationship crosses devices");
      }
      if (relationship.connectionId !== undefined) {
        const connection = connections.get(relationship.connectionId);
        if (!connection || (connection.deviceId !== sourceDeviceId && connection.deviceId !== targetDeviceId)) {
          throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "snapshot relationship connection is outside its endpoints");
        }
      }
    }
    return connections;
  }

  /** Check all records before the first in-memory write. SQLite also checks retired revisions inside the transaction. */
  private validateSnapshotApply(
    snapshot: DeviceFabricRuntimeSnapshotV1, connections: ReadonlyMap<string, DeviceGraphConnectionAliasV1>,
  ): void {
    if (this.#store instanceof InMemoryDeviceFabricStore) this.#store.assertCurrentRevisions(snapshot);
    if (snapshot.components.length || snapshot.relationships.length) this.requireRelations();
    for (const identity of snapshot.identities) {
      const current = this.#store.getIdentity(identity.id);
      if (current && !sameFabricRecord(current, identity)
        && (current.identityRevision === identity.identityRevision || !permitsFabricIdentity(current, identity, current.identityRevision))) {
        throw new DeviceFabricRuntimeError("snapshot_conflict", "identity revision conflicts: " + identity.id);
      }
    }
    for (const connection of snapshot.connections) {
      const current = this.#store.getConnection(connection.id);
      if (current && !sameFabricRecord(current, connection)
        && !permitsFabricConnection(current, connection, current.connectionRevision)) {
        throw new DeviceFabricRuntimeError("snapshot_conflict", "connection revision conflicts: " + connection.id);
      }
    }
    for (const component of snapshot.components) {
      const current = this.#store.relations?.components.get(component.ownerScope, component.id);
      if (current && !sameFabricRecord(current, component)
        && (current.deviceId !== component.deviceId || current.parentComponentId !== component.parentComponentId
          || current.componentRevision === component.componentRevision
          || this.#store.relations?.components.get(component.ownerScope, component.id, component.componentRevision) !== undefined)) {
        throw new DeviceFabricRuntimeError("snapshot_conflict", "component revision conflicts: " + component.id);
      }
    }
    for (const relationship of snapshot.relationships) {
      const current = this.#store.relations?.relationships.get(relationship.ownerScope, relationship.id);
      if (current && !sameFabricRecord(current, relationship)
        && (Date.parse(current.observedAt) > Date.parse(relationship.observedAt)
          || current.relationshipRevision === relationship.relationshipRevision
          || this.#store.relations?.relationships.get(relationship.ownerScope, relationship.id, relationship.relationshipRevision) !== undefined)) {
        throw new DeviceFabricRuntimeError("snapshot_conflict", "relationship revision conflicts: " + relationship.id);
      }
    }
    for (const twin of snapshot.twins) {
      const deviceId = this.resolveDeviceId(connections.get(twin.sourceId)!.deviceId);
      const current = this.#store.getTwin(deviceId, twin.property, twin.view);
      if (current && Date.parse(twin.observedAt) === Date.parse(current.observedAt) && !sameFabricRecord(current, twin)) {
        throw new DeviceFabricRuntimeError("snapshot_conflict", "twin observation conflicts at the same timestamp");
      }
      if (current && Date.parse(twin.observedAt) < Date.parse(current.observedAt)) {
        throw new DeviceFabricRuntimeError("snapshot_conflict", "twin observation is older than the stored view");
      }
    }
  }

  readTwin(deviceId: string, property: string, view: DeviceTwinViewV1["view"], now = this.#now()): DeviceFabricTwinReadV1 | undefined {
    const resolvedDeviceId = this.resolveDeviceId(deviceId);
    const stored = this.#store.getTwin(resolvedDeviceId, property, view);
    if (!stored) return undefined;
    return {
      view: { ...stored, provenance: [...stored.provenance], ...(Date.parse(stored.freshnessUntil) < Date.parse(now) ? { quality: "stale" as const } : {}) },
      freshness: Date.parse(stored.freshnessUntil) < Date.parse(now) ? "stale" : "fresh",
    };
  }

  getIdentity(deviceId: string): DeviceGraphIdentityV1 | undefined {
    const identity = this.#store.getIdentity(this.resolveDeviceId(deviceId));
    return identity ? { ...identity } : undefined;
  }

  getConnection(connectionId: string): DeviceGraphConnectionAliasV1 | undefined {
    const alias = this.#store.getConnection(connectionId);
    return alias ? { ...alias } : undefined;
  }

  getTopologyRevision(deviceId: string): number | undefined {
    return this.#store.getTopologyRevision?.(deviceId);
  }

  listIdentityChanges(ownerScope: string, deviceId: string): readonly DeviceFabricIdentityChange[] {
    this.requireScopedDevice(ownerScope, deviceId);
    return this.#store.listIdentityChanges?.(deviceId) ?? [];
  }

  resolveDeviceId(deviceId: string): string {
    let current = deviceId;
    const seen = new Set<string>();
    let redirect = this.#store.getRedirect(current);
    while (redirect !== undefined) {
      if (seen.has(current)) throw new DeviceFabricRuntimeError("merge_conflict", "device identity redirect cycle detected");
      seen.add(current);
      current = redirect;
      const next = this.#store.getRedirect(current);
      if (next === undefined) break;
      // Keep the loop state explicit so a persistent store cannot hide a cycle.
      redirect = next;
    }
    return current;
  }

  mergeIdentity(sourceDeviceId: string, targetDeviceId: string, evidence: DeviceFabricIdentityEvidenceV1): DeviceGraphIdentityV1 {
    const source = this.requireDevice(sourceDeviceId);
    const target = this.requireDevice(targetDeviceId);
    requireEvidence(evidence);
    const sourceResolved = this.resolveDeviceId(source.id);
    const targetResolved = this.resolveDeviceId(target.id);
    if (sourceResolved === targetResolved) return target;
    if (source.ownerScope !== target.ownerScope) throw new DeviceFabricRuntimeError("merge_conflict", "devices from different owner scopes cannot merge");
    this.#store.saveRedirect(sourceResolved, targetResolved, evidence);
    return { ...target };
  }

  splitIdentity(sourceDeviceId: string, targetDeviceId: string, evidence: DeviceFabricIdentityEvidenceV1): void {
    requireEvidence(evidence);
    if (this.#store.getRedirect(sourceDeviceId) !== targetDeviceId) {
      throw new DeviceFabricRuntimeError("merge_conflict", "identity split does not match the current merge");
    }
    this.#store.deleteRedirect(sourceDeviceId, targetDeviceId, evidence);
  }

  private requireRelations(): DeviceFabricRelationStore {
    if (!this.#store.relations) throw new DeviceFabricRuntimeError("relation_store_unavailable", "Fabric store does not support relation records");
    return this.#store.relations;
  }

  private requireScopedDevice(ownerScope: string, id: string): void {
    const device = this.#store.getIdentity(id);
    if (!device) throw new DeviceFabricRuntimeError("device_not_found", "relationship device is not registered");
    if (device.ownerScope !== ownerScope) throw new DeviceFabricRuntimeError("scope_mismatch", "device belongs to another owner scope");
  }

  private subjectDevice(ownerScope: string, kind: DeviceFabricRelationshipSubjectKindV1, id: string): string {
    let deviceId = id;
    if (kind === "component") {
      const component = this.getComponent(ownerScope, id);
      if (!component) throw new DeviceFabricRuntimeError("component_not_found", "relationship component is not registered in this scope");
      deviceId = component.deviceId;
    } else if (kind === "connection") {
      const connection = this.#store.getConnection(id);
      if (!connection) throw new DeviceFabricRuntimeError("connection_not_found", "relationship connection is not registered");
      deviceId = connection.deviceId;
    }
    this.requireScopedDevice(ownerScope, deviceId);
    return deviceId;
  }

  private requireDevice(deviceId: string): DeviceGraphIdentityV1 {
    const identity = this.#store.getIdentity(this.resolveDeviceId(deviceId));
    if (!identity) throw new DeviceFabricRuntimeError("device_not_found", `device identity is not registered: ${deviceId}`);
    return identity;
  }
}

function uniqueSnapshotRecords<T extends { id: string }>(records: readonly T[], kind: string): ReadonlyMap<string, T> {
  const seen = new Map<string, T>();
  for (const record of records) {
    if (seen.has(record.id)) {
      throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", `snapshot contains duplicate ${kind} id: ${record.id}`);
    }
    seen.set(record.id, record);
  }
  return seen;
}

function snapshotSubjectDevice(
  kind: DeviceFabricRelationshipSubjectKindV1,
  id: string,
  identities: ReadonlyMap<string, DeviceGraphIdentityV1>,
  connections: ReadonlyMap<string, DeviceGraphConnectionAliasV1>,
  components: ReadonlyMap<string, DeviceFabricComponentV1>,
): string {
  if (kind === "device") {
    const identity = identities.get(id);
    if (!identity) throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "snapshot relationship device is not present");
    return identity.id;
  }
  if (kind === "component") {
    const component = components.get(id);
    if (!component) throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "snapshot relationship component is not present");
    return component.deviceId;
  }
  const connection = connections.get(id);
  if (!connection || !identities.has(connection.deviceId)) {
    throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "snapshot relationship connection is not present");
  }
  return connection.deviceId;
}

/** The digest covers a set, so children may arrive before their parents. */
function orderComponents(components: readonly DeviceFabricComponentV1[]): readonly DeviceFabricComponentV1[] {
  const byId = new Map(components.map(component => [component.id, component]));
  const ordered: DeviceFabricComponentV1[] = [];
  const children = new Map<string, DeviceFabricComponentV1[]>();
  for (const component of components) {
    if (component.parentComponentId === undefined) {
      ordered.push(component);
      continue;
    }
    const parent = byId.get(component.parentComponentId);
    if (!parent || parent.deviceId !== component.deviceId) {
      throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "snapshot component parent must belong to the same device");
    }
    const siblings = children.get(parent.id) ?? [];
    siblings.push(component);
    children.set(parent.id, siblings);
  }
  for (const parent of ordered) {
    const nested = children.get(parent.id);
    if (nested) ordered.push(...nested);
  }
  if (ordered.length !== components.length) {
    throw new DeviceFabricRuntimeError("snapshot_scope_mismatch", "snapshot component parent cycle detected");
  }
  return ordered;
}

function twinKey(deviceId: string, property: string, view: DeviceTwinViewV1["view"]): string {
  return JSON.stringify([deviceId, property, view]);
}

function requireEvidence(evidence: DeviceFabricIdentityEvidenceV1): void {
  if (!evidence || !nonEmpty(evidence.evidenceRef) || !nonEmpty(evidence.authority) || !nonEmpty(evidence.revision)) {
    throw new DeviceFabricRuntimeError("evidence_required", "identity merge or split requires evidence, authority, and revision");
  }
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function advanceRevision(history: Map<string, Set<string>>, id: string, previous: string | undefined, next: string): boolean {
  if (previous === undefined || previous === next) return true;
  const retired = history.get(id) ?? new Set<string>();
  if (retired.has(next)) return false;
  retired.add(previous);
  history.set(id, retired);
  return true;
}
