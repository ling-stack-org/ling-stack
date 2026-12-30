#!/usr/bin/env node

import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const EDGE_RUNTIME_RELEASE_SCHEMA = "ling.edge-runtime.release.v1";
export const EDGE_RUNTIME_ENTRYPOINT = "packages/daemon/dist/cli.js";
export const EDGE_RUNTIME_MODULE = "packages/daemon/dist/edge-runtime-cli.js";
const DAEMON_PACKAGE = "packages/daemon/package.json";
const EDGE_RUNTIME_SOURCE = "packages/daemon/src/edge-runtime-cli.ts";
const DEFAULT_MANIFEST = "packages/daemon/dist/edge-runtime-release-manifest.json";
const SHA256 = /^[a-f0-9]{64}$/u;
const EDGE_RUNTIME_ARGS = ["edge-runtime", "run", "--config", "<config-file>"];

function fail(message) {
  throw new Error(`edge_runtime_release_${message}`);
}

function parseArgs(argv) {
  const values = { command: "build", root: process.cwd(), out: undefined, platform: "linux", arch: process.arch };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--") continue;
    if (argument === "verify") {
      values.command = "verify";
      continue;
    }
    if (!argument.startsWith("--")) fail(`unknown_argument:${argument}`);
    const [name, inline] = argument.slice(2).split("=", 2);
    const value = inline ?? argv[++index];
    if (typeof value !== "string" || value.length === 0) fail(`missing_value:${name}`);
    if (name === "root") values.root = value;
    else if (name === "out") values.out = value;
    else if (name === "platform") values.platform = value;
    else if (name === "arch") values.arch = value;
    else fail(`unknown_option:${name}`);
  }
  return values;
}

function resolveInside(root, path) {
  if (isAbsolute(path)) fail(`absolute_path:${path}`);
  const absolute = resolve(root, path);
  const rootPath = resolve(root) + sep;
  if (!absolute.startsWith(rootPath)) fail(`path_escape:${path}`);
  return absolute;
}

async function readJson(root, path) {
  const absolute = resolveInside(root, path);
  let value;
  try {
    value = JSON.parse(await readFile(absolute, "utf8"));
  } catch (error) {
    fail(`invalid_json:${path}:${error instanceof Error ? error.message : String(error)}`);
  }
  return value;
}

function assertPackage(packageJson, rootPackage) {
  if (!packageJson || typeof packageJson !== "object" || Array.isArray(packageJson)) fail("daemon_package_missing");
  if (packageJson.name !== "@ling-stack/daemon") fail("daemon_package_name");
  if (typeof packageJson.version !== "string" || packageJson.version.length === 0) fail("daemon_package_version");
  const entrypoint = packageJson.bin?.["ling-stack-daemon"];
  if (entrypoint !== "./dist/cli.js") fail("daemon_bin_entrypoint");
  const nodeEngine = packageJson.engines?.node ?? rootPackage?.engines?.node;
  if (typeof nodeEngine !== "string" || nodeEngine.length === 0) fail("node_engine_missing");
  return { version: packageJson.version, nodeEngine };
}

function assertNodeEntrypoint(entrypointBytes, moduleBytes) {
  const entrypoint = entrypointBytes.toString("utf8");
  const module = moduleBytes.toString("utf8");
  if (!entrypoint.startsWith("#!/usr/bin/env node\n")) fail("entrypoint_not_node");
  if (!entrypoint.includes('process.argv[2] === "edge-runtime"')) fail("entrypoint_edge_command_missing");
  if (!entrypoint.includes('import("./edge-runtime-cli.js")')) fail("entrypoint_edge_module_missing");
  if (!module.includes("export async function runEdgeRuntimeCli")) fail("edge_module_export_missing");
}

async function fileRecord(root, path) {
  const absolute = resolveInside(root, path);
  let bytes;
  let metadata;
  try {
    [bytes, metadata] = await Promise.all([readFile(absolute), stat(absolute)]);
  } catch (error) {
    fail(`artifact_missing:${path}:${error instanceof Error ? error.message : String(error)}`);
  }
  if (!metadata.isFile()) fail(`artifact_not_file:${path}`);
  return { path, size: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") };
}

function canonicalManifest(manifest) {
  return JSON.stringify(manifest, null, 2) + "\n";
}

/** @param {{root?: string, out?: string, platform?: string, arch?: string}} [options] */
export async function buildEdgeRuntimeReleaseManifest({ root = process.cwd(), out, platform = "linux", arch = process.arch } = {}) {
  const repositoryRoot = resolve(root);
  if (platform !== "linux") fail(`unsupported_platform:${platform}`);
  if (typeof arch !== "string" || !/^[A-Za-z0-9_.-]+$/u.test(arch)) fail("invalid_arch");
  const [packageJson, rootPackage] = await Promise.all([
    readJson(repositoryRoot, DAEMON_PACKAGE),
    readJson(repositoryRoot, "package.json"),
  ]);
  const packageInfo = assertPackage(packageJson, rootPackage);
  const entrypointPath = resolveInside(repositoryRoot, EDGE_RUNTIME_ENTRYPOINT);
  const modulePath = resolveInside(repositoryRoot, EDGE_RUNTIME_MODULE);
  const [entrypointBytes, moduleBytes] = await Promise.all([readFile(entrypointPath), readFile(modulePath)]).catch(error => {
    fail(`build_output_missing:${error instanceof Error ? error.message : String(error)}`);
  });
  assertNodeEntrypoint(entrypointBytes, moduleBytes);
  const files = await Promise.all([
    fileRecord(repositoryRoot, DAEMON_PACKAGE),
    fileRecord(repositoryRoot, EDGE_RUNTIME_ENTRYPOINT),
    fileRecord(repositoryRoot, EDGE_RUNTIME_MODULE),
    fileRecord(repositoryRoot, EDGE_RUNTIME_SOURCE),
  ]);
  const manifest = {
    schema: EDGE_RUNTIME_RELEASE_SCHEMA,
    artifact: "ling-edge-runtime",
    version: packageInfo.version,
    target: { os: "linux", arch },
    runtime: {
      kind: "node",
      engine: packageInfo.nodeEngine,
      nativeBinary: false,
      network: "coordinator-configured",
    },
    entrypoint: {
      command: "node",
      script: EDGE_RUNTIME_ENTRYPOINT,
      args: EDGE_RUNTIME_ARGS,
      module: EDGE_RUNTIME_MODULE,
    },
    files,
    acceptance: {
      source: "local-build",
      physicalHardware: false,
      crossNetwork: false,
      nativePackaging: false,
    },
  };
  if (out !== undefined) {
    const outputPath = isAbsolute(out) ? resolve(out) : resolve(repositoryRoot, out);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, canonicalManifest(manifest), { flag: "w", mode: 0o644 });
  }
  return manifest;
}

export async function verifyEdgeRuntimeReleaseManifest(manifestPath, { root = process.cwd() } = {}) {
  const repositoryRoot = resolve(root);
  const absoluteManifest = isAbsolute(manifestPath) ? resolve(manifestPath) : resolve(repositoryRoot, manifestPath);
  let manifest;
  try {
    manifest = JSON.parse(await readFile(absoluteManifest, "utf8"));
  } catch (error) {
    fail(`manifest_invalid:${error instanceof Error ? error.message : String(error)}`);
  }
  const [packageJson, rootPackage] = await Promise.all([
    readJson(repositoryRoot, DAEMON_PACKAGE),
    readJson(repositoryRoot, "package.json"),
  ]);
  const packageInfo = assertPackage(packageJson, rootPackage);
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)
    || manifest.schema !== EDGE_RUNTIME_RELEASE_SCHEMA
    || manifest.artifact !== "ling-edge-runtime"
    || manifest.version !== packageInfo.version
    || manifest.target?.os !== "linux"
    || typeof manifest.target?.arch !== "string" || !/^[A-Za-z0-9_.-]+$/u.test(manifest.target.arch)
    || manifest.runtime?.kind !== "node"
    || manifest.runtime?.engine !== packageInfo.nodeEngine
    || manifest.runtime?.nativeBinary !== false
    || manifest.runtime?.network !== "coordinator-configured"
    || manifest.entrypoint?.command !== "node"
    || manifest.entrypoint?.script !== EDGE_RUNTIME_ENTRYPOINT
    || !Array.isArray(manifest.entrypoint?.args)
    || JSON.stringify(manifest.entrypoint.args) !== JSON.stringify(EDGE_RUNTIME_ARGS)
    || manifest.entrypoint?.module !== EDGE_RUNTIME_MODULE
    || manifest.acceptance?.source !== "local-build"
    || manifest.acceptance?.physicalHardware !== false
    || manifest.acceptance?.crossNetwork !== false
    || manifest.acceptance?.nativePackaging !== false
    || !Array.isArray(manifest.files) || manifest.files.length !== 4) {
    fail("manifest_contract");
  }
  const expectedPaths = new Set([DAEMON_PACKAGE, EDGE_RUNTIME_ENTRYPOINT, EDGE_RUNTIME_MODULE, EDGE_RUNTIME_SOURCE]);
  const actualPaths = new Set();
  for (const file of manifest.files) {
    if (!file || typeof file.path !== "string" || actualPaths.has(file.path) || !expectedPaths.has(file.path)
      || !Number.isSafeInteger(file.size) || file.size < 1 || typeof file.sha256 !== "string" || !SHA256.test(file.sha256)) {
      fail("manifest_file_record");
    }
    actualPaths.add(file.path);
    const actual = await fileRecord(repositoryRoot, file.path);
    if (actual.size !== file.size || actual.sha256 !== file.sha256) fail(`manifest_digest_mismatch:${file.path}`);
  }
  if (actualPaths.size !== expectedPaths.size) fail("manifest_file_set");
  const [entrypointBytes, moduleBytes] = await Promise.all([
    readFile(resolveInside(repositoryRoot, EDGE_RUNTIME_ENTRYPOINT)),
    readFile(resolveInside(repositoryRoot, EDGE_RUNTIME_MODULE)),
  ]);
  assertNodeEntrypoint(entrypointBytes, moduleBytes);
  return manifest;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === "verify") {
    const manifestPath = args.out ?? DEFAULT_MANIFEST;
    const manifest = await verifyEdgeRuntimeReleaseManifest(manifestPath, { root: args.root });
    process.stdout.write(`${JSON.stringify({ schema: manifest.schema, artifact: manifest.artifact, version: manifest.version, verified: true })}\n`);
    return;
  }
  const manifest = await buildEdgeRuntimeReleaseManifest({ root: args.root, out: args.out ?? DEFAULT_MANIFEST, platform: args.platform, arch: args.arch });
  process.stdout.write(`${canonicalManifest(manifest)}`);
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === thisFile) await main();
