import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceEventSourceRuntime,
  InMemoryDeviceEventStream,
} from "../dist/index.js";
import type { CoapDeviceEventMessageV1, MqttDeviceEventMessageV1 } from "@ling-stack/contracts";

const base = {
  schemaVersion: "1.0" as const,
  streamId: "stream-1",
  targetDeviceId: "device-1",
  ownerKind: "daemon" as const,
  ownerId: "daemon-1",
  generation: 1,
  subjectKind: "device" as const,
  subjectId: "device-1",
  kind: "device_state" as const,
  freshnessTtlMs: 1_000,
  provenance: ["mqtt:bench"],
  redactionClass: "public" as const,
};

test("event source runtime maps MQTT and CoAP observations into the owning stream", async () => {
  const stream = new InMemoryDeviceEventStream();
  const runtime = new DeviceEventSourceRuntime({ stream, now: () => "2026-11-29T17:00:02.000Z" });
  const mqttBinding = { ...base, bindingId: "binding-mqtt", transport: "mqtt" as const, topic: "bench/temperature" };
  const coapBinding = { ...base, bindingId: "binding-coap", transport: "coap" as const, resourcePath: "/temperature" };
  runtime.addBinding(mqttBinding);
  runtime.addBinding(coapBinding);
  let mqttHandler: ((message: MqttDeviceEventMessageV1) => void) | undefined;
  let coapHandler: ((message: CoapDeviceEventMessageV1) => void) | undefined;
  let mqttClosed = false;
  let coapClosed = false;
  await runtime.subscribeMqtt("binding-mqtt", {
    subscribe(topic, onMessage) {
      assert.equal(topic, "bench/temperature");
      mqttHandler = onMessage;
      return () => { mqttClosed = true; };
    },
  });
  await runtime.subscribeCoap("binding-coap", {
    observe(resourcePath, onMessage) {
      assert.equal(resourcePath, "/temperature");
      coapHandler = onMessage;
      return () => { coapClosed = true; };
    },
  });
  const mqtt = {
    transport: "mqtt" as const, topic: "bench/temperature", payload: { value: 21 },
    observedAt: "2026-11-29T17:00:00.000Z", receivedAt: "2026-11-29T17:00:00.100Z", retained: false,
  } satisfies MqttDeviceEventMessageV1;
  const coap = {
    transport: "coap" as const, resourcePath: "/temperature", payload: { value: 22 }, observeSequence: 1,
    observedAt: "2026-11-29T17:00:01.000Z", receivedAt: "2026-11-29T17:00:01.100Z",
  } satisfies CoapDeviceEventMessageV1;
  mqttHandler!(mqtt);
  coapHandler!(coap);
  assert.equal(stream.events().length, 2);
  assert.equal(stream.events()[1]?.sequence, 2);
  assert.equal(runtime.expire("binding-mqtt").status, "appended");
  assert.equal(runtime.expire("binding-mqtt").status, "stale");
  assert.equal(stream.events()[2]?.kind, "health");
  assert.equal(runtime.ingest("binding-mqtt", {
    transport: "mqtt", topic: "bench/temperature", payload: { value: 23 },
    observedAt: "2026-11-29T17:00:03.000Z", receivedAt: "2026-11-29T17:00:03.100Z", retained: false,
  }).status, "appended");
  assert.equal(runtime.expire("binding-mqtt", "2026-11-29T17:00:05.000Z").status, "appended");
  runtime.close();
  assert.equal(mqttClosed, true);
  assert.equal(coapClosed, true);
});

test("event source runtime rejects a binding transport mismatch and ignores stale input", async () => {
  const stream = new InMemoryDeviceEventStream();
  const runtime = new DeviceEventSourceRuntime({ stream });
  runtime.addBinding({ ...base, bindingId: "binding-mqtt", transport: "mqtt", topic: "bench/temperature" });
  await assert.rejects(runtime.subscribeCoap("binding-mqtt", { observe: () => () => {} }), { code: "invalid_binding" });
  const newer = runtime.ingest("binding-mqtt", {
    transport: "mqtt", topic: "bench/temperature", payload: 2,
    observedAt: "2026-11-29T17:00:01.000Z", receivedAt: "2026-11-29T17:00:01.100Z", retained: false,
  });
  const older = runtime.ingest("binding-mqtt", {
    transport: "mqtt", topic: "bench/temperature", payload: 1,
    observedAt: "2026-11-29T17:00:00.000Z", receivedAt: "2026-11-29T17:00:02.100Z", retained: true,
  });
  assert.equal(newer.status, "appended");
  assert.equal(older.status, "stale");
  assert.equal(stream.events().length, 1);
});

test("event source runtime replaces an existing transport subscription before reconnecting", async () => {
  const stream = new InMemoryDeviceEventStream();
  const runtime = new DeviceEventSourceRuntime({ stream });
  runtime.addBinding({ ...base, bindingId: "binding-mqtt", transport: "mqtt", topic: "bench/temperature" });
  let firstClosed = false;
  let secondClosed = false;
  await runtime.subscribeMqtt("binding-mqtt", {
    subscribe: () => () => { firstClosed = true; },
  });
  await runtime.subscribeMqtt("binding-mqtt", {
    subscribe: () => () => { secondClosed = true; },
  });
  assert.equal(firstClosed, true);
  runtime.close();
  assert.equal(secondClosed, true);
});
