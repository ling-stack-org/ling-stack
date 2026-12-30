import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { DeviceConformanceReportV1, DeviceContextPlanJournalV1, DeviceGraphProposalV1, DeviceTraceEventV1 } from "@ling-stack/contracts";
import { createSqliteRunStore, DEFAULT_WORKSPACE_ID, DeviceCapabilityBroker, DeviceConformanceManager, SqliteDeviceConformanceStore, SqliteDeviceSupportStore } from "@ling-stack/core";
import { startLoopbackPiProvider } from "./support/loopback-pi-provider-fixture.mjs";
import { createDaemonServer } from "../dist/index.js";
import type { ModbusRegisterReadTasks } from "../dist/features/device-support/modbus-register-read-tasks.js";
import type { RegisterReadGraphs } from "../dist/features/device-support/register-read-graphs.js";

test("daemon composes the register graph host when its capability broker is injected", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-register-graph-composition-"));
  const previousHome = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = join(root, "home");
  const support = new SqliteDeviceSupportStore({ databasePath: join(root, "injected-device-support.sqlite") });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root, authToken: "composition-test" }, {
    deviceCapabilityBroker: new DeviceCapabilityBroker({ store: support }),
  });
  t.after(async () => {
    await daemon.stop();
    support.close();
    if (previousHome === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const response = await fetch(`http://127.0.0.1:${address.port}/device-support/register-read-graphs/missing`, {
    headers: { authorization: "Bearer composition-test" },
  });
  assert.equal(response.status, 404);
  assert.equal((await response.json() as { error: string }).error, "missing_graph");
});

test("reviewed register observations dispatch once through the default daemon and survive restart and target withdrawal", async t => {
  const home = await mkdtemp(join(tmpdir(), "ling-register-graph-"));
  const before = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = home;
  const frames: number[][] = [];
  let interruptedRead!: () => void;
  const receivedInterruptedRead = new Promise<void>(resolve => { interruptedRead = resolve; });
  const peripheral = createServer(socket => {
    let request = Buffer.alloc(0);
    socket.on("data", chunk => {
      request = Buffer.concat([request, Buffer.from(chunk)]);
      if (request.length < 12) return;
      frames.push([...request.subarray(6)]);
      if (request.readUInt16BE(8) === 7) {
        interruptedRead();
        return;
      }
      const response = Buffer.from([0, 0, 0, 0, 0, 5, 1, 3, 2, 0x10, 0x7a]);
      response.writeUInt16BE(request.readUInt16BE(0));
      socket.end(response);
    });
  });
  await new Promise<void>(resolve => peripheral.listen(0, "127.0.0.1", resolve));
  const endpoint = peripheral.address();
  assert.ok(endpoint && typeof endpoint === "object");
  const config = { host: "127.0.0.1", port: 0, defaultWorkspaceCwd: home, authToken: "local-graph-test" };
  let result: Pick<DeviceGraphProposalV1, "nodes" | "edges" | "observationIds">;
  const upstream = await startLoopbackPiProvider(() => ({ text: JSON.stringify(result) }));
  const keyName = "LING_GRAPH_FIXTURE_PROVIDER_KEY";
  const originalKey = process.env[keyName];
  process.env[keyName] = "isolated-loopback-only";
  const providerStore = createSqliteRunStore(home);
  const configuredAt = new Date().toISOString();
  const preset = providerStore.createProviderPreset({ kind: "openai-compatible", displayName: "Graph fixture",
    providerId: "graph-fixture", model: "static-tools", api: "openai-completions", baseUrl: upstream.baseUrl,
    apiKeyRef: "env:" + keyName, capabilities: ["chat"], reasoning: false, enabled: true }, configuredAt);
  providerStore.recordProviderCheckResult(preset.id, { ok: true, code: "ready", message: "Local fixture available", checkedAt: configuredAt });
  providerStore.close();
  let daemon = createDaemonServer(config);
  let origin: string;
  async function start() {
    await daemon.start();
    const address = daemon.server.address();
    assert.ok(address && typeof address === "object");
    origin = `http://127.0.0.1:${address.port}/device-support`;
  }
  t.after(async () => {
    await daemon.stop();
    await upstream.close();
    if (originalKey === undefined) delete process.env[keyName];
    else process.env[keyName] = originalKey;
    await new Promise<void>(resolve => peripheral.close(() => resolve()));
    if (before === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = before;
    await rm(home, { recursive: true, force: true });
  });
  const headers = { authorization: "Bearer " + config.authToken, "content-type": "application/json" };
  async function request<T = unknown>(path: string, status: number, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
    const response = await fetch(origin + path, { method, headers, body: JSON.stringify(body) });
    const data = await response.json();
    assert.equal(response.status, status, path + " " + JSON.stringify(data));
    return data as T;
  }

  await start();
  const target = "local-bench";
  const catalog = "/modbus-tcp/targets";
  const graphs = "/register-read-graphs";
  const binding = graphs + "/targets/" + target;
  const revision = { expectedConnectionRevision: "c1" };
  await request(catalog, 201, { targetId: target, profile: {
    schemaVersion: "1.0", host: "127.0.0.1", port: endpoint.port, unitId: 1, profileRevision: "p1", connectionRevision: "c1",
  } });
  const { profile, snapshot } = await request<Awaited<ReturnType<ModbusRegisterReadTasks["inspectTarget"]>>>(binding + "/inspect", 200, revision);
  await request(binding + "/bind", 409, revision);
  const now = new Date().toISOString();
  const principal = DEFAULT_WORKSPACE_ID;
  const deviceId = profile.device.id;
  await request("/lifecycle/enroll?ownerScope=" + principal, 201, {
    schemaVersion: "1.0", deviceId, kind: profile.device.kind, lifecycleState: "active", lifecycleRevision: "1",
    ownership: { ownerScope: principal, revision: "1", changedAt: now, changedBy: "local-fixture" },
    accessGrants: [],
    credential: { credentialId: "fixture-enrollment", fingerprint: "local-fixture", revision: "1", issuedAt: now },
    profile: { profileId: target, revision: profile.profileRevision, adapterId: profile.adapterId, adapterVersion: profile.adapterVersion },
    health: { state: "healthy", quality: "good", observedAt: now, runtimeVersion: "1", adapterVersion: profile.adapterVersion, compatibilityKey: "fixture" },
    enrolledAt: now,
  });
  await request(binding + "/bind", 409, revision);
  const unbound = await request<{ devices: unknown[] }>("/fabric?ownerScope=" + principal, 200);
  assert.deepEqual(unbound.devices, []);
  await request("/lifecycle/" + deviceId + "/access?ownerScope=" + principal, 200,
    { principalId: principal, scope: "read", readOnly: true, revision: "1" });
  const bound = await request<Awaited<ReturnType<RegisterReadGraphs["inspect"]>>>(binding + "/bind", 200, revision);
  assert.ok("semanticChoices" in bound);
  const owner = { ownerId: "daemon", ownerKind: "daemon" as const };
  assert.deepEqual(bound.semanticChoices.map(({ semanticVerb, selection }) => [semanticVerb, selection.capabilityId]), [
    ["inspect.registers", "modbus.read_holding_registers"], ["inspect.input_registers", "modbus.read_input_registers"],
  ]);
  const holding = bound.semanticChoices[0]!;
  assert.deepEqual(holding.selection, { ...owner, connectionId: bound.connectionId, deviceId, capabilityId: "modbus.read_holding_registers" });
  assert.equal(holding.binding.capabilitySnapshotId, snapshot.snapshotId);
  assert.deepEqual(frames, []);
  const pack = { id: "graph-context", revision: "1", sourceDigest: "local-fixture", goal: "Read the bench register", provider: "model" as const,
    targetDeviceIds: [deviceId], ownerBindings: [{ ...owner, targetDeviceIds: [deviceId] }], relationships: [],
    capabilitySnapshots: [snapshot], observations: [], policyRefs: [], safetyRefs: [], evidenceRefs: [],
    budget: { maxBytes: 64000, maxTokens: 16000 }, builtAt: now };
  await request("/context", 201, pack);
  result = { nodes: [{ id: "sample", ...owner, targetDeviceId: deviceId, capabilityId: "modbus.read_holding_registers",
    kind: "observation", dependencyNodeIds: [] }], edges: [], observationIds: [] };
  const modelRequest = {
    planId: "registered-observation", providerPresetId: preset.id,
    conversationId: "conversation-registered-observation", modelTurnId: "turn-registered-observation", resourceId: "resource-registered-observation",
  };
  const modelPath = "/context/" + pack.id + "/model-plan";
  const plan = (await request<{ plan: DeviceContextPlanJournalV1 }>(modelPath, 200, modelRequest)).plan;
  assert.equal(plan.state, "succeeded", JSON.stringify(plan));
  assert.equal(upstream.requests.length, 1);
  assert.ok(plan.proposalId);
  const proposal = (await request<{ proposal: DeviceGraphProposalV1 }>("/context/" + pack.id + "/proposals/" + plan.proposalId, 200)).proposal;
  assert.deepEqual(proposal.nodes, result.nodes);
  const choice = { nodeId: "sample", targetId: target, ...revision, address: 0, quantity: 1 };
  const review = { proposal, modelPlanId: plan.planId, contextRevision: pack.revision, contextSourceDigest: pack.sourceDigest, reads: [choice] };
  await request(graphs, 409, { ...review, proposal: { ...proposal, proposalId: "no-such-review" } });
  await request("/context/" + pack.id + "/proposal", 201, proposal);
  await request(graphs, 409, { ...review, proposal: { ...proposal, goal: "different goal" } });
  await request("/context/" + pack.id + "/proposal", 409, { ...proposal, nodes: [{ ...proposal.nodes[0], id: "alternate" }] });
  await request(graphs, 409, { ...review, modelPlanId: "another-journal" });
  await request(graphs, 200, review);
  await request(graphs, 200, review);
  await request(graphs, 409, { ...review, reads: [{ ...choice, address: 1 }] });
  assert.deepEqual(frames, []);
  const path = graphs + "/" + proposal.proposalId;
  await Promise.all([request(path + "/dispatch", 200, {}), request(path + "/dispatch", 200, {})]);
  const stored = async () => (await request<{ graph: ReturnType<RegisterReadGraphs["get"]> }>(path, 200)).graph;
  const trace = () => request<{events: DeviceTraceEventV1[]}>(path + "/trace", 200);
  const conformance = () => request<{ report: DeviceConformanceReportV1 }>(path + "/conformance", 200);
  const audit = await trace();
  assert.deepEqual(audit.events.map(event => event.kind), ["model_plan", "graph_node", "runtime_call", "target_observation", "verification"]);
  assert.equal(audit.events[0]?.trace.conversationId, "conversation-registered-observation");
  assert.equal(audit.events[0]?.trace.modelTurnId, "turn-registered-observation");
  assert.equal(audit.events[0]?.trace.resourceId, "resource-registered-observation");
  assert.equal(audit.events.find(event => event.kind === "target_observation")?.trace.eventId,
    audit.events.find(event => event.kind === "target_observation")?.refs[0]);
  assert.ok(audit.events.every((event, i) => event.redacted && event.sequence === i && event.trace.traceId === audit.events[0]!.trace.traceId));
  assert.doesNotMatch(JSON.stringify(audit), /"values"|[:,\[]4218[,}\]]/);
  for (const value of [target, upstream.baseUrl, "isolated-loopback-only"]) assert.ok(!JSON.stringify(audit).includes(value));
  const record = await stored();
  assert.deepEqual(record.nodes[0]?.targetBinding, holding.binding);
  assert.equal(record.nodes[0]?.status, "verified", JSON.stringify(record));
  const refs = record.nodes[0]!.resultRefs!;
  assert.equal(refs.length, 2);
  const evidence = await request<ReturnType<ModbusRegisterReadTasks["get"]>>(catalog + "/" + target + "/read-tasks/" + refs[0], 200);
  assert.equal(evidence.observations[0]?.id, refs[1]);
  assert.deepEqual(audit.events.find(event => event.kind === "target_observation")?.refs, [refs[1]]);
  assert.deepEqual(evidence.observations[0]?.value, { unitId: 1, functionCode: 3, address: 0, values: [4218] });
  assert.deepEqual(frames, [[1, 3, 0, 0, 0, 1]]);
  const passedReport = await conformance();
  assert.equal(passedReport.report.runtimeId, "daemon");
  assert.equal(passedReport.report.targetDeviceId, deviceId);
  assert.equal(passedReport.report.outcome, "passed");
  assert.equal(passedReport.report.cases.length, 1);
  assert.equal(passedReport.report.cases[0]?.state, "passed");
  assert.deepEqual((await trace()).events, audit.events);
  const conformanceDatabase = new DatabaseSync(join(home, "state", "device-support", "device-support.sqlite"));
  const persistedRuntimeReport = conformanceDatabase.prepare(
    "SELECT report_json FROM device_conformance_runtime_reports WHERE report_id=?",
  ).get(passedReport.report.reportId) as { report_json: string } | undefined;
  assert.ok(persistedRuntimeReport);
  assert.deepEqual(JSON.parse(persistedRuntimeReport.report_json), passedReport.report);
  const persistedManager = new DeviceConformanceManager({ store: new SqliteDeviceConformanceStore({ database: conformanceDatabase }) });
  const persistedCrossRuntime = persistedManager.buildStoredCrossRuntimeReport({
    reportId: "cross-runtime:" + passedReport.report.reportId,
    generatedAt: passedReport.report.generatedAt,
    trace: passedReport.report.trace,
    targetDeviceId: passedReport.report.targetDeviceId,
  });
  assert.deepEqual(persistedCrossRuntime.reports, [passedReport.report]);
  conformanceDatabase.close();

  await daemon.stop();
  daemon = createDaemonServer(config);
  await start();
  assert.deepEqual(await stored(), record);
  assert.deepEqual((await request<{ plan: DeviceContextPlanJournalV1 }>(modelPath, 200, modelRequest)).plan, plan);
  assert.equal(upstream.requests.length, 1);
  await request(path + "/dispatch", 200, {});
  assert.deepEqual(await trace(), audit);
  assert.deepEqual(await conformance(), passedReport);
  const withheld = { ...proposal, proposalId: "bench.withdrawn" };
  await request("/context/" + pack.id + "/proposal", 201, withheld);
  await request(graphs, 200, { ...review, modelPlanId: undefined, proposal: withheld });
  const interrupted = { ...proposal, proposalId: "bench.interrupted" };
  const interruptedPath = graphs + "/" + interrupted.proposalId;
  await request("/context/" + pack.id + "/proposal", 201, interrupted);
  await request(graphs, 200, { ...review, modelPlanId: undefined, proposal: interrupted, reads: [{ ...choice, address: 7 }] });

  await daemon.stop();
  const worker = fork(new URL("./support/register-graph-process-fixture.ts", import.meta.url), [home, config.authToken], { execArgv: [] });
  t.after(() => { if (worker.exitCode === null && worker.signalCode === null) worker.kill("SIGKILL"); });
  const [{ port }] = await once(worker, "message", { signal: AbortSignal.timeout(15_000) });
  origin = `http://127.0.0.1:${port}/device-support`;
  const brokenConnection = assert.rejects(request(interruptedPath + "/dispatch", 200, {}), TypeError);
  await receivedInterruptedRead;
  const crashed = once(worker, "exit");
  worker.kill("SIGKILL");
  await Promise.all([crashed, brokenConnection]);

  daemon = createDaemonServer(config);
  await start();
  const { graph: recovered } = await request<{ graph: ReturnType<RegisterReadGraphs["get"]> }>(interruptedPath, 200);
  const lease = recovered.leases.find(lease => lease.nodeId === "sample");
  assert.ok(lease);
  await request(interruptedPath + "/dispatch", 200, {});
  await request(catalog + "/" + target, 200, revision, "DELETE");
  await request(graphs + "/" + withheld.proposalId + "/dispatch", 200, {});
  const denied = await request<{ graph: ReturnType<RegisterReadGraphs["get"]> }>(graphs + "/" + withheld.proposalId, 200);
  assert.equal(denied.graph.nodes[0]?.status, "unknown");
  await delay(Math.max(0, Date.parse(lease.expiresAt) - Date.now() + 1));
  await request(interruptedPath + "/dispatch", 200, {});
  const { graph: unknown } = await request<{ graph: ReturnType<RegisterReadGraphs["get"]> }>(interruptedPath, 200);
  assert.equal(unknown.nodes[0]?.status, "unknown");
  const crashTrace = (await request<{ events: DeviceTraceEventV1[] }>(interruptedPath + "/trace", 200)).events;
  assert.deepEqual(crashTrace.map(event => event.kind), ["graph_node", "runtime_call", "reconciliation"]);
  assert.deepEqual(frames, [[1, 3, 0, 0, 0, 1], [1, 3, 0, 7, 0, 1]]);
  const unknownReport = await request<{ report: DeviceConformanceReportV1 }>(interruptedPath + "/conformance", 200);
  assert.equal(unknownReport.report.outcome, "unknown");
  assert.equal(unknownReport.report.cases[0]?.state, "unknown");
  assert.ok(unknownReport.report.cases[0]?.trace.attemptId);
  assert.ok(crashTrace.every((event, index) => event.sequence === index));
});
