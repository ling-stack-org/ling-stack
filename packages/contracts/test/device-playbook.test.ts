import assert from "node:assert/strict";
import test from "node:test";

import { isDevicePlaybookDefinitionV1, isDevicePlaybookReportV1 } from "../dist/index.js";

test("device playbook contracts reject unknown fields and accept bounded metadata", () => {
  const definition = {
    schemaVersion: "1.0",
    id: "pc.diagnose",
    version: "1.0.0",
    displayName: "PC diagnosis",
    description: "Read-only diagnosis",
    supportedDeviceKinds: ["pc"],
    supportedProfileIds: ["pc-target-executor"],
    requiredCapabilities: ["pc.observe.network"],
    riskClass: "read_only",
    approvalClass: "allow",
    expectedEvidence: [{ id: "network", source: "pc.observe.network", required: true, maxAgeMs: 30_000, minimumQuality: "good" }],
    localFallback: true,
  } as const;
  assert.equal(isDevicePlaybookDefinitionV1(definition), true);
  assert.equal(isDevicePlaybookDefinitionV1({ ...definition, extra: true }), false);
  assert.equal(isDevicePlaybookDefinitionV1({ ...definition, riskClass: "mutating", approvalClass: "allow" }), true);
  assert.equal(isDevicePlaybookReportV1({
    schemaVersion: "1.0", playbookId: "pc.diagnose", playbookVersion: "1.0.0", targetDeviceId: "pc-1",
    source: "local", status: "succeeded", startedAt: "2026-11-28T12:00:00.000Z", finishedAt: "2026-11-28T12:00:00.000Z",
    facts: [], hypotheses: [], actions: [], verification: [], uncertainty: [], evidence: [],
  }), true);
});
