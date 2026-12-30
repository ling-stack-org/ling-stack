import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceContextManager,
  SqliteDeviceContextStore,
} from "../dist/index.js";

const snapshot = {
  snapshotId: "snapshot-1",
  deviceId: "device-1",
  adapterId: "adapter.test",
  adapterVersion: "1.0.0",
  contractMajor: 1 as const,
  connectionRevision: "connection-1",
  capabilities: [],
  observedAt: "2026-11-29T12:00:00.000Z",
  freshnessUntil: "2026-11-29T12:05:00.000Z",
} as const;

test("sqlite context store reopens a bounded pack and accepted graph proposal", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-context-"));
  const databasePath = join(directory, "context.sqlite");
  try {
    const firstStore = new SqliteDeviceContextStore({ databasePath });
    const first = new DeviceContextManager({ store: firstStore });
    const pack = first.build({
      id: "context-1",
      revision: "revision-1",
      goal: "Inspect device state",
      provider: "local_playbook",
      targetDeviceIds: ["device-1"],
      ownerBindings: [{ ownerKind: "mobile", ownerId: "phone-1", targetDeviceIds: ["device-1"] }],
      capabilitySnapshots: [snapshot],
      observations: [{
        id: "observation-1",
        subjectId: "device-1",
        value: { connected: true },
        source: "device",
        observedAt: "2026-11-29T12:00:00.000Z",
        receivedAt: "2026-11-29T12:00:00.000Z",
        freshnessUntil: "2026-11-29T12:05:00.000Z",
        quality: "good" as const,
        provenance: ["device-readback"],
        redactionClass: "public" as const,
      }],
      budget: { maxTokens: 2_000, maxBytes: 20_000 },
      builtAt: "2026-11-29T12:00:00.000Z",
      sourceDigest: "source-1",
    });
    first.acceptProposal({
      schemaVersion: "1.0",
      proposalId: "proposal-1",
      contextPackId: pack.id,
      provider: pack.provider,
      goal: pack.goal,
      nodes: [{ id: "observe", kind: "observation", ownerKind: "mobile", ownerId: "phone-1", targetDeviceId: "device-1", dependencyNodeIds: [] }],
      edges: [],
      planningInputDigest: "source-1",
      generatedAt: "2026-11-29T12:00:01.000Z",
      observationIds: ["observation-1"],
    }, pack);
    firstStore.close();

    const secondStore = new SqliteDeviceContextStore({ databasePath });
    assert.equal(secondStore.readPack("context-1")?.budget.usedBytes, pack.budget.usedBytes);
    assert.equal(secondStore.readProposal("proposal-1")?.contextPackId, "context-1");
    secondStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
