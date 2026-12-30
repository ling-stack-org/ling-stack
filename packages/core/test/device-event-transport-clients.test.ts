import assert from "node:assert/strict";
import { createServer, type Socket } from "node:net";
import test from "node:test";

import {
  Mqtt311DeviceEventSource,
  Mqtt311DeviceEventSourceError,
} from "../dist/index.js";

test("MQTT 3.1.1 source performs a QoS 0 subscription and maps retained publishes", async () => {
  const server = createServer();
  const receivedPackets: number[] = [];
  server.on("connection", socket => installFixtureBroker(socket, receivedPackets));
  await listen(server);
  const port = (server.address() as { port: number }).port;
  const source = new Mqtt311DeviceEventSource({
    url: `mqtt://127.0.0.1:${port}`,
    clientId: "fixture-client",
    username: "fixture-user",
    password: "fixture-secret",
    observedAt: () => "2026-11-29T12:00:00.000Z",
  });
  let resolveMessage: ((message: unknown) => void) | undefined;
  const messagePromise = new Promise<unknown>(resolve => { resolveMessage = resolve; });
  const unsubscribe = await source.subscribe("devices/+/state", message => resolveMessage?.(message));
  const message = await messagePromise as {
    transport: string;
    topic: string;
    payload: unknown;
    observedAt: string;
    receivedAt: string;
    retained: boolean;
  };
  assert.deepEqual(message, {
    transport: "mqtt",
    topic: "devices/1/state",
    payload: { temperature: 21 },
    observedAt: "2026-11-29T12:00:00.000Z",
    receivedAt: message.receivedAt,
    retained: true,
  });
  assert.deepEqual(receivedPackets.slice(0, 2), [1, 8]);
  unsubscribe();
  source.close();
  await close(server);
});

test("MQTT source rejects a broker refusal without exposing credentials", async () => {
  const server = createServer(socket => {
    socket.resume();
    socket.once("data", (data: Buffer) => {
      assert.equal(data[0]! >> 4, 1);
      socket.write(Buffer.from([0x20, 0x02, 0x00, 0x05]));
    });
  });
  await listen(server);
  const port = (server.address() as { port: number }).port;
  const source = new Mqtt311DeviceEventSource({ url: `mqtt://127.0.0.1:${port}`, password: "secret-value" });
  await assert.rejects(source.subscribe("devices/state", () => undefined), (error: unknown) => {
    assert(error instanceof Mqtt311DeviceEventSourceError);
    assert.equal(error.code, "connection_failed");
    assert.equal(error.message.includes("secret-value"), false);
    return true;
  });
  source.close();
  await close(server);
});

test("MQTT source times out when the broker never completes CONNACK", async () => {
  const server = createServer(socket => socket.resume());
  await listen(server);
  const port = (server.address() as { port: number }).port;
  const source = new Mqtt311DeviceEventSource({ url: `mqtt://127.0.0.1:${port}`, connectTimeoutMs: 30 });
  await assert.rejects(source.subscribe("devices/state", () => undefined), (error: unknown) => {
    assert(error instanceof Mqtt311DeviceEventSourceError);
    return error.code === "connection_failed";
  });
  source.close();
  await close(server);
});

test("MQTT source times out when a broker never sends SUBACK", async () => {
  const server = createServer(socket => {
    socket.once("data", (data: Buffer) => {
      assert.equal(data[0]! >> 4, 1);
      socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]));
    });
  });
  await listen(server);
  const port = (server.address() as { port: number }).port;
  const source = new Mqtt311DeviceEventSource({ url: `mqtt://127.0.0.1:${port}`, connectTimeoutMs: 30 });
  await assert.rejects(source.subscribe("devices/state", () => undefined), (error: unknown) => {
    assert(error instanceof Mqtt311DeviceEventSourceError);
    return error.code === "subscription_failed";
  });
  source.close();
  await close(server);
});

function installFixtureBroker(socket: Socket, receivedPackets: number[]): void {
  let buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  socket.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]) as Buffer;
    while (true) {
      const packet = takePacket(buffer);
      if (!packet) return;
      buffer = packet.remainder as Buffer;
      receivedPackets.push(packet.header >> 4);
      if ((packet.header >> 4) === 1) socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]));
      if ((packet.header >> 4) === 8) {
        const packetId = packet.payload.readUInt16BE(0);
        socket.write(Buffer.from([0x90, 0x03, packet.payload[0]!, packet.payload[1]!, 0x00]));
        socket.write(encodePublish(0x31, "devices/1/state", JSON.stringify({ temperature: 21 })));
        assert.equal(packetId > 0, true);
      }
    }
  });
}

function encodePublish(header: number, topic: string, value: string): Buffer {
  const topicBuffer = Buffer.from(topic, "utf8");
  const payload = Buffer.from(value, "utf8");
  const body = Buffer.concat([uint16(topicBuffer.length), topicBuffer, payload]);
  return Buffer.concat([Buffer.from([header]), encodeRemainingLength(body.length), body]);
}

function takePacket(buffer: Buffer<ArrayBufferLike>): { readonly header: number; readonly payload: Buffer<ArrayBufferLike>; readonly remainder: Buffer<ArrayBufferLike> } | undefined {
  if (buffer.length < 2) return undefined;
  let value = 0;
  let multiplier = 1;
  let index = 1;
  for (; index < buffer.length && index <= 4; index += 1) {
    const byte = buffer[index]!;
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) break;
    multiplier *= 128;
  }
  if (index > buffer.length || index > 4 || (buffer[index]! & 0x80) !== 0) return undefined;
  const total = index + 1 + value;
  if (buffer.length < total) return undefined;
  return { header: buffer[0]!, payload: buffer.subarray(index + 1, total), remainder: buffer.subarray(total) };
}

function uint16(value: number): Buffer {
  const result = Buffer.allocUnsafe(2);
  result.writeUInt16BE(value, 0);
  return result;
}

function encodeRemainingLength(value: number): Buffer {
  const bytes: number[] = [];
  do {
    let encoded = value % 128;
    value = Math.floor(value / 128);
    if (value > 0) encoded |= 0x80;
    bytes.push(encoded);
  } while (value > 0);
  return Buffer.from(bytes);
}

function listen(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
}

function close(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
