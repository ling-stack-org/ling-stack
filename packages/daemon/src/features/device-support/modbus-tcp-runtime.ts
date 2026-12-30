import { createHash, randomUUID } from "node:crypto";

import {
  type ModbusTcpConnectionProfileV1,
  type ModbusTcpCaptureSnapshotV1,
} from "@ling-stack/contracts";
import {
  ModbusTcpCaptureJournal,
  ModbusTcpCodecError,
  ModbusTcpSocketTransport,
  ModbusTcpTargetCatalogError,
  ModbusTcpCaptureStoreError,
  SqliteModbusTcpTargetCatalog,
  type SqliteModbusTcpCaptureStore,
  decodeReadRegistersResponse,
  decodeWriteMultipleRegistersResponse,
  decodeWriteSingleRegisterResponse,
  encodeReadHoldingRegistersRequest,
  encodeReadInputRegistersRequest,
  encodeWriteMultipleRegistersRequest,
  encodeWriteSingleRegisterRequest,
  parseModbusTcpFrame,
  replayModbusTcpCapture,
  type ModbusTcpCaptureAppendInputV1,
  type ModbusTcpFrameV1,
  type ModbusTcpRequestIdentityV1,
} from "@ling-stack/core";
import type { DeveloperDeviceSessionV1 } from "@ling-stack/contracts";

export interface ModbusTcpRuntimeTargetV1 {
  readonly targetId: string;
  readonly profile: ModbusTcpConnectionProfileV1;
}

export interface ModbusTcpRuntimeDiagnosticRequestV1 extends Omit<ModbusTcpRequestIdentityV1, "unitId"> {
  readonly unitId?: number;
  readonly data?: Uint8Array;
}

export interface ModbusTcpRuntimeDiagnosticResultV1 {
  readonly targetId: string;
  readonly capture: ModbusTcpCaptureSnapshotV1;
  readonly response: ModbusTcpFrameV1;
}

interface ModbusTcpRuntimeRegisterOperationBaseV1 {
  readonly transactionId: number;
  readonly unitId?: number;
}

export type ModbusTcpRuntimeRegisterOperationV1 =
  | (ModbusTcpRuntimeRegisterOperationBaseV1 & {
    readonly kind: "read_holding_registers";
    readonly address: number;
    readonly quantity: number;
  })
  | (ModbusTcpRuntimeRegisterOperationBaseV1 & {
    readonly kind: "read_input_registers";
    readonly address: number;
    readonly quantity: number;
  })
  | (ModbusTcpRuntimeRegisterOperationBaseV1 & {
    readonly kind: "write_single_register";
    readonly address: number;
    readonly value: number;
  })
  | (ModbusTcpRuntimeRegisterOperationBaseV1 & {
    readonly kind: "write_multiple_registers";
    readonly address: number;
    readonly values: readonly number[];
  });

export interface ModbusTcpRuntimeRegisterOperationResultV1 {
  readonly targetId: string;
  readonly kind: ModbusTcpRuntimeRegisterOperationV1["kind"];
  readonly capture: ModbusTcpCaptureSnapshotV1;
  readonly values?: readonly number[];
  readonly verified: boolean;
}

export type ModbusTcpRuntimeWriteReviewStatusV1 = "pending" | "executing" | "verified" | "failed" | "unknown" | "expired";

export interface ModbusTcpRuntimeWriteReviewV1 {
  readonly reviewId: string;
  readonly targetId: string;
  readonly connectionRevision: string;
  readonly operation: Extract<ModbusTcpRuntimeRegisterOperationV1, { readonly kind: "write_single_register" | "write_multiple_registers" }>;
  readonly actionDigest: string;
  readonly status: ModbusTcpRuntimeWriteReviewStatusV1;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly result?: ModbusTcpRuntimeRegisterOperationResultV1;
  readonly error?: { readonly code: string; readonly message: string; readonly captureId?: string };
}

export interface ModbusTcpRuntimeTransportV1 {
  connect(): Promise<void>;
  exchange(request: ModbusTcpRequestIdentityV1 & { readonly data?: Uint8Array }): Promise<ModbusTcpFrameV1>;
  close(): void;
}

export interface ModbusTcpSessionScopeV1 {
  readonly session: DeveloperDeviceSessionV1;
  readonly authorize: (target: ModbusTcpRuntimeTargetV1) => void;
}

export interface ModbusTcpRuntimeOptionsV1 {
  readonly now?: () => string;
  /** Optional durable target/profile catalog owned by the daemon composition. */
  readonly targetCatalog?: SqliteModbusTcpTargetCatalog;
  /** Optional durable capture journal owned by the daemon composition. */
  readonly captureStore?: SqliteModbusTcpCaptureStore;
  readonly transportFactory?: (
    profile: ModbusTcpConnectionProfileV1,
    onFrame: (input: ModbusTcpCaptureAppendInputV1) => void,
  ) => ModbusTcpRuntimeTransportV1;
}

export type ModbusTcpRuntimeErrorCodeV1 =
  | "invalid_target"
  | "target_not_found"
  | "target_revoked"
  | "target_revision_conflict"
  | "invalid_request"
  | "capture_not_found"
  | "capture_id_conflict"
  | "write_review_not_found"
  | "write_review_conflict"
  | "write_review_expired"
  | "authorization_expired"
  | "protocol_capability_denied";

export class ModbusTcpRuntimeError extends Error {
  constructor(readonly code: ModbusTcpRuntimeErrorCodeV1, message: string) {
    super(message);
    this.name = "ModbusTcpRuntimeError";
  }
}

export class ModbusTcpRuntimeExecutionError extends Error {
  readonly code = "execution_unknown" as const;

  constructor(
    readonly captureId: string,
    readonly transportCode: string,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "ModbusTcpRuntimeExecutionError";
  }
}

/**
 * Daemon-owned target registry and Modbus TCP workbench boundary. It keeps
 * target identity and captures local to the daemon; protocol bytes are still
 * handled by the shared Core transport and codec.
 */
export class ModbusTcpRuntime {
  readonly #now: () => string;
  readonly #transportFactory: NonNullable<ModbusTcpRuntimeOptionsV1["transportFactory"]>;
  readonly #targetCatalog: SqliteModbusTcpTargetCatalog;
  readonly #ownsCatalog: boolean;
  readonly #captureStore?: SqliteModbusTcpCaptureStore;
  readonly #captures = new Map<string, ModbusTcpCaptureSnapshotV1>();
  readonly #active = new Set<ModbusTcpRuntimeTransportV1>();

  constructor(options: ModbusTcpRuntimeOptionsV1 = {}) {
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#transportFactory = options.transportFactory ?? ((profile, onFrame) => new ModbusTcpSocketTransport({ profile, onFrame }));
    this.#ownsCatalog = options.targetCatalog === undefined;
    this.#targetCatalog = options.targetCatalog ?? new SqliteModbusTcpTargetCatalog();
    this.#captureStore = options.captureStore;
    this.#captureStore?.database.exec(`
      CREATE TABLE IF NOT EXISTS developer_modbus_capture_scopes (
        capture_id TEXT PRIMARY KEY REFERENCES modbus_tcp_capture_snapshots(capture_id) ON DELETE CASCADE,
        target_id TEXT NOT NULL,
        session_id TEXT NOT NULL, owner_id TEXT NOT NULL, workspace_id TEXT NOT NULL, authorization_revision TEXT NOT NULL
      );
    `);
    this.#targetCatalog.database.exec(`
      CREATE TABLE IF NOT EXISTS modbus_tcp_write_reviews (
        review_id TEXT PRIMARY KEY NOT NULL,
        target_id TEXT NOT NULL,
        connection_revision TEXT NOT NULL,
        operation_json TEXT NOT NULL,
        action_digest TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        result_json TEXT,
        error_json TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_modbus_tcp_write_reviews_target
        ON modbus_tcp_write_reviews(target_id, status, expires_at);
      CREATE TABLE IF NOT EXISTS developer_modbus_write_review_scopes (
        review_id TEXT PRIMARY KEY REFERENCES modbus_tcp_write_reviews(review_id) ON DELETE CASCADE,
        session_id TEXT NOT NULL, owner_id TEXT NOT NULL, workspace_id TEXT NOT NULL, authorization_revision TEXT NOT NULL
      );
    `);
    // A process restart after the write may have been sent leaves the outcome
    // unknowable. Reopen it as unknown and require a fresh observation rather
    // than allowing a second confirmation to resend the command.
    this.#targetCatalog.database.prepare(`
      UPDATE modbus_tcp_write_reviews
      SET status='unknown', error_json=?
      WHERE status='executing'
    `).run(JSON.stringify({ code: "process_restart", message: "The daemon restarted while the Modbus write outcome was unresolved" }));
  }

  registerTarget(target: ModbusTcpRuntimeTargetV1): ModbusTcpRuntimeTargetV1 {
    try {
      const record = this.#targetCatalog.registerTarget(target.targetId, target.profile, this.#now());
      return { targetId: record.targetId, profile: record.profile };
    } catch (error) {
      throw mapTargetCatalogError(error);
    }
  }

  listTargets(): readonly ModbusTcpRuntimeTargetV1[] {
    return this.#targetCatalog.listTargets().map(({ targetId, profile }) => ({ targetId, profile }));
  }

  replaceTarget(
    targetId: string,
    profile: ModbusTcpConnectionProfileV1,
    expectedConnectionRevision: string,
  ): ModbusTcpRuntimeTargetV1 {
    try {
      const record = this.#targetCatalog.replaceTarget(targetId, profile, expectedConnectionRevision, this.#now());
      return { targetId: record.targetId, profile: record.profile };
    } catch (error) {
      throw mapTargetCatalogError(error);
    }
  }

  revokeTarget(targetId: string, expectedConnectionRevision: string): void {
    try {
      this.#targetCatalog.revokeTarget(targetId, expectedConnectionRevision, this.#now());
    } catch (error) {
      throw mapTargetCatalogError(error);
    }
  }

  async diagnose(targetId: string, request: ModbusTcpRuntimeDiagnosticRequestV1, scope?: ModbusTcpSessionScopeV1): Promise<ModbusTcpRuntimeDiagnosticResultV1> {
    const target = this.requireTarget(targetId);
    scope?.authorize(target);
    validateRequest(request, target.profile.unitId);
    const { value: response, capture } = await this.captureExchange(target, exchange => exchange(request), scope);
    return { targetId, capture, response };
  }

  async registerOperation(
    targetId: string,
    operation: ModbusTcpRuntimeRegisterOperationV1,
    scope?: ModbusTcpSessionScopeV1,
  ): Promise<ModbusTcpRuntimeRegisterOperationResultV1> {
    const target = this.requireTarget(targetId);
    scope?.authorize(target);
    const unitId = target.profile.unitId;
    const request = typedOperationRequest(operation, unitId);
    validateRequest(request, unitId);
    const { capture, value } = await this.captureExchange(target, async exchange => {
      const frame = await exchange(request);
      if (operation.kind === "read_holding_registers" || operation.kind === "read_input_registers") {
        const { values } = decodeReadRegistersResponse(frame, operation.kind === "read_holding_registers" ? 3 : 4, operation.quantity);
        return { values, verified: true };
      }
      if (operation.kind === "write_single_register") decodeWriteSingleRegisterResponse(frame, operation);
      else decodeWriteMultipleRegistersResponse(frame, operation);
      const expected = operation.kind === "write_single_register" ? [operation.value] : operation.values;
      const readback = typedOperationRequest({ kind: "read_holding_registers", address: operation.address,
        quantity: expected.length, transactionId: (operation.transactionId + 1) % 65_536 }, unitId);
      const { values } = decodeReadRegistersResponse(await exchange(readback), 3, expected.length);
      return { values, verified: expected.every((value, index) => value === values[index]) };
    }, scope);
    return { targetId, kind: operation.kind, capture, ...value };
  }

  /** Creates a durable review without opening a socket or sending a write frame. */
  prepareWriteReview(
    targetId: string,
    operation: Extract<ModbusTcpRuntimeRegisterOperationV1, { readonly kind: "write_single_register" | "write_multiple_registers" }>,
    ttlMs = 5 * 60_000,
    scope?: ModbusTcpSessionScopeV1,
  ): ModbusTcpRuntimeWriteReviewV1 {
    const target = this.requireTarget(targetId);
    scope?.authorize(target);
    const request = typedOperationRequest(operation, target.profile.unitId);
    validateRequest(request, target.profile.unitId);
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 60 * 60_000) {
      throw new ModbusTcpRuntimeError("invalid_request", "Write review expiry must be between one second and one hour");
    }
    const createdAt = this.#now();
    const expiresAt = new Date(Date.parse(createdAt) + ttlMs).toISOString();
    const actionDigest = writeReviewDigest(targetId, target.profile.connectionRevision, operation);
    const reviewId = `modbus-write-review:${randomUUID()}`;
    const db = this.#targetCatalog.database;
    if (scope) db.exec("SAVEPOINT developer_modbus_write_review");
    try {
      db.prepare(`
        INSERT INTO modbus_tcp_write_reviews
          (review_id,target_id,connection_revision,operation_json,action_digest,status,created_at,expires_at,result_json,error_json)
        VALUES (?,?,?,?,?,'pending',?,?,NULL,NULL)
      `).run(reviewId, targetId, target.profile.connectionRevision, JSON.stringify(operation), actionDigest, createdAt, expiresAt);
      if (scope) {
        db.prepare(`
          INSERT INTO developer_modbus_write_review_scopes
            (review_id,session_id,owner_id,workspace_id,authorization_revision)
          VALUES (?,?,?,?,?)
        `).run(reviewId, scope.session.sessionId, scope.session.ownerId, scope.session.workspaceId, scope.session.target.authorizationRevision);
        db.exec("RELEASE developer_modbus_write_review");
      }
    } catch (error) {
      if (scope) db.exec("ROLLBACK TO developer_modbus_write_review; RELEASE developer_modbus_write_review");
      throw error;
    }
    return this.requireWriteReview(reviewId);
  }

  getWriteReview(reviewId: string, scope?: ModbusTcpSessionScopeV1): ModbusTcpRuntimeWriteReviewV1 {
    this.assertScopedWriteReview(reviewId, scope);
    const review = this.requireWriteReview(reviewId);
    if (review.status === "pending" && Date.parse(review.expiresAt) <= Date.parse(this.#now())) {
      this.#targetCatalog.database.prepare("UPDATE modbus_tcp_write_reviews SET status='expired' WHERE review_id=? AND status='pending'").run(reviewId);
    }
    return this.requireWriteReview(reviewId);
  }

  async confirmWriteReview(reviewId: string, actionDigest: string, scope?: ModbusTcpSessionScopeV1): Promise<ModbusTcpRuntimeWriteReviewV1> {
    this.assertScopedWriteReview(reviewId, scope);
    const initial = this.requireWriteReview(reviewId);
    if (initial.actionDigest !== actionDigest) {
      throw new ModbusTcpRuntimeError("write_review_conflict", "The write review digest does not match the prepared action");
    }
    if (initial.status !== "pending") return initial;
    if (Date.parse(initial.expiresAt) <= Date.parse(this.#now())) {
      this.#targetCatalog.database.prepare("UPDATE modbus_tcp_write_reviews SET status='expired' WHERE review_id=? AND status='pending'").run(reviewId);
      throw new ModbusTcpRuntimeError("write_review_expired", "The Modbus write review has expired");
    }
    const target = this.resolveTarget(initial.targetId);
    if (!target) throw new ModbusTcpRuntimeError("target_revision_conflict", "The selected target is no longer active");
    scope?.authorize(target);
    if (!target || target.profile.connectionRevision !== initial.connectionRevision) {
      this.#targetCatalog.database.prepare("UPDATE modbus_tcp_write_reviews SET status='failed',error_json=? WHERE review_id=? AND status='pending'")
        .run(JSON.stringify({ code: "target_revision_conflict", message: "The selected target changed before confirmation" }), reviewId);
      return this.requireWriteReview(reviewId);
    }
    const claimed = this.#targetCatalog.database.prepare("UPDATE modbus_tcp_write_reviews SET status='executing' WHERE review_id=? AND status='pending' AND action_digest=?")
      .run(reviewId, actionDigest);
    if (claimed.changes !== 1) return this.requireWriteReview(reviewId);
    const operation = initial.operation;
    try {
      const result = await this.registerOperation(initial.targetId, operation, scope);
      const status = result.verified ? "verified" : "unknown";
      this.#targetCatalog.database.prepare("UPDATE modbus_tcp_write_reviews SET status=?,result_json=? WHERE review_id=?")
        .run(status, JSON.stringify(result), reviewId);
    } catch (error) {
      const record = error instanceof ModbusTcpRuntimeExecutionError
        ? { code: error.transportCode, message: error.message.slice(0, 512), captureId: error.captureId }
        : { code: error instanceof ModbusTcpRuntimeError ? error.code : "execution_error", message: error instanceof Error ? error.message.slice(0, 512) : String(error).slice(0, 512) };
      this.#targetCatalog.database.prepare("UPDATE modbus_tcp_write_reviews SET status='unknown',error_json=? WHERE review_id=?")
        .run(JSON.stringify(record), reviewId);
    }
    return this.requireWriteReview(reviewId);
  }

  private requireTarget(targetId: string): ModbusTcpRuntimeTargetV1 {
    const target = this.resolveTarget(targetId);
    if (!target) throw new ModbusTcpRuntimeError("target_not_found", `Modbus TCP target is not registered: ${targetId}`);
    return target;
  }

  private async captureExchange<T>(
    target: ModbusTcpRuntimeTargetV1,
    run: (exchange: (request: ModbusTcpRuntimeDiagnosticRequestV1) => Promise<ModbusTcpFrameV1>) => Promise<T>,
    scope?: ModbusTcpSessionScopeV1,
  ): Promise<{ value: T; capture: ModbusTcpCaptureSnapshotV1 }> {
    const captureId = `capture_${randomUUID()}`;
    const journal = new ModbusTcpCaptureJournal({
      captureId,
      endpoint: `${target.profile.host}:${target.profile.port}`,
      connectionRevision: target.profile.connectionRevision,
      now: this.#now,
    });
    const transport = this.#transportFactory(target.profile, (input) => journal.append(input));
    this.#active.add(transport);
    let value: T;
    try {
      await transport.connect();
      value = await run(request => {
        const current = this.resolveTarget(target.targetId);
        if (!current || current.profile.connectionRevision !== target.profile.connectionRevision
          || current.profile.host !== target.profile.host || current.profile.port !== target.profile.port
          || current.profile.unitId !== target.profile.unitId || current.profile.profileRevision !== target.profile.profileRevision) {
          throw new ModbusTcpRuntimeError("target_revision_conflict", "Modbus TCP target changed during the exchange");
        }
        scope?.authorize(current);
        return transport.exchange({ ...request, unitId: target.profile.unitId });
      });
      scope?.authorize(this.requireTarget(target.targetId));
    } catch (error) {
      const capture = journal.snapshot();
      if (capture.records.length > 0) this.saveCapture(capture, scope);
      if (error instanceof ModbusTcpRuntimeError && (error.code === "authorization_expired" || error.code === "protocol_capability_denied")) throw error;
      if (error instanceof ModbusTcpRuntimeError && capture.records.length === 0) throw error;
      const code = error instanceof ModbusTcpCodecError ? "protocol_error" : transportErrorCode(error);
      throw new ModbusTcpRuntimeExecutionError(captureId, code, error);
    } finally {
      this.#active.delete(transport);
      transport.close();
    }
    const capture = journal.snapshot();
    this.saveCapture(capture, scope);
    return { value, capture };
  }

  getCapture(captureId: string, scope?: ModbusTcpSessionScopeV1): ModbusTcpCaptureSnapshotV1 | undefined {
    let scopeRow: Record<string, unknown> | undefined;
    if (scope) {
      scopeRow = this.#captureStore?.database.prepare(`
        SELECT target_id FROM developer_modbus_capture_scopes
        WHERE capture_id=? AND session_id=? AND owner_id=? AND workspace_id=? AND authorization_revision=?
      `).get(captureId, scope.session.sessionId, scope.session.ownerId, scope.session.workspaceId, scope.session.target.authorizationRevision) as Record<string, unknown> | undefined;
      if (!scopeRow) return undefined;
    }
    const capture = this.#captures.get(captureId) ?? this.#captureStore?.get(captureId);
    if (capture && scope) {
      const targetId = scopeRow && typeof scopeRow.target_id === "string" ? scopeRow.target_id : undefined;
      if (!targetId) return undefined;
      const target = this.requireTarget(targetId);
      if (target.profile.connectionRevision !== capture.connectionRevision) throw new ModbusTcpRuntimeError("target_revision_conflict", "The Modbus capture target changed");
      scope.authorize(target);
    }
    return capture ? cloneCapture(capture) : undefined;
  }

  replayCapture(captureId: string, scope?: ModbusTcpSessionScopeV1): ReturnType<typeof replayModbusTcpCapture> {
    const capture = this.getCapture(captureId, scope);
    if (!capture) throw new ModbusTcpRuntimeError("capture_not_found", `Modbus TCP capture is not available: ${captureId}`);
    return replayModbusTcpCapture(capture);
  }

  close(): void {
    for (const transport of this.#active) transport.close();
    this.#active.clear();
    if (this.#ownsCatalog && this.#targetCatalog.database.isOpen) this.#targetCatalog.close();
  }

  private resolveTarget(targetId: string): ModbusTcpRuntimeTargetV1 | undefined {
    const persisted = this.#targetCatalog.getTarget(targetId);
    return persisted?.lifecycleStatus === "active" ? { targetId, profile: persisted.profile } : undefined;
  }

  private requireWriteReview(reviewId: string): ModbusTcpRuntimeWriteReviewV1 {
    const row = this.#targetCatalog.database.prepare(`
      SELECT review_id,target_id,connection_revision,operation_json,action_digest,status,created_at,expires_at,result_json,error_json
      FROM modbus_tcp_write_reviews WHERE review_id=?
    `).get(reviewId) as Record<string, unknown> | undefined;
    if (!row || typeof row.review_id !== "string" || typeof row.target_id !== "string"
      || typeof row.connection_revision !== "string" || typeof row.operation_json !== "string"
      || typeof row.action_digest !== "string" || typeof row.status !== "string"
      || typeof row.created_at !== "string" || typeof row.expires_at !== "string") {
      throw new ModbusTcpRuntimeError("write_review_not_found", `Modbus write review is not available: ${reviewId}`);
    }
    let operation: unknown;
    let result: unknown;
    let error: unknown;
    try {
      operation = JSON.parse(row.operation_json);
      result = row.result_json === null || row.result_json === undefined ? undefined : JSON.parse(String(row.result_json));
      error = row.error_json === null || row.error_json === undefined ? undefined : JSON.parse(String(row.error_json));
    } catch {
      throw new ModbusTcpRuntimeError("write_review_conflict", "Persisted Modbus write review is invalid");
    }
    if (!isWriteOperation(operation) || !isWriteReviewStatus(row.status)) {
      throw new ModbusTcpRuntimeError("write_review_conflict", "Persisted Modbus write review is invalid");
    }
    return {
      reviewId: row.review_id,
      targetId: row.target_id,
      connectionRevision: row.connection_revision,
      operation,
      actionDigest: row.action_digest,
      status: row.status,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      ...(result === undefined ? {} : { result: result as ModbusTcpRuntimeRegisterOperationResultV1 }),
      ...(error === undefined ? {} : { error: error as ModbusTcpRuntimeWriteReviewV1["error"] }),
    };
  }

  private assertScopedWriteReview(reviewId: string, scope?: ModbusTcpSessionScopeV1): void {
    if (!scope) return;
    const row = this.#targetCatalog.database.prepare(`
      SELECT 1 FROM developer_modbus_write_review_scopes
      WHERE review_id=? AND session_id=? AND owner_id=? AND workspace_id=? AND authorization_revision=?
    `).get(reviewId, scope.session.sessionId, scope.session.ownerId, scope.session.workspaceId, scope.session.target.authorizationRevision);
    if (!row) throw new ModbusTcpRuntimeError("write_review_not_found", `Modbus write review is not available: ${reviewId}`);
    const target = this.requireTarget(scope.session.target.deviceId);
    scope.authorize(target);
  }

  private saveCapture(capture: ModbusTcpCaptureSnapshotV1, scope?: ModbusTcpSessionScopeV1): void {
    this.#captures.set(capture.captureId, capture);
    if (!this.#captureStore) return;
    const db = this.#captureStore.database;
    if (scope) db.exec("SAVEPOINT developer_modbus_capture");
    try {
      this.#captureStore.save(capture);
      if (scope) {
        db.prepare(`
          INSERT INTO developer_modbus_capture_scopes
            (capture_id,target_id,session_id,owner_id,workspace_id,authorization_revision)
          VALUES (?,?,?,?,?,?)
        `).run(capture.captureId, scope.session.target.deviceId, scope.session.sessionId, scope.session.ownerId, scope.session.workspaceId, scope.session.target.authorizationRevision);
        db.exec("RELEASE developer_modbus_capture");
      }
    } catch (error) {
      if (scope) db.exec("ROLLBACK TO developer_modbus_capture; RELEASE developer_modbus_capture");
      if (error instanceof ModbusTcpCaptureStoreError && error.code === "capture_id_conflict") {
        throw new ModbusTcpRuntimeError("capture_id_conflict", error.message);
      }
      throw error;
    }
  }
}

function mapTargetCatalogError(error: unknown): ModbusTcpRuntimeError {
  if (error instanceof ModbusTcpRuntimeError) return error;
  if (error instanceof ModbusTcpTargetCatalogError) {
    if (error.code === "target_not_found") return new ModbusTcpRuntimeError("target_not_found", error.message);
    if (error.code === "already_revoked") return new ModbusTcpRuntimeError("target_revoked", error.message);
    if (error.code === "revision_conflict") return new ModbusTcpRuntimeError("target_revision_conflict", error.message);
    return new ModbusTcpRuntimeError("invalid_target", error.message);
  }
  throw error;
}

function transportErrorCode(error: unknown): string {
  return isRecord(error) && typeof error.code === "string" ? error.code : "transport_error";
}

function validateRequest(request: ModbusTcpRuntimeDiagnosticRequestV1, defaultUnitId: number): void {
  if (!Number.isSafeInteger(request.transactionId) || request.transactionId < 0 || request.transactionId > 65_535
    || !Number.isSafeInteger(request.functionCode) || request.functionCode < 1 || request.functionCode > 0x7f) {
    throw new ModbusTcpRuntimeError("invalid_request", "Modbus TCP request identity is invalid");
  }
  const unitId = request.unitId ?? defaultUnitId;
  if (!Number.isSafeInteger(unitId) || unitId !== defaultUnitId) {
    throw new ModbusTcpRuntimeError("invalid_request", "Modbus TCP Unit Identifier differs from the selected target");
  }
  if (request.data && request.data.length > 252) {
    throw new ModbusTcpRuntimeError("invalid_request", "Modbus TCP request data is too large");
  }
}

function typedOperationRequest(
  operation: ModbusTcpRuntimeRegisterOperationV1,
  defaultUnitId: number,
): ModbusTcpRuntimeDiagnosticRequestV1 {
  const unitId = operation.unitId ?? defaultUnitId;
  try {
    const bytes = operation.kind === "read_holding_registers"
      ? encodeReadHoldingRegistersRequest({ transactionId: operation.transactionId, unitId, address: operation.address, quantity: operation.quantity })
      : operation.kind === "read_input_registers"
        ? encodeReadInputRegistersRequest({ transactionId: operation.transactionId, unitId, address: operation.address, quantity: operation.quantity })
        : operation.kind === "write_single_register"
          ? encodeWriteSingleRegisterRequest({ transactionId: operation.transactionId, unitId, address: operation.address, value: operation.value })
          : encodeWriteMultipleRegistersRequest({ transactionId: operation.transactionId, unitId, address: operation.address, values: operation.values });
    const parsed = parseModbusTcpFrame(bytes);
    if (parsed.status !== "frame") throw new ModbusTcpRuntimeError("invalid_request", "Typed Modbus TCP request is incomplete");
    return {
      transactionId: operation.transactionId,
      unitId,
      functionCode: parsed.frame.pdu.functionCode,
      data: parsed.frame.pdu.data,
    };
  } catch (error) {
    if (error instanceof ModbusTcpRuntimeError) throw error;
    if (error instanceof ModbusTcpCodecError) throw new ModbusTcpRuntimeError("invalid_request", error.message);
    throw error;
  }
}



function cloneCapture(capture: ModbusTcpCaptureSnapshotV1): ModbusTcpCaptureSnapshotV1 {
  return { ...capture, records: capture.records.map((record) => ({ ...record })) };
}

function writeReviewDigest(
  targetId: string,
  connectionRevision: string,
  operation: Extract<ModbusTcpRuntimeRegisterOperationV1, { readonly kind: "write_single_register" | "write_multiple_registers" }>,
): string {
  return createHash("sha256").update(JSON.stringify([targetId, connectionRevision, operation])).digest("hex");
}

function isWriteOperation(value: unknown): value is Extract<ModbusTcpRuntimeRegisterOperationV1, { readonly kind: "write_single_register" | "write_multiple_registers" }> {
  return isRecord(value) && (value.kind === "write_single_register" || value.kind === "write_multiple_registers")
    && Number.isSafeInteger(value.transactionId) && Number.isSafeInteger(value.address)
    && (value.kind === "write_single_register"
      ? Number.isSafeInteger(value.value)
      : Array.isArray(value.values) && value.values.every(item => Number.isSafeInteger(item)));
}

function isWriteReviewStatus(value: string): value is ModbusTcpRuntimeWriteReviewStatusV1 {
  return value === "pending" || value === "executing" || value === "verified" || value === "failed" || value === "unknown" || value === "expired";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
