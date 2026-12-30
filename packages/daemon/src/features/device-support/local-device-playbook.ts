import type { DevicePlaybookDefinitionV1, DeviceObservationV1, JsonValue } from "@ling-stack/contracts";
import { DeviceCapabilityBroker, digestRequest, evaluateDevicePlaybook } from "@ling-stack/core";
import { HttpError } from "../../errors.js";

interface EntityEnrollment {
  readonly deviceId: string;
  readonly entities: ReadonlySet<string>;
}

function invalid(): never {
  throw new HttpError(400, "invalid_request", "Select a discovered target and up to eight local observation tasks.");
}
function missing(): never {
  throw new HttpError(404, "missing_evidence", "The selected local diagnostic evidence is unavailable.");
}
function entityOf(value: JsonValue): unknown {
  return value && typeof value === "object" && "entityId" in value ? value.entityId : undefined;
}

export function diagnoseLocalDevice(broker: DeviceCapabilityBroker, scope: string, definition: DevicePlaybookDefinitionV1,
  input: unknown, enrollment?: EntityEnrollment) {
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid();
  const body = input as Record<string, unknown>;
  const { deviceId, connectionRevision, taskIds, entityId } = body;
  if (Object.keys(body).some(key => !["deviceId", "connectionRevision", "taskIds", ...(enrollment ? ["entityId"] : [])].includes(key))
    || typeof deviceId !== "string" || !deviceId || deviceId.length > 128
    || typeof connectionRevision !== "string" || !connectionRevision || connectionRevision.length > 128
    || !Array.isArray(taskIds) || taskIds.length > 8 || new Set(taskIds).size !== taskIds.length
    || !taskIds.every(id => typeof id === "string" && id.length > 0 && id.length <= 128)) invalid();
  if (enrollment && (enrollment.deviceId !== deviceId || typeof entityId !== "string" || !enrollment.entities.has(entityId))) missing();
  const { store } = broker;
  store.database.exec("BEGIN");
  try {
    const now = broker.now();
    const profile = store.getDevice(deviceId);
    if (!profile || profile.device.ownerScope !== scope || ["revoked", "retired", "offline"].includes(profile.device.lifecycleStatus)) missing();
    const snapshot = store.getLatestCapabilitySnapshot(deviceId);
    if (!snapshot || snapshot.deviceId !== deviceId || snapshot.connectionRevision !== connectionRevision
      || snapshot.adapterId !== profile.adapterId || store.getConnectionRevision(deviceId) !== connectionRevision
      || Date.parse(snapshot.freshnessUntil) <= Date.parse(now))
      throw new HttpError(409, "stale_snapshot", "Discover the current device capabilities.");
    const observations: DeviceObservationV1[] = [];
    for (const taskId of taskIds) {
      const task = store.getTask(taskId);
      const record = store.getAttempt(taskId);
      if (!task || !record || task.ownerKind !== "daemon" || task.ownerId !== scope || record.attempt.ownerId !== scope
        || task.status !== "succeeded" || task.targetDeviceIds.length !== 1 || task.targetDeviceIds[0] !== deviceId
        || record.attempt.status !== "completed" || record.request.targetDeviceId !== deviceId
        || record.request.taskId !== taskId || record.attempt.taskId !== taskId || record.attempt.receipt?.status !== "completed"
        || record.attempt.receipt.actionId !== record.request.actionId
        || !definition.expectedEvidence.some(e => e.source === record.request.capabilityId)
        || (enrollment && entityOf(record.request.normalizedInput) !== entityId)) missing();
      const { request, requestDigest } = record;
      const grant = request.approval;
      const historical = store.getCapabilitySnapshot(request.capabilitySnapshotId);
      if (!grant || grant.taskId !== taskId || grant.actionId !== request.actionId || grant.targetDeviceId !== deviceId
        || grant.capabilitySnapshotId !== request.capabilitySnapshotId || grant.policyRevision !== broker.policyRevision || grant.normalizedInputDigest !== requestDigest
        || requestDigest !== digestRequest(request) || grant.connectionRevision !== connectionRevision
        || !task.capabilitySnapshotIds.includes(request.capabilitySnapshotId)
        || historical?.deviceId !== deviceId || historical.connectionRevision !== connectionRevision
        || historical.adapterId !== profile.adapterId || historical.adapterVersion !== snapshot.adapterVersion
        || !snapshot.capabilities.some(c => c.id === request.capabilityId && c.sideEffect === "read_only" && c.approvalClass === "allow")
        || !historical.capabilities.some(c => c.id === request.capabilityId && c.sideEffect === "read_only" && c.approvalClass === "allow")) missing();
      for (const observation of store.listObservations(taskId)) {
        if (observation.subjectId !== deviceId || observation.source !== request.capabilityId
          || !record.attempt.receipt.observationIds.includes(observation.id)
          || observation.provenance[0] !== historical.snapshotId || observation.provenance[1] !== request.actionId
          || observation.provenance[2] !== (enrollment ? "read" : "execute")
          || (enrollment && entityOf(observation.value) !== entityId)) continue;
        observations.push(observation);
      }
    }
    const result = evaluateDevicePlaybook({ definition, targetDeviceId: deviceId, targetDeviceKind: profile.device.kind,
      targetProfileId: profile.adapterId, capabilitySnapshot: snapshot, observations, now, modelAvailable: false });
    store.database.exec("COMMIT");
    return result;
  } catch (error) {
    store.database.exec("ROLLBACK");
    throw error;
  }
}
