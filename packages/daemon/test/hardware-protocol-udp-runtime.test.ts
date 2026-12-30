import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { CoapRequestV1, HardwareProtocolCaptureV1, HardwareProtocolUdpReplayV1 } from "@ling-stack/contracts";
import {
  createSqliteRunStore,
  DeveloperDeviceSessionManager,
  registerResolvedWorkspace,
  SqliteHardwareProtocolCaptureStore,
  SqliteHardwareProtocolUdpTargetCatalog,
} from "@ling-stack/core";
import {
  HardwareProtocolUdpRuntime,
  HardwareProtocolUdpRuntimeExecutionError,
  type HardwareProtocolUdpRuntimeTransportFactoryV1,
} from "../dist/features/device-support/hardware-protocol-udp-runtime.js";
import { createDaemonServer } from "../dist/index.js";
import { createSqliteWorkspaceFixture } from "./test-support/sqlite-workspace-fixture.ts";

const profile = {
  schemaVersion: "1.0" as const,
  host: "192.0.2.20",
  port: 47808,
  profileRevision: "profile-1",
  connectionRevision: "connection-1",
};

const decoded = (messageType: string, fields: Record<string, string | number | boolean>) => ({
  messageType,
  fields,
  checksumValid: true,
});

const transportFactory = ((protocol, _profile, onFrame) => {
  if (protocol === "bacnet-ip") {
    return {
      async connect() {},
      async readProperty(input: { invokeId: number; objectType: number; objectInstance: number; propertyId: number }) {
        onFrame({ direction: "request", bytes: Uint8Array.of(1), capturedAt: "2026-11-29T16:10:00.000Z" });
        onFrame({ direction: "response", bytes: Uint8Array.of(2), capturedAt: "2026-11-29T16:10:00.001Z" });
        return {
          request: decoded("read_property_request", input),
          response: decoded("read_property_ack", { ...input, valueHex: "42" }),
          match: { status: "read_property" as const, ...input, valueHex: "42" },
          responseBytes: Uint8Array.of(2),
        };
      },
      close() {},
    };
  }
  return {
    async connect() {},
    async request(input: { messageId: number; token: Uint8Array; method: "get" | "post" | "put" | "delete"; path: string }) {
      onFrame({ direction: "request", bytes: Uint8Array.of(3), capturedAt: "2026-11-29T16:11:00.000Z" });
      onFrame({ direction: "response", bytes: Uint8Array.of(4), capturedAt: "2026-11-29T16:11:00.001Z" });
      return {
        request: decoded("coap_request", { messageId: input.messageId, method: input.method, path: input.path, tokenHex: "" }),
        response: decoded("coap_response", { messageId: input.messageId, code: 69, tokenHex: "", payloadBase64: "NDI=" }),
        match: { status: "response" as const, messageId: input.messageId, code: 69, payloadBase64: "NDI=" },
        responseBytes: Uint8Array.of(4),
      };
    },
    close() {},
  };
}) as HardwareProtocolUdpRuntimeTransportFactoryV1;

test("CoAP runtime accepts empty or slash-prefixed paths and rejects relative paths and control characters", async t => {
  const runtime = new HardwareProtocolUdpRuntime({ transportFactory });
  t.after(() => runtime.close());
  runtime.registerTarget({ targetId: "coap", protocol: "coap", profile });
  const request = (path: string) => runtime.request("coap", { messageId: 7, token: new Uint8Array(), method: "get", path });
  for (const path of ["", "/", "/room//temperature/", "/区域/温度"]) {
    assert.equal((await request(path)).request.fields.path, path);
  }
  for (const path of ["relative", "/line\nfeed", "/null\u0000", "/control\u001f", "/delete\u007f"]) {
    await assert.rejects(request(path), { code: "invalid_request" });
  }
});

test("daemon exposes durable BACnet/IP and CoAP UDP workbench routes", async t => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ling-hardware-udp-route-"));
  const cwd = await createSqliteWorkspaceFixture(join(root, "workspace"));
  await mkdir(cwd, { recursive: true });
  registerResolvedWorkspace(cwd);
  const store = createSqliteRunStore(cwd);
  const targetCatalog = new SqliteHardwareProtocolUdpTargetCatalog({ databasePath: join(root, "targets.sqlite") });
  const runtime = new HardwareProtocolUdpRuntime({ targetCatalog, transportFactory });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd }, {
    storeFactory: () => store,
    hardwareProtocolUdpRuntime: runtime,
  });
  t.after(async () => {
    await daemon.stop();
    targetCatalog.close();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;

  const registered = await fetch(`${base}/device-support/hardware-udp/targets`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ targetId: "bacnet", protocol: "bacnet-ip", profile }),
  });
  assert.equal(registered.status, 201);

  const bacnet = await fetch(`${base}/device-support/hardware-udp/targets/bacnet/bacnet-read-property`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ invokeId: 4, objectType: 8, objectInstance: 2, propertyId: 85 }),
  });
  assert.equal(bacnet.status, 200);
  const bacnetResult = await bacnet.json() as { capture: { captureId: string; frames: unknown[] }; match: { status: string } };
  assert.equal(bacnetResult.match.status, "read_property");
  assert.equal(bacnetResult.capture.frames.length, 2);

  const replaced = await fetch(`${base}/device-support/hardware-udp/targets/bacnet`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ targetId: "bacnet", protocol: "bacnet-ip", profile: { ...profile, connectionRevision: "connection-2" }, expectedConnectionRevision: "connection-1" }),
  });
  assert.equal(replaced.status, 200);

  const coapRegistered = await fetch(`${base}/device-support/hardware-udp/targets`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ targetId: "coap", protocol: "coap", profile: { ...profile, port: 5683, connectionRevision: "coap-connection-1" } }),
  });
  assert.equal(coapRegistered.status, 201);

  const coap = await fetch(`${base}/device-support/hardware-udp/targets/coap/coap-request`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ messageId: 7, tokenHex: "01", method: "get", path: "/temperature" }),
  });
  assert.equal(coap.status, 200);
  const coapResult = await coap.json() as { capture: { captureId: string; frames: unknown[] }; match: { status: string; code: number } };
  assert.equal(coapResult.match.status, "response");
  assert.equal(coapResult.match.code, 69);
  assert.equal(coapResult.capture.frames.length, 2);

  const capture = await fetch(`${base}/device-support/hardware-udp/captures/${coapResult.capture.captureId}`);
  assert.equal(capture.status, 200);
  const replay = await fetch(`${base}/device-support/hardware-udp/captures/${coapResult.capture.captureId}/replay`, { method: "POST" });
  assert.equal(replay.status, 200);
  assert.equal((await replay.json() as { capture: { source: string; frames: unknown[] } }).capture.source, "replay");
  const revoked = await fetch(`${base}/device-support/hardware-udp/targets/coap`, {
    method: "DELETE", headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedConnectionRevision: "coap-connection-1" }),
  });
  assert.equal(revoked.status, 200);
});

test("BACnet/IP and CoAP captures survive UDP runtime restart", async t => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ling-hardware-udp-capture-"));
  const targetCatalog = new SqliteHardwareProtocolUdpTargetCatalog({ databasePath: join(root, "targets.sqlite") });
  const captureStore = new SqliteHardwareProtocolCaptureStore({ databasePath: join(root, "captures.sqlite") });
  const first = new HardwareProtocolUdpRuntime({ targetCatalog, captureStore, transportFactory });
  first.registerTarget({ targetId: "bacnet", protocol: "bacnet-ip", profile });
  const result = await first.readProperty("bacnet", { invokeId: 9, objectType: 8, objectInstance: 2, propertyId: 85 });
  const captureId = result.capture.captureId;
  first.close();
  targetCatalog.close();
  captureStore.close();

  const reopenedCatalog = new SqliteHardwareProtocolUdpTargetCatalog({ databasePath: join(root, "targets.sqlite") });
  const reopenedStore = new SqliteHardwareProtocolCaptureStore({ databasePath: join(root, "captures.sqlite") });
  const reopened = new HardwareProtocolUdpRuntime({ targetCatalog: reopenedCatalog, captureStore: reopenedStore, transportFactory });
  t.after(async () => {
    reopened.close();
    reopenedCatalog.close();
    reopenedStore.close();
    await rm(root, { recursive: true, force: true });
  });
  assert.deepEqual(reopened.getCapture(captureId), result.capture);
});

test("loopback BACnet and CoAP captures decode offline after target revocation and SQLite reopen", async t => {
  const cwd = await mkdtemp(join(await realpath(tmpdir()), "ling-udp-replay-"));
  const targetsPath = join(cwd, "targets.sqlite");
  const capturesPath = join(cwd, "captures.sqlite");
  let catalog = new SqliteHardwareProtocolUdpTargetCatalog({ databasePath: targetsPath });
  let captures = new SqliteHardwareProtocolCaptureStore({ databasePath: capturesPath });
  const live = new HardwareProtocolUdpRuntime({ targetCatalog: catalog, captureStore: captures });
  const peer = createSocket("udp4");
  let open = true;
  let packets = 0;
  t.after(async () => {
    live.close();
    if (open) await new Promise<void>(resolve => peer.close(resolve));
    catalog.close(); captures.close(); await rm(cwd, { recursive: true, force: true });
  });
  peer.on("message", (message, remote) => {
    packets++;
    const send = (bytes: number[]) => peer.send(Uint8Array.from(bytes), remote.port, remote.address);
    if (message[0] === 0x81) {
      send([0x81, 0x0a, 0, 0x13, 1, 4, 0x30, 7, 0x0c, 0x0c, 2, 0, 0, 0x0c, 0x19, 0x55, 0x3e, 0x44, 0x3f]);
      return;
    }
    switch (message[3]) {
      case 1: send([0x61, 69, 0, 1, 0xaa, 0xff, 0x32]); break;
      case 2: send([0x61, 69, 0, 2, 0xbb]); break;
      case 3: send([0x61]); break;
      case 4: break;
      case 5: send([0x61, 132, 0, 5, 0xaa]); break;
      default: assert.fail("Unexpected fixture datagram.");
    }
  });
  await new Promise<void>(resolve => peer.bind(0, "127.0.0.1", resolve));
  const udpProfile = { ...profile, host: "127.0.0.1", port: peer.address().port, family: "udp4" as const, requestTimeoutMs: 250 };
  live.registerTarget({ targetId: "bacnet", protocol: "bacnet-ip", profile: udpProfile });
  live.registerTarget({ targetId: "coap", protocol: "coap", profile: udpProfile });
  const bacnet = await live.readProperty("bacnet", { invokeId: 7, objectType: 8, objectInstance: 12, propertyId: 85 });
  const read = (messageId: number) => live.request("coap", { messageId, token: Uint8Array.of(0xaa), method: "get", path: "/temperature" });
  const coap = await read(1);
  const failures: string[] = [];
  for (const [id, code] of [[2, "response_mismatch"], [3, "response_mismatch"], [4, "request_timeout"]] as const) {
    await assert.rejects(read(id), error => {
      assert.ok(error instanceof HardwareProtocolUdpRuntimeExecutionError);
      assert.equal(error.transportCode, code);
      failures.push(error.captureId);
      return true;
    });
  }
  const deviceError = await read(5);
  assert.equal(packets, 6);
  const { udpBinding, ...legacy } = coap.capture;
  assert.ok(udpBinding);
  captures.save({ ...legacy, captureId: "legacy" });
  captures.save({ ...coap.capture, captureId: "unavailable-codec", udpBinding: { ...udpBinding, codecVersion: "9.0.0" } });
  captures.save({ ...coap.capture, captureId: "damaged-storage" });
  const damaged = { ...coap.capture, captureId: "damaged-storage", frames: coap.capture.frames.map(frame => ({ ...frame, digest: "invalid" })) };
  captures.database.prepare("UPDATE hardware_protocol_capture_snapshots SET capture_json=? WHERE capture_id=?")
    .run(JSON.stringify(damaged), damaged.captureId);
  for (const protocol of ["bacnet-ip", "coap"] as const) {
    const id = protocol === "coap" ? "coap" : "bacnet";
    live.replaceTarget(id, protocol, { ...udpProfile, port: 1, connectionRevision: "v2" }, udpProfile.connectionRevision);
    live.revokeTarget(id, "v2");
  }
  await new Promise<void>(resolve => peer.close(resolve));
  open = false;
  live.close(); catalog.close(); captures.close();
  catalog = new SqliteHardwareProtocolUdpTargetCatalog({ databasePath: targetsPath });
  captures = new SqliteHardwareProtocolCaptureStore({ databasePath: capturesPath });
  let transportCalls = 0;
  const offline = new HardwareProtocolUdpRuntime({ targetCatalog: catalog, captureStore: captures,
    transportFactory: () => { transportCalls++; throw new Error("Offline replay requested a transport."); },
  });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd }, { hardwareProtocolUdpRuntime: offline });
  try {
    await daemon.start();
    const address = daemon.server.address();
    assert.ok(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}/device-support/hardware-udp`;
    const replay = async (captureId: string) => {
      const response = await fetch(`${base}/captures/${captureId}/replay`, { method: "POST" });
      assert.equal(response.status, 200);
      return response.json() as Promise<{ capture: HardwareProtocolCaptureV1; analysis: HardwareProtocolUdpReplayV1 }>;
    };
    const accepted = [bacnet, coap, deviceError];
    for (const result of accepted) {
      const { capture, analysis } = await replay(result.capture.captureId);
      assert.equal(capture.source, "replay");
      assert.deepEqual(capture.udpBinding?.profile, udpProfile);
      assert.equal(capture.udpBinding?.protocol, result.protocol);
      assert.equal(analysis.status, "decoded");
      assert.deepEqual(analysis.match, JSON.parse(JSON.stringify(result.match)));
      assert.deepEqual(analysis.frames.map(({ sequence, ...frame }) => frame), [result.request, result.response]);
    }
    for (const [i, expected] of ["mismatched_response", "invalid_frame", "incomplete_capture"].entries()) {
      const { capture, analysis } = await replay(failures[i]!);
      assert.equal(analysis.status, "decoded");
      assert.equal(analysis.match.status, expected);
      assert.deepEqual(capture.frames.map(frame => frame.direction), i === 2 ? ["tx"] : ["tx", "rx"]);
      if (i === 1) {
        assert.equal(capture.frames[1]?.bytesBase64, "YQ==");
        assert.equal(analysis.frames[1]?.messageType, "invalid_length");
      }
      if (i === 2) assert.equal(capture.loss?.reason, "connection_interrupted");
    }
    assert.equal((await replay("legacy")).analysis.status, "binding_unavailable");
    assert.equal((await replay("unavailable-codec")).analysis.status, "codec_unavailable");
    const damagedReply = await fetch(`${base}/captures/damaged-storage/replay`, { method: "POST" });
    assert.equal(damagedReply.status, 422);
    assert.equal((await damagedReply.json() as { error: string }).error, "invalid_capture");
    assert.equal(captures.get(coap.capture.captureId)?.source, "live");
    assert.equal((await fetch(`${base}/targets/coap/coap-request`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId: 1, tokenHex: "aa", method: "get", path: "/temperature" }),
    })).status, 410);
    assert.equal(transportCalls, 0);
  } finally {
    await daemon.stop();
  }
});

test("developer UDP scopes recheck authority before sending and before returning bytes, and persist atomically", async t => {
  const manager = new DeveloperDeviceSessionManager();
  const captureStore = new SqliteHardwareProtocolCaptureStore();
  const now = new Date().toISOString();
  const owner = { ownerId: "operator", workspaceId: "local" };
  let exchanges = 0;
  let phase: "connect" | "response" | "save" = "connect";
  const runtime = new HardwareProtocolUdpRuntime({
    captureStore,
    transportFactory: (_protocol, connection, onFrame) => {
      const fixture = transportFactory("coap", connection, onFrame);
      return {
        async connect() { if (phase === "connect") manager.revoke(phase, now); },
        async readProperty() { throw new Error("Unexpected BACnet/IP request"); },
        async request(input: CoapRequestV1) {
          exchanges++;
          const result = await fixture.request(input);
          if (phase === "response") manager.revoke(phase, now);
          return result;
        },
        close() {},
      };
    },
  });
  runtime.registerTarget({ targetId: "fixture", protocol: "coap", profile });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, {
    developerDeviceSessionManager: manager, hardwareProtocolUdpRuntime: runtime,
  });
  t.after(async () => { await daemon.stop(); captureStore.close(); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/device-support/developer-sessions`;
  async function run() {
    manager.open({ sessionId: phase, ...owner, now, mode: "developer", effectiveCapabilities: ["protocol.coap.get"],
      target: { deviceId: "fixture", kind: "hardware", transports: ["udp"], authorizationRevision: "a1",
        connectionRevision: profile.connectionRevision, profileRevision: profile.profileRevision } });
    manager.authorize(phase, now);
    return fetch(`${base}/${phase}/workbench/hardware-udp/targets/fixture/coap-request?${new URLSearchParams(owner)}`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId: 1, method: "get", path: "/status" }),
    });
  }
  for (const point of ["connect", "response"] as const) {
    phase = point;
    const denied = await run();
    assert.equal(denied.status, 409);
    const body = await denied.json() as { error: string; captureId?: string; capture?: unknown };
    assert.equal(body.error, "developer_session_not_authorized");
    assert.equal(body.captureId, undefined);
    assert.equal(body.capture, undefined);
    assert.equal(exchanges, point === "connect" ? 0 : 1);
  }
  const persisted = captureStore.list();
  assert.deepEqual(persisted.map(capture => capture.frames.length).sort(), [0, 2]);
  captureStore.database.exec(`
    CREATE TRIGGER interrupt_scope BEFORE INSERT ON developer_udp_capture_scopes
    BEGIN SELECT RAISE(ABORT, 'simulated interruption'); END
  `);
  phase = "save";
  const failedSave = await run();
  assert.ok(!failedSave.ok);
  assert.equal(exchanges, 2);
  assert.deepEqual(captureStore.list(), persisted);
});

test("a connection failure still identifies a replayable capture with no observed datagrams", async t => {
  const runtime = new HardwareProtocolUdpRuntime({
    transportFactory: () => ({
      async connect() { throw new Error("Fixture connection unavailable."); },
      async readProperty() { throw new Error("Unexpected BACnet exchange."); },
      async request() { throw new Error("Unexpected CoAP exchange."); },
      close() {},
    }),
  });
  t.after(() => runtime.close());
  runtime.registerTarget({ targetId: "offline", protocol: "coap", profile });
  await assert.rejects(runtime.request("offline", { messageId: 1, token: new Uint8Array(), method: "get", path: "/status" }), error => {
    assert.ok(error instanceof HardwareProtocolUdpRuntimeExecutionError);
    const { frames, loss, analysis } = runtime.replayCapture(error.captureId);
    assert.deepEqual(frames, []);
    assert.deepEqual(loss, { reason: "connection_interrupted" });
    assert.deepEqual(analysis, { status: "decoded", frames: [], match: { status: "incomplete_capture" } });
    return true;
  });
});
