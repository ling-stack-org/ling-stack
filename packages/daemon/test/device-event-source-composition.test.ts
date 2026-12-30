import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  createDaemonDeviceEventSourceRuntime,
  readDeviceEventSourceConfiguration,
} from "../dist/index.js";

const binding = {
  schemaVersion: "1.0",
  bindingId: "event-binding-1",
  streamId: "device-events-1",
  targetDeviceId: "device-1",
  ownerKind: "daemon",
  ownerId: "owner-1",
  generation: 1,
  subjectKind: "device",
  subjectId: "device-1",
  kind: "device_state",
  freshnessTtlMs: 30_000,
  provenance: ["mqtt-loopback-fixture"],
  redactionClass: "public",
  transport: "mqtt",
  topic: "devices/device-1/state",
};

function withConfig(value: unknown, callback: (path: string, directory: string) => Promise<void> | void): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "ling-event-source-config-"));
  const path = join(directory, "sources.json");
  writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
  chmodSync(path, 0o600);
  return Promise.resolve(callback(path, directory)).finally(() => rmSync(directory, { recursive: true, force: true }));
}

test("event source configuration validates the shared binding and stream identity", async () => {
  await withConfig({ streamId: binding.streamId, bindings: [{ binding, source: { url: "mqtt://127.0.0.1:1", connectTimeoutMs: 100 } }] }, path => {
    const parsed = readDeviceEventSourceConfiguration(path);
    assert.equal(parsed.streamId, binding.streamId);
    const parsedBinding = parsed.bindings[0]?.binding;
    assert.equal(parsedBinding?.transport === "mqtt" ? parsedBinding.topic : undefined, binding.topic);
  });
  await withConfig({ streamId: binding.streamId, bindings: [{ binding: { ...binding, streamId: "other-stream" }, source: { url: "mqtt://127.0.0.1:1" } }] }, path => {
    assert.throws(() => readDeviceEventSourceConfiguration(path), /does not match streamId/);
  });
});

test("event source composition attempts a configured local broker and fails closed", async () => {
  await withConfig({ streamId: binding.streamId, bindings: [{ binding, source: { url: "mqtt://127.0.0.1:1", connectTimeoutMs: 100 } }] }, async (path, directory) => {
    const composed = createDaemonDeviceEventSourceRuntime(path, join(directory, "events.sqlite"));
    await assert.rejects(composed.start());
    composed.close();
  });
});

test("event source composition subscribes a loopback MQTT broker and appends the durable event", async () => {
  const server = createServer(socket => installFixtureBroker(socket));
  await listen(server);
  const port = (server.address() as { port: number }).port;
  try {
    await withConfig({ streamId: binding.streamId, bindings: [{ binding, source: { url: `mqtt://127.0.0.1:${port}`, connectTimeoutMs: 500 } }] }, async (path, directory) => {
      const composed = createDaemonDeviceEventSourceRuntime(path, join(directory, "events.sqlite"));
      try {
        await composed.start();
        const events = await waitForEventCount(composed.stream, 1);
        assert.equal(events.length, 1);
        assert.equal(events[0]?.subjectId, binding.subjectId);
        assert.deepEqual(events[0]?.payload, {
          transport: "mqtt",
          topic: binding.topic,
          retained: true,
          value: { temperature: 21 },
        });
      } finally {
        composed.close();
      }
    });
  } finally {
    await close(server);
  }
});

async function waitForEventCount<T>(stream: { events(): readonly T[] }, count: number): Promise<readonly T[]> {
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    const events = stream.events();
    if (events.length >= count) return events;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return stream.events();
}

function installFixtureBroker(socket: Socket): void {
  let buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  socket.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, Buffer.from(chunk)]) as Buffer<ArrayBufferLike>;
    while (true) {
      const packet = takePacket(buffer);
      if (!packet) return;
      buffer = packet.remainder as Buffer<ArrayBufferLike>;
      if ((packet.header >> 4) === 1) socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]));
      if ((packet.header >> 4) === 8) {
        socket.write(Buffer.from([0x90, 0x03, packet.payload[0]!, packet.payload[1]!, 0x00]));
        socket.write(encodePublish(0x31, binding.topic, JSON.stringify({ temperature: 21 })));
      }
    }
  });
}

function takePacket(buffer: Buffer): { readonly header: number; readonly payload: Buffer; readonly remainder: Buffer } | undefined {
  if (buffer.length < 2) return undefined;
  let value = 0;
  let multiplier = 1;
  let index = 1;
  for (; index <= 4; index += 1) {
    const byte = buffer[index];
    if (byte === undefined) return undefined;
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) break;
    multiplier *= 128;
  }
  if (index > 4) throw new Error("invalid MQTT remaining length");
  const total = index + 1 + value;
  if (buffer.length < total) return undefined;
  return { header: buffer[0]!, payload: buffer.subarray(index + 1, total), remainder: buffer.subarray(total) };
}

function encodePublish(header: number, topic: string, value: string): Buffer {
  const topicBytes = Buffer.from(topic, "utf8");
  const payload = Buffer.from(value, "utf8");
  const body = Buffer.concat([uint16(topicBytes.length), topicBytes, payload]);
  return Buffer.concat([Buffer.from([header]), encodeRemainingLength(body.length), body]);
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
