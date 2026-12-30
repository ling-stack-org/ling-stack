import assert from "node:assert/strict";
import { createHash, hkdfSync } from "node:crypto";
import test from "node:test";
import { domainSeparatedCanonicalBytes, deriveArtifactKeyV1, deriveReceiptKeyV1, webPcMobileReceiptCryptoV1 } from "../dist/index.js";

test("P-256 receipt peers agree on HKDF-SHA-256 keys scoped to the transcript and purpose", async () => {
  const crypto = webPcMobileReceiptCryptoV1();
  const [pc, mobile] = await Promise.all([crypto.createAgreement(), crypto.createAgreement()]);
  try {
    const pcSecret = await pc.deriveSecret(mobile.publicKey);
    const mobileSecret = await mobile.deriveSecret(pc.publicKey);
    assert.deepEqual(pcSecret, mobileSecret);
    const transcript = new TextEncoder().encode("fixture transcript");
    const purpose = "mobile-finished";
    const derived = deriveReceiptKeyV1(pcSecret, transcript, purpose);
    const expected = hkdfSync("sha256", pcSecret, createHash("sha256").update(transcript).digest(),
      domainSeparatedCanonicalBytes("ling-owner-receipt-hkdf-v1", { purpose }), 32);
    assert.deepEqual(derived, new Uint8Array(expected));
    assert.notDeepEqual(derived, deriveReceiptKeyV1(mobileSecret, transcript, "pc-finished"));
    assert.notDeepEqual(derived, deriveArtifactKeyV1(pcSecret, transcript, purpose));
    assert.notDeepEqual(deriveArtifactKeyV1(pcSecret, transcript, purpose), deriveArtifactKeyV1(pcSecret, transcript, "pc-finished"));
    assert.notDeepEqual(derived, deriveReceiptKeyV1(pcSecret, new TextEncoder().encode("different route"), purpose));
    await assert.rejects(pc.deriveSecret(new Uint8Array(65)), /Invalid/);
  } finally {
    await pc.close();
    await mobile.close();
  }
  await assert.rejects(pc.deriveSecret(mobile.publicKey), /Invalid/);
});
