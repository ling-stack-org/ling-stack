import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { SqliteDeviceEventStore } from "@ling-stack/core";
import { sendDeviceEventPeerPage } from "../dist/index.js";
import { launchDeviceSupportDaemon } from "./fixtures/device-support-daemon.ts";

const event = {
  schemaVersion: "1.0" as const, eventId: "edge-event-ingress-1", streamId: "edge:edge-ingress-1",
  ownerKind: "edge" as const, ownerId: "edge-ingress-1", generation: 1, sequence: 1,
  subjectKind: "runtime" as const, subjectId: "edge-ingress-1", kind: "health" as const,
  occurredAt: "2026-12-20T01:00:00.000Z", receivedAt: "2026-12-20T01:00:00.100Z",
  provenance: ["edge-test"], redactionClass: "sensitive" as const, payload: { status: "online", secret: "must-not-leave-source" },
};

test("Edge independent SQLite page sender reaches the authenticated Daemon inbox and survives a Daemon restart", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-event-peer-ingress-"));
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const sourcePath = join(root, "edge-source.sqlite");
  const outboxPath = join(root, "edge-outbox.sqlite");
  const credentialPath = join(root, "credential");
  const ingressConfigPath = join(root, "ingress.json");
  const senderConfigPath = join(root, "sender.json");
  const credential = "edge-event-ingress-secret";
  await writeFile(credentialPath, credential, { mode: 0o600 });
  const sourceDatabase = new DatabaseSync(sourcePath);
  new SqliteDeviceEventStore({ database: sourceDatabase }).append(event);
  sourceDatabase.close();
  await chmod(sourcePath, 0o600);
  const ingress = { ingresses: [{ inboxId: "edge-inbox-ingress-1", sourceOwnerKind: "edge", sourceOwnerId: event.ownerId,
    targetPeerId: "daemon-ingress-1", streamId: event.streamId, credentialFile: credentialPath }] };
  const sender = { deliveryId: "edge-inbox-ingress-1", projectionId: "edge-projection-ingress-1", targetPeerId: "daemon-ingress-1",
    sourceOwnerKind: "edge", sourceOwnerId: event.ownerId, streamId: event.streamId, baseUrl: "http://127.0.0.1:1/device-support",
    credentialFile: credentialPath, sourceDatabase: sourcePath, outboxDatabase: outboxPath };
  await writeFile(ingressConfigPath, JSON.stringify(ingress), { mode: 0o600 });
  await writeFile(senderConfigPath, JSON.stringify(sender), { mode: 0o600 });
  const management = "daemon-management-ingress-secret";
  let child = launchDeviceSupportDaemon(root, workspace, management, {
    LING_STACK_DEVICE_EVENT_PEER_INGRESS_CONFIG: ingressConfigPath,
  });
  let baseUrl = await child.endpoint();
  await writeFile(senderConfigPath, JSON.stringify({ ...sender, baseUrl }), { mode: 0o600 });
  t.after(async () => { await child.kill(); await rm(root, { recursive: true, force: true }); });

  const wrongCredentialPath = join(root, "wrong-credential");
  await writeFile(wrongCredentialPath, "wrong-edge-event-credential", { mode: 0o600 });
  const wrongSenderConfigPath = join(root, "wrong-sender.json");
  await writeFile(wrongSenderConfigPath, JSON.stringify({ ...sender, baseUrl, credentialFile: wrongCredentialPath }), { mode: 0o600 });
  await assert.rejects(sendDeviceEventPeerPage(wrongSenderConfigPath), /HTTP (?:401|403)/);
  const pendingDatabase = new DatabaseSync(outboxPath, { readOnly: true });
  const pendingState = pendingDatabase.prepare("SELECT state_json FROM device_event_peer_delivery_states WHERE delivery_id=?").get("edge-inbox-ingress-1") as { state_json: string } | undefined;
  assert.ok(pendingState);
  assert.equal(JSON.parse(pendingState.state_json).acknowledgedSequence, 0);
  assert.ok(JSON.parse(pendingState.state_json).pendingPage);
  pendingDatabase.close();

  const first = await sendDeviceEventPeerPage(senderConfigPath);
  assert.deepEqual(first, { status: "sent", pending: false, acknowledgedSequence: 1 });
  const second = await sendDeviceEventPeerPage(senderConfigPath);
  assert.deepEqual(second, { status: "idle", pending: false });

  const daemonDatabase = new DatabaseSync(join(root, "state", "device-support", "device-support.sqlite"), { readOnly: true });
  const rows = daemonDatabase.prepare("SELECT page_json FROM device_event_peer_inbox_pages WHERE inbox_id=?").all("edge-inbox-ingress-1") as Array<{ page_json: string }>;
  assert.equal(rows.length, 1);
  assert.ok(!rows[0]!.page_json.includes("must-not-leave-source"));
  daemonDatabase.close();

  await child.kill();
  child = launchDeviceSupportDaemon(root, workspace, management, { LING_STACK_DEVICE_EVENT_PEER_INGRESS_CONFIG: ingressConfigPath });
  baseUrl = await child.endpoint();
  await writeFile(senderConfigPath, JSON.stringify({ ...sender, baseUrl }), { mode: 0o600 });
  assert.deepEqual(await sendDeviceEventPeerPage(senderConfigPath), { status: "idle", pending: false });

  const reopened = new SqliteDeviceEventStore({ databasePath: sourcePath });
  try {
    reopened.applySnapshot({
      schemaVersion: "1.0", snapshotId: "edge-reset", streamId: event.streamId, generation: 2,
      lastSequence: 0, generatedAt: event.occurredAt, state: { key: "private-snapshot" },
    });
    reopened.append({ ...event, generation: 2, eventId: "edge-capture-2", kind: "protocol_capture" });
  } finally {
    reopened.close();
  }
  assert.deepEqual(await sendDeviceEventPeerPage(senderConfigPath), { status: "sent", pending: true, acknowledgedSequence: 0 });
  assert.deepEqual(await sendDeviceEventPeerPage(senderConfigPath), { status: "sent", pending: false, acknowledgedSequence: 1 });
  assert.deepEqual(await sendDeviceEventPeerPage(senderConfigPath), { status: "idle", pending: false });
  const receiver = new DatabaseSync(join(root, "state", "device-support", "device-support.sqlite"), { readOnly: true });
  try {
    const pages = receiver.prepare("SELECT page_json FROM device_event_peer_inbox_pages WHERE inbox_id=? AND generation=2 ORDER BY received_at, page_key")
      .all(sender.deliveryId).map(row => JSON.parse(String(row.page_json)));
    assert.equal(pages.length, 2);
    assert.equal(pages[0].snapshot.lastSequence, 0);
    assert.equal(pages[1].events[0].kind, "protocol_capture");
    assert.deepEqual(pages[1].events[0].payload, { redacted: true });
    assert.doesNotMatch(JSON.stringify(pages), /private-snapshot|must-not-leave-source/);
  } finally {
    receiver.close();
  }
});

test("Edge event peer sender leaves its outbox page pending when the Daemon rejects the credential", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-event-peer-auth-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sourcePath = join(root, "source.sqlite");
  const sourceDatabase = new DatabaseSync(sourcePath);
  new SqliteDeviceEventStore({ database: sourceDatabase }).append(event);
  sourceDatabase.close();
  await chmod(sourcePath, 0o600);
  const credentialPath = join(root, "credential");
  const badCredentialPath = join(root, "bad-credential");
  await writeFile(credentialPath, "valid", { mode: 0o600 });
  await writeFile(badCredentialPath, "wrong", { mode: 0o600 });
  const configPath = join(root, "sender.json");
  await writeFile(configPath, JSON.stringify({ deliveryId: "inbox", projectionId: "projection", targetPeerId: "daemon", sourceOwnerKind: "edge",
    sourceOwnerId: event.ownerId, streamId: event.streamId, baseUrl: "http://127.0.0.1:1/device-support", credentialFile: badCredentialPath,
    sourceDatabase: sourcePath, outboxDatabase: join(root, "outbox.sqlite") }), { mode: 0o600 });
  await assert.rejects(sendDeviceEventPeerPage(configPath), /fetch failed|delivery failed|ECONNREFUSED/);
});
