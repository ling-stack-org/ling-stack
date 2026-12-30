import { mobileDeviceDigest } from "./mobile-device-digest.ts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type {
  DeviceActionRequestV1,
  DeviceActionResultV1,
  DeviceEventSnapshotV1,
  DeviceVerificationResultV1,
  PcMobileCollaborationMessageV1,
  PcMobileCollaborationV1,
} from "@ling-stack/contracts";
import {
  isDeviceActionRequestV1,
  isDeviceActionResultV1,
  isDeviceVerificationResultV1,
  isMobileDeviceExecutionRecordV1,
  isMobileTransportBindingV1,
  type MobileConnectionStateV1,
  type MobileDeviceExecutionRecordV1,
  type MobileDeviceJournalEventV1,
  type MobileTransportBindingV1,
} from "@ling-stack/contracts";
import { getMobileDeviceAppLifecycle, type MobileDeviceAppLifecycle } from "./mobile-device-app-state.ts";
import type {
  MobileDeviceTransportBridge,
  MobileDeviceTransportBridgeFactory,
} from "./mobile-device-transport-bridge";
import {
  mobileDeviceEventStreamId, mobileDeviceJournalHead, mobileDeviceJournalView,
  type MobileDeviceEventSink, type MobileDeviceEventSubscription,
} from "./mobile-device-event-projection.ts";
import { mobileDeviceJournalCommitted, observeMobileJournalCommits, subscribeMobileDeviceJournal } from "./mobile-device-event-subscription.ts";
import { projectMobileExecutionReceiptMessageV1 } from "./mobile-device-collaboration.ts";

export type {
  MobileDeviceTransportBridge,
  MobileDeviceTransportBridgeFactory,
} from "./mobile-device-transport-bridge";
export type { MobileDeviceEventSink } from "./mobile-device-event-projection";

export interface MobileDeviceCollaborationSink {
  getCollaboration(record: MobileDeviceExecutionRecordV1): PcMobileCollaborationV1 | undefined;
  append(message: PcMobileCollaborationMessageV1): Promise<void>;
  nextSequence?(record: MobileDeviceExecutionRecordV1): number;
  createMessageId?(record: MobileDeviceExecutionRecordV1, journalRevision: number): string;
}

export interface MobileDeviceExecutionStorage {
  read(taskId: string): Promise<MobileDeviceExecutionRecordV1 | undefined>;
  write(record: MobileDeviceExecutionRecordV1): Promise<void>;
  list(ownerId?: string): Promise<readonly MobileDeviceExecutionRecordV1[]>;
}

export interface MobileDeviceTaskInput {
  readonly taskId: string;
  readonly targetDeviceId: string;
  readonly binding: MobileTransportBindingV1;
}

export interface MobileDeviceDispatchInput {
  readonly attemptId: string;
  readonly action: DeviceActionRequestV1;
  readonly requiresApproval: boolean;
  readonly approved: boolean;
}

export class MobileDeviceExecutionError extends Error {
  readonly code: "invalid_request" | "permission_denied" | "connection_failed" | "device_offline" | "target_changed" | "unknown_outcome" | "invalid_state" | "event_publish_failed";

  constructor(
    code: "invalid_request" | "permission_denied" | "connection_failed" | "device_offline" | "target_changed" | "unknown_outcome" | "invalid_state" | "event_publish_failed",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.code = code;
    this.name = "MobileDeviceExecutionError";
  }
}

export class InMemoryMobileDeviceExecutionStorage implements MobileDeviceExecutionStorage {
  readonly #records = new Map<string, MobileDeviceExecutionRecordV1>();

  async read(taskId: string): Promise<MobileDeviceExecutionRecordV1 | undefined> {
    const record = this.#records.get(taskId);
    return record ? cloneRecord(record) : undefined;
  }

  async write(record: MobileDeviceExecutionRecordV1): Promise<void> {
    this.#records.set(record.taskId, cloneRecord(record));
  }

  async list(ownerId?: string): Promise<readonly MobileDeviceExecutionRecordV1[]> {
    return [...this.#records.values()].filter(record => ownerId === undefined || record.ownerId === ownerId).map(cloneRecord);
  }
}

// AsyncStorage has no compare-and-set operation. All phone facades share the same JS writer.
const pendingWrites = new Map<string, Promise<void>>();
const journalBackends = new WeakMap<MobileDeviceExecutionStorage, object>();

/** Facades created independently for the same AsyncStorage share commit notifications. */
export function observeMobileTask(storage: MobileDeviceExecutionStorage, taskId: string, onCommit: (record: MobileDeviceExecutionRecordV1) => void) {
  return observeMobileJournalCommits(journalBackends.get(storage) ?? storage, taskId, onCommit);
}

const MOBILE_DEVICE_TASK_KEY_PREFIX = "ling.mobile.device-task.v1.";

export class AsyncStorageMobileDeviceExecutionStorage implements MobileDeviceExecutionStorage {
  private readonly storage: Pick<typeof AsyncStorage, "getItem" | "setItem" | "getAllKeys" | "multiGet">;

  constructor(storage: Pick<typeof AsyncStorage, "getItem" | "setItem" | "getAllKeys" | "multiGet"> = AsyncStorage) {
    this.storage = storage;
    journalBackends.set(this, storage);
  }

  async read(taskId: string): Promise<MobileDeviceExecutionRecordV1 | undefined> {
    const raw = await this.storage.getItem(taskKey(taskId));
    return raw === null ? undefined : parseRecord(raw);
  }

  async write(record: MobileDeviceExecutionRecordV1): Promise<void> {
    if (!isMobileDeviceExecutionRecordV1(record)) throw new MobileDeviceExecutionError("invalid_request", "mobile execution record is invalid");
    await this.storage.setItem(taskKey(record.taskId), JSON.stringify(record));
  }

  async list(ownerId?: string): Promise<readonly MobileDeviceExecutionRecordV1[]> {
    const keys = (await this.storage.getAllKeys()).filter(key => key.startsWith(MOBILE_DEVICE_TASK_KEY_PREFIX));
    return (await this.storage.multiGet(keys)).flatMap(([, raw]) => raw === null ? [] : [parseRecord(raw)])
      .filter(record => ownerId === undefined || record.ownerId === ownerId);
  }
}

interface MobileConnectionLease {
  readonly bridge: MobileDeviceTransportBridge;
  opening?: Promise<MobileConnectionStateV1>;
  closing?: Promise<void>;
}

/** Phone-owned task state machine. Native modules implement only this typed bridge. */
export class MobileDeviceExecutionFacade {
  readonly ownerId: string;
  readonly storage: MobileDeviceExecutionStorage;
  readonly bridge?: MobileDeviceTransportBridge;
  readonly bridgeFactory?: MobileDeviceTransportBridgeFactory;
  readonly eventSink?: MobileDeviceEventSink;
  readonly collaborationSink?: MobileDeviceCollaborationSink;
  readonly eventStreamId: (record: MobileDeviceExecutionRecordV1) => string;
  readonly eventGeneration: (record: MobileDeviceExecutionRecordV1) => number;
  readonly now: () => string;
  readonly #lifecycle?: MobileDeviceAppLifecycle;
  readonly #bridges = new Map<string, MobileConnectionLease>();
  readonly #publishedJournalSequences = new Map<string, number>();
  readonly #publishedCollaborationRevisions = new Map<string, number>();

  constructor(options: {
    readonly ownerId: string;
    readonly storage?: MobileDeviceExecutionStorage;
    readonly lifecycle?: MobileDeviceAppLifecycle;
    readonly bridge?: MobileDeviceTransportBridge;
    readonly bridgeFactory?: MobileDeviceTransportBridgeFactory;
    readonly eventSink?: MobileDeviceEventSink;
    readonly collaborationSink?: MobileDeviceCollaborationSink;
    readonly eventStreamId?: (record: MobileDeviceExecutionRecordV1) => string;
    readonly eventGeneration?: (record: MobileDeviceExecutionRecordV1) => number;
    readonly now?: () => string;
  }) {
    if (!options.ownerId) throw new MobileDeviceExecutionError("invalid_request", "mobile owner id is required");
    if (options.bridge && options.bridgeFactory) throw new MobileDeviceExecutionError("invalid_request", "configure one mobile transport bridge source");
    this.ownerId = options.ownerId;
    this.#lifecycle = options.lifecycle ?? (!options.storage || options.storage instanceof AsyncStorageMobileDeviceExecutionStorage
      ? getMobileDeviceAppLifecycle() : undefined);
    this.storage = options.storage ?? new AsyncStorageMobileDeviceExecutionStorage();
    this.bridge = options.bridge;
    this.bridgeFactory = options.bridgeFactory;
    this.eventSink = options.eventSink;
    this.collaborationSink = options.collaborationSink;
    this.eventStreamId = options.eventStreamId ?? mobileDeviceEventStreamId;
    this.eventGeneration = options.eventGeneration ?? (record => record.eventGeneration ?? 1);
    this.now = options.now ?? (() => new Date().toISOString());
  }

  async createTask(input: MobileDeviceTaskInput): Promise<MobileDeviceExecutionRecordV1> {
    if (!input.taskId || !input.targetDeviceId || !isMobileTransportBindingV1(input.binding)) throw new MobileDeviceExecutionError("invalid_request", "mobile task and transport binding are required");
    if (input.binding.targetAuthorizationRevision !== undefined) throw new MobileDeviceExecutionError("invalid_request", "only local target authorization can issue a revision");
    if (await this.storage.read(input.taskId)) throw new MobileDeviceExecutionError("invalid_request", "mobile task already exists");
    const now = this.now();
    return this.save(append({
      schemaVersion: "1.0", taskId: input.taskId, ownerId: this.ownerId, targetDeviceId: input.targetDeviceId,
      taskStatus: "created", binding: input.binding, connection: connection("disconnected", input.binding.connectionRevision, now),
      osPermission: input.binding.requiresOsPermission ? "required" : "granted",
      targetAuthorization: input.binding.requiresTargetAuthorization ? "required" : "granted",
      foreground: "active", eventGeneration: 1, journal: [], updatedAt: now,
    }, "task_created", now));
  }

  async restore(taskId: string): Promise<MobileDeviceExecutionRecordV1> {
    const record = await this.require(taskId);
    if (!isMobileDeviceExecutionRecordV1(record)) throw new MobileDeviceExecutionError("invalid_request", "stored mobile task journal is invalid");
    return record;
  }

  /** Local history does not open a transport or confer permission to share with a peer. */
  async eventSnapshot(taskId: string): Promise<DeviceEventSnapshotV1> {
    const record = await this.requireForeground(taskId);
    assertAuthorized(record);
    return mobileDeviceJournalView(this, record).snapshot();
  }

  subscribeEvents(taskId: string, subscription: MobileDeviceEventSubscription): Promise<void> {
    return subscribeMobileDeviceJournal(journalBackends.get(this.storage) ?? this.storage, this, taskId, async () => {
      const record = await this.requireForeground(taskId);
      assertAuthorized(record);
      return record;
    }, subscription, () => this.assertForeground());
  }

  /** Replays persisted journal rows into the optional idempotent D17 sink. */
  async flushEvents(taskId: string): Promise<number> {
    const record = await this.require(taskId);
    const count = await this.publishEvents(record);
    await this.publishCollaborationReceipt(record);
    return count;
  }

  async grantOsPermission(taskId: string): Promise<MobileDeviceExecutionRecordV1> {
    const record = await this.requireForeground(taskId);
    return this.save(append({ ...record, osPermission: "granted" }, "permission_changed", this.now(), "OS permission granted"));
  }

  async denyOsPermission(taskId: string): Promise<MobileDeviceExecutionRecordV1> {
    return this.interrupt(taskId, "permission_changed", "OS permission denied");
  }

  async authorizeTarget(taskId: string): Promise<MobileDeviceExecutionRecordV1> {
    const record = await this.requireForeground(taskId);
    const targetAuthorizationRevision = authorizationRevision(record.journal.length + 1);
    return this.save(append({
      ...record,
      targetAuthorization: "granted",
      binding: { ...record.binding, targetAuthorizationRevision },
    }, "target_authorization_changed", this.now(), "target authorization granted"));
  }

  async denyTargetAuthorization(taskId: string): Promise<MobileDeviceExecutionRecordV1> {
    return this.interrupt(taskId, "target_authorization_changed", "target authorization denied");
  }

  async connect(taskId: string): Promise<MobileDeviceExecutionRecordV1> {
    const record = await this.requireForeground(taskId);
    assertAuthorized(record);
    if (this.#bridges.has(taskId) || (this.bridge && this.#bridges.size !== 0)
      || (this.#lifecycle && !this.#lifecycle.hold(taskId, this))) {
      throw new MobileDeviceExecutionError("invalid_state", "mobile connection is already in use");
    }
    let connecting = record;
    let lease: MobileConnectionLease | undefined;
    try {
      const bridge = this.bridge ?? this.createBridge(record.binding);
      lease = { bridge };
      this.#bridges.set(taskId, lease);
      connecting = await this.save(append({ ...record, connection: connection("connecting", record.binding.connectionRevision, this.now()) }, "connection_changed", this.now(), "connection attempt started"));
      const current = await this.requireForeground(taskId);
      if (current.journal.length !== connecting.journal.length || this.#bridges.get(taskId) !== lease) {
        throw new MobileDeviceExecutionError("invalid_state", "mobile connection changed during setup");
      }
      this.assertForeground();
      lease.opening = bridge.connect(connecting.binding);
      const connected = await lease.opening;
      this.assertForeground();
      if (connected.state !== "connected" || connected.connectionRevision !== connecting.binding.connectionRevision) {
        throw new MobileDeviceExecutionError("connection_failed", "mobile bridge did not establish the bound connection");
      }
      return await this.save(append({ ...connecting, connection: connected }, "connection_changed", this.now(), "connection established"));
    } catch (error) {
      const current = await this.require(taskId);
      if (this.#bridges.get(taskId) === lease) {
        if ((current.journal.length === connecting.journal.length && current.connection.state === "connecting")
          || (error instanceof MobileDeviceExecutionError && error.code === "event_publish_failed"
            && (current.connection.state === "connecting" || current.connection.state === "connected"))) {
          if (this.#lifecycle && !this.#lifecycle.active) await this.suspend(taskId);
          else await this.interrupt(taskId, "connection_changed", "connection failed", current.journal.length);
        } else {
          await this.releaseTransport(record);
        }
      }
      if (error instanceof MobileDeviceExecutionError) throw error;
      throw new MobileDeviceExecutionError("connection_failed", error instanceof Error ? error.message : String(error), { cause: error });
    }
  }

  async approveAction(taskId: string, action: DeviceActionRequestV1, expiresAt: string): Promise<MobileDeviceExecutionRecordV1> {
    if (!isDeviceActionRequestV1(action)) throw new MobileDeviceExecutionError("invalid_request", "mobile action is invalid");
    const request = actionIdentity(action);
    const target = action.targetDeviceId;
    if (action.taskId !== taskId) throw new MobileDeviceExecutionError("target_changed", "approval belongs to another task");
    const record = await this.requireForeground(taskId);
    assertAuthorized(record);
    const now = this.now();
    if (record.connection.state !== "connected" || target !== record.targetDeviceId) {
      throw new MobileDeviceExecutionError("target_changed", "approval requires the selected connected target");
    }
    if (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.parse(now)) {
      throw new MobileDeviceExecutionError("invalid_request", "mobile approval must specify a future expiry");
    }
    return this.save(append(record, "action_approved", now, "local action approved", undefined, undefined, request, expiresAt));
  }

  async dispatch(taskId: string, input: MobileDeviceDispatchInput): Promise<MobileDeviceExecutionRecordV1> {
    if (!isDeviceActionRequestV1(input.action)) throw new MobileDeviceExecutionError("invalid_request", "mobile action is invalid");
    const action: DeviceActionRequestV1 = JSON.parse(JSON.stringify(input.action));
    const { requiresApproval, approved, attemptId } = input;
    const record = await this.requireForeground(taskId);
    assertAuthorized(record);
    if (record.connection.state !== "connected") throw new MobileDeviceExecutionError("device_offline", "mobile task is not connected to its target");
    if (action.taskId !== taskId || action.targetDeviceId !== record.targetDeviceId || !attemptId || !action.actionId) throw new MobileDeviceExecutionError("target_changed", "mobile action is not bound to the current task target");
    const request = actionIdentity(action);
    const prior = record.journal.find(event => event.kind === "dispatch_intent" && (
      event.attemptId === attemptId || event.request?.idempotencyKey === request.idempotencyKey
      || event.request?.actionId === request.actionId
    ));
    if (prior) {
      if (prior.request?.digest === request.digest && prior.attemptId === attemptId && record.currentAttempt?.attemptId === attemptId) return record;
      throw new MobileDeviceExecutionError("invalid_state", "mobile action identity has already been used");
    }
    if (record.currentAttempt?.actionId === action.actionId) {
      throw new MobileDeviceExecutionError("invalid_state", "mobile action has already been dispatched");
    }
    if (record.currentAttempt && !["succeeded", "failed", "cancelled"].includes(record.taskStatus)) throw new MobileDeviceExecutionError("invalid_state", "mobile task already has an active attempt");
    const needsApproval = requiresApproval || action.capabilityId === "modbus.write_single_register"
      || action.capabilityId === "modbus.write_multiple_registers" || action.capabilityId === "ble.gatt.write"
      || record.binding.protocol === "mqtt"
      || record.binding.protocol === "bacnet_ip" || record.binding.protocol === "coap";
    const confirmation = record.journal.at(-1);
    const approvalExpiry = needsApproval && confirmation?.approvalExpiresAt ? Date.parse(confirmation.approvalExpiresAt) : undefined;
    if (needsApproval && (!approved || confirmation?.kind !== "action_approved" || confirmation.request?.digest !== request.digest
      || confirmation.connectionState.connectionRevision !== record.binding.connectionRevision || approvalExpiry === undefined
      || approvalExpiry <= Date.parse(this.now()))) {
      throw new MobileDeviceExecutionError("permission_denied", "mobile action requires a current confirmation of this request");
    }
    const bridge = this.resolveBridge(record);
    const attempt = {
      attemptId, taskId, actionId: action.actionId, ownerKind: "mobile" as const,
      ownerId: this.ownerId, targetDeviceId: record.targetDeviceId, dispatchIntentAt: this.now(), status: "dispatched" as const,
    };
    const { lastReceipt: _receipt, lastVerification: _verification, ...previous } = record;
    const dispatched = await this.save(append({
      ...previous, taskStatus: "executing", currentAttempt: attempt,
    }, "dispatch_intent", this.now(), "dispatch intent recorded", attemptId, undefined, request));
    const latest = await this.requireForeground(taskId);
    if (latest.journal.length !== dispatched.journal.length) throw new MobileDeviceExecutionError("invalid_state", "mobile state changed before dispatch");
    this.assertForeground();
    if (approvalExpiry !== undefined && approvalExpiry <= Date.parse(this.now())) {
      const now = this.now();
      const rejected: DeviceActionResultV1 = { actionId: action.actionId, status: "rejected", errorCode: "permission_denied",
        startedAt: attempt.dispatchIntentAt, finishedAt: now, observationIds: [] };
      await this.save(append(this.applyReceipt(dispatched, attempt, rejected), "action_receipt", now, "approval expired before execution", attemptId));
      throw new MobileDeviceExecutionError("permission_denied", "mobile action approval expired before execution");
    }
    let receipt: DeviceActionResultV1;
    try {
      receipt = await bridge.execute(action, dispatched.binding);
      if (!isDeviceActionResultV1(receipt) || receipt.actionId !== action.actionId) {
        throw new MobileDeviceExecutionError("target_changed", "mobile adapter receipt belongs to another action");
      }
    } catch (error) {
      const current = await this.require(taskId);
      if (current.journal.length === dispatched.journal.length) {
        await this.save(append({ ...dispatched, taskStatus: "unknown", currentAttempt: { ...attempt, status: "unknown" } }, "action_receipt", this.now(), "action outcome is unknown", attemptId));
      }
      throw new MobileDeviceExecutionError("unknown_outcome", error instanceof Error ? error.message : String(error), { cause: error });
    }
    return this.save(append(this.applyReceipt(dispatched, attempt, receipt), "action_receipt", this.now(), "action receipt recorded", attemptId, receipt.observationIds));
  }

  /** Records a late receipt from a native long-running operation or recovery probe. */
  async recordReceipt(taskId: string, receipt: DeviceActionResultV1): Promise<MobileDeviceExecutionRecordV1> {
    const record = await this.require(taskId);
    const attempt = record.currentAttempt;
    if (!isDeviceActionResultV1(receipt) || !attempt || receipt.actionId !== attempt.actionId) {
      throw new MobileDeviceExecutionError("target_changed", "action receipt belongs to another mobile attempt");
    }
    if (record.lastReceipt && mobileDeviceDigest(receipt) === mobileDeviceDigest(record.lastReceipt)) return record;
    if (record.taskStatus !== "executing" || attempt.status !== "dispatched") {
      throw new MobileDeviceExecutionError("invalid_state", "the mobile attempt no longer accepts receipts");
    }
    return this.save(append(this.applyReceipt(record, attempt, receipt), "action_receipt", this.now(), "action receipt recorded", attempt.attemptId, receipt.observationIds));
  }

  async verify(taskId: string, request: DeviceActionRequestV1): Promise<MobileDeviceExecutionRecordV1> {
    if (!isDeviceActionRequestV1(request)) throw new MobileDeviceExecutionError("invalid_request", "mobile verification request is invalid");
    const action: DeviceActionRequestV1 = JSON.parse(JSON.stringify(request));
    const record = await this.requireForeground(taskId);
    assertAuthorized(record);
    if (action.taskId !== taskId || action.targetDeviceId !== record.targetDeviceId) {
      throw new MobileDeviceExecutionError("target_changed", "verification does not match the task target");
    }
    const selected = record.journal.find(event => event.kind === "dispatch_intent" && event.attemptId === record.currentAttempt?.attemptId);
    if (selected?.request && selected.request.digest !== mobileDeviceDigest(action)) {
      throw new MobileDeviceExecutionError("target_changed", "verification does not match the dispatched request");
    }
    const receipt = record.lastReceipt;
    if (!receipt || receipt.actionId !== action.actionId || record.connection.state !== "connected") throw new MobileDeviceExecutionError("invalid_state", "mobile action cannot be verified in the current state");
    if (receipt.status !== "completed") throw new MobileDeviceExecutionError("invalid_state", "mobile action verification requires a completed receipt");
    if (record.lastVerification && (record.taskStatus === "succeeded" || record.taskStatus === "failed")) return record;
    if (record.taskStatus !== "verifying" || !record.currentAttempt) throw new MobileDeviceExecutionError("invalid_state", "mobile attempt requires reconciliation");
    const bridge = this.resolveBridge(record);
    this.assertForeground();
    let verification: DeviceVerificationResultV1;
    try {
      verification = await bridge.verify(action, receipt, record.binding);
    } catch (error) {
      throw new MobileDeviceExecutionError("unknown_outcome", error instanceof Error ? error.message : String(error), { cause: error });
    }
    if (!isDeviceVerificationResultV1(verification) || verification.actionId !== action.actionId) {
      throw new MobileDeviceExecutionError("target_changed", "mobile verification belongs to another action");
    }
    if (Date.parse(verification.checkedAt) < Date.parse(receipt.finishedAt ?? receipt.startedAt)) {
      throw new MobileDeviceExecutionError("invalid_state", "mobile verification predates the action receipt");
    }
    const taskStatus = verification.status === "verified" ? "succeeded" : verification.status === "failed" ? "failed" : "unknown";
    return this.save(append({
      ...record, taskStatus, lastVerification: verification,
      currentAttempt: { ...record.currentAttempt, verification, status: taskStatus === "succeeded" ? "completed" : taskStatus === "failed" ? "failed" : "unknown" },
    }, "verification", this.now(), "verification recorded", record.currentAttempt?.attemptId, verification.observationIds));
  }

  async suspend(taskId: string): Promise<MobileDeviceExecutionRecordV1> {
    return this.interrupt(taskId, "app_suspended", "mobile app suspended");
  }

  async disconnect(taskId: string, reason = "connection closed"): Promise<MobileDeviceExecutionRecordV1> {
    return this.interrupt(taskId, "connection_changed", reason);
  }

  async resume(taskId: string): Promise<MobileDeviceExecutionRecordV1> {
    return this.lifecycleUpdate(taskId, async record => {
      if (record.foreground === "active") return record;
      const osPermission = record.binding.requiresOsPermission
        ? await this.#lifecycle?.checkOsPermission(record.binding) ?? (record.osPermission === "denied" ? "denied" : "required")
        : "granted";
      const targetAuthorization = record.binding.requiresTargetAuthorization && record.targetAuthorization === "granted"
        ? "required" : record.targetAuthorization;
      const now = this.now();
      const state = osPermission !== "granted" ? "permission_required" : targetAuthorization !== "granted" ? "authorization_required" : "disconnected";
      return append({ ...record, foreground: "active", osPermission, targetAuthorization,
        connection: connection(state, record.binding.connectionRevision, now) }, "app_resumed", now, "mobile app resumed");
    });
  }

  private async interrupt(
    taskId: string,
    kind: "app_suspended" | "connection_changed" | "target_authorization_changed" | "permission_changed",
    reason: string,
    expectedSequence?: number,
  ): Promise<MobileDeviceExecutionRecordV1> {
    const close = async () => {
      const owner = this.#lifecycle?.holder(taskId) ?? this;
      await owner.releaseTransport(await this.require(taskId));
    };
    let saved: MobileDeviceExecutionRecordV1;
    try {
      saved = await this.lifecycleUpdate(taskId, record => {
        if (expectedSequence !== undefined && record.journal.length !== expectedSequence) return record;
        const interrupted = record.taskStatus === "executing" || record.taskStatus === "verifying";
        const now = this.now();
        const update = {
          ...record,
          ...(interrupted && { taskStatus: "unknown" as const }),
          ...(interrupted && record.currentAttempt && { currentAttempt: { ...record.currentAttempt, status: "unknown" as const } }),
        };
        const revision = record.binding.connectionRevision;
        switch (kind) {
          case "app_suspended":
            if (!interrupted && record.foreground === "suspended" && record.connection.state === "offline") return record;
            return append({ ...update, foreground: "suspended", connection: connection("offline", revision, now, "device_offline") }, kind, now, reason, record.currentAttempt?.attemptId);
          case "permission_changed":
            return append({ ...update, osPermission: "denied", connection: connection("permission_required", revision, now, "permission_denied") }, kind, now, reason);
          case "target_authorization_changed":
            return append({
              ...update,
              targetAuthorization: "denied",
              binding: { ...record.binding, targetAuthorizationRevision: authorizationRevision(record.journal.length + 1) },
              connection: connection("authorization_required", revision, now, "authentication_required"),
            }, kind, now, reason);
          case "connection_changed":
            return append({ ...update, connection: connection("disconnected", revision, now, "connection_failed") }, kind, now, reason, record.currentAttempt?.attemptId);
        }
      });
    } catch (error) {
      await close();
      throw error;
    }
    await close();
    return saved;
  }

  private async lifecycleUpdate(taskId: string, update: (record: MobileDeviceExecutionRecordV1) =>
    MobileDeviceExecutionRecordV1 | Promise<MobileDeviceExecutionRecordV1>): Promise<MobileDeviceExecutionRecordV1> {
    for (;;) {
      const record = await this.require(taskId);
      const changed = await update(record);
      if (changed === record) return record;
      try { return await this.save(changed); }
      catch (error) {
        if (!(error instanceof MobileDeviceExecutionError && error.code === "invalid_state")
          || (await this.require(taskId)).journal.length === record.journal.length) throw error;
      }
    }
  }

  async reconcileUnknown(taskId: string, verification: DeviceVerificationResultV1): Promise<MobileDeviceExecutionRecordV1> {
    const record = await this.require(taskId);
    if (!isDeviceVerificationResultV1(verification) || record.taskStatus !== "unknown" || !record.currentAttempt || record.currentAttempt.actionId !== verification.actionId) throw new MobileDeviceExecutionError("invalid_state", "mobile task has no matching unknown attempt");
    if (Date.parse(verification.checkedAt) < Date.parse(record.currentAttempt.dispatchIntentAt)
      || (record.lastVerification && Date.parse(verification.checkedAt) < Date.parse(record.lastVerification.checkedAt))) {
      throw new MobileDeviceExecutionError("invalid_state", "mobile reconciliation predates the attempt evidence");
    }
    const taskStatus = verification.status === "verified" ? "succeeded" : verification.status === "failed" ? "failed" : "unknown";
    return this.save(append({
      ...record, taskStatus, lastVerification: verification,
      currentAttempt: { ...record.currentAttempt, verification, status: taskStatus === "unknown" ? "unknown" : taskStatus === "succeeded" ? "completed" : "failed" },
    }, "reconciliation", this.now(), "unknown attempt reconciled", record.currentAttempt.attemptId, verification.observationIds));
  }

  private async require(taskId: string): Promise<MobileDeviceExecutionRecordV1> {
    const record = await this.storage.read(taskId);
    if (!record) throw new MobileDeviceExecutionError("invalid_request", `unknown mobile task: ${taskId}`);
    if (record.ownerId !== this.ownerId || record.taskId !== taskId) throw new MobileDeviceExecutionError("permission_denied", "mobile task belongs to another owner or task");
    return record;
  }

  private assertForeground(): void {
    if (this.#lifecycle && !this.#lifecycle.active) {
      throw new MobileDeviceExecutionError("permission_denied", "mobile application is not active");
    }
  }

  private async requireForeground(taskId: string): Promise<MobileDeviceExecutionRecordV1> {
    this.assertForeground();
    const record = await this.require(taskId);
    this.assertForeground();
    if (record.foreground !== "active") throw new MobileDeviceExecutionError("permission_denied", "mobile task requires foreground authorization");
    return record;
  }

  private resolveBridge(record: MobileDeviceExecutionRecordV1): MobileDeviceTransportBridge {
    const lease = this.#bridges.get(record.taskId);
    if (lease && !lease.closing) return lease.bridge;
    throw new MobileDeviceExecutionError("device_offline", "the task has no live native connection");
  }

  private createBridge(binding: MobileTransportBindingV1): MobileDeviceTransportBridge {
    if (!this.bridgeFactory?.supports(binding)) throw new MobileDeviceExecutionError("connection_failed", `mobile transport is unsupported: ${binding.protocol}`);
    return this.bridgeFactory.create(binding);
  }

  private async releaseTransport(record: MobileDeviceExecutionRecordV1): Promise<void> {
    const lease = this.#bridges.get(record.taskId);
    if (!lease) { this.#lifecycle?.release(record.taskId, this); return; }
    if (lease.closing) return lease.closing;
    const close = async () => {
      if (lease.opening) {
        await lease.opening.then(() => undefined, () => undefined);
        await lease.bridge.disconnect?.(record.binding);
      }
      this.#bridges.delete(record.taskId);
      this.#lifecycle?.release(record.taskId, this);
    };
    lease.closing = close();
    try { await lease.closing; }
    finally { lease.closing = undefined; }
  }

  private applyReceipt(
    record: MobileDeviceExecutionRecordV1,
    attempt: NonNullable<MobileDeviceExecutionRecordV1["currentAttempt"]>,
    receipt: DeviceActionResultV1,
  ): MobileDeviceExecutionRecordV1 {
    const taskStatus = receipt.status === "completed"
      ? "verifying"
      : receipt.status === "accepted"
        ? "executing"
        : receipt.status === "rejected"
          ? "failed"
          : "unknown";
    const attemptStatus = receipt.status === "completed"
      ? "completed"
      : receipt.status === "accepted"
        ? "dispatched"
        : receipt.status === "rejected"
          ? "failed"
          : "unknown";
    return {
      ...record,
      taskStatus,
      currentAttempt: { ...attempt, status: attemptStatus, receipt },
      lastReceipt: receipt,
    };
  }

  private async save(record: MobileDeviceExecutionRecordV1): Promise<MobileDeviceExecutionRecordV1> {
    if (!isMobileDeviceExecutionRecordV1(record)) throw new MobileDeviceExecutionError("invalid_request", "mobile execution record is invalid");
    const commit = (pendingWrites.get(record.taskId) ?? Promise.resolve()).then(async () => {
      const current = await this.storage.read(record.taskId);
      if ((current?.journal.length ?? 0) !== record.journal.length - 1 || (current && current.ownerId !== this.ownerId)) {
        throw new MobileDeviceExecutionError("invalid_state", "mobile journal advanced before this update");
      }
      await this.storage.write(record);
      mobileDeviceJournalCommitted(journalBackends.get(this.storage) ?? this.storage, record);
    });
    const released = commit.then(() => undefined, () => undefined);
    pendingWrites.set(record.taskId, released);
    try {
      await commit;
    } finally {
      if (pendingWrites.get(record.taskId) === released) pendingWrites.delete(record.taskId);
    }
    await this.publishEvents(record);
    await this.publishCollaborationReceipt(record);
    return record;
  }

  private async publishEvents(record: MobileDeviceExecutionRecordV1): Promise<number> {
    if (!this.eventSink) return 0;
    try {
      const view = mobileDeviceJournalView(this, record);
      const streamKey = JSON.stringify([record.ownerId, record.taskId, view.streamId, view.generation]);
      const publishedThrough = this.#publishedJournalSequences.get(streamKey) ?? 0;
      let published = 0;
      for (let sequence = publishedThrough + 1; sequence <= view.lastSequence; sequence++) {
        const status = await this.eventSink.append(view.eventAt(sequence));
        if (status !== "appended" && status !== "duplicate") throw new Error("mobile event sink did not acknowledge the event");
        this.#publishedJournalSequences.set(streamKey, Math.max(this.#publishedJournalSequences.get(streamKey) ?? 0, sequence));
        published += 1;
      }
      return published;
    } catch (error) {
      throw new MobileDeviceExecutionError(
        "event_publish_failed",
        error instanceof Error ? error.message : String(error),
        { cause: error },
      );
    }
  }

  private async publishCollaborationReceipt(record: MobileDeviceExecutionRecordV1): Promise<void> {
    const sink = this.collaborationSink;
    if (!sink || !record.currentAttempt || record.foreground !== "active"
      || record.osPermission !== "granted" || record.targetAuthorization !== "granted") return;
    const collaboration = sink.getCollaboration(record);
    if (!collaboration || collaboration.task.mobileAuthorizationRevision !== record.binding.targetAuthorizationRevision) return;
    const journalRevision = mobileDeviceJournalHead(record);
    if (journalRevision <= (this.#publishedCollaborationRevisions.get(collaboration.collaborationId) ?? 0)) return;
    const receiptId = `mobile-receipt:${collaboration.collaborationId}:${journalRevision}`;
    const message = projectMobileExecutionReceiptMessageV1({
      record,
      collaboration,
      messageId: sink.createMessageId?.(record, journalRevision) ?? (receiptId.length <= 512 ? receiptId : `mobile-receipt:${mobileDeviceDigest([collaboration.collaborationId, journalRevision])}`),
      sequence: sink.nextSequence?.(record) ?? journalRevision,
      createdAt: record.updatedAt,
    });
    if (!message) return;
    try {
      await sink.append(message);
    } catch (error) {
      throw new MobileDeviceExecutionError("event_publish_failed", error instanceof Error ? error.message : String(error), { cause: error });
    }
    this.#publishedCollaborationRevisions.set(collaboration.collaborationId, journalRevision);
  }
}

function assertAuthorized(record: MobileDeviceExecutionRecordV1): void {
  if (record.osPermission === "denied" || record.targetAuthorization === "denied") throw new MobileDeviceExecutionError("permission_denied", "mobile task authorization was denied");
  if (record.osPermission === "required" || record.targetAuthorization === "required") throw new MobileDeviceExecutionError("permission_denied", "mobile task authorization is required");
}

function connection(
  state: MobileConnectionStateV1["state"],
  connectionRevision: string,
  changedAt: string,
  errorCode?: MobileConnectionStateV1["errorCode"],
): MobileConnectionStateV1 {
  return { state, connectionRevision, changedAt, ...(errorCode ? { errorCode } : {}) };
}

function authorizationRevision(sequence: number): string {
  return `authorization:${sequence}`;
}

function append(
  record: MobileDeviceExecutionRecordV1,
  kind: MobileDeviceJournalEventV1["kind"],
  at: string,
  detail?: string,
  attemptId?: string,
  observationIds?: readonly string[],
  request?: MobileDeviceJournalEventV1["request"],
  approvalExpiresAt?: string,
): MobileDeviceExecutionRecordV1 {
  const event: MobileDeviceJournalEventV1 = {
    sequence: record.journal.length + 1,
    kind,
    at,
    taskStatus: record.taskStatus,
    connectionState: record.connection,
    ...(detail ? { detail: detail.slice(0, 1_024) } : {}),
    ...(attemptId ? { attemptId } : {}),
    ...(request && { request }),
    ...(approvalExpiresAt && { approvalExpiresAt }),
    ...(observationIds && observationIds.length > 0 ? { observationIds: [...observationIds] } : {}),
  };
  return { ...record, journal: [...record.journal, event], updatedAt: at };
}

function parseRecord(raw: string): MobileDeviceExecutionRecordV1 {
  let value: unknown;
  try { value = JSON.parse(raw); } catch (error) {
    throw new MobileDeviceExecutionError("invalid_request", "stored mobile execution record contains invalid JSON", { cause: error });
  }
  if (!isMobileDeviceExecutionRecordV1(value)) throw new MobileDeviceExecutionError("invalid_request", "stored mobile execution record is invalid");
  return value;
}

function cloneRecord(record: MobileDeviceExecutionRecordV1): MobileDeviceExecutionRecordV1 {
  return JSON.parse(JSON.stringify(record)) as MobileDeviceExecutionRecordV1;
}

function taskKey(taskId: string): string {
  return `${MOBILE_DEVICE_TASK_KEY_PREFIX}${encodeURIComponent(taskId)}`;
}

function actionIdentity(action: DeviceActionRequestV1): NonNullable<MobileDeviceJournalEventV1["request"]> {
  return { actionId: action.actionId, idempotencyKey: action.idempotencyKey, digest: mobileDeviceDigest(action) };
}
