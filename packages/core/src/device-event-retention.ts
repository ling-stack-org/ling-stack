import type { DeviceEventEnvelopeV1, DeviceEventKindV1 } from "@ling-stack/contracts";

export type DeviceEventRetentionDecisionV1 = "durable" | "sampled";

export interface DeviceEventRetentionPolicyOptionsV1 {
  /** Minimum interval between retained telemetry observations for one subject. */
  readonly telemetryMinIntervalMs?: number;
  /** Window used to cap retained telemetry observations for one subject. */
  readonly telemetryWindowMs?: number;
  /** Maximum retained telemetry observations in one window for one subject. */
  readonly maxTelemetryPerWindow?: number;
}

export type DeviceEventDurableKindV1 = Exclude<DeviceEventKindV1, "telemetry">;

const DEFAULT_TELEMETRY_MIN_INTERVAL_MS = 1_000;
const DEFAULT_TELEMETRY_WINDOW_MS = 60_000;
const DEFAULT_MAX_TELEMETRY_PER_WINDOW = 60;

/**
 * Applies the event-plane retention rule before a source appends to its stream.
 * Task and control events always remain durable; only high-rate telemetry is
 * sampled, keyed by stream and subject so one sensor cannot suppress another.
 */
export class DeviceEventRetentionPolicy {
  readonly telemetryMinIntervalMs: number;
  readonly telemetryWindowMs: number;
  readonly maxTelemetryPerWindow: number;
  readonly #lastTelemetryAt = new Map<string, number>();
  readonly #windows = new Map<string, { readonly startedAt: number; count: number }>();

  constructor(options: DeviceEventRetentionPolicyOptionsV1 = {}) {
    this.telemetryMinIntervalMs = positiveInteger(options.telemetryMinIntervalMs ?? DEFAULT_TELEMETRY_MIN_INTERVAL_MS, "telemetry minimum interval");
    this.telemetryWindowMs = positiveInteger(options.telemetryWindowMs ?? DEFAULT_TELEMETRY_WINDOW_MS, "telemetry window");
    this.maxTelemetryPerWindow = positiveInteger(options.maxTelemetryPerWindow ?? DEFAULT_MAX_TELEMETRY_PER_WINDOW, "telemetry window limit");
  }

  decide(event: DeviceEventEnvelopeV1): DeviceEventRetentionDecisionV1 {
    if (event.kind !== "telemetry") return "durable";
    const observedAt = Date.parse(event.occurredAt);
    const key = `${event.streamId}\u0000${event.subjectId}`;
    const previous = this.#lastTelemetryAt.get(key);
    if (previous !== undefined && observedAt - previous < this.telemetryMinIntervalMs) return "sampled";

    const currentWindow = this.#windows.get(key);
    const window = currentWindow && observedAt >= currentWindow.startedAt
      && observedAt - currentWindow.startedAt < this.telemetryWindowMs
      ? currentWindow
      : { startedAt: observedAt, count: 0 };
    if (window.count >= this.maxTelemetryPerWindow) {
      this.#windows.set(key, window);
      return "sampled";
    }
    window.count += 1;
    this.#windows.set(key, window);
    this.#lastTelemetryAt.set(key, observedAt);
    return "durable";
  }

  reset(): void {
    this.#lastTelemetryAt.clear();
    this.#windows.clear();
  }
}

function positiveInteger(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError(`${label} must be a positive integer`);
  return value;
}
