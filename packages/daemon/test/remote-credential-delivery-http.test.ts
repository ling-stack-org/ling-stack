import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceCredentialDeliveryManager,
  DeviceLifecycleManager,
  InMemoryDeviceSecretBroker,
  createSqliteRunStore,
} from "@ling-stack/core";
import { fingerprintPublicJwkSync, validateRemoteP256PublicJwkV1 } from "@ling-stack/remote-protocol";
import { RemoteAccessController } from "../dist/features/remote-access/controller.js";
import { createRemoteGatewayIdentity } from "../dist/features/remote-access/pairing-auth-service.js";
import { RemoteAccessStateStore } from "../dist/features/remote-access/state-store.js";

const managementOrigin = "http://localhost";
const managementCapability = "remote-credential-delivery-http-test-capability";
const gatewayOrigin = "https://remote-credential-delivery-http-fixture.invalid";
const now = "2026-11-30T12:01:00.000Z";

const record = {
  schemaVersion: "1.0" as const,
  deviceId: "remote-credential-device",
  kind: "linux" as const,
  lifecycleState: "active" as const,
  lifecycleRevision: "1",
  ownership: { ownerScope: "user:remote", revision: "owner-1", changedAt: now, changedBy: "user-remote" },
  accessGrants: [],
  credential: { credentialId: "credential-remote-1", revision: "credential-remote-1", fingerprint: "fingerprint-remote-1", issuedAt: now },
  profile: { profileId: "profile-remote-1", revision: "profile-remote-1", adapterId: "linux.ssh", adapterVersion: "1.0" },
  health: { state: "healthy" as const, observedAt: now, quality: "good" as const, runtimeVersion: "1.0", adapterVersion: "1.0", compatibilityKey: "linux:1" },
  enrolledAt: now,
};

test("Remote Gateway exposes credential delivery only through the bound per-lease bearer", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-remote-credential-http-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stateDir = join(root, "gateway-state");
  const listenerPort = await new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      if (!address || typeof address === "string") return reject(new Error("listener address unavailable"));
      probe.close(() => resolve(address.port));
    });
  });
  const lifecycle = new DeviceLifecycleManager({ now: () => now });
  lifecycle.enroll(record);
  const broker = new InMemoryDeviceSecretBroker();
  const secretReference = {
    ref: "broker:remote-credential-device/ssh",
    targetDeviceId: record.deviceId,
    purpose: "ssh connection",
    revision: "secret-remote-1",
    expiresAt: "2026-11-30T12:10:00.000Z",
  } as const;
  broker.register(secretReference, "remote-secret-material");
  const delivery = new DeviceCredentialDeliveryManager({ lifecycle, secretBroker: broker, now: () => now, createLeaseId: () => "remote-lease-1" });
  const binding = {
    actionId: "action-remote-1",
    recipientOwnerKind: "mobile" as const,
    recipientOwnerId: "mobile-remote-1",
    routeRevision: "route-remote-1",
  };
  const state = new RemoteAccessStateStore({ stateDir, listenerPort, createIdentity: createRemoteGatewayIdentity });
  const devicePair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const devicePublicKey = validateRemoteP256PublicJwkV1(devicePair.publicKey.export({ format: "jwk" }));
  state.updateState(current => ({
    ...current,
    enabled: true,
    gatewayOrigin,
    deviceEpoch: 1,
    pairedDevice: {
      deviceId: "mobile-remote-1",
      displayName: "Credential delivery fixture",
      platform: "android",
      publicKeyJwk: devicePublicKey,
      publicKeyFingerprint: fingerprintPublicJwkSync(devicePublicKey),
      deviceEpoch: 1,
      pairedAt: now,
    },
  }));
  const store = createSqliteRunStore(root);
  const controller = new RemoteAccessController({
    store,
    stateDir,
    listenerPort,
    workspaceDisplayName: "Credential delivery fixture",
    managementCapability,
    managementAllowedOrigins: [managementOrigin],
    deviceCredentialDelivery: {
      manager: delivery,
      runtime: {
        getAuthenticated(leaseId, credential) {
          return leaseId === "remote-lease-1" && credential === "remote-lease-token" ? binding : undefined;
        },
      },
    },
    now: () => now,
  });
  await controller.startIfEnabled();
  t.after(async () => {
    await controller.stop();
    controller.close();
    store.close();
  });

  const issued = delivery.issue({
    leaseId: "remote-lease-1",
    targetDeviceId: record.deviceId,
    credentialId: record.credential.credentialId,
    credentialRevision: record.credential.revision,
    credentialFingerprint: record.credential.fingerprint,
    ...binding,
    secretReference,
    expiresAt: "2026-11-30T12:05:00.000Z",
  });
  const base = `http://127.0.0.1:${listenerPort}/device-support/lifecycle/${record.deviceId}/credential-delivery/${issued.leaseId}/resolve`;
  const forbidden = await fetch(base, { method: "POST", headers: { authorization: "Bearer wrong-token" } });
  assert.equal(forbidden.status, 403);
  const resolved = await fetch(base, { method: "POST", headers: { authorization: "Bearer remote-lease-token" } });
  assert.equal(resolved.status, 200);
  const body = await resolved.json() as { lease: { state: string }; resolution: { value: string } };
  assert.equal(body.lease.state, "delivered");
  assert.equal(body.resolution.value, "remote-secret-material");
  assert.equal(JSON.stringify(body).includes("remote-lease-token"), false);
});
