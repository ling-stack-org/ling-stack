import type {
  DeviceActionRequestV1,
  DeviceActionResultV1,
  DeviceVerificationResultV1,
  MobileBacnetIpProfileV1,
  MobileCoapProfileV1,
  MobileConnectionStateV1,
  MobileTransportBindingV1,
} from "@ling-stack/contracts";
import {
  isDeviceActionResultV1,
  isDeviceVerificationResultV1,
  isMobileBacnetIpProfileV1,
  isMobileCoapProfileV1,
} from "@ling-stack/contracts";
import type {
  MobileDeviceTransportBridge,
  MobileDeviceTransportBridgeFactory,
} from "./mobile-device-transport-bridge";

export type MobileUdpProtocolV1 = "bacnet_ip" | "coap";

export interface MobileBacnetCoapConnectionV1 {
  readonly transport: "lan" | "usb_ethernet";
  readonly targetDeviceId: string;
  readonly endpointRef: string;
  readonly connectionRevision: string;
  readonly protocol: MobileUdpProtocolV1;
  readonly host: string;
  readonly port: number;
  readonly profile: MobileBacnetIpProfileV1 | MobileCoapProfileV1;
}

export interface MobileBacnetCoapAdapter {
  connect(input: MobileBacnetCoapConnectionV1): Promise<{
    readonly connectionRevision: string;
    readonly profileRevision: string;
    readonly detail?: string;
  }>;
  execute(input: {
    readonly connection: MobileBacnetCoapConnectionV1;
    readonly action: DeviceActionRequestV1;
  }): Promise<DeviceActionResultV1>;
  verify(input: {
    readonly connection: MobileBacnetCoapConnectionV1;
    readonly action: DeviceActionRequestV1;
    readonly receipt: DeviceActionResultV1;
  }): Promise<DeviceVerificationResultV1>;
  disconnect(input: MobileBacnetCoapConnectionV1): Promise<void>;
}

export type MobileBacnetCoapBridgeErrorCodeV1 =
  | "invalid_binding"
  | "connection_failed"
  | "device_offline"
  | "target_changed";

export class MobileBacnetCoapBridgeError extends Error {
  readonly code: MobileBacnetCoapBridgeErrorCodeV1;

  constructor(code: MobileBacnetCoapBridgeErrorCodeV1, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = "MobileBacnetCoapBridgeError";
  }
}

export class MobileBacnetCoapBridge implements MobileDeviceTransportBridge {
  readonly #targetDeviceId: string;
  readonly #adapter: MobileBacnetCoapAdapter;
  readonly #now: () => string;
  #connection?: MobileBacnetCoapConnectionV1;

  constructor(options: {
    readonly targetDeviceId: string;
    readonly adapter: MobileBacnetCoapAdapter;
    readonly now?: () => string;
  }) {
    if (!options.targetDeviceId.trim()) {
      throw new MobileBacnetCoapBridgeError("invalid_binding", "target device id is required");
    }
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
        || result.profileRevision !== connection.profile.profileRevision) {
        throw new MobileBacnetCoapBridgeError("target_changed", "adapter connected with a different binding revision");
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
      if (error instanceof MobileBacnetCoapBridgeError) throw error;
      throw new MobileBacnetCoapBridgeError("connection_failed", error instanceof Error ? error.message : String(error), { cause: error });
    }
  }

  async execute(action: DeviceActionRequestV1, binding: MobileTransportBindingV1): Promise<DeviceActionResultV1> {
    const connection = this.requireConnection(binding);
    if (action.targetDeviceId !== this.#targetDeviceId) {
      throw new MobileBacnetCoapBridgeError("target_changed", "action target does not match the bound mobile target");
    }
    assertMobileUdpRead(connection, action);
    try {
      const result = await this.#adapter.execute({ connection, action });
      if (!isDeviceActionResultV1(result) || result.actionId !== action.actionId) {
        throw new MobileBacnetCoapBridgeError("connection_failed", "UDP adapter returned an invalid action receipt");
      }
      return result;
    } catch (error) {
      if (error instanceof MobileBacnetCoapBridgeError) throw error;
      throw new MobileBacnetCoapBridgeError("connection_failed", error instanceof Error ? error.message : String(error), { cause: error });
    }
  }

  async verify(
    action: DeviceActionRequestV1,
    receipt: DeviceActionResultV1,
    binding: MobileTransportBindingV1,
  ): Promise<DeviceVerificationResultV1> {
    const connection = this.requireConnection(binding);
    if (action.targetDeviceId !== this.#targetDeviceId || receipt.actionId !== action.actionId) {
      throw new MobileBacnetCoapBridgeError("target_changed", "verification is not bound to the current mobile target");
    }
    assertMobileUdpRead(connection, action);
    try {
      const result = await this.#adapter.verify({ connection, action, receipt });
      if (!isDeviceVerificationResultV1(result) || result.actionId !== action.actionId) {
        throw new MobileBacnetCoapBridgeError("connection_failed", "UDP adapter returned an invalid verification result");
      }
      return result;
    } catch (error) {
      if (error instanceof MobileBacnetCoapBridgeError) throw error;
      throw new MobileBacnetCoapBridgeError("connection_failed", error instanceof Error ? error.message : String(error), { cause: error });
    }
  }

  async disconnect(binding: MobileTransportBindingV1): Promise<void> {
    const connection = assertBinding(binding, this.#targetDeviceId);
    if (!this.#connection) return;
    if (!sameConnection(this.#connection, connection)) {
      throw new MobileBacnetCoapBridgeError("target_changed", "disconnect binding does not match the active connection");
    }
    const active = this.#connection;
    this.#connection = undefined;
    await this.#adapter.disconnect(active);
  }

  private requireConnection(binding: MobileTransportBindingV1): MobileBacnetCoapConnectionV1 {
    const connection = assertBinding(binding, this.#targetDeviceId);
    if (!this.#connection) throw new MobileBacnetCoapBridgeError("device_offline", "UDP bridge is not connected");
    if (!sameConnection(this.#connection, connection)) {
      throw new MobileBacnetCoapBridgeError("target_changed", "operation binding does not match the active connection");
    }
    return connection;
  }
}

export class MobileBacnetCoapBridgeFactory implements MobileDeviceTransportBridgeFactory {
  readonly #targetDeviceId: string;
  readonly #adapterFactory: (binding: MobileTransportBindingV1) => MobileBacnetCoapAdapter;
  readonly #now?: () => string;

  constructor(options: {
    readonly targetDeviceId: string;
    readonly adapterFactory: (binding: MobileTransportBindingV1) => MobileBacnetCoapAdapter;
    readonly now?: () => string;
  }) {
    if (!options.targetDeviceId.trim()) {
      throw new MobileBacnetCoapBridgeError("invalid_binding", "target device id is required");
    }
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
    return new MobileBacnetCoapBridge({
      targetDeviceId: this.#targetDeviceId,
      adapter: this.#adapterFactory(binding),
      now: this.#now,
    });
  }
}

function assertBinding(binding: MobileTransportBindingV1, targetDeviceId: string): MobileBacnetCoapConnectionV1 {
  if ((binding.transport !== "lan" && binding.transport !== "usb_ethernet")
    || (binding.protocol !== "bacnet_ip" && binding.protocol !== "coap")) {
    throw new MobileBacnetCoapBridgeError("invalid_binding", "Mobile UDP bridge requires BACnet/IP or CoAP over LAN or USB Ethernet");
  }
  if (!binding.networkScoped || !targetDeviceId.trim() || !binding.endpointRef.trim() || !binding.connectionRevision.trim()) {
    throw new MobileBacnetCoapBridgeError("invalid_binding", "Mobile UDP binding is incomplete or not network scoped");
  }
  let profile: MobileBacnetIpProfileV1 | MobileCoapProfileV1;
  if (binding.protocol === "bacnet_ip") {
    if (!isMobileBacnetIpProfileV1(binding.protocolProfile)) {
      throw new MobileBacnetCoapBridgeError("invalid_binding", "BACnet/IP binding requires a protocol profile");
    }
    profile = binding.protocolProfile;
  } else {
    if (!isMobileCoapProfileV1(binding.protocolProfile) || binding.protocolProfile.method !== "get"
      || !isMobileCoapResourcePath(binding.protocolProfile.path)) {
      throw new MobileBacnetCoapBridgeError("invalid_binding", "CoAP reads require a GET resource profile");
    }
    profile = binding.protocolProfile;
  }
  validateEndpointRef(binding.endpointRef, binding.protocol, binding.transport);
  const endpoint = new URL(binding.endpointRef);
  if (profile.host !== endpoint.hostname || profile.port !== Number(endpoint.port || (binding.protocol === "bacnet_ip" ? 47808 : 5683))) {
    throw new MobileBacnetCoapBridgeError("invalid_binding", "UDP profile does not match the endpoint");
  }
  return {
    transport: binding.transport,
    targetDeviceId,
    endpointRef: binding.endpointRef,
    connectionRevision: binding.connectionRevision,
    protocol: binding.protocol,
    host: profile.host,
    port: profile.port,
    profile: { ...profile },
  };
}

/** Accept a resource path without a query, fragment or relative path navigation. */
export function isMobileCoapResourcePath(path: string): boolean {
  return path.length <= 1024 && path.startsWith("/") && !/[?#\s\u0000-\u001f\u007f]/u.test(path)
    && !path.split("/").some(segment => segment === "." || segment === "..");
}

export function assertMobileUdpRead(connection: MobileBacnetCoapConnectionV1, action: DeviceActionRequestV1): void {
  const profile = connection.profile;
  const input = action.normalizedInput;
  if (action.targetDeviceId !== connection.targetDeviceId || action.capabilitySnapshotId !== profile.profileRevision
    || action.capabilitySchemaVersion !== "1.0" || action.expectedVerification != null
    || !input || typeof input !== "object" || Array.isArray(input)) {
    throw new MobileBacnetCoapBridgeError("target_changed", "UDP read does not match the approved profile or verification rule");
  }
  if (connection.protocol === "bacnet_ip" && "invokeId" in profile && action.capabilityId === "bacnet.read_property") {
    const { invokeId, objectType, objectInstance, propertyId } = profile;
    const point: Record<string, number> = { invokeId, objectType, objectInstance, propertyId };
    if (Object.entries(input).every(([key, value]) => Object.hasOwn(point, key) && point[key] === value)) return;
  }
  if (connection.protocol === "coap" && "method" in profile && profile.method === "get" && action.capabilityId === "coap.get"
    && isMobileCoapResourcePath(profile.path) && Object.keys(input).every(key => key === "messageId" || key === "tokenBase64")
    && (!("messageId" in input) || (typeof input.messageId === "number" && Number.isInteger(input.messageId)
      && input.messageId >= 0 && input.messageId <= 65535))
    && (!("tokenBase64" in input) || (typeof input.tokenBase64 === "string" && input.tokenBase64.length <= 12))) return;
  throw new MobileBacnetCoapBridgeError("target_changed", "only the selected BACnet property or CoAP GET resource can be read");
}

function validateEndpointRef(endpointRef: string, protocol: MobileUdpProtocolV1, transport: "lan" | "usb_ethernet"): void {
  let parsed: URL;
  try {
    parsed = new URL(endpointRef);
  } catch (error) {
    throw new MobileBacnetCoapBridgeError("invalid_binding", "UDP endpoint is invalid", { cause: error });
  }
  const accepted = transport === "usb_ethernet"
    ? ["usb-ethernet:"]
    : protocol === "bacnet_ip" ? ["bacnet-ip:", "udp:"] : ["coap:", "udp:"];
  if (!accepted.includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password
    || (parsed.pathname !== "" && parsed.pathname !== "/") || parsed.search || parsed.hash) {
    throw new MobileBacnetCoapBridgeError("invalid_binding", "UDP endpoint must omit credentials, paths and query parameters");
  }
  if (parsed.port && (!Number.isSafeInteger(Number(parsed.port)) || Number(parsed.port) < 1 || Number(parsed.port) > 65_535)) {
    throw new MobileBacnetCoapBridgeError("invalid_binding", "UDP endpoint port is invalid");
  }
}

function sameConnection(left: MobileBacnetCoapConnectionV1, right: MobileBacnetCoapConnectionV1): boolean {
  return left.transport === right.transport && left.targetDeviceId === right.targetDeviceId
    && left.endpointRef === right.endpointRef
    && left.connectionRevision === right.connectionRevision
    && left.protocol === right.protocol
    && left.host === right.host
    && left.port === right.port
    && left.profile.profileRevision === right.profile.profileRevision
    && ("invokeId" in left.profile
      ? "invokeId" in right.profile && left.profile.invokeId === right.profile.invokeId
        && left.profile.objectType === right.profile.objectType && left.profile.objectInstance === right.profile.objectInstance
        && left.profile.propertyId === right.profile.propertyId
      : "method" in right.profile && left.profile.method === right.profile.method
        && left.profile.path === right.profile.path && left.profile.query === right.profile.query);
}
