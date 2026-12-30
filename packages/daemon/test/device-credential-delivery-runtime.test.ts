import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createDaemonDeviceCredentialDeliveryRuntimeRegistry } from "../dist/index.js";

test("native credential delivery runtime binds a private bearer to one lease and one route", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-credential-runtime-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const credentialFile = join(root, "credential");
  const configFile = join(root, "config.json");
  await writeFile(credentialFile, "native-delivery-token\n", { mode: 0o600 });
  await writeFile(configFile, JSON.stringify({ deliveries: [{
    leaseId: "lease-native-1",
    actionId: "action-native-1",
    recipientOwnerKind: "mobile",
    recipientOwnerId: "mobile-native-1",
    routeRevision: "route-native-1",
    credentialFile,
  }] }), { mode: 0o600 });

  const registry = createDaemonDeviceCredentialDeliveryRuntimeRegistry(configFile);
  assert.equal(registry.acceptsCredential?.("Bearer native-delivery-token"), true);
  assert.equal(registry.acceptsCredential?.("Bearer wrong-token"), false);
  assert.deepEqual(registry.getAuthenticated("lease-native-1", "native-delivery-token"), {
    actionId: "action-native-1",
    recipientOwnerKind: "mobile",
    recipientOwnerId: "mobile-native-1",
    routeRevision: "route-native-1",
  });
  assert.equal(registry.getAuthenticated("other-lease", "native-delivery-token"), undefined);

  await chmod(credentialFile, 0o644);
  assert.throws(() => createDaemonDeviceCredentialDeliveryRuntimeRegistry(configFile));
});
