import assert from "node:assert/strict";
import test from "node:test";

import {
  isPcInstallerPlanInputV1,
  isPcInstallerRecordV1,
} from "../dist/index.js";

const input = {
  ownerScope: "owner:installer",
  deviceId: "pc:stable-1",
  operation: "install" as const,
  package: { packageId: "com.example.tool", version: "1.2.3", contentSha256: "a".repeat(64) },
  binding: { stableHostId: "host:1", connectionRevision: "conn:1", scopeId: "scope:tools" },
  scope: { scopeId: "scope:tools", root: "/Applications/LingTools", privilege: "user" as const },
};

test("PC installer plan and record enforce package, host, scope and action digest fields", () => {
  assert.equal(isPcInstallerPlanInputV1(input), true);
  const record = {
    schemaVersion: "1.0" as const,
    installerId: "installer-1",
    ...input,
    actionDigest: "b".repeat(64),
    state: "planned" as const,
    attempt: 1,
    createdAt: "2026-12-28T10:00:00.000Z",
    updatedAt: "2026-12-28T10:00:00.000Z",
    evidenceRefs: [],
  };
  assert.equal(isPcInstallerRecordV1(record), true);
  assert.equal(isPcInstallerPlanInputV1({ ...input, binding: { ...input.binding, scopeId: "other" } }), false);
  assert.equal(isPcInstallerPlanInputV1({ ...input, package: { ...input.package, contentSha256: "not-a-digest" } }), false);
});
