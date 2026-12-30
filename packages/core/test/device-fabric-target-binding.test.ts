import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { DeviceCapabilitySnapshotV1 } from "@ling-stack/contracts";
import {
  DeviceContextManager, DeviceFabricRuntime, DeviceFabricTargetResolver, DeviceTaskGraphManager, DeviceTaskGraphRuntimeRouter,
  DeviceCapabilityBroker, LinuxSshAdapter, PcAdapter, SqliteDeviceLifecycleStore, SqliteDeviceSupportStore,
} from "../dist/index.js";

const now = "2026-12-01T12:00:00.000Z";
const later = "2026-12-01T12:05:00.000Z";

function setup(t: TestContext) {
  const lifecycle = new SqliteDeviceLifecycleStore();
  const support = new SqliteDeviceSupportStore();
  const fabric = new DeviceFabricRuntime();
  t.after(() => { lifecycle.close(); support.close(); });
  const base = { deviceId: "board", ownerScope: "bench", ownerKind: "edge" as const, ownerId: "gateway" };
  const selection = { ...base, componentId: "probe", connectionId: "link", capabilityId: "measure" };
  const identity = fabric.registerIdentity({
    schemaVersion: "1.0", id: base.deviceId, displayName: "Board", kind: "linux",
    ownerScope: base.ownerScope, identityRevision: "i1", lifecycleRevision: "1",
  });
  const connection = fabric.bindConnectionAlias({
    schemaVersion: "1.0", id: selection.connectionId, deviceId: identity.id, adapterId: "board-adapter",
    transport: "tcp", endpointRef: "endpoint:board", executionHostId: base.ownerId,
    authorizationScope: "bench:read", connectionRevision: "c1", status: "available", observedAt: now,
  });
  const component = fabric.registerComponent({
    schemaVersion: "1.0", id: selection.componentId, deviceId: identity.id, ownerScope: base.ownerScope,
    kind: "sensor", displayName: "Probe", componentRevision: "s1", capabilityRefs: ["measure"],
  });
  const record = lifecycle.enroll({
    schemaVersion: "1.0", deviceId: base.deviceId, kind: "linux", lifecycleRevision: "1", lifecycleState: "active",
    ownership: { ownerScope: base.ownerScope, revision: "o1", changedAt: now, changedBy: "operator" },
    accessGrants: [{ principalId: "user", scope: "read", readOnly: true, revision: "g1", expiresAt: later }],
    credential: { credentialId: "credential", fingerprint: "fp", issuedAt: now, revision: "cr1" },
    profile: { profileId: "board-profile", revision: "p1", adapterId: connection.adapterId, adapterVersion: "1" },
    health: { state: "healthy", observedAt: now, quality: "good", runtimeVersion: "1", adapterVersion: "1", compatibilityKey: "linux" },
    enrolledAt: now,
  });
  support.registerDevice({
    device: { id: base.deviceId, ownerScope: base.ownerScope, displayName: "Board", kind: "linux", lifecycleStatus: "healthy",
      profileRevision: "p1", runtimeOwnerId: base.ownerId },
    adapterId: connection.adapterId, adapterVersion: "1", transports: ["tcp"], connectionRefs: [connection.id],
    transportDeployments: [{ transport: "tcp", mode: "none", pairing: "credential_reference", removal: "revoke_credentials" }], profileRevision: "p1", source: "operator",
  }, now);
  const snapshot: DeviceCapabilitySnapshotV1 = {
    snapshotId: "cap1", deviceId: identity.id, adapterId: connection.adapterId, adapterVersion: "1", contractMajor: 1,
    connectionRevision: connection.connectionRevision, observedAt: now, freshnessUntil: later, capabilities: [{
      id: selection.capabilityId, schemaVersion: "1", semanticVerb: "measure", inputSchema: {}, outputSchema: {},
      sideEffect: "read_only", approvalClass: "allow", requiredPermissions: [], prerequisites: [], timeoutMs: 100,
      responseBytesLimit: 100, idempotency: "request", supportedDeviceKinds: ["linux"], supportedTransports: ["tcp"],
    }],
  };
  support.saveCapabilitySnapshot(snapshot, now);
  const clock = { time: now };
  const resolver = new DeviceFabricTargetResolver({
    fabric, lifecycle, support, ownerScope: base.ownerScope, now: () => clock.time,
    connectionPermission: (principal, kind, alias, capabilityId) =>
      principal === "user" && kind === "edge" && alias.authorizationScope === "bench:read" && capabilityId === "measure" ? "policy1" : undefined,
  });
  return { resolver, fabric, lifecycle, support, component, connection, record, selection, snapshot, clock };
}

test("an owner resolves the selected connection, live capability, component and principal independently", t => {
  const { resolver, fabric, support, selection, connection, snapshot, clock } = setup(t);
  const resolve = () => resolver.resolve("user", selection);
  const binding = resolve();
  assert.ok(binding);
  assert.equal(binding.componentRevision, "s1");
  assert.equal(binding.capabilitySnapshotId, "cap1");
  assert.equal(resolver.resolve("stranger", selection), undefined);
  assert.equal(resolver.resolve("user", { ...selection, ownerId: "another-gateway" }), undefined);
  assert.equal(resolver.resolve("user", { ...selection, ownerKind: "mobile" }), undefined);
  assert.equal(resolver.resolve("user", { ...selection, componentId: "unknown" }), undefined);
  fabric.registerIdentity({ ...fabric.getIdentity(selection.deviceId)!, id: "replacement" });
  fabric.mergeIdentity(selection.deviceId, "replacement", { evidenceRef: "inspection:1", authority: "operator", revision: "m1" });
  assert.equal(resolve(), undefined);
  fabric.splitIdentity(selection.deviceId, "replacement", { evidenceRef: "inspection:2", authority: "operator", revision: "m2" });
  assert.notEqual(resolve()?.topologyRevision, binding.topologyRevision);
  clock.time = later;
  assert.equal(resolve(), undefined);
  clock.time = now;
  support.saveCapabilitySnapshot({ ...snapshot, capabilities: [{ ...snapshot.capabilities[0]!, sideEffect: "reversible" }] }, now);
  assert.equal(resolve(), undefined);
  support.saveCapabilitySnapshot(snapshot, now);
  fabric.bindConnectionAlias({ ...connection, authorizationScope: "another-connector", connectionRevision: "c2" }, connection.connectionRevision);
  assert.equal(resolve(), undefined);
});

test("router dispatch uses current Fabric records and withholds a stale selection", async t => {
  const { resolver, selection, fabric, component, lifecycle, record, snapshot, support } = setup(t);
  const binding = resolver.resolve("user", selection);
  assert.ok(binding);
  const context = new DeviceContextManager();
  const pack = context.build({
    id: "bench-context", revision: "1", sourceDigest: "inspection", goal: "Read the probe", provider: "model",
    targetDeviceIds: [selection.deviceId], ownerBindings: [{ ownerKind: selection.ownerKind, ownerId: selection.ownerId, targetDeviceIds: [selection.deviceId] }],
    capabilitySnapshots: [snapshot], observations: [], evidenceRefs: [], budget: { maxBytes: 10000, maxTokens: 2000 }, builtAt: now,
  });
  const proposed = {
    id: "observe", kind: "observation" as const, ownerKind: selection.ownerKind, ownerId: selection.ownerId,
    targetDeviceId: selection.deviceId, capabilityId: selection.capabilityId, dependencyNodeIds: [],
  };
  const manager = new DeviceTaskGraphManager({ now: () => now });
  const router = new DeviceTaskGraphRuntimeRouter(manager, { now: () => now, resolveTargetBinding: resolver.resolveTargetBinding });
  let calls = 0;
  router.registerRoute({
    schemaVersion: "1.0", ownerKind: "edge", ownerId: selection.ownerId, status: "active", updatedAt: now, routeRevision: "1",
  }, { ownerKind: "edge", ownerId: selection.ownerId, async dispatch() { calls++; return { status: "verified" }; } });
  for (const id of ["current", "changed-descriptor", "stale"]) {
    const proposal = context.acceptProposal({
      schemaVersion: "1.0", proposalId: id, contextPackId: pack.id, goal: pack.goal, provider: pack.provider,
      nodes: [proposed], edges: [], generatedAt: now, observationIds: [], planningInputDigest: pack.sourceDigest,
    }, pack);
    const graph = context.createTaskGraph({
      proposal, contextRevision: pack.revision, contextSourceDigest: pack.sourceDigest, requestingPrincipal: "user",
      coordinatingHostId: "station", coordinatingHostKind: "daemon", targets: new Map([[proposed.id, selection]]),
    }, manager, resolver);
    assert.deepEqual(graph.nodes[0]?.targetBinding, binding);
  }
  await router.dispatchReady("current");
  assert.equal(manager.get("current").nodes[0]?.status, "verified");
  support.saveCapabilitySnapshot({ ...snapshot, capabilities: [{ ...snapshot.capabilities[0]!, requiredPermissions: ["additional-grant"] }] }, now);
  await router.dispatchReady("changed-descriptor");
  assert.equal(manager.get("changed-descriptor").nodes[0]?.status, "unknown");
  assert.equal(calls, 1);
  support.saveCapabilitySnapshot(snapshot, now);
  fabric.registerComponent({ ...component, componentRevision: "s2" }, component.componentRevision);
  await router.dispatchReady("stale");
  assert.notEqual(manager.get("stale").nodes[0]?.status, "verified");
  assert.equal(calls, 1);
  lifecycle.save({ ...record, credential: { ...record.credential, revokedAt: now }, lifecycleRevision: "2" }, "1");
  assert.equal(resolver.resolve("user", selection), undefined);
});

test("the same semantic verb resolves installed PC and Linux implementations without dispatch or approval", async t => {
  const { fabric, support, lifecycle, record, clock } = setup(t);
  const broker = new DeviceCapabilityBroker({ store: support, now: () => clock.time });
  const resolver = new DeviceFabricTargetResolver({
    fabric, lifecycle, support, adapters: broker.adapters, ownerScope: "bench", now: broker.now,
    connectionPermission: () => "policy-1",
  });
  const unexpected = async () => assert.fail("discovery must not execute an operation");
  const executor = {
    async describe() { return { stableId: "host", hostname: "host", displayName: "Server", platform: "linux" as const, osVersion: "2.2.1" }; },
    readNetwork: unexpected, probeReachability: unexpected, readLogs: unexpected, readProcessService: unexpected,
    readInventory: unexpected, readSoftwareVersion: unexpected, restartService: unexpected,
  };
  for (const adapter of [new PcAdapter({ executor, now: broker.now }), new LinuxSshAdapter({ executor, now: broker.now })]) {
    const { adapterId, adapterVersion } = adapter.manifest;
    const local = adapter instanceof PcAdapter;
    const endpointRef = local ? "local://host" : "ssh://host";
    broker.registerAdapter(adapter);
    const profile = await broker.discover(adapterId, { ownerId: "bench", connectionRef: endpointRef });
    const { id: deviceId, kind, displayName, profileRevision } = profile.device;
    const route = { ownerKind: "daemon" as const, ownerId: "bench", deviceId, connectionId: adapterId + ":route" };
    lifecycle.enroll({ ...record, deviceId, kind, profile: { profileId: adapterId, revision: profileRevision, adapterId, adapterVersion,
      firmwareRange: "^2.0.0" }, health: { ...record.health, adapterVersion },
      accessGrants: [{ principalId: "operator", scope: "operator", readOnly: false, revision: "op" }, ...record.accessGrants] });
    fabric.registerIdentity({ schemaVersion: "1.0", id: deviceId, kind, displayName, ownerScope: "bench",
      identityRevision: "1", lifecycleRevision: "1" });
    fabric.bindConnectionAlias({ schemaVersion: "1.0", id: route.connectionId, deviceId, adapterId, endpointRef,
      transport: profile.transports[0]!, executionHostId: route.ownerId, authorizationScope: "local", status: "available",
      connectionRevision: profileRevision, observedAt: now });
    const result = resolver.resolveSemantic("user", route, "inspect.network");
    assert.equal(result.status, "available");
    assert.equal(result.choices.length, 1);
    const choice = result.choices[0]!;
    assert.equal(choice.adapterId, adapterId);
    assert.equal(choice.transport, local ? "local_process" : "ssh");
    assert.equal(choice.selection.capabilityId, local ? "pc.observe.network" : "linux.observe.network");
    assert.deepEqual(choice.capability.requiredPermissions, [local ? "pc.read_network" : "linux.read_network"]);
    assert.deepEqual(choice.binding, resolver.resolve("user", choice.selection));
    assert.equal(JSON.stringify(result).includes(endpointRef), false);
    const repair = resolver.resolveSemantic("operator", route, "repair.restart_service");
    if (local) {
      assert.equal(resolver.resolveSemantic("user", route, "repair.restart_service").status, "unavailable");
      assert.equal(repair.status, "available");
      const restart = repair.choices[0]!.capability;
      assert.equal(restart.approvalClass, "ask");
      assert.equal(restart.sideEffect, "reversible");
      assert.ok(restart.prerequisites.includes("pc.service_allowlisted"));
      assert.equal(restart.verificationCapabilityId, "pc.observe.process_service");
    } else assert.deepEqual(repair, { status: "unsupported" });

    const snapshot = support.getLatestCapabilitySnapshot(deviceId)!;
    support.saveCapabilitySnapshot({ ...snapshot, capabilities: [{ ...choice.capability, requiredPermissions: [] }] }, now);
    assert.deepEqual(resolver.resolveSemantic("user", route, "inspect.network"), { status: "stale" });
    assert.equal(resolver.resolve("user", choice.selection), undefined);
    support.saveCapabilitySnapshot(snapshot, now);
    clock.time = choice.freshnessUntil;
    assert.deepEqual(resolver.resolveSemantic("operator", route, "inspect.network"), { status: "stale" });
    clock.time = now;
  }
});

test("semantic discovery keeps explicit choices separate and fences firmware, route, component and descriptor changes", t => {
  const { resolver, support, selection, snapshot, fabric, component, lifecycle } = setup(t);
  const capability = snapshot.capabilities[0]!;
  const other = { ...capability, id: "other" };
  const route = { ownerKind: selection.ownerKind, ownerId: selection.ownerId, deviceId: selection.deviceId, connectionId: selection.connectionId };
  const resolverForBoth = new DeviceFabricTargetResolver({ fabric, lifecycle, support, ownerScope: "bench",
    now: () => now, connectionPermission: () => "policy-1" });
  const discover = () => resolverForBoth.resolveSemantic("user", route, "measure");
  const profile = support.getDevice(route.deviceId)!;
  function configure(firmwareVersion?: string) {
    support.registerDevice({ ...profile, device: { ...profile.device, firmwareVersion }, supportedFirmwareRanges: [">=2.0.0"] }, now);
    support.saveCapabilitySnapshot({ ...snapshot, capabilities: [capability, other] }, now);
  }
  configure();
  assert.deepEqual(discover(), { status: "unavailable" });
  configure("1.9.9");
  assert.deepEqual(discover(), { status: "unsupported" });
  assert.equal(resolver.resolve("user", selection), undefined);
  configure("2.0.0");
  const both = discover();
  assert.equal(both.status, "available");
  assert.deepEqual(both.choices.map(choice => choice.selection.capabilityId), ["measure", "other"]);
  assert.notEqual(both.choices[0]?.binding.capabilityDigest, both.choices[1]?.binding.capabilityDigest);
  const single = resolverForBoth.resolveSemantic("user", { ...route, componentId: component.id }, "measure");
  assert.equal(single.status, "available");
  assert.deepEqual(single.choices.map(choice => choice.binding.componentRevision), [component.componentRevision]);
  const permitted = resolver.resolveSemantic("user", route, "measure");
  assert.equal(permitted.status, "available");
  assert.deepEqual(permitted.choices.map(choice => choice.selection.capabilityId), ["measure"]);
  assert.deepEqual(resolver.resolveSemantic("other", route, "measure"), { status: "unavailable" });
  assert.deepEqual(resolver.resolveSemantic("user", { ...route, ownerKind: "mobile" }, "measure"), { status: "unavailable" });
  assert.deepEqual(resolver.resolveSemantic("user", route, "mea*"), { status: "unsupported" });
  support.saveCapabilitySnapshot({ ...snapshot, capabilities: [capability, { ...capability, semanticVerb: "write" }] }, now);
  assert.deepEqual(discover(), { status: "unavailable" });
  assert.equal(resolver.resolve("user", selection), undefined);
});
