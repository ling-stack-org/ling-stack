import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createRegisterResponder } from "./edge-readback.ts";

import type { DeviceAccessGrantV1, DeviceTaskGraphDispatchReceiptV1 } from "@ling-stack/contracts";
import {
  createEdgeGraphObservationRouter, decodeReadRegistersResponse, deviceCapabilityBindingDigest, dispatchLeasedEdgeObservation,
  DeviceTaskGraphRuntimeRouter, type EdgeGraphObservationRouterOptions,
  DurableDeviceTaskGraphManager, EdgeRuntimeExecutor, EdgeRuntimeManager, ModbusTcpDeviceAdapter,
  ModbusTcpSocketTransport, SqliteDeviceTaskGraphStore, SqliteEdgeRuntimeStore,
} from "@ling-stack/core";

export async function runEdgeObservation({
  databasePath, runtimeId, ownerScope, runtimeEpoch, bindingId, connectionRevision, publicKeyFingerprint, graphId = randomUUID(),
  parent,
}: {
  databasePath: string;
  graphId?: string;
  parent?: { databasePath: string; ownerId: string };
  runtimeId: string;
  ownerScope: string;
  runtimeEpoch: number;
  bindingId: string;
  connectionRevision: string;
  publicKeyFingerprint: string;
}): Promise<{ receipt: DeviceTaskGraphDispatchReceiptV1; reads: number }> {
  let reads = 0;
  const peripheral = createRegisterResponder(() => { reads++; });

  const store = new SqliteDeviceTaskGraphStore({ databasePath });
  try {
    peripheral.listen(0, "127.0.0.1");
    await once(peripheral, "listening");
    const address = peripheral.address();
    assert.ok(address && typeof address === "object");
    const deviceId = "device-1";
    const profileRevision = "register-profile-r1";
    const profile = { schemaVersion: "1.0", host: "127.0.0.1", port: address.port, unitId: 1, profileRevision, connectionRevision } as const;
    const transport = new ModbusTcpSocketTransport({ profile });
    const { manifest } = new ModbusTcpDeviceAdapter({ resolveConnection: () => profile });
    const edgeStore = new SqliteEdgeRuntimeStore({ database: store.database });
    const manager = new EdgeRuntimeManager({ store: edgeStore });
    const issuedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const challengeNonce = randomUUID();
    const identity = {
      runtimeId, ownerScope, runtimeEpoch, publicKeyFingerprint, kind: "linux_edge", contractMajor: 1, runtimeVersion: "1.0.0",
    } as const;
    manager.enroll(identity, {
      runtimeId, ownerScope, grantId: randomUUID(), issuedAt, expiresAt,
      challengeNonce, allowedTransports: ["local_process"],
    }, { runtimeId, publicKeyFingerprint, challengeNonce, verifiedAt: issuedAt });
    const binding = {
      bindingId, runtimeId, deviceId, transport: "local_process", channelRef: "local://loopback/modbus",
      protocolProfileId: "modbus-1", connectionRevision, active: true,
    } as const;
    manager.bind(runtimeId, binding);
    const capabilityId = "modbus.read_holding_registers";
    const capability = manifest.capabilities.find(item => item.id === capabilityId);
    assert.ok(capability);
    const snapshot = {
      snapshotId: "modbus-read", deviceId, adapterId: manifest.adapterId, adapterVersion: manifest.adapterVersion,
      contractMajor: manifest.contractMajor, connectionRevision, capabilities: [capability],
      observedAt: issuedAt, freshnessUntil: expiresAt,
    };
    const executor = new EdgeRuntimeExecutor({
      manager, runtimeId,
      bridge: {
        async execute(request) {
          assert.equal(request.kind, "observe");
          assert.equal(request.bindingId, bindingId);
          assert.equal(request.deviceId, deviceId);
          assert.deepEqual(request.payload, { capabilityId, capabilitySnapshotId: snapshot.snapshotId });
          await transport.connect();
          try {
            const frame = await transport.exchange({
              transactionId: 1, unitId: 1, functionCode: 3, data: Uint8Array.of(0, 0, 0, 1),
            });
            return { status: "completed", result: { values: [...decodeReadRegistersResponse(frame, 3, 1).values] } };
          } finally {
            transport.close();
          }
        },
      },
    });

    const grant: DeviceAccessGrantV1 = { principalId: ownerScope, scope: "read", readOnly: true, revision: randomUUID(), expiresAt };
    const targetBinding = {
      deviceId, ownerScope, identityRevision: "device-identity-r1", lifecycleRevision: "device-lifecycle-r1",
      connectionId: bindingId, connectionRevision, profileRevision, capabilitySnapshotId: snapshot.snapshotId,
      capabilityDigest: deviceCapabilityBindingDigest(snapshot, capability), authorizationRevision: grant.revision,
    };
    const graphs = new DurableDeviceTaskGraphManager({ store });
    const plan = {
      schemaVersion: "1.0", id: graphId, revision: "1", requestingPrincipal: ownerScope,
      coordinatingHostKind: parent ? "daemon" : "edge", coordinatingHostId: parent?.ownerId ?? runtimeId,
      goal: "Read a Modbus holding register",
      nodeIds: ["observe", "check"], edges: [
        { schemaVersion: "1.0", fromNodeId: "observe", toNodeId: "check", predicate: "verified" },
      ], status: "planned", updatedAt: issuedAt,
    } as const;
    const nodes = [{
      schemaVersion: "1.0", id: "observe", revision: "1", kind: "observation", ownerKind: "edge", ownerId: runtimeId,
      targetDeviceId: deviceId, capabilityId, targetBinding,
      dependencyNodeIds: [], status: "planned", resultRefs: [],
    }, {
      schemaVersion: "1.0", id: "check", revision: "1", kind: "verification", ownerKind: "daemon", ownerId: parent?.ownerId ?? "daemon-1",
      dependencyNodeIds: ["observe"], status: "planned", resultRefs: [],
    }] as const;
    graphs.create(plan, nodes);
    const options: EdgeGraphObservationRouterOptions = {
      graphs, executor, identity, binding, targetBinding, capabilityId, snapshot,
      resolveTargetBinding(graph, node) {
        return graph.requestingPrincipal === grant.principalId && node.capabilityId === capabilityId
          && Date.now() < Date.parse(expiresAt) ? targetBinding : undefined;
      },
      matchesReadback(value) {
        return !!value && typeof value === "object" && "values" in value
          && Array.isArray(value.values) && value.values.length === 1 && value.values[0] === 42;
      },
    };
    executor.start();
    try {
      if (parent) {
        const pc = new DurableDeviceTaskGraphManager({ store: new SqliteDeviceTaskGraphStore({ databasePath: parent.databasePath }) });
        try {
          pc.create(plan, nodes);
          const deliveries: DeviceTaskGraphDispatchReceiptV1[] = [];
          const coordinator = new DeviceTaskGraphRuntimeRouter(pc, { resolveTargetBinding: options.resolveTargetBinding });
          coordinator.registerRoute({
            schemaVersion: "1.0", ownerKind: "edge", ownerId: runtimeId, routeRevision: connectionRevision,
            status: "active", updatedAt: issuedAt,
          }, {
            ownerKind: "edge", ownerId: runtimeId,
            async dispatch({ node, lease, idempotencyKey, routeRevision }) {
              const assignment = { graph: pc.get(graphId).graph, node, lease, idempotencyKey: idempotencyKey!, routeRevision: routeRevision! };
              deliveries.push(await dispatchLeasedEdgeObservation(options, assignment));
              deliveries.push(await dispatchLeasedEdgeObservation(options, assignment));
              throw new Error("coordinator lost the owner response");
            },
          });
          const report = await coordinator.dispatchReady(graphId);
          assert.equal(deliveries.length, 2);
          assert.equal(deliveries[0]?.status, "verified");
          assert.deepEqual(deliveries[1], deliveries[0]);
          assert.equal(report.graph.nodes[0]?.status, "unknown");
          assert.deepEqual(pc.ready(graphId), []);
        } finally { pc.store.close(); }
      } else {
        const router = createEdgeGraphObservationRouter(options);
        await router.dispatchReady(graphId, { onlyNodeId: "observe" });
        assert.deepEqual((await router.dispatchReady(graphId, { onlyNodeId: "observe" })).dispatchedNodeIds, []);
      }
      assert.equal(graphs.get(graphId).nodes[0]?.status, "verified");
      assert.equal(manager.get(runtimeId)?.health.activeLeaseCount, 0);
      assert.equal(reads, 1);
    } finally {
      executor.stop();
    }
  } finally {
    peripheral.close();
    store.close();
  }

  const reopened = new SqliteDeviceTaskGraphStore({ databasePath });
  try {
    const graphs = new DurableDeviceTaskGraphManager({ store: reopened });
    const receipt = graphs.dispatchJournal.get(graphId + ":observe");
    assert.ok(receipt);
    assert.equal(receipt.status, "verified");
    assert.equal(receipt.attemptId, graphs.get(graphId).nodes[0]?.attemptId);
    return { receipt, reads };
  } finally {
    reopened.close();
  }
}
