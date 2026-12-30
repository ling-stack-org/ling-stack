import type { SqliteDeviceSupportStore } from "@ling-stack/core";

export function ensureRegisterReadSchema(store: SqliteDeviceSupportStore, now: string): void {
  const db = store.database;
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS modbus_register_read_tasks (
      task_id TEXT PRIMARY KEY REFERENCES device_tasks(task_id), target_id TEXT NOT NULL, profile_fingerprint TEXT NOT NULL, input_json TEXT NOT NULL,
      peer_binding TEXT, unit_id INTEGER NOT NULL, expires_at TEXT NOT NULL
    )`);
    const columns = new Set(db.prepare("PRAGMA table_info(modbus_register_read_tasks)").all().map(row => row.name));
    const additions = [["profile_fingerprint", "TEXT"], ["peer_binding", "TEXT"], ["unit_id", "INTEGER"], ["expires_at", "TEXT"]] as const;
    const missing = additions.filter(([name]) => !columns.has(name));
    for (const [name, type] of missing) db.exec(`ALTER TABLE modbus_register_read_tasks ADD COLUMN ${name} ${type}`);
    if (missing.length) restoreRegisterReadMetadata(store, now);
    db.exec("CREATE INDEX IF NOT EXISTS idx_modbus_read_peer ON modbus_register_read_tasks(peer_binding,expires_at) WHERE peer_binding IS NOT NULL");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function restoreRegisterReadMetadata(store: SqliteDeviceSupportStore, now: string): void {
  const db = store.database;
  const rows = db.prepare(`SELECT task_id, profile_fingerprint, peer_binding, expires_at, json_extract(input_json,'$.approval') AS approval
    FROM modbus_register_read_tasks`).all();
  const update = db.prepare("UPDATE modbus_register_read_tasks SET unit_id=COALESCE(unit_id,?),expires_at=COALESCE(expires_at,?) WHERE task_id=?");
  for (const row of rows) {
    const taskId = String(row.task_id);
    const record = store.listAttempts(taskId).at(-1);
    if (!record) continue;
    const input = record.request.normalizedInput;
    const unit = input && typeof input === "object" && "unitId" in input ? input.unitId : null;
    const expiry = row.expires_at ?? store.getCapabilitySnapshot(record.request.capabilitySnapshotId)?.freshnessUntil ?? null;
    update.run(typeof unit === "number" ? unit : null, expiry, taskId);
    // A current endpoint or phone cannot establish which one authorized a historical attempt.
    if (row.profile_fingerprint && expiry && (row.approval === "local" || row.peer_binding)) continue;
    const task = store.getTask(taskId);
    const attempt = store.getActiveAttempt(taskId)?.attempt;
    if (attempt?.status === "prepared" && (task?.status === "awaiting_approval" || task?.status === "planning")) {
      store.updateAttempt(attempt.attemptId, { status: "cancelled" }, now);
      store.transitionTask(taskId, "cancelled", {}, now);
    }
  }
}
