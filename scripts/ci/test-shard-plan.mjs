import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadDaemonTestPlatforms } from "./daemon-test-platforms.mjs";
import { DAEMON_DEPENDENCY_TEST_FILENAMES } from "./dependency-security.mjs";
import { deviceSuiteFiles, deviceTestPackages } from "./device-test-profile.mjs";
import { daemonBabelParserProfile, daemonBabelParserTestFiles, providerTemplateProfile, providerTemplateTestFiles,
  terminalReportTestFiles } from "./test-file-profiles.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const daemonSuite = { packageName: "@ling-stack/daemon", cwd: join(root, "packages/daemon"), platform: "darwin", shardCount: 4, concurrency: 3,
    excluded: DAEMON_DEPENDENCY_TEST_FILENAMES,
    // Keep explicit hosted-runner allowances for high-cost workflow fixtures.
    // Split channel files use the ordinary five-minute watchdog and workers.
    fileTimeouts: {
      "test/recovery-discovery-fair-scan.test.mjs": 600_000,
      "test/workflow-candidate-validation.test.mjs": 600_000,
      "test/workflow-conflict-recovery.test.mjs": 600_000,
      "test/workflow-integration-candidate.test.mjs": 600_000,
      "test/workflow-isolated-parallel-integration.test.mjs": 600_000,
      "test/workflow-merge-approval.test.mjs": 600_000,
      "test/workflow-merge-apply.test.mjs": 900_000,
      "test/workflow-worktree-cleanup.test.mjs": 600_000,
      "test/workflow-worktree-cleanup-store.test.mjs": 600_000,
    },
    // Run resource-intensive and timing-sensitive process fixtures in isolation
    // before the ordinary queue on their assigned shard.
    exclusive: ["test/acp-journaled-lifecycle.test.mjs", "test/acp-kimi-host-read.test.mjs", "test/acp-kimi-host-terminal.test.mjs",
      "test/delegation-production-tool-surface.test.mjs", "test/engine-lifecycle.test.mjs",
      "test/keychain-bounded-read.test.mjs", "test/kimi-owned-execution.test.mjs", "test/mcp-host-operation.test.mjs",
      "test/signal-shutdown.regression-3.test.mjs",
      "test/workflow-conflict-recovery.test.mjs", "test/workflow-isolated-delivery-integration.test.mjs",
      "test/workflow-isolated-parallel-integration.test.mjs", "test/workflow-isolation-terminal-report.test.mjs",
      "test/workflow-repository-fence.test.mjs"] };
export const testSuites = {
  core: {
    packageName: "@ling-stack/core", cwd: join(root, "packages/core"), platform: "linux", shardCount: 8, concurrency: 2, excluded: [],
    // Database migration suites can exceed five minutes under hosted Linux disk contention.
    fileTimeouts: { "test/runtime-host-capacity-migration.test.ts": 600_000,
      "test/runtime-run-queue-migration.test.ts": 600_000 },
    // These migration suites apply SQLite schema changes across many isolated
    // databases and contend for disk with other workers on hosted Linux.
    exclusive: ["test/runtime-delegation-capacity-admission-migration.test.ts", "test/runtime-host-capacity-migration.test.ts"],
  },
  daemon: daemonSuite,
  "daemon-linux": { ...daemonSuite, platform: "linux", shardCount: 8, concurrency: 2 },
};

export async function discoverTestFiles(cwd, excluded = []) {
  return (await readdir(join(cwd, "test"))).filter(file => /\.test\.(?:mjs|ts)$/u.test(file) && !excluded.includes(file))
    .sort().map(file => `test/${file}`);
}

export async function discoverSuiteFiles(config, testProfile) {
  const discovered = await discoverTestFiles(config.cwd, config.excluded);
  const files = config.packageName === "@ling-stack/daemon"
    ? (await loadDaemonTestPlatforms(discovered))[config.platform] : discovered;
  if (testProfile === undefined
    || testProfile === daemonBabelParserProfile && config.packageName !== "@ling-stack/daemon"
    || testProfile === providerTemplateProfile && config.packageName !== "@ling-stack/core") return files;

  const focused = testProfile === "device"
    ? config.packageName === "@ling-stack/core" ? deviceSuiteFiles.core
      : config.packageName === "@ling-stack/daemon" && config.platform === "linux" ? deviceSuiteFiles["daemon-linux"] : undefined
    : testProfile === "terminal-report" && config.packageName === "@ling-stack/core" ? terminalReportTestFiles
    : testProfile === providerTemplateProfile && config.packageName === "@ling-stack/core" ? providerTemplateTestFiles
    : testProfile === daemonBabelParserProfile && config.platform === "linux" ? daemonBabelParserTestFiles : undefined;
  if (!focused || focused.some(file => !files.includes(file))) {
    throw new Error(`Invalid ${testProfile} test selection for ${config.packageName} on ${config.platform}`);
  }
  return [...focused].sort();
}

/** Timing hints only change placement, never discovery, coverage or deadlines. */
export function estimateTestWeight(file, { cwd = testSuites.daemon.cwd, timings = {} } = {}) {
  const measured = timings[file];
  if (Number.isFinite(measured) && measured > 0 && measured <= 3_600_000) return measured / 1000;
  const floor = /(?:integration|computer-use|remote|channel|workflow|workspace|media|mcp|runner|runtime)/iu.test(file)
    ? 3 : /(?:storage|conversation|startup|provider|terminal|skill|cua|office)/iu.test(file) ? 2 : 1;
  try { return Math.max(floor, Math.ceil(statSync(resolve(cwd, file)).size / 1024)); }
  catch (error) { if (error.code !== "ENOENT") throw error; return floor; }
}

/**
 * @param {string[]} files
 * @param {number} shardCount
 * @param {{ cwd?: string, timings?: Record<string, number>, exclusive?: string[], concurrency?: number }} [options]
 */
export function assignTestShards(files, shardCount, options = {}) {
  if (!Number.isInteger(shardCount) || shardCount < 1) throw new RangeError("shardCount must be a positive integer");
  const concurrency = options.concurrency ?? 1;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new RangeError("concurrency must be a positive integer");
  const buckets = Array.from({ length: shardCount }, () => ({ files: [], weight: 0 }));
  // Exclusive files occupy the whole runner; ordinary files use one worker.
  const weighted = [...new Set(files)].map(file => ({ file, weight: estimateTestWeight(file, options)
    * (options.exclusive?.includes(file) ? concurrency : 1) }))
    .sort((a, b) => b.weight - a.weight || a.file.localeCompare(b.file));
  for (const item of weighted) {
    let target = 0;
    for (let index = 1; index < buckets.length; index += 1) {
      if (buckets[index].weight < buckets[target].weight) target = index;
    }
    buckets[target].files.push(item.file);
    buckets[target].weight += item.weight;
  }
  return buckets.map(bucket => ({ ...bucket, files: bucket.files.sort() }));
}

export async function loadTimingHints(path) {
  try {
    const hints = JSON.parse(await readFile(path, "utf8"));
    if (hints.version !== 1 || !hints.suites || typeof hints.suites !== "object") throw new Error("unsupported timing schema");
    return hints;
  } catch (error) {
    if (error.code !== "ENOENT") console.warn(`Ignoring unusable CI timing hints: ${error.message}`);
    return { version: 1, suites: {} };
  }
}

/**
 * @param {string[]} packages
 * @param {{timings?: {suites: Record<string, {platform: string, durationsMs: Record<string, number>}>}, daemonPlatforms?: string[], testProfile?: string}} [options]
 */
export async function createTestPlan(packages, { timings = { suites: {} }, daemonPlatforms, testProfile } = {}) {
  if (!Array.isArray(packages) || packages.some(name => typeof name !== "string")) throw new TypeError("packages must be a string array");
  const selectedDaemonPlatforms = normalizeDaemonPlatforms(daemonPlatforms, packages.includes("@ling-stack/daemon"));
  if (testProfile !== undefined && (testProfile === "device"
    && (!packages.includes("@ling-stack/core") || !packages.includes("@ling-stack/daemon")
      || packages.some(name => !deviceTestPackages.includes(name)) || selectedDaemonPlatforms.join() !== "linux")
    || testProfile === "terminal-report"
      && (JSON.stringify(packages) !== JSON.stringify(["@ling-stack/core"]) || selectedDaemonPlatforms.length !== 0)
    || testProfile === providerTemplateProfile
      && JSON.stringify(packages) !== JSON.stringify(["@ling-stack/core"])
    || testProfile === daemonBabelParserProfile
      && (!packages.includes("@ling-stack/daemon") || selectedDaemonPlatforms.join() !== "linux")
    || !["device", "terminal-report", providerTemplateProfile, daemonBabelParserProfile].includes(testProfile))) {
    throw new Error(`Invalid ${testProfile} test plan scope`);
  }
  // Combined Core/Linux-Daemon runs reserve the runner-capacity layout used by
  // the full matrix. A Darwin-only Daemon plan keeps Core at its isolated count.
  const combined = packages.includes("@ling-stack/core") && selectedDaemonPlatforms.includes("linux");
  /** @type {Record<string, { platform: string, files: string[], shardCount: number, concurrency: number,
   * timings: Record<string, number>, shards: ReturnType<typeof assignTestShards> }>} */
  const suites = {};
  for (const [name, config] of Object.entries(testSuites)) {
    if (!packages.includes(config.packageName)) continue;
    if (name === "daemon" && !selectedDaemonPlatforms.includes("darwin")) continue;
    if (name === "daemon-linux" && !selectedDaemonPlatforms.includes("linux")) continue;
    const focused = ["device", "terminal-report", providerTemplateProfile].includes(testProfile)
      || testProfile === daemonBabelParserProfile && name === "daemon-linux";
    const shardCount = focused ? 1 : combined && name === "core" ? 5
      : combined && name === "daemon-linux" ? 6 : config.shardCount;
    const files = await discoverSuiteFiles(config, testProfile);
    if (files.length === 0) throw new Error(`No tests discovered for ${name}`);
    const hints = timings.suites?.[name];
    const durations = hints?.platform === config.platform ? hints.durationsMs : {};
    suites[name] = { platform: config.platform, files, shardCount, concurrency: config.concurrency, timings: durations ?? {},
      shards: assignTestShards(files, shardCount, { ...config, timings: durations ?? {} }) };
  }
  const shardedPackages = Object.values(testSuites).map(config => config.packageName);
  return { version: 1, ...(testProfile === undefined ? {} : { testProfile }), suites, daemonMatrix: { include: Object.entries(suites)
    .filter(([name]) => name.startsWith("daemon"))
    .flatMap(([suite, config]) => Array.from({ length: config.shardCount }, (_, shard) => ({
      suite, shard, runner: config.platform === "darwin" ? "macos-26" : "ubuntu-latest",
      shardCount: config.shardCount, concurrency: config.concurrency,
    }))) }, unitMatrix: { include: [
    ...(packages.some(name => !shardedPackages.includes(name)) ? [{ suite: "packages", shard: 0 }] : []),
    ...Array.from({ length: suites.core?.shardCount ?? 0 }, (_, shard) => ({ suite: "core", shard,
      shardCount: suites.core.shardCount, concurrency: suites.core.concurrency })),
  ] } };
}

/** @param {unknown} value @param {boolean} daemonSelected @returns {string[]} */
function normalizeDaemonPlatforms(value, daemonSelected) {
  if (value === undefined) return daemonSelected ? ["linux", "darwin"] : [];
  if (!Array.isArray(value) || value.some(platform => platform !== "linux" && platform !== "darwin")) {
    throw new TypeError("daemonPlatforms must contain only linux or darwin");
  }
  const selected = ["linux", "darwin"].filter(platform => value.includes(platform));
  if (daemonSelected && selected.length === 0) throw new Error("daemonPlatforms cannot be empty when Daemon is selected");
  return selected;
}

export function assertSuiteCoverage(suite, discovered) {
  const assigned = suite?.shards?.flatMap(bucket => bucket.files);
  const expected = [...discovered].sort();
  if (!Array.isArray(assigned) || suite.shards.length !== suite.shardCount
    || JSON.stringify([...assigned].sort()) !== JSON.stringify(expected)
    || JSON.stringify(suite.files) !== JSON.stringify(expected)
    || new Set(assigned).size !== assigned.length) {
    throw new Error("test_plan_coverage_mismatch: every discovered file must be assigned exactly once");
  }
}

/** The aggregate gate checks reports against the immutable plan before saving hints. */
export function mergeTestReports(plan, reports) {
  if (plan.version !== 1) throw new Error("Unsupported test plan version");
  const expected = new Map();
  for (const [name, suite] of Object.entries(plan.suites)) {
    assertSuiteCoverage(suite, suite.files);
    suite.shards.forEach((bucket, shard) => expected.set(`${name}-${shard}`, { name, suite, bucket, shard }));
  }
  const hints = { version: 1, suites: {} };
  for (const report of reports) {
    const key = `${report.suite}-${report.shard}`;
    const entry = expected.get(key);
    if (!entry || report.version !== 1 || report.complete !== true || report.shardCount !== entry.suite.shardCount
      || report.platform !== entry.suite.platform) throw new Error(`Invalid, duplicate or incomplete test report: ${key}`);
    const files = report.results?.map(result => result.file).sort();
    if (JSON.stringify(files) !== JSON.stringify(entry.bucket.files)) throw new Error(`test_report_coverage_mismatch: ${key}`);
    for (const result of report.results) {
      if (result.status !== "passed" || !Number.isFinite(result.durationMs) || result.durationMs <= 0) {
        throw new Error(`Unsuccessful test report: ${key} ${result.file} ${result.status}`);
      }
    }
    hints.suites[entry.name] ??= { platform: entry.suite.platform, durationsMs: {} };
    Object.assign(hints.suites[entry.name].durationsMs, Object.fromEntries(report.results.map(result => [result.file, result.durationMs])));
    expected.delete(key);
  }
  if (expected.size > 0) throw new Error(`Missing test reports: ${[...expected.keys()].join(", ")}`);
  return hints;
}

export function parseArguments(argv, allowed) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const [key, ...rest] = argv[index].split("=");
    if (!allowed.includes(key) || Object.hasOwn(args, key)) throw new Error(`Unknown or duplicate argument: ${key}`);
    const value = rest.length ? rest.join("=") : argv[++index];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${key}`);
    args[key] = value;
  }
  return args;
}

async function main() {
  const args = parseArguments(process.argv.slice(2), ["--scope", "--packages", "--daemon-platforms", "--timings", "--output", "--plan", "--reports"]);
  let result;
  if (args["--reports"]) {
    const plan = JSON.parse(await readFile(args["--plan"], "utf8"));
    const directory = args["--reports"];
    const files = (await readdir(directory)).filter(file => file.endsWith(".json")).sort();
    const reports = await Promise.all(files.map(async file => JSON.parse(await readFile(join(directory, file), "utf8"))));
    result = mergeTestReports(plan, reports);
    console.log(`Verified complete test coverage for ${Object.keys(plan.suites).join(", ")}.`);
  } else {
    if (args["--scope"] && (args["--packages"] || args["--daemon-platforms"])) {
      throw new Error("--scope already specifies packages and Daemon platforms");
    }
    const scope = args["--scope"] ? JSON.parse(await readFile(args["--scope"], "utf8")) : {
      testPackages: JSON.parse(args["--packages"]),
      daemonPlatforms: args["--daemon-platforms"] ? JSON.parse(args["--daemon-platforms"]) : undefined,
    };
    result = await createTestPlan(scope.testPackages, {
      daemonPlatforms: scope.daemonPlatforms,
      testProfile: scope.testProfile,
      timings: args["--timings"] ? await loadTimingHints(args["--timings"]) : undefined,
    });
    console.log(JSON.stringify(result.unitMatrix));
  }
  if (!args["--output"]) throw new Error("--output is required");
  await mkdir(dirname(resolve(args["--output"])), { recursive: true });
  await writeFile(args["--output"], `${JSON.stringify(result, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { await main(); } catch (error) { console.error(error); process.exitCode = 1; }
}
