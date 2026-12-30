import type { DeviceTaskAttemptV1 } from "@ling-stack/contracts";
import { DeviceCommandEventJournal, deviceCommandEventStreamId, type DeviceCommandEventStreamV1 } from "../../device-command-event-journal.js";
import { SqliteDeviceEventStore } from "./device-event-store.js";
import type { SqliteDeviceSupportStore } from "./device-support-store.js";

const pending = `
  json_type(attempt_json,'$.receipt')='object' AND json_extract(attempt_json,'$.receipt.actionId')=action_id
  AND (command_event_stage=0 OR (command_event_stage=1
    AND json_extract(attempt_json,'$.verification.actionId')=action_id))
`;

/** Projects persisted owner receipts; publishing and advancing their checkpoint share one SQLite commit. */
export class SqliteDeviceCommandEventProjection {
  readonly events: SqliteDeviceEventStore;

  constructor(private readonly store: SqliteDeviceSupportStore, private readonly now: () => string) {
    const db = store.database;
    this.events = new SqliteDeviceEventStore({ database: db });
    db.exec("BEGIN IMMEDIATE");
    try {
      if (!db.prepare("SELECT 1 FROM pragma_table_info('device_task_attempts') WHERE name='command_event_stage'").get()) {
        db.exec("ALTER TABLE device_task_attempts ADD COLUMN command_event_stage INTEGER NOT NULL DEFAULT 0");
      }
      db.exec(`CREATE INDEX IF NOT EXISTS idx_device_command_event_pending ON device_task_attempts(updated_at,attempt_id) WHERE ${pending}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  drain(limit = 32): number {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError("command event batch size must be positive");
    const db = this.store.database;
    const pendingAttempts = db.prepare(`SELECT attempt_id,command_event_stage FROM device_task_attempts
      WHERE ${pending} ORDER BY updated_at,attempt_id LIMIT ?`);
    if (!pendingAttempts.get(1)) return 0;
    return this.events.withAppendTransaction(append => {
      let published = 0;
      for (const row of pendingAttempts.all(limit)) {
        const attempt = this.store.getAttempt(String(row.attempt_id))!.attempt;
        published += this.publish(attempt, Number(row.command_event_stage), append);
      }
      return published;
    });
  }

  private publish(attempt: DeviceTaskAttemptV1, stage: number, append: DeviceCommandEventStreamV1["append"]): number {
    const streamId = deviceCommandEventStreamId(attempt.ownerKind, attempt.ownerId);
    const events = this.events;
    const journal = new DeviceCommandEventJournal({
      streamId, ownerId: attempt.ownerId, ownerKind: attempt.ownerKind, now: this.now,
      stream: {
        get generation() { return events.getHead(streamId)?.generation ?? 1; },
        get lastSequence() { return events.getHead(streamId)?.lastSequence ?? 0; },
        append,
      },
    });
    const input = { attemptId: attempt.attemptId, targetDeviceId: attempt.targetDeviceId, action: attempt.receipt! };
    if (stage === 0) journal.appendActionReceipt(input);
    const verification = attempt.verification?.actionId === attempt.actionId ? attempt.verification : undefined;
    if (verification) journal.appendVerification({ ...input, verification });
    const next = verification ? 2 : 1;
    this.store.database.prepare("UPDATE device_task_attempts SET command_event_stage=? WHERE attempt_id=?").run(next, attempt.attemptId);
    return next - stage;
  }
}
