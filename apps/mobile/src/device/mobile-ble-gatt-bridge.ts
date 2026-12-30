import {
  isMobileBleGattProfileV1,
  isMobileBleGattServiceSnapshotV1,
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceVerificationResultV1,
  type MobileBleGattProfileV1,
  type MobileBleGattCharacteristicSnapshotV1,
  type MobileBleGattServiceSnapshotV1,
  type MobileConnectionStateV1,
  type MobileTransportBindingV1,
} from "@ling-stack/contracts";

import { mobileDeviceDigest } from "./mobile-device-digest.ts";
import type { MobileDeviceTransportBridge, MobileDeviceTransportBridgeFactory } from "./mobile-device-transport-bridge";

export interface MobileBleGattConnectionV1 {
  readonly targetDeviceId: string;
  readonly endpointRef: string;
  readonly connectionRevision: string;
  readonly profile: MobileBleGattProfileV1;
}

export interface MobileBleGattAdapter {
  connect(input: MobileBleGattConnectionV1): Promise<{ readonly handle: string; readonly connectionRevision: string; readonly profileRevision: string }>;
  discover(input: MobileBleGattConnectionV1): Promise<readonly MobileBleGattServiceSnapshotV1[]>;
  read(input: MobileBleGattConnectionV1 & { readonly serviceUuid: string; readonly characteristicUuid: string }): Promise<string>;
  write(input: MobileBleGattConnectionV1 & { readonly serviceUuid: string; readonly characteristicUuid: string; readonly payloadBase64: string; readonly withResponse: boolean }): Promise<void>;
  subscribe(input: MobileBleGattConnectionV1 & { readonly serviceUuid: string; readonly characteristicUuid: string }): Promise<void>;
  unsubscribe(input: MobileBleGattConnectionV1 & { readonly serviceUuid: string; readonly characteristicUuid: string }): Promise<void>;
  disconnect(input: MobileBleGattConnectionV1): Promise<void>;
}

export type MobileBleGattBridgeErrorCodeV1 = "invalid_binding" | "connection_failed" | "device_offline" | "target_changed" | "unsupported_capability";

export class MobileBleGattBridgeError extends Error {
  readonly code: MobileBleGattBridgeErrorCodeV1;
  constructor(code: MobileBleGattBridgeErrorCodeV1, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = "MobileBleGattBridgeError";
  }
}

export class MobileBleGattBridge implements MobileDeviceTransportBridge {
  readonly #targetDeviceId: string;
  readonly #adapter: MobileBleGattAdapter;
  readonly #now: () => string;
  #connection?: MobileBleGattConnectionV1;
  #discovery?: readonly MobileBleGattServiceSnapshotV1[];
  // Retain only the current operation's comparison value. A new link needs a new observation.
  #pending?: { readonly actionDigest: string; readonly receiptDigest: string; readonly valueBase64: string };

  constructor(options: { readonly targetDeviceId: string; readonly adapter: MobileBleGattAdapter; readonly now?: () => string }) {
    if (!options.targetDeviceId.trim()) throw new MobileBleGattBridgeError("invalid_binding", "target device id is required");
    this.#targetDeviceId = options.targetDeviceId;
    this.#adapter = options.adapter;
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  async connect(binding: MobileTransportBindingV1): Promise<MobileConnectionStateV1> {
    const connection = assertBinding(binding, this.#targetDeviceId);
    const previous = this.#connection;
    this.#pending = undefined;
    this.#connection = undefined;
    this.#discovery = undefined;
    if (previous) await this.#adapter.disconnect(previous);
    let nativeConnectionOpened = false;
    try {
      const result = await this.#adapter.connect(connection);
      nativeConnectionOpened = true;
      if (!result.handle.trim() || result.connectionRevision !== connection.connectionRevision
        || result.profileRevision !== connection.profile.profileRevision) {
        throw new MobileBleGattBridgeError("target_changed", "BLE adapter connected with a different binding revision");
      }
      this.#discovery = validateDiscovery(await this.#adapter.discover(connection), connection.profile);
      this.#connection = connection;
      return { state: "connected", connectionRevision: connection.connectionRevision, changedAt: this.#now() };
    } catch (error) {
      this.#connection = undefined;
      this.#discovery = undefined;
      if (nativeConnectionOpened) await this.#adapter.disconnect(connection);
      if (error instanceof MobileBleGattBridgeError) throw error;
      throw new MobileBleGattBridgeError("connection_failed", error instanceof Error ? error.message : String(error), { cause: error });
    }
  }

  async execute(action: DeviceActionRequestV1, binding: MobileTransportBindingV1): Promise<DeviceActionResultV1> {
    const connection = this.requireConnection(binding);
    const { profile } = connection;
    if (action.targetDeviceId !== this.#targetDeviceId || action.capabilitySnapshotId !== profile.profileRevision
      || action.capabilitySchemaVersion !== profile.schemaVersion) {
      throw new MobileBleGattBridgeError("target_changed", "action does not match the selected BLE target and profile");
    }
    if (action.capabilityId !== "ble.gatt.read" && action.capabilityId !== "ble.gatt.write") {
      throw new MobileBleGattBridgeError("unsupported_capability", `unsupported BLE capability ${action.capabilityId}`);
    }
    const input = objectInput(action.normalizedInput);
    if (!input) throw new MobileBleGattBridgeError("invalid_binding", "BLE action input must be an object");
    const serviceUuid = uuidInput(input.serviceUuid, profile.serviceUuid);
    const readUuid = uuidInput(undefined, profile.readCharacteristicUuid);
    this.requireDiscoveredCharacteristic(serviceUuid, readUuid, "read");
    const rule = objectInput(action.expectedVerification);
    if (action.expectedVerification != null && !rule) {
      throw new MobileBleGattBridgeError("invalid_binding", "BLE verification requires a readback rule");
    }
    uuidInput(rule?.serviceUuid, serviceUuid);
    uuidInput(rule?.characteristicUuid, readUuid);
    const expected = rule ? validateBleGattValue(rule.valueBase64) : undefined;
    const startedAt = this.#now();
    const actionDigest = mobileDeviceDigest(action);
    this.#pending = undefined;
    let valueBase64: string;
    try {
      if (action.capabilityId === "ble.gatt.read") {
        const characteristicUuid = uuidInput(input.characteristicUuid, readUuid);
        valueBase64 = validateBleGattValue(await this.#adapter.read({ ...connection, serviceUuid, characteristicUuid }));
      } else {
        const characteristicUuid = uuidInput(input.characteristicUuid, profile.writeCharacteristicUuid);
        valueBase64 = validateBleGattValue(input.payloadBase64, profile.maxWriteBytes);
        if (expected !== valueBase64) {
          throw new MobileBleGattBridgeError("invalid_binding", "BLE write requires a matching readback rule");
        }
        if (input.withResponse !== undefined && input.withResponse !== profile.writeWithResponse) {
          throw new MobileBleGattBridgeError("invalid_binding", "BLE write acknowledgement differs from the selected profile");
        }
        this.requireDiscoveredCharacteristic(serviceUuid, characteristicUuid, profile.writeWithResponse ? "write" : "write_without_response");
        await this.#adapter.write({ ...connection, serviceUuid, characteristicUuid, payloadBase64: valueBase64, withResponse: profile.writeWithResponse });
      }
    } catch (error) {
      if (error instanceof MobileBleGattBridgeError) throw error;
      throw new MobileBleGattBridgeError("connection_failed", error instanceof Error ? error.message : String(error), { cause: error });
    }
    if (this.#connection !== connection) throw new MobileBleGattBridgeError("target_changed", "BLE link changed during execution");
    const receipt: DeviceActionResultV1 = {
      actionId: action.actionId, status: "completed", startedAt, finishedAt: this.#now(),
      observationIds: [observationId(action.actionId, valueBase64)],
    };
    this.#pending = { actionDigest, receiptDigest: mobileDeviceDigest(receipt), valueBase64 };
    return receipt;
  }

  async verify(action: DeviceActionRequestV1, receipt: DeviceActionResultV1, binding: MobileTransportBindingV1): Promise<DeviceVerificationResultV1> {
    const connection = this.requireConnection(binding);
    const pending = this.#pending;
    if (!pending || receipt.status !== "completed" || pending.actionDigest !== mobileDeviceDigest(action)
      || pending.receiptDigest !== mobileDeviceDigest(receipt)) {
      throw new MobileBleGattBridgeError("target_changed", "BLE verification requires the current action and its completed receipt");
    }
    this.#pending = undefined;
    const { serviceUuid } = connection.profile;
    const characteristicUuid = uuidInput(undefined, connection.profile.readCharacteristicUuid);
    this.requireDiscoveredCharacteristic(serviceUuid, characteristicUuid, "read");
    const expected = objectInput(action.expectedVerification)?.valueBase64;
    const rule = { serviceUuid, characteristicUuid, ...(typeof expected === "string" ? { valueBase64: expected } : { comparison: "repeat_read" }) };
    let actual: string;
    try {
      actual = validateBleGattValue(await this.#adapter.read({ ...connection, serviceUuid, characteristicUuid }));
    } catch (error) {
      return { actionId: action.actionId, status: "not_evaluable", rule, observationIds: [], checkedAt: this.#now(),
        reason: error instanceof Error ? error.message.slice(0, 512) : String(error).slice(0, 512) };
    }
    if (this.#connection !== connection) throw new MobileBleGattBridgeError("target_changed", "BLE link changed during readback");
    const matches = actual === pending.valueBase64 && (expected === undefined || actual === expected);
    return {
      actionId: action.actionId, status: matches ? "verified" : "failed", rule,
      observationIds: [observationId(`${action.actionId}:readback`, actual)], checkedAt: this.#now(),
      ...(matches ? {} : { reason: "BLE readback value does not match the expected value" }),
    };
  }

  async disconnect(binding: MobileTransportBindingV1): Promise<void> {
    const connection = assertBinding(binding, this.#targetDeviceId);
    if (!this.#connection) return;
    if (!sameConnection(this.#connection, connection)) throw new MobileBleGattBridgeError("target_changed", "disconnect binding does not match the active BLE connection");
    const active = this.#connection;
    this.#pending = undefined;
    this.#connection = undefined;
    this.#discovery = undefined;
    await this.#adapter.disconnect(active);
  }

  async discover(binding: MobileTransportBindingV1): Promise<readonly MobileBleGattServiceSnapshotV1[]> {
    const connection = this.requireConnection(binding);
    const discovery = validateDiscovery(await this.#adapter.discover(connection), connection.profile);
    if (this.#connection !== connection) throw new MobileBleGattBridgeError("target_changed", "BLE link changed during discovery");
    this.#discovery = discovery;
    return discovery;
  }

  async subscribe(binding: MobileTransportBindingV1, serviceUuid?: string, characteristicUuid?: string): Promise<void> {
    const connection = this.requireConnection(binding);
    const selectedServiceUuid = uuidInput(serviceUuid, connection.profile.serviceUuid);
    const selectedCharacteristicUuid = uuidInput(characteristicUuid, connection.profile.notifyCharacteristicUuid);
    this.requireDiscoveredCharacteristic(selectedServiceUuid, selectedCharacteristicUuid, "notify");
    await this.#adapter.subscribe({
      ...connection,
      serviceUuid: selectedServiceUuid,
      characteristicUuid: selectedCharacteristicUuid,
    });
  }

  async unsubscribe(binding: MobileTransportBindingV1, serviceUuid?: string, characteristicUuid?: string): Promise<void> {
    const connection = this.requireConnection(binding);
    const selectedServiceUuid = uuidInput(serviceUuid, connection.profile.serviceUuid);
    const selectedCharacteristicUuid = uuidInput(characteristicUuid, connection.profile.notifyCharacteristicUuid);
    this.requireDiscoveredCharacteristic(selectedServiceUuid, selectedCharacteristicUuid, "notify");
    await this.#adapter.unsubscribe({
      ...connection,
      serviceUuid: selectedServiceUuid,
      characteristicUuid: selectedCharacteristicUuid,
    });
  }

  private requireConnection(binding: MobileTransportBindingV1): MobileBleGattConnectionV1 {
    const connection = assertBinding(binding, this.#targetDeviceId);
    if (!this.#connection) throw new MobileBleGattBridgeError("device_offline", "BLE bridge is not connected");
    if (!sameConnection(this.#connection, connection)) throw new MobileBleGattBridgeError("target_changed", "BLE operation binding does not match the active connection");
    return this.#connection;
  }

  private requireDiscoveredCharacteristic(
    serviceUuid: string,
    characteristicUuid: string,
    property: MobileBleGattCharacteristicSnapshotV1["properties"][number],
  ): void {
    const service = this.#discovery?.find(item => expandedUuid(item.uuid) === expandedUuid(serviceUuid));
    const characteristic = service?.characteristics.find(item => expandedUuid(item.uuid) === expandedUuid(characteristicUuid));
    if (!characteristic || !characteristic.properties.includes(property)) {
      throw new MobileBleGattBridgeError("unsupported_capability", `BLE characteristic ${characteristicUuid} does not support ${property}`);
    }
  }
}

export class MobileBleGattBridgeFactory implements MobileDeviceTransportBridgeFactory {
  readonly #targetDeviceId: string;
  readonly #adapterFactory: (binding: MobileTransportBindingV1) => MobileBleGattAdapter;
  readonly #now?: () => string;
  constructor(options: { readonly targetDeviceId: string; readonly adapterFactory: (binding: MobileTransportBindingV1) => MobileBleGattAdapter; readonly now?: () => string }) {
    if (!options.targetDeviceId.trim()) throw new MobileBleGattBridgeError("invalid_binding", "target device id is required");
    this.#targetDeviceId = options.targetDeviceId;
    this.#adapterFactory = options.adapterFactory;
    this.#now = options.now;
  }
  supports(binding: MobileTransportBindingV1): boolean { try { assertBinding(binding, this.#targetDeviceId); return true; } catch { return false; } }
  create(binding: MobileTransportBindingV1): MobileDeviceTransportBridge {
    assertBinding(binding, this.#targetDeviceId);
    return new MobileBleGattBridge({ targetDeviceId: this.#targetDeviceId, adapter: this.#adapterFactory(binding), now: this.#now });
  }
}

function assertBinding(binding: MobileTransportBindingV1, targetDeviceId: string): MobileBleGattConnectionV1 {
  if (binding.transport !== "ble_gatt" || binding.protocol !== "ble_gatt") throw new MobileBleGattBridgeError("invalid_binding", "BLE bridge requires a BLE GATT binding");
  if (!targetDeviceId.trim() || !binding.endpointRef.trim() || !binding.connectionRevision.trim()) throw new MobileBleGattBridgeError("invalid_binding", "BLE binding is incomplete");
  if (!binding.requiresOsPermission || !binding.requiresTargetAuthorization || binding.networkScoped) throw new MobileBleGattBridgeError("invalid_binding", "BLE binding must require OS and target authorization and remain local");
  if (!isMobileBleGattProfileV1(binding.protocolProfile)) throw new MobileBleGattBridgeError("invalid_binding", "BLE binding requires a valid GATT profile");
  const peripheralRef = binding.endpointRef.startsWith("ble://") ? binding.endpointRef.slice("ble://".length) : "";
  if (!peripheralRef || peripheralRef.includes("/") || peripheralRef.includes("?") || peripheralRef.includes("#") || peripheralRef.includes("@") || peripheralRef !== binding.protocolProfile.peripheralId) throw new MobileBleGattBridgeError("invalid_binding", "BLE endpoint must match the profile peripheral id");
  return { targetDeviceId, endpointRef: binding.endpointRef, connectionRevision: binding.connectionRevision, profile: Object.freeze({ ...binding.protocolProfile }) };
}

function sameConnection(left: MobileBleGattConnectionV1, right: MobileBleGattConnectionV1): boolean {
  const a = left.profile;
  const b = right.profile;
  return left.targetDeviceId === right.targetDeviceId && left.endpointRef === right.endpointRef
    && left.connectionRevision === right.connectionRevision && a.profileRevision === b.profileRevision
    && a.peripheralId === b.peripheralId && a.serviceUuid === b.serviceUuid
    && a.readCharacteristicUuid === b.readCharacteristicUuid && a.writeCharacteristicUuid === b.writeCharacteristicUuid
    && a.notifyCharacteristicUuid === b.notifyCharacteristicUuid && a.writeWithResponse === b.writeWithResponse
    && a.maxWriteBytes === b.maxWriteBytes;
}

function validateDiscovery(
  discovery: readonly MobileBleGattServiceSnapshotV1[],
  profile: MobileBleGattProfileV1,
): readonly MobileBleGattServiceSnapshotV1[] {
  if (!Array.isArray(discovery) || !discovery.every(isMobileBleGattServiceSnapshotV1)) {
    throw new MobileBleGattBridgeError("connection_failed", "BLE discovery returned an invalid service snapshot");
  }
  const serviceUuids = new Set<string>();
  for (const service of discovery) {
    const serviceUuid = expandedUuid(service.uuid);
    if (serviceUuids.has(serviceUuid)) throw new MobileBleGattBridgeError("connection_failed", "BLE discovery returned duplicate services");
    serviceUuids.add(serviceUuid);
    const characteristicUuids = new Set<string>();
    for (const characteristic of service.characteristics) {
      const characteristicUuid = expandedUuid(characteristic.uuid);
      if (characteristicUuids.has(characteristicUuid)) throw new MobileBleGattBridgeError("connection_failed", "BLE discovery returned duplicate characteristics");
      characteristicUuids.add(characteristicUuid);
    }
  }
  const selectedService = discovery.find(service => expandedUuid(service.uuid) === expandedUuid(profile.serviceUuid));
  if (!selectedService) throw new MobileBleGattBridgeError("connection_failed", "BLE discovery did not return the approved service");
  assertProfileCharacteristic(selectedService, profile.readCharacteristicUuid, "read");
  assertProfileCharacteristic(selectedService, profile.writeCharacteristicUuid, profile.writeWithResponse ? "write" : "write_without_response");
  assertProfileCharacteristic(selectedService, profile.notifyCharacteristicUuid, "notify");
  return discovery;
}

function assertProfileCharacteristic(
  service: MobileBleGattServiceSnapshotV1,
  uuid: string | undefined,
  property: MobileBleGattCharacteristicSnapshotV1["properties"][number],
): void {
  if (uuid === undefined) return;
  const characteristic = service.characteristics.find(item => expandedUuid(item.uuid) === expandedUuid(uuid));
  if (!characteristic || !characteristic.properties.includes(property)) {
    throw new MobileBleGattBridgeError("connection_failed", `BLE discovery does not satisfy the approved ${property} characteristic`);
  }
}

function objectInput(value: unknown): Record<string, unknown> | undefined { return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined; }
function uuidInput(value: unknown, selected: string | undefined): string {
  if (!selected || (value !== undefined && (typeof value !== "string" || expandedUuid(value) !== expandedUuid(selected)))) {
    throw new MobileBleGattBridgeError("invalid_binding", "BLE UUID differs from the selected profile");
  }
  return selected;
}

function expandedUuid(value: string): string {
  const uuid = value.toLowerCase();
  return /^[0-9a-f]{4}$|^[0-9a-f]{8}$/u.test(uuid) ? `${uuid.padStart(8, "0")}-0000-1000-8000-00805f9b34fb` : uuid;
}

export function validateBleGattValue(value: unknown, maxBytes = 512): string {
  // GATT attribute values are at most 512 bytes. Require zero pad bits for byte-for-byte comparisons.
  if (typeof value !== "string" || value.length === 0 || value.length > 684 || decodedLength(value) > Math.min(maxBytes, 512)
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/][AQgw]==|[A-Za-z0-9+/]{2}[AEIMQUYcgkosw048]=)?$/u.test(value)) {
    throw new MobileBleGattBridgeError("invalid_binding", `BLE payload must be canonical Base64 for 1–${Math.min(maxBytes, 512)} bytes`);
  }
  return value;
}
function decodedLength(value: string): number { const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0; return (value.length / 4) * 3 - padding; }
function observationId(actionId: string, valueBase64: string): string { let hash = 2_166_136_261; for (const byte of new TextEncoder().encode(valueBase64)) hash = Math.imul(hash ^ byte, 16_777_619) >>> 0; return `mobile-ble-observation:${actionId}:${hash.toString(16).padStart(8, "0")}`; }
