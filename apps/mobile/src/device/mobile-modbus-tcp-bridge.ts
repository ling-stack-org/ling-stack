import type {
  DeviceActionRequestV1,
  DeviceActionResultV1,
  DeviceVerificationResultV1,
  MobileConnectionStateV1,
  MobileTransportBindingV1,
} from "@ling-stack/contracts";
import {
  isDeviceActionResultV1,
  isDeviceVerificationResultV1,
  isMobileModbusTcpProfileV1,
} from "@ling-stack/contracts";
import type {
  MobileDeviceTransportBridge,
  MobileDeviceTransportBridgeFactory,
} from "./mobile-device-transport-bridge";

/**
 * Native mobile code owns the actual TCP socket and Modbus codec.  This
 * interface keeps that platform boundary typed while allowing the task
 * journal to remain identical on Mobile and PC.
 */
export interface MobileModbusTcpAdapter {
  connect(input: MobileModbusTcpConnectionV1): Promise<MobileModbusTcpConnectionResultV1>;
  execute(input: MobileModbusTcpExecuteInputV1): Promise<DeviceActionResultV1>;
  verify(input: MobileModbusTcpVerifyInputV1): Promise<DeviceVerificationResultV1>;
  disconnect(input: MobileModbusTcpConnectionV1): Promise<void>;
}

export interface MobileModbusTcpConnectionV1 {
  readonly transport: "lan" | "usb_ethernet";
  readonly targetDeviceId: string;
  readonly endpointRef: string;
  readonly connectionRevision: string;
  readonly host: string;
  readonly port: number;
  readonly unitId: number;
  readonly profileRevision: string;
}

export interface MobileModbusTcpConnectionResultV1 {
  readonly connectionRevision: string;
  readonly profileRevision: string;
  readonly detail?: string;
}

export interface MobileModbusTcpExecuteInputV1 extends MobileModbusTcpConnectionV1 {
  readonly action: DeviceActionRequestV1;
}

export interface MobileModbusTcpVerifyInputV1 extends MobileModbusTcpConnectionV1 {
  readonly action: DeviceActionRequestV1;
  readonly receipt: DeviceActionResultV1;
}

export type MobileModbusTcpBridgeErrorCodeV1 =
  | "invalid_binding"
  | "connection_failed"
  | "device_offline"
  | "target_changed";

export class MobileModbusTcpBridgeError extends Error {
  readonly code: MobileModbusTcpBridgeErrorCodeV1;

  constructor(code: MobileModbusTcpBridgeErrorCodeV1, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = "MobileModbusTcpBridgeError";
  }
}

export interface MobileModbusTcpBridgeOptionsV1 {
  readonly targetDeviceId: string;
  readonly adapter: MobileModbusTcpAdapter;
  readonly now?: () => string;
}

/**
 * A binding-fenced bridge for phone-owned Modbus TCP tasks.
 *
 * The bridge deliberately delegates socket and codec work to the injected
 * adapter.  It only enforces that every operation stays on the target,
 * endpoint, and connection revision that the Mobile journal approved.
 */
export class MobileModbusTcpBridge implements MobileDeviceTransportBridge {
  readonly #targetDeviceId: string;
  readonly #adapter: MobileModbusTcpAdapter;
  readonly #now: () => string;
  #connection?: MobileModbusTcpConnectionV1;

  constructor(options: MobileModbusTcpBridgeOptionsV1) {
    if (!options.targetDeviceId.trim()) throw new MobileModbusTcpBridgeError("invalid_binding", "target device id is required");
    this.#targetDeviceId = options.targetDeviceId;
    this.#adapter = options.adapter;
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  async connect(binding: MobileTransportBindingV1): Promise<MobileConnectionStateV1> {
    const connection = assertBinding(binding, this.#targetDeviceId);
    if (this.#connection && !sameConnection(this.#connection, connection)) {
      await this.#adapter.disconnect(this.#connection);
      this.#connection = undefined;
    }
    try {
      const result = await this.#adapter.connect(connection);
      if (result.connectionRevision !== connection.connectionRevision
        || result.profileRevision !== connection.profileRevision) {
        throw new MobileModbusTcpBridgeError("target_changed", "adapter connected with a different connection revision");
      }
      this.#connection = connection;
      return {
        state: "connected",
        connectionRevision: connection.connectionRevision,
        changedAt: this.#now(),
        ...(result.detail ? { redactedDetails: result.detail.slice(0, 1_024) } : {}),
      };
    } catch (error) {
      this.#connection = undefined;
      if (error instanceof MobileModbusTcpBridgeError) throw error;
      throw new MobileModbusTcpBridgeError("connection_failed", error instanceof Error ? error.message : String(error), { cause: error });
    }
  }

  async execute(action: DeviceActionRequestV1, binding: MobileTransportBindingV1): Promise<DeviceActionResultV1> {
    const connection = this.requireConnection(binding);
    if (action.targetDeviceId !== this.#targetDeviceId) {
      throw new MobileModbusTcpBridgeError("target_changed", "action target does not match the bound mobile target");
    }
    const result = await this.#adapter.execute({ ...connection, action });
    if (!isDeviceActionResultV1(result) || result.actionId !== action.actionId) {
      throw new MobileModbusTcpBridgeError("connection_failed", "Modbus adapter returned an invalid action receipt");
    }
    return result;
  }

  async verify(
    action: DeviceActionRequestV1,
    receipt: DeviceActionResultV1,
    binding: MobileTransportBindingV1,
  ): Promise<DeviceVerificationResultV1> {
    const connection = this.requireConnection(binding);
    if (action.targetDeviceId !== this.#targetDeviceId || receipt.actionId !== action.actionId) {
      throw new MobileModbusTcpBridgeError("target_changed", "verification is not bound to the current mobile target");
    }
    const result = await this.#adapter.verify({ ...connection, action, receipt });
    if (!isDeviceVerificationResultV1(result) || result.actionId !== action.actionId) {
      throw new MobileModbusTcpBridgeError("connection_failed", "Modbus adapter returned an invalid verification result");
    }
    return result;
  }

  async disconnect(binding: MobileTransportBindingV1): Promise<void> {
    const connection = assertBinding(binding, this.#targetDeviceId);
    if (!this.#connection) return;
    if (!sameConnection(this.#connection, connection)) {
      throw new MobileModbusTcpBridgeError("target_changed", "disconnect binding does not match the active connection");
    }
    const active = this.#connection;
    this.#connection = undefined;
    await this.#adapter.disconnect(active);
  }

  private requireConnection(binding: MobileTransportBindingV1): MobileModbusTcpConnectionV1 {
    const connection = assertBinding(binding, this.#targetDeviceId);
    if (!this.#connection) throw new MobileModbusTcpBridgeError("device_offline", "Modbus TCP bridge is not connected");
    if (!sameConnection(this.#connection, connection)) {
      throw new MobileModbusTcpBridgeError("target_changed", "operation binding does not match the active connection");
    }
    return connection;
  }
}

/** A factory for a fixed target; callers must create one per approved target. */
export class MobileModbusTcpBridgeFactory implements MobileDeviceTransportBridgeFactory {
  readonly #targetDeviceId: string;
  readonly #adapterFactory: (binding: MobileTransportBindingV1) => MobileModbusTcpAdapter;
  readonly #now?: () => string;

  constructor(options: {
    readonly targetDeviceId: string;
    readonly adapterFactory: (binding: MobileTransportBindingV1) => MobileModbusTcpAdapter;
    readonly now?: () => string;
  }) {
    if (!options.targetDeviceId.trim()) throw new MobileModbusTcpBridgeError("invalid_binding", "target device id is required");
    this.#targetDeviceId = options.targetDeviceId;
    this.#adapterFactory = options.adapterFactory;
    this.#now = options.now;
  }

  supports(binding: MobileTransportBindingV1): boolean {
    try {
      assertBinding(binding, this.#targetDeviceId);
      return true;
    } catch {
      return false;
    }
  }

  create(binding: MobileTransportBindingV1): MobileDeviceTransportBridge {
    assertBinding(binding, this.#targetDeviceId);
    return new MobileModbusTcpBridge({
      targetDeviceId: this.#targetDeviceId,
      adapter: this.#adapterFactory(binding),
      now: this.#now,
    });
  }
}

function assertBinding(binding: MobileTransportBindingV1, targetDeviceId: string): MobileModbusTcpConnectionV1 {
  if (binding.protocol !== "modbus_tcp" || (binding.transport !== "lan" && binding.transport !== "usb_ethernet")) {
    throw new MobileModbusTcpBridgeError("invalid_binding", "mobile Modbus TCP bridge requires LAN or USB Ethernet binding");
  }
  if (!binding.networkScoped) throw new MobileModbusTcpBridgeError("invalid_binding", "Modbus TCP binding must be network scoped");
  if (!targetDeviceId.trim() || !binding.endpointRef.trim() || !binding.connectionRevision.trim()) {
    throw new MobileModbusTcpBridgeError("invalid_binding", "mobile Modbus TCP binding is incomplete");
  }
  validateEndpointRef(binding.endpointRef);
  if (!isMobileModbusTcpProfileV1(binding.protocolProfile)) {
    throw new MobileModbusTcpBridgeError("invalid_binding", "mobile Modbus TCP binding requires a protocol profile");
  }
  const endpoint = new URL(binding.endpointRef);
  const expectedProtocol = binding.transport === "lan" ? "lan:" : "usb-ethernet:";
  if (endpoint.protocol !== expectedProtocol) {
    throw new MobileModbusTcpBridgeError("invalid_binding", "Modbus TCP endpoint scheme does not match the selected transport");
  }
  const endpointPort = endpoint.port ? Number(endpoint.port) : 502;
  if (binding.protocolProfile.host !== endpoint.hostname || binding.protocolProfile.port !== endpointPort) {
    throw new MobileModbusTcpBridgeError("invalid_binding", "Modbus TCP profile does not match the endpoint");
  }
  return {
    transport: binding.transport,
    targetDeviceId,
    endpointRef: binding.endpointRef,
    connectionRevision: binding.connectionRevision,
    host: binding.protocolProfile.host,
    port: binding.protocolProfile.port,
    unitId: binding.protocolProfile.unitId,
    profileRevision: binding.protocolProfile.profileRevision,
  };
}

function validateEndpointRef(endpointRef: string): void {
  let parsed: URL;
  try {
    parsed = new URL(endpointRef);
  } catch (error) {
    throw new MobileModbusTcpBridgeError("invalid_binding", "mobile Modbus TCP endpoint is invalid", { cause: error });
  }
  if (parsed.protocol !== "lan:" && parsed.protocol !== "usb-ethernet:") {
    throw new MobileModbusTcpBridgeError("invalid_binding", "mobile Modbus TCP endpoint uses an unsupported scheme");
  }
  if (!parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash
    || (parsed.pathname !== "" && parsed.pathname !== "/")) {
    throw new MobileModbusTcpBridgeError("invalid_binding", "mobile Modbus TCP endpoint must not contain credentials or paths");
  }
  if (parsed.port && (!Number.isSafeInteger(Number(parsed.port)) || Number(parsed.port) < 1 || Number(parsed.port) > 65_535)) {
    throw new MobileModbusTcpBridgeError("invalid_binding", "mobile Modbus TCP endpoint port is invalid");
  }
}

function sameConnection(left: MobileModbusTcpConnectionV1, right: MobileModbusTcpConnectionV1): boolean {
  return left.transport === right.transport
    && left.targetDeviceId === right.targetDeviceId
    && left.endpointRef === right.endpointRef
    && left.connectionRevision === right.connectionRevision
    && left.host === right.host
    && left.port === right.port
    && left.unitId === right.unitId
    && left.profileRevision === right.profileRevision;
}
