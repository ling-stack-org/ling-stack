import assert from "node:assert/strict";
import { createServer, type Server } from "node:net";
import test, { type TestContext } from "node:test";

import {
  ModbusTcpSocketTransport,
  ModbusTcpTransportError,
} from "../dist/device-modbus-tcp-transport.js";
import {
  encodeModbusTcpRequest,
  parseModbusTcpFrame,
} from "../dist/device-modbus-tcp.js";

async function listen(server: Server, t: TestContext): Promise<number | undefined> {
  try {
    await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolve(); });
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EPERM") {
      t.skip("sandbox does not permit local TCP listeners");
      return undefined;
    }
    throw error;
  }
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server did not bind a TCP port");
  return address.port;
}

async function close(server: Server): Promise<void> {
  if (!server.listening) return;
  (server as Server & { closeAllConnections?: () => void }).closeAllConnections?.();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

test("Modbus TCP socket transport reassembles split responses and captures the matched exchange", { concurrency: false }, async (t) => {
  const captures: string[] = [];
  const server = createServer(socket => {
    let requestBuffer = new Uint8Array();
    socket.on("data", (chunk: Buffer) => {
      const next = new Uint8Array(requestBuffer.length + chunk.length);
      next.set(requestBuffer);
      next.set(chunk, requestBuffer.length);
      requestBuffer = next;
      const parsed = parseModbusTcpFrame(requestBuffer);
      if (parsed.status !== "frame") return;
      requestBuffer = requestBuffer.slice(parsed.consumedBytes);
      const response = encodeModbusTcpRequest({
        transactionId: parsed.frame.transactionId,
        unitId: parsed.frame.unitId,
        functionCode: parsed.frame.pdu.functionCode,
        data: new Uint8Array([0, 1, 0, 1]),
      });
      socket.write(response.slice(0, 4));
      setTimeout(() => socket.write(response.slice(4)), 2);
    });
  });
  const port = await listen(server, t);
  if (port === undefined) return;
  const transport = new ModbusTcpSocketTransport({
    profile: { schemaVersion: "1.0", host: "127.0.0.1", port, unitId: 1, profileRevision: "profile-1", connectionRevision: "connection-1" },
    requestTimeoutMs: 500,
    onFrame: ({ direction }) => captures.push(direction),
  });
  try {
    await transport.connect();
    const frame = await transport.exchange({ transactionId: 7, unitId: 1, functionCode: 3, data: new Uint8Array([0, 0, 0, 2]) });
    assert.equal(frame.transactionId, 7);
    assert.equal(frame.pdu.data.length, 4);
    assert.deepEqual(captures, ["request", "response"]);
  } finally {
    transport.close();
    await close(server);
  }
});

test("Modbus TCP socket transport turns a missing response into an unknown connection state", { concurrency: false }, async (t) => {
  const captures: string[] = [];
  const server = createServer(socket => {
    socket.resume();
    socket.on("end", () => socket.destroy());
  });
  const port = await listen(server, t);
  if (port === undefined) return;
  const transport = new ModbusTcpSocketTransport({
    profile: { schemaVersion: "1.0", host: "127.0.0.1", port, unitId: 1, profileRevision: "profile-1", connectionRevision: "connection-1" },
    requestTimeoutMs: 25,
    onFrame: ({ direction }) => captures.push(direction),
  });
  try {
    await transport.connect();
    await assert.rejects(
      transport.exchange({ transactionId: 8, unitId: 1, functionCode: 6, data: new Uint8Array([0, 1, 0, 1]) }),
      (error: unknown) => error instanceof ModbusTcpTransportError && error.code === "request_timeout",
    );
    assert.equal(transport.connected, false);
    assert.deepEqual(captures, ["request"]);
  } finally {
    transport.close();
    await close(server);
  }
});
