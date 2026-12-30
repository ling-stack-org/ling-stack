import { domainSeparatedCanonicalBytes } from "./canonical.js";
import { hmacSha256 } from "./hmac.js";
import { sha256 } from "./sha256.js";

export interface PcMobileReceiptCryptoV1 {
  randomBytes(length: number): Promise<Uint8Array>;
  createAgreement(): Promise<{
    readonly publicKey: Uint8Array;
    deriveSecret(peerPublicKey: Uint8Array): Promise<Uint8Array>;
    close(): void | Promise<void>;
  }>;
  encrypt(key: Uint8Array, iv: Uint8Array, aad: Uint8Array, plaintext: Uint8Array): Promise<Uint8Array>;
  decrypt(key: Uint8Array, iv: Uint8Array, aad: Uint8Array, ciphertext: Uint8Array): Promise<Uint8Array>;
}

const bytes = (value: Uint8Array) => Uint8Array.from(value).buffer;

export function webPcMobileReceiptCryptoV1(crypto = globalThis.crypto): PcMobileReceiptCryptoV1 {
  if (!crypto?.subtle) throw new Error("Web Crypto is unavailable for the owner receipt channel");
  const aead = async (mode: "encrypt" | "decrypt", key: Uint8Array, iv: Uint8Array, aad: Uint8Array, data: Uint8Array) => {
    const handle = await crypto.subtle.importKey("raw", bytes(key), "AES-GCM", false, [mode]);
    return new Uint8Array(await crypto.subtle[mode]({ name: "AES-GCM", iv: bytes(iv), additionalData: bytes(aad), tagLength: 128 }, handle, bytes(data)));
  };
  return {
    async randomBytes(length) { return crypto.getRandomValues(new Uint8Array(length)); },
    async createAgreement() {
      const algorithm = { name: "ECDH", namedCurve: "P-256" };
      const keys = await crypto.subtle.generateKey(algorithm, false, ["deriveBits"]);
      const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
      let local: CryptoKey | undefined = keys.privateKey;
      return {
        publicKey,
        async deriveSecret(peerPublicKey) {
          if (!local || peerPublicKey.length !== 65 || peerPublicKey[0] !== 4) throw new Error("Invalid ephemeral P-256 agreement");
          const remote = await crypto.subtle.importKey("raw", bytes(peerPublicKey), algorithm, false, []);
          return new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: remote }, local, 256));
        },
        close() { local = undefined; },
      };
    },
    encrypt: (key, iv, aad, plaintext) => aead("encrypt", key, iv, aad, plaintext),
    decrypt: (key, iv, aad, ciphertext) => aead("decrypt", key, iv, aad, ciphertext),
  };
}

/** RFC 5869 HKDF-SHA-256 with one 32-byte output block per protocol purpose. */
export function deriveReceiptKeyV1(secret: Uint8Array, transcript: Uint8Array, purpose: string): Uint8Array {
  const prk = hmacSha256(sha256(transcript), secret);
  const info = domainSeparatedCanonicalBytes("ling-owner-receipt-hkdf-v1", { purpose });
  const block = new Uint8Array(info.length + 1);
  block.set(info);
  block[info.length] = 1;
  const result = hmacSha256(prk, block);
  prk.fill(0);
  return result;
}

/** Artifact relay traffic uses a distinct HKDF domain so receipt and artifact keys cannot cross protocols. */
export function deriveArtifactKeyV1(secret: Uint8Array, transcript: Uint8Array, purpose: string): Uint8Array {
  if (!(secret instanceof Uint8Array) || secret.byteLength !== 32) throw new Error("Artifact relay secret must be exactly 32 bytes");
  if (!(transcript instanceof Uint8Array) || transcript.byteLength === 0) throw new Error("Artifact relay transcript is invalid");
  if (typeof purpose !== "string" || purpose.length === 0 || purpose.length > 128) throw new Error("Artifact relay key purpose is invalid");
  const prk = hmacSha256(sha256(transcript), secret);
  const info = domainSeparatedCanonicalBytes("ling-pc-mobile-artifact-relay-hkdf-v1", { purpose });
  const block = new Uint8Array(info.length + 1);
  block.set(info);
  block[info.length] = 1;
  const result = hmacSha256(prk, block);
  prk.fill(0);
  return result;
}
