import assert from "node:assert/strict";
import { createSocket, type Socket } from "node:dgram";
import test from "node:test";

import {
  BacnetIpUdpTransport,
  CoapUdpTransport,
  HardwareProtocolUdpTransportError,
  encodeBacnetIpReadProperty,
  encodeCoapRequest,
} from "../dist/index.js";

test("BACnet/IP UDP transport exchanges a ReadProperty request and captures both frames", async () => {
  const server = createSocket("udp4");
  const received: Uint8Array[] = [];
  server.on("message", (message, remote) => {
    received.push(new Uint8Array(message));
    const response = Uint8Array.from([
      0x81, 0x0a, 0x00, 0x13, 0x01, 0x04, 0x30, 0x07, 0x0c, 0x0c, 0x02, 0x00, 0x00, 0x0c, 0x19, 0x55,
      0x3e, 0x44, 0x3f,
    ]);
    server.send(response, remote.port, remote.address);
  });
  const port = await bind(server);
  const frames: string[] = [];
  const transport = new BacnetIpUdpTransport({
    profile: { schemaVersion: "1.0", host: "127.0.0.1", port, profileRevision: "profile-1", connectionRevision: "connection-1" },
    onFrame: (frame) => frames.push(frame.direction),
  });
  try {
    await transport.connect();
    const result = await transport.readProperty({ invokeId: 7, objectType: 8, objectInstance: 12, propertyId: 85 });
    assert.equal(result.match.status, "read_property");
    assert.equal(result.response.fields.valueHex, "44");
    assert.deepEqual(frames, ["request", "response"]);
    assert.equal(received.length, 1);
  } finally {
    transport.close();
    await close(server);
  }
});

test("CoAP UDP transport preserves a response payload and reports a timeout", async () => {
  const server = createSocket("udp4");
  server.on("message", (message, remote) => {
    const request = new Uint8Array(message);
    const response = Uint8Array.from([0x61, 0x45, request[2]!, request[3]!, request[4]!, 0xff, 0x32, 0x31, 0x2e, 0x35]);
    server.send(response, remote.port, remote.address);
  });
  const port = await bind(server);
  const transport = new CoapUdpTransport({
    profile: { schemaVersion: "1.0", host: "127.0.0.1", port, profileRevision: "profile-1", connectionRevision: "connection-1", requestTimeoutMs: 500 },
  });
  try {
    await transport.connect();
    const result = await transport.request({ messageId: 0x1234, token: Uint8Array.of(0xaa), method: "get", path: "/temperature" });
    assert.equal(result.match.status, "response");
    assert.equal(result.match.payloadBase64, "MjEuNQ==");
  } finally {
    transport.close();
    await close(server);
  }

  const timeoutServer = createSocket("udp4");
  const timeoutPort = await bind(timeoutServer);
  const timeoutTransport = new CoapUdpTransport({
    profile: { schemaVersion: "1.0", host: "127.0.0.1", port: timeoutPort, profileRevision: "profile-1", connectionRevision: "connection-1", requestTimeoutMs: 20 },
  });
  try {
    await timeoutTransport.connect();
    await assert.rejects(
      timeoutTransport.request({ messageId: 1, token: Uint8Array.of(1), method: "get", path: "/offline" }),
      (error: unknown) => error instanceof HardwareProtocolUdpTransportError && error.code === "request_timeout",
    );
  } finally {
    timeoutTransport.close();
    await close(timeoutServer);
  }
});

async function bind(server: Socket): Promise<number> {
  await new Promise<void>((resolve) => server.bind(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return address.port;
}

async function close(server: Socket): Promise<void> {
  if (server.address() === null) return;
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
