import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { RemoteMobileDeviceEventV1 } from "@ling-stack/contracts";
import {
  remoteMobileDeviceEventSnapshot,
  remoteMobileDeviceEventStreamId,
  validateRemoteMobileDeviceEventV1,
} from "@ling-stack/remote-protocol";

export interface MobileDeviceEventPeer {
  readonly gatewayId: string;
  readonly deviceId: string;
  readonly deviceEpoch: number;
  readonly workspaceBindingId: string;
}

export interface MobileDeviceEventScope extends MobileDeviceEventPeer {
  readonly ownerId: string;
  readonly taskId: string;
  readonly targetDeviceId: string;
  readonly connectionRevision: string;
  readonly generation: number;
}

export type MobileDeviceEventAppendResult =
  | { readonly status: "appended"; readonly event: RemoteMobileDeviceEventV1 }
  | { readonly status: "duplicate"; readonly event: RemoteMobileDeviceEventV1 };

export class MobileDeviceEventInboxError extends Error {
  constructor(
    readonly code: "invalid_scope" | "authorization_required" | "sequence_gap" | "replay_conflict" | "generation_mismatch" | "snapshot_invalid",
    message: string,
  ) {
    super(message);
    this.name = "MobileDeviceEventInboxError";
  }
}

function assertGenerationPayload(event: RemoteMobileDeviceEventV1, latestGeneration: number): void {
  const { snapshot } = event;
  if (!snapshot) {
    if (event.generation > latestGeneration) {
      throw new MobileDeviceEventInboxError("snapshot_invalid", "A new Mobile event generation requires a projection snapshot");
    }
    return;
  }
  const expected = remoteMobileDeviceEventSnapshot({ ...event, streamId: remoteMobileDeviceEventStreamId(event) }, event);
  if (event.generation === 1 || snapshot.streamId !== expected.streamId || snapshot.generation !== expected.generation
    || snapshot.lastSequence !== expected.lastSequence || snapshot.generatedAt !== expected.generatedAt
    || snapshot.snapshotId !== expected.snapshotId) {
    throw new MobileDeviceEventInboxError("snapshot_invalid", "Mobile event does not match the projection snapshot");
  }
}

function peerKey(peer: MobileDeviceEventPeer): string {
  return JSON.stringify([peer.gatewayId, peer.deviceId, peer.deviceEpoch, peer.workspaceBindingId]);
}

function scopeKey(scope: MobileDeviceEventScope): string {
  return JSON.stringify([
    scope.gatewayId, scope.deviceId, scope.deviceEpoch, scope.workspaceBindingId,
    scope.ownerId, scope.taskId, scope.targetDeviceId, scope.connectionRevision, scope.generation,
  ]);
}

function assertScope(scope: MobileDeviceEventScope): void {
  if ([scope.gatewayId, scope.deviceId, scope.workspaceBindingId, scope.ownerId, scope.taskId,
    scope.targetDeviceId, scope.connectionRevision].some(value => typeof value !== "string" || !value.trim() || value.length > 512)
    || !Number.isSafeInteger(scope.deviceEpoch) || scope.deviceEpoch < 0
    || !Number.isSafeInteger(scope.generation) || scope.generation < 1) {
    throw new MobileDeviceEventInboxError("invalid_scope", "Mobile event authorization scope is invalid");
  }
}

function assertPeer(peer: MobileDeviceEventPeer): void {
  assertScope({
    ...peer, ownerId: "owner", taskId: "task", targetDeviceId: "target", connectionRevision: "revision", generation: 1,
  });
}

/** Durable, peer-scoped receiver for explicitly authorized Mobile task metadata. */
export class SqliteMobileDeviceEventInbox {
  readonly database: DatabaseSync;
  readonly #authorized = new Map<string, MobileDeviceEventScope>();

  constructor(databasePath: string, database?: DatabaseSync) {
    if (database) this.database = database;
    else {
      mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS mobile_device_event_inbox (
        gateway_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        device_epoch INTEGER NOT NULL,
        workspace_binding_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        target_device_id TEXT NOT NULL,
        connection_revision TEXT NOT NULL,
        generation INTEGER NOT NULL,
        sequence INTEGER NOT NULL,
        event_json TEXT NOT NULL,
        PRIMARY KEY (
          gateway_id, device_id, device_epoch, workspace_binding_id,
          owner_id, task_id, target_device_id, connection_revision, generation, sequence
        )
      );
      CREATE INDEX IF NOT EXISTS idx_mobile_device_event_inbox_scope
        ON mobile_device_event_inbox (
          gateway_id, device_id, device_epoch, workspace_binding_id,
          owner_id, task_id, target_device_id, connection_revision, generation, sequence
        );
    `);
  }

  authorize(scope: MobileDeviceEventScope): void {
    assertScope(scope);
    this.#authorized.set(scopeKey(scope), { ...scope });
  }

  revoke(scope: MobileDeviceEventScope): void {
    assertScope(scope);
    this.#authorized.delete(scopeKey(scope));
  }

  clear(): void {
    this.#authorized.clear();
  }

  list(peer: MobileDeviceEventPeer): readonly MobileDeviceEventScope[] {
    assertPeer(peer);
    const key = peerKey(peer);
    return [...this.#authorized.values()]
      .filter(scope => peerKey(scope) === key)
      .map(scope => ({ ...scope }));
  }

  append(peer: MobileDeviceEventPeer, input: unknown): MobileDeviceEventAppendResult {
    assertPeer(peer);
    const event = validateRemoteMobileDeviceEventV1(input);
    const scope = [...this.#authorized.values()].find(candidate =>
      peerKey(candidate) === peerKey(peer)
      && candidate.ownerId === event.ownerId
      && candidate.taskId === event.taskId
      && candidate.targetDeviceId === event.targetDeviceId
      && candidate.connectionRevision === event.connectionRevision
      && candidate.generation === event.generation);
    if (!scope) throw new MobileDeviceEventInboxError("authorization_required", "Mobile task event is not currently authorized");

    // Serialize the generation check and the write across SQLite connections.
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = this.appendAuthorized(scope, event);
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  private appendAuthorized(scope: MobileDeviceEventScope, event: RemoteMobileDeviceEventV1): MobileDeviceEventAppendResult {
    const values = [
      scope.gatewayId, scope.deviceId, scope.deviceEpoch, scope.workspaceBindingId,
      scope.ownerId, scope.taskId, scope.targetDeviceId, scope.connectionRevision, scope.generation, event.sequence,
    ];
    const latest = this.database.prepare(`
      SELECT generation, sequence FROM mobile_device_event_inbox
      WHERE gateway_id=? AND device_id=? AND device_epoch=? AND workspace_binding_id=?
        AND owner_id=? AND task_id=? AND target_device_id=? AND connection_revision=?
      ORDER BY generation DESC, sequence DESC LIMIT 1
    `).get(...values.slice(0, 8)) as { generation: number; sequence: number } | undefined;
    const latestGeneration = latest?.generation ?? 1;
    if (event.generation < latestGeneration) {
      throw new MobileDeviceEventInboxError("generation_mismatch", "An older Mobile event generation cannot be replayed");
    }
    assertGenerationPayload(event, latestGeneration);
    // A transition starts at the validated snapshot boundary. Later appends must remain contiguous.
    const lastSequence = event.generation > latestGeneration ? event.snapshot!.lastSequence - 1 : latest?.sequence ?? 0;
    if (event.sequence <= lastSequence) {
      const existing = this.database.prepare(`
        SELECT event_json FROM mobile_device_event_inbox
        WHERE gateway_id=? AND device_id=? AND device_epoch=? AND workspace_binding_id=?
          AND owner_id=? AND task_id=? AND target_device_id=? AND connection_revision=?
          AND generation=? AND sequence=?
      `).get(...values);
      if (existing?.event_json !== JSON.stringify(event)) {
        throw new MobileDeviceEventInboxError("replay_conflict", "Mobile event sequence does not match the persisted metadata");
      }
      return { status: "duplicate", event };
    }
    if (event.sequence !== lastSequence + 1) {
      throw new MobileDeviceEventInboxError("sequence_gap", `Mobile event sequence ${event.sequence} does not follow ${lastSequence}`);
    }
    this.database.prepare(`
      INSERT INTO mobile_device_event_inbox(
        gateway_id, device_id, device_epoch, workspace_binding_id,
        owner_id, task_id, target_device_id, connection_revision, generation, sequence, event_json
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?)
    `).run(...values, JSON.stringify(event));
    return { status: "appended", event };
  }

  read(scope: MobileDeviceEventScope, afterSequence = 0, limit = 100): readonly RemoteMobileDeviceEventV1[] {
    assertScope(scope);
    if (!this.#authorized.has(scopeKey(scope))) throw new MobileDeviceEventInboxError("authorization_required", "Mobile task event scope is not authorized");
    if (!Number.isSafeInteger(afterSequence) || afterSequence < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 512) {
      throw new MobileDeviceEventInboxError("invalid_scope", "Mobile event cursor or limit is invalid");
    }
    const rows = this.database.prepare(`
      SELECT event_json FROM mobile_device_event_inbox
      WHERE gateway_id=? AND device_id=? AND device_epoch=? AND workspace_binding_id=?
        AND owner_id=? AND task_id=? AND target_device_id=? AND connection_revision=?
        AND generation=? AND sequence>?
      ORDER BY sequence LIMIT ?
    `).all(
      scope.gatewayId, scope.deviceId, scope.deviceEpoch, scope.workspaceBindingId,
      scope.ownerId, scope.taskId, scope.targetDeviceId, scope.connectionRevision, scope.generation,
      afterSequence, limit,
    ) as { event_json?: unknown }[];
    return rows.map(row => validateRemoteMobileDeviceEventV1(JSON.parse(String(row.event_json))));
  }

  close(): void {
    this.database.close();
  }
}
