import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import test, { type TestContext } from "node:test";
import {
  REMOTE_RESOURCE_CHUNK_BYTES, REMOTE_RESOURCE_DELIVERY_FEATURE,
  type RemoteCapabilityV1, type RemoteCommandResultMapV1, type RemoteResourcePreparationV1,
  type RemoteResourceReceiptV1, type RemoteResourceSelectionV1,
} from "@ling-stack/contracts";
import { parseRemoteClientFrameV1 } from "@ling-stack/remote-protocol";
import { RemoteSessionClient, type RemoteBindingV1, type RemoteResourceChannelV1 } from "../dist/index.js";
import { fixture } from "./canonical-signing-fixture.ts";

const now = "2026-07-31T10:00:00.000Z";
const expiresAt = "2026-07-31T10:00:30.000Z";
const bytes = new Uint8Array(REMOTE_RESOURCE_CHUNK_BYTES + 3).fill(0x4a);
bytes.set([0, 255, 1], REMOTE_RESOURCE_CHUNK_BYTES);
const selection: RemoteResourceSelectionV1 = {
  action: "activate", workspaceBindingId: "workspace-binding-1", deliveryId: "delivery-1", resourceId: "device.profile",
  revision: "r1", artifactDigest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
  binding: { runtimeId: "device-fixture-1", runtimeKind: "mobile", platform: "android", channel: "mobile_app" },
};

function preparation(reviewed: RemoteResourceSelectionV1): RemoteResourcePreparationV1 {
  const { deliveryId, resourceId, revision, artifactDigest } = reviewed;
  return {
    binding: { selection: reviewed, operationId: "op-1", transferId: "transfer-1", totalBytes: bytes.length, expiresAt },
    delivery: {
      schemaVersion: "1.0", deliveryId, resourceId, revision, artifactDigest, binding: reviewed.binding,
      state: reviewed.action === "activate" ? "verified" : "active", attempt: 1, artifactTransferId: "transfer-1",
      compatibility: { platform: "android", contractMajor: 1 }, createdAt: now, updatedAt: now,
      manifest: {
        schemaVersion: "1.0", resourceId, revision, digest: artifactDigest, kind: "profile",
        publisherId: "publisher-1", version: "1.0.0", contractMajor: 1, platforms: ["android"],
        license: { spdxId: "Apache-2.0" }, signature: { algorithm: "ed25519", keyId: "publisher-key", value: "signature" },
        dependencies: [], requiredPermissions: [], deviceKinds: [], createdAt: now,
      },
    },
  };
}

async function resourceSession(t: TestContext, options: {
  negotiated?: boolean;
  capabilities?: readonly RemoteCapabilityV1[];
  offer?: RemoteResourcePreparationV1;
  corrupt?: boolean;
  cancelLastChunk?: AbortController;
  staleAck?: boolean;
  ack?: Partial<RemoteCommandResultMapV1["device.resource.complete"]> | "reject";
} = {}) {
  const offer = options.offer ?? preparation(selection);
  const events = new EventEmitter();
  const actions: string[] = [];
  const receipts: RemoteResourceReceiptV1[] = [];
  const acks: number[] = [];
  const sessionId = "session-fixture-1";
  let binding: RemoteBindingV1 = {
    version: 1, status: "active", gatewayId: "gateway-fixture-1", gatewayOrigin: "https://ling-pc.example.ts.net",
    gatewayIdentityPublicKeyJwk: fixture.gatewayIdentity.publicKeyJwk, gatewayIdentityFingerprint: fixture.gatewayIdentity.fingerprint,
    deviceId: selection.binding.runtimeId, deviceKeyId: "ling.remote.device.gateway-fixture-1", deviceEpoch: 7, pairedAt: now,
  };
  let seq = 0;
  const reply = (type: string, payload: object, requestId?: string) => {
    const serverSeq = ++seq;
    const frame = {
      version: 1, gatewayId: binding.gatewayId, sessionId, streamId: "control", serverSeq,
      messageId: "message-" + serverSeq, eventId: "event-" + serverSeq, sentAt: now, occurredAt: now,
      type, payload, requestId,
    };
    events.emit("message", { data: JSON.stringify(frame) });
  };
  function send(data: string) {
    if (JSON.parse(data).candidateSessionId) {
      reply("session.ready", { deviceId: binding.deviceId, protocolVersion: 1, connectedAt: now, policy: {
        version: 1, workspaceId: "default", workspaceBindingId: selection.workspaceBindingId, policyVersion: 1,
        conversationAccess: { mode: "all_in_workspace", kinds: ["channel"] },
        capabilities: ["conversation.read", ...(options.capabilities ?? ["device.read", "device.approve"])],
      } });
      return;
    }
    const frame = parseRemoteClientFrameV1(data, { nowMs: Date.parse(now) });
    if (frame.type === "stream.ack") { acks.push(frame.payload.ackServerSeq); return; }
    if (frame.type === "stream.subscribe") return;
    const command = { commandId: frame.payload.commandId, commandType: frame.type };
    reply("command.accepted", { ...command, acceptedAt: now }, frame.messageId);
    let result: RemoteCommandResultMapV1["device.resource.prepare" | "device.resource.read_chunk" | "device.resource.complete"];
    switch (frame.type) {
      case "device.resource.prepare":
        actions.push("prepare");
        result = { kind: "device_resource_preparation", preparation: offer };
        break;
      case "device.resource.read_chunk": {
        const { binding, offset } = frame.payload;
        assert.deepEqual(binding, offer.binding);
        actions.push("read:" + offset);
        const chunk = bytes.slice(offset, offset + REMOTE_RESOURCE_CHUNK_BYTES);
        if (offset > 0) {
          if (options.corrupt) chunk[0] ^= 1;
          options.cancelLastChunk?.abort();
        }
        result = { kind: "device_resource_chunk", chunk: { binding, offset, bytesBase64Url: Buffer.from(chunk).toString("base64url") } };
        break;
      }
      case "device.resource.complete": {
        const { receipt } = frame.payload;
        actions.push("complete");
        receipts.push(receipt);
        if (options.ack === "reject") {
          reply("command.failed", { ...command, failedAt: now,
            error: { code: "binding_changed", message: "Delivery expired", retryable: false } }, frame.messageId);
          return;
        }
        result = { kind: "device_resource_ack", operationId: "op-1", deliveryId: selection.deliveryId,
          state: !receipt.verified ? "failed" : offer.binding.selection.action === "activate" ? "active" : "rolled_back",
          ...options.ack };
        if (options.staleAck) {
          reply("command.completed", { ...command, completedAt: now, result: { ...result, state: "failed" } }, "stale-message");
        }
        break;
      }
      default: assert.fail("Unexpected command " + frame.type);
    }
    reply("command.completed", { ...command, completedAt: now, result }, frame.messageId);
  }
  let counter = 0;
  const client = new RemoteSessionClient({
    binding, autoReconnect: false, requestResourceDelivery: true, clock: { now: () => now },
    entropy: { randomBytes: length => new Uint8Array(length), randomId: prefix => prefix + "_" + ++counter },
    keys: {
      generateOrLoad: async () => assert.fail(), sign: async () => fixture.authProof.signatureBase64Url,
      verify: async () => true, delete: async () => undefined,
    },
    bindingStore: { read: async () => binding, write: async next => { binding = next; }, remove: async () => undefined },
    cacheStore: { read: async () => undefined, write: async () => undefined, remove: async () => undefined },
    http: {
      getJson: async () => assert.fail(),
      postJson: async <T>(_origin: string, path: string) => {
        assert.equal(path, "/v1/auth/challenge?feature=" + REMOTE_RESOURCE_DELIVERY_FEATURE);
        return { status: 200, body: {
          version: 1, gatewayId: binding.gatewayId, challengeId: "challenge-fixture-1", serverNonce: fixture.authChallenge.input.serverNonce,
          candidateSessionId: sessionId, deviceEpoch: 7, issuedAt: now, expiresAt, supportedProtocolVersions: [1],
          ...(options.negotiated === false ? {} : { negotiatedFeatures: [REMOTE_RESOURCE_DELIVERY_FEATURE] }),
          gatewaySignature: fixture.authChallenge.signatureBase64Url,
        } as T };
      },
    },
    webSocketFactory: () => {
      queueMicrotask(() => events.emit("open"));
      return { readyState: 1, send, addEventListener: events.on.bind(events), close: () => events.emit("close", {}) };
    },
  });
  t.after(() => client.disconnect());
  await client.connect();
  const channel: RemoteResourceChannelV1 = {
    activate(input) { actions.push("activate"); assert.deepEqual(input, { delivery: offer.delivery, artifactBytes: bytes }); },
    async verify({ delivery, artifactBytes }) {
      actions.push("verify");
      assert.deepEqual(artifactBytes, bytes);
      const { resourceId, revision, artifactDigest, binding: { runtimeId, runtimeKind } } = delivery;
      return { verified: true, resourceId, revision, artifactDigest, runtimeId, runtimeKind };
    },
    rollback(input) { actions.push("rollback"); assert.deepEqual(input, { delivery: offer.delivery, artifactBytes: bytes }); },
    abortActivation() { actions.push("abort"); },
  };
  return { client, channel, actions, receipts, acks, offer };
}

test("resource delivery requires feature agreement, both capabilities, matching workspace and paired device", async t => {
  for (const options of [{ negotiated: false }, { capabilities: ["device.read"] }, { capabilities: ["device.approve"] }] as const) {
    const { client, channel, actions } = await resourceSession(t, options);
    assert.equal(client.supportsResourceDelivery, false);
    await assert.rejects(client.deliverResource(selection, channel), /resource_delivery_unavailable/);
    assert.deepEqual(actions, []);
  }
  const { client, channel, actions } = await resourceSession(t);
  for (const drift of [{ workspaceBindingId: "other" }, { binding: { ...selection.binding, runtimeId: "other" } }]) {
    await assert.rejects(client.deliverResource({ ...selection, ...drift }, channel), /resource_delivery_unavailable/);
  }
  assert.deepEqual(actions, []);
});

for (const action of ["activate", "rollback"] as const) {
  test("resource " + action + " uses ordered chunks and waits for the bound completion", async t => {
    const reviewed = { ...selection, action };
    const { client, channel, actions, receipts, acks, offer } = await resourceSession(t, { offer: preparation(reviewed) });
    assert.equal(client.supportsResourceDelivery, true);
    assert.deepEqual(await client.deliverResource(reviewed, channel), {
      deliveryId: selection.deliveryId, operationId: "op-1", state: action === "activate" ? "active" : "rolled_back",
    });
    assert.deepEqual(actions, ["prepare", "read:0", "read:" + REMOTE_RESOURCE_CHUNK_BYTES, action,
      ...(action === "activate" ? ["verify"] : []), "complete"]);
    assert.deepEqual(receipts, [{ binding: offer.binding, verified: true }]);
    assert.deepEqual(acks.filter(seq => seq >= 4 && seq <= 7), [5, 7]);
  });
}

test("a valid but substituted or expired preparation never reaches the resource channel", async t => {
  const original = preparation(selection);
  for (const offer of [preparation({ ...selection, revision: "r2" }), { ...original, binding: { ...original.binding, expiresAt: now } }]) {
    const { client, channel, actions } = await resourceSession(t, { offer });
    await assert.rejects(client.deliverResource(selection, channel), /resource_(selection_mismatch|route_changed)/);
    assert.deepEqual(actions, ["prepare"]);
  }
});

test("digest mismatch and cancellation during the last chunk close the operation without activation", async t => {
  for (const corrupt of [true, false]) {
    const controller = new AbortController();
    const { client, channel, actions, receipts, offer } = await resourceSession(t, { corrupt, cancelLastChunk: corrupt ? undefined : controller });
    await assert.rejects(client.deliverResource(selection, channel, controller.signal), corrupt ? /digest/ : /resource_route_changed/);
    assert.deepEqual(actions, ["prepare", "read:0", "read:" + REMOTE_RESOURCE_CHUNK_BYTES, "complete"]);
    assert.deepEqual(receipts, [{ binding: offer.binding, verified: false }]);
  }
});

test("failed readback aborts the candidate and sends only a negative receipt", async t => {
  const { client, channel, actions, receipts, offer } = await resourceSession(t);
  const stale = { ...channel, verify: async (input: Parameters<typeof channel.verify>[0]) =>
    ({ ...await channel.verify(input), revision: "other" }) };
  await assert.rejects(client.deliverResource(selection, stale), /resource_readback_binding_mismatch/);
  assert.deepEqual(actions.slice(-4), ["activate", "verify", "abort", "complete"]);
  assert.deepEqual(receipts, [{ binding: offer.binding, verified: false }]);
});

test("a disconnected session cannot commit or report local readback as success", async t => {
  const { client, channel, receipts } = await resourceSession(t);
  await assert.rejects(client.deliverResource(selection, { ...channel, async verify(input) {
    const result = await channel.verify(input);
    client.disconnect();
    return result;
  } }), /resource_route_changed/);
  assert.deepEqual(receipts, []);
});

test("a failed candidate cleanup preserves the verification error and still closes the operation", async t => {
  const { client, channel, receipts, offer } = await resourceSession(t);
  const failed = new Error("readback failed");
  const cleanup = new Error("storage unavailable");
  await assert.rejects(client.deliverResource(selection, { ...channel,
    async verify() { throw failed; },
    async abortActivation() { throw cleanup; },
  }), error => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause, failed);
    assert.deepEqual(error.errors, [failed, cleanup]);
    return true;
  });
  assert.deepEqual(receipts, [{ binding: offer.binding, verified: false }]);
});

test("an acknowledgement for another request cannot complete this resource command", async t => {
  const { client, channel, receipts } = await resourceSession(t, { staleAck: true });
  assert.equal((await client.deliverResource(selection, channel)).state, "active");
  assert.equal(receipts.length, 1);
});

test("the client rejects failed or unrelated durable acknowledgements without replaying the receipt", async t => {
  for (const ack of ["reject", { state: "failed" }, { operationId: "other" }, { deliveryId: "other" }, { state: "rolled_back" }] as const) {
    const { client, channel, receipts } = await resourceSession(t, { ack });
    await assert.rejects(client.deliverResource(selection, channel), ack === "reject" ? /binding_changed/ : /resource_completion_mismatch/);
    assert.equal(receipts.length, 1);
  }
});
