import {
  isDeviceEventPeerProjectionSnapshotV1,
  REMOTE_MOBILE_DEVICE_EVENT_KINDS_V1,
  type DeviceEventPeerProjectionSnapshotV1,
  type RemoteMobileDeviceEventV1,
} from "@ling-stack/contracts";
import { canonicalJsonBytes } from "../canonical.js";
import { sha256 } from "../sha256.js";
import { RemoteProtocolError } from "../errors.js";
import { assertStrictKeys, expectEnum, expectIdentifier, expectRecord, expectRfc3339, expectSafeInteger } from "./primitives.js";

function digest(value: readonly (string | number)[]): string {
  return Array.from(sha256(canonicalJsonBytes(value)), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function remoteMobileDeviceEventStreamId({ ownerId, taskId }: Pick<RemoteMobileDeviceEventV1, "ownerId" | "taskId">): string {
  const key = `mobile:${ownerId}:task:${taskId}`;
  return key.length <= 128 && !ownerId.includes(":task:") && !taskId.includes(":task:")
    ? key : `mobile-sha256:${digest([ownerId, taskId])}`;
}

/** Only task metadata crosses the Gateway boundary, including on generation changes. */
export function remoteMobileDeviceEventSnapshot(
  event: Pick<RemoteMobileDeviceEventV1, "generation" | "sequence" | "occurredAt"> & { readonly streamId: string; readonly kind: string },
  scope: Pick<RemoteMobileDeviceEventV1, "targetDeviceId" | "connectionRevision">,
): DeviceEventPeerProjectionSnapshotV1 {
  const { streamId, generation, sequence, kind, occurredAt } = event;
  const id = digest([streamId, generation, sequence, kind, occurredAt, scope.targetDeviceId, scope.connectionRevision]);
  return {
    schemaVersion: "1.0", snapshotId: `mobile-peer-snapshot:${id}`, streamId,
    generation, lastSequence: sequence, generatedAt: occurredAt, redacted: true,
  };
}

export function validateRemoteMobileDeviceEventV1(value: unknown, path = "event"): RemoteMobileDeviceEventV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, [
    "ownerId", "taskId", "targetDeviceId", "connectionRevision", "generation", "sequence", "kind", "occurredAt",
  ], ["snapshot"], path);
  const snapshot = record.snapshot;
  if (snapshot !== undefined && !isDeviceEventPeerProjectionSnapshotV1(snapshot)) {
    throw new RemoteProtocolError("invalid_field", "Expected a valid projection snapshot", path + ".snapshot");
  }
  return {
    ownerId: expectIdentifier(record.ownerId, path + ".ownerId"),
    taskId: expectIdentifier(record.taskId, path + ".taskId"),
    targetDeviceId: expectIdentifier(record.targetDeviceId, path + ".targetDeviceId"),
    connectionRevision: expectIdentifier(record.connectionRevision, path + ".connectionRevision"),
    generation: expectSafeInteger(record.generation, path + ".generation", { minimum: 1 }),
    sequence: expectSafeInteger(record.sequence, path + ".sequence", { minimum: 1 }),
    kind: expectEnum(record.kind, REMOTE_MOBILE_DEVICE_EVENT_KINDS_V1, path + ".kind"),
    occurredAt: expectRfc3339(record.occurredAt, path + ".occurredAt"),
    ...(snapshot === undefined ? {} : { snapshot }),
  };
}
