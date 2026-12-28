import { CUA_DRIVER_PROVIDER_VERSION } from "@ling-stack/contracts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { DEFAULT_WORKSPACE_ID, type RunStore } from "@ling-stack/core";
import { parseComputerUsePreviewEventsResponse, parseComputerActionReceipt } from "@ling-stack/contracts";
import { createDaemonServer } from "../dist/index.js";

test("bundled daemon run publishes one approved click receipt to SQLite, replay and terminal snapshot", {
  skip: process.platform !== "darwin" && process.platform !== "win32", timeout: 30_000,
}, async t => {
  const cwd = await mkdtemp(join(tmpdir(), "ling-computer-action-"));
  const platforms = { darwin: process.platform === "darwin", win32: process.platform === "win32" };
  let store!: RunStore;
  let clicks = 0;
  let auditId: string | undefined;
  const bridge = "test-bridge";
  const token = "test-preview";
  const names = ["get_window_state", "click"];
  const target = { pid: 42, window_id: 15 };
  const status = (serverId: string, checkedAt: string) => ({ statusSnapshot: { serverId, checkedAt,
    status: "ready" as const, authStatus: { kind: "configured" as const, refs: [], missingRefs: [] },
    missingSecretRefs: [], toolCount: 2, expiresAt: new Date(Date.now() + 60_000).toISOString() } });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd,
    cuaDriver: { bundledEmbedded: platforms, packagedProvider: platforms } }, {
    desktopBridgeToken: bridge, computerUseRouteToken: token, onStoreInitialized(_, value) { store = value; },
    cuaDriverLeaseClientFactory: { async connect() {
      return { async initialize() {}, async close() {},
        async check(s, at) { return status(s.id, at); },
        async checkHealth(s, at) { return status(s.id, at); },
        async listTools(s, at) {
          return { ...status(s.id, at), tools: names.map(rawName => ({ rawName, displayName: rawName,
            callableNamespace: s.id, callableName: rawName, inputSchema: { type: "object", properties: {} },
            sideEffectLevel: "external" as const, defaultApproval: "ask" as const, enabled: true })) };
        },
        async callTool(_, name, args) {
          if (name === "get_window_state") return { content: [], details: { structuredContent: { ...target,
            elements: [{ element_index: 13, element_token: "opaque-provider-token", role: "AXButton" }] } } };
          assert.equal(name, "click");
          assert.deepEqual(args, { ...target, element_token: "opaque-provider-token" });
          clicks++;
          return { content: [{ type: "text", text: "private-result" }] };
        },
      };
    } },
    runner: { async runTask(options) {
      const invoke = async (name: string, input: unknown) => {
        const tool = options.mcpTools?.find(item => item.rawName === name);
        assert.ok(tool && options.onApprovalRequired && options.onMcpToolCall);
        if (name === "click") assert.match(JSON.stringify(tool.inputSchema), /snapshotRevision/);
        const request = { toolCallId: "call_" + name, task: options.task, cwd, input, defaultApproval: tool.defaultApproval };
        const decision = await options.onApprovalRequired({ ...request, toolName: tool.registeredName });
        assert.ok(decision.approved);
        return options.onMcpToolCall({ ...request, registeredName: tool.registeredName, rawName: name, serverId: tool.serverId });
      };
      const state = await invoke("get_window_state", target);
      const snapshot = (state.details as { snapshot: import("@ling-stack/contracts").ComputerObservationSnapshot }).snapshot;
      const click = await invoke("click", { ...target, snapshotId: snapshot.snapshotId,
        snapshotRevision: snapshot.revision, element_index: snapshot.elementIndexes[0] });
      const receipt = parseComputerActionReceipt((click.details as { receipt: unknown }).receipt);
      assert.equal(receipt?.verification, "unverified");
      auditId = receipt.auditId;
      return { taskId: options.task.id, events: [], messages: [{ role: "assistant", content: "done" }] };
    } },
  });
  t.after(async () => { await daemon.stop(); await rm(cwd, { recursive: true, force: true }); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = "http://127.0.0.1:" + address.port;
  const query = "?cwd=" + encodeURIComponent(cwd);
  async function json(path: string, method = "GET", body?: unknown) {
    const response = await fetch(base + path + query, { method, headers: {
      "Content-Type": "application/json", "X-Ling-Desktop-Bridge-Token": bridge, "X-Ling-Computer-Use-Token": token,
    }, body: JSON.stringify(body) });
    if (!response.ok) assert.fail(path + " " + await response.text());
    return response.json();
  }
  await json("/plugins/official%3Acua-driver/enable", "POST", {});
  const handshake = await json("/computer-use/desktop-bridge/handshake");
  await json("/desktop/capabilities/cua-driver/lease", "PUT", {
    schemaVersion: 1, providerId: "cua-driver", desktopInstanceId: "desktop", generation: 1,
    desktopInstanceEpoch: handshake.desktopInstanceEpoch, bridgeConnectionId: handshake.bridgeConnectionId,
    daemonAuthorityEpoch: handshake.daemonAuthorityEpoch, workspaceCwd: cwd, endpoint: "http://127.0.0.1:43123/mcp",
    providerVersion: CUA_DRIVER_PROVIDER_VERSION, distributionRevision: "ling.1", integrationMode: "embedded-stdio",
    expiresAt: new Date(Date.now() + 60_000).toISOString(), lockDigest: "a".repeat(64), providerSealDigest: "b".repeat(64),
    platform: process.platform, architecture: process.arch === "x64" ? "x86_64" : "arm64",
    ...(platforms.win32 ? { providerCatalogDigest: "c".repeat(64), integrityCoverage: "standard" } : {}),
  });
  for (let i = 0; i < 200 && !store.getMcpServer("mcp_cua_driver")?.enabled; i++) await delay(20);
  await json("/teammates/teammate_builtin_engineer/mcp", "PUT", { bindings: [{ serverId: "mcp_cua_driver",
    mode: "selected", selectedToolNames: names, enabled: true }] });
  const response = await fetch(base + "/runs", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd, teammateId: "teammate_builtin_engineer",
      task: { id: "action-test", title: "Computer action", prompt: "Use the test window." },
      provider: { provider: "static-chat", model: "static-model" }, tools: ["read"] }) });
  if (!response.ok) assert.fail(await response.text());
  let done = false;
  const stream = response.text().finally(() => { done = true; });
  for (let i = 0; i < 400 && !done; i++) {
    const pending = store.listApprovalRequests({ status: "pending" });
    for (const a of pending) await json("/approvals/" + a.id + "/approve", "POST", { reason: "fixture" });
    await delay(20);
  }
  assert.ok(done);
  const body = await stream;
  assert.ok(auditId, body.slice(-1600));
  assert.equal(clicks, 1);
  const events = parseComputerUsePreviewEventsResponse(await json("/computer-use/events"), cwd);
  assert.ok(events);
  assert.equal(events.events.at(-1)?.projection?.status, "succeeded");
  assert.equal(events.events.at(-1)?.projection?.lastAction?.auditId, auditId);
  const audit = store.listControlPlaneEvents({ workspaceId: DEFAULT_WORKSPACE_ID, entityId: auditId });
  assert.equal(audit.length, 1);
  assert.doesNotMatch(JSON.stringify({ events, audit }), /opaque-provider-token|private-result|window_id|element_token/);
});
