import assert from "node:assert/strict";
import test from "node:test";

import { isHardwareProtocolUdpConnectionProfileV1 } from "../src/device-udp.ts";

test("UDP connection profiles accept bounded local binding and timeout settings", () => {
  assert.equal(isHardwareProtocolUdpConnectionProfileV1({
    schemaVersion: "1.0",
    host: "127.0.0.1",
    port: 5683,
    profileRevision: "profile-1",
    connectionRevision: "connection-1",
    family: "udp4",
    localAddress: "127.0.0.1",
    localPort: 0,
    requestTimeoutMs: 2_000,
  }), true);
});

test("UDP connection profiles reject unknown fields and invalid ports", () => {
  assert.equal(isHardwareProtocolUdpConnectionProfileV1({
    schemaVersion: "1.0",
    host: "127.0.0.1",
    port: 0,
    profileRevision: "profile-1",
    connectionRevision: "connection-1",
  }), false);
  assert.equal(isHardwareProtocolUdpConnectionProfileV1({
    schemaVersion: "1.0",
    host: "127.0.0.1",
    port: 5683,
    profileRevision: "profile-1",
    connectionRevision: "connection-1",
    unexpected: true,
  }), false);
});
