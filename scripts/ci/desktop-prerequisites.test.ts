import assert from "node:assert/strict";
import test from "node:test";
import { matchesReviewedRestrictedRuntime } from "../release/desktop-prerequisites.mjs";

const runtime = { platform: "darwin", architecture: "arm64", electron: "45.3.1", node: "24.22.2", uv: "1.52.1" };
const primary = {
  release: "25.6.0",
  backendHelperVersion: "ling-seatbelt-v1:25.6.0:" + "1".repeat(64),
  backendSha256: "2".repeat(64),
  codesignSha256: "3".repeat(64),
  templateSha256: "4".repeat(64),
  taskgatedBinding: "reviewed_xml_v1",
};
const additional = { ...primary, release: "27.0.0", backendHelperVersion: "ling-seatbelt-v1:27.0.0:" + "5".repeat(64),
  backendSha256: "6".repeat(64), codesignSha256: "7".repeat(64) };
const review = { runtime, os: primary, additionalOs: [additional] };

test("macOS prerequisites accept a complete primary or additional OS tuple with the reviewed Electron runtime", () => {
  for (const os of [primary, additional]) {
    assert.equal(matchesReviewedRestrictedRuntime({ runtime: { ...runtime }, os: { ...os } }, review), true);
  }
  assert.equal(matchesReviewedRestrictedRuntime({ runtime, os: primary }, { runtime, os: primary }), true);
});

test("macOS prerequisites reject an unreviewed OS, mixed fingerprints, missing observation and runtime drift", () => {
  const mismatches = [
    undefined,
    { runtime, os: { ...additional, release: "27.2.0" } },
    { runtime, os: { ...additional, codesignSha256: primary.codesignSha256 } },
    { runtime: { ...runtime, electron: "45.3.2" }, os: additional },
  ];
  for (const observation of mismatches) {
    assert.equal(matchesReviewedRestrictedRuntime(observation, review), false);
  }
});
