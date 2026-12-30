import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";

import type { DeviceObservationV1 } from "@ling-stack/contracts";
import { decodeReadRegistersResponse, ModbusTcpSocketTransport } from "@ling-stack/core";

export function createRegisterResponder(onRead: () => void) {
  const readRequest = Buffer.from("000100000006010300000001", "hex");
  return createServer(socket => {
    let request = Buffer.alloc(0);
    socket.on("data", chunk => {
      request = Buffer.concat([request, Buffer.from(chunk)]);
      if (request.length < readRequest.length) return;
      if (!request.equals(readRequest)) {
        socket.destroy();
        return;
      }
      onRead();
      socket.end(Buffer.from("000100000005010302002a", "hex"));
    });
  });
}

export async function readBackRegister(attemptId: string, deviceId: string, connectionRevision: string): Promise<DeviceObservationV1> {
  let reads = 0;
  const peripheral = createRegisterResponder(() => { reads++; });
  peripheral.listen(0, "127.0.0.1");
  await once(peripheral, "listening");
  try {
    const address = peripheral.address();
    assert.ok(address && typeof address === "object");
    const transport = new ModbusTcpSocketTransport({
      profile: {
        schemaVersion: "1.0", host: address.address, port: address.port, unitId: 1,
        profileRevision: "register-profile-r1", connectionRevision,
      },
    });
    try {
      await transport.connect();
      const frame = await transport.exchange({
        transactionId: 1, unitId: 1, functionCode: 3, data: Uint8Array.of(0, 0, 0, 1),
      });
      const [value] = decodeReadRegistersResponse(frame, 3, 1).values;
      assert.equal(value, 42);
      assert.equal(reads, 1);
      const observed = new Date();
      return {
        id: randomUUID(), subjectId: deviceId, source: "modbus.read_holding_registers", value,
        observedAt: observed.toISOString(), receivedAt: observed.toISOString(),
        freshnessUntil: new Date(observed.getTime() + 60_000).toISOString(),
        provenance: [attemptId, connectionRevision], quality: "good", redactionClass: "sensitive",
      };
    } finally {
      transport.close();
    }
  } finally {
    await peripheral[Symbol.asyncDispose]();
  }
}
