import {
  isDeviceEventEnvelopeV1,
  type DeviceEventEnvelopeV1,
} from "@ling-stack/contracts";

export interface DeviceEventBackpressureQueueOptions {
  readonly maxItems?: number;
  readonly maxBytes?: number;
}

export type DeviceEventBackpressureEnqueueResult =
  | { readonly status: "accepted"; readonly event: DeviceEventEnvelopeV1 }
  | { readonly status: "sampled"; readonly reason: "telemetry_capacity" | "event_too_large" }
  | { readonly status: "overflow"; readonly reason: "control_capacity" };

export class DeviceEventBackpressureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeviceEventBackpressureError";
  }
}

/** Bounded event handoff that preserves control events while sampling telemetry. */
export class DeviceEventBackpressureQueue {
  readonly maxItems: number;
  readonly maxBytes: number;
  #items: DeviceEventEnvelopeV1[] = [];
  #bytes = 0;
  #sampledTelemetry = 0;

  constructor(options: DeviceEventBackpressureQueueOptions = {}) {
    this.maxItems = options.maxItems ?? 1024;
    this.maxBytes = options.maxBytes ?? 4 * 1024 * 1024;
    if (!Number.isSafeInteger(this.maxItems) || this.maxItems <= 0) {
      throw new DeviceEventBackpressureError("maxItems must be a positive safe integer");
    }
    if (!Number.isSafeInteger(this.maxBytes) || this.maxBytes <= 0) {
      throw new DeviceEventBackpressureError("maxBytes must be a positive safe integer");
    }
  }

  get size(): number {
    return this.#items.length;
  }

  get bytes(): number {
    return this.#bytes;
  }

  get sampledTelemetry(): number {
    return this.#sampledTelemetry;
  }

  enqueue(event: DeviceEventEnvelopeV1): DeviceEventBackpressureEnqueueResult {
    if (!isDeviceEventEnvelopeV1(event)) {
      throw new DeviceEventBackpressureError("event is invalid");
    }
    const bytes = encodedBytes(event);
    if (bytes > this.maxBytes) {
      if (event.kind === "telemetry") {
        this.#sampledTelemetry += 1;
        return { status: "sampled", reason: "event_too_large" };
      }
      return { status: "overflow", reason: "control_capacity" };
    }
    while (this.#items.length >= this.maxItems || this.#bytes + bytes > this.maxBytes) {
      const telemetryIndex = this.#items.findIndex(item => item.kind === "telemetry");
      if (telemetryIndex < 0) {
        if (event.kind === "telemetry") {
          this.#sampledTelemetry += 1;
          return { status: "sampled", reason: "telemetry_capacity" };
        }
        return { status: "overflow", reason: "control_capacity" };
      }
      const [removed] = this.#items.splice(telemetryIndex, 1);
      this.#bytes -= encodedBytes(removed);
      this.#sampledTelemetry += 1;
    }
    this.#items.push(event);
    this.#bytes += bytes;
    return { status: "accepted", event };
  }

  dequeue(): DeviceEventEnvelopeV1 | undefined {
    const event = this.#items.shift();
    if (!event) return undefined;
    this.#bytes -= encodedBytes(event);
    return event;
  }

  drain(limit = this.#items.length): readonly DeviceEventEnvelopeV1[] {
    if (!Number.isSafeInteger(limit) || limit < 0) {
      throw new DeviceEventBackpressureError("drain limit must be a non-negative safe integer");
    }
    const drained: DeviceEventEnvelopeV1[] = [];
    while (drained.length < limit) {
      const event = this.dequeue();
      if (!event) break;
      drained.push(event);
    }
    return drained;
  }
}

function encodedBytes(event: DeviceEventEnvelopeV1): number {
  return new TextEncoder().encode(JSON.stringify(event)).byteLength;
}
