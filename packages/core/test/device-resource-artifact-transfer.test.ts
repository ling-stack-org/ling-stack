import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceResourceArtifactTransferError,
  DeviceResourceArtifactTransferManager,
  SqliteDeviceResourceArtifactTransferStore,
  deviceResourceArtifactDigestV1,
} from "../dist/index.js";

const bytes = new TextEncoder().encode("signed resource artifact");
const digest = deviceResourceArtifactDigestV1(bytes);

test("artifact transfer resumes chunks, verifies digest, and reopens SQLite state", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-resource-artifact-transfer-"));
  const path = join(directory, "artifact-transfers.sqlite");
  try {
    const firstStore = new SqliteDeviceResourceArtifactTransferStore({ databasePath: path });
    const first = new DeviceResourceArtifactTransferManager({ store: firstStore, now: () => "2026-11-30T12:00:00.000Z" });
    first.begin({ transferId: "transfer-1", deliveryId: "delivery-1", artifactDigest: digest, totalBytes: bytes.byteLength });
    first.append("transfer-1", 0, bytes.slice(0, 6));
    firstStore.database.close();

    const reopenedStore = new SqliteDeviceResourceArtifactTransferStore({ databasePath: path });
    const reopened = new DeviceResourceArtifactTransferManager({ store: reopenedStore, now: () => "2026-11-30T12:00:01.000Z" });
    assert.equal(reopened.read("transfer-1")?.receivedBytes, 6);
    reopened.append("transfer-1", 6, bytes.slice(6));
    assert.equal(reopened.complete("transfer-1").state, "complete");
    assert.deepEqual(reopened.readCompleteBytes("transfer-1"), bytes);
    reopenedStore.database.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("artifact transfer rejects offset drift and records digest failure", () => {
  const manager = new DeviceResourceArtifactTransferManager({ now: () => "2026-11-30T12:00:00.000Z" });
  manager.begin({ transferId: "transfer-2", deliveryId: "delivery-2", artifactDigest: digest, totalBytes: bytes.byteLength });
  assert.throws(() => manager.append("transfer-2", 1, bytes.slice(0, 1)), (error: unknown) =>
    error instanceof DeviceResourceArtifactTransferError && error.code === "invalid_chunk");
  manager.append("transfer-2", 0, new TextEncoder().encode("wrong"));
  const failed = manager.complete("transfer-2");
  assert.equal(failed.state, "failed");
  assert.equal(failed.failure?.code, "size_mismatch");
});
