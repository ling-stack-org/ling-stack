import assert from "node:assert/strict";
import test from "node:test";
import { REMOTE_PROTOCOL_LIMITS } from "@ling-stack/contracts";
import { parseRemoteServerFrameV1 } from "@ling-stack/remote-protocol";
import { RemoteProfileService } from "../dist/features/remote-access/profile-service.js";

const now = "2026-07-31T06:00:00.000Z";
const workspaceId = "workspace";
const oversized = "data:image/png;base64," + "A".repeat(REMOTE_PROTOCOL_LIMITS.maxAvatarDataUrlBytes);

test("a desktop-only avatar cannot invalidate the mobile profile stream or be overwritten on read", () => {
  for (const avatarDataUrl of [oversized, "data:image/gif;base64,R0lGODlh", "data:image/png;base64,QQ"]) {
    const local = { schemaVersion: 1 as const, displayName: "Ling", handle: "user", avatarDataUrl, createdAt: now, updatedAt: now };
    const service = new RemoteProfileService({
      getUserProfile: () => local,
      getRemoteProjectionEntityVersion: () => ({ revision: 3, activitySeq: 4 }),
      updateUserProfile: () => assert.fail("The desktop profile must remain unchanged"),
    }, workspaceId);
    const payload = service.read(now);
    const frame = parseRemoteServerFrameV1(JSON.stringify({
      type: "profile.snapshot", version: 1, messageId: "msg", gatewayId: "gateway", sessionId: "session",
      streamId: "stream", eventId: "event", serverSeq: 1, sentAt: now, occurredAt: now, payload,
    }));
    assert.deepEqual(frame.payload, { workspaceId, displayName: "Ling", handle: "user", revision: 3, updatedAt: now });
    assert.equal(local.avatarDataUrl, avatarDataUrl);
    assert.throws(() => service.update({ commandId: "cmd", workspaceId, avatarDataUrl }, now), {
      code: "profile_update_invalid",
    });
  }
});
