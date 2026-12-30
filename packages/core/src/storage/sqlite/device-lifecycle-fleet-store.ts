import type { DatabaseSync } from "node:sqlite";

import {
  isDeviceLifecycleFleetSnapshotV1, type DeviceLifecycleFleetSnapshotV1,
} from "@ling-stack/contracts";
import { DeviceLifecycleError, type DeviceLifecycleManager } from "../../device-lifecycle.js";
import { SqliteDeviceLifecycleStore } from "./device-lifecycle-store.js";

export interface DeviceFleetPeerBinding {
  readonly sourceRuntimeId: string;
  readonly targetRuntimeId: string;
  readonly ownerScope: string;
}

function matches(snapshot: unknown, binding: DeviceFleetPeerBinding): snapshot is DeviceLifecycleFleetSnapshotV1 {
  return isDeviceLifecycleFleetSnapshotV1(snapshot)
    && snapshot.sourceRuntimeId === binding.sourceRuntimeId && snapshot.targetRuntimeId === binding.targetRuntimeId
    && snapshot.fleet.ownerScope === binding.ownerScope;
}

/** One local publication counter and one last observation per directed peer binding. */
export class SqliteDeviceLifecycleFleetStore {
  readonly #database: DatabaseSync;
  readonly #manager: DeviceLifecycleManager;

  constructor(manager: DeviceLifecycleManager) {
    if (!(manager.store instanceof SqliteDeviceLifecycleStore)) {
      throw new DeviceLifecycleError("invalid_record", "Fleet synchronization requires the runtime's SQLite lifecycle store");
    }
    this.#manager = manager;
    this.#database = manager.store.database;
    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS device_fleet_publications (
        source_id TEXT NOT NULL, target_id TEXT NOT NULL, owner_scope TEXT NOT NULL,
        revision INTEGER NOT NULL, PRIMARY KEY(source_id, target_id, owner_scope)
      );
      CREATE TABLE IF NOT EXISTS device_fleet_observations (
        source_id TEXT NOT NULL, target_id TEXT NOT NULL, owner_scope TEXT NOT NULL,
        revision INTEGER NOT NULL, snapshot_json TEXT NOT NULL, received_at TEXT NOT NULL,
        PRIMARY KEY(source_id, target_id, owner_scope)
      );
    `);
  }

  publish(binding: DeviceFleetPeerBinding): DeviceLifecycleFleetSnapshotV1 {
    const { sourceRuntimeId, targetRuntimeId, ownerScope } = binding;
    // Allocate the revision and read the lifecycle rows under the same writer lock.
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const row = this.#database.prepare(`
        INSERT INTO device_fleet_publications VALUES(?,?,?,1)
        ON CONFLICT(source_id,target_id,owner_scope) DO UPDATE SET revision=revision+1
        RETURNING revision
      `).get(sourceRuntimeId, targetRuntimeId, ownerScope);
      const snapshot = {
        schemaVersion: "1.0", sourceRuntimeId, targetRuntimeId,
        revision: row?.revision, fleet: this.#manager.projectFleet(ownerScope),
      };
      if (!matches(snapshot, binding)) throw new DeviceLifecycleError("invalid_record", "Invalid fleet publication");
      this.#database.exec("COMMIT");
      return snapshot;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  observe(binding: DeviceFleetPeerBinding, snapshot: DeviceLifecycleFleetSnapshotV1) {
    if (!matches(snapshot, binding)) throw new DeviceLifecycleError("invalid_record", "Fleet snapshot binding mismatch");
    const receivedAt = this.#manager.now();
    const result = this.#database.prepare(`
      INSERT INTO device_fleet_observations VALUES(?,?,?,?,?,?)
      ON CONFLICT(source_id,target_id,owner_scope) DO UPDATE SET
        revision=excluded.revision, snapshot_json=excluded.snapshot_json, received_at=excluded.received_at
      WHERE excluded.revision > device_fleet_observations.revision
    `).run(binding.sourceRuntimeId, binding.targetRuntimeId, binding.ownerScope, snapshot.revision, JSON.stringify(snapshot), receivedAt);
    if (!result.changes) throw new DeviceLifecycleError("invalid_transition", "Fleet snapshot revision is stale");
    return { snapshot, receivedAt };
  }

  latest(binding: DeviceFleetPeerBinding) {
    const row = this.#database.prepare(`
      SELECT revision,snapshot_json,received_at FROM device_fleet_observations
      WHERE source_id=? AND target_id=? AND owner_scope=?
    `).get(binding.sourceRuntimeId, binding.targetRuntimeId, binding.ownerScope);
    if (!row) return undefined;
    const snapshot: unknown = JSON.parse(String(row.snapshot_json));
    if (!matches(snapshot, binding) || snapshot.revision !== row.revision || typeof row.received_at !== "string"
      || !Number.isFinite(Date.parse(row.received_at))) {
      throw new DeviceLifecycleError("invalid_record", "Stored fleet observation is invalid");
    }
    return { snapshot, receivedAt: row.received_at };
  }
}
