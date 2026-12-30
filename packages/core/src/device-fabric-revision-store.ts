import { isDeepStrictEqual } from "node:util";
import type { DeviceFabricComponentV1, DeviceFabricRelationshipV1 } from "@ling-stack/contracts";

export interface DeviceFabricRevisionStore<T> {
  get(ownerScope: string, id: string, revision?: string): T | undefined;
  list(ownerScope: string): readonly T[];
  /** Appends against the current revision; an identical current record is idempotent. */
  append(record: T, expectedRevision?: string): boolean;
}

export interface DeviceFabricRelationStore {
  readonly components: DeviceFabricRevisionStore<DeviceFabricComponentV1>;
  readonly relationships: DeviceFabricRevisionStore<DeviceFabricRelationshipV1>;
}

interface RevisionHistory<T> {
  current: T;
  readonly revisions: Map<string, T>;
}

export function sameFabricRecord(left: unknown, right: unknown): boolean {
  // Optional fields with an undefined value are absent from the persisted JSON representation.
  return left !== undefined && isDeepStrictEqual(JSON.parse(JSON.stringify(left)), JSON.parse(JSON.stringify(right)));
}

export class InMemoryFabricRevisionStore<T extends { ownerScope: string; id: string }> implements DeviceFabricRevisionStore<T> {
  readonly #scopes = new Map<string, Map<string, RevisionHistory<T>>>();

  constructor(private readonly revisionOf: (record: T) => string) {}

  get(ownerScope: string, id: string, revision?: string): T | undefined {
    const history = this.#scopes.get(ownerScope)?.get(id);
    if (!history) return undefined;
    const record = revision === undefined ? history.current : history.revisions.get(revision);
    return record && structuredClone(record);
  }

  list(ownerScope: string): readonly T[] {
    return [...(this.#scopes.get(ownerScope)?.values() ?? [])]
      .map(history => structuredClone(history.current))
      .sort((left, right) => left.id.localeCompare(right.id));
  }

  append(record: T, expectedRevision?: string): boolean {
    const scope = this.#scopes.get(record.ownerScope) ?? new Map<string, RevisionHistory<T>>();
    const history = scope.get(record.id);
    if (sameFabricRecord(history?.current, record)) return true;
    const revision = this.revisionOf(record);
    if ((history && this.revisionOf(history.current)) !== expectedRevision || history?.revisions.has(revision)) return false;
    const copy = structuredClone(record);
    const revisions = history?.revisions ?? new Map<string, T>();
    revisions.set(revision, copy);
    scope.set(record.id, { current: copy, revisions });
    this.#scopes.set(record.ownerScope, scope);
    return true;
  }
}
