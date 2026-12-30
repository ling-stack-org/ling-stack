import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { RemoteAuthChallengeV1, RemoteP256PublicJwkV1 } from "@ling-stack/contracts";
import {
  authChallengeSigningBytes, authChallengeSigningInput, authProofSigningBytes, authProofSigningInput,
  fingerprintPublicJwkSync, sha256, validateRemoteAuthChallengeV1, verifyLingServerEs256,
} from "@ling-stack/remote-protocol";
import { createRemoteGatewayIdentity, RemotePairingAuthService } from "../dist/features/remote-access/pairing-auth-service.js";
import { RemoteAccessStateStore } from "../dist/features/remote-access/state-store.js";

test("Gateway signs the WebRTC route and accepts the proof once on its issuing route", async (t) => {
  const stateDir = await mkdtemp(join(tmpdir(), "ling-direct-session-"));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  const store = new RemoteAccessStateStore({ stateDir, listenerPort: 4411, createIdentity: createRemoteGatewayIdentity });
  const auth = new RemotePairingAuthService({ stateStore: store });
  const origin = "https://gateway.example";
  auth.enable(origin);
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const publicKeyJwk = pair.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
  const deviceId = "phone-test";
  store.updateState(s => ({ ...s, deviceEpoch: 1, pairedDevice: {
    deviceId, deviceEpoch: 1, displayName: "Test phone", platform: "android", publicKeyJwk,
    publicKeyFingerprint: fingerprintPublicJwkSync(publicKeyJwk), pairedAt: new Date().toISOString(),
  } }));
  const route = randomBytes(32).toString("base64url"), other = randomBytes(32).toString("base64url");
  const challenge = auth.createAuthChallenge(deviceId, [], route);
  assert.equal(validateRemoteAuthChallengeV1(challenge).routeBinding, route);
  assert.throws(() => validateRemoteAuthChallengeV1({ ...challenge, routeBinding: "bad" }));
  const verifyChallenge = (input: RemoteAuthChallengeV1) => verifyLingServerEs256(auth.identity.publicKeyJwk,
    authChallengeSigningBytes(authChallengeSigningInput(origin, input)), input.gatewaySignature);
  assert.equal(await verifyChallenge(challenge), true);
  assert.equal(await verifyChallenge({ ...challenge, routeBinding: other }), false);
  async function prove(input: RemoteAuthChallengeV1) {
    const proof = { version: 1 as const, protocolVersion: 1 as const, gatewayId: input.gatewayId,
      challengeId: input.challengeId, candidateSessionId: input.candidateSessionId, deviceId, deviceEpoch: 1,
      clientNonce: randomBytes(32).toString("base64url"), resume: [] };
    const bytes = authProofSigningBytes(await authProofSigningInput(origin, input, proof, sha256));
    return { ...proof, signature: sign("sha256", bytes, { key: pair.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url") };
  }
  const proof = await prove(challenge);
  await assert.rejects(auth.verifyAuthProof(proof), /different transport/);
  await assert.rejects(auth.verifyAuthProof(proof, other), /different transport/);
  assert.equal((await auth.verifyAuthProof(proof, route)).sessionId, challenge.candidateSessionId);
  await assert.rejects(auth.verifyAuthProof(proof, route), /used, or expired/);
  const signed = auth.createAuthChallenge(deviceId, [], route);
  await assert.rejects(auth.verifyAuthProof(await prove({ ...signed, routeBinding: other }), route), /signature is invalid/);
  const legacy = auth.createAuthChallenge(deviceId);
  assert.equal(Object.hasOwn(legacy, "routeBinding"), false);
  const legacyProof = await prove(legacy);
  await assert.rejects(auth.verifyAuthProof(legacyProof, route), /different transport/);
  assert.equal((await auth.verifyAuthProof(legacyProof)).sessionId, legacy.candidateSessionId);
});
