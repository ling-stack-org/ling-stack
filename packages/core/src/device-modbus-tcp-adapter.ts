import { createHash } from "node:crypto";

import {
  type AdapterManifestV1,
  type CapabilityDescriptorV1,
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceErrorCodeV1,
  type DeviceObservationV1,
  type DeviceProfileV1,
  type DeviceVerificationResultV1,
  type JsonValue,
  type ModbusTcpConnectionProfileV1,
} from "@ling-stack/contracts";

import {
  decodeReadRegistersResponse,
  decodeWriteMultipleRegistersResponse,
  decodeWriteSingleRegisterResponse,
  encodeReadHoldingRegistersRequest,
  encodeReadInputRegistersRequest,
  encodeWriteMultipleRegistersRequest,
  encodeWriteSingleRegisterRequest,
} from "./device-modbus-tcp-registers.js";
import { ModbusTcpCodecError, type ModbusTcpFrameV1, type ModbusTcpRequestIdentityV1 } from "./device-modbus-tcp.js";
import { ModbusTcpSocketTransport } from "./device-modbus-tcp-transport.js";
import type { DeviceAdapter, DeviceAdapterDiscoveryInput, DeviceRecoveryReadbackInput } from "./device-support.js";

const SNAPSHOT_TTL_MS = 30_000;
const CAPABILITY_TIMEOUT_MS = 10_000;
const CAPABILITY_RESPONSE_LIMIT = 128 * 1024;

const readHoldingCapability: CapabilityDescriptorV1 = {
  id: "modbus.read_holding_registers",
  schemaVersion: "1.0",
  semanticVerb: "inspect.registers",
  inputSchema: registerReadSchema(),
  outputSchema: { type: "object", required: ["values"] },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["modbus.read_registers"],
  prerequisites: ["modbus.tcp_reachable"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "request",
  supportedDeviceKinds: ["hardware", "vehicle", "head_unit", "other"],
  supportedTransports: ["tcp"],
  displayMetadata: { label: "Read Modbus holding registers", category: "diagnostics" },
};

const readInputCapability: CapabilityDescriptorV1 = {
  ...readHoldingCapability,
  id: "modbus.read_input_registers",
  semanticVerb: "inspect.input_registers",
  displayMetadata: { label: "Read Modbus input registers", category: "diagnostics" },
};

const writeSingleCapability: CapabilityDescriptorV1 = {
  id: "modbus.write_single_register",
  schemaVersion: "1.0",
  semanticVerb: "repair.register",
  inputSchema: registerWriteSingleSchema(),
  outputSchema: { type: "object", required: ["status"] },
  sideEffect: "mutating",
  approvalClass: "ask",
  requiredPermissions: ["modbus.write_registers"],
  prerequisites: ["modbus.tcp_reachable"],
  timeoutMs: CAPABILITY_TIMEOUT_MS,
  responseBytesLimit: CAPABILITY_RESPONSE_LIMIT,
  idempotency: "target_revision",
  verificationCapabilityId: readHoldingCapability.id,
  supportedDeviceKinds: ["hardware", "vehicle", "head_unit", "other"],
  supportedTransports: ["tcp"],
  displayMetadata: { label: "Write one Modbus register", category: "repair" },
};

const writeMultipleCapability: CapabilityDescriptorV1 = {
  ...writeSingleCapability,
  id: "modbus.write_multiple_registers",
  semanticVerb: "repair.register_block",
  inputSchema: registerWriteMultipleSchema(),
  displayMetadata: { label: "Write Modbus registers", category: "repair" },
};

const capabilities: readonly CapabilityDescriptorV1[] = [
  readHoldingCapability,
  readInputCapability,
  writeSingleCapability,
  writeMultipleCapability,
];

export interface ModbusTcpDeviceTransport {
  connect(): Promise<void>;
  exchange(request: ModbusTcpRequestIdentityV1 & { readonly data?: Uint8Array }): Promise<ModbusTcpFrameV1>;
  close(): void;
}

export interface ModbusTcpDeviceAdapterOptions {
  readonly authorizeRequest?: (request: DeviceActionRequestV1) => void;
  readonly recordObservation?: (taskId: string, observation: DeviceObservationV1) => void;
  readonly resolveConnection: (profile: DeviceProfileV1) => ModbusTcpConnectionProfileV1;
  readonly transportFactory?: (profile: ModbusTcpConnectionProfileV1) => ModbusTcpDeviceTransport;
  readonly now?: () => string;
  readonly deviceKind?: Extract<DeviceProfileV1["device"]["kind"], "hardware" | "vehicle" | "head_unit" | "other">;
}

export class ModbusTcpDeviceAdapterError extends Error {
  constructor(readonly code: DeviceErrorCodeV1, message: string) {
    super(message);
    this.name = "ModbusTcpDeviceAdapterError";
  }
}

export class ModbusTcpDeviceAdapter implements DeviceAdapter {
  readonly manifest: AdapterManifestV1 = {
    adapterId: "modbus-tcp-device",
    adapterVersion: "1.0.0",
    contractMajor: 1,
    supportedDeviceKinds: ["hardware", "vehicle", "head_unit", "other"],
    supportedTransports: ["tcp"],
    transportDeployments: [
      { transport: "tcp", mode: "none", pairing: "user_confirmation", removal: "disconnect_only" },
    ],
    requiredRuntime: "pc",
    authenticationMethods: ["network_acl", "credential_reference"],
    capabilities,
    removalBehavior: "revoke_and_disconnect",
    displayMetadata: { label: "Modbus TCP device", category: "hardware" },
  };

  readonly #authorizeRequest: ModbusTcpDeviceAdapterOptions["authorizeRequest"];
  readonly #recordObservation: ModbusTcpDeviceAdapterOptions["recordObservation"];
  readonly #resolveConnection: ModbusTcpDeviceAdapterOptions["resolveConnection"];
  readonly #transportFactory: NonNullable<ModbusTcpDeviceAdapterOptions["transportFactory"]>;
  readonly #now: () => string;
  readonly #deviceKind: NonNullable<ModbusTcpDeviceAdapterOptions["deviceKind"]>;

  constructor(options: ModbusTcpDeviceAdapterOptions) {
    this.#authorizeRequest = options.authorizeRequest;
    this.#recordObservation = options.recordObservation;
    this.#resolveConnection = options.resolveConnection;
    this.#transportFactory = options.transportFactory ?? (profile => new ModbusTcpSocketTransport({ profile }));
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#deviceKind = options.deviceKind ?? "hardware";
  }

  async discover(input: DeviceAdapterDiscoveryInput): Promise<DeviceProfileV1> {
    const connection = resolveConnectionRef(input.connectionRef, this.#deviceKind);
    const resolved = this.#resolveConnection({
      device: {
        id: `modbus:${digest(input.connectionRef).slice(0, 24)}`,
        ownerScope: input.ownerId,
        displayName: input.connectionRef,
        kind: this.#deviceKind,
        lifecycleStatus: "discovered",
        profileRevision: connection.profileRevision,
        runtimeOwnerId: input.ownerId,
      },
      adapterId: this.manifest.adapterId,
      adapterVersion: this.manifest.adapterVersion,
      transports: ["tcp"],
      connectionRefs: [input.connectionRef],
      transportDeployments: [this.manifest.transportDeployments[0]!],
      profileRevision: connection.profileRevision,
      source: "adapter",
    });
    if (!sameConnection(resolved, connection)) {
      throw new ModbusTcpDeviceAdapterError("target_changed", "resolved Modbus TCP connection does not match the discovery reference");
    }
    const now = this.#now();
    return {
      device: {
        id: `modbus:${digest(input.connectionRef).slice(0, 24)}`,
        ownerScope: input.ownerId,
        displayName: input.connectionRef,
        kind: this.#deviceKind,
        vendor: "Modbus",
        model: "TCP",
        lifecycleStatus: "healthy",
        profileRevision: resolved.profileRevision,
        runtimeOwnerId: input.ownerId,
        lastSeenAt: now,
      },
      adapterId: this.manifest.adapterId,
      adapterVersion: this.manifest.adapterVersion,
      transports: ["tcp"],
      connectionRefs: [input.connectionRef],
      transportDeployments: [this.manifest.transportDeployments[0]!],
      profileRevision: resolved.profileRevision,
      source: "adapter",
    };
  }

  connectionRevision(profile: DeviceProfileV1): string {
    const selected = this.#resolveConnection(profile);
    if (selected.profileRevision !== profile.profileRevision
      || !sameConnection(selected, resolveConnectionRef(profile.connectionRefs[0]!, this.#deviceKind))) {
      throw new ModbusTcpDeviceAdapterError("target_changed", "Modbus target changed during discovery");
    }
    return selected.connectionRevision;
  }

  async getCapabilities(input: {
    readonly profile: DeviceProfileV1;
    readonly connectionRevision: string;
    readonly signal?: AbortSignal;
  }): Promise<DeviceCapabilitySnapshotV1> {
    assertProfile(input.profile, this.manifest.adapterId, this.manifest.adapterVersion);
    const observedAt = this.#now();
    return {
      snapshotId: `modbus-snapshot:${digest(`${input.profile.device.id}:${input.connectionRevision}:${observedAt}`).slice(0, 24)}`,
      deviceId: input.profile.device.id,
      adapterId: this.manifest.adapterId,
      adapterVersion: this.manifest.adapterVersion,
      contractMajor: 1,
      connectionRevision: input.connectionRevision,
      capabilities,
      observedAt,
      freshnessUntil: new Date(Date.parse(observedAt) + SNAPSHOT_TTL_MS).toISOString(),
    };
  }

  async execute(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly signal?: AbortSignal;
  }): Promise<DeviceActionResultV1> {
    const startedAt = this.#now();
    let writeExchanged = false;
    try {
      const args = objectInput(input.request.normalizedInput);
      const connection = this.#resolveConnection(input.profile);
      const operation = operationFor(input.capability.id, args, connection.unitId);
      if (operation.kind === "write_single_register" || operation.kind === "write_multiple_registers") {
        assertWriteBinding(input.profile, input.request, connection);
      }
      const response = await this.#exchange(input.profile, connection, operation.request, input.signal, () => {
        if (input.request.approval && Date.parse(input.request.approval.expiresAt) <= Date.parse(this.#now())) {
          throw new ModbusTcpDeviceAdapterError("permission_denied", "Modbus action approval expired before dispatch");
        }
        this.#authorizeRequest?.(input.request);
        writeExchanged = operation.kind === "write_single_register" || operation.kind === "write_multiple_registers";
      });
      const id = observationId(input.request, input.capability.id, response);
      if (operation.kind === "read_holding_registers" || operation.kind === "read_input_registers") {
        const functionCode = operation.kind === "read_holding_registers" ? 3 : 4;
        const { values } = decodeReadRegistersResponse(response, functionCode, operation.quantity);
        const observedAt = this.#now();
        this.#recordObservation?.(input.request.taskId, {
          id, subjectId: input.profile.device.id, source: input.capability.id,
          value: { unitId: connection.unitId, address: operation.address, functionCode, values: [...values] },
          observedAt, receivedAt: observedAt, freshnessUntil: observedAt, quality: "good",
          provenance: [input.profile.adapterId, connection.profileRevision, connection.connectionRevision, input.request.actionId],
          redactionClass: "sensitive",
        });
      } else if (operation.kind === "write_single_register") {
        decodeWriteSingleRegisterResponse(response, operation);
      } else {
        decodeWriteMultipleRegistersResponse(response, operation);
      }
      return {
        actionId: input.request.actionId,
        status: "completed",
        startedAt,
        finishedAt: this.#now(),
        observationIds: [id],
      };
    } catch (error) {
      if (error instanceof ModbusTcpDeviceAdapterError || error instanceof ModbusTcpCodecError) {
        const code = error instanceof ModbusTcpDeviceAdapterError ? error.code : "invalid_request";
        return {
          actionId: input.request.actionId,
          status: writeExchanged ? "uncertain" : "rejected",
          errorCode: writeExchanged ? "unknown_outcome" : code,
          redactedDetails: error.message.slice(0, 512),
          startedAt,
          finishedAt: this.#now(),
          observationIds: [],
        };
      }
      throw error;
    }
  }

  async verify(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly action: DeviceActionResultV1;
    readonly signal?: AbortSignal;
  }): Promise<DeviceVerificationResultV1> {
    const checkedAt = this.#now();
    try {
      if (input.request.capabilityId !== input.capability.id || input.action.actionId !== input.request.actionId) {
        throw new ModbusTcpDeviceAdapterError("target_changed", "Modbus readback requires the original action and capability");
      }
      const { observation, matches, rule } = await this.#readBackWrite(input.profile, input.request, input.signal);
      return {
        actionId: input.request.actionId,
        status: matches ? "verified" : "failed",
        rule,
        observationIds: [observation.id],
        checkedAt,
        ...(matches ? {} : { reason: "readback values do not match the requested write" }),
      };
    } catch (error) {
      if (error instanceof ModbusTcpDeviceAdapterError || error instanceof ModbusTcpCodecError) {
        return {
          actionId: input.request.actionId,
          status: "not_evaluable",
          rule: input.request.expectedVerification ?? null,
          observationIds: [],
          checkedAt,
          reason: error.message.slice(0, 512),
        };
      }
      throw error;
    }
  }

  async readbackAfterReconnect(input: DeviceRecoveryReadbackInput) {
    if (input.request.recoveryPlan?.strategy !== "reconnect_and_verify"
      || input.request.recoveryPlan.verificationCapabilityId !== readHoldingCapability.id
      || !input.request.approval) {
      throw new ModbusTcpDeviceAdapterError("permission_denied", "Modbus recovery requires the approved holding register readback");
    }
    return this.#readBackWrite(input.profile, input.request, input.signal, () => {
      this.#authorizeRequest?.(input.request);
      input.beforeSend();
    });
  }

  async #readBackWrite(profile: DeviceProfileV1, request: DeviceActionRequestV1, signal?: AbortSignal, beforeSend?: () => void) {
    assertProfile(profile, this.manifest.adapterId, this.manifest.adapterVersion);
    const args = objectInput(request.normalizedInput);
    const connection = this.#resolveConnection(profile);
    assertWriteBinding(profile, request, connection);
    const expected = expectedWriteValues(request.capabilityId, args);
    const read = {
      transactionId: nextTransactionId(numberValue(args.transactionId, "transactionId")),
      unitId: boundUnit(args.unitId, connection.unitId),
      address: numberValue(args.address, "address"),
      quantity: expected.length,
    };
    const response = await this.#exchange(profile, connection, requestIdentity(encodeReadHoldingRegistersRequest(read)), signal, beforeSend);
    const { values } = decodeReadRegistersResponse(response, 3, expected.length);
    const observedAt = this.#now();
    const observation: DeviceObservationV1 = {
      id: observationId(request, readHoldingCapability.id, response),
      subjectId: profile.device.id, source: readHoldingCapability.id,
      value: { unitId: read.unitId, address: read.address, functionCode: 3, values: [...values] },
      observedAt, receivedAt: observedAt, freshnessUntil: observedAt, quality: "good",
      provenance: [profile.adapterId, connection.profileRevision, connection.connectionRevision, request.actionId],
      redactionClass: "sensitive",
    };
    return { observation, matches: values.every((value, index) => value === expected[index]),
      rule: { address: read.address, values: expected } };
  }

  async #exchange(
    device: DeviceProfileV1,
    profile: ModbusTcpConnectionProfileV1,
    request: ModbusTcpRequestIdentityV1 & { readonly data?: Uint8Array },
    signal?: AbortSignal,
    beforeSend?: () => void,
  ): Promise<ModbusTcpFrameV1> {
    if (signal?.aborted) throw new ModbusTcpDeviceAdapterError("timeout", "Modbus TCP operation was cancelled");
    const transport = this.#transportFactory(profile);
    const abort = () => transport.close();
    try {
      await transport.connect();
      if (signal?.aborted) throw new ModbusTcpDeviceAdapterError("timeout", "Modbus TCP operation was cancelled");
      signal?.addEventListener("abort", abort, { once: true });
      const current = this.#resolveConnection(device);
      if (!sameConnection(current, profile) || current.connectionRevision !== profile.connectionRevision
        || current.profileRevision !== profile.profileRevision) {
        throw new ModbusTcpDeviceAdapterError("target_changed", "Modbus TCP connection changed before request dispatch");
      }
      beforeSend?.();
      return await transport.exchange(request);
    } finally {
      signal?.removeEventListener("abort", abort);
      transport.close();
    }
  }
}

function registerReadSchema(): JsonValue {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      transactionId: { type: "integer", minimum: 0, maximum: 65_535 },
      unitId: { type: "integer", minimum: 0, maximum: 255 },
      address: { type: "integer", minimum: 0, maximum: 65_535 },
      quantity: { type: "integer", minimum: 1, maximum: 125 },
    },
    required: ["transactionId", "address", "quantity"],
  };
}

function registerWriteSingleSchema(): JsonValue {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      transactionId: { type: "integer", minimum: 0, maximum: 65_535 },
      unitId: { type: "integer", minimum: 0, maximum: 255 },
      address: { type: "integer", minimum: 0, maximum: 65_535 },
      value: { type: "integer", minimum: 0, maximum: 65_535 },
    },
    required: ["transactionId", "address", "value"],
  };
}

function registerWriteMultipleSchema(): JsonValue {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      transactionId: { type: "integer", minimum: 0, maximum: 65_535 },
      unitId: { type: "integer", minimum: 0, maximum: 255 },
      address: { type: "integer", minimum: 0, maximum: 65_535 },
      values: { type: "array", minItems: 1, maxItems: 123, items: { type: "integer", minimum: 0, maximum: 65_535 } },
    },
    required: ["transactionId", "address", "values"],
  };
}

type ModbusOperation =
  | { readonly kind: "read_holding_registers"; readonly transactionId: number; readonly unitId: number; readonly address: number; readonly quantity: number; readonly request: ModbusTcpRequestIdentityV1 & { readonly data: Uint8Array } }
  | { readonly kind: "read_input_registers"; readonly transactionId: number; readonly unitId: number; readonly address: number; readonly quantity: number; readonly request: ModbusTcpRequestIdentityV1 & { readonly data: Uint8Array } }
  | { readonly kind: "write_single_register"; readonly transactionId: number; readonly unitId: number; readonly address: number; readonly value: number; readonly request: ModbusTcpRequestIdentityV1 & { readonly data: Uint8Array } }
  | { readonly kind: "write_multiple_registers"; readonly transactionId: number; readonly unitId: number; readonly address: number; readonly values: readonly number[]; readonly request: ModbusTcpRequestIdentityV1 & { readonly data: Uint8Array } };

function operationFor(capabilityId: string, args: Record<string, unknown>, defaultUnitId: number): ModbusOperation {
  const transactionId = numberValue(args.transactionId, "transactionId");
  const unitId = boundUnit(args.unitId, defaultUnitId);
  const address = numberValue(args.address, "address");
  if (capabilityId === readHoldingCapability.id || capabilityId === readInputCapability.id) {
    const quantity = boundedInteger(args.quantity, "quantity", 1, 125);
    const request = capabilityId === readHoldingCapability.id
      ? encodeReadHoldingRegistersRequest({ transactionId, unitId, address, quantity })
      : encodeReadInputRegistersRequest({ transactionId, unitId, address, quantity });
    return { kind: capabilityId === readHoldingCapability.id ? "read_holding_registers" : "read_input_registers", transactionId, unitId, address, quantity, request: requestIdentity(request) };
  }
  if (capabilityId === writeSingleCapability.id) {
    const value = boundedInteger(args.value, "value", 0, 65_535);
    return { kind: "write_single_register", transactionId, unitId, address, value, request: requestIdentity(encodeWriteSingleRegisterRequest({ transactionId, unitId, address, value })) };
  }
  if (capabilityId === writeMultipleCapability.id) {
    const values = boundedValues(args.values);
    return { kind: "write_multiple_registers", transactionId, unitId, address, values, request: requestIdentity(encodeWriteMultipleRegistersRequest({ transactionId, unitId, address, values })) };
  }
  throw new ModbusTcpDeviceAdapterError("unsupported_capability", "Modbus TCP capability is not supported");
}

function requestIdentity(frame: Uint8Array): ModbusTcpRequestIdentityV1 & { readonly data: Uint8Array } {
  return {
    transactionId: (frame[0]! << 8) | frame[1]!,
    unitId: frame[6]!,
    functionCode: frame[7]!,
    data: frame.slice(8),
  };
}

function expectedWriteValues(capabilityId: string, args: Record<string, unknown>): readonly number[] {
  if (capabilityId === writeSingleCapability.id) return [boundedInteger(args.value, "value", 0, 65_535)];
  if (capabilityId === writeMultipleCapability.id) return boundedValues(args.values);
  throw new ModbusTcpDeviceAdapterError("unsupported_capability", "read capability does not require write verification");
}

function objectInput(value: JsonValue): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new ModbusTcpDeviceAdapterError("invalid_request", "Modbus TCP action input must be an object");
  return value as Record<string, unknown>;
}

function boundedInteger(value: unknown, field: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) throw new ModbusTcpDeviceAdapterError("invalid_request", `${field} is invalid`);
  return value as number;
}

function numberValue(value: unknown, field: string): number { return boundedInteger(value, field, 0, 65_535); }
function boundUnit(value: unknown, selected: number): number {
  if (value !== undefined && value !== selected) {
    throw new ModbusTcpDeviceAdapterError("target_changed", "Modbus TCP Unit Identifier differs from the selected target");
  }
  return selected;
}
function boundedValues(value: unknown): readonly number[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 123) throw new ModbusTcpDeviceAdapterError("invalid_request", "values must contain between 1 and 123 registers");
  return value.map((entry, index) => boundedInteger(entry, `values[${index}]`, 0, 65_535));
}

function assertWriteBinding(profile: DeviceProfileV1, request: DeviceActionRequestV1, connection: ModbusTcpConnectionProfileV1): void {
  if (profile.device.id !== request.targetDeviceId || connection.connectionRevision !== request.approval?.connectionRevision
    || connection.profileRevision !== profile.profileRevision) {
    throw new ModbusTcpDeviceAdapterError("target_changed", "Modbus operation no longer targets the approved connection");
  }
}

function assertProfile(profile: DeviceProfileV1, adapterId: string, adapterVersion: string): void {
  if (profile.adapterId !== adapterId || profile.adapterVersion !== adapterVersion || profile.transports.length !== 1 || profile.transports[0] !== "tcp") throw new ModbusTcpDeviceAdapterError("target_changed", "device profile is not a Modbus TCP target");
}

function resolveConnectionRef(connectionRef: string, kind: ModbusTcpDeviceAdapterOptions["deviceKind"]): ModbusTcpConnectionProfileV1 {
  let url: URL;
  try { url = new URL(connectionRef); } catch { throw new ModbusTcpDeviceAdapterError("invalid_request", "Modbus TCP connection reference is invalid"); }
  if (url.protocol !== "modbus-tcp:") throw new ModbusTcpDeviceAdapterError("invalid_request", "Modbus TCP connection reference must use modbus-tcp://");
  const port = url.port ? Number(url.port) : 502;
  if (!url.hostname || !Number.isSafeInteger(port) || port < 1 || port > 65_535) throw new ModbusTcpDeviceAdapterError("invalid_request", "Modbus TCP connection reference is invalid");
  const unitId = url.searchParams.get("unitId") === null ? 1 : Number(url.searchParams.get("unitId"));
  if (!Number.isSafeInteger(unitId) || unitId < 0 || unitId > 255) throw new ModbusTcpDeviceAdapterError("invalid_request", "Modbus TCP unit id is invalid");
  return { schemaVersion: "1.0", host: url.hostname, port, unitId, profileRevision: `modbus:${digest(connectionRef).slice(0, 24)}`, connectionRevision: `connection:${digest(`${connectionRef}:${kind ?? "hardware"}`).slice(0, 24)}` };
}

function sameConnection(left: ModbusTcpConnectionProfileV1, right: ModbusTcpConnectionProfileV1): boolean {
  return left.host === right.host && left.port === right.port && left.unitId === right.unitId;
}

function observationId(request: DeviceActionRequestV1, capabilityId: string, frame: ModbusTcpFrameV1): string {
  const identity = [request.taskId, request.actionId, request.targetDeviceId, capabilityId, frame.unitId,
    frame.transactionId, frame.pdu.functionCode, Buffer.from(frame.pdu.data).toString("hex")];
  return `modbus-observation:${digest(JSON.stringify(identity)).slice(0, 32)}`;
}
function nextTransactionId(value: number): number { return value === 65_535 ? 0 : value + 1; }
function digest(value: string): string { return createHash("sha256").update(value).digest("hex"); }
