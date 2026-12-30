import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { sameFabricRecord, type DeviceFabricRevisionStore } from "../../device-fabric-revision-store.js";

/** Immutable revisions partitioned by installation, record kind and stable record ID. */
export class SqliteFabricRevisionStore<T extends { ownerScope: string; id: string }> implements DeviceFabricRevisionStore<T> {
  constructor(
    private readonly database: DatabaseSync,
    private readonly kind: "component" | "relationship",
    private readonly revisionOf: (record: T) => string,
    private readonly validate: (value: unknown) => value is T,
  ) {}

  get(ownerScope: string, id: string, revision?: string): T | undefined {
    const row = revision === undefined
      ? this.database.prepare(`
          SELECT record_json FROM device_fabric_revisions
          WHERE owner_scope=? AND record_kind=? AND record_id=? ORDER BY sequence DESC LIMIT 1
        `).get(ownerScope, this.kind, id)
      : this.database.prepare(`
          SELECT record_json FROM device_fabric_revisions
          WHERE owner_scope=? AND record_kind=? AND record_id=? AND revision=?
        `).get(ownerScope, this.kind, id, revision);
    return row && this.parse(row.record_json);
  }

  list(ownerScope: string): readonly T[] {
    const rows = this.database.prepare(`
      SELECT record_json FROM device_fabric_revisions WHERE sequence IN (
        SELECT MAX(sequence) FROM device_fabric_revisions WHERE owner_scope=? AND record_kind=? GROUP BY record_id
      ) ORDER BY record_id
    `).all(ownerScope, this.kind);
    return rows.map(row => this.parse(row.record_json));
  }

  append(record: T, expectedRevision?: string): boolean {
    if (!this.validate(record)) throw new TypeError(`Invalid Fabric ${this.kind}`);
    const key = [record.ownerScope, this.kind, record.id];
    const inserted = this.database.prepare(`
      INSERT INTO device_fabric_revisions(owner_scope, record_kind, record_id, revision, record_json)
      SELECT ?, ?, ?, ?, ? WHERE (
        SELECT revision FROM device_fabric_revisions
        WHERE owner_scope=? AND record_kind=? AND record_id=? ORDER BY sequence DESC LIMIT 1
      ) IS ?
      ON CONFLICT(owner_scope, record_kind, record_id, revision) DO NOTHING
    `).run(...key, this.revisionOf(record), JSON.stringify(record), ...key, expectedRevision ?? null);
    return inserted.changes === 1 || sameFabricRecord(this.get(record.ownerScope, record.id), record);
  }

  private parse(raw: SQLOutputValue): T {
    if (typeof raw !== "string") throw new TypeError(`Invalid stored Fabric ${this.kind}`);
    const record: unknown = JSON.parse(raw);
    if (!this.validate(record)) throw new TypeError(`Invalid stored Fabric ${this.kind}`);
    return record;
  }
}
