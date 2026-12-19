import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyMigrationFailure } from "./support/packaged-continuity-startup.ts";

const baseUrl = "http://127.0.0.1:5100";
const spawn = { event: "daemon.spawned", baseUrl, pid: 102 };
const resources = { event: "daemon.resources_ready", pid: spawn.pid };
const exit = { event: "daemon.exited", code: 1 };
const failure = {
  event: "app.startup_failed",
  error: `DesktopDaemonLifecycleError: daemon_child_exited_before_ready: ${baseUrl}\n    at ensureStartedInternal`,
};
const events = [spawn, resources, exit, failure];

test("the invalid migration launch reports both exits after packaged resources were ready", () => {
  assert.deepEqual(verifyMigrationFailure(baseUrl, 1, events), {
    processExited: true, exitCode: 1, daemonPid: spawn.pid, daemonExitCode: 1,
  });
});

test("a healthy launch, unrelated failure or termination cannot prove migration rollback", () => {
  for (const code of [0, null]) {
    assert.throws(() => verifyMigrationFailure(baseUrl, code, events), /packaged_migration_failure_not_observed/u);
  }
  for (const other of [
    [], [spawn, exit, failure], [spawn, exit, resources, failure],
    [spawn, resources, { event: "daemon.ready" }, exit, failure],
    [spawn, resources, { ...exit, code: 0 }, failure],
    [spawn, { ...resources, pid: 103 }, exit, failure],
    [spawn, resources, exit, { ...failure, error: "daemon_start_timeout" }],
    [spawn, resources, exit, { ...failure, error: failure.error.replace(baseUrl, baseUrl + "1") }],
    [spawn, resources, spawn, exit, failure],
  ]) {
    assert.throws(() => verifyMigrationFailure(baseUrl, 1, other), /packaged_migration_failure_not_observed/u);
  }
});
