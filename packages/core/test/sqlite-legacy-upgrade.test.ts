import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { createSqliteRunStore, DEFAULT_WORKSPACE_ID } from "../dist/index.js";
import { testDatabase } from "./support/sqlite-test-database.ts";

const now = "2026-10-01T00:00:00.000Z";

async function fixture(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), "ling-legacy-upgrade-"));
  const store = createSqliteRunStore(cwd);
  t.after(async () => {
    if (testDatabase(store).isOpen) store.close();
    await rm(cwd, { recursive: true, force: true });
  });
  return { cwd, store };
}

test("startup restores a missing archived automation thread from its definition", async t => {
  const { cwd, store } = await fixture(t);
  const thread = store.createLingThread({ kind: "automation", title: "Archived check", objective: "Check status" }, now);
  const definition = store.createAutomationDefinition({
    threadId: thread.id, title: thread.title, kind: "custom_prompt", status: "archived", trigger: { type: "manual" },
    target: { scope: "workspace", workspaceId: DEFAULT_WORKSPACE_ID, cwd },
    promptTemplate: { templateVersion: 1, promptMarkdown: thread.objective, contextSelectors: [] },
    executionPolicy: {}, outputPolicy: { destinations: [{ type: "automation_thread" }], artifactFormat: "markdown" },
  }, now);
  const database = testDatabase(store);
  database.exec("PRAGMA foreign_keys=OFF");
  database.prepare("DELETE FROM ling_threads WHERE id=?").run(thread.id);
  assert.equal(database.prepare("PRAGMA foreign_key_check(automation_definitions)").all().length, 1);
  store.close();

  for (let attempt = 0; attempt < 2; attempt++) {
    const reopened = createSqliteRunStore(cwd);
    try {
      assert.deepEqual(reopened.getAutomationDefinition(definition.id), definition);
      const restored = reopened.getLingThread(thread.id);
      assert.equal(restored?.status, "archived");
      assert.equal(restored?.archivedAt, now);
      assert.equal(restored?.kind, "automation");
      assert.equal(restored?.title, thread.title);
      assert.equal(restored?.objective, thread.objective);
      assert.deepEqual(testDatabase(reopened).prepare("PRAGMA foreign_key_check").all(), []);
    } finally { reopened.close(); }
  }
});

test("startup repairs missing plugin package fields even when 143 records compaction recovery", async t => {
  const { cwd, store } = await fixture(t);
  const database = testDatabase(store);
  database.exec(`
    ALTER TABLE managed_plugin_packages DROP COLUMN artifact_id;
    ALTER TABLE managed_plugin_packages DROP COLUMN platform;
    ALTER TABLE managed_plugin_packages DROP COLUMN source_url;
    ALTER TABLE managed_plugin_packages DROP COLUMN catalog_version;
    ALTER TABLE managed_plugin_packages DROP COLUMN previous_version;
    UPDATE schema_migrations SET name='create_runtime_compaction_recovery_evidence' WHERE version=143;
  `);
  database.prepare(`INSERT INTO managed_plugin_packages (plugin_id, source_kind, version, status, cache_ref, arch,
    manifest_json, installed_at, updated_at) VALUES ('official:pdf-documents','official-remote','0.1.0','installed',
    'official-remote/pdf-documents', 'arm64', '{}', ?, ?)`).run(now, now);
  const marker = database.prepare("SELECT * FROM schema_migrations WHERE version=143").get();
  assert.equal(marker?.name, "create_runtime_compaction_recovery_evidence");
  store.close();

  const reopened = createSqliteRunStore(cwd);
  try {
    const plugin = reopened.getManagedPluginPackage("official:pdf-documents");
    assert.equal(plugin?.status, "installed");
    assert.equal(plugin?.version, "0.1.0");
    assert.equal(plugin?.arch, "arm64");
    assert.equal(plugin?.installedAt, now);
    assert.deepEqual(testDatabase(reopened).prepare("SELECT * FROM schema_migrations WHERE version=143").get(), marker);
  } finally { reopened.close(); }
});

for (const hasHistory of [false, true]) {
  test(`startup ${hasHistory ? "preserves populated legacy delegation history on refusal" : "upgrades empty 139 delegation tables and reopens"}`, async t => {
    const { cwd, store } = await fixture(t);
    const path = store.paths.databasePath;
    const database = testDatabase(store);
    const table = database.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name=?");
    const steps = table.get("delegation_steps")?.sql;
    const messages = table.get("delegation_messages")?.sql;
    assert.ok(typeof steps === "string" && typeof messages === "string");
    const legacySteps = steps
      .replace("idempotency_key TEXT", `consumed_token_count INTEGER NOT NULL DEFAULT 0,
        consumed_cost_micros INTEGER NOT NULL DEFAULT 0, consumed_wall_time_ms INTEGER NOT NULL DEFAULT 0,
        budget_settled_at TEXT, idempotency_key TEXT`)
      .replace("FOREIGN KEY(root_run_id) REFERENCES run_sessions(id)", "FOREIGN KEY(root_run_id) REFERENCES delegation_roots(root_run_id)");
    database.exec(`PRAGMA foreign_keys=OFF;
      DROP TABLE delegation_messages;
      DROP TABLE delegation_steps;
      CREATE TABLE delegation_roots (root_run_id TEXT PRIMARY KEY);
      CREATE TABLE delegation_operations (id TEXT PRIMARY KEY, delegation_step_id TEXT REFERENCES delegation_steps(id));
      CREATE TABLE delegation_message_deliveries (id TEXT PRIMARY KEY, delegation_message_id TEXT REFERENCES delegation_messages(id));
      ${legacySteps}; ${messages};
      DELETE FROM schema_migrations WHERE version=154;
    `);
    database.prepare("INSERT INTO schema_migrations VALUES (139, 'create_delegation_tree', ?)").run(now);
    if (hasHistory) database.exec("INSERT INTO delegation_roots VALUES ('retained-root')");
    store.close();

    if (hasHistory) {
      assert.throws(() => createSqliteRunStore(cwd), /populated historical development schema/u);
      const legacy = new DatabaseSync(path, { readOnly: true });
      try {
        assert.equal(legacy.prepare("SELECT root_run_id FROM delegation_roots").get()?.root_run_id, "retained-root");
        assert.equal(legacy.prepare("SELECT 1 FROM schema_migrations WHERE version=154").get(), undefined);
      } finally { legacy.close(); }
      return;
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      const reopened = createSqliteRunStore(cwd);
      try {
        const migrated = testDatabase(reopened);
        assert.equal(migrated.prepare("SELECT name FROM schema_migrations WHERE version=139").get()?.name, "create_delegation_tree");
        assert.equal(migrated.prepare("SELECT name FROM schema_migrations WHERE version=154").get()?.name, "create_delegation_tree_v1");
        assert.equal(migrated.prepare("SELECT 1 FROM delegation_steps LIMIT 1").get(), undefined);
        assert.deepEqual(migrated.prepare("PRAGMA foreign_key_check").all(), []);
      } finally { reopened.close(); }
    }
  });
}
