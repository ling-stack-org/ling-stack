import type { DeviceObservationV1, DevicePlaybookEvidenceResultV1, JsonValue } from "@ling-stack/contracts";

interface Finding {
  readonly fact: string;
  readonly hypothesis?: string;
  readonly uncertainty?: string;
  readonly incomplete?: boolean;
}

function record(value: JsonValue): value is { readonly [key: string]: JsonValue } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Interprets only fields with a defined meaning in the enrolled diagnostic adapters. */
function finding(source: string, value: JsonValue): Finding | undefined {
  if (!record(value)) return undefined;
  if (source === "home_assistant.read_state") {
    if (typeof value.state !== "string" || !value.state.trim() || value.state.length > 255) return undefined;
    if (value.state === "unavailable") return {
      fact: "Home Assistant reports the selected entity as unavailable.",
      hypothesis: "The entity or its integration may be offline.",
      uncertainty: "The state alone cannot identify the failure in the device, integration, or connection.",
    };
    if (value.state === "unknown") return {
      fact: "Home Assistant reports an unknown state for the selected entity.", incomplete: true,
      uncertainty: "Entity availability requires another independent observation.",
    };
    return { fact: "Home Assistant returned a known state for the selected entity.",
      uncertainty: "This state describes the integration's view of the entity." };
  }
  if (source === "pc.observe.inventory") {
    if (!["macos", "windows", "linux"].some(platform => value.platform === platform)) return undefined;
    return { fact: "The PC inventory identifies a supported operating system." };
  }
  if (source === "pc.observe.software_version") {
    if (typeof value.version !== "string" || value.version.length > 96 || !/^[0-9]+(?:\.[0-9]+)*(?:[-+][A-Za-z0-9.-]+){0,2}$/u.test(value.version)) return undefined;
    return { fact: "The selected software reported a version." };
  }
  if (source !== "pc.observe.network" || !Array.isArray(value.interfaces)
    || value.interfaces.length > 256 || !value.interfaces.every(item => record(item) && typeof item.loopback === "boolean"
      && Array.isArray(item.families) && item.families.every(family => family === "IPv4" || family === "IPv6"))) return undefined;
  const addressed = value.interfaces.some(item => item.loopback === false && item.families.length > 0);
  return addressed ? {
    fact: "A non-loopback interface has an IP address.",
    uncertainty: "Gateway reachability, DNS resolution and Internet access require separate measurements.",
  } : {
    fact: "No non-loopback interface with an IP address was reported.",
    hypothesis: "The host may have no usable non-loopback IP connection.",
    uncertainty: "The interface inventory cannot distinguish a disabled link from an address configuration problem.",
  };
}

export function interpretDeviceEvidence(evidence: DevicePlaybookEvidenceResultV1, observations: readonly DeviceObservationV1[]) {
  if (evidence.status !== "accepted") return { evidence };
  const candidates = observations.filter(o => evidence.observationIds.includes(o.id));
  const latest = Math.max(...candidates.map(o => Date.parse(o.observedAt)));
  const current = candidates.filter(o => Date.parse(o.observedAt) === latest);
  const findings = current.map(o => finding(o.source, o.value));
  const first = findings[0];
  if (!first || !findings.every(f => f?.fact === first.fact)) {
    return { evidence: { ...evidence, observationIds: current.map(o => o.id), status: "insufficient_quality" as const,
      reason: first && findings.every(Boolean) ? "Contemporaneous readings have conflicting diagnostic values." : "A required typed diagnostic value is unavailable." } };
  }
  return { evidence: { ...evidence, observationIds: current.map(o => o.id) }, finding: first };
}
