import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { webcrypto } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const swift = (file: string) => fileURLToPath(new URL(file, import.meta.url));

test("Apple receipt agreement and authenticated ciphertext interoperate with Web Crypto", {
  skip: process.platform !== "darwin" && "CryptoKit requires macOS",
  timeout: 120_000,
}, async t => {
  const dir = await mkdtemp(join(tmpdir(), "ling-native-receipt-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const binary = join(dir, "ReceiptCryptoInterop");
  const simulator = process.env.LING_RECEIPT_IOS_SIMULATOR_UDID;
  const platform = simulator ? [
    "--sdk", "iphonesimulator", "swiftc",
    "-sdk", (await run("xcrun", ["--sdk", "iphonesimulator", "--show-sdk-path"], { signal: t.signal })).stdout.trim(),
    "-target", `${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-ios16.4-simulator`,
  ] : ["swiftc"];
  await run("xcrun", [
    ...platform, "-swift-version", "5",
    swift("../modules/ling-secure-device-key/ios/SecureEnclaveP256KeyStore.swift"),
    swift("../modules/ling-secure-device-key/ios/ReceiptCrypto.swift"),
    swift("./fixtures/ReceiptCryptoInterop.swift"), "-o", binary,
  ], { signal: t.signal });
  const peer = spawn(simulator ? "xcrun" : binary, simulator ? ["simctl", "spawn", simulator, binary] : [],
    { stdio: ["pipe", "pipe", "inherit"], signal: t.signal });
  const closed = once(peer, "close");
  t.after(() => { if (peer.exitCode === null) peer.kill(); });
  const lines = createInterface({ input: peer.stdout })[Symbol.asyncIterator]();

  const encodedKey = await lines.next();
  assert.equal(encodedKey.done, false);
  const publicKey = Buffer.from(encodedKey.value, "base64url");
  assert.equal(publicKey.length, 65);
  assert.equal(publicKey[0], 4);
  const algorithm = { name: "ECDH", namedCurve: "P-256" };
  const local = await webcrypto.subtle.generateKey(algorithm, false, ["deriveBits"]);
  const remote = await webcrypto.subtle.importKey("raw", publicKey, algorithm, false, []);
  const bits = await webcrypto.subtle.deriveBits({ name: "ECDH", public: remote }, local.privateKey, 256);
  const key = await webcrypto.subtle.importKey("raw", bits, "AES-GCM", false, ["encrypt", "decrypt"]);
  const plaintext = Buffer.from("native owner receipt");
  const aad = Buffer.from("session and frame context");
  const nonce = webcrypto.getRandomValues(new Uint8Array(12));
  const replyNonce = webcrypto.getRandomValues(new Uint8Array(12));
  const sealed = Buffer.from(await webcrypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: aad }, key, plaintext));
  const damaged = Buffer.from(sealed);
  damaged[damaged.length - 1] ^= 1;
  peer.stdin.end(JSON.stringify({
    publicKey: Buffer.from(await webcrypto.subtle.exportKey("raw", local.publicKey)).toString("base64url"),
    nonce: Buffer.from(nonce).toString("base64url"),
    replyNonce: Buffer.from(replyNonce).toString("base64url"),
    aad: aad.toString("base64url"),
    ciphertext: sealed.toString("base64url"),
    damagedCiphertext: damaged.toString("base64url"),
  }) + "\n");
  const reply = await lines.next();
  assert.equal(reply.done, false);
  const ciphertext = Buffer.from(reply.value, "base64url");
  assert.equal(ciphertext.length, plaintext.length + 16);
  const opened = await webcrypto.subtle.decrypt({ name: "AES-GCM", iv: replyNonce, additionalData: aad }, key, ciphertext);
  assert.deepEqual(Buffer.from(opened), plaintext);
  assert.equal((await closed)[0], 0);
});
