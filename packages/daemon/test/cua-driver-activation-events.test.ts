import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createSqliteRunStore, type McpServer } from "@ling-stack/core";
import {
  BundledCuaDriverActivationService,
  CuaDriverClientPool,
  type CuaDriverLeaseMcpClient,
  CuaDriverLeaseRegistry,
} from "../dist/index.js";
import { createMcpAuthStatus, createMcpStatusSnapshot } from "../dist/features/mcp/status.js";
import { createCuaDriverDescriptor } from "../dist/features/plugins/presets.js";

test("Cua Driver attributes lease reconciliation to the system and explicit checks to the user", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "ling-cua-events-"));
  const descriptor = createCuaDriverDescriptor();
  const store = createSqliteRunStore(cwd);
  const now = "2026-07-18T00:00:00.000Z";
  const leaseRegistry = new CuaDriverLeaseRegistry({
    workspaceCwd: cwd, daemonAuthorityEpoch: "authority", now: () => now,
  });
  const ready = async (server: McpServer, checkedAt: string) => ({
    statusSnapshot: createMcpStatusSnapshot({
      server, now: checkedAt, status: "ready", authStatus: createMcpAuthStatus([]),
    }),
  });
  const clientPool = new CuaDriverClientPool<CuaDriverLeaseMcpClient>({
    factory: {
      async connect() {
        return {
          async initialize() {},
          check: ready,
          checkHealth: ready,
          async listTools(server, checkedAt) { return { ...await ready(server, checkedAt), tools: [] }; },
          async callTool() { assert.fail("Checking a lease must not invoke a tool"); },
          close() {},
        };
      },
    },
  });
  t.after(async () => {
    await clientPool.closeAll();
    leaseRegistry.clear();
    store.close();
    await rm(cwd, { recursive: true, force: true });
  });

  const service = new BundledCuaDriverActivationService({ leaseRegistry, clientPool });
  const input = { store, descriptor, now };
  assert.equal((await service.enable(input)).statusCode, 202);
  assert.equal(leaseRegistry.publish({
    schemaVersion: 1, providerId: "cua-driver", desktopInstanceId: "desktop", desktopInstanceEpoch: 1,
    bridgeConnectionId: "bridge", generation: 1, daemonAuthorityEpoch: "authority", workspaceCwd: cwd,
    endpoint: "http://127.0.0.1:43123/mcp", providerVersion: "0.9.1", distributionRevision: "ling.1",
    integrationMode: "embedded-stdio", expiresAt: "2026-07-18T00:01:00.000Z",
    lockDigest: "a".repeat(64), providerSealDigest: "b".repeat(64), providerCatalogDigest: "c".repeat(64),
    platform: "darwin", architecture: "arm64",
  }).accepted, true);
  const reconciled = await service.reconcileRequestedIntent({ ...input, now: "2026-07-18T00:00:01.000Z" });
  assert.equal(reconciled?.statusCode, 200);
  assert.equal((await service.check({ ...input, now: "2026-07-18T00:00:02.000Z" })).statusCode, 200);
  assert.equal((await service.disable({ ...input, now: "2026-07-18T00:00:03.000Z" })).statusCode, 200);
  assert.equal(await service.reconcileRequestedIntent({ ...input, now: "2026-07-18T00:00:04.000Z" }), undefined);
  const events = store.listManagedPluginEvents({ pluginId: descriptor.id });
  assert.deepEqual(events.map(({ type, actor }) => [type, actor]), [
    ["enabled", "local-user"],
    ["checked", "system"],
    ["checked", "local-user"],
    ["disabled", "local-user"],
  ]);
});
