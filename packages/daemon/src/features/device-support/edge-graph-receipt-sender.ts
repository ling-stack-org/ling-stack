import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, realpathSync, type Stats } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";

import {
  isDeviceEventEnvelopeV1, isDeviceTaskGraphDispatchReceiptV1, isEdgeRuntimeRecordV1,
  type DeviceTaskGraphDispatchReceiptV1,
} from "@ling-stack/contracts";
import {
  deviceGraphActionId, deviceGraphAttemptId, deviceGraphDispatchFingerprint, DeviceTaskGraphManager,
  DeviceTaskGraphReceiptReplicationTransportRuntime,
  edgeGraphOperationId, edgeObservationDigest, edgeRuntimeEventStreamId, SqliteDeviceTaskGraphReceiptDeliveryStore,
} from "@ling-stack/core";
import { fingerprintPublicJwkSync } from "@ling-stack/remote-protocol";
import { createEdgeGraphReceiptChannel, parseEdgeGraphReceiptPin, type EdgeGraphReceiptPin } from "./edge-graph-receipts.js";
import { readPrivateDeviceFile } from "./private-device-file.js";

const fields = ["baseUrl", "pinFile", "privateKeyFile", "tokenFile", "sourceDatabase", "outboxDatabase", "routeRevision"] as const;
type Configuration = Record<typeof fields[number], string>;

export class EdgeGraphReceiptSenderError extends Error {}

function configuration(path: string) {
  const config: Configuration = JSON.parse(readPrivateDeviceFile(path, 32_768));
  if (!config || typeof config !== "object" || Object.keys(config).length !== fields.length
    || !fields.every(key => typeof config[key] === "string" && config[key].trim() && !config[key].includes("\0"))
    || !isAbsolute(config.sourceDatabase) || !isAbsolute(config.outboxDatabase) || config.routeRevision.length > 128) {
    throw new EdgeGraphReceiptSenderError("Invalid Edge receipt sender configuration.");
  }
  const pin = parseEdgeGraphReceiptPin(JSON.parse(readPrivateDeviceFile(config.pinFile, 16_384)));
  const key = createPrivateKey(readPrivateDeviceFile(config.privateKeyFile, 16_384));
  const token = readPrivateDeviceFile(config.tokenFile, 8192).trim();
  if (!isDeepStrictEqual(createPublicKey(key).export({ format: "jwk" }), pin.publicKeyJwk) || !/^[!-~]+$/.test(token)) {
    throw new EdgeGraphReceiptSenderError("Check the pinned Edge key and Daemon credential.");
  }
  const channel = createEdgeGraphReceiptChannel({
    baseUrl: config.baseUrl, token, pin,
    sign: async bytes => sign("sha256", bytes, { key, dsaEncoding: "ieee-p1363" }).toString("base64url"),
  });
  return { ...config, pin, channel };
}

function openOutbox(path: string, source: Stats) {
  const dir = lstatSync(dirname(path));
  if (!dir.isDirectory() || dir.uid !== process.getuid!() || (dir.mode & 0o077)) {
    throw new EdgeGraphReceiptSenderError("Use an owner-only outbox directory.");
  }
  const fd = openSync(path, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.uid !== dir.uid || (file.mode & 0o077) || file.nlink !== 1
      || (file.dev === source.dev && file.ino === source.ino)) {
      throw new EdgeGraphReceiptSenderError("Use a private SQLite outbox file.");
    }
  } finally { closeSync(fd); }
  return new DatabaseSync(path);
}

/** Sequences belong to the owner pair. Each pending receipt independently pins its route and binding. */
function bindOutbox(db: DatabaseSync, pin: EdgeGraphReceiptPin, sourceDatabase: string) {
  const { runtimeId, ownerScope, runtimeEpoch, publicKeyJwk, targetOwnerId } = pin;
  const binding = JSON.stringify({ runtimeId, ownerScope, runtimeEpoch, fingerprint: fingerprintPublicJwkSync(publicKeyJwk),
    targetOwnerId, source: realpathSync(sourceDatabase) });
  db.exec("PRAGMA busy_timeout = 5000; BEGIN IMMEDIATE");
  if (!db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
    db.exec("CREATE TABLE edge_graph_receipt_sender (id INTEGER PRIMARY KEY CHECK(id=1), binding TEXT NOT NULL)");
    db.prepare("INSERT INTO edge_graph_receipt_sender VALUES(1, ?)").run(binding);
  } else if (db.prepare("SELECT binding FROM edge_graph_receipt_sender WHERE id=1").get()?.binding !== binding) {
    throw new EdgeGraphReceiptSenderError("The outbox belongs to a different Edge identity, recipient or source.");
  }
  db.exec("COMMIT");
}

function readJson(value: unknown): unknown {
  if (typeof value !== "string") throw new EdgeGraphReceiptSenderError("Missing Edge journal evidence.");
  return JSON.parse(value);
}

function checkOperation(db: DatabaseSync, pin: EdgeGraphReceiptPin, deviceId: string, receipt: DeviceTaskGraphDispatchReceiptV1,
  digest: string) {
  const streamId = edgeRuntimeEventStreamId(pin.runtimeId);
  const read = db.prepare("SELECT event_json FROM device_event_outbox WHERE stream_id=? AND event_id=?");
  if (!receipt.attemptId || !receipt.resultRefs.length) throw new EdgeGraphReceiptSenderError("An Edge operation receipt is required.");
  const operationId = edgeGraphOperationId(receipt.attemptId);
  for (const ref of receipt.resultRefs) {
    const event = readJson(read.get(streamId, ref)?.event_json);
    if (!isDeviceEventEnvelopeV1(event) || event.kind !== "action_receipt" || event.eventId !== ref
      || event.streamId !== streamId || event.ownerKind !== "edge" || event.ownerId !== pin.runtimeId
      || event.subjectKind !== "runtime" || event.subjectId !== pin.runtimeId || event.attemptId !== operationId) {
      throw new EdgeGraphReceiptSenderError("The Edge event does not match the selected graph attempt.");
    }
    const data = event.payload;
    if (!data || typeof data !== "object" || !("source" in data) || data.source !== "edge_runtime_operation"
      || data.runtimeEpoch !== pin.runtimeEpoch || data.operationId !== operationId || data.bindingId !== pin.bindingId
      || data.observationDigest !== digest
      || data.operationKind !== "observe" || data.deviceId !== deviceId || data.connectionRevision !== receipt.routeRevision
      || typeof data.status !== "string" || !["completed", "rejected", "uncertain", "cancelled"].includes(data.status)
      || (receipt.status === "verified" && (data.status !== "completed" || data.errorCode !== undefined))
      || (receipt.status === "cancelled" && data.status !== "cancelled")) {
      throw new EdgeGraphReceiptSenderError("The Edge operation does not match the selected binding or outcome.");
    }
  }
}

/** Read the graph, dispatch intent, enrollment and operation evidence from one local snapshot. */
function selectedReceipt(db: DatabaseSync, pin: EdgeGraphReceiptPin, routeRevision: string, actionId: string) {
  db.exec("BEGIN");
  try {
    const row = db.prepare("SELECT status,receipt_json FROM device_task_graph_dispatch_receipts WHERE action_id=?").get(actionId);
    const receipt = readJson(row?.receipt_json);
    if (!isDeviceTaskGraphDispatchReceiptV1(receipt) || receipt.actionId !== actionId || receipt.idempotencyKey !== actionId
      || actionId !== deviceGraphActionId(receipt.graphId, receipt.nodeId) || receipt.status !== row?.status
      || receipt.ownerKind !== "edge" || receipt.ownerId !== pin.runtimeId || receipt.routeRevision !== routeRevision
      || receipt.status === "pending" || !receipt.completedAt || Date.parse(receipt.completedAt) < Date.parse(receipt.issuedAt)
      || !receipt.leaseId?.trim() || receipt.attemptId !== deviceGraphAttemptId(receipt.graphId, receipt.nodeId, receipt.leaseId)) {
      throw new EdgeGraphReceiptSenderError("Select a completed Edge graph dispatch for the pinned route.");
    }
    const fingerprint = fingerprintPublicJwkSync(pin.publicKeyJwk);
    const runtime = readJson(db.prepare(`SELECT record_json FROM edge_runtime_records
      WHERE runtime_id=? AND owner_scope=? AND runtime_epoch=?`).get(pin.runtimeId, pin.ownerScope, pin.runtimeEpoch)?.record_json);
    if (!isEdgeRuntimeRecordV1(runtime) || runtime.identity.runtimeId !== pin.runtimeId
      || runtime.identity.ownerScope !== pin.ownerScope || runtime.identity.runtimeEpoch !== pin.runtimeEpoch
      || runtime.identity.publicKeyFingerprint !== fingerprint
      || !runtime.enrolledAt || runtime.revokedAt || ["revoked", "retired", "enrollment_pending"].includes(runtime.health.status)) {
      throw new EdgeGraphReceiptSenderError("The Edge enrollment is no longer current.");
    }
    const binding = runtime.bindings.find(item => item.bindingId === pin.bindingId);
    const graph = db.prepare("SELECT record_json FROM device_task_graphs WHERE graph_id=?").get(receipt.graphId);
    const record = new DeviceTaskGraphManager().restore(JSON.parse(String(graph?.record_json)));
    const node = record.nodes.find(item => item.id === receipt.nodeId);
    if (!binding?.active || !runtime.allowedTransports?.includes(binding.transport)
      || binding.runtimeId !== pin.runtimeId || binding.connectionRevision !== routeRevision
      || record.graph.id !== receipt.graphId || record.graph.requestingPrincipal !== pin.ownerScope
      || (record.graph.coordinatingHostKind === "daemon" && record.graph.coordinatingHostId !== pin.targetOwnerId)
      || (record.graph.coordinatingHostKind === "edge" && record.graph.coordinatingHostId !== pin.runtimeId)
      || record.graph.coordinatingHostKind === "mobile"
      || node?.kind !== "observation" || node.ownerKind !== "edge" || node.ownerId !== pin.runtimeId || node.targetDeviceId !== binding.deviceId
      || node.targetBinding?.ownerScope !== pin.ownerScope || node.targetBinding.connectionId !== pin.bindingId
      || !node.capabilityId || !node.targetBinding.capabilityDigest
      || node.targetBinding.connectionRevision !== routeRevision || node.attemptId !== receipt.attemptId
      || node.status !== receipt.status || deviceGraphDispatchFingerprint(node) !== receipt.fingerprint
      || !receipt.resultRefs.every(ref => node.resultRefs.includes(ref))) {
      throw new EdgeGraphReceiptSenderError("The graph node does not match the dispatch receipt or active binding.");
    }
    const digest = edgeObservationDigest(runtime.identity, binding, receipt.idempotencyKey, {
      capabilityId: node.capabilityId, capabilitySnapshotId: node.targetBinding.capabilitySnapshotId,
    });
    checkOperation(db, pin, binding.deviceId, receipt, digest);
    return receipt;
  } finally { db.exec("ROLLBACK"); }
}

export async function sendEdgeGraphReceipts(path: string, actionId?: string) {
  const { pin, sourceDatabase, outboxDatabase, routeRevision, channel } = configuration(path);
  const file = lstatSync(sourceDatabase);
  if (!file.isFile() || file.uid !== process.getuid!() || (file.mode & 0o022)) {
    throw new EdgeGraphReceiptSenderError("An owner-controlled Edge dispatch journal is required.");
  }
  const source = new DatabaseSync(sourceDatabase, { readOnly: true });
  try {
    const read = (id: string) => selectedReceipt(source, pin, routeRevision, id);
    const selected = actionId === undefined ? undefined : read(actionId);
    const database = openOutbox(outboxDatabase, file);
    try {
      bindOutbox(database, pin, sourceDatabase);
      const sender = new DeviceTaskGraphReceiptReplicationTransportRuntime({
        sourceOwnerKind: "edge", sourceOwnerId: pin.runtimeId, targetOwnerKind: "daemon", targetOwnerId: pin.targetOwnerId,
        targetRouteRevision: routeRevision, deliveryStore: new SqliteDeviceTaskGraphReceiptDeliveryStore({ database }),
      });
      // Two concurrent CLI invocations must not queue different versions before either receives an acknowledgement.
      database.exec(`CREATE UNIQUE INDEX IF NOT EXISTS edge_graph_receipt_pending
        ON device_task_graph_receipt_delivery_outbox(source_owner_kind,source_owner_id,target_owner_kind,target_owner_id)`);
      const journal = sender.replication.store;
      if (selected) {
        for (const entry of sender.pending()) {
          if (entry.receipt.actionId !== actionId) {
            throw new EdgeGraphReceiptSenderError("Flush earlier pending receipts before sending a different action.");
          }
          if (!isDeepStrictEqual(entry.receipt, selected)) {
            throw new EdgeGraphReceiptSenderError("Reconcile the pending version before sending a changed receipt.");
          }
        }
        const previous = journal.readAction(sender.scope, selected.actionId);
        if (!isDeepStrictEqual(previous?.receipt, selected)) await sender.publish({ receipt: selected });
      }
      const sent = await sender.connect({ async send(envelope) {
        const id = envelope.receipt.actionId;
        if ((actionId !== undefined && id !== actionId) || !isDeepStrictEqual(envelope, journal.readNonce(sender.scope, envelope.nonce))
          || !isDeepStrictEqual(envelope.receipt, read(id))) {
          throw new EdgeGraphReceiptSenderError("The pending envelope does not match the selected local dispatch.");
        }
        return channel.send(envelope);
      } });
      return { sent, pending: sender.pending().length };
    } finally { database.close(); }
  } finally { source.close(); }
}
