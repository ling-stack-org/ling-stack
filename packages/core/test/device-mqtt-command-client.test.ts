import assert from "node:assert/strict";
import { createServer, type Socket } from "node:net";
import test from "node:test";

import { Mqtt311DeviceEventSource } from "../dist/index.js";

test("MQTT source publishes a concrete JSON command after broker connect", async () => {
  const server = createServer();
  const received = new Promise<{ readonly header: number; readonly payload: Buffer<ArrayBufferLike> }>((resolve, reject) => {
    server.once("connection", socket => installBroker(socket, resolve, reject));
  });
  await listen(server);
  const port = (server.address() as { port: number }).port;
  const source = new Mqtt311DeviceEventSource({ url: `mqtt://127.0.0.1:${port}`, clientId: "command-client" });
  const receipt = await source.publish("devices/1/set", { setpoint: 23 });
  assert.equal(receipt.status, "published");
  const packet = await received;
  assert.equal(packet.header, 0x30);
  const topicLength = packet.payload.readUInt16BE(0);
  assert.equal(packet.payload.subarray(2, 2 + topicLength).toString("utf8"), "devices/1/set");
  assert.deepEqual(JSON.parse(packet.payload.subarray(2 + topicLength).toString("utf8")), { setpoint: 23 });
  source.close();
  await close(server);
});

function installBroker(socket: Socket, resolve: (packet: { readonly header: number; readonly payload: Buffer<ArrayBufferLike> }) => void, reject: (error: Error) => void): void {
  let buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  socket.on("data", chunk => {
    buffer = Buffer.concat([buffer, Buffer.from(chunk)]);
    while (true) {
      const packet = takePacket(buffer);
      if (!packet) return;
      buffer = packet.remainder;
      if ((packet.header >> 4) === 1) socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]));
      if ((packet.header >> 4) === 3) resolve({ header: packet.header, payload: packet.payload });
    }
  });
  socket.on("error", reject);
}

function takePacket(buffer: Buffer<ArrayBufferLike>): { readonly header: number; readonly payload: Buffer<ArrayBufferLike>; readonly remainder: Buffer<ArrayBufferLike> } | undefined {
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

function listen(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
}

function close(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
