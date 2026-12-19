type StartupEvent = {
  event: string;
  baseUrl?: string;
  pid?: number;
  code?: number | null;
  error?: string;
};

/** Require a packaged Daemon failure after resource bootstrap and before health readiness. */
export function verifyMigrationFailure(baseUrl: string, exitCode: number | null, events: readonly StartupEvent[]) {
  const spawn = events.findIndex(entry => entry.event === "daemon.spawned");
  const daemonPid = events[spawn]?.pid;
  const resources = events.findIndex(entry => entry.event === "daemon.resources_ready" && entry.pid === daemonPid);
  const exit = events.findIndex(entry => entry.event === "daemon.exited");
  const failure = events.findIndex(entry => entry.event === "app.startup_failed"
    && entry.error?.split("\n", 1)[0]?.endsWith(`daemon_child_exited_before_ready: ${baseUrl}`));
  if (exitCode !== 1 || events[spawn]?.baseUrl !== baseUrl
    || daemonPid === undefined || !Number.isSafeInteger(daemonPid) || daemonPid <= 0
    || !(spawn < resources && resources < exit && exit < failure)
    || events[exit].code !== 1 || events.some(entry => entry.event === "daemon.ready")
    || events.filter(entry => entry.event === "daemon.spawned").length !== 1) {
    throw new Error("packaged_migration_failure_not_observed");
  }
  return { processExited: true, exitCode, daemonPid, daemonExitCode: events[exit].code };
}
