import {
  isDeviceActionResultV1,
  isDeviceVerificationResultV1,
  isMqttDeviceCommandBindingV1,
  isMqttDeviceCommandObservationV1,
  isMqttDeviceCommandPublishReceiptV1,
  isMqttDeviceCommandRequestV1,
  isMobileMqttProfileV1,
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceVerificationResultV1,
  type JsonValue,
  type MobileConnectionStateV1,
  type MobileMqttProfileV1,
  type MobileTransportBindingV1,
  type MqttDeviceCommandObservationV1,
  type MqttDeviceCommandPublishReceiptV1,
} from "@ling-stack/contracts";

import type {
  MobileDeviceTransportBridge,
  MobileDeviceTransportBridgeFactory,
} from "./mobile-device-transport-bridge";

export interface MobileMqttCommandConnectionV1 {
  readonly transport: "lan" | "usb_ethernet";
  readonly targetDeviceId: string;
  readonly ownerId: string;
  readonly endpointRef: string;
  readonly connectionRevision: string;
  readonly profile: MobileMqttProfileV1;
}

export interface MobileMqttCommandPublishInputV1 extends MobileMqttCommandConnectionV1 {
  readonly topic: string;
  readonly payload: JsonValue;
}

export interface MobileMqttCommandObservationInputV1 extends MobileMqttCommandConnectionV1 {
  readonly topic: string;
  readonly afterObservedAt: string;
  readonly deadlineAt: string;
}

export interface MobileMqttCommandPublisherV1 {
  publish(input: MobileMqttCommandPublishInputV1): Promise<MqttDeviceCommandPublishReceiptV1>;
}

export interface MobileMqttCommandObservationSourceV1 {
  waitForObservation(input: MobileMqttCommandObservationInputV1): Promise<MqttDeviceCommandObservationV1 | undefined>;
}

/**
 * The native boundary deliberately exposes only typed MQTT operations. The
 * platform adapter owns broker sockets, TLS, credentials and subscriptions.
 */
export interface MobileMqttCommandAdapter extends MobileMqttCommandPublisherV1, MobileMqttCommandObservationSourceV1 {
  connect(input: MobileMqttCommandConnectionV1): Promise<{
    readonly connectionRevision: string;
    readonly profileRevision: string;
    readonly detail?: string;
  }>;
  disconnect(input: MobileMqttCommandConnectionV1): Promise<void>;
}

export type MobileMqttCommandBridgeErrorCodeV1 =
  | "invalid_binding"
  | "connection_failed"
  | "device_offline"
  | "target_changed";

export class MobileMqttCommandBridgeError extends Error {
  readonly code: MobileMqttCommandBridgeErrorCodeV1;

  constructor(code: MobileMqttCommandBridgeErrorCodeV1, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = "MobileMqttCommandBridgeError";
  }
}

export class MobileMqttCommandBridge implements MobileDeviceTransportBridge {
  readonly #targetDeviceId: string;
  readonly #ownerId: string;
  readonly #adapter: MobileMqttCommandAdapter;
  readonly #now: () => string;
  #connection?: MobileMqttCommandConnectionV1;

  constructor(options: {
    readonly targetDeviceId: string;
    readonly ownerId: string;
    readonly adapter: MobileMqttCommandAdapter;
    readonly now?: () => string;
  }) {
    if (!options.targetDeviceId.trim() || !options.ownerId.trim()) {
      throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT target and owner are required");
    }
    this.#targetDeviceId = options.targetDeviceId;
    this.#ownerId = options.ownerId;
    this.#adapter = options.adapter;
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  async connect(binding: MobileTransportBindingV1): Promise<MobileConnectionStateV1> {
    const connection = assertBinding(binding, this.#targetDeviceId, this.#ownerId);
    if (this.#connection && !sameConnection(this.#connection, connection)) {
      await this.#adapter.disconnect(this.#connection);
      this.#connection = undefined;
    }
    try {
      const result = await this.#adapter.connect(connection);
      if (result.connectionRevision !== connection.connectionRevision
        || result.profileRevision !== connection.profile.profileRevision) {
        throw new MobileMqttCommandBridgeError("target_changed", "MQTT adapter connected with a different binding revision");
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
      if (error instanceof MobileMqttCommandBridgeError) throw error;
      throw new MobileMqttCommandBridgeError("connection_failed", errorMessage(error), { cause: error });
    }
  }

  async execute(action: DeviceActionRequestV1, binding: MobileTransportBindingV1): Promise<DeviceActionResultV1> {
    const connection = this.requireConnection(binding);
    if (action.targetDeviceId !== this.#targetDeviceId) {
      throw new MobileMqttCommandBridgeError("target_changed", "MQTT action target does not match the bound mobile target");
    }
    if (action.capabilityId !== connection.profile.capabilityId) {
      throw new MobileMqttCommandBridgeError("target_changed", "MQTT action capability does not match the selected profile");
    }
    const startedAt = this.#now();
    const payload = action.normalizedInput;
    if (readPath(payload, connection.profile.commandValuePath) === undefined) {
      throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT command payload misses the selected value path");
    }
    const deadlineAt = new Date(Date.parse(startedAt) + connection.profile.timeoutMs).toISOString();
    const commandBinding = {
      schemaVersion: "1.0" as const,
      bindingId: `${this.#targetDeviceId}:${connection.connectionRevision}:${connection.profile.profileRevision}`,
      targetDeviceId: this.#targetDeviceId,
      capabilityId: connection.profile.capabilityId,
      commandTopic: connection.profile.commandTopic,
      stateTopic: connection.profile.stateTopic,
      commandValuePath: connection.profile.commandValuePath,
      stateValuePath: connection.profile.stateValuePath,
      connectionRevision: connection.connectionRevision,
      freshnessTtlMs: connection.profile.freshnessTtlMs,
    };
    const request = {
      schemaVersion: "1.0" as const,
      commandId: action.actionId,
      dispatchId: action.idempotencyKey,
      bindingId: commandBinding.bindingId,
      targetDeviceId: this.#targetDeviceId,
      ownerKind: "mobile" as const,
      ownerId: connection.ownerId,
      connectionRevision: connection.connectionRevision,
      payload,
      requestedAt: startedAt,
      deadlineAt,
    };
    if (!isMqttDeviceCommandBindingV1(commandBinding) || !isMqttDeviceCommandRequestV1(request)) {
      throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT command binding or request is invalid");
    }
    let receipt: MqttDeviceCommandPublishReceiptV1;
    try {
      receipt = await this.#adapter.publish({
        ...connection,
        topic: connection.profile.commandTopic,
        payload,
      });
    } catch (error) {
      throw new MobileMqttCommandBridgeError("connection_failed", errorMessage(error), { cause: error });
    }
    if (!isMqttDeviceCommandPublishReceiptV1(receipt) || Date.parse(receipt.publishedAt) < Date.parse(startedAt)) {
      throw new MobileMqttCommandBridgeError("connection_failed", "MQTT publisher returned an invalid receipt");
    }
    const result: DeviceActionResultV1 = {
      actionId: action.actionId,
      status: "completed",
      startedAt,
      // The broker publish receipt is the actual accepted-dispatch boundary.
      // Persist it as the action completion time so verification survives a
      // bridge recreation without trusting a pre-publish observation.
      finishedAt: receipt.publishedAt,
      observationIds: [`mobile-mqtt-publish:${stableId(action.actionId, receipt.publishedAt)}`],
    };
    if (!isDeviceActionResultV1(result)) throw new MobileMqttCommandBridgeError("connection_failed", "MQTT action receipt is invalid");
    return result;
  }

  async verify(
    action: DeviceActionRequestV1,
    receipt: DeviceActionResultV1,
    binding: MobileTransportBindingV1,
  ): Promise<DeviceVerificationResultV1> {
    const connection = this.requireConnection(binding);
    const checkedAt = this.#now();
    const rule = action.expectedVerification ?? {
      commandTopic: connection.profile.commandTopic,
      stateTopic: connection.profile.stateTopic,
      stateValuePath: connection.profile.stateValuePath,
    };
    if (action.targetDeviceId !== this.#targetDeviceId || action.capabilityId !== connection.profile.capabilityId
      || receipt.actionId !== action.actionId) {
      throw new MobileMqttCommandBridgeError("target_changed", "MQTT verification is not bound to the current target");
    }
    if (receipt.status !== "completed" || receipt.finishedAt === undefined
      || Date.parse(receipt.finishedAt) < Date.parse(receipt.startedAt)) {
      return { actionId: action.actionId, status: "not_evaluable", rule, observationIds: [], checkedAt, reason: "MQTT verification requires a completed publish receipt" };
    }
    const requestedAt = receipt.finishedAt;
    const deadlineAt = new Date(Date.parse(receipt.startedAt) + connection.profile.timeoutMs).toISOString();
    let observation: MqttDeviceCommandObservationV1 | undefined;
    try {
      observation = await this.#adapter.waitForObservation({
        ...connection,
        topic: connection.profile.stateTopic,
        afterObservedAt: requestedAt,
        deadlineAt,
      });
    } catch (error) {
      return { actionId: action.actionId, status: "not_evaluable", rule, observationIds: [], checkedAt, reason: errorMessage(error).slice(0, 512) };
    }
    if (!observation) {
      return { actionId: action.actionId, status: "not_evaluable", rule, observationIds: [], checkedAt, reason: "MQTT state observation timed out" };
    }
    if (!isMqttDeviceCommandObservationV1(observation)) {
      return { actionId: action.actionId, status: "not_evaluable", rule, observationIds: [], checkedAt, reason: "MQTT observation is invalid" };
    }
    const observationIds = [observation.eventId];
    if (observation.targetDeviceId !== this.#targetDeviceId || observation.topic !== connection.profile.stateTopic) {
      return { actionId: action.actionId, status: "not_evaluable", rule, observationIds, checkedAt, reason: "MQTT observation is outside the selected binding" };
    }
    const observedAt = Date.parse(observation.observedAt);
    const receivedAt = Date.parse(observation.receivedAt);
    if (observedAt <= Date.parse(requestedAt) || receivedAt > Date.parse(deadlineAt)
      || receivedAt - observedAt > connection.profile.freshnessTtlMs) {
      return { actionId: action.actionId, status: "failed", rule, observationIds, checkedAt, reason: "MQTT state observation is stale" };
    }
    const expected = readPath(action.normalizedInput, connection.profile.commandValuePath);
    const actual = readPath(observation.payload, connection.profile.stateValuePath);
    if (expected === undefined || actual === undefined || !sameJson(expected, actual)) {
      return { actionId: action.actionId, status: "failed", rule, observationIds, checkedAt, reason: "MQTT state does not match the requested command" };
    }
    const result: DeviceVerificationResultV1 = {
      actionId: action.actionId,
      status: "verified",
      rule,
      observationIds,
      checkedAt,
    };
    if (!isDeviceVerificationResultV1(result)) {
      throw new MobileMqttCommandBridgeError("connection_failed", "MQTT verification result is invalid");
    }
    return result;
  }

  async disconnect(binding: MobileTransportBindingV1): Promise<void> {
    const connection = assertBinding(binding, this.#targetDeviceId, this.#ownerId);
    if (!this.#connection) return;
    if (!sameConnection(this.#connection, connection)) {
      throw new MobileMqttCommandBridgeError("target_changed", "disconnect binding does not match the active MQTT connection");
    }
    const active = this.#connection;
    this.#connection = undefined;
    await this.#adapter.disconnect(active);
  }

  private requireConnection(binding: MobileTransportBindingV1): MobileMqttCommandConnectionV1 {
    const connection = assertBinding(binding, this.#targetDeviceId, this.#ownerId);
    if (!this.#connection) throw new MobileMqttCommandBridgeError("device_offline", "MQTT bridge is not connected");
    if (!sameConnection(this.#connection, connection)) {
      throw new MobileMqttCommandBridgeError("target_changed", "MQTT operation binding does not match the active connection");
    }
    return connection;
  }
}

export class MobileMqttCommandBridgeFactory implements MobileDeviceTransportBridgeFactory {
  readonly #targetDeviceId: string;
  readonly #ownerId: string;
  readonly #adapterFactory: (binding: MobileTransportBindingV1) => MobileMqttCommandAdapter;
  readonly #now?: () => string;

  constructor(options: {
    readonly targetDeviceId: string;
    readonly ownerId: string;
    readonly adapterFactory: (binding: MobileTransportBindingV1) => MobileMqttCommandAdapter;
    readonly now?: () => string;
  }) {
    if (!options.targetDeviceId.trim() || !options.ownerId.trim()) {
      throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT target and owner are required");
    }
    this.#targetDeviceId = options.targetDeviceId;
    this.#ownerId = options.ownerId;
    this.#adapterFactory = options.adapterFactory;
    this.#now = options.now;
  }

  supports(binding: MobileTransportBindingV1): boolean {
    try {
      assertBinding(binding, this.#targetDeviceId, this.#ownerId);
      return true;
    } catch {
      return false;
    }
  }

  create(binding: MobileTransportBindingV1): MobileDeviceTransportBridge {
    assertBinding(binding, this.#targetDeviceId, this.#ownerId);
    return new MobileMqttCommandBridge({
      targetDeviceId: this.#targetDeviceId,
      ownerId: this.#ownerId,
      adapter: this.#adapterFactory(binding),
      now: this.#now,
    });
  }
}

function assertBinding(binding: MobileTransportBindingV1, targetDeviceId: string, ownerId: string): MobileMqttCommandConnectionV1 {
  if (binding.transport !== "lan" && binding.transport !== "usb_ethernet") {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT bridge requires a LAN or USB Ethernet binding");
  }
  if (binding.protocol !== "mqtt" || !binding.networkScoped) {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT binding must be network scoped");
  }
  if (binding.requiresOsPermission || !binding.requiresTargetAuthorization) {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT binding must use target authorization without an OS permission prompt");
  }
  if (!targetDeviceId.trim() || !ownerId.trim() || !binding.endpointRef.trim() || !binding.connectionRevision.trim()) {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT binding is incomplete");
  }
  if (!isMobileMqttProfileV1(binding.protocolProfile)) {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT binding requires a command/state profile");
  }
  if (binding.protocolProfile.commandTopic === binding.protocolProfile.stateTopic) {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT verification requires an independent state topic");
  }
  validateEndpointRef(binding.endpointRef, binding.protocolProfile);
  return {
    transport: binding.transport,
    targetDeviceId,
    ownerId,
    endpointRef: binding.endpointRef,
    connectionRevision: binding.connectionRevision,
    profile: binding.protocolProfile,
  };
}

function validateEndpointRef(endpointRef: string, profile: MobileMqttProfileV1): void {
  let parsed: URL;
  try {
    parsed = new URL(endpointRef);
  } catch (error) {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT endpoint is invalid", { cause: error });
  }
  if (parsed.protocol !== "mqtt:" && parsed.protocol !== "mqtts:") {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT endpoint must use mqtt or mqtts");
  }
  if (parsed.protocol === "mqtts:" && profile.tlsCertificateSha256 === undefined) {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT TLS endpoint requires a certificate SHA-256 pin");
  }
  if (parsed.protocol === "mqtt:" && profile.tlsCertificateSha256 !== undefined) {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT certificate pin requires an mqtts endpoint");
  }
  if (!parsed.hostname || parsed.username || parsed.password || (parsed.pathname !== "" && parsed.pathname !== "/") || parsed.search || parsed.hash) {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT endpoint must omit credentials and paths");
  }
  if (parsed.port && (!Number.isSafeInteger(Number(parsed.port)) || Number(parsed.port) < 1 || Number(parsed.port) > 65_535)) {
    throw new MobileMqttCommandBridgeError("invalid_binding", "MQTT endpoint port is invalid");
  }
}

function sameConnection(left: MobileMqttCommandConnectionV1, right: MobileMqttCommandConnectionV1): boolean {
  const a = left.profile;
  const b = right.profile;
  return left.transport === right.transport
    && left.targetDeviceId === right.targetDeviceId
    && left.ownerId === right.ownerId
    && left.endpointRef === right.endpointRef
    && left.connectionRevision === right.connectionRevision
    && a.capabilityId === b.capabilityId
    && a.commandTopic === b.commandTopic
    && a.stateTopic === b.stateTopic
    && a.commandValuePath === b.commandValuePath
    && a.stateValuePath === b.stateValuePath
    && a.profileRevision === b.profileRevision
    && a.freshnessTtlMs === b.freshnessTtlMs
    && a.timeoutMs === b.timeoutMs
    && a.tlsCertificateSha256 === b.tlsCertificateSha256;
}

function readPath(value: JsonValue, path: string): JsonValue | undefined {
  let current: JsonValue = value;
  for (const segment of path.split(".")) {
    if (typeof current !== "object" || current === null || Array.isArray(current)) return undefined;
    const record = current as { readonly [key: string]: JsonValue };
    if (!Object.prototype.hasOwnProperty.call(record, segment)) return undefined;
    current = record[segment]!;
  }
  return current;
}

function sameJson(left: JsonValue, right: JsonValue): boolean {
  if (left === right) return true;
  if (typeof left !== "object" || left === null || typeof right !== "object" || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => sameJson(value, right[index]!));
  }
  const leftRecord = left as { readonly [key: string]: JsonValue };
  const rightRecord = right as { readonly [key: string]: JsonValue };
  const leftKeys = Object.keys(leftRecord).sort();
  const rightKeys = Object.keys(rightRecord).sort();
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => key === rightKeys[index] && sameJson(leftRecord[key]!, rightRecord[key]!));
}

function stableId(actionId: string, publishedAt: string): string {
  let hash = 2_166_136_261;
  for (const byte of new TextEncoder().encode(`${actionId}:${publishedAt}`)) hash = Math.imul(hash ^ byte, 16_777_619) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }
