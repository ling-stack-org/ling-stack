import {
  type CoapDeviceEventBindingV1,
  type CoapDeviceEventMessageV1,
  type DeviceEventEnvelopeV1,
  type DeviceEventTransportBindingV1,
  type DeviceEventTransportMapResultV1,
  type DeviceEventTransportMessageV1,
  isDeviceEventEnvelopeV1,
  isDeviceEventTransportBindingV1,
  isDeviceEventTransportMessageV1,
  type MqttDeviceEventBindingV1,
  type MqttDeviceEventMessageV1,
} from "@ling-stack/contracts";

export class DeviceEventTransportProjectionError extends Error {
  constructor(readonly code: "invalid_binding" | "invalid_message" | "invalid_event", message: string) {
    super(message);
    this.name = "DeviceEventTransportProjectionError";
  }
}

export interface DeviceEventTransportProjectionInput {
  readonly eventId: string;
  readonly sequence: number;
  readonly message: DeviceEventTransportMessageV1;
}

/** Maps broker or Observe observations into the shared ordered device event envelope. */
export class DeviceEventTransportProjection {
  readonly #binding: DeviceEventTransportBindingV1;
  #lastObservedAt?: number;
  #lastObserveSequence?: number;
  #lastEvent?: DeviceEventEnvelopeV1;
  #lastExpiredObservationAt?: number;

  constructor(binding: DeviceEventTransportBindingV1) {
    if (!isDeviceEventTransportBindingV1(binding)) {
      throw new DeviceEventTransportProjectionError("invalid_binding", "device event transport binding is invalid");
    }
    this.#binding = { ...binding, provenance: [...binding.provenance] };
  }

  get binding(): DeviceEventTransportBindingV1 {
    return { ...this.#binding, provenance: [...this.#binding.provenance] };
  }

  map(input: DeviceEventTransportProjectionInput): DeviceEventTransportMapResultV1 {
    if (!isDeviceEventTransportMessageV1(input.message)) return { status: "invalid", reason: "message" };
    if (!Number.isSafeInteger(input.sequence) || input.sequence < 1 || !input.eventId.trim()) return { status: "invalid", reason: "event" };
    const message = input.message;
    if (this.#binding.transport === "mqtt") {
      if (message.transport !== "mqtt") return { status: "ignored", reason: "resource_mismatch" };
      if (!this.matchesMqtt(this.#binding, message)) return { status: "ignored", reason: "topic_mismatch" };
    } else {
      if (message.transport !== "coap") return { status: "ignored", reason: "resource_mismatch" };
      if (!this.matchesCoap(this.#binding, message)) return { status: "ignored", reason: "resource_mismatch" };
    }
    const observedAt = Date.parse(message.observedAt);
    if (this.#lastObservedAt !== undefined && observedAt <= this.#lastObservedAt) return { status: "stale", reason: "older_observation" };
    if (this.#binding.transport === "coap" && message.transport === "coap") {
      const sequenceStatus = this.observeSequenceStatus(message.observeSequence);
      if (sequenceStatus !== "new") return { status: "stale", reason: "observe_sequence" };
      this.#lastObserveSequence = message.observeSequence;
    }
    const freshnessUntil = new Date(observedAt + this.#binding.freshnessTtlMs).toISOString();
    const event: DeviceEventEnvelopeV1 = {
      schemaVersion: "1.0",
      eventId: input.eventId,
      streamId: this.#binding.streamId,
      ownerKind: this.#binding.ownerKind,
      ownerId: this.#binding.ownerId,
      generation: this.#binding.generation,
      sequence: input.sequence,
      subjectKind: this.#binding.subjectKind,
      subjectId: this.#binding.subjectId,
      kind: this.#binding.kind,
      occurredAt: message.observedAt,
      receivedAt: message.receivedAt,
      freshnessUntil,
      provenance: [...this.#binding.provenance, this.#binding.bindingId],
      redactionClass: this.#binding.redactionClass,
      payload: this.payload(message),
    };
    if (!isDeviceEventEnvelopeV1(event)) return { status: "invalid", reason: "event" };
    this.#lastObservedAt = observedAt;
    this.#lastEvent = event;
    this.#lastExpiredObservationAt = undefined;
    return { status: "mapped", event };
  }

  expire(input: { readonly eventId: string; readonly sequence: number; readonly now: string }): DeviceEventTransportMapResultV1 {
    const previous = this.#lastEvent;
    if (!previous || !previous.freshnessUntil || Date.parse(previous.freshnessUntil) > Date.parse(input.now)) return { status: "stale", reason: "expired" };
    const previousObservedAt = Date.parse(previous.occurredAt);
    if (this.#lastExpiredObservationAt === previousObservedAt) return { status: "stale", reason: "expired" };
    if (!Number.isSafeInteger(input.sequence) || input.sequence < 1 || !input.eventId.trim()) return { status: "invalid", reason: "event" };
    const event: DeviceEventEnvelopeV1 = {
      schemaVersion: "1.0",
      eventId: input.eventId,
      streamId: this.#binding.streamId,
      ownerKind: this.#binding.ownerKind,
      ownerId: this.#binding.ownerId,
      generation: this.#binding.generation,
      sequence: input.sequence,
      subjectKind: this.#binding.subjectKind,
      subjectId: this.#binding.subjectId,
      kind: "health",
      occurredAt: input.now,
      receivedAt: input.now,
      freshnessUntil: input.now,
      provenance: [...this.#binding.provenance, this.#binding.bindingId],
      redactionClass: this.#binding.redactionClass,
      payload: { status: "stale", reason: "observation_expired", transport: this.#binding.transport, bindingId: this.#binding.bindingId },
    };
    if (!isDeviceEventEnvelopeV1(event)) return { status: "invalid", reason: "event" };
    this.#lastExpiredObservationAt = previousObservedAt;
    return { status: "mapped", event };
  }

  private matchesMqtt(binding: MqttDeviceEventBindingV1, message: MqttDeviceEventMessageV1): boolean {
    return binding.topic === message.topic;
  }

  private matchesCoap(binding: CoapDeviceEventBindingV1, message: CoapDeviceEventMessageV1): boolean {
    return binding.resourcePath === message.resourcePath;
  }

  private observeSequenceStatus(next: number): "new" | "old" {
    if (this.#lastObserveSequence === undefined) return "new";
    const difference = (next - this.#lastObserveSequence + 0x1000000) % 0x1000000;
    return difference > 0 && difference < 0x800000 ? "new" : "old";
  }

  private payload(message: DeviceEventTransportMessageV1): DeviceEventEnvelopeV1["payload"] {
    if (message.transport === "mqtt") {
      return { transport: "mqtt", topic: message.topic, retained: message.retained, value: message.payload };
    }
    return { transport: "coap", resourcePath: message.resourcePath, observeSequence: message.observeSequence, value: message.payload };
  }
}
