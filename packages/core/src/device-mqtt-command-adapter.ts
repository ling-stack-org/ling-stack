import { createHash } from "node:crypto";

import {
  type AdapterManifestV1,
  type CapabilityDescriptorV1,
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceErrorCodeV1,
  type DeviceProfileV1,
  type DeviceVerificationResultV1,
  type DeviceKindV1,
  type JsonValue,
  type MqttDeviceCommandBindingV1,
  isMqttDeviceCommandBindingV1,
} from "@ling-stack/contracts";
import {
  MqttDeviceCommandError,
  MqttDeviceCommandExecutor,
  type MqttDeviceCommandExecutionResultV1,
  type MqttDeviceCommandObservationSourceV1,
  type MqttDeviceCommandPublisherV1,
} from "./device-mqtt-command.js";
import type { DeviceAdapter, DeviceAdapterDiscoveryInput } from "./device-support.js";

const SNAPSHOT_TTL_MS = 30_000;
const MAX_RESPONSE_BYTES = 128 * 1024;

export interface MqttDeviceCommandAdapterOptions {
  readonly ownerId: string;
  readonly binding: MqttDeviceCommandBindingV1;
  readonly publisher: MqttDeviceCommandPublisherV1;
  readonly observations: MqttDeviceCommandObservationSourceV1;
  /** Optional catalog identity used when one daemon hosts multiple MQTT targets. */
  readonly adapterId?: string;
  /** Credential-free stable connection reference used in the DeviceProfile. */
  readonly connectionRef?: string;
  readonly deviceKind?: DeviceKindV1;
  readonly now?: () => string;
}

export class MqttDeviceCommandAdapterError extends Error {
  constructor(readonly code: DeviceErrorCodeV1, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "MqttDeviceCommandAdapterError";
  }
}

/**
 * Registers one mapped MQTT capability with the normal DeviceAdapter catalog.
 * The publisher and observation source are runtime-owned, so credentials never
 * enter the profile, capability snapshot, or action journal.
 */
export class MqttDeviceCommandAdapter implements DeviceAdapter {
  readonly manifest: AdapterManifestV1;
  readonly #ownerId: string;
  readonly #binding: MqttDeviceCommandBindingV1;
  readonly #publisher: MqttDeviceCommandPublisherV1;
  readonly #observations: MqttDeviceCommandObservationSourceV1;
  readonly #connectionRef: string;
  readonly #deviceKind: DeviceKindV1;
  readonly #now: () => string;
  readonly #executor = new MqttDeviceCommandExecutor();
  readonly #results = new Map<string, MqttDeviceCommandExecutionResultV1>();

  constructor(options: MqttDeviceCommandAdapterOptions) {
    if (!isNonEmpty(options.ownerId)) throw new MqttDeviceCommandAdapterError("invalid_request", "MQTT adapter owner is required");
    if (!isMqttBinding(options.binding)) throw new MqttDeviceCommandAdapterError("invalid_request", "MQTT adapter binding is invalid");
    if (typeof options.publisher?.publish !== "function" || typeof options.observations?.waitForObservation !== "function") {
      throw new MqttDeviceCommandAdapterError("invalid_request", "MQTT adapter transport is invalid");
    }
    this.#ownerId = options.ownerId;
    this.#binding = options.binding;
    this.#publisher = options.publisher;
    this.#observations = options.observations;
    this.#connectionRef = options.connectionRef ?? mqttDeviceCommandConnectionRef(options.binding.targetDeviceId);
    assertCredentialFreeConnectionRef(this.#connectionRef);
    this.#deviceKind = options.deviceKind ?? "other";
    this.#now = options.now ?? (() => new Date().toISOString());
    const adapterId = options.adapterId ?? "mqtt-device-command";
    if (!isNonEmpty(adapterId)) throw new MqttDeviceCommandAdapterError("invalid_request", "MQTT adapter id is invalid");
    this.manifest = manifestFor(this.#binding, this.#deviceKind, adapterId);
  }

  async discover(input: DeviceAdapterDiscoveryInput): Promise<DeviceProfileV1> {
    this.assertConnectionRef(input.connectionRef);
    this.assertOwner(input.ownerId);
    if (input.signal?.aborted) throw new MqttDeviceCommandAdapterError("timeout", "MQTT discovery was cancelled");
    const observedAt = this.#now();
    return profileFor(this.#binding, this.#ownerId, this.#connectionRef, this.#deviceKind, this.manifest, observedAt);
  }

  connectionRevision(profile: DeviceProfileV1): string {
    this.assertProfile(profile);
    return this.#binding.connectionRevision;
  }

  async getCapabilities(input: {
    readonly profile: DeviceProfileV1;
    readonly connectionRevision: string;
    readonly signal?: AbortSignal;
  }): Promise<DeviceCapabilitySnapshotV1> {
    this.assertProfile(input.profile);
    if (input.connectionRevision !== this.#binding.connectionRevision) {
      throw new MqttDeviceCommandAdapterError("target_changed", "MQTT connection revision changed");
    }
    if (input.signal?.aborted) throw new MqttDeviceCommandAdapterError("timeout", "MQTT capability refresh was cancelled");
    const observedAt = this.#now();
    return {
      snapshotId: `mqtt-snapshot:${digest(`${this.#binding.bindingId}:${observedAt}`).slice(0, 24)}`,
      deviceId: this.#binding.targetDeviceId,
      adapterId: this.manifest.adapterId,
      adapterVersion: this.manifest.adapterVersion,
      contractMajor: 1,
      connectionRevision: this.#binding.connectionRevision,
      capabilities: this.manifest.capabilities,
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
    try {
      this.assertProfile(input.profile);
      this.assertAction(input.capability, input.request);
      if (input.signal?.aborted) throw new MqttDeviceCommandAdapterError("timeout", "MQTT command was cancelled before publish");
      const deadlineAt = new Date(Date.parse(startedAt) + Math.min(this.#binding.freshnessTtlMs, input.capability.timeoutMs)).toISOString();
      const command = {
        schemaVersion: "1.0" as const,
        commandId: input.request.actionId,
        dispatchId: `${input.request.taskId}:${input.request.actionId}`,
        bindingId: this.#binding.bindingId,
        targetDeviceId: this.#binding.targetDeviceId,
        ownerKind: "daemon" as const,
        ownerId: this.#ownerId,
        connectionRevision: this.#binding.connectionRevision,
        payload: input.request.normalizedInput,
        requestedAt: startedAt,
        deadlineAt,
      };
      const result = await this.#executor.execute(this.#binding, command, this.#publisher, this.#observations);
      this.#results.set(input.request.actionId, result);
      const observationIds = result.verification.eventId === undefined ? [] : [result.verification.eventId];
      if (result.verification.status !== "unknown") {
        return {
          actionId: input.request.actionId,
          status: "completed",
          startedAt,
          finishedAt: this.#now(),
          observationIds,
        };
      }
      return {
        actionId: input.request.actionId,
        status: "uncertain",
        errorCode: "unknown_outcome",
        redactedDetails: `MQTT command verification ${result.verification.status}`,
        startedAt,
        finishedAt: this.#now(),
        observationIds,
      };
    } catch (error) {
      const mapped = mapError(error);
      return {
        actionId: input.request.actionId,
        status: mapped === "unknown_outcome" ? "uncertain" : "rejected",
        errorCode: mapped,
        redactedDetails: errorMessage(error),
        startedAt,
        finishedAt: this.#now(),
        observationIds: [],
      };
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
      this.assertProfile(input.profile);
      this.assertAction(input.capability, input.request);
      if (input.action.actionId !== input.request.actionId) throw new MqttDeviceCommandAdapterError("target_changed", "MQTT verification action changed");
      const result = this.#results.get(input.request.actionId);
      this.#results.delete(input.request.actionId);
      if (!result) {
        return {
          actionId: input.request.actionId,
          status: "not_evaluable",
          rule: input.request.expectedVerification ?? verificationRule(this.#binding),
          observationIds: input.action.observationIds,
          checkedAt,
          reason: "MQTT command verification was not retained after the execution boundary",
        };
      }
      const observationIds = result.verification.eventId === undefined ? input.action.observationIds : [result.verification.eventId];
      return {
        actionId: input.request.actionId,
        status: result.verification.status === "verified"
          ? "verified"
          : result.verification.status === "mismatch"
            ? "failed"
            : "not_evaluable",
        rule: input.request.expectedVerification ?? verificationRule(this.#binding),
        observationIds,
        checkedAt,
        ...(result.verification.status === "verified" ? {} : { reason: result.verification.reason ?? "MQTT state did not verify the command" }),
      };
    } catch (error) {
      return {
        actionId: input.request.actionId,
        status: "not_evaluable",
        rule: input.request.expectedVerification ?? verificationRule(this.#binding),
        observationIds: [],
        checkedAt,
        reason: errorMessage(error),
      };
    }
  }

  private assertConnectionRef(connectionRef: string): void {
    if (connectionRef !== this.#connectionRef) throw new MqttDeviceCommandAdapterError("target_changed", "MQTT connection reference changed");
  }

  private assertOwner(ownerId: string): void {
    if (ownerId !== this.#ownerId) throw new MqttDeviceCommandAdapterError("permission_denied", "MQTT target belongs to another owner");
  }

  private assertProfile(profile: DeviceProfileV1): void {
    if (profile.adapterId !== this.manifest.adapterId || profile.adapterVersion !== this.manifest.adapterVersion
      || profile.device.id !== this.#binding.targetDeviceId || profile.device.ownerScope !== this.#ownerId
      || profile.profileRevision !== profileRevision(this.#binding)
      || profile.transports.length !== 1 || profile.transports[0] !== "mqtt"
      || profile.connectionRefs.length !== 1 || profile.connectionRefs[0] !== this.#connectionRef) {
      throw new MqttDeviceCommandAdapterError("target_changed", "MQTT device profile is not bound to this adapter");
    }
  }

  private assertAction(capability: CapabilityDescriptorV1, request: DeviceActionRequestV1): void {
    if (capability.id !== this.#binding.capabilityId || request.capabilityId !== this.#binding.capabilityId
      || request.targetDeviceId !== this.#binding.targetDeviceId
      || request.capabilitySchemaVersion !== capability.schemaVersion
      || (request.approval !== undefined && request.approval.connectionRevision !== this.#binding.connectionRevision)) {
      throw new MqttDeviceCommandAdapterError("target_changed", "MQTT action is outside the selected binding");
    }
    if (!isJsonValue(request.normalizedInput) || !isJsonObject(request.normalizedInput)) {
      throw new MqttDeviceCommandAdapterError("invalid_request", "MQTT command payload must be a JSON object");
    }
  }
}

export function mqttDeviceCommandConnectionRef(targetDeviceId: string): string {
  if (!isNonEmpty(targetDeviceId)) throw new MqttDeviceCommandAdapterError("invalid_request", "MQTT target device id is required");
  return `mqtt-target:${targetDeviceId}`;
}

function manifestFor(binding: MqttDeviceCommandBindingV1, deviceKind: DeviceKindV1, adapterId: string): AdapterManifestV1 {
  const capability: CapabilityDescriptorV1 = {
    id: binding.capabilityId,
    schemaVersion: "1.0",
    semanticVerb: "control.mqtt",
    inputSchema: { type: "object", additionalProperties: true },
    outputSchema: { type: "object", properties: { status: { type: "string" } } },
    sideEffect: "mutating",
    approvalClass: "ask",
    requiredPermissions: ["mqtt.publish"],
    prerequisites: ["mqtt.connected"],
    timeoutMs: Math.min(binding.freshnessTtlMs, 60_000),
    responseBytesLimit: MAX_RESPONSE_BYTES,
    idempotency: "target_revision",
    supportedDeviceKinds: [deviceKind],
    supportedTransports: ["mqtt"],
    displayMetadata: { label: binding.capabilityId, category: "mqtt" },
  };
  return {
    adapterId,
    adapterVersion: "1.0.0",
    contractMajor: 1,
    supportedDeviceKinds: [deviceKind],
    supportedTransports: ["mqtt"],
    transportDeployments: [{ transport: "mqtt", mode: "none", pairing: "credential_reference", removal: "disconnect_only" }],
    requiredRuntime: "pc",
    authenticationMethods: ["credential_reference"],
    capabilities: [capability],
    removalBehavior: "revoke_and_disconnect",
    displayMetadata: { label: "MQTT device command", category: "mqtt" },
  };
}

function profileFor(
  binding: MqttDeviceCommandBindingV1,
  ownerId: string,
  connectionRef: string,
  deviceKind: DeviceKindV1,
  manifest: AdapterManifestV1,
  observedAt: string,
): DeviceProfileV1 {
  return {
    device: {
      id: binding.targetDeviceId,
      ownerScope: ownerId,
      displayName: `MQTT ${binding.targetDeviceId}`,
      kind: deviceKind,
      vendor: "MQTT",
      model: "3.1.1",
      lifecycleStatus: "healthy",
      runtimeOwnerId: ownerId,
      profileRevision: profileRevision(binding),
      lastSeenAt: observedAt,
    },
    adapterId: manifest.adapterId,
    adapterVersion: manifest.adapterVersion,
    transports: ["mqtt"],
    connectionRefs: [connectionRef],
    transportDeployments: manifest.transportDeployments,
    profileRevision: profileRevision(binding),
    source: "adapter",
  };
}

function profileRevision(binding: MqttDeviceCommandBindingV1): string {
  return `mqtt-profile:${digest(binding.bindingId).slice(0, 24)}`;
}

function verificationRule(binding: MqttDeviceCommandBindingV1): JsonValue {
  return {
    commandTopic: binding.commandTopic,
    stateTopic: binding.stateTopic,
    commandValuePath: binding.commandValuePath,
    stateValuePath: binding.stateValuePath,
    freshnessTtlMs: binding.freshnessTtlMs,
  };
}

function mapError(error: unknown): DeviceErrorCodeV1 {
  if (error instanceof MqttDeviceCommandAdapterError) return error.code;
  if (error instanceof MqttDeviceCommandError) {
    if (error.code === "publish_failed") return "connection_failed";
    if (error.code === "binding_conflict") return "target_changed";
    if (error.code === "invalid_binding" || error.code === "invalid_request") return "invalid_request";
    if (error.code === "observation_failed") return "unknown_outcome";
  }
  return "unknown_outcome";
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 512);
}

function isNonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512 && value.trim() === value;
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  return typeof value === "object" && value !== null && Object.values(value).every(isJsonValue);
}

function isJsonObject(value: JsonValue): value is { readonly [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMqttBinding(value: unknown): value is MqttDeviceCommandBindingV1 {
  return isMqttDeviceCommandBindingV1(value);
}

function assertCredentialFreeConnectionRef(connectionRef: string): void {
  if (!isNonEmpty(connectionRef)) throw new MqttDeviceCommandAdapterError("invalid_request", "MQTT connection reference is required");
  if (connectionRef.startsWith("mqtt-target:")) return;
  let url: URL;
  try {
    url = new URL(connectionRef);
  } catch {
    throw new MqttDeviceCommandAdapterError("invalid_request", "MQTT connection reference is invalid");
  }
  if ((url.protocol !== "mqtt:" && url.protocol !== "mqtts:") || url.username || url.password || url.search || url.hash) {
    throw new MqttDeviceCommandAdapterError("invalid_request", "MQTT connection reference must not carry credentials or query data");
  }
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
