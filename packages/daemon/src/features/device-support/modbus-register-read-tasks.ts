import { createHash } from "node:crypto";

import type { DeviceCapabilitySnapshotV1, DeviceActionRequestV1, DeviceProfileV1, ModbusTcpConnectionProfileV1, RemoteDeviceTaskApproveCommandV1, RemoteRegisterReadReviewV1 } from "@ling-stack/contracts";
import {
  DEFAULT_WORKSPACE_ID, DeviceCapabilityBroker, DeviceTaskRemoteProjection, digestRequest, ModbusTcpDeviceAdapter,
  ModbusTcpDeviceAdapterError, type DeviceAdapter, type SqliteModbusTcpTargetCatalog,
} from "@ling-stack/core";
import { HttpError } from "../../errors.js";
import { ensureRegisterReadSchema } from "./modbus-register-read-schema.js";

const ADAPTER_ID = "registered-modbus-read";
const capabilities = ["modbus.read_holding_registers", "modbus.read_input_registers"] as const;

export interface RegisterReadPeer {
  workspaceId: string;
  workspaceBindingId: string;
  deviceId: string;
  deviceEpoch: number;
}

function peerKey(peer: RegisterReadPeer): string {
  return createHash("sha256").update(JSON.stringify([peer.workspaceId, peer.workspaceBindingId, peer.deviceId, peer.deviceEpoch])).digest("hex");
}

export interface RegisterRead {
  requestId: string;
  expectedConnectionRevision: string;
  capabilityId: typeof capabilities[number];
  address: number;
  quantity: number;
  approval: "local" | "paired";
  shareReading: boolean;
}

export function parseRegisterRead(value: unknown): RegisterRead {
  if (typeof value !== "object" || !value || Array.isArray(value)) throw invalidRequest();
  const fields = value as Record<string, unknown>;
  if (Object.keys(fields).some(key => !["requestId", "expectedConnectionRevision", "capabilityId", "address", "quantity", "approval", "shareReading"].includes(key))) throw invalidRequest();
  const { requestId, expectedConnectionRevision, capabilityId, address, quantity = 1, approval = "local", shareReading = false } = fields;
  if (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(requestId)
    || typeof expectedConnectionRevision !== "string" || !expectedConnectionRevision || expectedConnectionRevision.length > 128
    || (capabilityId !== capabilities[0] && capabilityId !== capabilities[1])
    || typeof address !== "number" || !Number.isInteger(address) || address < 0
    || typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 125 || address + quantity > 65536
    || (approval !== "local" && approval !== "paired") || typeof shareReading !== "boolean") throw invalidRequest();
  return { requestId, expectedConnectionRevision, capabilityId, address, quantity, approval, shareReading };
}

function invalidRequest(): HttpError {
  return new HttpError(400, "invalid_read", "A request ID, current target revision and a valid register read are required.");
}

function profileFingerprint(profile: ModbusTcpConnectionProfileV1): string {
  return createHash("sha256").update(JSON.stringify([
    profile.host, profile.port, profile.unitId, profile.profileRevision, profile.connectionRevision,
  ])).digest("hex");
}

/** Creates PC-owned register reads from the operator's target catalog and the Gateway's workspace. */
export class ModbusRegisterReadTasks {
  private readonly adapter: DeviceAdapter;
  private readonly projection: DeviceTaskRemoteProjection;

  constructor(
    private readonly broker: DeviceCapabilityBroker,
    private readonly catalog: SqliteModbusTcpTargetCatalog,
    private readonly currentPeer: () => RegisterReadPeer | undefined,
    authorizeRequest?: (request: DeviceActionRequestV1) => void,
  ) {
    const currentPeerBinding = this.currentPeer;
    const store = broker.store;
    this.projection = new DeviceTaskRemoteProjection(store, broker.now);
    ensureRegisterReadSchema(store, broker.now());
    const native = new ModbusTcpDeviceAdapter({
      authorizeRequest: request => {
        const attempt = store.getActiveAttempt(request.taskId)?.attempt;
        if (attempt?.actionId !== request.actionId || attempt.status !== "dispatched") {
          throw new ModbusTcpDeviceAdapterError("permission_denied", "Register read authorization changed before sending.");
        }
        const binding = store.database.prepare("SELECT peer_binding,expires_at,json_extract(input_json,'$.approval') AS approval FROM modbus_register_read_tasks WHERE task_id=?").get(request.taskId);
        if (!binding || !(Date.parse(String(binding.expires_at)) > Date.parse(broker.now()))) {
          throw new ModbusTcpDeviceAdapterError("permission_denied", "The register read capability expired before sending.");
        }
        if (binding.approval === "paired") {
          const peer = currentPeerBinding();
          if (!peer || peerKey(peer) !== binding.peer_binding) throw new ModbusTcpDeviceAdapterError("permission_denied", "The paired device binding changed.");
        }
        authorizeRequest?.(request);
      },
      now: broker.now,
      resolveConnection: profile => {
        const target = catalog.getTarget(profile.connectionRefs[0]!);
        if (!target || target.lifecycleStatus !== "active" || profile.device.ownerScope !== DEFAULT_WORKSPACE_ID
          || profile.profileRevision !== profileFingerprint(target.profile)) {
          throw new ModbusTcpDeviceAdapterError("target_changed", "The registered Modbus target changed.");
        }
        return target.profile;
      },
      recordObservation: (taskId, observation) => {
        const binding = store.database.prepare("SELECT profile_fingerprint,json_extract(input_json,'$.shareReading') AS share_value FROM modbus_register_read_tasks WHERE task_id=?").get(taskId);
        if (!binding) throw new Error("The register reading belongs to an unknown task.");
        store.appendObservation(taskId, { ...observation, provenance: [ADAPTER_ID, String(binding.profile_fingerprint), observation.id], redactionClass: binding.share_value === 1 ? "public" : "sensitive" }, broker.now());
      },
    });
    const manifest = { ...native.manifest, adapterId: ADAPTER_ID, capabilities: native.manifest.capabilities.filter(item => item.sideEffect === "read_only") };
    this.adapter = {
      manifest,
      async discover() { throw new ModbusTcpDeviceAdapterError("permission_denied", "Select a registered Modbus target."); },
      async getCapabilities({ profile, connectionRevision }) {
        const snapshot = await native.getCapabilities({ profile: { ...profile, adapterId: native.manifest.adapterId }, connectionRevision });
        return { ...snapshot, adapterId: ADAPTER_ID, capabilities: manifest.capabilities };
      },
      async execute(input) {
        const authority = store.database.prepare("SELECT target_id,profile_fingerprint,peer_binding FROM modbus_register_read_tasks WHERE task_id=?").get(input.request.taskId);
        if (!authority || authority.target_id !== input.profile.connectionRefs[0] || authority.profile_fingerprint !== input.profile.profileRevision) {
          throw new ModbusTcpDeviceAdapterError("target_changed", "The register read is bound to a different target revision.");
        }
        if (authority.peer_binding) {
          const peer = currentPeerBinding();
          if (!peer || peerKey(peer) !== authority.peer_binding) {
            throw new ModbusTcpDeviceAdapterError("permission_denied", "The paired device binding changed.");
          }
        }
        if (!manifest.capabilities.some(capability => capability.id === input.capability.id)) {
          throw new ModbusTcpDeviceAdapterError("unsupported_capability", "The registered-target adapter supports register reads.");
        }
        return native.execute(input);
      },
    };
    broker.registerAdapter(this.adapter);
  }

  private requireTarget(targetId: string, expectedRevision: string) {
    const target = this.catalog.getTarget(targetId);
    if (!target || target.lifecycleStatus !== "active") throw new HttpError(404, "missing_target", "The selected target is unavailable.");
    if (target.profile.connectionRevision !== expectedRevision) throw new HttpError(409, "target_changed", "The selected connection revision changed.");
    return target;
  }

  private async describe(targetId: string, connection: ModbusTcpConnectionProfileV1) {
    const deviceId = `registered-modbus:${createHash("sha256").update(targetId).digest("hex")}`;
    const profileRevision = profileFingerprint(connection);
    const profile: DeviceProfileV1 = {
      device: { id: deviceId, kind: "hardware", ownerScope: DEFAULT_WORKSPACE_ID, runtimeOwnerId: "daemon", displayName: Buffer.byteLength(targetId) <= 320 ? targetId : [...targetId].slice(0, 77).join("") + "…",
        lifecycleStatus: "healthy", profileRevision }, adapterId: ADAPTER_ID, adapterVersion: this.adapter.manifest.adapterVersion,
      connectionRefs: [targetId], profileRevision, transports: ["tcp"], transportDeployments: this.adapter.manifest.transportDeployments, source: "operator",
    };
    const fresh = await this.adapter.getCapabilities({ profile, connectionRevision: profileRevision });
    return { profile, fresh };
  }

  private selectSnapshot(targetId: string, profile: DeviceProfileV1, fresh: DeviceCapabilitySnapshotV1) {
    const deviceId = profile.device.id;
    const profileRevision = profile.profileRevision;
    const store = this.broker.store;
    const now = this.broker.now();
    const current = this.catalog.getTarget(targetId);
    if (!current || current.lifecycleStatus !== "active" || profileFingerprint(current.profile) !== profileRevision) {
      throw new HttpError(409, "target_changed", "The registered connection changed during task preparation.");
    }
    const existing = store.getDevice(deviceId);
    if (existing && (existing.device.ownerScope !== DEFAULT_WORKSPACE_ID || existing.adapterId !== ADAPTER_ID
      || existing.device.lifecycleStatus === "retired" || existing.device.lifecycleStatus === "revoked")) {
      throw new HttpError(409, "target_changed", "The device is unavailable for register reads.");
    }
    const latest = store.getLatestCapabilitySnapshot(deviceId);
    const reuse = existing?.profileRevision === profileRevision && latest?.connectionRevision === profileRevision
      && Date.parse(latest.freshnessUntil) > Date.parse(now);
    const snapshot = reuse ? latest : fresh;
    if (!reuse) {
      this.broker.registerDevice(ADAPTER_ID, profile);
      store.saveCapabilitySnapshot(snapshot, now);
    }
    return snapshot;
  }

  /** Materializes the local capability snapshot without opening a connection to the device. */
  async inspectTarget(targetId: string, expectedRevision: string) {
    const target = this.requireTarget(targetId, expectedRevision);
    const { profile, fresh } = await this.describe(targetId, target.profile);
    const db = this.broker.store.database;
    db.exec("BEGIN IMMEDIATE");
    try {
      const snapshot = this.selectSnapshot(targetId, profile, fresh);
      db.exec("COMMIT");
      return { profile, snapshot, target: target.profile };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  permitsRead(targetId: string, connectionRevision: string, capabilityId: string, catalogRevision?: string): boolean {
    const current = this.catalog.getTarget(targetId);
    return current?.lifecycleStatus === "active" && (catalogRevision === undefined || current.profile.connectionRevision === catalogRevision)
      && profileFingerprint(current.profile) === connectionRevision
      && this.adapter.manifest.capabilities.some(item => item.id === capabilityId && item.sideEffect === "read_only");
  }

  async create(targetId: string, input: RegisterRead, reviewedSnapshotId?: string) {
    const store = this.broker.store;
    const id = `modbus-read:${input.requestId}`;
    const serialized = JSON.stringify(input);
    const replay = () => {
      const row = store.database.prepare("SELECT target_id,input_json FROM modbus_register_read_tasks WHERE task_id=?").get(id);
      if (!row) return;
      if (row.target_id !== targetId || row.input_json !== serialized) {
        throw new HttpError(409, "task_conflict", "The request ID belongs to a different register read.");
      }
      return this.get(targetId, id);
    };
    const previous = replay();
    if (previous) return previous;
    const target = this.requireTarget(targetId, input.expectedConnectionRevision);
    const peer = input.approval === "paired" ? this.currentPeer() : undefined;
    if (input.approval === "paired" && (!peer || peer.workspaceId !== DEFAULT_WORKSPACE_ID)) {
      throw new HttpError(409, "pairing_required", "Pair a device before assigning it a register read.");
    }
    const now = this.broker.now();
    const { profile, fresh } = await this.describe(targetId, target.profile);
    const deviceId = profile.device.id;
    const profileRevision = profile.profileRevision;
    const db = store.database;
    db.exec("BEGIN IMMEDIATE");
    try {
      const concurrent = replay();
      if (!concurrent) {
        const snapshot = this.selectSnapshot(targetId, profile, fresh);
        if (reviewedSnapshotId !== undefined && reviewedSnapshotId !== snapshot.snapshotId) {
          throw new HttpError(409, "target_changed", "The reviewed capability snapshot changed.");
        }
        const request: DeviceActionRequestV1 = {
          taskId: id, actionId: `${id}:read`, targetDeviceId: deviceId, capabilityId: input.capabilityId,
          capabilitySchemaVersion: "1.0", capabilitySnapshotId: snapshot.snapshotId, idempotencyKey: id,
          normalizedInput: { address: input.address, quantity: input.quantity, unitId: target.profile.unitId, transactionId: 1 },
        };
        const digest = digestRequest(request);
        this.broker.createTask({ id, ownerKind: "daemon", ownerId: "daemon", targetDeviceIds: [deviceId], status: "awaiting_approval",
          capabilitySnapshotIds: [snapshot.snapshotId], createdAt: now, updatedAt: now, currentActionId: request.actionId });
        db.prepare(`INSERT INTO modbus_register_read_tasks(task_id,target_id,profile_fingerprint,input_json,peer_binding,unit_id,expires_at)
          VALUES(?,?,?,?,?,?,?)`).run(id, targetId, profileRevision, serialized, input.approval === "paired" && peer ? peerKey(peer) : null,
          target.profile.unitId, snapshot.freshnessUntil);
        store.createAttempt({ request, requestDigest: digest, attempt: {
          attemptId: `${id}:attempt`, taskId: id, actionId: request.actionId, ownerKind: "daemon", ownerId: "daemon",
          targetDeviceId: deviceId, dispatchIntentAt: now, status: "prepared",
        } }, now);
        if (input.approval === "local") {
          store.approveAttempt(id, request.actionId, { approvalId: `${id}:local`, taskId: id, actionId: request.actionId,
            targetDeviceId: deviceId, capabilitySnapshotId: snapshot.snapshotId, connectionRevision: snapshot.connectionRevision,
            policyRevision: this.broker.policyRevision, normalizedInputDigest: digest, expiresAt: snapshot.freshnessUntil }, now);
        }
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return this.get(targetId, id);
  }

  permitsPeer(taskId: string, peer: RegisterReadPeer, readOnly = false): boolean {
    const row = this.broker.store.database.prepare(`SELECT peer_binding, json_extract(input_json,'$.approval') AS approval,
      json_extract(input_json,'$.shareReading') AS shared FROM modbus_register_read_tasks WHERE task_id=?`).get(taskId);
    if (!row) return true;
    if (row.approval === "local") return readOnly && row.shared === 1;
    return row.peer_binding === peerKey(peer);
  }

  private currentProfile(targetId: string, fingerprint: string): ModbusTcpConnectionProfileV1 | undefined {
    const target = this.catalog.getTarget(targetId);
    if (target?.lifecycleStatus === "active" && profileFingerprint(target.profile) === fingerprint) return target.profile;
  }

  /** Catalog changes can precede a refresh of the broker's device registry. */
  approvalError(command: RemoteDeviceTaskApproveCommandV1): "binding_changed" | "command_expired" | undefined {
    const row = this.broker.store.database.prepare(`SELECT target_id,profile_fingerprint,peer_binding,expires_at
      FROM modbus_register_read_tasks WHERE task_id=?`).get(command.taskId);
    if (!row) return;
    const peer = this.currentPeer();
    if (!peer || peerKey(peer) !== row.peer_binding || command.connectionRevision !== row.profile_fingerprint
      || !this.currentProfile(String(row.target_id), command.connectionRevision)) return "binding_changed";
    const deadline = Date.parse(String(row.expires_at));
    const expiry = Date.parse(command.approvalExpiresAt);
    if (!(expiry > Date.parse(this.broker.now()) && expiry <= deadline)) return "command_expired";
  }

  listReviews(peer: RegisterReadPeer): readonly RemoteRegisterReadReviewV1[] {
    if (peer.workspaceId !== DEFAULT_WORKSPACE_ID) return [];
    const rows = this.broker.store.database.prepare(`
      SELECT r.task_id,r.target_id,r.profile_fingerprint,r.input_json,r.unit_id,r.expires_at
      FROM modbus_register_read_tasks r JOIN device_tasks t ON t.task_id=r.task_id
      WHERE r.peer_binding=? ORDER BY (t.status='awaiting_approval' AND r.expires_at>?) DESC,t.updated_at DESC,r.task_id LIMIT 64
    `).all(peerKey(peer), this.broker.now());
    return rows.map(row => {
      const input = parseRegisterRead(JSON.parse(String(row.input_json)));
      const targetId = String(row.target_id);
      const profile = this.currentProfile(targetId, String(row.profile_fingerprint));
      const { task, approval } = this.get(targetId, String(row.task_id));
      const measurement = task.observations.find(item => item.redactionClass === "public")?.value;
      const values = measurement && typeof measurement === "object" && "values" in measurement ? measurement.values : undefined;
      return {
        taskId: task.taskId, actionId: task.currentActionId!, targetLabel: targetId,
        ...(profile && { endpointLabel: `${profile.host}:${profile.port}` }),
        impact: "read_only",
        verification: "独立 FC03/FC04 响应与寄存器数量核对",
        recovery: "传输或核验不明确时保留为待核实，不自动重复读取",
        unitId: Number(row.unit_id),
        functionCode: input.capabilityId === capabilities[0] ? 3 : 4, address: input.address, quantity: input.quantity,
        shareReading: input.shareReading, status: task.status, expiresAt: String(row.expires_at),
        ...(approval && { approval: { capabilitySnapshotId: approval.capabilitySnapshotId, connectionRevision: approval.connectionRevision,
          normalizedInputDigest: approval.normalizedInputDigest } }),
        ...(input.shareReading && task.status === "succeeded" && Array.isArray(values) && values.length === input.quantity
          && values.every(value => typeof value === "number") && { values: values as number[] }),
      };
    });
  }

  get(targetId: string, taskId: string) {
    const store = this.broker.store;
    const row = store.database.prepare("SELECT target_id,profile_fingerprint FROM modbus_register_read_tasks WHERE task_id=?").get(taskId);
    if (row?.target_id !== targetId) throw new HttpError(404, "missing_task", "No register read exists for the selected target.");
    const task = this.projection.getTaskStatus(DEFAULT_WORKSPACE_ID, taskId);
    const pending = store.getActiveAttempt(taskId);
    const snapshot = pending && store.getCapabilitySnapshot(pending.request.capabilitySnapshotId);
    const approval = pending?.attempt.status === "prepared" && !pending.request.approval && snapshot
      && Date.parse(snapshot.freshnessUntil) > Date.parse(this.broker.now())
      && snapshot.connectionRevision === row.profile_fingerprint && this.currentProfile(targetId, snapshot.connectionRevision)
      ? { workspaceId: DEFAULT_WORKSPACE_ID, taskId, actionId: pending.request.actionId, capabilitySnapshotId: snapshot.snapshotId,
        connectionRevision: snapshot.connectionRevision, normalizedInputDigest: pending.requestDigest, expiresAt: snapshot.freshnessUntil } : undefined;
    return { task, observations: store.listObservations(taskId), ...(approval && { approval }) };
  }
}
