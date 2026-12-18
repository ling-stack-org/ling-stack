import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsPromises, { mkdir, mkdtemp, open, realpath, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createSqliteRunStore } from "@ling-stack/core";
import { PiRunnerAdapter, type PiRunnerRunOptions } from "@ling-stack/runner-pi";
import type { ChannelConversationItemPageResponse, ConversationDetailResponse, RunArtifact, TeammateDirectMessageListResponse } from "@ling-stack/contracts";
import { createDaemonServer } from "../dist/index.js";
import { trackConversationMedia } from "../dist/features/runs/conversation-media-exports.js";
import { RunStoreRegistry } from "../dist/runtime/store-registry.js";

test("publishes a large workspace MP4 once and serves its stored bytes with HTTP Range", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "ling-video-artifact-"));
  const store = createSqliteRunStore(cwd);
  const now = new Date().toISOString();
  const run = store.createRun({ id: "video-run", cwd, taskId: "fixture", providerName: "fixture",
    providerModel: "fixture", taskSnapshot: {}, providerSnapshot: {}, requestSnapshot: {}, createdAt: now });
  store.markRunStarted(run.id, now);
  store.markRunSucceeded(run.id, now);
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd }, {
    runner: { async runTask() { assert.fail("publishing a file must not execute a runner"); } },
    storeFactory: () => store,
  });
  t.after(async () => { await daemon.stop(); await rm(cwd, { recursive: true, force: true }); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const query = `cwd=${encodeURIComponent(cwd)}`;
  const name = "操作演示.mp4";
  const source = join(cwd, name);
  const size = 9 * 1024 * 1024;
  const file = await open(source, "w");
  const header = Buffer.from([0, 0, 0, 20, 102, 116, 121, 112, 105, 115, 111, 109]);
  try {
    await file.truncate(size);
    await file.write(header, 0, header.length, 0);
    await file.write("tail", size - 4, "ascii");
  } finally {
    await file.close();
  }
  const publish = (path: string) => fetch(`${base}/runs/${run.id}/artifacts?${query}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path }),
  });
  await writeFile(join(cwd, "text.mp4"), "a text file");
  assert.equal((await publish("text.mp4")).status, 415);

  const oversized = await open(join(cwd, "oversized.mp4"), "wx");
  try {
    await oversized.truncate(512 * 1024 * 1024 + 1);
    await oversized.write(header, 0, header.length, 0);
  } finally { await oversized.close(); }
  const rejected = await publish("oversized.mp4");
  assert.equal(rejected.status, 413);
  assert.equal((await rejected.json() as { error: string }).error, "video_size_exceeded");

  const changed = join(cwd, "changed.mp4");
  const replacement = join(cwd, "replacement.mp4");
  await Promise.all([writeFile(changed, header), writeFile(replacement, Buffer.concat([header, Buffer.from("replacement")]))]);
  const changedPath = await realpath(changed);
  const actualOpen = fsPromises.open;
  const openDuringReplacement = t.mock.method(fsPromises, "open", async (...args: Parameters<typeof actualOpen>) => {
    if (args[0] === changedPath) await rename(replacement, changed);
    return actualOpen(...args);
  });
  syncBuiltinESMExports();
  try {
    const conflict = await publish("changed.mp4");
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json() as { error: string }).error, "video_source_changed");
  } finally {
    openDuringReplacement.mock.restore();
    syncBuiltinESMExports();
  }
  const artifactRoot = await realpath(store.paths.artifactsDir);
  const lowDisk = t.mock.method(fs, "statfsSync", (path: string) => {
    assert.equal(path, artifactRoot);
    return { bavail: 1n, bsize: 4096n };
  });
  syncBuiltinESMExports();
  try {
    const unavailable = await publish(name);
    assert.equal(unavailable.status, 507);
    assert.equal((await unavailable.json() as { error: string }).error, "video_storage_insufficient");
  } finally {
    lowDisk.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(store.listArtifacts(run.id).length, 0);

  const { dev, ino, size: sourceSize, mtimeMs, ctimeMs } = await stat(source);
  const expectedId = "artifact_" + createHash("sha256")
    .update(JSON.stringify([run.id, await realpath(source), dev, ino, sourceSize, mtimeMs, ctimeMs])).digest("hex");
  const responses = await Promise.all([publish(name), publish(source)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 201]);
  const first = responses.find(response => response.status === 201)!;
  const { artifact } = await first.json() as { artifact: RunArtifact };
  assert.equal(artifact.id, expectedId);
  assert.equal(artifact.type, "video");
  assert.equal(artifact.title, name);
  assert.equal(artifact.runId, run.id);
  assert.equal(artifact.sizeBytes, size);
  const retry = responses.find(response => response.status === 200)!;
  assert.equal((await retry.json() as { artifact: RunArtifact }).artifact.id, artifact.id);
  assert.equal(store.listArtifacts(run.id).length, 1);
  await rm(source);

  const content = `${base}/artifacts/${artifact.id}/content?${query}`;
  const head = await fetch(content, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("accept-ranges"), "bytes");
  assert.equal(head.headers.get("content-type"), "video/mp4");
  assert.equal(Number(head.headers.get("content-length")), size);

  const full = await fetch(content);
  assert.equal(full.status, 200);
  assert.equal(Number(full.headers.get("content-length")), size);
  await full.body?.cancel();

  const prefix = await fetch(content, { headers: { Range: "bytes=0-11", Origin: "http://127.0.0.1:4174" } });
  assert.equal(prefix.status, 206);
  assert.equal(prefix.headers.get("content-range"), `bytes 0-11/${size}`);
  assert.deepEqual(Buffer.from(await prefix.arrayBuffer()), header);
  for (const range of ["bytes=-4", `bytes=${size - 4}-`]) {
    const tail = await fetch(content, { headers: { Range: range } });
    assert.equal(tail.status, 206);
    assert.equal(tail.headers.get("content-range"), `bytes ${size - 4}-${size - 1}/${size}`);
    assert.equal(await tail.text(), "tail");
  }
  const invalid = await fetch(content, { headers: { Range: `bytes=${size}-` } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get("content-range"), `bytes */${size}`);
  const legacy = await fetch(`${content}&offset=${size - 4}&limit=2`);
  assert.equal(legacy.status, 206);
  assert.equal(await legacy.text(), "ta");
});

test("publishes an MP4 through an authenticated non-loopback daemon", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "ling-video-authenticated-"));
  const store = createSqliteRunStore(cwd);
  const now = new Date().toISOString();
  const run = store.createRun({ id: "video-authenticated-run", cwd, taskId: "fixture", providerName: "fixture",
    providerModel: "fixture", taskSnapshot: {}, providerSnapshot: {}, requestSnapshot: {}, createdAt: now });
  store.markRunStarted(run.id, now);
  store.markRunSucceeded(run.id, now);
  const daemon = createDaemonServer({ host: "0.0.0.0", port: 0, authToken: "video-auth-token", defaultWorkspaceCwd: cwd }, {
    runner: { async runTask() { assert.fail("publishing a file must not execute a runner"); } },
    storeFactory: () => store,
  });
  t.after(async () => { await daemon.stop(); store.close(); await rm(cwd, { recursive: true, force: true }); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const source = join(cwd, "remote-export.mp4");
  await writeFile(source, Buffer.from([0, 0, 0, 20, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0]));
  const response = await fetch(`${base}/runs/${run.id}/artifacts?cwd=${encodeURIComponent(cwd)}`, {
    method: "POST",
    headers: { Authorization: "Bearer video-auth-token", "Content-Type": "application/json" },
    body: JSON.stringify({ path: "remote-export.mp4" }),
  });
  assert.equal(response.status, 201);
  assert.equal((await response.json() as { artifact: RunArtifact }).artifact.type, "video");
});

function wavFixture(): Buffer {
  const wav = Buffer.alloc(8044);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(8000, 40);
  return wav;
}

test("successful tool exports follow their replies across ordinary, channel and teammate history", async t => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), "ling-reply-export-")));
  const store = createSqliteRunStore(cwd);
  const now = new Date().toISOString();
  const provider = store.createProviderPreset({ kind: "openai-compatible", displayName: "Video fixture",
    providerId: "video-fixture", model: "fixture", api: "openai-completions", baseUrl: "https://fixture.invalid/v1",
    authHeader: false, reasoning: false, capabilities: ["chat"], enabled: true }, now);
  store.recordProviderCheckResult(provider.id, { ok: true, code: "ready", message: "Fixture ready", checkedAt: now });
  store.updateWorkspaceSettings({ defaultProviderPresetId: provider.id }, now);
  const header = Buffer.from([0, 0, 0, 20, 102, 116, 121, 112, 105, 115, 111, 109]);
  await mkdir(join(cwd, "exports"));
  await writeFile(join(cwd, "input.mp4"), header);
  await writeFile(join(cwd, "unconfirmed.mp4"), header);
  let count = 0;
  class ExportRunner extends PiRunnerAdapter {
    override async runTask(options: PiRunnerRunOptions) {
      const index = ++count;
      if (index === 4) {
        const text = "An existing file: unconfirmed.mp4";
        options.onEvent!({ type: "message_end", role: "assistant", text });
        return { taskId: options.task.id, events: [], messages: [{ role: "assistant", content: text }] };
      }
      const clip = `exports/clip-${index}.mp4`;
      const sound = `exports/试听-${index}.wav`;
      const invalid = `exports/invalid-${index}.mp3`;
      const other = `exports/第二 版-${index}.MP4`;
      const stale = `exports/stale-${index}.mp4`;
      const failed = `exports/failed-${index}.mp4`;
      const hidden = `exports/hidden-${index}.mp4`;
      const link = `exports/link-${index}.mp4`;
      const emit = options.onEvent!;
      emit({ type: "turn_start" });
      emit({ type: "tool_start", toolCallId: "export", toolName: "bash",
        args: { command: `ffmpeg -i input.mp4 ${sound} ${invalid} ${clip} "${other}" ${stale} ${hidden} ${link}` } });
      await writeFile(join(cwd, sound), wavFixture());
      await writeFile(join(cwd, invalid), header);
      for (const path of [clip, other, stale, hidden]) await writeFile(join(cwd, path), header);
      if (process.platform !== "win32") await symlink(join(cwd, clip), join(cwd, link));
      emit({ type: "tool_end", toolName: "bash", toolCallId: "export", isError: false, result: { exitCode: 0 } });
      await writeFile(join(cwd, stale), Buffer.concat([header, Buffer.from("changed")]));
      emit({ type: "tool_start", toolCallId: "failed", toolName: "bash", args: { command: `render ${failed}` } });
      await writeFile(join(cwd, failed), header);
      emit({ type: "tool_end", toolName: "bash", toolCallId: "failed", isError: true, result: { exitCode: 1 } });
      const linked = index === 1 ? "影片`" + other + "`。" : "[影片](" + (index === 2 ? other : encodeURI(other)) + ")";
      const text = [
        `[试听](${sound}) ${sound} ${invalid}`,
        "完成：" + linked + " " + join(cwd, clip) + (index === 1 ? " [重复](" + clip + ")" : ""),
        "[" + hidden + "](https://remote.invalid/?file=" + hidden + ") " + hidden + ".bak",
        "input.mp4 unconfirmed.mp4 " + failed + " " + stale + " " + link + " https://remote.invalid/" + hidden,
      ].join("\n");
      emit({ type: "assistant_text_delta", text: text.slice(0, 10) });
      emit({ type: "assistant_text_delta", text: text.slice(10) });
      emit({ type: "message_end", role: "assistant", text });
      emit({ type: "turn_end" });
      return { taskId: options.task.id, events: [], messages: [{ role: "assistant", content: text }] };
    }
  }
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd,
    channels: { autoRoute: false, intentSelector: false, terminalReports: false } },
  { runner: new ExportRunner(), storeFactory: () => store });
  t.after(async () => { await daemon.stop(); await rm(cwd, { recursive: true, force: true }); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address !== "string");
  const url = (path: string) => `http://127.0.0.1:${address.port}/${path}?cwd=${encodeURIComponent(cwd)}`;
  async function send(path: string, body: object) {
    const response = await fetch(url(path + "/stream"), { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, providerPresetId: provider.id }) });
    const text = await response.text();
    assert.equal(response.status, 200, text);
    assert.match(text, /event: done/);
    return text;
  }
  function check(artifacts: readonly RunArtifact[] | undefined, index: number) {
    assert.ok(artifacts);
    const videos = artifacts.filter(artifact => artifact.type === "video");
    assert.deepEqual(videos.map(video => video.title).sort(), [`clip-${index}.mp4`, `第二 版-${index}.MP4`]);
    assert.equal(new Set(videos.map(video => video.runId)).size, 1);
    return videos;
  }
  async function upload(path: string, fileName: string, bytes = wavFixture()) {
    return fetch(url(path), { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName, contentType: "text/plain", contentBase64: bytes.toString("base64") }) });
  }
  async function audioAttachment(path: string) {
    const response = await upload(path, "测试 录音.WAV");
    assert.equal(response.status, 201);
    const { attachment } = await response.json() as { attachment: { id: string; kind: string; fileName: string; contentType: string } };
    assert.equal(attachment.fileName, "测试 录音.WAV");
    assert.equal(attachment.kind, "audio");
    assert.equal(attachment.contentType, "audio/wav");
    const href = url("attachments/" + attachment.id + "/content");
    const partial = await fetch(href, { headers: { Range: "bytes=8-11" } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("content-range"), "bytes 8-11/8044");
    assert.equal(partial.headers.get("x-content-type-options"), "nosniff");
    assert.match(partial.headers.get("content-disposition")!, /filename\*=UTF-8''%/);
    assert.equal(await partial.text(), "WAVE");
    assert.equal((await fetch(href, { headers: { Range: "bytes=9000-" } })).status, 416);
    return attachment.id;
  }
  for (const ext of ["wav", "mp3", "ogg", "webm"]) {
    assert.equal((await upload("conversations/attachments", "invalid." + ext, Buffer.from("<html>"))).status, 400);
  }
  const uploadId = await audioAttachment("conversations/attachments");
  await send("conversations", { message: "Export a movie", attachmentIds: [uploadId] });
  const run = store.listRuns({ limit: 1 })[0]!;
  const videos = check(store.listArtifacts(run.id), 1);
  const confirm = await fetch(url("runs/" + run.id + "/artifacts"), { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: "exports/clip-1.mp4" }) });
  assert.equal(confirm.status, 200);
  await rm(join(cwd, "exports/clip-1.mp4"));
  await rm(join(cwd, "exports/试听-1.wav"));
  const normal = await (await fetch(url("conversations/" + run.threadId))).json() as ConversationDetailResponse;
  check(normal.artifacts, 1);
  const sounds = normal.artifacts.filter(item => item.type === "audio");
  assert.deepEqual(sounds.map(item => item.title), ["试听-1.wav"]);
  const sound = await fetch(url("artifacts/" + sounds[0]!.id + "/content"), { headers: { Range: "bytes=8-11" } });
  assert.equal(sound.status, 206);
  assert.equal(sound.headers.get("content-type"), "audio/wav");
  assert.equal(await sound.text(), "WAVE");
  const saved = videos.find(video => video.title === "clip-1.mp4")!;
  const bytes = await fetch(url("artifacts/" + saved.id + "/content"), { headers: { Range: "bytes=4-7" } });
  assert.equal(bytes.status, 206);
  assert.equal(await bytes.text(), "ftyp");

  const channel = store.createChannel({ name: "Video", status: "active", boundPath: cwd,
    defaultProviderPresetId: provider.id, responseLanguage: "en-US", allowedTools: ["bash"] }, now);
  const channelPath = "channels/" + channel.id;
  const channelAttachment = await audioAttachment(channelPath + "/attachments");
  const channelDone = await send(channelPath + "/turns", { attachmentIds: [channelAttachment], body: "Export a movie", requestAiReply: true, teammateId: "ling_agent" });
  assert.match(channelDone, /"videoArtifacts"/);
  const page = await (await fetch(url(channelPath + "/items"))).json() as ChannelConversationItemPageResponse;
  const decorated = page.decorations.filter(item => item.videoArtifacts);
  assert.equal(decorated.length, 1);
  assert.equal(page.items.find(item => item.id === decorated[0]!.itemId)?.kind, "assistant_message");
  check(decorated[0]!.videoArtifacts, 2);
  assert.deepEqual(decorated[0]!.audioArtifacts?.map(item => item.title), ["试听-2.wav"]);

  const teammate = store.createAiTeammate({ id: "teammate_video", roleKey: "designer", displayName: "Editor",
    description: "Edits videos", modelBindingMode: "fixed", providerPresetId: provider.id, allowedTools: ["bash"],
    approvalProfile: { mode: "none" }, status: "active" }, now);
  const directPath = "teammates/" + teammate.id + "/direct-messages";
  const directAttachment = await audioAttachment("teammates/" + teammate.id + "/direct-attachments");
  const directDone = await send(directPath, { attachmentIds: [directAttachment], body: "Export a movie" });
  assert.match(directDone, /"videoArtifacts"/);
  const direct = await (await fetch(url(directPath))).json() as TeammateDirectMessageListResponse;
  const replies = direct.messages.filter(message => message.videoArtifacts);
  assert.equal(replies.length, 1);
  assert.equal(replies[0]!.authorType, "ai-teammate");
  check(replies[0]!.videoArtifacts, 3);
  assert.deepEqual(replies[0]!.audioArtifacts?.map(item => item.title), ["试听-3.wav"]);

  await send(directPath, { body: "Where is the old video?" });
  const history = async () => (await fetch(url(directPath))).json() as Promise<TeammateDirectMessageListResponse>;
  const old = (await history()).messages.find(message => message.body.includes("unconfirmed.mp4") && message.id !== replies[0]!.id);
  assert.ok(old?.linkedRunId);
  assert.deepEqual(old.videoArtifacts, []);
  assert.equal(old.audioArtifacts, undefined);
  const manual = await fetch(url("runs/" + old.linkedRunId + "/artifacts"), { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: "unconfirmed.mp4" }) });
  assert.equal(manual.status, 201);
  const updated = await history();
  assert.deepEqual(updated.messages.find(message => message.id === old.id)?.videoArtifacts?.map(video => video.title), ["unconfirmed.mp4"]);
  check(updated.messages.find(message => message.id === replies[0]!.id)?.videoArtifacts, 3);
});

test("a script can report a new export on stdout only within the successful call and workspace", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ling-video-script-")));
  const cwd = join(root, "workspace");
  await mkdir(cwd);
  const stores = new RunStoreRegistry(createSqliteRunStore, { trustedWorkspaceRoots: [cwd] });
  t.after(async () => { stores.closeAll(); await rm(root, { recursive: true, force: true }); });
  const store = stores.getStore(cwd);
  const now = new Date().toISOString();
  const run = store.createRun({ id: "video-script", cwd, taskId: "fixture", providerName: "fixture",
    providerModel: "fixture", taskSnapshot: {}, providerSnapshot: {}, requestSnapshot: {}, createdAt: now });
  assert.equal(trackConversationMedia(run, "conversation_run", "system", stores, cwd), undefined);
  const tracker = trackConversationMedia(run, "conversation_run", "local-user", stores, cwd)!;
  store.markRunStarted(run.id, now);
  await mkdir(join(cwd, "exports"));
  const names = ["exports/my video.mp4", "unmentioned.mp4", "stderr.mp4", ".ling-stack/internal.mp4", "../outside.mp4"];
  const header = Buffer.from("0000ftypisom");
  const startedAt = new Date(Date.now() - 1_000).toISOString();
  const call = { toolCallId: "script", toolName: "bash" };
  const runId = run.id;
  tracker.observe({ id: "1", seq: 1, runId, ts: startedAt, type: "tool_start",
    data: { ...call, args: { command: "node export.js" } } });
  for (const name of names) await writeFile(join(cwd, name), header);
  const endedAt = new Date().toISOString();
  const output = (preview: string) => ({ preview, byteCount: Buffer.byteLength(preview), truncated: false });
  const unifiedExec = { status: "succeeded", exitCode: 0, cwd, startedAt, endedAt, durationMs: 1000,
    cancelled: false, timedOut: false, artifacts: [], command: { command: "node export.js" },
    stdout: output("exports/my video.mp4\nunmentioned.mp4\n.ling-stack/internal.mp4\n../outside.mp4"), stderr: output("stderr.mp4") };
  tracker.observe({ id: "2", seq: 2, runId, ts: endedAt, type: "tool_end",
    data: { ...call, isError: false, result: { details: { unifiedExec } } } });
  tracker.observe({ id: "3", seq: 3, runId, ts: endedAt, type: "message_end",
    data: { role: "assistant", text: "exports/my video.mp4\nstderr.mp4 .ling-stack/internal.mp4 ../outside.mp4" } });
  const published: string[] = [];
  const publish = (signal: AbortSignal) => tracker.publish(store, signal, artifact => published.push(artifact.id));
  await publish(new AbortController().signal);
  assert.equal(store.listArtifacts(runId).length, 0);
  store.markRunSucceeded(runId, endedAt);
  await publish(AbortSignal.abort());
  assert.equal(store.listArtifacts(runId).length, 0);
  await publish(new AbortController().signal);
  assert.deepEqual(store.listArtifacts(runId).map(artifact => artifact.title), ["my video.mp4"]);
  assert.equal(published.length, 1);
});
