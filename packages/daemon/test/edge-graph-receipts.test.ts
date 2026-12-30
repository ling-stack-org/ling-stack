import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign, verify } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import type { DeviceTaskGraphDispatchReceiptV1, RemoteP256PublicJwkV1 } from "@ling-stack/contracts";
import {
  DeviceTaskGraphReceiptReplicationTransportError, DeviceTaskGraphReceiptReplicationTransportRuntime,
  DeviceTaskGraphRuntimeRouter, DurableDeviceTaskGraphManager, SqliteDeviceTaskGraphStore, SqliteDeviceTaskGraphReceiptDeliveryStore,
} from "@ling-stack/core";
import { domainSeparatedCanonicalBytes, fingerprintPublicJwkSync } from "@ling-stack/remote-protocol";
import { createEdgeGraphReceiptChannel, reconcileEdgeGraphObservation, type EdgeGraphReceiptPin, type EdgeGraphReconciliationOptions } from "../dist/index.js";
import { runEdgeObservation } from "./helpers/edge-observation.ts";
import { readBackRegister } from "./helpers/edge-readback.ts";
import { launchDeviceSupportDaemon } from "./fixtures/device-support-daemon.ts";

async function enrolledEdge(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-graph-receipts-"));
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pin: EdgeGraphReceiptPin = {
    runtimeId: "edge-1", ownerScope: "owner-1", runtimeEpoch: 1,
    publicKeyJwk: publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1,
    bindingId: "binding-1", targetOwnerId: "daemon-1",
  };
  const pinFile = join(root, "edge-receipts.json");
  await writeFile(pinFile, JSON.stringify(pin), { mode: 0o600 });
  const { runtimeId, ownerScope, runtimeEpoch, bindingId } = pin;
  const binding = {
    bindingId, runtimeId, deviceId: "device-1", transport: "local_process", channelRef: "local://loopback/modbus",
    protocolProfileId: "modbus-1", connectionRevision: "connection-1", active: true,
  };
  const management = randomUUID();
  const token = randomUUID();
  const tokenFile = join(root, "inbox-token");
  await writeFile(tokenFile, token, { mode: 0o600 });
  const start = () => launchDeviceSupportDaemon(root, workspace, management, {
    LING_STACK_EDGE_GRAPH_RECEIPTS: pinFile, LING_STACK_EDGE_GRAPH_RECEIPT_TOKEN_FILE: tokenFile,
  });
  let child = start();
  t.after(async () => { await child.kill(); await rm(root, { recursive: true, force: true }); });
  let baseUrl = await child.endpoint();
  const channel = (peer = pin, key = privateKey) => createEdgeGraphReceiptChannel({
    baseUrl, token, pin: peer,
    sign: async bytes => sign("sha256", bytes, { key, dsaEncoding: "ieee-p1363" }).toString("base64url"),
  });
  async function post(path: string, status: number, body?: unknown) {
    const response = await fetch(baseUrl + "/edge-runtimes/" + path, {
      method: "POST", headers: { authorization: `Bearer ${management}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status, await response.text());
  }
  const databasePath = join(root, "state", "device-support", "edge-runtimes.sqlite");
  async function read(body: unknown, expected: number) {
    const response = await fetch(baseUrl + "/task-graph/receipts/read", {
      method: "POST", headers: { authorization: "Bearer " + management, "content-type": "application/json" }, body: JSON.stringify(body),
    });
    assert.equal(response.status, expected);
    if (expected === 200) assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  }
  function committed() {
    const db = new DatabaseSync(databasePath, { readOnly: true });
    const rows = db.prepare("SELECT envelope_json FROM device_task_graph_receipt_replications ORDER BY sequence").all();
    db.close();
    return rows.map(row => JSON.parse(String(row.envelope_json)));
  }
  function proof(replicationId: string) {
    const db = new DatabaseSync(databasePath, { readOnly: true });
    const row = db.prepare(`SELECT p.pin_json,p.signature,p.verified_at,r.envelope_json FROM edge_graph_receipt_proofs p
      JOIN device_task_graph_receipt_replications r USING(replication_id) WHERE replication_id=?`).get(replicationId);
    db.close();
    assert.ok(row);
    assert.deepEqual(JSON.parse(String(row.pin_json)), pin);
    const bytes = domainSeparatedCanonicalBytes("ling-edge-graph-receipt-v1", { pin, envelope: JSON.parse(String(row.envelope_json)) });
    assert.equal(verify("sha256", bytes, { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(String(row.signature), "base64url")), true);
    return row;
  }
  const publicKeyFingerprint = fingerprintPublicJwkSync(pin.publicKeyJwk);
  const issuedAt = new Date().toISOString();
  const challengeNonce = randomUUID();
  await post("enroll", 201, {
    identity: { runtimeId, ownerScope, runtimeEpoch, publicKeyFingerprint, kind: "linux_edge", contractMajor: 1, runtimeVersion: "1.0.0" },
    grant: { runtimeId, ownerScope, grantId: "grant-1", issuedAt, expiresAt: new Date(Date.now() + 60_000).toISOString(),
      challengeNonce, allowedTransports: [binding.transport] },
    proof: { runtimeId, publicKeyFingerprint, challengeNonce, verifiedAt: issuedAt },
  });
  const bindingPath = `${runtimeId}/bindings?ownerScope=${ownerScope}`;
  await post(bindingPath, 200, binding);

  return {
    binding, bindingPath, pin, pinFile, privateKey, publicKeyFingerprint, root, token, post, committed, channel, proof, databasePath,
    read, management,
    get baseUrl() { return baseUrl; },
    async restart() {
      await child.kill();
      child = start();
      baseUrl = await child.endpoint();
    },
  };
}

test("Daemon CLI deduplicates signed Edge receipts after acknowledgement loss and fences stale or revoked senders",
  { skip: !process.getuid }, async t => {
    const receiver = await enrolledEdge(t);
    const { root, pin, binding, channel, committed, post, bindingPath } = receiver;
    const { runtimeId, ownerScope, runtimeEpoch, targetOwnerId } = pin;
    const openSender = () => new DeviceTaskGraphReceiptReplicationTransportRuntime({
      sourceOwnerKind: "edge", sourceOwnerId: runtimeId, targetOwnerKind: "daemon", targetOwnerId,
      targetRouteRevision: binding.connectionRevision,
      deliveryStore: new SqliteDeviceTaskGraphReceiptDeliveryStore({ databasePath: join(root, "sender.sqlite") }),
    });
    let sender = openSender();
    t.after(() => sender.close());
    function receipt(nodeId: string): DeviceTaskGraphDispatchReceiptV1 {
      const actionId = "graph:" + nodeId;
      const issuedAt = new Date().toISOString();
      return {
        schemaVersion: "1.0", actionId, graphId: "graph", nodeId, ownerKind: "edge", ownerId: runtimeId,
        idempotencyKey: actionId, fingerprint: createHash("sha256").update(actionId).digest("hex"),
        routeRevision: binding.connectionRevision, status: "verified", resultRefs: ["evidence:" + nodeId],
        issuedAt, completedAt: issuedAt, attemptId: randomUUID(), leaseId: randomUUID(),
      };
    }

    const first = await sender.publish({ receipt: receipt("n1") });
    assert.equal(first.sequence, 1);
    for (const path of ["/edge-runtimes/enroll", "/task-graph/receipts/publish", "/task-graph/receipts/read", "/task-graph/receipts/accept/other"]) {
      const denied = await fetch(receiver.baseUrl + path, { method: "POST", headers: { authorization: "Bearer " + receiver.token } });
      assert.equal(denied.status, 401);
    }
    const db = new DatabaseSync(receiver.databasePath);
    db.exec(`CREATE TRIGGER fail_proof BEFORE INSERT ON edge_graph_receipt_proofs
      BEGIN SELECT RAISE(ABORT, 'proof storage unavailable'); END`);
    await assert.rejects(channel().send(first));
    assert.deepEqual(committed(), []);
    db.exec("DROP TRIGGER fail_proof");
    db.close();
    const lostAck = new Error("connection lost after receiver commit");
    await assert.rejects(sender.connect({ async send(envelope) {
      const result = await channel().send(envelope);
      assert.deepEqual(result, { status: "appended", envelope: first });
      throw lostAck;
    } }), error => error instanceof DeviceTaskGraphReceiptReplicationTransportError
      && error.code === "delivery_failed" && error.cause === lostAck);
    assert.deepEqual(sender.pending(), [first]);
    assert.deepEqual(committed(), [first]);
    const originalProof = receiver.proof(first.replicationId);
    await receiver.restart();
    sender.close();
    sender = openSender();
    assert.deepEqual(sender.pending(), [first]);
    const peer = channel();
    assert.equal(await sender.connect({ async send(envelope) {
      const result = await peer.send(envelope);
      assert.deepEqual(result, { status: "duplicate", envelope: first });
      return result;
    } }), 1);
    assert.deepEqual(receiver.proof(first.replicationId), originalProof);
    const query = { actionId: first.receipt.actionId, replicationId: first.replicationId };
    assert.deepEqual(await receiver.read(query, 200), {
      envelope: first, verifiedAt: originalProof.verified_at, ownerScope, bindingId: binding.bindingId, deviceId: binding.deviceId,
    });
    await receiver.read({ ...query, injected: true }, 400);
    await receiver.read({ ...query, replicationId: "another-receipt" }, 404);
    const damaged = new DatabaseSync(receiver.databasePath);
    damaged.prepare("UPDATE edge_graph_receipt_proofs SET signature=? WHERE replication_id=?").run("A".repeat(86), first.replicationId);
    await receiver.read(query, 404);
    damaged.prepare("UPDATE edge_graph_receipt_proofs SET signature=? WHERE replication_id=?").run(originalProof.signature!, first.replicationId);
    damaged.close();
    assert.deepEqual(sender.pending(), []);
    sender.disconnect();

    const second = await sender.publish({ receipt: receipt("n2") });
    assert.equal(second.sequence, 2);
    const wrongKey = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    await assert.rejects(channel(pin, wrongKey).send(second), /HTTP 403/);
    await assert.rejects(channel({ ...pin, runtimeEpoch: runtimeEpoch + 1 }).send(second), /HTTP 403/);
    await assert.rejects(peer.send({ ...second, receipt: { ...second.receipt, routeRevision: "stale" } }), /HTTP 409/);
    await post(bindingPath, 200, { ...binding, active: false });
    await receiver.read(query, 404);
    await assert.rejects(peer.send(second), /HTTP 403/);
    assert.deepEqual(committed(), [first]);
    await post(bindingPath, 200, binding);
    assert.equal(await sender.connect(peer), 1);
    assert.deepEqual(sender.pending(), []);
    assert.deepEqual(await peer.send(second), { status: "duplicate", envelope: second });

    sender.disconnect();
    const third = await sender.publish({ receipt: receipt("n3") });
    await post(`${runtimeId}/revoke?ownerScope=${ownerScope}`, 200);
    await receiver.read(query, 404);
    await assert.rejects(sender.connect(peer), error => error instanceof DeviceTaskGraphReceiptReplicationTransportError
      && error.code === "delivery_failed" && error.cause instanceof Error && /HTTP 403/.test(error.cause.message));
    assert.deepEqual(sender.pending(), [third]);
    assert.deepEqual(committed(), [first, second]);
  });

test("Edge CLI delivers only the selected durable FC03 graph observation and revalidates it on replay",
  { skip: !process.getuid }, async t => {
    const receiver = await enrolledEdge(t);
    const { root, pin, pinFile, publicKeyFingerprint, privateKey, token, binding, bindingPath, post, committed } = receiver;
    const sourceDatabase = join(root, "edge.sqlite");
    const outboxDatabase = join(root, "outbox.sqlite");
    const tokenFile = join(root, "token");
    const privateKeyFile = join(root, "key.pem");
    const configPath = join(root, "sender.json");
    let routeRevision = binding.connectionRevision;
    const config = () => writeFile(configPath, JSON.stringify({
      baseUrl: receiver.baseUrl, pinFile, privateKeyFile, tokenFile, sourceDatabase, outboxDatabase, routeRevision,
    }), { mode: 0o600 });
    await writeFile(tokenFile, token, { mode: 0o600 });
    await writeFile(privateKeyFile, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    await config();
    const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
    async function invoke(actionId?: string) {
      const args = actionId ? ["send", "--action-id", actionId] : ["flush"];
      const { stdout } = await promisify(execFile)(process.execPath, [
        cli, "edge-graph-receipts", ...args, "--config", configPath,
      ], { timeout: 20_000 });
      return JSON.parse(stdout);
    }
    function pending() {
      const db = new DatabaseSync(outboxDatabase, { readOnly: true });
      const rows = db.prepare("SELECT envelope_json FROM device_task_graph_receipt_delivery_outbox ORDER BY sequence").all();
      db.close();
      return rows.map(row => JSON.parse(String(row.envelope_json)));
    }
    function replaceReceipt(value: DeviceTaskGraphDispatchReceiptV1) {
      const db = new DatabaseSync(sourceDatabase);
      const result = db.prepare("UPDATE device_task_graph_dispatch_receipts SET receipt_json=? WHERE action_id=?")
        .run(JSON.stringify(value), value.actionId);
      db.close();
      assert.equal(result.changes, 1);
    }
    const parent = { databasePath: join(root, "coordinator.sqlite"), ownerId: pin.targetOwnerId };
    const { receipt, reads } = await runEdgeObservation({
      ...pin, publicKeyFingerprint, databasePath: sourceDatabase, connectionRevision: routeRevision, parent,
    });
    assert.equal(reads, 1);
    await writeFile(pinFile, JSON.stringify({ ...pin, targetOwnerId: "another-daemon" }));
    await assert.rejects(invoke(receipt.actionId), { code: 1 });
    await writeFile(pinFile, JSON.stringify(pin));
    await assert.rejects(invoke("no-such-action"), { code: 1 });
    replaceReceipt({ ...receipt, fingerprint: "0".repeat(64) });
    await assert.rejects(invoke(receipt.actionId), { code: 1 });
    replaceReceipt(receipt);
    assert.deepEqual(committed(), []);

    await post(bindingPath, 200, { ...binding, active: false });
    await assert.rejects(invoke(receipt.actionId), { code: 1 });
    const queued = pending();
    assert.equal(queued.length, 1);
    assert.deepEqual(queued[0].receipt, receipt);
    assert.deepEqual(committed(), []);
    await receiver.restart();
    await config();
    await post(bindingPath, 200, binding);
    routeRevision = "connection-2";
    await config();
    await assert.rejects(invoke(), { code: 1 });
    assert.deepEqual(pending(), queued);
    routeRevision = binding.connectionRevision;
    await config();
    replaceReceipt({ ...receipt, resultRefs: ["unrelated-event"] });
    await assert.rejects(invoke(), { code: 1 });
    assert.deepEqual(pending(), queued);
    assert.deepEqual(committed(), []);
    replaceReceipt(receipt);
    assert.deepEqual(await invoke(), { sent: 1, pending: 0 });
    assert.deepEqual(committed(), queued);
    assert.deepEqual(pending(), []);
    assert.deepEqual(await invoke(receipt.actionId), { sent: 0, pending: 0 });
    await t.test("a restarted coordinator requires independent evidence and atomically releases its verification node", async () => {
      const open = () => new DurableDeviceTaskGraphManager({ store: new SqliteDeviceTaskGraphStore({ databasePath: parent.databasePath }) });
      const graphs = open();
      const { actionId, graphId, nodeId } = receipt;
      const expected = graphs.get(graphId).nodes[0]!;
      assert.equal(expected.status, "unknown");
      assert.equal(expected.attemptId, receipt.attemptId);
      assert.equal(graphs.dispatchJournal.get(actionId)?.leaseId, receipt.leaseId);
      const observation = await readBackRegister(receipt.attemptId!, binding.deviceId, routeRevision);
      const options: EdgeGraphReconciliationOptions = {
        graphs, graphId, nodeId, baseUrl: receiver.baseUrl, managementToken: receiver.management,
        resolveTargetBinding: () => expected.targetBinding,
        readObservation: id => id === receipt.attemptId ? observation : undefined,
        matchesReadback: (_node, evidence) => evidence.value === 42,
      };
      const reject = async (change: Partial<EdgeGraphReconciliationOptions>) => {
        await assert.rejects(reconcileEdgeGraphObservation({ ...options, ...change }), { code: "recovery_required" });
        assert.deepEqual(graphs.ready(graphId), []);
        assert.equal(graphs.dispatchJournal.get(actionId)?.status, "unknown");
      };
      await reject({ managementToken: token });
      await reject({ resolveTargetBinding: () => ({ ...expected.targetBinding!, authorizationRevision: "withdrawn" }) });
      await reject({ readObservation: () => ({ ...observation, value: 99 }) });
      await reject({ readObservation: () => ({ ...observation, quality: "stale" }) });
      await reject({ readObservation: () => ({ ...observation, observedAt: receipt.issuedAt }) });
      await reject({ readObservation: () => ({ ...observation, freshnessUntil: observation.receivedAt }) });
      await reject({ readObservation: () => ({ ...observation, subjectId: "another-device" }) });
      await reject({ readObservation: () => ({ ...observation, provenance: ["another-attempt"] }) });
      const db = graphs.store.database;
      db.exec(`CREATE TRIGGER fail_reconciliation BEFORE UPDATE ON device_task_graphs
        BEGIN SELECT RAISE(ABORT, 'graph unavailable'); END`);
      await assert.rejects(reconcileEdgeGraphObservation(options), /graph unavailable/);
      assert.equal(graphs.dispatchJournal.get(actionId)?.status, "unknown");
      assert.deepEqual(graphs.ready(graphId), []);
      db.exec("DROP TRIGGER fail_reconciliation");
      await reconcileEdgeGraphObservation(options);
      assert.equal(graphs.dispatchJournal.get(actionId)?.status, "verified");
      assert.deepEqual(graphs.ready(graphId).map(node => node.id), ["check"]);
      await assert.rejects(reconcileEdgeGraphObservation(options), { code: "recovery_required" });
      graphs.store.close();
      const reopened = open();
      const router = new DeviceTaskGraphRuntimeRouter(reopened);
      const owner = { ownerKind: "daemon" as const, ownerId: pin.targetOwnerId };
      router.registerRoute({ schemaVersion: "1.0", ...owner, routeRevision: "pc-1", status: "active", updatedAt: new Date().toISOString() },
        { ...owner, async dispatch() {
          const restored = reopened.dispatchJournal.get(actionId)!;
          const verified = restored.resultRefs.includes(observation.id) && receipt.resultRefs.every(ref => restored.resultRefs.includes(ref))
            && restored.resultRefs.some(ref => ref.startsWith("edge-receipt:"));
          return { status: verified ? "verified" : "failed", resultRefs: [observation.id] };
        } });
      assert.deepEqual((await router.dispatchReady(graphId)).dispatchedNodeIds, ["check"]);
      const result = reopened.result(graphId);
      assert.equal(result.status, "succeeded");
      assert.deepEqual(result.verifiedNodeIds, ["observe", "check"]);
      assert.deepEqual((await router.dispatchReady(graphId)).dispatchedNodeIds, []);
      t.diagnostic(JSON.stringify({ edgeReads: reads, coordinatorBefore: expected.status, readback: observation.value,
        coordinatorAfterReopen: result.status, verified: result.verifiedNodeIds }));
      reopened.store.close();
    });
    const nextPin = { ...pin, bindingId: "binding-2" };
    routeRevision = "connection-2";
    await writeFile(pinFile, JSON.stringify(nextPin));
    await receiver.restart();
    await config();
    await post(bindingPath, 200, { ...binding, bindingId: nextPin.bindingId, connectionRevision: routeRevision });
    await receiver.read({ actionId: receipt.actionId }, 404);
    const next = await runEdgeObservation({ ...nextPin, databasePath: sourceDatabase, publicKeyFingerprint,
      connectionRevision: routeRevision, graphId: "g".repeat(117) });
    assert.ok(next.receipt.attemptId!.length > 128);
    assert.equal(next.reads, 1);
    assert.deepEqual(await invoke(next.receipt.actionId), { sent: 1, pending: 0 });
    assert.deepEqual(committed().map(row => [row.sequence, row.receipt]), [[1, receipt], [2, next.receipt]]);
    t.diagnostic(JSON.stringify({ sequences: committed().map(row => row.sequence), nextBindingReads: next.reads, pending: pending().length }));
  });
