import assert from "node:assert/strict";
import test from "node:test";
import { DeveloperSessionHostBridgeController } from "../dist/features/device-support/developer-session-host-bridge-controller.js";
import { parseDeveloperSessionHostCommandV1, type DeveloperSessionHostProjectV1 } from "@ling-stack/contracts";

const project: DeveloperSessionHostProjectV1 = {
  kind: "android-adb", sessionId: "session-1", ownerId: "owner-1", workspaceId: "/workspace",
  target: { deviceId: "emulator-5554", kind: "android", connectionRevision: "c1", profileRevision: "p1", authorizationRevision: "a1", transports: ["adb"] },
  expiresAt: "2099-01-01T00:00:00.000Z", expectedTestValue: "ok", packageIdentity: "org.example.app", artifactPath: "/workspace/app.apk", launchActivity: ".MainActivity",
};

test("developer session host bridge round-trips an explicit artifact approval", async () => {
  const bridge = new DeveloperSessionHostBridgeController();
  bridge.publishAvailability({ protocol: "ling-developer-session-host/v1", desktopInstanceId: "desktop-1", generation: 1, checkedAt: new Date().toISOString() });
  const pending = bridge.request({ operation: "approve_artifact", project, artifact: { artifactId: "artifact-1", contentSha256: "a".repeat(64), packageIdentity: project.packageIdentity, createdAt: new Date().toISOString() } });
  const command = await bridge.claim({ desktopInstanceId: "desktop-1", generation: 1 });
  assert.ok(command);
  assert.equal(command.operation, "approve_artifact");
  assert.deepEqual(parseDeveloperSessionHostCommandV1(command), command);
  bridge.begin({ desktopInstanceId: "desktop-1", generation: 1 }, command.id);
  bridge.complete({ desktopInstanceId: "desktop-1", generation: 1 }, { protocol: "ling-developer-session-host/v1", id: command.id, ok: true, approved: true });
  assert.equal(await pending, true);
  bridge.close();
});

test("developer session host bridge fences a replaced Desktop authority", async () => {
  const bridge = new DeveloperSessionHostBridgeController({ commandTimeoutMs: 50 });
  bridge.publishAvailability({ protocol: "ling-developer-session-host/v1", desktopInstanceId: "desktop-1", generation: 1, checkedAt: new Date().toISOString() });
  const pending = bridge.request({ operation: "authorize_project", project });
  bridge.publishAvailability({ protocol: "ling-developer-session-host/v1", desktopInstanceId: "desktop-2", generation: 1, checkedAt: new Date().toISOString() });
  await assert.rejects(pending, /developer_session_host_authority_replaced/);
  await assert.rejects(() => bridge.claim({ desktopInstanceId: "desktop-1", generation: 1 }), /developer_session_host_authority_invalid/);
  bridge.close();
});
