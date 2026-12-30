import {
  isMqttDeviceCommandBindingV1,
  isMqttDeviceCommandRequestV1,
  type MqttDeviceCommandBindingV1,
  type MqttDeviceCommandRequestV1,
} from "@ling-stack/contracts";
import {
  MqttDeviceCommandError,
  MqttDeviceCommandExecutor,
  MqttDeviceEventObservationSource,
  Mqtt311DeviceEventSource,
  MqttDeviceCommandAdapter,
  type Mqtt311DeviceEventSourceOptionsV1,
  type MqttDeviceCommandExecutionResultV1,
  type MqttDeviceCommandObservationSourceV1,
  type MqttDeviceCommandPublisherV1,
  type DeviceCapabilityBroker,
  mqttDeviceCommandConnectionRef,
} from "@ling-stack/core";

export interface MqttDeviceCommandRuntimeTargetV1 {
  readonly ownerId: string;
  readonly binding: MqttDeviceCommandBindingV1;
  readonly publisher: MqttDeviceCommandPublisherV1;
  readonly observations: MqttDeviceCommandObservationSourceV1;
}

export interface MqttDeviceCommandRuntimeTargetSummaryV1 {
  readonly targetDeviceId: string;
  readonly ownerId: string;
  readonly bindingId: string;
  readonly capabilityId: string;
  readonly commandTopic: string;
  readonly stateTopic: string;
  readonly connectionRevision: string;
  readonly freshnessTtlMs: number;
}

/** Creates a live MQTT 3.1.1 target without putting credentials in the binding. */
export function createMqtt311DeviceCommandTarget(options: {
  readonly ownerId: string;
  readonly binding: MqttDeviceCommandBindingV1;
  readonly source: Omit<Mqtt311DeviceEventSourceOptionsV1, "url"> & { readonly url: string };
}): MqttDeviceCommandRuntimeTargetV1 {
  const source = new Mqtt311DeviceEventSource({ ...options.source, keepAliveAfterUnsubscribe: true });
  return {
    ownerId: options.ownerId,
    binding: options.binding,
    publisher: source,
    observations: new MqttDeviceEventObservationSource({ source, targetDeviceId: options.binding.targetDeviceId }),
  };
}

export type MqttDeviceCommandRuntimeErrorCodeV1 =
  | "invalid_target"
  | "duplicate_target"
  | "target_not_found"
  | "owner_mismatch"
  | "capability_mismatch"
  | "binding_conflict";

export class MqttDeviceCommandRuntimeError extends Error {
  constructor(readonly code: MqttDeviceCommandRuntimeErrorCodeV1, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "MqttDeviceCommandRuntimeError";
  }
}

/** Daemon-owned MQTT command boundary. Credentials stay inside the injected publisher. */
export class MqttDeviceCommandRuntime {
  readonly #targets = new Map<string, MqttDeviceCommandRuntimeTargetV1>();
  readonly #executor: MqttDeviceCommandExecutor;

  constructor(options: { readonly targets?: readonly MqttDeviceCommandRuntimeTargetV1[]; readonly executor?: MqttDeviceCommandExecutor } = {}) {
    this.#executor = options.executor ?? new MqttDeviceCommandExecutor();
    for (const target of options.targets ?? []) this.registerTarget(target);
  }

  registerTarget(target: MqttDeviceCommandRuntimeTargetV1): MqttDeviceCommandRuntimeTargetSummaryV1 {
    if (!isMqttDeviceCommandBindingV1(target.binding)
      || typeof target.ownerId !== "string" || target.ownerId.trim() !== target.ownerId || target.ownerId.length === 0
      || typeof target.publisher?.publish !== "function"
      || typeof target.observations?.waitForObservation !== "function") {
      throw new MqttDeviceCommandRuntimeError("invalid_target", "MQTT command target binding or transport is invalid");
    }
    if (this.#targets.has(target.binding.targetDeviceId)) {
      throw new MqttDeviceCommandRuntimeError("duplicate_target", `MQTT target is already registered: ${target.binding.targetDeviceId}`);
    }
    this.#targets.set(target.binding.targetDeviceId, target);
    return summarize(target);
  }

  listTargets(): readonly MqttDeviceCommandRuntimeTargetSummaryV1[] {
    return [...this.#targets.values()].map(summarize);
  }

  /**
   * Compose configured MQTT targets with the normal DeviceCapabilityBroker.
   * Each target receives a distinct catalog identity so one daemon can expose
   * multiple bindings without replacing an earlier adapter registration.
   */
  async registerWithBroker(broker: DeviceCapabilityBroker): Promise<void> {
    for (const target of this.#targets.values()) {
      const adapter = new MqttDeviceCommandAdapter({
        ownerId: target.ownerId,
        binding: target.binding,
        publisher: target.publisher,
        observations: target.observations,
        adapterId: `mqtt-device-command:${target.binding.targetDeviceId}`,
        connectionRef: mqttDeviceCommandConnectionRef(target.binding.targetDeviceId),
      });
      broker.registerAdapter(adapter);
      await broker.discover(adapter.manifest.adapterId, {
        ownerId: target.ownerId,
        connectionRef: mqttDeviceCommandConnectionRef(target.binding.targetDeviceId),
      });
    }
  }

  async execute(input: {
    readonly targetDeviceId: string;
    readonly ownerId: string;
    readonly capabilityId: string;
    readonly request: MqttDeviceCommandRequestV1;
  }): Promise<MqttDeviceCommandExecutionResultV1> {
    const target = this.#targets.get(input.targetDeviceId);
    if (!target) throw new MqttDeviceCommandRuntimeError("target_not_found", `MQTT target was not found: ${input.targetDeviceId}`);
    if (target.ownerId !== input.ownerId || input.request.ownerId !== input.ownerId) {
      throw new MqttDeviceCommandRuntimeError("owner_mismatch", "MQTT command owner does not match the registered target");
    }
    if (target.binding.capabilityId !== input.capabilityId) {
      throw new MqttDeviceCommandRuntimeError("capability_mismatch", "MQTT command capability does not match the registered binding");
    }
    if (input.request.targetDeviceId !== target.binding.targetDeviceId
      || (input.request.bindingId !== target.binding.bindingId && input.request.bindingId !== "route-bound")
      || input.request.connectionRevision !== target.binding.connectionRevision) {
      throw new MqttDeviceCommandRuntimeError("binding_conflict", "MQTT command request does not match the registered connection binding");
    }
    if (!isMqttDeviceCommandRequestV1(input.request)) {
      throw new MqttDeviceCommandRuntimeError("binding_conflict", "MQTT command request is invalid");
    }
    try {
      const request = input.request.bindingId === target.binding.bindingId
        ? input.request
        : { ...input.request, bindingId: target.binding.bindingId };
      return await this.#executor.execute(target.binding, request, target.publisher, target.observations);
    } catch (error) {
      if (error instanceof MqttDeviceCommandError) throw error;
      throw new MqttDeviceCommandRuntimeError("binding_conflict", "MQTT command execution failed", { cause: error });
    }
  }

  close(): void {
    for (const target of this.#targets.values()) {
      (target.publisher as { readonly close?: () => void }).close?.();
    }
    this.#targets.clear();
  }
}

function summarize(target: MqttDeviceCommandRuntimeTargetV1): MqttDeviceCommandRuntimeTargetSummaryV1 {
  const { binding } = target;
  return {
    targetDeviceId: binding.targetDeviceId,
    ownerId: target.ownerId,
    bindingId: binding.bindingId,
    capabilityId: binding.capabilityId,
    commandTopic: binding.commandTopic,
    stateTopic: binding.stateTopic,
    connectionRevision: binding.connectionRevision,
    freshnessTtlMs: binding.freshnessTtlMs,
  };
}

export type MqttDeviceCommandRouteResultV1 = MqttDeviceCommandExecutionResultV1;
