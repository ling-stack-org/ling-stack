import assert from "node:assert/strict";
import test from "node:test";

import {
  isMobileBacnetIpProfileV1,
  isMobileCoapProfileV1,
  isMobileTransportBindingV1,
} from "../dist/index.js";

const bacnet = {
  schemaVersion: "1.0", host: "192.0.2.40", port: 47808,
  invokeId: 7, objectType: 2, objectInstance: 1, propertyId: 85, profileRevision: "bacnet-1",
} as const;
const coap = {
  schemaVersion: "1.0", host: "192.0.2.41", port: 5683,
  method: "get", path: "/sensors/temp", profileRevision: "coap-1",
} as const;

test("Mobile BACnet/IP and CoAP profiles require typed UDP selections", () => {
  assert.equal(isMobileBacnetIpProfileV1(bacnet), true);
  assert.equal(isMobileCoapProfileV1(coap), true);
  assert.equal(isMobileBacnetIpProfileV1({ ...bacnet, propertyId: -1 }), false);
  assert.equal(isMobileCoapProfileV1({ ...coap, path: "sensors/temp" }), false);
  assert.equal(isMobileCoapProfileV1({ ...coap, extra: true }), false);
  assert.equal(isMobileTransportBindingV1({
    transport: "lan", protocol: "bacnet_ip", endpointRef: "bacnet-ip://192.0.2.40:47808",
    connectionRevision: "connection-1", protocolProfile: bacnet,
    requiresOsPermission: false, requiresTargetAuthorization: true, networkScoped: true,
  }), true);
  assert.equal(isMobileTransportBindingV1({
    transport: "lan", protocol: "coap", endpointRef: "coap://192.0.2.41:5683",
    connectionRevision: "connection-1", protocolProfile: undefined,
    requiresOsPermission: false, requiresTargetAuthorization: true, networkScoped: true,
  }), false);
});
