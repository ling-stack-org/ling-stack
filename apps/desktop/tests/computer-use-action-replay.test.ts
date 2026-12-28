import assert from "node:assert/strict";
import test from "node:test";
import type { ComputerUsePreviewEvent, ComputerUsePreviewProjection } from "@ling-stack/contracts";

const { DaemonComputerUseProjectionClient }: typeof import("../main/computer-use/daemon-projection-client.js") =
  await import(new URL("../dist/main/computer-use/daemon-projection-client.js", import.meta.url).href);

test("Desktop reconnect replays the action before terminal state, excluding private data", { timeout: 3000 }, async () => {
  const stamp = new Date().toISOString();
  const initial: ComputerUsePreviewProjection = { sessionId: "s", conversationId: "c", status: "running",
    target: { kind: "window", displayName: "App" }, startedAt: stamp, updatedAt: stamp };
  const active = { ...initial, lastAction: { schemaVersion: 1, actionId: "action1", auditId: "audit1",
    accepted: true, verification: "unverified", snapshot: { tree: "sensitive" } } };
  const terminal = { ...active, status: "succeeded", terminalAt: stamp };
  const events = [active, terminal].map((projection, i) => ({
    seq: i + 2, kind: "upsert", sessionId: "s", projection, occurredAt: stamp,
  }));
  let reads = 0;
  const received: ComputerUsePreviewEvent[] = [];
  const client = new DaemonComputerUseProjectionClient("/cwd", "http://daemon.test", async () => {}, async input => {
    const url = new URL(String(input));
    if (url.pathname === "/computer-use/snapshot") return Response.json(++reads === 1
      ? { cwd: "/cwd", latestSeq: 1, projections: [initial] }
      : { cwd: "/cwd", latestSeq: 3, projections: [terminal] });
    if (url.pathname === "/computer-use/events" && url.searchParams.get("afterSeq") === "1") {
      return Response.json({ cwd: "/cwd", latestSeq: 3, afterSeq: 1, events });
    }
    return new Response("");
  });
  await new Promise<void>(resolve => {
    const sub = client.subscribe(event => {
      received.push(event);
      if (event.projection?.terminalAt) { sub.close(); resolve(); }
    });
  });
  assert.deepEqual(received.map(e => [e.seq, e.projection?.status, e.projection?.lastAction?.actionId]),
    [[1, "running", undefined], [2, "running", "action1"], [3, "succeeded", "action1"]]);
  assert.doesNotMatch(JSON.stringify(received), /sensitive|snapshot/);
});
