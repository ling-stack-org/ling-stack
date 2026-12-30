import { createPublicKey, verify } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";

import {
  isDeviceTaskGraphReceiptReplicationEnvelopeV1,
  type DeviceTaskGraphReceiptReplicationEnvelopeV1, type RemoteP256PublicJwkV1,
} from "@ling-stack/contracts";
import {
  deviceGraphReceiptDigest, DeviceTaskGraphReceiptReplicationError, DeviceTaskGraphReceiptReplicationRuntime, SqliteDeviceTaskGraphReceiptReplicationStore,
  type DeviceTaskGraphReceiptReplicationChannelV1, type EdgeRuntimeManager,
} from "@ling-stack/core";
import { domainSeparatedCanonicalBytes, fingerprintPublicJwkSync, validateRemoteP256PublicJwkV1 } from "@ling-stack/remote-protocol";
import type { DeviceTaskGraphReceiptReplicationRuntimeRegistry } from "../../context.js";
import { HttpError } from "../../errors.js";
import { daemonRequestIsAuthorized } from "../../server/request-auth.js";
import { privateCredentialFingerprint, readPrivateDeviceFile } from "./private-device-file.js";

export interface EdgeGraphReceiptPin {
  readonly runtimeId: string;
  readonly ownerScope: string;
  readonly runtimeEpoch: number;
  readonly publicKeyJwk: RemoteP256PublicJwkV1;
  readonly bindingId: string;
  readonly targetOwnerId: string;
}

export function parseEdgeGraphReceiptPin(input: unknown): EdgeGraphReceiptPin {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length !== 6) {
    throw new Error("Invalid Edge graph receipt binding");
  }
  const pin = input as EdgeGraphReceiptPin;
  const { runtimeId, ownerScope, runtimeEpoch, bindingId, targetOwnerId } = pin;
  if ([runtimeId, ownerScope, bindingId, targetOwnerId].some(id =>
    typeof id !== "string" || !id.trim() || id.length > 512 || id.includes("\0"))
    || !Number.isSafeInteger(runtimeEpoch) || runtimeEpoch < 1) {
    throw new Error("Invalid Edge graph receipt owner, epoch or binding");
  }
  return { runtimeId, ownerScope, runtimeEpoch, publicKeyJwk: validateRemoteP256PublicJwkV1(pin.publicKeyJwk), bindingId, targetOwnerId };
}

function signingBytes(pin: EdgeGraphReceiptPin, envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1) {
  return domainSeparatedCanonicalBytes("ling-edge-graph-receipt-v1", { pin, envelope });
}

function matches(pin: EdgeGraphReceiptPin, envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1) {
  const receipt = envelope.receipt;
  return envelope.sourceOwnerKind === "edge" && envelope.sourceOwnerId === pin.runtimeId
    && envelope.targetOwnerKind === "daemon" && envelope.targetOwnerId === pin.targetOwnerId
    && receipt.status !== "pending" && receipt.leaseId && receipt.attemptId && /^[a-f0-9]{64}$/.test(receipt.fingerprint);
}

/** The Edge signs one terminal observation. Only the receiver can acknowledge its journal entry. */
export function createEdgeGraphReceiptChannel(options: {
  readonly baseUrl: string;
  readonly token: string;
  readonly pin: EdgeGraphReceiptPin;
  readonly sign: (bytes: Uint8Array) => Promise<string>;
}): DeviceTaskGraphReceiptReplicationChannelV1 {
  const pin = parseEdgeGraphReceiptPin(options.pin);
  const endpoint = new URL(options.baseUrl);
  const local = ["127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (!(endpoint.protocol === "https:" || (endpoint.protocol === "http:" && local))
    || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || !options.token.trim()
    || !/^\/device-support\/?$/.test(endpoint.pathname)) throw new Error("Invalid authenticated Daemon receipt endpoint");
  endpoint.pathname = "/device-support/task-graph/receipts/accept";
  return {
    async send(envelope) {
      if (!isDeviceTaskGraphReceiptReplicationEnvelopeV1(envelope) || !matches(pin, envelope)) {
        throw new Error("Receipt does not match the selected Edge and Daemon");
      }
      const signature = await options.sign(signingBytes(pin, envelope));
      const response = await fetch(endpoint, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
        headers: { "content-type": "application/json", authorization: `Bearer ${options.token}`, "x-ling-edge-signature": signature },
        body: JSON.stringify({ envelope, routeRevision: envelope.receipt.routeRevision }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Daemon rejected the Edge receipt (HTTP ${response.status})`);
      }
      const body = await response.json() as { result?: { status?: unknown; envelope?: unknown } };
      const result = body?.result;
      if ((result?.status !== "appended" && result?.status !== "duplicate") || !isDeepStrictEqual(result.envelope, envelope)) {
        throw new Error("The Daemon did not acknowledge the selected Edge receipt");
      }
      return { status: result.status, envelope };
    },
  };
}

class EdgeReceiptJournal extends SqliteDeviceTaskGraphReceiptReplicationStore {
  constructor(database: DatabaseSync) {
    super({ database });
    database.exec(`CREATE TABLE IF NOT EXISTS edge_graph_receipt_proofs (
      replication_id TEXT PRIMARY KEY NOT NULL REFERENCES device_task_graph_receipt_replications(replication_id),
      pin_json TEXT NOT NULL CHECK(json_valid(pin_json)),
      signature TEXT NOT NULL,
      verified_at TEXT NOT NULL
    )`);
  }

  acceptSigned(pin: EdgeGraphReceiptPin, signature: string, envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1, revision: string) {
    return this.commitJournal(journal => {
      const result = journal.accept(envelope, { targetOwnerKind: "daemon", targetOwnerId: pin.targetOwnerId, routeRevision: revision });
      const stored = this.database.prepare("SELECT pin_json FROM edge_graph_receipt_proofs WHERE replication_id=?")
        .get(envelope.replicationId);
      if (stored) {
        if (!isDeepStrictEqual(JSON.parse(String(stored.pin_json)), pin)) {
          throw new DeviceTaskGraphReceiptReplicationError("replay_conflict", "receipt was verified for a different Edge binding");
        }
      } else {
        this.database.prepare(`INSERT INTO edge_graph_receipt_proofs(replication_id,pin_json,signature,verified_at)
          VALUES(?,?,?,?)`).run(envelope.replicationId, JSON.stringify(pin), signature, new Date().toISOString());
      }
      return result;
    });
  }

  /** Resolve the newest revision before checking its proof, so missing evidence cannot expose a prior revision. */
  latestProof(pin: EdgeGraphReceiptPin, actionId: string, replicationId?: string) {
    const row = this.database.prepare(`
      SELECT r.replication_id,r.receipt_revision,r.sequence,r.nonce,r.digest,
        CASE WHEN json_valid(r.envelope_json) THEN r.envelope_json END AS envelope_json,
        CASE WHEN json_valid(p.pin_json) THEN p.pin_json END AS pin_json,p.signature,p.verified_at,
        MAX(r.sequence) OVER () AS last_sequence
      FROM device_task_graph_receipt_replications r
      LEFT JOIN edge_graph_receipt_proofs p ON p.replication_id=r.replication_id
      WHERE r.source_owner_kind='edge' AND r.source_owner_id=?
        AND r.target_owner_kind='daemon' AND r.target_owner_id=? AND r.action_id=?
      ORDER BY r.receipt_revision DESC LIMIT 1
    `).get(pin.runtimeId, pin.targetOwnerId, actionId);
    if (!row || (replicationId !== undefined && row.replication_id !== replicationId)
      || typeof row.pin_json !== "string" || !isDeepStrictEqual(JSON.parse(row.pin_json), pin)
      || typeof row.verified_at !== "string" || typeof row.envelope_json !== "string") return;
    const verifiedAt = Date.parse(row.verified_at);
    const envelope: unknown = JSON.parse(row.envelope_json);
    if (!Number.isFinite(verifiedAt) || verifiedAt > Date.now() || !isDeviceTaskGraphReceiptReplicationEnvelopeV1(envelope)
      || envelope.receipt.actionId !== actionId || envelope.replicationId !== row.replication_id
      || envelope.sequence !== row.sequence || row.sequence !== row.last_sequence || envelope.nonce !== row.nonce
      || envelope.revision !== row.receipt_revision || deviceGraphReceiptDigest(envelope) !== row.digest) return;
    return { envelope, signature: row.signature, verifiedAt };
  }
}

/** The signed copy is evidence for reconciliation. It cannot authorize dispatch or complete a parent graph. */
export function createEdgeGraphReceiptRegistry(
  configPath: string, edge: EdgeRuntimeManager, database: DatabaseSync,
  tokenPath: string | undefined, managementToken: string | undefined,
): DeviceTaskGraphReceiptReplicationRuntimeRegistry {
  if (!tokenPath) throw new Error("The Edge receipt inbox requires a private token file");
  const token = readPrivateDeviceFile(tokenPath, 8192).trim();
  if (!/^[!-~]{32,}$/.test(token) || token === managementToken) {
    throw new Error("The Edge receipt inbox requires a separate bearer credential");
  }
  const acceptsInboxCredential = (authorization: unknown) => daemonRequestIsAuthorized(token, authorization);
  const pin = parseEdgeGraphReceiptPin(JSON.parse(readPrivateDeviceFile(configPath, 16 * 1024)));
  const key = createPublicKey({ format: "jwk", key: { ...pin.publicKeyJwk } });
  const fingerprint = fingerprintPublicJwkSync(pin.publicKeyJwk);
  const store = new EdgeReceiptJournal(database);
  const runtime = new DeviceTaskGraphReceiptReplicationRuntime({ store });
  function currentRoute(envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1, signature: unknown) {
    if (!matches(pin, envelope) || typeof signature !== "string" || !/^[a-zA-Z0-9_-]{86}$/.test(signature)) return;
    const bytes = Buffer.from(signature, "base64url");
    if (bytes.toString("base64url") !== signature
      || !verify("sha256", signingBytes(pin, envelope), { key, dsaEncoding: "ieee-p1363" }, bytes)) return;
    const record = edge.get(pin.runtimeId);
    if (!record?.enrolledAt || record.identity.runtimeId !== pin.runtimeId || record.identity.ownerScope !== pin.ownerScope
      || record.identity.runtimeEpoch !== pin.runtimeEpoch || record.identity.publicKeyFingerprint !== fingerprint
      || record.revokedAt || !["enrolled", "online", "degraded"].includes(record.health.status)) return;
    const binding = record.bindings.find(item => item.bindingId === pin.bindingId && item.active);
    if (!binding || binding.runtimeId !== pin.runtimeId || !record.allowedTransports?.includes(binding.transport)) return;
    return { revision: binding.connectionRevision, deviceId: binding.deviceId, enrolledAt: Date.parse(record.enrolledAt) };
  }
  return {
    credentialFingerprints: () => [privateCredentialFingerprint(token)],
    acceptsInboxCredential,
    get: (kind, id) => kind === "daemon" && id === pin.targetOwnerId ? runtime : undefined,
    readVerified(authorization, actionId, replicationId) {
      if (!managementToken) throw new HttpError(403, "receipt_peer_forbidden", "Receipt lookup requires Daemon management authentication");
      if (!daemonRequestIsAuthorized(managementToken, authorization)) {
        throw new HttpError(401, "unauthorized", "A valid Daemon management credential is required");
      }
      if (database.isTransaction) return;
      database.exec("BEGIN");
      try {
        const proof = store.latestProof(pin, actionId, replicationId);
        if (!proof) return;
        const route = currentRoute(proof.envelope, proof.signature);
        if (!route || route.enrolledAt > proof.verifiedAt || route.revision !== proof.envelope.receipt.routeRevision) return;
        return {
          envelope: proof.envelope, verifiedAt: new Date(proof.verifiedAt).toISOString(),
          ownerScope: pin.ownerScope, bindingId: pin.bindingId, deviceId: route.deviceId,
        };
      } finally { database.exec("ROLLBACK"); }
    },
    resolveRoute(request, operation, envelope) {
      const signature = request.headers["x-ling-edge-signature"];
      if (!acceptsInboxCredential(request.headers.authorization) || operation !== "accept" || !envelope || typeof signature !== "string") return;
      const route = currentRoute(envelope, signature);
      if (!route) return;
      return { sourceOwnerKind: "edge", sourceOwnerId: pin.runtimeId, targetOwnerKind: "daemon",
        targetOwnerId: pin.targetOwnerId, routeRevision: route.revision,
        acceptVerified: () => store.acceptSigned(pin, signature, envelope, route.revision) };
    },
  };
}
