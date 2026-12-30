import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createDaemonServer } from "../dist/index.js";

test("daemon rejects bearer credentials reused across fleet and credential delivery registries", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-bearer-collision-"));
  const token = randomUUID() + randomUUID();
  const fleetConfig = join(root, "fleet.json");
  const deliveryConfig = join(root, "delivery.json");
  const credentialFile = join(root, "shared.credential");
  const fleetToken = randomUUID() + randomUUID();
  await writeFile(credentialFile, fleetToken, { mode: 0o600 });
  await writeFile(fleetConfig, JSON.stringify({
    runtimeId: "source-runtime",
    peers: [{ mode: "publish", runtimeId: "target-runtime", ownerScope: "owner:1", credentialFile, expiresAt: "2099-01-01T00:00:00.000Z" }],
  }), { mode: 0o600 });
  await writeFile(deliveryConfig, JSON.stringify({
    deliveries: [{ leaseId: "lease-1", actionId: "action-1", recipientOwnerKind: "mobile", recipientOwnerId: "mobile-1",
      routeRevision: "route-1", credentialFile }],
  }), { mode: 0o600 });
  const names = ["LING_STACK_AUTH_TOKEN", "LING_STACK_HOME", "LING_STACK_DEVICE_FLEET_PEERS_CONFIG", "LING_STACK_DEVICE_CREDENTIAL_DELIVERY_CONFIG"] as const;
  const previous = new Map(names.map(name => [name, process.env[name]]));
  t.after(async () => {
    for (const name of names) {
      if (previous.get(name) === undefined) delete process.env[name];
      else process.env[name] = previous.get(name);
    }
    await rm(root, { recursive: true, force: true });
  });
  process.env.LING_STACK_AUTH_TOKEN = token;
  process.env.LING_STACK_HOME = join(root, "home");
  process.env.LING_STACK_DEVICE_FLEET_PEERS_CONFIG = fleetConfig;
  process.env.LING_STACK_DEVICE_CREDENTIAL_DELIVERY_CONFIG = deliveryConfig;
  assert.throws(() => createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }), /reused between/);
});
