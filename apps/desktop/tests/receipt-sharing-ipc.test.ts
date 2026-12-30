import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from "electron";
import { registerDesktopIpc } from "../dist/main/ipc.js";
import { DesktopMobileAccessClient } from "../dist/main/mobile-access/client.js";
import { deriveMobileAccessCsrfToken, deriveMobileAccessManagementCapability } from "../dist/main/mobile-access/authority.js";
import { DESKTOP_IPC_CHANNELS as channels } from "../dist/shared/ipc-channels.js";

test("receipt sharing IPC accepts only the trusted main document and uses scoped management requests", async () => {
  const origin = "http://127.0.0.1:17891";
  const bridgeToken = "desktop-fixture";
  const capability = deriveMobileAccessManagementCapability(bridgeToken);
  const requests: { method: string; path: string; body?: string }[] = [];
  const client = new DesktopMobileAccessClient({ daemonBaseUrl: origin, desktopBridgeToken: bridgeToken,
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      const method = init?.method ?? "GET";
      assert.equal(headers.get("Origin"), origin);
      assert.equal(headers.get("X-Ling-Mobile-Management-Capability"), capability);
      assert.equal(headers.get("X-Ling-CSRF-Token"), method === "GET" ? null : deriveMobileAccessCsrfToken(capability));
      assert.equal(init?.redirect, "error");
      requests.push({ method, path: new URL(String(input)).pathname, body: init?.body?.toString() });
      return Response.json({ requests: [] });
    },
  });
  const trustedDocumentUrl = "file:///opt/ling/web/index.html";
  const frame = { url: trustedDocumentUrl + "#settings", detached: false };
  const owner = { id: 4, mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url };
  const window = { webContents: owner, isDestroyed: () => false };
  const handlers = new Map<string, Parameters<IpcMain["handle"]>[1]>();
  const input = {
    ipcMainImpl: {
      handle(channel: string, handler: Parameters<IpcMain["handle"]>[1]) { handlers.set(channel, handler); },
      on() {}, removeHandler(channel: string) { handlers.delete(channel); }, removeAllListeners() {},
    },
    trustedDocumentUrl,
    runtime: { onStatusChanged: () => () => {} },
    computerUse: { ownsPreviewWebContents: () => false },
    getMainWindow: () => window as unknown as BrowserWindow,
    mobileAccess: client,
  };
  const unregister = registerDesktopIpc(input as unknown as Parameters<typeof registerDesktopIpc>[0]);
  const event = { sender: owner, senderFrame: frame };
  const invoke = async (channel: string, sender: unknown, ...args: unknown[]) =>
    handlers.get(channel)!(sender as IpcMainInvokeEvent, ...args);
  try {
    for (const channel of [channels.receiptSharingStatus, channels.receiptSharingConfigure, channels.receiptSharingApprove, channels.receiptSharingRevoke]) {
      await assert.rejects(invoke(channel, { ...event, senderFrame: { ...frame } }), /unauthorized/);
      await assert.rejects(invoke(channel, { ...event, sender: { ...owner } }), /unauthorized/);
    }
    frame.url = "https://example.invalid/";
    await assert.rejects(invoke(channels.receiptSharingStatus, event), /unauthorized/);
    frame.url = trustedDocumentUrl;
    await assert.rejects(invoke(channels.receiptSharingConfigure, event, { secret: "private" }), /unknown field/);
    await assert.rejects(invoke(channels.receiptSharingApprove, event, "approve/other"), /collaboration_id/);
    assert.equal(requests.length, 0);
    const id = "receipt_task-1";
    for (const [channel, args] of [
      [channels.receiptSharingStatus, []], [channels.receiptSharingApprove, [id]], [channels.receiptSharingRevoke, [id]],
    ] as const) assert.deepEqual(await invoke(channel, event, ...args), { requests: [] });
    const prefix = "/v1/mobile-access/receipt-sharing";
    const body = JSON.stringify({ collaborationId: id });
    assert.deepEqual(requests, [
      { path: prefix, method: "GET", body: undefined }, { path: prefix + "/approve", method: "POST", body },
      { path: prefix + "/revoke", method: "POST", body },
    ]);
  } finally {
    unregister();
  }
  assert.equal(handlers.has(channels.receiptSharingConfigure), false);
});
