import assert from "node:assert/strict";
import test from "node:test";

import { decodeCoapFrame, encodeCoapRequest, matchCoapResponse } from "../src/device-coap.ts";

test("CoAP encodes a confirmable GET with path and query options", () => {
  assert.deepEqual([...encodeCoapRequest({ messageId: 0x1234, token: Uint8Array.of(0xaa, 0xbb), method: "get", path: "/sensors/temp", query: "unit=c" })], [
    0x42, 0x01, 0x12, 0x34, 0xaa, 0xbb, 0xb7, 0x73, 0x65, 0x6e, 0x73, 0x6f, 0x72, 0x73, 0x04, 0x74, 0x65, 0x6d, 0x70,
    0x46, 0x75, 0x6e, 0x69, 0x74, 0x3d, 0x63,
  ]);
});

test("CoAP decodes and matches a content response", () => {
  const request = encodeCoapRequest({ messageId: 0x1234, token: Uint8Array.of(0xaa, 0xbb), method: "get", path: "/sensors/temp" });
  const reply = Uint8Array.from([0x62, 0x45, 0x12, 0x34, 0xaa, 0xbb, 0xff, 0x32, 0x31, 0x2e, 0x35]);
  const decodedRequest = decodeCoapFrame(request, "tx");
  const decodedReply = decodeCoapFrame(reply, "rx");
  assert.equal(decodedRequest.checksumValid, true);
  assert.equal(decodedReply.fields.payloadBase64, "MjEuNQ==");
  assert.deepEqual(matchCoapResponse(decodedRequest, decodedReply, false), {
    status: "response", messageId: 0x1234, code: 69, payloadBase64: "MjEuNQ==",
  });
});

test("CoAP rejects a truncated option and a token mismatch", () => {
  const request = decodeCoapFrame(encodeCoapRequest({ messageId: 1, token: Uint8Array.of(1), method: "get", path: "/a" }), "tx");
  const truncated = decodeCoapFrame(Uint8Array.from([0x41, 0x45, 0x00, 0x01, 0x01, 0xb5, 0x61]), "rx");
  const reply = decodeCoapFrame(Uint8Array.from([0x61, 0x45, 0x00, 0x01, 0x02]), "rx");
  assert.equal(truncated.checksumValid, false);
  assert.equal(matchCoapResponse(request, reply, false).status, "mismatched_response");
});

test("CoAP rejects invalid UTF-8 in a URI option", () => {
  const invalid = Uint8Array.from([0x41, 0x01, 0x00, 0x01, 0x01, 0xb1, 0xff]);
  assert.equal(decodeCoapFrame(invalid, "tx").checksumValid, false);
});

test("CoAP preserves internal and trailing empty URI path segments", () => {
  const request = encodeCoapRequest({ messageId: 1, token: Uint8Array.of(1), method: "get", path: "/sensors//temp/" });
  assert.equal(decodeCoapFrame(request, "tx").fields.path, "/sensors//temp/");
});

test("CoAP distinguishes client and server errors from invalid code classes and control frames", () => {
  const request = decodeCoapFrame(encodeCoapRequest({ messageId: 1, token: Uint8Array.of(1), method: "get", path: "/a" }), "tx");
  for (const code of [0x84, 0xa3]) {
    const reply = decodeCoapFrame(Uint8Array.of(0x61, code, 0, 1, 1), "rx");
    assert.equal(reply.messageType, "coap_error_response");
    const match = matchCoapResponse(request, reply, false);
    assert.equal(match.status, "error_response");
    assert.equal(match.code, code);
  }
  for (const code of [0, 1, 0x20, 0x60, 0x7f, 0xc0, 0xe1]) {
    const reply = decodeCoapFrame(Uint8Array.of(0x61, code, 0, 1, 1), "rx");
    assert.equal(matchCoapResponse(request, reply, false).status, "invalid_frame");
  }
  const emptyRequest = decodeCoapFrame(encodeCoapRequest({ messageId: 1, token: new Uint8Array(), method: "get", path: "/" }), "tx");
  for (const type of [0x60, 0x70]) {
    const reply = decodeCoapFrame(Uint8Array.of(type, 0, 0, 1), "rx");
    assert.equal(reply.messageType, "coap_control");
    assert.equal(matchCoapResponse(emptyRequest, reply, false).status, "invalid_frame");
  }
  assert.equal(decodeCoapFrame(Uint8Array.of(0x71, 0x45, 0, 1, 1), "rx").checksumValid, false);
});

test("CoAP rejects unsolicited ACKs and malformed payloads or singleton options", () => {
  const request = decodeCoapFrame(encodeCoapRequest({ messageId: 1, token: Uint8Array.of(1), method: "get", path: "/a", confirmable: false }), "tx");
  const ack = decodeCoapFrame(Uint8Array.of(0x61, 0x45, 0, 1, 1), "rx");
  assert.equal(matchCoapResponse(request, ack, false).status, "mismatched_response");
  for (const suffix of [[0xff], [0x60, 0], [0x64, 1, 2, 3, 4], [0xc0, 0], [0xc3, 1, 2, 3]]) {
    const reply = decodeCoapFrame(Uint8Array.of(0x51, 0x45, 0, 1, 1, ...suffix), "rx");
    assert.equal(matchCoapResponse(request, reply, false).status, "invalid_frame");
  }
});
