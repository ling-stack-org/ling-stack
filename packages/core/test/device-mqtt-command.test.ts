import assert from "node:assert/strict";
import test from "node:test";

import { MqttDeviceCommandError, MqttDeviceCommandExecutor, MqttDeviceEventObservationSource } from "../dist/index.js";
import type { MqttDeviceEventMessageV1 } from "@ling-stack/contracts";

const binding = {
  schemaVersion: "1.0" as const,
  bindingId: "hvac-setpoint",
  targetDeviceId: "hvac-1",
  capabilityId: "hvac.setpoint.write",
  commandTopic: "hvac/1/set",
  stateTopic: "hvac/1/state",
  commandValuePath: "setpoint",
  stateValuePath: "setpoint",
  connectionRevision: "conn-1",
  freshnessTtlMs: 10_000,
};

const request = {
  schemaVersion: "1.0" as const,
  commandId: "command-1",
  dispatchId: "dispatch-1",
  bindingId: binding.bindingId,
  targetDeviceId: binding.targetDeviceId,
  ownerKind: "mobile" as const,
  ownerId: "phone-1",
  connectionRevision: "conn-1",
  payload: { setpoint: 23 },
  requestedAt: "2026-11-30T12:00:00.000Z",
  deadlineAt: "2026-11-30T12:00:10.000Z",
};

const publisher = {
  async publish(topic: string, payload: unknown) {
    assert.equal(topic, "hvac/1/set");
    assert.deepEqual(payload, { setpoint: 23 });
    return { status: "published" as const, publishedAt: "2026-11-30T12:00:00.100Z" };
  },
};

test("MQTT command verifies a fresh matching device report", async () => {
  const result = await new MqttDeviceCommandExecutor().execute(binding, request, publisher, {
    async waitForObservation(input) {
      assert.deepEqual(input, { targetDeviceId: "hvac-1", topic: "hvac/1/state", afterObservedAt: request.requestedAt, deadlineAt: request.deadlineAt });
      return { eventId: "event-1", targetDeviceId: "hvac-1", topic: "hvac/1/state", observedAt: "2026-11-30T12:00:01.000Z", receivedAt: "2026-11-30T12:00:01.100Z", payload: { setpoint: 23 } };
    },
  });
  assert.equal(result.verification.status, "verified");
  assert.equal(result.verification.eventId, "event-1");
});

test("MQTT command arms the observation before publishing", async () => {
  const order: string[] = [];
  const result = await new MqttDeviceCommandExecutor().execute(binding, request, {
    async publish() {
      order.push("publish");
      return { status: "published" as const, publishedAt: request.requestedAt };
    },
  }, {
    async prepareObservation() {
      order.push("prepare");
      return {
        async wait() {
          order.push("wait");
          return {
            eventId: "event-prepared",
            targetDeviceId: binding.targetDeviceId,
            topic: binding.stateTopic,
            observedAt: "2026-11-30T12:00:01.000Z",
            receivedAt: "2026-11-30T12:00:01.100Z",
            payload: { setpoint: 23 },
          };
        },
        cancel() { order.push("cancel"); },
      };
    },
    async waitForObservation() {
      throw new Error("fallback observation must not be used");
    },
  });
  assert.equal(result.verification.status, "verified");
  assert.deepEqual(order, ["prepare", "publish", "wait", "cancel"]);
});

test("MQTT prepared observation ignores reports before publish and accepts one after markPublished", async () => {
  let handler: ((message: MqttDeviceEventMessageV1) => void) | undefined;
  const source = new MqttDeviceEventObservationSource({ targetDeviceId: binding.targetDeviceId, source: {
    subscribe(topic, onMessage) {
      assert.equal(topic, binding.stateTopic);
      handler = onMessage;
      return () => undefined;
    },
  } });
  const observation = await source.prepareObservation({
    targetDeviceId: binding.targetDeviceId,
    topic: binding.stateTopic,
    afterObservedAt: request.requestedAt,
    deadlineAt: "2999-11-30T12:00:10.000Z",
  }, { deferUntilPublish: true });
  handler!({ transport: "mqtt", topic: binding.stateTopic, payload: { setpoint: 22 }, observedAt: "2026-11-30T12:00:01.000Z", receivedAt: "2026-11-30T12:00:01.100Z", retained: false });
  observation.markPublished!("2026-11-30T12:00:02.000Z");
  handler!({ transport: "mqtt", topic: binding.stateTopic, payload: { setpoint: 23 }, observedAt: "2026-11-30T12:00:03.000Z", receivedAt: "2026-11-30T12:00:03.100Z", retained: false });
  const result = await observation.wait();
  observation.cancel();
  assert.equal(result?.eventId, "mqtt-observation-1");
  assert.deepEqual(result?.payload, { setpoint: 23 });
});

test("MQTT command does not publish after a prepared observation deadline", async () => {
  let publishCalls = 0;
  let cancelCalls = 0;
  await assert.rejects(
    () => new MqttDeviceCommandExecutor().execute(binding, request, {
      async publish() {
        publishCalls += 1;
        return { status: "published" as const, publishedAt: request.requestedAt };
      },
    }, {
      async prepareObservation() {
        return { ready: false, wait: async () => undefined, cancel() { cancelCalls += 1; } };
      },
      async waitForObservation() {
        throw new Error("fallback observation must not be used");
      },
    }),
    (error: unknown) => error instanceof MqttDeviceCommandError && error.code === "observation_failed",
  );
  assert.equal(publishCalls, 0);
  assert.equal(cancelCalls, 1);
});

test("MQTT command marks an observation before waiting and reports early state as stale", async () => {
  let markedPublishedAt: string | undefined;
  const result = await new MqttDeviceCommandExecutor().execute(binding, request, {
    async publish() {
      return { status: "published" as const, publishedAt: "2026-11-30T12:00:05.000Z" };
    },
  }, {
    async prepareObservation() {
      return {
        markPublished(value: string) { markedPublishedAt = value; },
        async wait() {
          return {
            eventId: "event-before-publish-receipt",
            targetDeviceId: binding.targetDeviceId,
            topic: binding.stateTopic,
            observedAt: "2026-11-30T12:00:03.000Z",
            receivedAt: "2026-11-30T12:00:03.100Z",
            payload: { setpoint: 23 },
          };
        },
        cancel() {},
      };
    },
    async waitForObservation() {
      throw new Error("fallback observation must not be used");
    },
  });
  assert.equal(markedPublishedAt, "2026-11-30T12:00:05.000Z");
  assert.equal(result.verification.status, "stale");
  assert.equal(result.verification.reason, "observation_stale");
});

test("MQTT command does not treat broker publish as device success", async () => {
  const executor = new MqttDeviceCommandExecutor();
  const timeout = await executor.execute(binding, request, publisher, { waitForObservation: async () => undefined });
  assert.equal(timeout.verification.status, "timeout");
  const mismatch = await executor.execute(binding, request, publisher, {
    waitForObservation: async () => ({ eventId: "event-2", targetDeviceId: "hvac-1", topic: "hvac/1/state", observedAt: "2026-11-30T12:00:01.000Z", receivedAt: "2026-11-30T12:00:01.100Z", payload: { setpoint: 24 } }),
  });
  assert.equal(mismatch.verification.status, "mismatch");
  const stale = await executor.execute(binding, request, publisher, {
    waitForObservation: async () => ({ eventId: "event-3", targetDeviceId: "hvac-1", topic: "hvac/1/state", observedAt: "2026-11-30T12:00:01.000Z", receivedAt: "2026-11-30T12:00:20.000Z", payload: { setpoint: 23 } }),
  });
  assert.equal(stale.verification.status, "stale");
});

test("MQTT command fences a changed target binding", async () => {
  await assert.rejects(
    () => new MqttDeviceCommandExecutor().execute(binding, { ...request, connectionRevision: "conn-2" }, publisher, { waitForObservation: async () => undefined }),
    (error: unknown) => error instanceof MqttDeviceCommandError && error.code === "binding_conflict",
  );
});

test("MQTT observation source waits for a report newer than dispatch", async () => {
  let handler: ((message: MqttDeviceEventMessageV1) => void) | undefined;
  let unsubscribed = false;
  const source = new MqttDeviceEventObservationSource({ targetDeviceId: "hvac-1", source: {
    subscribe(topic, onMessage) {
      assert.equal(topic, "hvac/1/state");
      handler = onMessage;
      return () => { unsubscribed = true; };
    },
  } });
  const result = source.waitForObservation({ targetDeviceId: "hvac-1", topic: "hvac/1/state", afterObservedAt: request.requestedAt, deadlineAt: "2999-11-30T12:00:10.000Z" });
  handler!({ transport: "mqtt", topic: "hvac/1/state", payload: { setpoint: 23 }, observedAt: "2026-11-30T12:00:02.000Z", receivedAt: "2026-11-30T12:00:02.100Z", retained: true });
  handler!({ transport: "mqtt", topic: "hvac/1/state", payload: { setpoint: 23 }, observedAt: "2026-11-30T11:59:59.000Z", receivedAt: "2026-11-30T12:00:00.100Z", retained: false });
  handler!({ transport: "mqtt", topic: "hvac/1/state", payload: { setpoint: 23 }, observedAt: "2026-11-30T12:00:01.000Z", receivedAt: "2026-11-30T12:00:01.100Z", retained: false });
  assert.equal((await result)?.eventId, "mqtt-observation-1");
  assert.equal(unsubscribed, true);
});
