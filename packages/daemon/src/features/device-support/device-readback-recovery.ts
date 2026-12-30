import {
  DeviceBrokerError,
  digestRequest,
  type DeviceCapabilityBroker,
  type DeviceRecoveryExecutorRegistryV1,
  type DeviceRecoveryRuntime,
} from "@ling-stack/core";
import type { DeviceObservationV1 } from "@ling-stack/contracts";

/** Only adapters with an explicit readback operation can serve this route. */
export function createReadbackRecoveryRegistry(
  broker: DeviceCapabilityBroker,
  runtime: DeviceRecoveryRuntime,
): DeviceRecoveryExecutorRegistryV1 {
  const { store } = broker;
  return {
    get(recoveryId, binding) {
      const { request } = runtime.get(recoveryId);
      if (request.plan.strategy !== "reconnect_and_verify"
        && !(request.plan.strategy === "rollback_and_verify" && request.plan.targetTimer !== undefined)) return undefined;
      const original = store.getAttempt(request.originalAttemptId);
      const profile = store.getDevice(request.targetDeviceId);
      const snapshot = store.getCapabilitySnapshot(request.capabilitySnapshotId);
      const adapter = profile && broker.adapters.get(profile.adapterId);
      const read = snapshot?.capabilities.find(item => item.id === request.plan.verificationCapabilityId);
      const write = snapshot?.capabilities.find(item => item.id === original?.request.capabilityId);
      if (!original || !profile || !adapter?.readbackAfterReconnect || adapter.manifest.adapterVersion !== profile.adapterVersion
        || read?.sideEffect !== "read_only" || write?.verificationCapabilityId !== read.id) return undefined;
      const readback = adapter.readbackAfterReconnect.bind(adapter);
      return {
        binding,
        async execute({ attemptNumber, signal }) {
          const leaseId = `${recoveryId}:${attemptNumber}`;
          const started = broker.now();
          if (!store.acquireTargetLease(request.targetDeviceId, leaseId, request.ownerId, started, broker.leaseMs)) {
            return { status: "unknown", errorCode: "target_busy" };
          }
          const checkAccess = () => {
            signal.throwIfAborted();
            runtime.assertApprovedSource(request);
            const now = broker.now();
            if (Date.parse(now) >= Date.parse(request.plan.deadlineAt)
              || broker.adapters.get(profile.adapterId) !== adapter
              || !store.holdsTargetLease(request.targetDeviceId, leaseId, now)) {
              throw new DeviceBrokerError("target_changed", "recovery lost its approved route or lease");
            }
          };
          try {
            checkAccess();
            const timer = request.plan.targetTimer
              ? store.getTargetRecoveryTimerForAction(request.taskId, original.attempt.actionId)
              : undefined;
            if (request.plan.targetTimer && (!timer
              || timer.targetDeviceId !== request.targetDeviceId
              || timer.actionId !== original.attempt.actionId
              || timer.requestDigest !== digestRequest(original.request)
              || timer.connectionRevision !== request.connectionRevision
              || timer.timerCapabilityId !== request.plan.targetTimer.timerCapabilityId
              || timer.rollbackCapabilityId !== request.plan.targetTimer.rollbackCapabilityId
              || timer.deadlineAt !== (request.plan.targetTimer.deadlineAt ?? request.plan.deadlineAt)
              || timer.baselineObservationDigest !== request.plan.targetTimer.baselineObservationDigest)) {
              return { status: "unknown", errorCode: "timer_binding_mismatch" };
            }
            let baseline: readonly DeviceObservationV1[] | undefined;
            if (timer?.status === "armed" && Date.parse(broker.now()) >= Date.parse(timer.deadlineAt)) {
              if (!adapter.readTargetRecoveryTimer) return { status: "unknown", errorCode: "timer_state_unavailable" };
              const state = await adapter.readTargetRecoveryTimer({ profile, lease: timer, signal });
              if (!state || Object.keys(state).some(key => !["status", "evidenceRefs"].includes(key))
                || !["armed", "fired"].includes(state.status)
                || !Array.isArray(state.evidenceRefs) || state.evidenceRefs.length === 0
                || new Set(state.evidenceRefs).size !== state.evidenceRefs.length
                || state.evidenceRefs.some(ref => typeof ref !== "string" || ref.length === 0 || ref.length > 512 || ref.trim() !== ref)) {
                return { status: "unknown", errorCode: "invalid_timer_state" };
              }
              if (state.status === "fired" && Date.parse(broker.now()) < Date.parse(timer.deadlineAt)) {
                return { status: "unknown", errorCode: "timer_fired_early" };
              }
              if (state.status === "armed") return { status: "unknown", errorCode: "timer_not_fired" };
              store.markTargetRecoveryTimerFired(timer.timerId, state.evidenceRefs, broker.now());
            }
            const firedTimer = timer?.status === "fired"
              ? timer
              : store.getTargetRecoveryTimerForAction(request.taskId, original.attempt.actionId);
            if (firedTimer?.status === "fired") {
              const candidates = request.plan.baselineObservationIds.map(id => store.listObservations(request.taskId).find(item => item.id === id));
              if (candidates.some(item => item === undefined)) return { status: "unknown", errorCode: "baseline_missing" };
              baseline = candidates.filter((item): item is DeviceObservationV1 => item !== undefined);
            }
            const { observation, matches } = await readback({ profile, request: original.request, signal, beforeSend: checkAccess, baseline });
            checkAccess();
            if (observation.subjectId !== request.targetDeviceId || observation.source !== read.id
              || observation.quality !== "good" || typeof matches !== "boolean"
              || Date.parse(observation.observedAt) < Date.parse(started)
              || Date.parse(observation.observedAt) > Date.parse(broker.now())) {
              return { status: "unknown", errorCode: "invalid_readback" };
            }
            store.appendObservation(request.taskId, observation, broker.now());
            const currentTimer = timer ? store.getTargetRecoveryTimer(timer.timerId) : undefined;
            if (currentTimer?.status === "fired") {
              const baselineMatch = baseline?.some(item => item?.source === observation.source
                && item.subjectId === observation.subjectId
                && canonicalJson(item.value) === canonicalJson(observation.value)) ?? false;
              if (!baselineMatch) return { status: "unknown", evidenceRefs: [observation.id], errorCode: "target_baseline_mismatch" };
              const evidenceRefs = [...currentTimer.evidenceRefs, observation.id];
              store.reconcileTargetRecoveryTimer(currentTimer.timerId, evidenceRefs, broker.now());
              return { status: "verified", evidenceRefs };
            }
            return { status: matches ? "verified" : "failed", evidenceRefs: [observation.id] };
          } finally {
            store.releaseTargetLease(request.targetDeviceId, leaseId);
          }
        },
      };
    },
  };
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}
