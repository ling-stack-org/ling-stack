import assert from "node:assert/strict";
import test from "node:test";

import { decodeBacnetIpFrame, encodeBacnetIpReadProperty, matchBacnetIpReadProperty } from "../src/device-bacnet-ip.ts";

test("BACnet/IP encodes a confirmed ReadProperty request", () => {
  assert.deepEqual([...encodeBacnetIpReadProperty({ invokeId: 7, objectType: 8, objectInstance: 12, propertyId: 85 })], [
    0x81, 0x0a, 0x00, 0x11, 0x01, 0x04, 0x00, 0x05, 0x07, 0x0c, 0x0c, 0x02, 0x00, 0x00, 0x0c, 0x19, 0x55,
  ]);
});

test("BACnet/IP matches a ComplexACK value and preserves the application bytes", () => {
  const request = encodeBacnetIpReadProperty({ invokeId: 7, objectType: 8, objectInstance: 12, propertyId: 85 });
  const reply = Uint8Array.from([0x81, 0x0a, 0x00, 0x13, 0x01, 0x04, 0x30, 0x07, 0x0c, 0x0c, 0x02, 0x00, 0x00, 0x0c, 0x19, 0x55, 0x3e, 0x44, 0x3f]);
  const decodedRequest = decodeBacnetIpFrame(request, "tx");
  const decodedReply = decodeBacnetIpFrame(reply, "rx");
  assert.equal(decodedRequest.checksumValid, true);
  assert.equal(decodedReply.checksumValid, true);
  assert.deepEqual(matchBacnetIpReadProperty(decodedRequest, decodedReply, false), {
    status: "read_property", invokeId: 7, objectType: 8, objectInstance: 12, propertyId: 85, valueHex: "44",
  });
});

test("BACnet/IP rejects a changed invoke or malformed BVLC length", () => {
  const request = decodeBacnetIpFrame(encodeBacnetIpReadProperty({ invokeId: 7, objectType: 8, objectInstance: 12, propertyId: 85 }), "tx");
  const changed = Uint8Array.from([0x81, 0x0a, 0x00, 0x13, 0x01, 0x04, 0x30, 0x08, 0x0c, 0x0c, 0x02, 0x00, 0x00, 0x0c, 0x19, 0x55, 0x3e, 0x44, 0x3f]);
  const malformed = Uint8Array.from([0x81, 0x0a, 0x00, 0x12, 0x01, 0x04, 0x30, 0x07, 0x0c, 0x0c, 0x02, 0x00, 0x00, 0x0c, 0x19, 0x55, 0x3e, 0x44, 0x3f]);
  assert.equal(matchBacnetIpReadProperty(request, decodeBacnetIpFrame(changed, "rx"), false).status, "mismatched_response");
  assert.equal(decodeBacnetIpFrame(malformed, "rx").checksumValid, false);
});

test("BACnet/IP preserves a device Error response without inventing object metadata", () => {
  const request = decodeBacnetIpFrame(encodeBacnetIpReadProperty({ invokeId: 7, objectType: 8, objectInstance: 12, propertyId: 85 }), "tx");
  const error = Uint8Array.from([0x81, 0x0a, 0x00, 0x0d, 0x01, 0x04, 0x50, 0x07, 0x0c, 0x09, 0x01, 0x19, 0x91]);
  const reply = decodeBacnetIpFrame(error, "rx");
  assert.deepEqual(matchBacnetIpReadProperty(request, reply, false), {
    status: "device_error", invokeId: 7, errorClass: 1, errorCode: 145,
  });
});

test("BACnet/IP matches a direct ComplexACK with the reply bit clear and preserves full property IDs", () => {
  for (const [propertyId, property] of [
    [85, [0x19, 0x55]],
    [0x1234, [0x1a, 0x12, 0x34]],
    [0x010055, [0x1b, 1, 0, 0x55]],
    [0xffffffff, [0x1c, 0xff, 0xff, 0xff, 0xff]],
  ] as const) {
    const bytes = encodeBacnetIpReadProperty({ invokeId: 7, objectType: 8, objectInstance: 12, propertyId });
    assert.deepEqual([...bytes.subarray(15)], property);
    const request = decodeBacnetIpFrame(bytes, "tx");
    assert.equal(request.fields.propertyId, propertyId);
    const ack = Uint8Array.of(0x81, 0x0a, 0, 19 + property.length, 1, 0,
      0x30, 7, 0x0c, 0x0c, 2, 0, 0, 12, ...property, 0x3e, 0x22, 0x01, 0x2c, 0x3f);
    const match = matchBacnetIpReadProperty(request, decodeBacnetIpFrame(ack, "rx"), false);
    assert.equal(match.status, "read_property");
    assert.equal(match.propertyId, propertyId);
    assert.equal(match.valueHex, "22012c");
    ack[5] = 0x20;
    assert.equal(decodeBacnetIpFrame(ack, "rx").checksumValid, false);
    ack[5] = 0;
    ack[6] = 0x38;
    assert.equal(decodeBacnetIpFrame(ack, "rx").checksumValid, false);
  }
});

test("BACnet/IP rejects a truncated property and a reply containing only the low 16 bits", () => {
  const bytes = encodeBacnetIpReadProperty({ invokeId: 7, objectType: 8, objectInstance: 12, propertyId: 0x10055 });
  const ack = Uint8Array.of(0x81, 0x0a, 0, 20, 1, 0, 0x30, 7, 0x0c, 0x0c, 2, 0, 0, 12, 0x19, 0x55, 0x3e, 0x21, 1, 0x3f);
  assert.equal(matchBacnetIpReadProperty(decodeBacnetIpFrame(bytes, "tx"), decodeBacnetIpFrame(ack, "rx"), false).status, "mismatched_response");
  bytes[15] = 0x1c;
  assert.equal(decodeBacnetIpFrame(bytes, "tx").checksumValid, false);
});

test("BACnet/IP decodes application Enumerated errors and rejects mixed or malformed errors", () => {
  const request = decodeBacnetIpFrame(encodeBacnetIpReadProperty({ invokeId: 7, objectType: 8, objectInstance: 12, propertyId: 85 }), "tx");
  const error = Uint8Array.of(0x81, 0x0a, 0, 13, 1, 0, 0x50, 7, 0x0c, 0x91, 2, 0x91, 32);
  assert.deepEqual(matchBacnetIpReadProperty(request, decodeBacnetIpFrame(error, "rx"), false), {
    status: "device_error", invokeId: 7, errorClass: 2, errorCode: 32,
  });
  for (const tag of [0x19, 0x90, 0x92]) {
    error[11] = tag;
    assert.equal(matchBacnetIpReadProperty(request, decodeBacnetIpFrame(error, "rx"), false).status, "invalid_frame");
  }
});
