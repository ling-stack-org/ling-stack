import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  checkDeviceResourceCompatibilityV1, isDeviceProfileV1, isDeviceResourceDeliveryRecordV1,
  type DeviceKindV1, type EdgeRuntimeKindV1,
  type DeviceProfileV1, type DeviceResourceDeliveryRecordV1,
} from "@ling-stack/contracts";

import type { LocalEdgeProfileConfig } from "./local-edge-profile-channel.js";

const [databasePath, command, deliveryId, bindingJson, runtimeKind, previousRevision] = process.argv.slice(2);
if (!databasePath || !command || !deliveryId || !bindingJson) throw new Error("Incomplete Edge profile operation");
const binding: LocalEdgeProfileConfig = JSON.parse(bindingJson);
const identityKey = JSON.stringify([binding.runtimeId, binding.ownerScope, binding.publicKeyFingerprint, binding.runtimeEpoch]);
const kindByRuntime = { linux_edge: "linux", hardware_bridge: "hardware", vehicle_gateway: "vehicle", home_controller: "home_assistant" } satisfies Record<EdgeRuntimeKindV1, DeviceKindV1>;
const deviceKind = kindByRuntime[runtimeKind as EdgeRuntimeKindV1];
const database = new DatabaseSync(databasePath);
try {
  database.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS local_edge_profile_installations (
      sequence INTEGER PRIMARY KEY, identity_key TEXT NOT NULL, delivery_id TEXT NOT NULL UNIQUE,
      resource_id TEXT NOT NULL, artifact BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_local_edge_profile ON local_edge_profile_installations(identity_key, resource_id, sequence);`);
  const record = database.prepare("SELECT record_json FROM device_resource_deliveries WHERE delivery_id=?").get(deliveryId);
  const delivery = readDelivery(record?.record_json);
  if (delivery.binding.runtimeId !== binding.runtimeId || delivery.binding.runtimeKind !== "edge"
    || delivery.binding.channel !== "edge_runtime" || delivery.binding.platform !== "edge"
    || (delivery.binding.targetId !== undefined && delivery.binding.targetId !== binding.runtimeId)
    || delivery.manifest.kind !== "profile" || delivery.manifest.entrypoint !== undefined) {
    throw new Error("Resource binding does not match the local Edge data profile");
  }
  const candidates = (limit: number) => database.prepare(`
    SELECT d.record_json, i.artifact FROM local_edge_profile_installations i
    JOIN device_resource_deliveries d ON d.delivery_id=i.delivery_id
    WHERE i.identity_key=? AND i.resource_id=? AND d.state='active' ORDER BY i.sequence DESC LIMIT ?`)
    .all(identityKey, delivery.resourceId, limit);
  if (command === "install" && delivery.state === "activating") {
    const bytes = readFileSync(0);
    if (bytes.length === 0 || bytes.length > 256 * 1024 || digest(bytes) !== delivery.artifactDigest) {
      throw new Error("Edge profile artifact exceeds its limit or fails its digest");
    }
    database.prepare("INSERT INTO local_edge_profile_installations(identity_key,delivery_id,resource_id,artifact) VALUES(?,?,?,?)")
      .run(identityKey, deliveryId, delivery.resourceId, bytes);
  } else if (command === "verify" && delivery.state === "activating") {
    const row = database.prepare("SELECT artifact FROM local_edge_profile_installations WHERE identity_key=? AND delivery_id=?")
      .get(identityKey, deliveryId);
    checkProfile(row?.artifact, delivery);
    process.stdout.write(JSON.stringify({ verified: true, runtimeId: binding.runtimeId, runtimeKind: "edge",
      resourceId: delivery.resourceId, revision: delivery.revision, artifactDigest: delivery.artifactDigest }));
  } else if (command === "discard" && delivery.state === "activating") {
    database.prepare("DELETE FROM local_edge_profile_installations WHERE identity_key=? AND delivery_id=?").run(identityKey, deliveryId);
  } else if ((command === "read" || command === "previous") && delivery.state === "active") {
    const [current, previous] = candidates(command === "read" ? 1 : 2);
    if (!current || readDelivery(current.record_json).deliveryId !== deliveryId) throw new Error("Edge profile delivery is no longer current");
    if (command === "read") {
      process.stdout.write(JSON.stringify(checkProfile(current.artifact, delivery)));
    } else {
      const predecessor = readDelivery(previous?.record_json);
      if (predecessor.revision !== previousRevision) throw new Error("Edge and catalog rollback revisions differ");
      const profile = checkProfile(previous?.artifact, predecessor);
      process.stdout.write(JSON.stringify({ deliveryId: predecessor.deliveryId, profile }));
      // The delivery journal's rolled_back commit exposes the preceding verified installation.
    }
  } else {
    throw new Error("Edge profile operation does not match the delivery state");
  }
} finally {
  database.close();
}

function readDelivery(raw: unknown): DeviceResourceDeliveryRecordV1 {
  const record: unknown = typeof raw === "string" ? JSON.parse(raw) : undefined;
  if (!isDeviceResourceDeliveryRecordV1(record)) throw new Error("Edge profile delivery is unavailable");
  return record;
}

function digest(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function checkProfile(bytes: unknown, delivery: DeviceResourceDeliveryRecordV1): DeviceProfileV1 {
  if (!(bytes instanceof Uint8Array) || digest(bytes) !== delivery.artifactDigest) throw new Error("Installed Edge profile digest mismatch");
  let profile: unknown;
  try {
    profile = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (cause) {
    throw new Error("Installed Edge profile is not valid UTF-8 JSON", { cause });
  }
  if (!isDeviceProfileV1(profile) || profile.device.id !== binding.runtimeId || profile.device.ownerScope !== binding.ownerScope
    || (profile.device.runtimeOwnerId !== undefined && profile.device.runtimeOwnerId !== binding.runtimeId)
    || profile.device.kind !== deviceKind || profile.profileRevision !== delivery.revision || profile.device.profileRevision !== delivery.revision) {
    throw new Error("Installed profile does not describe the selected Edge identity and revision");
  }
  const compatibility = checkDeviceResourceCompatibilityV1(delivery.manifest, {
    platform: "edge", contractMajor: 1, deviceKind,
    allowedLicenseSpdxIds: binding.allowedLicenseSpdxIds, permissionScopes: [],
  });
  if (!compatibility.compatible) throw new Error(`Local Edge profile is incompatible: ${compatibility.reasons.join(",")}`);
  return profile;
}
