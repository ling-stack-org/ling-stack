import {
  type DeviceCapabilitySnapshotV1,
  type DeviceObservationV1,
  type DevicePlaybookDefinitionV1,
  type DevicePlaybookEvaluationInputV1,
  type DevicePlaybookEvidenceResultV1,
  type DevicePlaybookReportV1,
  isDeviceCapabilitySnapshotV1,
  isDeviceObservationV1,
  isDevicePlaybookDefinitionV1,
  isDevicePlaybookReportV1,
} from "@ling-stack/contracts";

import { interpretDeviceEvidence } from "./device-playbook-findings.js";

export class DevicePlaybookError extends Error {
  constructor(readonly code: "invalid_playbook" | "unsupported_capability" | "invalid_observation", message: string) {
    super(message);
    this.name = "DevicePlaybookError";
  }
}

export const HOME_ASSISTANT_OFFLINE_PLAYBOOK_V1: DevicePlaybookDefinitionV1 = {
  schemaVersion: "1.0",
  id: "home_assistant.diagnose_offline",
  version: "1.1.0",
  displayName: "Diagnose an unavailable Home Assistant entity",
  description: "Collect current entity observations and distinguish stale state from an unavailable integration.",
  supportedDeviceKinds: ["home_assistant"],
  supportedProfileIds: ["home_assistant", "home-assistant"],
  requiredCapabilities: ["home_assistant.read_state"],
  riskClass: "read_only",
  approvalClass: "allow",
  expectedEvidence: [{ id: "entity-state", source: "home_assistant.read_state", required: true, maxAgeMs: 30_000, minimumQuality: "good" }],
  localFallback: true,
};

export const PC_SOFTWARE_DIAGNOSIS_PLAYBOOK_V1: DevicePlaybookDefinitionV1 = {
  schemaVersion: "1.0",
  id: "pc.diagnose_software_and_network",
  version: "1.1.0",
  displayName: "Diagnose PC software and network state",
  description: "Collect bounded inventory, software, network and service observations without changing the host.",
  supportedDeviceKinds: ["pc"],
  supportedProfileIds: ["pc-target-executor"],
  requiredCapabilities: ["pc.observe.inventory", "pc.observe.network", "pc.observe.software_version"],
  riskClass: "read_only",
  approvalClass: "allow",
  expectedEvidence: [
    { id: "inventory", source: "pc.observe.inventory", required: true, maxAgeMs: 60_000, minimumQuality: "good" },
    { id: "network", source: "pc.observe.network", required: true, maxAgeMs: 30_000, minimumQuality: "good" },
    { id: "software", source: "pc.observe.software_version", required: false, maxAgeMs: 300_000, minimumQuality: "degraded" },
  ],
  localFallback: true,
};

export const DEVICE_PLAYBOOKS_V1 = [HOME_ASSISTANT_OFFLINE_PLAYBOOK_V1, PC_SOFTWARE_DIAGNOSIS_PLAYBOOK_V1] as const;

export function devicePlaybookEvidenceExpiry(source: string, observedAt: string, authorizedUntil: string): string {
  const requirement = DEVICE_PLAYBOOKS_V1.flatMap(book => book.expectedEvidence).find(evidence => evidence.source === source);
  const maxAge = requirement?.maxAgeMs ?? 0;
  const observed = Date.parse(observedAt);
  return new Date(Math.max(observed, Math.min(Date.parse(authorizedUntil), observed + maxAge))).toISOString();
}

export function validateDevicePlaybookDefinition(definition: DevicePlaybookDefinitionV1): void {
  if (!isDevicePlaybookDefinitionV1(definition)) throw new DevicePlaybookError("invalid_playbook", "Device playbook definition is invalid");
  if (definition.riskClass !== "read_only" && definition.approvalClass === "allow") {
    throw new DevicePlaybookError("invalid_playbook", "A side-effecting playbook cannot use allow approval");
  }
}

export function evaluateDevicePlaybook(input: DevicePlaybookEvaluationInputV1): DevicePlaybookReportV1 {
  validateDevicePlaybookDefinition(input.definition);
  const startedAt = input.now;
  if (!Number.isFinite(Date.parse(input.now))) {
    throw new DevicePlaybookError("invalid_observation", "Playbook evaluation time is invalid");
  }
  if (!isDeviceCapabilitySnapshotV1(input.capabilitySnapshot)
    || input.capabilitySnapshot.deviceId !== input.targetDeviceId) {
    throw new DevicePlaybookError("invalid_observation", "Capability snapshot is invalid or targets another device");
  }
  for (const observation of input.observations) {
    if (!isDeviceObservationV1(observation)) {
      throw new DevicePlaybookError("invalid_observation", "Device observation is invalid");
    }
  }
  if (!input.definition.supportedDeviceKinds.includes(input.targetDeviceKind)
    || (input.targetProfileId !== undefined && input.definition.supportedProfileIds.length > 0
      && !input.definition.supportedProfileIds.includes(input.targetProfileId))) {
    return report(input, startedAt, "failed", [], [], [], ["Target profile is not supported by this playbook."], [], "unsupported_capability");
  }
  const available = new Set(input.capabilitySnapshot.capabilities.map(capability => capability.id));
  const missingCapability = input.definition.requiredCapabilities.find(capability => !available.has(capability));
  if (missingCapability) {
    return report(input, startedAt, "failed", [], [], [], [`Required capability is unavailable: ${missingCapability}`], [], "unsupported_capability");
  }
  if (!input.modelAvailable && !input.definition.localFallback) {
    return report(input, startedAt, "unknown", [], [], [], ["Model service is unavailable and this playbook has no local fallback."], [], "service_unavailable");
  }
  const owned = input.observations.filter(observation => observation.subjectId === input.targetDeviceId);
  const known = DEVICE_PLAYBOOKS_V1.some(book => book.id === input.definition.id && book.version === input.definition.version);
  const interpreted = input.definition.expectedEvidence.map(requirement => {
    const evidence = evaluateEvidence(requirement, owned, input.now);
    return known ? interpretDeviceEvidence(evidence, owned) : { evidence };
  });
  const evidence = interpreted.map(item => item.evidence);
  const findings = interpreted.flatMap(item => "finding" in item && item.finding ? [item.finding] : []);
  const missingRequired = evidence.filter((item, index) => input.definition.expectedEvidence[index]?.required && item.status !== "accepted");
  const stale = evidence.some(item => item.status === "stale" || item.status === "insufficient_quality");
  const status = missingRequired.length > 0 || stale || findings.some(item => item.incomplete) ? "partial" : "succeeded";
  const facts = known ? findings.map(item => item.fact) : evidence.filter(item => item.status === "accepted").map(item => `Evidence accepted: ${item.requirementId}`);
  const hypotheses = known ? findings.flatMap(item => item.hypothesis ? [item.hypothesis] : []) : status === "succeeded" ? ["The supplied observations are sufficient for the playbook's read-only diagnosis."] : ["The diagnosis is limited by missing, stale, or low-quality observations."];
  const actions = ["No device mutation was dispatched; this playbook is read-only."];
  const verification = status === "succeeded" ? ["Required observations passed freshness and quality checks."] : [];
  const uncertainty = evidence.filter(item => item.status !== "accepted").map(item => `${item.requirementId}: ${item.reason ?? item.status}`);
  uncertainty.push(...findings.flatMap(item => item.uncertainty ? [item.uncertainty] : []));
  return report(input, startedAt, status, facts, hypotheses, actions, uncertainty, verification, undefined, evidence);
}

function evaluateEvidence(
  requirement: DevicePlaybookDefinitionV1["expectedEvidence"][number],
  observations: readonly DeviceObservationV1[],
  now: string,
): DevicePlaybookEvidenceResultV1 {
  const matching = observations.filter(observation => observation.source === requirement.source);
  if (matching.length === 0) return { requirementId: requirement.id, observationIds: [], status: "missing", reason: "No observation from the required source was supplied." };
  const withinWindow = matching.filter(observation => Date.parse(observation.freshnessUntil) > Date.parse(now)
    && Date.parse(observation.observedAt) <= Date.parse(now)
    && Date.parse(observation.observedAt) <= Date.parse(observation.receivedAt)
    && Date.parse(observation.receivedAt) <= Date.parse(now)
    && Date.parse(now) - Date.parse(observation.observedAt) <= requirement.maxAgeMs);
  const fresh = withinWindow.filter(observation => observation.provenance.length > 0);
  if (fresh.length === 0) {
    if (withinWindow.length > 0) {
      return {
        requirementId: requirement.id,
        observationIds: withinWindow.map(observation => observation.id),
        status: "insufficient_quality",
        reason: "Fresh observations do not carry provenance.",
      };
    }
    return { requirementId: requirement.id, observationIds: matching.map(observation => observation.id), status: "stale", reason: "All matching observations are outside the freshness window." };
  }
  const qualityRank = { good: 3, degraded: 2, stale: 1, unknown: 0 } as const;
  const acceptable = fresh.filter(observation => qualityRank[observation.quality] >= qualityRank[requirement.minimumQuality]);
  if (acceptable.length === 0) return { requirementId: requirement.id, observationIds: fresh.map(observation => observation.id), status: "insufficient_quality", reason: "Fresh observations do not meet the required quality." };
  return { requirementId: requirement.id, observationIds: acceptable.map(observation => observation.id), status: "accepted" };
}

function report(
  input: DevicePlaybookEvaluationInputV1,
  startedAt: string,
  status: DevicePlaybookReportV1["status"],
  facts: readonly string[],
  hypotheses: readonly string[],
  actions: readonly string[],
  uncertainty: readonly string[],
  verification: readonly string[],
  errorCode?: DevicePlaybookReportV1["errorCode"],
  evidence: readonly DevicePlaybookEvidenceResultV1[] = [],
): DevicePlaybookReportV1 {
  const report: DevicePlaybookReportV1 = {
    schemaVersion: "1.0",
    playbookId: input.definition.id,
    playbookVersion: input.definition.version,
    targetDeviceId: input.targetDeviceId,
    source: input.modelAvailable ? "model" : "local",
    status,
    startedAt,
    finishedAt: input.now,
    facts,
    hypotheses,
    actions,
    verification,
    uncertainty,
    evidence,
    ...(errorCode ? { errorCode } : {}),
    ...(uncertainty.length > 0 ? { redactedDetails: uncertainty.join("; ").slice(0, 4_096) } : {}),
  };
  if (!isDevicePlaybookReportV1(report)) throw new DevicePlaybookError("invalid_playbook", "Playbook evaluator produced an invalid report");
  return report;
}
