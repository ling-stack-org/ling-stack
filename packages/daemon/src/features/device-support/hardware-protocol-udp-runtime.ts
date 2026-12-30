import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type {
  BacnetIpReadPropertyV1,
  CoapRequestV1,
  DeveloperDeviceSessionV1,
  HardwareProtocolCaptureV1,
  HardwareProtocolDecodedFrameV1,
  HardwareProtocolUdpCaptureBindingV1,
  HardwareProtocolUdpReplayV1,
  HardwareProtocolUdpConnectionProfileV1,
} from "@ling-stack/contracts";
import {
  analyzeHardwareProtocolUdpCapture,
  bindHardwareProtocolUdpCapture,
  HardwareProtocolWorkbench,
  type HardwareProtocolUdpFrameEventV1,
  BacnetIpUdpTransport,
  CoapUdpTransport,
  HardwareProtocolUdpTransportError,
  HardwareProtocolUdpTargetCatalogError,
  HardwareProtocolCaptureStoreError,
  type BacnetIpUdpReadPropertyResultV1,
  type CoapUdpRequestResultV1,
  SqliteHardwareProtocolUdpTargetCatalog,
  type HardwareProtocolUdpTargetProtocolV1,
  SqliteHardwareProtocolCaptureStore,
} from "@ling-stack/core";

export interface HardwareProtocolUdpRuntimeTargetV1 {
  readonly targetId: string;
  readonly protocol: HardwareProtocolUdpTargetProtocolV1;
  readonly profile: HardwareProtocolUdpConnectionProfileV1;
}

export interface HardwareProtocolUdpSessionScopeV1 {
  readonly session: DeveloperDeviceSessionV1;
  authorize(target: HardwareProtocolUdpRuntimeTargetV1): void;
}

export interface HardwareProtocolUdpRuntimeReadPropertyResultV1 {
  readonly targetId: string;
  readonly protocol: "bacnet-ip";
  readonly capture: HardwareProtocolCaptureV1;
  readonly request: Omit<HardwareProtocolDecodedFrameV1, "sequence">;
  readonly response: Omit<HardwareProtocolDecodedFrameV1, "sequence">;
  readonly match: BacnetIpUdpReadPropertyResultV1["match"];
}

export interface HardwareProtocolUdpRuntimeRequestResultV1 {
  readonly targetId: string;
  readonly protocol: "coap";
  readonly capture: HardwareProtocolCaptureV1;
  readonly request: Omit<HardwareProtocolDecodedFrameV1, "sequence">;
  readonly response: Omit<HardwareProtocolDecodedFrameV1, "sequence">;
  readonly match: CoapUdpRequestResultV1["match"];
}

export interface HardwareProtocolUdpRuntimeTransportFactoryV1 {
  (
    protocol: "bacnet-ip",
    profile: HardwareProtocolUdpConnectionProfileV1,
    onFrame: (event: { readonly direction: "request" | "response"; readonly bytes: Uint8Array; readonly capturedAt: string }) => void,
  ): HardwareProtocolUdpRuntimeBacnetTransportV1;
  (
    protocol: "coap",
    profile: HardwareProtocolUdpConnectionProfileV1,
    onFrame: (event: { readonly direction: "request" | "response"; readonly bytes: Uint8Array; readonly capturedAt: string }) => void,
  ): HardwareProtocolUdpRuntimeCoapTransportV1;
}

export interface HardwareProtocolUdpRuntimeBacnetTransportV1 {
  connect(): Promise<void>;
  readProperty(input: BacnetIpReadPropertyV1): Promise<BacnetIpUdpReadPropertyResultV1>;
  close(): void;
}

export interface HardwareProtocolUdpRuntimeCoapTransportV1 {
  connect(): Promise<void>;
  request(input: CoapRequestV1): Promise<CoapUdpRequestResultV1>;
  close(): void;
}

export interface HardwareProtocolUdpRuntimeOptionsV1 {
  readonly now?: () => string;
  readonly targetCatalog?: SqliteHardwareProtocolUdpTargetCatalog;
  readonly captureStore?: SqliteHardwareProtocolCaptureStore;
  readonly transportFactory?: HardwareProtocolUdpRuntimeTransportFactoryV1;
}

export type HardwareProtocolUdpRuntimeErrorCodeV1 =
  | "invalid_target"
  | "target_not_found"
  | "target_revoked"
  | "target_revision_conflict"
  | "protocol_capability_denied"
  | "invalid_request"
  | "capture_not_found"
  | "invalid_capture"
  | "capture_id_conflict";

export class HardwareProtocolUdpRuntimeError extends Error {
  constructor(readonly code: HardwareProtocolUdpRuntimeErrorCodeV1, message: string) {
    super(message);
    this.name = "HardwareProtocolUdpRuntimeError";
  }
}

export class HardwareProtocolUdpRuntimeExecutionError extends Error {
  readonly code = "execution_unknown" as const;

  constructor(readonly captureId: string, readonly transportCode: string, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "HardwareProtocolUdpRuntimeExecutionError";
  }
}

interface CaptureJournal {
  readonly captureId: string;
  readonly targetId: string;
  readonly binding: HardwareProtocolUdpCaptureBindingV1;
  readonly createdAt: string;
  readonly frames: HardwareProtocolUdpFrameEventV1[];
  readonly scope?: HardwareProtocolUdpSessionScopeV1;
}

/** Daemon-owned BACnet/IP and CoAP UDP workbench with durable target bindings. */
export class HardwareProtocolUdpRuntime {
  readonly #workbench = new HardwareProtocolWorkbench();
  readonly #now: () => string;
  readonly #targetCatalog: SqliteHardwareProtocolUdpTargetCatalog;
  readonly #captureStore: SqliteHardwareProtocolCaptureStore;
  readonly #ownsCatalog: boolean;
  readonly #ownsCaptures: boolean;
  readonly #transportFactory: HardwareProtocolUdpRuntimeTransportFactoryV1;
  readonly #active = new Set<{ close(): void }>();

  constructor(options: HardwareProtocolUdpRuntimeOptionsV1 = {}) {
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#ownsCatalog = options.targetCatalog === undefined;
    this.#ownsCaptures = options.captureStore === undefined;
    this.#targetCatalog = options.targetCatalog ?? new SqliteHardwareProtocolUdpTargetCatalog();
    this.#captureStore = options.captureStore ?? new SqliteHardwareProtocolCaptureStore();
    this.#captureStore.database.exec(`
      CREATE TABLE IF NOT EXISTS developer_udp_capture_scopes (
        capture_id TEXT PRIMARY KEY REFERENCES hardware_protocol_capture_snapshots(capture_id) ON DELETE CASCADE,
        session_id TEXT NOT NULL, owner_id TEXT NOT NULL, workspace_id TEXT NOT NULL, authorization_revision TEXT NOT NULL
      )
    `);
    this.#transportFactory = options.transportFactory ?? createDefaultTransport;
  }

  registerTarget(target: HardwareProtocolUdpRuntimeTargetV1): HardwareProtocolUdpRuntimeTargetV1 {
    assertTarget(target);
    try {
      const { targetId, protocol, profile } = this.#targetCatalog.registerTarget(target, this.#now());
      return { targetId, protocol, profile };
    } catch (error) { throw mapCatalogError(error); }
  }

  listTargets(): readonly HardwareProtocolUdpRuntimeTargetV1[] {
    return this.#targetCatalog.listTargets().map(({ targetId, protocol, profile }) => ({ targetId, protocol, profile }));
  }

  replaceTarget(targetId: string, protocol: HardwareProtocolUdpTargetProtocolV1, profile: HardwareProtocolUdpConnectionProfileV1, expectedConnectionRevision: string): HardwareProtocolUdpRuntimeTargetV1 {
    assertTarget({ targetId, protocol, profile });
    if (profile.connectionRevision === expectedConnectionRevision && !isDeepStrictEqual(profile, this.#targetCatalog.getTarget(targetId)?.profile)) {
      throw new HardwareProtocolUdpRuntimeError("target_revision_conflict", "Replacing a UDP target requires a new connection revision");
    }
    try {
      const persisted = this.#targetCatalog.replaceTarget({ targetId, protocol, profile, expectedConnectionRevision }, this.#now());
      if (persisted.lifecycleStatus !== "active") throw new HardwareProtocolUdpRuntimeError("target_revoked", `UDP target is revoked: ${targetId}`);
      return { targetId, protocol, profile: persisted.profile };
    } catch (error) { throw mapCatalogError(error); }
  }

  revokeTarget(targetId: string, expectedConnectionRevision: string): void {
    try {
      this.#targetCatalog.revokeTarget(targetId, expectedConnectionRevision, this.#now());
    } catch (error) { throw mapCatalogError(error); }
  }

  async readProperty(targetId: string, input: BacnetIpReadPropertyV1, scope?: HardwareProtocolUdpSessionScopeV1): Promise<HardwareProtocolUdpRuntimeReadPropertyResultV1> {
    const target = this.resolveTarget(targetId, "bacnet-ip");
    assertBacnetRequest(input);
    const journal = this.createJournal(target, scope);
    const transport = this.#transportFactory("bacnet-ip", target.profile, event => journal.frames.push(event));
    this.#active.add(transport);
    let result: BacnetIpUdpReadPropertyResultV1;
    try {
      await transport.connect();
      this.recheckBinding(journal);
      result = await transport.readProperty(input);
    } catch (error) {
      this.recordFailure(journal, error);
    } finally { this.#active.delete(transport); transport.close(); }
    const capture = this.saveCapture(journal);
    return { targetId, protocol: "bacnet-ip", capture, request: result.request, response: result.response, match: result.match };
  }

  async request(targetId: string, input: CoapRequestV1, scope?: HardwareProtocolUdpSessionScopeV1): Promise<HardwareProtocolUdpRuntimeRequestResultV1> {
    if (scope && (input.method !== "get" || input.payload !== undefined)) {
      throw new HardwareProtocolUdpRuntimeError("protocol_capability_denied", "Developer sessions support only CoAP GET without a payload.");
    }
    const target = this.resolveTarget(targetId, "coap");
    assertCoapRequest(input);
    const journal = this.createJournal(target, scope);
    const transport = this.#transportFactory("coap", target.profile, event => journal.frames.push(event));
    this.#active.add(transport);
    let result: CoapUdpRequestResultV1;
    try {
      await transport.connect();
      this.recheckBinding(journal);
      result = await transport.request(input);
    } catch (error) {
      this.recordFailure(journal, error);
    } finally { this.#active.delete(transport); transport.close(); }
    const capture = this.saveCapture(journal);
    return { targetId, protocol: "coap", capture, request: result.request, response: result.response, match: result.match };
  }

  getCapture(captureId: string, scope?: HardwareProtocolUdpSessionScopeV1): HardwareProtocolCaptureV1 | undefined {
    if (scope) {
      const { sessionId, ownerId, workspaceId, target } = scope.session;
      const owned = this.#captureStore.database.prepare(`
        SELECT 1 FROM developer_udp_capture_scopes
        WHERE capture_id=? AND session_id=? AND owner_id=? AND workspace_id=? AND authorization_revision=?
      `).get(captureId, sessionId, ownerId, workspaceId, target.authorizationRevision);
      if (!owned) return undefined;
    }
    try {
      const capture = this.#captureStore.get(captureId);
      if (scope && capture) {
        if (capture.captureId !== captureId || capture.targetDeviceId !== scope.session.target.deviceId || !capture.udpBinding) return undefined;
        this.recheckBinding({ targetId: capture.targetDeviceId, binding: capture.udpBinding, scope });
      }
      return capture;
    } catch (error) {
      if (error instanceof HardwareProtocolCaptureStoreError && error.code === "invalid_capture") {
        throw new HardwareProtocolUdpRuntimeError("invalid_capture", error.message);
      }
      throw error;
    }
  }

  replayCapture(captureId: string, scope?: HardwareProtocolUdpSessionScopeV1): HardwareProtocolCaptureV1 & { readonly analysis: HardwareProtocolUdpReplayV1 } {
    const capture = this.getCapture(captureId, scope);
    if (!capture) throw new HardwareProtocolUdpRuntimeError("capture_not_found", `Hardware protocol capture is not available: ${captureId}`);
    return { ...capture, source: "replay", analysis: analyzeHardwareProtocolUdpCapture(capture) };
  }

  close(): void {
    for (const transport of this.#active) transport.close();
    this.#active.clear();
    if (this.#ownsCatalog && this.#targetCatalog.database.isOpen) this.#targetCatalog.close();
    if (this.#ownsCaptures && this.#captureStore.database.isOpen) this.#captureStore.close();
  }

  private resolveTarget(targetId: string, protocol: HardwareProtocolUdpTargetProtocolV1): HardwareProtocolUdpRuntimeTargetV1 {
    const target = this.#targetCatalog.getTarget(targetId);
    if (!target) throw new HardwareProtocolUdpRuntimeError("target_not_found", `UDP target is not registered: ${targetId}`);
    if (target.protocol !== protocol) throw new HardwareProtocolUdpRuntimeError("invalid_request", `Target ${targetId} is bound to ${target.protocol}`);
    if (target.lifecycleStatus === "revoked") throw new HardwareProtocolUdpRuntimeError("target_revoked", `UDP target is revoked: ${targetId}`);
    return { targetId, protocol, profile: target.profile };
  }

  private recheckBinding({ targetId, binding, scope }: Pick<CaptureJournal, "targetId" | "binding" | "scope">): void {
    const target = this.resolveTarget(targetId, binding.protocol);
    if (!isDeepStrictEqual(target.profile, binding.profile)) {
      throw new HardwareProtocolUdpRuntimeError("target_revision_conflict", "The UDP target changed since the capture began");
    }
    scope?.authorize(target);
  }

  private createJournal(target: HardwareProtocolUdpRuntimeTargetV1, scope?: HardwareProtocolUdpSessionScopeV1): CaptureJournal {
    scope?.authorize(target);
    return {
      captureId: `capture_${randomUUID()}`, targetId: target.targetId, createdAt: this.#now(),
      binding: bindHardwareProtocolUdpCapture(target.protocol, target.profile), frames: [], scope,
    };
  }

  private recordFailure(journal: CaptureJournal, error: unknown): never {
    const interrupted = !journal.frames.some(frame => frame.direction === "response");
    this.saveCapture(journal, interrupted ? { reason: "connection_interrupted" } : undefined);
    if (error instanceof HardwareProtocolUdpRuntimeError) throw error;
    const code = error instanceof HardwareProtocolUdpTransportError ? error.code : "execution_failed";
    throw new HardwareProtocolUdpRuntimeExecutionError(journal.captureId, code, error);
  }

  private saveCapture(journal: CaptureJournal, loss?: HardwareProtocolCaptureV1["loss"]): HardwareProtocolCaptureV1 {
    const capture = this.#workbench.capture({
      captureId: journal.captureId, transport: "udp", targetDeviceId: journal.targetId, createdAt: journal.createdAt,
      udpBinding: journal.binding, loss,
      frames: journal.frames.map(({ direction, bytes, capturedAt }) => ({
        direction: direction === "request" ? "tx" : "rx", bytes, capturedAt,
      })),
    });
    const session = journal.scope?.session;
    const db = this.#captureStore.database;
    if (session) db.exec("SAVEPOINT developer_udp_capture");
    try {
      this.#captureStore.save(capture);
      if (session) {
        db.prepare(`
          INSERT INTO developer_udp_capture_scopes (capture_id,session_id,owner_id,workspace_id,authorization_revision)
          VALUES (?,?,?,?,?)
        `).run(journal.captureId, session.sessionId, session.ownerId, session.workspaceId, session.target.authorizationRevision);
        db.exec("RELEASE developer_udp_capture");
      }
    } catch (error) {
      if (session) db.exec("ROLLBACK TO developer_udp_capture; RELEASE developer_udp_capture");
      if (error instanceof HardwareProtocolCaptureStoreError && error.code === "capture_id_conflict") throw new HardwareProtocolUdpRuntimeError("capture_id_conflict", error.message);
      throw error;
    }
    // Keep evidence for the operator, but never release bytes to a revoked session.
    if (session) this.recheckBinding(journal);
    return capture;
  }
}

function createDefaultTransport(
  protocol: "bacnet-ip",
  profile: HardwareProtocolUdpConnectionProfileV1,
  onFrame: (event: { readonly direction: "request" | "response"; readonly bytes: Uint8Array; readonly capturedAt: string }) => void,
): HardwareProtocolUdpRuntimeBacnetTransportV1;
function createDefaultTransport(
  protocol: "coap",
  profile: HardwareProtocolUdpConnectionProfileV1,
  onFrame: (event: { readonly direction: "request" | "response"; readonly bytes: Uint8Array; readonly capturedAt: string }) => void,
): HardwareProtocolUdpRuntimeCoapTransportV1;
function createDefaultTransport(
  protocol: "bacnet-ip" | "coap",
  profile: HardwareProtocolUdpConnectionProfileV1,
  onFrame: (event: { readonly direction: "request" | "response"; readonly bytes: Uint8Array; readonly capturedAt: string }) => void,
): HardwareProtocolUdpRuntimeBacnetTransportV1 | HardwareProtocolUdpRuntimeCoapTransportV1 {
  return protocol === "bacnet-ip"
    ? new BacnetIpUdpTransport({ profile, onFrame })
    : new CoapUdpTransport({ profile, onFrame });
}

function assertTarget(target: HardwareProtocolUdpRuntimeTargetV1): void {
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(target.targetId) || (target.protocol !== "bacnet-ip" && target.protocol !== "coap")) throw new HardwareProtocolUdpRuntimeError("invalid_target", "UDP target is invalid");
}

function assertBacnetRequest(input: BacnetIpReadPropertyV1): void {
  if (!Number.isSafeInteger(input.invokeId) || input.invokeId < 0 || input.invokeId > 255 || !Number.isSafeInteger(input.objectType) || input.objectType < 0 || input.objectType > 1023 || !Number.isSafeInteger(input.objectInstance) || input.objectInstance < 0 || input.objectInstance > 0x3fffff || !Number.isSafeInteger(input.propertyId) || input.propertyId < 0 || input.propertyId > 0xffffffff) throw new HardwareProtocolUdpRuntimeError("invalid_request", "BACnet/IP ReadProperty request is invalid");
}

function assertCoapRequest(input: CoapRequestV1): void {
  if (!Number.isSafeInteger(input.messageId) || input.messageId < 0 || input.messageId > 65_535 || input.token.length > 8
    || (input.path !== "" && !/^\/[^\u0000-\u001f\u007f]*$/u.test(input.path)) || input.query?.includes("\u0000")) {
    throw new HardwareProtocolUdpRuntimeError("invalid_request", "CoAP request is invalid");
  }
}

function mapCatalogError(error: unknown): HardwareProtocolUdpRuntimeError {
  if (error instanceof HardwareProtocolUdpRuntimeError) return error;
  if (error instanceof HardwareProtocolUdpTargetCatalogError) {
    const code = error.code === "target_not_found" ? "target_not_found" : error.code === "already_revoked" ? "target_revoked" : error.code === "revision_conflict" ? "target_revision_conflict" : "invalid_target";
    return new HardwareProtocolUdpRuntimeError(code, error.message);
  }
  throw error;
}
