import { expect, test } from "@playwright/test";
import { generateKeyPairSync } from "node:crypto";
import { fingerprintPublicJwkSync } from "@ling-stack/remote-protocol";
import type { PcMobileCollaborationV1, RemoteP256PublicJwkV1 } from "@ling-stack/contracts";
import type { DesktopReceiptSharingConfiguration, DesktopReceiptSharingStatus } from "../../desktop/shared/desktop-capabilities.js";
import { mockDaemon } from "./support/mock-daemon";
import { createBaseState } from "./support/mock-state";

function publicConfiguration(): DesktopReceiptSharingConfiguration {
  function identity() {
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const publicKeyJwk = publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
    return { publicKeyJwk, publicKeyFingerprint: fingerprintPublicJwkSync(publicKeyJwk) };
  }
  const server = { version: 1 as const, algorithm: "ES256" as const, serverId: "relay", origin: "https://relay.example", identityEpoch: 2, ...identity() };
  const enroll = (peerKind: "pc" | "mobile") => ({
    version: 1 as const, serverId: server.serverId, serverIdentityEpoch: server.identityEpoch, serverSignature: Buffer.alloc(64).toString("base64url"),
    peerId: peerKind + "-peer", installationId: peerKind + "-install", peerKind, peerEpoch: 1, enrolledAt: "2026-11-10T10:00:00.000Z", ...identity(),
  });
  return { server, pcEnrollment: enroll("pc"), mobileEnrollment: enroll("mobile") };
}

test("paired settings imports only public records, applies scoped decisions and clears disconnected data", async ({ page }) => {
  const config = publicConfiguration();
  const collaboration: PcMobileCollaborationV1 = {
    schemaVersion: "1.0", collaborationId: "receipt-collaboration", state: "offered", pcId: "pc-peer", mobileId: "mobile-peer",
    task: { taskId: "bench-reading", mobileOwnerId: "mobile-peer", targetDeviceId: "bench-probe", targetConnectionRevision: "connection-42", mobileJournalRevision: 4 },
    lastMobileRevision: 4, lastPcSequence: 0, updatedAt: "2026-12-02T10:00:00Z",
  };
  const state = {
    paired: true, connected: true, decision: "pending" as DesktopReceiptSharingStatus["requests"][number]["status"],
    hasRequest: false, received: false, configured: 0, approvals: 0, revocations: 0,
  };
  type TestPanel = typeof window & { receiptPanel: typeof state };
  await page.addInitScript(({ config, collaboration, state }) => {
    localStorage.setItem("ling-stack.locale", "en-US");
    localStorage.setItem("ling-stack.onboarding", "completed");
    Object.defineProperty(window, "receiptPanel", { value: state });
    const status = () => ({
      enabled: true, gatewayId: "pc-gateway", gatewayOrigin: "https://gateway.example", gatewayIdentityFingerprint: "f".repeat(64),
      listener: { listening: state.connected, host: "127.0.0.1", port: 18994 }, policyVersion: 1,
      workspaceBindingId: "workspace-A", sendEnabled: true, pairing: { state: "idle" },
      ...(state.paired && { pairedDevice: { deviceId: "phone-id", displayName: "Paired test phone", platform: "ios", pairedAt: "2026-12-01T09:00:00Z" } }),
    });
    const sharing = () => {
      if (!state.paired || !state.connected) throw new Error("Pairing unavailable");
      return {
        ...(state.configured && { server: config.server, pc: {peerId:"pc-peer",peerEpoch:1}, mobile: {peerId:"mobile-peer",peerEpoch:1} }),
        requests: state.hasRequest ? [{status:state.decision, collaboration: {...collaboration, ...(state.received && { lastReceipt: {
          taskId:"bench-reading",attemptId:"attempt-1",actionId:"action-1",status:"succeeded",mobileJournalRevision:7,
          observedAt:"2026-12-02T10:00:00Z",verificationRef:"verification-7",
        } })}}] : [],
      };
    };
    const mobileAccess = {
      status: async () => status(), getReceiptSharing: async () => {
        if (!state.paired || !state.connected) throw new Error("Pairing unavailable");
        return sharing();
      },
      configureReceiptSharing: async (value: DesktopReceiptSharingConfiguration) => {
        if (value.server.publicKeyFingerprint !== config.server.publicKeyFingerprint) throw new Error("Unexpected configuration");
        state.configured++; return sharing();
      },
      approveReceiptSharing: async (id: string) => {
        if (id !== collaboration.collaborationId) throw new Error("Wrong task");
        state.decision = "approved"; state.approvals++; return sharing();
      },
      revokeReceiptSharing: async (id: string) => {
        if (id !== collaboration.collaborationId) throw new Error("Wrong task");
        state.decision = "denied"; state.revocations++; return sharing();
      },
    };
    Object.defineProperty(window, "lingDesktop", { configurable: true, value: { platform: "darwin", mobileAccess, daemon: {onStatusChanged: () => () => {}} } });
  }, { config, collaboration, state });
  await mockDaemon(page, createBaseState({ approvalStatus: "expired" }));
  await page.goto("/");
  await page.getByRole("complementary", { name: /Sidebar display|侧栏显示/u }).getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator('[data-settings-section="mobile-access"]').click();
  const panel = page.getByRole("region", { name: "Receipt sharing" });
  await expect(panel.getByText("No receipt sharing requests for this pairing.")).toBeVisible();
  await page.evaluate(() => { (window as TestPanel).receiptPanel.hasRequest = true; });
  await expect(panel.getByText("bench-reading", { exact: false })).toBeVisible({timeout:8_000});
  await expect(panel.getByRole("button", {name:"Approve"})).toBeDisabled();
  const file = (name: string, value: unknown) => ({name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
  const field = panel.locator('input[type=file]');
  await field.setInputFiles(file("private.json",{...config, token:"fixture-private-field"}));
  await expect(panel.getByRole("alert")).toBeVisible();
  await expect(panel.getByText("fixture-private-field")).toHaveCount(0);
  await expect(panel.getByRole("button", {name:"Apply configuration"})).toHaveCount(0);
  await field.setInputFiles(file("large.json","x".repeat(65536)));
  await expect(panel.getByRole("alert")).toBeVisible();
  await field.setInputFiles([file("mobile.json",config.mobileEnrollment),file("server.json",config.server),file("pc.json",config.pcEnrollment)]);
  await expect(panel.getByText(config.server.publicKeyFingerprint)).toBeVisible();
  await panel.getByRole("button", {name:"Cancel"}).click();
  await field.setInputFiles(file("public.json",config));
  await panel.getByRole("button",{name:"Apply configuration"}).click();
  await expect(panel.getByText(config.server.publicKeyFingerprint)).toBeVisible();
  const task = panel.getByRole("article", { name: "bench-reading" });
  await task.getByRole("button", { name: "Approve" }).press("Enter");
  await expect(panel.getByText("Approved",{exact:true})).toBeVisible();
  await expect(task).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(task.getByRole("button", { name: "Revoke" })).toBeFocused();
  await page.evaluate(() => { (window as TestPanel).receiptPanel.received=true; });
  await panel.getByRole("button",{name:"Refresh"}).click();
  await expect(panel.getByText("verification-7")).toBeVisible();
  await expect(panel.getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(panel.getByText("7", { exact: true })).toBeVisible();
  await panel.getByRole("button",{name:"Revoke"}).click();
  await expect(panel.getByText("Not granted",{exact:true})).toBeVisible();
  await expect(task).toBeFocused();
  await panel.getByRole("button",{name:"Approve"}).click();
  await expect(panel.getByText("Approved",{exact:true})).toBeVisible();
  const counters=await page.evaluate(() => { const {configured,approvals,revocations}=(window as TestPanel).receiptPanel;return [configured,approvals,revocations]; });
  expect(counters).toEqual([1,2,1]);
  await page.evaluate(() => { (window as TestPanel).receiptPanel.connected=false; });
  await panel.getByRole("button",{name:"Refresh"}).click();
  await expect(page.getByText("verification-7")).toHaveCount(0);
  await expect(page.getByText("bench-reading",{exact:false})).toHaveCount(0);
  await expect(panel).toHaveCount(0,{timeout:8_000});
  await page.evaluate(() => { const value=(window as TestPanel).receiptPanel; value.connected=true; value.paired=false; });
  await expect(page.getByRole("heading",{name:"Pair an iPhone"})).toBeVisible({timeout:8_000});
  await expect(panel).toHaveCount(0);
});

test("older Desktop bridges keep paired settings without exposing receipt controls", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ling-stack.locale", "en-US");
    const mobileAccess = { status: async () => ({
      enabled: true, gatewayId: "legacy", gatewayIdentityFingerprint: "b".repeat(64), gatewayOrigin: "https://pc.example",
      listener: { host: "127.0.0.1", port: 18994, listening: true }, workspaceBindingId: "workspace-old",
      policyVersion: 1, sendEnabled: true, pairing: { state: "idle" },
      pairedDevice: { deviceId: "old", displayName: "Legacy phone", platform: "ios", pairedAt: "2026-12-01T09:00:00Z" },
    }) };
    Object.defineProperty(window, "lingDesktop", { configurable: true, value: { platform: "darwin", mobileAccess, daemon: { onStatusChanged: () => () => {} } } });
  });
  await mockDaemon(page, createBaseState({ approvalStatus: "expired" }));
  await page.goto("/");
  await page.getByRole("complementary", { name: /Sidebar display|侧栏显示/u }).getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator('[data-settings-section="mobile-access"]').click();
  await expect(page.getByRole("heading", { name: "Legacy phone" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Receipt sharing" })).toHaveCount(0);
});
