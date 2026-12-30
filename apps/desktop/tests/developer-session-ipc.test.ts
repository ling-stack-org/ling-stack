import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from "electron";
import { DesktopDeveloperSessionClient, NATIVE_REQUEST_TIMEOUT_MS } from "../dist/main/developer-sessions/client.js";
import { DeveloperSessionHostDaemonClient } from "../dist/main/developer-sessions/host-client.js";
import { DeveloperSessionHostRuntime } from "../dist/main/developer-sessions/host-runtime.js";
import { registerDesktopIpc } from "../dist/main/ipc.js";
import { DESKTOP_IPC_CHANNELS as channels } from "../dist/shared/ipc-channels.js";

const target = {
  deviceId: "simulator-1", kind: "other", connectionRevision: "connection-1", profileRevision: "profile-1",
  authorizationRevision: "authorization-1", transports: ["local_process"],
} as const;
const session = {
  schemaVersion: "1.0", sessionId: "session-1", ownerId: "desktop:instance-1", workspaceId: "/tmp/workspace",
  mode: "developer", state: "created", target, effectiveCapabilities: ["ios-simulator:build"], tools: [],
  jobs: [], createdAt: "2026-12-20T00:00:00.000Z", updatedAt: "2026-12-20T00:00:00.000Z",
} as const;

test("developer-session client injects its desktop scope into daemon requests", async () => {
  const requests: { readonly url: URL; readonly body?: unknown; readonly authorization: string | null }[] = [];
  const client = new DesktopDeveloperSessionClient({
    daemonBaseUrl: "http://127.0.0.1:17891", authToken: "daemon-secret", ownerId: session.ownerId, workspaceId: session.workspaceId, desktopInstanceId: "instance-1",
    fetch: async (input, init) => {
      requests.push({ url: new URL(String(input)), body: init?.body ? JSON.parse(String(init.body)) as unknown : undefined, authorization: new Headers(init?.headers).get("Authorization") });
      return Response.json({ sessions: [session], session });
    },
  });
  assert.deepEqual(await client.scope(), { ownerId: session.ownerId, workspaceId: session.workspaceId, desktopInstanceId: "instance-1" });
  assert.deepEqual(await client.list(), [session]);
  await client.create({ sessionId: "session-2", mode: "developer", target, effectiveCapabilities: ["ios-simulator:build"] });
  await assert.rejects(client.act({ action: "complete-job", jobId: "job-1", state: "succeeded", outputRefs: "forged" } as never), /developer_session_action_invalid/u);
  assert.equal(requests[0]?.url.searchParams.get("ownerId"), session.ownerId);
  assert.equal(requests[0]?.url.searchParams.get("workspaceId"), session.workspaceId);
  assert.equal(requests[0]?.authorization, "Bearer daemon-secret");
  assert.equal((requests[1]?.body as { ownerId: string }).ownerId, session.ownerId);
  assert.equal((requests[1]?.body as { workspaceId: string }).workspaceId, session.workspaceId);
});

test("developer-session IPC accepts only the trusted renderer and never accepts a caller scope", async () => {
  const trustedDocumentUrl = "file:///opt/ling/web/index.html";
  const frame = { url: trustedDocumentUrl, detached: false };
  const owner = { id: 4, mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
  const window = { webContents: owner, isDestroyed: () => false };
  const handlers = new Map<string, Parameters<IpcMain["handle"]>[1]>();
  const requests: unknown[] = [];
  const capability = new DesktopDeveloperSessionClient({
    daemonBaseUrl: "http://127.0.0.1:17891", ownerId: session.ownerId, workspaceId: session.workspaceId, desktopInstanceId: "instance-1",
    fetch: async (_input, init) => { requests.push(init?.body ? JSON.parse(String(init.body)) as unknown : undefined); return Response.json({ sessions: [session], session }); },
  });
  const unregister = registerDesktopIpc({
    ipcMainImpl: { handle(channel: string, handler: Parameters<IpcMain["handle"]>[1]) { handlers.set(channel, handler); }, on() {}, removeHandler(channel: string) { handlers.delete(channel); }, removeAllListeners() {} },
    trustedDocumentUrl, runtime: { onStatusChanged: () => () => {} }, computerUse: { ownsPreviewWebContents: () => false },
    getMainWindow: () => window as unknown as BrowserWindow, developerSessions: capability,
  } as unknown as Parameters<typeof registerDesktopIpc>[0]);
  const event = { sender: owner, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  const invoke = (channel: string, sender: unknown, ...args: unknown[]) => handlers.get(channel)!(sender as IpcMainInvokeEvent, ...args);
  try {
    assert.deepEqual(await invoke(channels.developerSessionScope, event), { ownerId: session.ownerId, workspaceId: session.workspaceId, desktopInstanceId: "instance-1" });
    await assert.rejects(invoke(channels.developerSessionList, { ...event, sender: { ...owner } }), /unauthorized/u);
    await invoke(channels.developerSessionCreate, event, {
      sessionId: "session-2", ownerId: "renderer-forged", mode: "developer", target,
      effectiveCapabilities: ["ios-simulator:build"],
    });
    const createBody = requests.find(value => value && typeof value === "object") as { ownerId: string; workspaceId: string } | undefined;
    assert.equal(createBody?.ownerId, session.ownerId);
    assert.equal(createBody?.workspaceId, session.workspaceId);
  } finally {
    unregister();
  }
});

test("native developer-session requests keep the extended timeout", () => {
  assert.ok(NATIVE_REQUEST_TIMEOUT_MS >= 180_000);
});

test("developer-session host bridge sends daemon bearer authentication", async () => {
  const headers: Headers[] = [];
  const command = {
    protocol: "ling-developer-session-host/v1", id: "command-1", operation: "authorize_project",
    project: {
      kind: "ios-simulator", sessionId: "session-1", ownerId: session.ownerId, workspaceId: session.workspaceId,
      target, expiresAt: "2026-12-20T00:15:00.000Z", expectedTestValue: "ok", packageIdentity: "com.example.app",
      projectDirectory: "/tmp/project", sourceSha256: "a".repeat(64),
    }, deadlineAt: "2026-12-20T00:15:00.000Z",
  } as const;
  const client = new DeveloperSessionHostDaemonClient({
    daemonBaseUrl: "http://127.0.0.1:17891", bridgeToken: "bridge-secret", daemonAuthToken: "daemon-secret",
    desktopInstanceId: "instance-1", generation: 7,
    fetch: async (_input, init) => { headers.push(new Headers(init?.headers)); return Response.json({ command }); },
  });
  await client.publishAvailability({ protocol: "ling-developer-session-host/v1", desktopInstanceId: "instance-1", generation: 7, checkedAt: "2026-12-20T00:00:00.000Z" });
  assert.deepEqual(await client.claim(), command);
  assert.equal(headers[0]?.get("authorization"), "Bearer daemon-secret");
  assert.equal(headers[1]?.get("authorization"), "Bearer daemon-secret");
  assert.equal(headers[1]?.get("x-ling-host-generation"), "7");
});

test("developer-session host runtime backs off after a claim failure", async () => {
  const diagnostics: { readonly event: string; readonly details?: Readonly<Record<string, unknown>> }[] = [];
  let claims = 0;
  const runtime = new DeveloperSessionHostRuntime({
    daemonBaseUrl: "http://127.0.0.1:17891", bridgeToken: "bridge-secret", desktopInstanceId: "instance-1",
    authorizeProject: async () => true, approveArtifact: async () => true,
    daemonClientFactory: () => ({
      publishAvailability: async () => {},
      claim: async () => { claims += 1; throw new Error("temporary_claim_failure"); },
      begin: async () => {}, complete: async () => {},
    }),
    onDiagnostic: (event, details) => diagnostics.push({ event, details }),
  });
  await runtime.start();
  const deadline = Date.now() + 2_000;
  while (claims < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
  await runtime.stop();
  assert.ok(claims >= 2);
  const failure = diagnostics.find(item => item.event === "developer_session_host.claim_failed");
  assert.equal(failure?.details?.backoffMs, 250);
});
