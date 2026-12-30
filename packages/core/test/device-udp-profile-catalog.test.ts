import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultHardwareProtocolProfileRegistry } from "../dist/index.js";

test("default UDP protocol catalog registers the reviewed BACnet/IP and CoAP profiles", () => {
  const registry = createDefaultHardwareProtocolProfileRegistry();
  assert.deepEqual(registry.list().map(profile => profile.profileId), [
    "bacnet-ip-read-property",
    "coap-resource-get",
  ]);
  assert.equal(registry.resolve({ profileId: "bacnet-ip-read-property", deviceKind: "hardware" }).codecId, "bacnet-ip-read-property");
  assert.equal(registry.resolve({ profileId: "coap-resource-get", deviceKind: "other" }).codecId, "coap-resource-request");
});

test("default UDP protocol catalog rejects an unsupported device kind", () => {
  const registry = createDefaultHardwareProtocolProfileRegistry();
  assert.throws(
    () => registry.resolve({ profileId: "bacnet-ip-read-property", deviceKind: "router" }),
    /no protocol profile matches/,
  );
});
