import assert from "node:assert/strict";
import test from "node:test";

import { NativeMobileMqttCommandAdapter } from "../src/device/mobile-mqtt-command-native-adapter.ts";

const profile = {
  schemaVersion: "1.0" as const,
  capabilityId: "switch.set",
  commandTopic: "device/1/set",
  stateTopic: "device/1/state",
  commandValuePath: "state",
  stateValuePath: "state",
  profileRevision: "profile-1",
  freshnessTtlMs: 5_000,
  timeoutMs: 2_000,
};
const connection = { transport: "lan" as const, targetDeviceId: "device-1", ownerId: "owner-1", endpointRef: "mqtt://broker.local:1883", connectionRevision: "connection-1", profile };
const binding = { transport: "lan" as const, protocol: "mqtt" as const, endpointRef: connection.endpointRef, connectionRevision: connection.connectionRevision, protocolProfile: profile, requiresOsPermission: false, requiresTargetAuthorization: true, networkScoped: true };

function packet(...bytes: number[]): string {
  const value = Uint8Array.from(bytes);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < value.length; index += 3) {
    const a = value[index]!; const b = value[index + 1]; const c = value[index + 2];
    output += alphabet[a >> 2]; output += alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)]; output += b === undefined ? "=" : alphabet[((b & 15) << 2) | ((c ?? 0) >> 6)]; output += c === undefined ? "=" : alphabet[c & 63];
  }
  return output;
}

test("native MQTT adapter uses the TCP module for connect, QoS1 publish, and state observation", async () => {
  const requests: string[] = [];
  const api = {
    async open(host: string, port: number) { assert.equal(host, "broker.local"); assert.equal(port, 1883); return "mqtt-handle"; },
    async request(_handle: string, payloadBase64: string) {
      requests.push(payloadBase64);
      if (requests.length === 1) return packet(0x20, 0x02, 0x00, 0x00);
      if (requests.length === 2) return packet(0x90, 0x03, 0x00, 0x02, 0x00);
      if (requests.length === 3) return packet(0x40, 0x02, 0x00, 0x03);
      return packet(0x30, 0x1e, 0x00, 0x0e, 0x64, 0x65, 0x76, 0x69, 0x63, 0x65, 0x2f, 0x31, 0x2f, 0x73, 0x74, 0x61, 0x74, 0x65, 0x7b, 0x22, 0x73, 0x74, 0x61, 0x74, 0x65, 0x22, 0x3a, 0x74, 0x72, 0x75, 0x65, 0x7d);
    },
    async close(handle: string) { assert.equal(handle, "mqtt-handle"); },
  };
  const adapter = new NativeMobileMqttCommandAdapter({ api, clientId: "ling-mobile-1", now: () => "2026-12-27T12:00:00.000Z" });
  const connected = await adapter.connect(connection);
  assert.deepEqual(connected, { connectionRevision: "connection-1", profileRevision: "profile-1" });
  const receipt = await adapter.publish({ ...connection, topic: profile.commandTopic, payload: { state: true } });
  assert.equal(receipt.status, "published");
  const observation = await adapter.waitForObservation({ ...connection, topic: profile.stateTopic, afterObservedAt: "2026-12-27T11:59:59.000Z", deadlineAt: "2026-12-27T12:00:02.000Z" });
  assert.equal(observation?.targetDeviceId, "device-1");
  assert.deepEqual(observation?.payload, { state: true });
  assert.equal(requests.length, 4);
  const publishBytes = Uint8Array.from(Buffer.from(requests[2]!, "base64"));
  assert.deepEqual(Array.from(publishBytes.slice(-14)), Array.from(new TextEncoder().encode('{"state":true}')));
  await adapter.disconnect(connection);
});

test("native MQTT adapter resolves credentials before opening the broker socket", async () => {
  const calls: string[] = [];
  const adapter = new NativeMobileMqttCommandAdapter({
    api: {
      async open() { calls.push("open"); return "mqtt-handle"; },
      async request(_handle, payloadBase64) {
        calls.push(`request:${Buffer.from(payloadBase64, "base64").toString("utf8")}`);
        return packet(0x20, 0x02, 0x00, 0x00);
      },
      async close() {},
    },
    clientId: "ling-mobile-1",
    resolveCredentials: async input => {
      calls.push(`resolve:${input.targetDeviceId}:${input.connectionRevision}`);
      return { username: "broker-user", password: "broker-secret" };
    },
  });
  await adapter.connect(connection);
  assert.equal(calls[0], "resolve:device-1:connection-1");
  assert.equal(calls[1], "open");
  assert.match(calls[2]!, /broker-user/);
  assert.match(calls[2]!, /broker-secret/);
  await adapter.disconnect(connection);
});

test("native MQTT adapter does not open a socket when credential resolution fails", async () => {
  let opens = 0;
  const adapter = new NativeMobileMqttCommandAdapter({
    api: {
      async open() { opens += 1; return "unused"; },
      async request() { return packet(0x20, 0x02, 0x00, 0x00); },
      async close() {},
    },
    clientId: "ling-mobile-1",
    resolveCredentials: async () => { throw new Error("credential_delivery_forbidden: super-secret-value"); },
  });
  await assert.rejects(() => adapter.connect(connection), error => {
    assert.match(String(error), /credential delivery failed/);
    assert.doesNotMatch(String(error), /super-secret-value/);
    return true;
  });
  assert.equal(opens, 0);
});

test("native MQTT adapter does not reuse a consumed credential lease after disconnect", async () => {
  let resolves = 0;
  const adapter = new NativeMobileMqttCommandAdapter({
    api: {
      async open() { return "mqtt-handle"; },
      async request() { return packet(0x20, 0x02, 0x00, 0x00); },
      async close() {},
    },
    clientId: "ling-mobile-1",
    resolveCredentials: async () => {
      resolves += 1;
      return { username: "broker-user", password: "broker-secret" };
    },
  });
  await adapter.connect(connection);
  await adapter.disconnect(connection);
  await assert.rejects(() => adapter.connect(connection), /already been consumed/);
  assert.equal(resolves, 1);
});

test("native MQTT adapter consumes a lease when opaque credential parsing fails", async () => {
  let resolves = 0;
  const adapter = new NativeMobileMqttCommandAdapter({
    api: {
      async open() { throw new Error("socket must not open"); },
      async request() { return packet(0x20, 0x02, 0x00, 0x00); },
      async close() {},
    },
    clientId: "ling-mobile-1",
    resolveCredentials: async () => {
      resolves += 1;
      throw new Error("opaque credential parse failed");
    },
  });
  await assert.rejects(() => adapter.connect(connection), /credential delivery failed/);
  await assert.rejects(() => adapter.connect(connection), /already been consumed/);
  assert.equal(resolves, 1);
});

test("native MQTT adapter rejects a mismatched or denied SUBACK", async () => {
  for (const suback of [packet(0x90, 0x03, 0x00, 0x04, 0x00), packet(0x90, 0x03, 0x00, 0x02, 0x80)]) {
    const adapter = new NativeMobileMqttCommandAdapter({
      api: {
        async open() { return "mqtt-handle"; },
        async request(_handle, payloadBase64) {
          const bytes = Uint8Array.from(Buffer.from(payloadBase64, "base64"));
          return bytes[0] === 0x10 ? packet(0x20, 0x02, 0x00, 0x00) : suback;
        },
        async close() {},
      },
      clientId: "ling-mobile-1",
    });
    await adapter.connect(connection);
    await assert.rejects(() => adapter.publish({ ...connection, topic: profile.commandTopic, payload: { state: true } }), /subscription/);
  }
});

test("native MQTT adapter ignores retained state and keeps the broker receive timestamp", async () => {
  const nowValues = [
    "2026-12-27T12:00:00.000Z",
    "2026-12-27T12:00:01.000Z",
    "2026-12-27T12:00:05.000Z",
    "2026-12-27T12:00:05.000Z",
  ];
  const api = {
    async open() { return "mqtt-handle"; },
    async request(_handle: string, payloadBase64: string) {
      const bytes = Uint8Array.from(Buffer.from(payloadBase64, "base64"));
      if (bytes[0] === 0x10) return packet(0x20, 0x02, 0x00, 0x00);
      if (bytes[0] === 0x82) {
        return packet(
          0x90, 0x03, 0x00, 0x02, 0x00,
          0x31, 0x1f, 0x00, 0x0e, 0x64, 0x65, 0x76, 0x69, 0x63, 0x65, 0x2f, 0x31, 0x2f, 0x73, 0x74, 0x61, 0x74, 0x65, 0x7b, 0x22, 0x73, 0x74, 0x61, 0x74, 0x65, 0x22, 0x3a, 0x66, 0x61, 0x6c, 0x73, 0x65, 0x7d,
        );
      }
      return packet(
        0x30, 0x1e, 0x00, 0x0e, 0x64, 0x65, 0x76, 0x69, 0x63, 0x65, 0x2f, 0x31, 0x2f, 0x73, 0x74, 0x61, 0x74, 0x65, 0x7b, 0x22, 0x73, 0x74, 0x61, 0x74, 0x65, 0x22, 0x3a, 0x74, 0x72, 0x75, 0x65, 0x7d,
      );
    },
    async close() {},
  };
  const adapter = new NativeMobileMqttCommandAdapter({ api, clientId: "ling-mobile-1", now: () => nowValues.shift() ?? "2026-12-27T12:00:05.000Z" });
  await adapter.connect(connection);
  const observation = await adapter.waitForObservation({ ...connection, topic: profile.stateTopic, afterObservedAt: "2026-12-27T11:59:59.000Z", deadlineAt: "2026-12-27T12:00:06.000Z" });
  assert.equal(observation?.observedAt, "2026-12-27T12:00:05.000Z");
  assert.deepEqual(observation?.payload, { state: true });
});

test("native MQTT adapter fails closed for mqtts without a certificate pin", async () => {
  const adapter = new NativeMobileMqttCommandAdapter({ api: { open: async () => "unused", request: async () => "", close: async () => {} }, clientId: "ling-mobile-1" });
  await assert.rejects(() => adapter.connect({ ...connection, endpointRef: "mqtts://broker.local:8883" }), /certificate SHA-256 pin/);
});

test("native MQTT adapter selects pinned TLS for a mqtts profile", async () => {
  const calls: string[] = [];
  const pin = "a".repeat(64);
  const tlsConnection = {
    ...connection,
    endpointRef: "mqtts://broker.local:8883",
    profile: { ...profile, tlsCertificateSha256: pin },
  };
  const adapter = new NativeMobileMqttCommandAdapter({
    api: {
      async open() { throw new Error("plain socket must not be selected"); },
      async openTls(host, port, timeoutMs, certificateSha256) {
        calls.push(`${host}:${port}:${timeoutMs}:${certificateSha256}`);
        return "tls-mqtt";
      },
      async request() { return packet(0x20, 0x02, 0x00, 0x00); },
      async close(handle) { assert.equal(handle, "tls-mqtt"); },
    },
    clientId: "ling-mobile-1",
  });
  await adapter.connect(tlsConnection);
  assert.deepEqual(calls, [`broker.local:8883:10000:${pin}`]);
  await adapter.disconnect(tlsConnection);
});

test("native MQTT adapter selects the wired TCP socket for USB Ethernet", async () => {
  const calls: string[] = [];
  const adapter = new NativeMobileMqttCommandAdapter({
    api: {
      async open() { throw new Error("LAN socket must not be selected"); },
      async openWired(host, port) { calls.push(`${host}:${port}`); return "wired-mqtt"; },
      async request() { return packet(0x20, 0x02, 0x00, 0x00); },
      async close() {},
    },
    clientId: "ling-mobile-1",
  });
  const wired = { ...connection, transport: "usb_ethernet" as const };
  await adapter.connect(wired);
  assert.deepEqual(calls, ["broker.local:1883"]);
  await adapter.disconnect(wired);
});
