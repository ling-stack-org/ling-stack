import {
  type CoapDeviceEventBindingV1,
  type CoapDeviceEventMessageV1,
  type DeviceEventEnvelopeV1,
  type DeviceEventTransportBindingV1,
  type DeviceEventTransportMapResultV1,
  type MqttDeviceEventBindingV1,
  type MqttDeviceEventMessageV1,
} from "@ling-stack/contracts";
import { DeviceEventTransportProjection, type DeviceEventTransportProjectionInput } from "./device-event-projection.js";
import type { DeviceEventAppendResult, InMemoryDeviceEventStream, SqliteDeviceEventStream } from "./device-events.js";
import { DeviceEventRetentionPolicy } from "./device-event-retention.js";

export type DeviceEventStreamOwnerV1 = Pick<InMemoryDeviceEventStream | SqliteDeviceEventStream, "append" | "lastSequence">;

export interface MqttDeviceEventSourceV1 {
  subscribe(topic: string, onMessage: (message: MqttDeviceEventMessageV1) => void): Promise<() => void> | (() => void);
}

export interface CoapDeviceEventSourceV1 {
  observe(resourcePath: string, onMessage: (message: CoapDeviceEventMessageV1) => void): Promise<() => void> | (() => void);
}

export type DeviceEventSourceRuntimeSubscriptionV1 = {
  readonly bindingId: string;
  readonly transport: DeviceEventTransportBindingV1["transport"];
};

export type DeviceEventSourceRuntimeResultV1 =
  | { readonly status: "ignored" | "stale" | "invalid"; readonly result: DeviceEventTransportMapResultV1 }
  | { readonly status: "sampled"; readonly result: DeviceEventTransportMapResultV1 }
  | { readonly status: "appended" | "duplicate" | "gap"; readonly result: DeviceEventTransportMapResultV1; readonly append: DeviceEventAppendResult };

export class DeviceEventSourceRuntimeError extends Error {
  constructor(readonly code: "invalid_binding" | "duplicate_binding" | "stream_gap" | "closed", message: string) {
    super(message);
    this.name = "DeviceEventSourceRuntimeError";
  }
}

interface RuntimeBinding {
  readonly binding: DeviceEventTransportBindingV1;
  readonly projection: DeviceEventTransportProjection;
  unsubscribe?: () => void;
}

/** Connects typed MQTT/CoAP observations to the durable event stream owner. */
export class DeviceEventSourceRuntime {
  readonly #stream: DeviceEventStreamOwnerV1;
  readonly #now: () => string;
  readonly #bindings = new Map<string, RuntimeBinding>();
  #closed = false;
  #nextSequence: number;

  readonly #retentionPolicy: DeviceEventRetentionPolicy;

  constructor(options: {
    readonly stream: DeviceEventStreamOwnerV1;
    readonly now?: () => string;
    readonly retentionPolicy?: DeviceEventRetentionPolicy;
  }) {
    this.#stream = options.stream;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#retentionPolicy = options.retentionPolicy ?? new DeviceEventRetentionPolicy();
    this.#nextSequence = this.#stream.lastSequence + 1;
  }

  addBinding(binding: DeviceEventTransportBindingV1): DeviceEventSourceRuntimeSubscriptionV1 {
    this.assertOpen();
    if (this.#bindings.has(binding.bindingId)) throw new DeviceEventSourceRuntimeError("duplicate_binding", `event binding is already registered: ${binding.bindingId}`);
    const projection = new DeviceEventTransportProjection(binding);
    this.#bindings.set(binding.bindingId, { binding: projection.binding, projection });
    return { bindingId: binding.bindingId, transport: binding.transport };
  }

  async subscribeMqtt(bindingId: string, source: MqttDeviceEventSourceV1): Promise<DeviceEventSourceRuntimeSubscriptionV1> {
    const runtimeBinding = this.requireBinding(bindingId, "mqtt");
    runtimeBinding.unsubscribe?.();
    runtimeBinding.unsubscribe = undefined;
    runtimeBinding.unsubscribe = await source.subscribe((runtimeBinding.binding as MqttDeviceEventBindingV1).topic, message => {
      this.ingest(bindingId, message);
    });
    return { bindingId, transport: "mqtt" };
  }

  async subscribeCoap(bindingId: string, source: CoapDeviceEventSourceV1): Promise<DeviceEventSourceRuntimeSubscriptionV1> {
    const runtimeBinding = this.requireBinding(bindingId, "coap");
    runtimeBinding.unsubscribe?.();
    runtimeBinding.unsubscribe = undefined;
    runtimeBinding.unsubscribe = await source.observe((runtimeBinding.binding as CoapDeviceEventBindingV1).resourcePath, message => {
      this.ingest(bindingId, message);
    });
    return { bindingId, transport: "coap" };
  }

  ingest(bindingId: string, message: MqttDeviceEventMessageV1 | CoapDeviceEventMessageV1): DeviceEventSourceRuntimeResultV1 {
    this.assertOpen();
    const runtimeBinding = this.#bindings.get(bindingId);
    if (!runtimeBinding) throw new DeviceEventSourceRuntimeError("invalid_binding", `event binding is not registered: ${bindingId}`);
    const input: DeviceEventTransportProjectionInput = {
      eventId: `${bindingId}:${this.#nextSequence}`,
      sequence: this.#nextSequence,
      message,
    };
    const result = runtimeBinding.projection.map(input);
    if (result.status !== "mapped") return { status: result.status, result };
    if (this.#retentionPolicy.decide(result.event) === "sampled") return { status: "sampled", result };
    const append = this.#stream.append(result.event);
    if (append.status === "gap") throw new DeviceEventSourceRuntimeError("stream_gap", `event stream expected sequence ${append.expectedSequence}`);
    if (append.status === "appended") this.#nextSequence = append.event.sequence + 1;
    return { status: append.status, result, append };
  }

  expire(bindingId: string, now = this.#now()): DeviceEventSourceRuntimeResultV1 {
    this.assertOpen();
    const runtimeBinding = this.#bindings.get(bindingId);
    if (!runtimeBinding) throw new DeviceEventSourceRuntimeError("invalid_binding", `event binding is not registered: ${bindingId}`);
    const result = runtimeBinding.projection.expire({ eventId: `${bindingId}:stale:${this.#nextSequence}`, sequence: this.#nextSequence, now });
    if (result.status !== "mapped") return { status: result.status, result };
    const append = this.#stream.append(result.event);
    if (append.status === "gap") throw new DeviceEventSourceRuntimeError("stream_gap", `event stream expected sequence ${append.expectedSequence}`);
    if (append.status === "appended") this.#nextSequence = append.event.sequence + 1;
    return { status: append.status, result, append };
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    for (const binding of this.#bindings.values()) binding.unsubscribe?.();
    this.#bindings.clear();
  }

  private requireBinding(bindingId: string, transport: DeviceEventTransportBindingV1["transport"]): RuntimeBinding {
    this.assertOpen();
    const binding = this.#bindings.get(bindingId);
    if (!binding || binding.binding.transport !== transport) throw new DeviceEventSourceRuntimeError("invalid_binding", `event binding is not registered for ${transport}: ${bindingId}`);
    return binding;
  }

  private assertOpen(): void {
    if (this.#closed) throw new DeviceEventSourceRuntimeError("closed", "event source runtime is closed");
  }
}
