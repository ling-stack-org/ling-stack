import {
  isMqttDeviceCommandBindingV1,
  isMqttDeviceCommandObservationV1,
  isMqttDeviceCommandPublishReceiptV1,
  isMqttDeviceCommandRequestV1,
  type JsonValue,
  type MqttDeviceCommandBindingV1,
  type MqttDeviceCommandObservationV1,
  type MqttDeviceCommandPublishReceiptV1,
  type MqttDeviceCommandRequestV1,
  type MqttDeviceCommandVerificationV1,
} from "@ling-stack/contracts";
import type { MqttDeviceEventSourceV1 } from "./device-event-source-runtime.js";

export interface MqttDeviceCommandPublisherV1 {
  publish(topic: string, payload: JsonValue): Promise<MqttDeviceCommandPublishReceiptV1>;
}

/** Reads device-reported state after a command has been published. */
export interface MqttDeviceCommandObservationSourceV1 {
  waitForObservation(input: {
    readonly targetDeviceId: string;
    readonly topic: string;
    readonly afterObservedAt: string;
    readonly deadlineAt: string;
  }): Promise<MqttDeviceCommandObservationV1 | undefined>;
  /**
   * Arms a post-command observation before the command is published. Sources
   * that can subscribe ahead of dispatch implement this to avoid losing a
   * device response that arrives immediately after publish.
   */
  prepareObservation?(input: {
    readonly targetDeviceId: string;
    readonly topic: string;
    readonly afterObservedAt: string;
    readonly deadlineAt: string;
  }, options?: { readonly deferUntilPublish?: boolean }): Promise<MqttDeviceCommandObservationHandleV1>;
}

export interface MqttDeviceCommandObservationHandleV1 {
  /** False means the observation deadline had already elapsed before publish. */
  readonly ready?: boolean;
  /** Ignore events received before the publisher's actual accepted dispatch. */
  markPublished?(publishedAt: string): void;
  wait(): Promise<MqttDeviceCommandObservationV1 | undefined>;
  cancel(): void;
}

/** Adapts the live MQTT event source to a one-shot post-command observation. */
export class MqttDeviceEventObservationSource implements MqttDeviceCommandObservationSourceV1 {
  readonly #source: MqttDeviceEventSourceV1;
  readonly #targetDeviceId: string;
  #nextEventId = 1;

  constructor(options: { readonly source: MqttDeviceEventSourceV1; readonly targetDeviceId: string }) {
    if (!options.targetDeviceId.trim()) throw new MqttDeviceCommandError("invalid_request", "MQTT observation target is required");
    this.#source = options.source;
    this.#targetDeviceId = options.targetDeviceId;
  }

  async waitForObservation(input: {
    readonly targetDeviceId: string;
    readonly topic: string;
    readonly afterObservedAt: string;
    readonly deadlineAt: string;
  }): Promise<MqttDeviceCommandObservationV1 | undefined> {
    const handle = await this.prepareObservation(input, { deferUntilPublish: false });
    try {
      return await handle.wait();
    } finally {
      handle.cancel();
    }
  }

  async prepareObservation(input: {
    readonly targetDeviceId: string;
    readonly topic: string;
    readonly afterObservedAt: string;
    readonly deadlineAt: string;
  }, options: { readonly deferUntilPublish?: boolean } = {}): Promise<MqttDeviceCommandObservationHandleV1> {
    if (input.targetDeviceId !== this.#targetDeviceId) throw new MqttDeviceCommandError("binding_conflict", "MQTT observation target changed");
    const deadline = Date.parse(input.deadlineAt);
    if (!Number.isFinite(deadline)) throw new MqttDeviceCommandError("invalid_request", "MQTT observation deadline is invalid");
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { ready: false, wait: async () => undefined, cancel: () => undefined };
    let settled = false;
    let publishedAt: number | undefined = options.deferUntilPublish === false ? Date.parse(input.afterObservedAt) : undefined;
    let unsubscribe: (() => void) | undefined;
    let timer: NodeJS.Timeout | undefined;
    let resolveResult!: (value: MqttDeviceCommandObservationV1 | undefined) => void;
    let rejectResult!: (error: unknown) => void;
    const result = new Promise<MqttDeviceCommandObservationV1 | undefined>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    // The subscription can fail before the caller receives a handle. Observe
    // that rejection here while preserving it for a later wait() call.
    void result.catch(() => undefined);
    const finish = (value: MqttDeviceCommandObservationV1 | undefined, error?: unknown): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      unsubscribe?.();
      if (error !== undefined) rejectResult(error);
      else resolveResult(value);
    };
    const armDeadlineTimer = (): void => {
      const next = deadline - Date.now();
      if (next <= 0) {
        finish(undefined);
        return;
      }
      timer = setTimeout(armDeadlineTimer, Math.min(next, 2_147_483_647));
    };
    armDeadlineTimer();
    const subscribe = Promise.resolve(this.#source.subscribe(input.topic, message => {
      // A retained MQTT state is a broker replay and predates this command,
      // even when its local receive timestamp is newer than the request.
      if (message.retained) return;
      if (publishedAt === undefined || Date.parse(message.observedAt) <= publishedAt) return;
      if (Date.parse(message.observedAt) <= Date.parse(input.afterObservedAt)) return;
      finish({
        eventId: `mqtt-observation-${this.#nextEventId++}`,
        targetDeviceId: this.#targetDeviceId,
        topic: message.topic,
        observedAt: message.observedAt,
        receivedAt: message.receivedAt,
        payload: message.payload,
      });
    })).then(value => {
      unsubscribe = value;
      if (settled) unsubscribe();
    }, error => {
      finish(undefined, error);
      throw error;
    });
    await subscribe;
    return {
      ready: true,
      markPublished(value) {
        const parsed = Date.parse(value);
        if (!Number.isFinite(parsed)) throw new MqttDeviceCommandError("invalid_request", "MQTT publish timestamp is invalid");
        publishedAt = parsed;
      },
      wait: () => result,
      cancel: () => finish(undefined),
    };
  }
}

export type MqttDeviceCommandExecutionResultV1 = {
  readonly receipt: MqttDeviceCommandPublishReceiptV1;
  readonly verification: MqttDeviceCommandVerificationV1;
};

export class MqttDeviceCommandError extends Error {
  constructor(readonly code: "invalid_binding" | "invalid_request" | "binding_conflict" | "publish_failed" | "observation_failed", message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = "MqttDeviceCommandError";
  }
}

/** Publishes a mapped MQTT command exactly once and verifies a newer reported state. */
export class MqttDeviceCommandExecutor {
  async execute(
    binding: MqttDeviceCommandBindingV1,
    request: MqttDeviceCommandRequestV1,
    publisher: MqttDeviceCommandPublisherV1,
    observations: MqttDeviceCommandObservationSourceV1,
  ): Promise<MqttDeviceCommandExecutionResultV1> {
    if (!isMqttDeviceCommandBindingV1(binding)) throw new MqttDeviceCommandError("invalid_binding", "MQTT command binding is invalid");
    if (!isMqttDeviceCommandRequestV1(request)) throw new MqttDeviceCommandError("invalid_request", "MQTT command request is invalid");
    if (request.bindingId !== binding.bindingId || request.targetDeviceId !== binding.targetDeviceId
      || request.connectionRevision !== binding.connectionRevision) {
      throw new MqttDeviceCommandError("binding_conflict", "MQTT command target or connection revision changed");
    }
    let observationHandle: MqttDeviceCommandObservationHandleV1 | undefined;
    const observationInput = {
      targetDeviceId: binding.targetDeviceId,
      topic: binding.stateTopic,
      afterObservedAt: request.requestedAt,
      deadlineAt: request.deadlineAt,
    };
    try {
      observationHandle = await observations.prepareObservation?.(observationInput, { deferUntilPublish: true });
    } catch (error) {
      throw new MqttDeviceCommandError("observation_failed", "MQTT observation subscription failed", { cause: error });
    }
    if (observationHandle?.ready === false) {
      observationHandle.cancel();
      throw new MqttDeviceCommandError("observation_failed", "MQTT command deadline elapsed before publish");
    }
    let receipt: MqttDeviceCommandPublishReceiptV1;
    try {
      receipt = await publisher.publish(binding.commandTopic, request.payload);
    } catch (error) {
      observationHandle?.cancel();
      throw new MqttDeviceCommandError("publish_failed", "MQTT command publish failed", { cause: error });
    }
    if (!isMqttDeviceCommandPublishReceiptV1(receipt) || Date.parse(receipt.publishedAt) < Date.parse(request.requestedAt)) {
      observationHandle?.cancel();
      throw new MqttDeviceCommandError("publish_failed", "MQTT publisher returned an invalid receipt");
    }
    observationHandle?.markPublished?.(receipt.publishedAt);

    let observation: MqttDeviceCommandObservationV1 | undefined;
    try {
      observation = observationHandle
        ? await observationHandle.wait()
        : await observations.waitForObservation(observationInput);
    } catch (error) {
      return { receipt, verification: { status: "unknown", reason: "transport_ambiguous" } };
    } finally {
      observationHandle?.cancel();
    }
    if (!observation) return { receipt, verification: { status: "timeout", reason: "observation_timeout" } };
    if (!isMqttDeviceCommandObservationV1(observation)) {
      throw new MqttDeviceCommandError("observation_failed", "MQTT observation source returned an invalid observation");
    }
    if (observation.targetDeviceId !== binding.targetDeviceId || observation.topic !== binding.stateTopic) {
      throw new MqttDeviceCommandError("observation_failed", "MQTT observation is outside the command binding");
    }
    if (Date.parse(observation.observedAt) <= Date.parse(receipt.publishedAt)) {
      return {
        receipt,
        verification: { status: "stale", reason: "observation_stale", eventId: observation.eventId, observedAt: observation.observedAt },
      };
    }
    const observedAt = Date.parse(observation.observedAt);
    const receivedAt = Date.parse(observation.receivedAt);
    if (receivedAt > Date.parse(request.deadlineAt)
      || receivedAt - observedAt > binding.freshnessTtlMs) {
      return {
        receipt,
        verification: { status: "stale", reason: "observation_stale", eventId: observation.eventId, observedAt: observation.observedAt },
      };
    }
    const expected = readPath(request.payload, binding.commandValuePath);
    const actual = readPath(observation.payload, binding.stateValuePath);
    if (expected === undefined || actual === undefined || !sameJson(expected, actual)) {
      return {
        receipt,
        verification: { status: "mismatch", reason: "state_mismatch", eventId: observation.eventId, observedAt: observation.observedAt },
      };
    }
    return {
      receipt,
      verification: { status: "verified", eventId: observation.eventId, observedAt: observation.observedAt },
    };
  }
}

function readPath(value: JsonValue, path: string): JsonValue | undefined {
  let current: JsonValue = value;
  for (const segment of path.split(".")) {
    if (typeof current !== "object" || current === null || Array.isArray(current)) return undefined;
    const record = current as unknown as { readonly [key: string]: JsonValue };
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
  const leftRecord = left as unknown as { readonly [key: string]: JsonValue };
  const rightRecord = right as unknown as { readonly [key: string]: JsonValue };
  const leftKeys = Object.keys(leftRecord).sort();
  const rightKeys = Object.keys(rightRecord).sort();
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => key === rightKeys[index] && sameJson(leftRecord[key]!, rightRecord[key]!));
}
