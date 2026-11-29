import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createSqliteRunStore } from "../dist/index.js";
import { testDatabase } from "./support/sqlite-test-database.ts";

const now = "2026-10-22T12:00:00.000Z";

async function fixture(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), "ling-workflow-completion-transaction-"));
  const store = createSqliteRunStore(cwd);
  t.after(async () => { store.close(); await rm(cwd, { recursive: true, force: true }); });
  const channel = store.createChannel({ name: "Completion transaction QA", boundPath: cwd }, now);
  const workflow = store.createChannelWorkflow({ channelId: channel.id, title: "Original title",
    objective: "Verify transaction ownership", status: "ready", createdBy: "test" }, now);
  return { store, channel, workflow, database: testDatabase(store) };
}

test("workflow completion does not commit the caller's successful transaction", async (t: TestContext) => {
  const f = await fixture(t);
  f.database.exec("BEGIN IMMEDIATE");
  try {
    const updated = f.store.updateChannelWorkflow(f.workflow.id, { status: "succeeded" }, now);
    assert.ok(updated);
    assert.equal(updated.status, "succeeded");
  } finally { f.database.exec("ROLLBACK"); }
  const workflow = f.store.getChannelWorkflow(f.workflow.id);
  assert.ok(workflow);
  assert.equal(workflow.status, "ready");
});

test("workflow write failure preserves the caller's unrelated writes and transaction", async (t: TestContext) => {
  const f = await fixture(t);
  f.database.exec(`CREATE TEMP TRIGGER e6_workflow_write_failure BEFORE UPDATE ON channel_workflows
    BEGIN SELECT RAISE(ABORT,'e6_workflow_write_failure'); END`);
  f.database.exec("BEGIN IMMEDIATE");
  try {
    f.database.prepare("UPDATE channels SET name='caller-marker' WHERE id=?").run(f.channel.id);
    assert.throws(() => f.store.updateChannelWorkflow(f.workflow.id, { status: "succeeded" }, now), /e6_workflow_write_failure/);
    const channel = f.store.getChannel(f.channel.id);
    const workflow = f.store.getChannelWorkflow(f.workflow.id);
    assert.ok(channel);
    assert.ok(workflow);
    assert.equal(channel.name, "caller-marker");
    assert.equal(workflow.status, "ready");
    f.database.exec("COMMIT");
  } catch (error) { f.database.exec("ROLLBACK"); throw error; }
  const channel = f.store.getChannel(f.channel.id);
  assert.ok(channel);
  assert.equal(channel.name, "caller-marker");
});
