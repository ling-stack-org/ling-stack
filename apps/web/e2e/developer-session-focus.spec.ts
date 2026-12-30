import { expect, test } from "@playwright/test";
import type { DeveloperDeviceSessionV1 } from "@ling-stack/contracts";
import { mockDaemon } from "./support/mock-daemon";
import { createBaseState } from "./support/mock-state";

test("Escape returns focus to the session that opened the revoke dialog", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ling-stack.locale", "en-US");
    localStorage.setItem("ling-stack.onboarding", "completed");
    const scope = { ownerId: "test-owner", workspaceId: "workspace-A", desktopInstanceId: "desktop-test" };
    const sessions = ["first", "second"].map((sessionId): DeveloperDeviceSessionV1 => ({
      schemaVersion: "1.0", sessionId, ownerId: scope.ownerId, workspaceId: scope.workspaceId,
      mode: "developer", state: "authorized", tools: [], jobs: [], effectiveCapabilities: ["build"],
      target: {
        deviceId: "test-pc", kind: "pc", transports: ["local_process"],
        connectionRevision: "c1", profileRevision: "p1", authorizationRevision: "a1",
      },
      createdAt: "2026-12-02T10:00:00Z", updatedAt: "2026-12-02T10:00:00Z",
    }));
    const developerSessions = { scope: async () => scope, list: async () => sessions };
    Object.defineProperty(window, "lingDesktop", {
      configurable: true, value: { platform: "darwin", developerSessions, daemon: { onStatusChanged: () => () => {} } },
    });
  });
  await mockDaemon(page, createBaseState({ approvalStatus: "expired" }));
  await page.route(/\/notifications(?:\/stream)?(?:\?.*)?$/u, route => route.fulfill({ json: { notifications: [] } }));
  await page.goto("/");
  await page.getByRole("complementary", { name: /Sidebar display/u }).getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator('[data-settings-section="developer-sessions"]').click();
  const card = page.locator('[data-developer-session-id="second"]');
  const revoke = card.getByRole("button", { name: "Revoke", exact: true });
  await card.getByRole("button", { name: "Suspend" }).focus();
  await page.keyboard.press("Tab");
  await expect(revoke).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Revoke developer session?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(revoke).toBeFocused();
});
