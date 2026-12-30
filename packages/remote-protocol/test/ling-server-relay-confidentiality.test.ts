import assert from "node:assert/strict";
import test from "node:test";

import {
  LingServerRelayCipherError,
  openLingServerRelayPayloadV1,
  sealLingServerRelayPayloadV1,
} from "../dist/index.js";

const key = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
const context = {
  serverId: "server-1",
  routeId: "route-1",
  relayId: "relay-1",
  fromPeerId: "pc-1",
  toPeerId: "mobile-1",
  senderSequence: 1,
  nonce: "nonce-1",
} as const;

test("relay confidentiality round-trips opaque bytes and authenticates route metadata", async () => {
  const plaintext = new TextEncoder().encode("device task receipt");
  const payload = await sealLingServerRelayPayloadV1({ key, plaintext, context });
  assert.notEqual(payload, Buffer.from(plaintext).toString("base64url"));
  assert.deepEqual(await openLingServerRelayPayloadV1({ key, payloadBase64Url: payload, context }), plaintext);
  await assert.rejects(
    () => openLingServerRelayPayloadV1({ key, payloadBase64Url: payload, context: { ...context, routeId: "route-other" } }),
    (error: unknown) => error instanceof LingServerRelayCipherError && error.code === "authentication_failed",
  );
  await assert.rejects(
    () => openLingServerRelayPayloadV1({ key, payloadBase64Url: payload, context: { ...context, senderSequence: 2 } }),
    (error: unknown) => error instanceof LingServerRelayCipherError && error.code === "authentication_failed",
  );
});

test("relay confidentiality rejects tampering, malformed payloads, and invalid keys", async () => {
  const payload = await sealLingServerRelayPayloadV1({ key, plaintext: Uint8Array.of(1, 2, 3), context });
  const tampered = `${payload.slice(0, -1)}${payload.endsWith("A") ? "B" : "A"}`;
  await assert.rejects(
    () => openLingServerRelayPayloadV1({ key, payloadBase64Url: tampered, context }),
    (error: unknown) => error instanceof LingServerRelayCipherError
      && (error.code === "authentication_failed" || error.code === "invalid_payload"),
  );
  await assert.rejects(
    () => openLingServerRelayPayloadV1({ key, payloadBase64Url: "not*base64", context }),
    (error: unknown) => error instanceof LingServerRelayCipherError && error.code === "invalid_payload",
  );
  await assert.rejects(
    () => sealLingServerRelayPayloadV1({ key: Uint8Array.of(1), plaintext: Uint8Array.of(1), context }),
    (error: unknown) => error instanceof LingServerRelayCipherError && error.code === "invalid_key",
  );
});
