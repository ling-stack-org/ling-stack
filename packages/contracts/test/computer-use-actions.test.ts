import assert from "node:assert/strict";
import test from "node:test";
import {
  COMPUTER_LIMITS, parseComputerActionRequest, parseComputerActionReceipt,
  parseComputerObservationSnapshot, parseComputerUsePreviewEvent,
} from "../dist/index.js";
import type { ComputerActionReceipt, ComputerUseCapabilitiesResponse, ComputerUseCommandResponse } from "../dist/index.js";

const target = { windowId: "window-a" };
const snapshot = { snapshotId: "s1", revision: 3, target, tree: "[2] Button", elementCount: 1,
  elementIndexes: [2], focusedElementIndex: 2, screenshot: { descriptorId: "opaque", revision: 1, cursorAvailable: false } };
const request = { actionId: "a1", snapshotId: "s1", snapshotRevision: 3, target, operation: { kind: "click", elementIndex: 2 } };
const evidence = { schemaVersion: 1, actionId: "a1", auditId: "audit1", accepted: true, verification: "unverified",
  treeDiff: { added: [2], removed: [1], changed: [], truncated: false } } satisfies ComputerActionReceipt;

test("action contracts round-trip only bounded, known data", () => {
  const receipt = { ...evidence, snapshot };
  assert.deepEqual(parseComputerActionReceipt(JSON.parse(JSON.stringify(receipt))), receipt);
  assert.deepEqual(parseComputerActionRequest(request), request);
  assert.deepEqual(parseComputerObservationSnapshot({ ...snapshot, accessToken: "private",
    target: { ...target, nativeWindowId: "33", pid: 41 }, screenshot: { ...snapshot.screenshot, data: "raw" } }), snapshot);
  for (const change of [{ snapshotId: " " }, { revision: 0 }, { tree: "s".repeat(COMPUTER_LIMITS.tree + 1) },
    { elementIndexes: [-1] }, { disabledElementIndexes: [4] }, { elementIndexes: [2,2], elementCount: 2 },
    { target: { ...target, windowIndex: 1 } }, { screenshot: { data: "raw" } }]) {
    assert.equal(parseComputerObservationSnapshot({ ...snapshot, ...change }), undefined);
  }
});

test("operation shape excludes ambiguous targets, incomplete drags, and invalid input", () => {
  for (const operation of [{ kind: "click", elementIndex: -1 }, { ...request.operation, point: { x: 3, y: 2 } },
    { kind: "drag", point: { x: 0, y: 0 } }, { kind: "type_text", text: "x".repeat(COMPUTER_LIMITS.text + 1) },
    { kind: "hotkey", keys: ["a","b"] }, { kind: "press_key", keys: ["\n"] }, { kind: "set_value", text: "x" }]) {
    assert.equal(parseComputerActionRequest({ ...request, operation }), undefined);
  }
  for (const change of [{ actionId: "" }, { snapshotRevision: -1 }, { snapshotId: "x".repeat(129) }]) {
    assert.equal(parseComputerActionRequest({ ...request, ...change }), undefined);
  }
});

test("terminal event keeps receipt identity without snapshot, input or diagnostic details", () => {
  const stamp = new Date().toISOString();
  const event = { seq: 1, kind: "upsert", sessionId: "session", occurredAt: stamp,
    projection: { sessionId: "session", conversationId: "conversation", status: "failed",
      startedAt: stamp, updatedAt: stamp, target: { kind: "window", displayName: "App" },
      lastAction: { ...evidence, snapshot, raw: "secret", value: "secret" } } };
  assert.deepEqual(parseComputerUsePreviewEvent(event)?.projection?.lastAction, evidence);
  const failed = { ...evidence, accepted: false, verification: "rejected", error: { code: "approval_revoked" } };
  assert.deepEqual(parseComputerActionReceipt({ ...failed, error: { ...failed.error, message: "private" } }), failed);
  for (const invalid of [{ ...failed, accepted: true }, { ...failed, snapshot }, { ...failed, error: { code: "secret" } },
    { ...evidence, schemaVersion: 2 }, { ...evidence, treeDiff: { ...evidence.treeDiff, added: [1] } }]) {
    assert.equal(parseComputerActionReceipt(invalid), undefined);
  }
});

test("Computer Use CLI capability and command responses round-trip with bounded receipts", () => {
  const capabilities = {
    cwd: "/tmp/work",
    provider: "ready",
    capabilities: [{ command: "get-app-state", available: true }],
    maxElements: 64,
  } satisfies ComputerUseCapabilitiesResponse;
  const command = {
    cwd: "/tmp/work",
    command: "click",
    receipt: evidence,
  } satisfies ComputerUseCommandResponse;
  assert.deepEqual(JSON.parse(JSON.stringify(capabilities)), capabilities);
  assert.deepEqual(JSON.parse(JSON.stringify(command)), command);
});
