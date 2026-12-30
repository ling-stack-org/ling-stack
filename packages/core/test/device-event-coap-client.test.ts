import assert from "node:assert/strict";
import dgram, { type Socket } from "node:dgram";
import test from "node:test";

import { CoapUdpDeviceEventSource, CoapUdpDeviceEventSourceError } from "../dist/index.js";
import { decodeCoapFrame } from "@ling-stack/contracts";

test("CoAP UDP source registers Observe, delivers notifications, acknowledges CON, and unsubscribes", async () => {
  const server = dgram.createSocket("udp4");
  const received: Array<ReturnType<typeof decodeCoapFrame>> = [];
  let requestCount = 0;
  server.on("message", (bytes, remote) => {
    const decoded = decodeCoapFrame(bytes, "tx");
    received.push(decoded);
    if (requestCount > 0) return;
    requestCount += 1;
    const token = bytes.subarray(4, 4 + (bytes[0]! & 0x0f));
    const messageId = (bytes[2]! << 8) | bytes[3]!;
    server.send(coapResponse({ type: 2, messageId, token, observe: 7, payload: JSON.stringify({ value: 21 }) }), remote.port, remote.address);
    setTimeout(() => {
      server.send(coapResponse({ type: 0, messageId: messageId + 1, token, observe: 8, payload: JSON.stringify({ value: 22 }) }), remote.port, remote.address);
    }, 10);
  });
  await bind(server);
  const port = (server.address() as { port: number }).port;
  const source = new CoapUdpDeviceEventSource({
    url: `coap://127.0.0.1:${port}`,
    now: () => "2026-11-29T12:00:01.000Z",
  });
  const messages: Array<{ payload: unknown; observeSequence: number }> = [];
  const unsubscribe = await source.observe("/sensors/temperature", message => {
    messages.push({ payload: message.payload, observeSequence: message.observeSequence });
  });
  await waitFor(() => messages.length === 2);
  assert.deepEqual(messages, [
    { payload: { value: 21 }, observeSequence: 7 },
    { payload: { value: 22 }, observeSequence: 8 },
  ]);
  unsubscribe();
  const messageCountAfterUnsubscribe = messages.length;
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(messages.length, messageCountAfterUnsubscribe);
  assert.equal(received[0]?.fields.path, "/sensors/temperature");
  assert.equal(received[0]?.fields.observe, 0);
  await waitFor(() => received.some(frame => frame.fields.type === "ack"));
  await waitFor(() => received.some(frame => frame.messageType === "coap_request" && frame.fields.observe === undefined && frame.fields.path === "/sensors/temperature"));
  source.close();
  await close(server);
});

test("CoAP UDP source reports registration timeout and rejects new observations after close", async () => {
  const server = dgram.createSocket("udp4");
  await bind(server);
  const port = (server.address() as { port: number }).port;
  const source = new CoapUdpDeviceEventSource({ url: `coap://127.0.0.1:${port}`, observeTimeoutMs: 20 });
  await assert.rejects(source.observe("/missing", () => undefined), (error: unknown) => {
    assert(error instanceof CoapUdpDeviceEventSourceError);
    assert.equal(error.code, "timeout");
    return true;
  });
  source.close();
  assert.throws(() => source.observe("/closed", () => undefined), (error: unknown) => {
    assert(error instanceof CoapUdpDeviceEventSourceError);
    assert.equal(error.code, "closed");
    return true;
  });
  await close(server);
});

function coapResponse(input: { readonly type: 0 | 2; readonly messageId: number; readonly token: Uint8Array; readonly observe: number; readonly payload: string }): Buffer {
  const payload = Buffer.from(input.payload, "utf8");
  const observe = encodeUnsigned(input.observe);
  const options = Buffer.concat([Buffer.from([(6 << 4) | observe.length]), observe]);
  return Buffer.concat([
    Buffer.from([(1 << 6) | (input.type << 4) | input.token.length, 69, input.messageId >> 8, input.messageId & 0xff]),
    Buffer.from(input.token), options, Buffer.from([0xff]), payload,
  ]);
}

function encodeUnsigned(value: number): Buffer {
  if (value === 0) return Buffer.alloc(0);
  const bytes: number[] = [];
  while (value > 0) {
    bytes.unshift(value & 0xff);
    value = Math.floor(value / 256);
  }
  return Buffer.from(bytes);
}

function bind(server: Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.bind(0, "127.0.0.1", () => resolve());
  });
}

function close(server: Socket): Promise<void> {
  return new Promise(resolve => server.close(() => resolve()));
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error("fixture condition timed out");
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}
