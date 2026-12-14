import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createLingExtensionRegistry } from "@ling-stack/plugin-sdk";
import { createSqliteRunStore } from "@ling-stack/core";
import { listManagedPluginViews } from "../dist/features/plugins/catalog.js";
import { createManagedPluginRuntimeSnapshot } from "../dist/features/plugins/runtime-injection.js";
import { buildManagedPluginPolicyOverlays } from "../dist/features/plugins/policy-overlay.js";
import {
  createBundledCuaDriverLogicalMcpServerInput,
  createCuaDriverDescriptor,
} from "../dist/features/plugins/presets.js";
import { createChromeBrowserDescriptor } from "../dist/features/plugins/chrome-browser.js";

const now = "2026-07-20T00:00:00.000Z";
const pluginId = "official:cua-driver";
const serverId = "mcp_cua_driver";
const supportedPlatform = process.platform === "darwin" || process.platform === "win32";
const featureFlags = {
  bundledEmbedded: { darwin: true, win32: true },
  packagedProvider: { darwin: true, win32: true },
};

test("bundled Cua Driver catalog projects disabled, waiting, ready, and failed action states", {
  skip: !supportedPlatform,
}, async (t) => {
  const cases = [
    {
      name: "disabled",
      seed: { requestedEnabled: false, effectiveEnabled: false },
      expected: {
        status: "disabled",
        providerState: "included",
        setupState: "connected",
        canEnable: true,
        canDisable: false,
      },
    },
    {
      name: "requested-waiting",
      seed: {
        requestedEnabled: true,
        effectiveEnabled: false,
        providerState: "desktop_unavailable",
      },
      expected: {
        status: "disabled",
        providerState: "desktop_unavailable",
        setupState: "connected",
        canEnable: false,
        canDisable: true,
      },
    },
    {
      name: "ready",
      seed: {
        requestedEnabled: true,
        effectiveEnabled: true,
        providerState: "ready",
      },
      expected: {
        status: "enabled",
        providerState: "ready",
        setupState: "ready",
        canEnable: false,
        canDisable: true,
      },
    },
    {
      name: "failed",
      seed: {
        requestedEnabled: true,
        effectiveEnabled: false,
        providerState: "corrupt",
      },
      expected: {
        status: "disabled",
        providerState: "corrupt",
        setupState: "connected",
        canEnable: false,
        canDisable: true,
      },
    },
    ...[
      "permission_required",
      "interactive_session_required",
      "platform_unavailable",
      "incompatible",
    ].map((providerState) => ({
      name: providerState,
      seed: {
        requestedEnabled: true,
        effectiveEnabled: false,
        providerState,
      },
      expected: {
        status: "disabled",
        providerState,
        setupState: "connected",
        canEnable: false,
        canDisable: true,
      },
    })),
    {
      name: "stale-external-health",
      seed: {
        requestedEnabled: true,
        effectiveEnabled: false,
        providerState: "external_missing",
      },
      expected: {
        status: "disabled",
        providerState: "desktop_unavailable",
        setupState: "connected",
        canEnable: false,
        canDisable: true,
      },
    },
  ];

  for (const fixture of cases) {
    await t.test(fixture.name, async () => {
      const cwd = await mkdtemp(join(tmpdir(), `ling-cua-catalog-${fixture.name}-`));
      const store = createSqliteRunStore(cwd);
      try {
        seedCatalogState(store, fixture.seed);
        const plugin = listManagedPluginViews({
          cwd,
          extensionRegistry: createLingExtensionRegistry(),
          store,
          now,
          cuaDriverRuntimeAuthority: runtimeAuthority(cwd),
          cuaDriverFeatureFlags: featureFlags,
        }).find((view) => view.id === pluginId);

        assert.ok(plugin);
        assert.equal(plugin.status, fixture.expected.status);
        assert.equal(plugin.setup?.schemaVersion, 2);
        assert.equal(plugin.setup?.distribution, "bundled_embedded");
        assert.equal(plugin.setup?.requestedEnabled, fixture.seed.requestedEnabled);
        assert.equal(plugin.setup?.effectiveEnabled, fixture.seed.effectiveEnabled);
        assert.equal(plugin.setup?.providerState, fixture.expected.providerState);
        assert.equal(plugin.setup?.state, fixture.expected.setupState);
        assert.equal(plugin.actions.canEnable, fixture.expected.canEnable);
        assert.equal(plugin.actions.canDisable, fixture.expected.canDisable);
        assert.equal(plugin.actions.canCheck, true);
        assert.equal(plugin.actions.canApplyPreset, false);
        assert.equal(plugin.actions.canInstall, false);
        assert.equal(plugin.actions.canCheckUpdate, false);
        assert.equal(plugin.actions.canRuntimePreview, false);
      } finally {
        store.close();
        await rm(cwd, { recursive: true, force: true });
      }
    });
  }
});

test("the inline preview and the run use the same Desktop lease and per-tool approvals", {
  skip: !supportedPlatform,
}, async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "ling-cua-preview-"));
  const store = createSqliteRunStore(cwd);
  t.after(async () => {
    store.close();
    await rm(cwd, { recursive: true, force: true });
  });
  seedCatalogState(store, { requestedEnabled: true, effectiveEnabled: true, providerState: "ready" });
  store.replaceMcpServerTools(serverId, [{
    rawName: "get_window_state",
    displayName: "Read a window",
    inputSchema: { type: "object" },
    callableNamespace: serverId,
    callableName: "get_window_state",
    sideEffectLevel: "external",
    defaultApproval: "ask",
    enabled: true,
  }], now);
  const view = (hasLease: boolean) => listManagedPluginViews({
    cwd, store, now,
    extensionRegistry: createLingExtensionRegistry(),
    cuaDriverRuntimeAuthority: runtimeAuthority(cwd, hasLease),
    cuaDriverFeatureFlags: { ...featureFlags, catalogManaged: true },
  }).find((plugin) => plugin.id === pluginId);
  const snapshot = (hasLease: boolean) => createManagedPluginRuntimeSnapshot({
    cwd, store, now,
    descriptors: [createCuaDriverDescriptor()],
    cuaDriverRuntimeAuthority: runtimeAuthority(cwd, hasLease),
  });

  const active = view(true);
  assert.ok(active);
  assert.equal(active.package, undefined);
  assert.equal(active.runtimePreview?.status, "injectable");
  assert.deepEqual(active.runtimePreview, snapshot(true).capabilities[0]);
  assert.deepEqual(active.runtimePreview.policyOverlays.map(rule => [rule.targetId, rule.defaultApproval]),
    [[`${serverId}:get_window_state`, "ask"]]);
  assert.equal(active.actions.canRuntimePreview, false);
  assert.equal(active.actions.canInstall, false);
  assert.equal(active.actions.canCheckUpdate, true);

  const cacheRef = "official-remote/cua-driver/0.2.3/test";
  await mkdir(join(store.paths.pluginCacheDir, cacheRef), { recursive: true });
  store.upsertManagedPluginPackage({
    pluginId, sourceKind: "official-remote", version: "0.2.3", status: "installed",
    cacheRef, manifestJson: JSON.stringify({ id: pluginId, version: "0.2.3" }),
  }, now);
  const stale = view(false);
  assert.ok(stale);
  assert.equal(stale.setup?.effectiveEnabled, false);
  assert.notEqual(stale.runtimePreview?.status, "injectable");
  assert.deepEqual(snapshot(false).capabilities, []);
});

test("bundled Cua Driver catalog hides every stale provider state without a current Desktop lease", {
  skip: !supportedPlatform,
}, async (t) => {
  for (const providerState of [
    "ready",
    "permission_required",
    "interactive_session_required",
    "platform_unavailable",
    "incompatible",
    "corrupt",
  ]) {
    await t.test(providerState, async () => {
      const cwd = await mkdtemp(join(tmpdir(), `ling-cua-catalog-stale-${providerState}-`));
      const store = createSqliteRunStore(cwd);
      try {
        seedCatalogState(store, {
          requestedEnabled: true,
          effectiveEnabled: providerState === "ready",
          providerState,
        });
        const plugin = listManagedPluginViews({
          cwd,
          extensionRegistry: createLingExtensionRegistry(),
          store,
          now,
          cuaDriverRuntimeAuthority: runtimeAuthority(cwd, false),
          cuaDriverFeatureFlags: featureFlags,
        }).find((view) => view.id === pluginId);

        assert.ok(plugin);
        assert.equal(plugin.status, "disabled");
        assert.equal(plugin.setup?.requestedEnabled, true);
        assert.equal(plugin.setup?.effectiveEnabled, false);
        assert.equal(plugin.setup?.providerState, "desktop_unavailable");
        assert.equal(plugin.setup?.state, "connected");
        assert.equal(
          plugin.contributions.find((contribution) => contribution.kind === "mcp-server")?.enabled,
          false,
        );
        assert.equal(
          plugin.linkedResources.find((resource) => resource.id === serverId)?.enabled,
          false,
        );
      } finally {
        store.close();
        await rm(cwd, { recursive: true, force: true });
      }
    });
  }
});

test("bundled Cua Driver catalog projects bounded provider metadata and platform-valid limitations", {
  skip: !supportedPlatform,
}, async () => {
  const cwd = await mkdtemp(join(tmpdir(), "ling-cua-catalog-metadata-"));
  const store = createSqliteRunStore(cwd);
  try {
    seedCatalogState(store, {
      requestedEnabled: true,
      effectiveEnabled: true,
      providerState: "ready",
      healthDetails: {
        providerVersion: "0.9.1",
        providerDistributionRevision: "ling.1",
        providerSealDigest: "a".repeat(64),
        providerCatalogDigest: "b".repeat(64),
        integrityCoverage: "standard",
        limitations: ["elevated_pixel_input", "uwp_send_input"],
      },
    });
    const plugin = listManagedPluginViews({
      cwd,
      extensionRegistry: createLingExtensionRegistry(),
      store,
      now,
      cuaDriverRuntimeAuthority: runtimeAuthority(cwd),
      cuaDriverFeatureFlags: featureFlags,
    }).find((view) => view.id === pluginId);

    assert.ok(plugin);
    assert.equal(plugin.setup?.providerVersion, "0.9.1");
    assert.equal(plugin.setup?.providerDistributionRevision, "ling.1");
    assert.equal(plugin.setup?.providerSealDigest, "a".repeat(64));
    assert.equal(plugin.setup?.providerCatalogDigest, "b".repeat(64));
    assert.equal(plugin.setup?.integrityCoverage, process.platform === "win32" ? "standard" : undefined);
    assert.deepEqual(
      plugin.setup?.limitations,
      process.platform === "win32" ? ["elevated_pixel_input", "uwp_send_input"] : [],
    );

    store.upsertManagedPluginHealthSnapshot({
      pluginId,
      checkedAt: "2026-07-20T00:01:00.000Z",
      expiresAt: "2026-07-20T01:01:00.000Z",
      status: "ready",
      details: {
        providerState: "ready",
        providerVersion: "x".repeat(129),
        providerDistributionRevision: "y".repeat(129),
        providerSealDigest: "A".repeat(64),
        providerCatalogDigest: "not-a-digest",
        integrityCoverage: "standard",
        limitations: ["elevated_pixel_input"],
      },
    }, "2026-07-20T00:01:00.000Z");
    const rejected = listManagedPluginViews({
      cwd,
      extensionRegistry: createLingExtensionRegistry(),
      store,
      now: "2026-07-20T00:01:00.000Z",
      cuaDriverRuntimeAuthority: runtimeAuthority(cwd),
      cuaDriverFeatureFlags: featureFlags,
    }).find((view) => view.id === pluginId);
    assert.ok(rejected);
    assert.equal(rejected.setup?.providerVersion, undefined);
    assert.equal(rejected.setup?.providerDistributionRevision, undefined);
    assert.equal(rejected.setup?.providerSealDigest, undefined);
    assert.equal(rejected.setup?.providerCatalogDigest, undefined);
    assert.equal(rejected.setup?.integrityCoverage, undefined);
    assert.deepEqual(rejected.setup?.limitations, []);
  } finally {
    store.close();
    await rm(cwd, { recursive: true, force: true });
  }
});

test("canonical bundled runtime applies the Cua deny overlay without changing external mode", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "ling-cua-catalog-policy-"));
  const store = createSqliteRunStore(cwd);
  try {
    const descriptor = createCuaDriverDescriptor();
    store.createMcpServer(createBundledCuaDriverLogicalMcpServerInput(), now);
    store.replaceMcpServerTools(serverId, [{
      rawName: "replay_trajectory",
      displayName: "Replay trajectory",
      inputSchema: { type: "object" },
      callableNamespace: serverId,
      callableName: "replay_trajectory",
      sideEffectLevel: "external",
      defaultApproval: "deny",
      enabled: true,
    }], now);

    const bundled = buildManagedPluginPolicyOverlays({
      store,
      descriptor,
      bundledEmbedded: true,
    });
    assert.equal(
      bundled.find((overlay) => overlay.targetId === `${serverId}:replay_trajectory`)?.defaultApproval,
      "deny",
    );
    assert.deepEqual(buildManagedPluginPolicyOverlays({
      store,
      descriptor,
      bundledEmbedded: false,
    }), []);
  } finally {
    store.close();
    await rm(cwd, { recursive: true, force: true });
  }
});

test("built-in runtime adapters expose remote package state after marketplace installation", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "ling-plugin-catalog-remote-adapter-"));
  const store = createSqliteRunStore(cwd);
  try {
    const descriptor = createChromeBrowserDescriptor();
    store.upsertManagedPlugin({
      id: descriptor.id,
      sourceKind: descriptor.sourceKind,
      version: descriptor.version,
      enabled: false,
      descriptor,
    }, now);
    store.upsertManagedPluginPackage({
      pluginId: descriptor.id,
      sourceKind: "official-remote",
      version: descriptor.version,
      status: "installed",
      cacheRef: "official-remote/chrome-browser/0.1.1/test",
      manifestJson: JSON.stringify({ id: descriptor.id, version: descriptor.version }),
      platform: "darwin",
      arch: "arm64",
      sourceUrl: "https://example.test/chrome.ling-plugin.zip",
      catalogVersion: "2026-11-21T00:00:00.000Z",
    }, now);

    const plugin = listManagedPluginViews({
      cwd,
      extensionRegistry: createLingExtensionRegistry(),
      store,
      now,
      cuaDriverRuntimeAuthority: undefined,
      cuaDriverFeatureFlags: featureFlags,
    }).find((view) => view.id === descriptor.id);

    assert.ok(plugin);
    assert.equal(plugin.sourceKind, "official-remote");
    assert.equal(plugin.package?.status, "installed");
    assert.equal(plugin.actions.canUninstall, true);
    assert.equal(plugin.actions.canRuntimePreview, true);
    assert.equal(plugin.runtimePreview?.blockers.includes("Plugin package is not installed."), false);
  } finally {
    store.close();
    await rm(cwd, { recursive: true, force: true });
  }
});

function seedCatalogState(store: ReturnType<typeof createSqliteRunStore>, seed: {
  requestedEnabled: boolean;
  effectiveEnabled: boolean;
  providerState?: string;
  healthDetails?: Record<string, unknown>;
}) {
  if (!seed.requestedEnabled && !seed.effectiveEnabled && !seed.providerState) {
    return;
  }
  const descriptor = createCuaDriverDescriptor();
  store.upsertManagedPlugin({
    id: pluginId,
    sourceKind: descriptor.sourceKind,
    version: descriptor.version,
    enabled: seed.requestedEnabled,
    descriptor,
  }, now);
  const server = store.createMcpServer(createBundledCuaDriverLogicalMcpServerInput(), now);
  store.replaceManagedPluginContributions(pluginId, [{
    contributionKind: "mcp-server",
    contributionId: serverId,
    linkedResourceId: server.id,
    enabled: seed.effectiveEnabled,
  }], now);
  store.ensureCuaDriverActivationState(pluginId, now);
  if (seed.requestedEnabled !== seed.effectiveEnabled) {
    store.updateManagedPlugin(pluginId, { enabled: seed.effectiveEnabled }, now);
  }
  if (seed.effectiveEnabled) {
    store.updateMcpServer(serverId, { enabled: true }, now);
  }
  if (seed.providerState) {
    store.upsertManagedPluginHealthSnapshot({
      pluginId,
      checkedAt: now,
      expiresAt: "2026-07-20T01:00:00.000Z",
      status: seed.providerState === "ready" ? "ready" : "failed",
      details: { providerState: seed.providerState, ...seed.healthDetails },
    }, now);
  }
}

function runtimeAuthority(cwd: string, hasCurrentLease = true) {
  return {
    enabled: true,
    workspaceCwd: cwd,
    platform: process.platform,
    hasCurrentLease: () => hasCurrentLease,
  };
}
