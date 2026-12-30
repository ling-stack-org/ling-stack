import assert from "node:assert/strict";
import test from "node:test";

import {
  isModbusTcpConnectionProfileV1,
  isModbusTcpFrameMetadataV1,
} from "../dist/index.js";

test("Modbus TCP connection and capture metadata are bounded contracts", () => {
  assert.equal(isModbusTcpConnectionProfileV1({
    schemaVersion: "1.0", host: "192.0.2.10", port: 502, unitId: 7,
    profileRevision: "profile-1", connectionRevision: "conn-1",
  }), true);
  assert.equal(isModbusTcpConnectionProfileV1({
    schemaVersion: "1.0", host: "192.0.2.10", port: 502, unitId: 7,
    profileRevision: "profile-1", connectionRevision: "conn-1", password: "secret",
  }), false);
  assert.equal(isModbusTcpFrameMetadataV1({
    schemaVersion: "1.0", direction: "response", transactionId: 12, protocolId: 0,
    unitId: 7, functionCode: 3, pduLength: 5, endpoint: "192.0.2.10:502", connectionRevision: "conn-1",
  }), true);
  assert.equal(isModbusTcpFrameMetadataV1({
    schemaVersion: "1.0", direction: "response", transactionId: 12, protocolId: 1,
    unitId: 7, functionCode: 3, pduLength: 5, endpoint: "192.0.2.10:502", connectionRevision: "conn-1",
  }), false);
});
