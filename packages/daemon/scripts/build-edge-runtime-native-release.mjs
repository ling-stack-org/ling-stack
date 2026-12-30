#!/usr/bin/env node

import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { unzipSync, zipSync } from "fflate";

export const EDGE_RUNTIME_NATIVE_RELEASE_SCHEMA = "ling.edge-runtime.native-release.v1";
export const EDGE_RUNTIME_NATIVE_TOOLCHAIN = "1.97.1";
const LAUNCHER_MANIFEST_PATH = "native/edge-runtime-launcher/Cargo.toml";
const LAUNCHER_NAME = process.platform === "win32" ? "ling-edge-runtime-launcher.exe" : "ling-edge-runtime-launcher";
const DAEMON_PACKAGE_PATH = "package.json";
const DAEMON_ENTRYPOINT = "dist/cli.js";
const DAEMON_EDGE_MODULE = "dist/edge-runtime-cli.js";
const NATIVE_PACKAGE_ARCHIVE = "native-package.zip";

export function parseArguments(argv) {
  const values = { command: "build", root: process.cwd(), out: undefined, manifest: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "verify") {
      if (values.command !== "build") throw new Error("edge_runtime_native_release_duplicate_command");
      values.command = "verify";
      continue;
    }
    if (!argument.startsWith("--")) throw new Error(`edge_runtime_native_release_unknown_argument:${argument}`);
    const [name, inline] = argument.slice(2).split("=", 2);
    const value = inline ?? argv[++index];
    if (typeof value !== "string" || value.length === 0) throw new Error(`edge_runtime_native_release_missing_value:${name}`);
    if (name === "root") values.root = value;
    else if (name === "out") values.out = value;
    else if (name === "manifest") values.manifest = value;
    else if (name === "signing-key") values.signingKey = value;
    else if (name === "signing-key-id") values.signingKeyId = value;
    else if (name === "public-key") values.publicKey = value;
    else throw new Error(`edge_runtime_native_release_unknown_option:${name}`);
  }
  if (values.command === "build" && (!values.out || !isAbsolute(values.out))) {
    throw new Error("edge_runtime_native_release_absolute_output_required");
  }
  if (values.command === "verify" && (!values.manifest || !isAbsolute(values.manifest))) {
    throw new Error("edge_runtime_native_release_absolute_manifest_required");
  }
  return values;
}

function hostTarget() {
  if (process.platform === "darwin" && process.arch === "arm64") return "aarch64-apple-darwin";
  if (process.platform === "darwin" && process.arch === "x64") return "x86_64-apple-darwin";
  if (process.platform === "linux" && process.arch === "x64") return "x86_64-unknown-linux-gnu";
  if (process.platform === "linux" && process.arch === "arm64") return "aarch64-unknown-linux-gnu";
  if (process.platform === "win32" && process.arch === "x64") return "x86_64-pc-windows-msvc";
  throw new Error(`edge_runtime_native_release_unsupported_host:${process.platform}:${process.arch}`);
}

function assertManifestCoreFiles(manifest) {
  const required = [
    manifest.runtime.launcher,
    "node/package.json",
    manifest.runtime.entrypoint,
    manifest.runtime.module,
  ];
  const paths = new Set(manifest.files.filter(file => file?.size > 0).map(file => file.path));
  if (required.some(path => !paths.has(path))) throw new Error("edge_runtime_native_release_manifest_core_files");
}

function hash(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function nativeManifestSigningBytes(manifest) {
  const { signature: _signature, ...unsigned } = manifest;
  return Buffer.from(stableStringify(unsigned), "utf8");
}

function signatureRecord(manifest, privateKey, keyId) {
  if (!privateKey) return undefined;
  if (typeof keyId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(keyId)) {
    throw new Error("edge_runtime_native_release_signing_key_id_invalid");
  }
  const key = createPrivateKey(privateKey);
  const signature = sign(null, nativeManifestSigningBytes(manifest), key).toString("base64");
  return { algorithm: "ed25519", keyId, value: `ed25519:${signature}` };
}

function assertManifestSignature(manifest, publicKey) {
  const signature = manifest.signature;
  if (signature === undefined) {
    if (publicKey !== undefined || manifest.acceptance?.distributionSignature !== "not_verified") throw new Error("edge_runtime_native_release_signature_missing");
    return;
  }
  if (signature.algorithm !== "ed25519" || typeof signature.keyId !== "string"
    || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(signature.keyId)
    || typeof signature.value !== "string" || !/^ed25519:[A-Za-z0-9+/]+={0,2}$/u.test(signature.value)) {
    throw new Error("edge_runtime_native_release_signature_invalid");
  }
  const encoded = Buffer.from(signature.value.slice("ed25519:".length), "base64");
  if (encoded.length !== 64) throw new Error("edge_runtime_native_release_signature_invalid");
  if (manifest.acceptance?.distributionSignature !== "ed25519") throw new Error("edge_runtime_native_release_signature_state_invalid");
  if (publicKey === undefined) return;
  const key = createPublicKey(publicKey);
  if (!verify(null, nativeManifestSigningBytes(manifest), key, encoded)) {
    throw new Error("edge_runtime_native_release_signature_mismatch");
  }
}

function runtimeFileRecords(files) {
  return Object.keys(files).sort().map(path => ({
    path, size: files[path].byteLength, sha256: hash(files[path]),
  }));
}

function run(command, args, options) {
  const result = spawnSync(command, args, { ...options, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.signal || result.status !== 0) {
    throw new Error(`edge_runtime_native_release_command_failed:${command}:${result.stderr?.trim() || result.stdout?.trim() || result.error?.message || result.status}`);
  }
  return result;
}

async function deployDaemonProduction(repositoryRoot, temporaryRoot, nodeRoot) {
  // pnpm 10 deploy requires injection in both the config and frozen lockfile.
  // Build with a private copy so a concurrent install never sees a modified lock.
  const workspace = join(temporaryRoot, "workspace");
  await mkdir(workspace);
  for (const file of ["package.json", "pnpm-workspace.yaml"]) {
    await copyFile(join(repositoryRoot, file), join(workspace, file));
  }
  for (const directory of ["apps", "packages", "patches"]) {
    await symlink(join(repositoryRoot, directory), join(workspace, directory), process.platform === "win32" ? "junction" : "dir");
  }
  const originalText = await readFile(join(repositoryRoot, "pnpm-lock.yaml"), "utf8");
  const lockfileSetting = "  injectWorkspacePackages: true\n";
  let deployLockfile = originalText;
  if (/^  injectWorkspacePackages: /mu.test(deployLockfile)) {
    deployLockfile = deployLockfile.replace(/^  injectWorkspacePackages: .*$/mu, lockfileSetting.trimEnd());
  } else {
    const settingsMarker = "  excludeLinksFromLockfile: false\n";
    if (!deployLockfile.includes(settingsMarker)) throw new Error("edge_runtime_native_release_lockfile_settings_missing");
    deployLockfile = deployLockfile.replace(settingsMarker, `${settingsMarker}${lockfileSetting}`);
  }
  await writeFile(join(workspace, "pnpm-lock.yaml"), deployLockfile);

  // Hoisting lets pnpm resolve conflicting versions into nested node_modules.
  // A ZIP of regular files cannot reproduce the isolated linker's symlink graph.
  const deployed = join(temporaryRoot, "deployed");
  run("corepack", ["pnpm", "--filter", "@ling-stack/daemon", "--fail-if-no-match", "deploy", deployed, "--prod"], {
    cwd: workspace,
    env: { ...process.env, NPM_CONFIG_INJECT_WORKSPACE_PACKAGES: "true", NPM_CONFIG_NODE_LINKER: "hoisted" },
  });

  // The deploy output also contains development files, local databases and
  // absolute workspace references. Only move the runtime into the release.
  const { name, version, bin, main } = JSON.parse(await readFile(join(deployed, DAEMON_PACKAGE_PATH), "utf8"));
  if (name !== "@ling-stack/daemon" || bin?.["ling-stack-daemon"] !== "./dist/cli.js") {
    throw new Error("edge_runtime_native_release_daemon_package_invalid");
  }
  await mkdir(nodeRoot);
  for (const directory of ["dist", "node_modules"]) {
    await rename(join(deployed, directory), join(nodeRoot, directory));
  }
  const packageJson = { name, version, type: "module", bin, main };
  await writeFile(join(nodeRoot, DAEMON_PACKAGE_PATH), `${JSON.stringify(packageJson, null, 2)}\n`, { flag: "wx" });
  return packageJson;
}

export async function buildEdgeRuntimeNativeRelease({ root = process.cwd(), out, signingKey, signingKeyId } = {}) {
  const repositoryRoot = resolve(root);
  const outputRoot = resolve(out ?? "");
  if (!out || !isAbsolute(out)) throw new Error("edge_runtime_native_release_absolute_output_required");
  await mkdir(outputRoot, { recursive: false, mode: 0o700 });
  const temporaryRoot = await realpath(await mkdtemp(join(outputRoot, ".build-")));
  let built = false;
  try {
    const cargoTarget = join(temporaryRoot, "cargo-target");
    run("rustup", ["run", EDGE_RUNTIME_NATIVE_TOOLCHAIN, "cargo", "build", "--offline", "--locked", "--release", "--manifest-path", join(repositoryRoot, LAUNCHER_MANIFEST_PATH)], {
      cwd: repositoryRoot,
      env: { ...process.env, CARGO_TARGET_DIR: cargoTarget, CARGO_NET_OFFLINE: "true" },
    });
    const binary = join(cargoTarget, "release", LAUNCHER_NAME);
    const nativeRoot = join(outputRoot, "native");
    await mkdir(nativeRoot, { mode: 0o700 });
    const bundledBinary = join(nativeRoot, LAUNCHER_NAME);
    await copyFile(binary, bundledBinary);
    await chmod(bundledBinary, 0o700);

    const nodeRoot = join(outputRoot, "node");
    const packageJson = await deployDaemonProduction(repositoryRoot, temporaryRoot, nodeRoot);
    const manifest = await writeEdgeRuntimeNativeArchive(outputRoot, packageJson.version, { signingKey, signingKeyId });
    built = true;
    return manifest;
  } finally {
    await rm(built ? temporaryRoot : outputRoot, { recursive: true, force: true });
  }
}

export async function writeEdgeRuntimeNativeArchive(outputRoot, version, { signingKey, signingKeyId } = {}) {
  // Sign the same filtered bytes that go into the ZIP, including nested dependencies.
  const payload = await collectArchiveFiles(outputRoot, { includeManifest: false });
  const manifest = {
    schema: EDGE_RUNTIME_NATIVE_RELEASE_SCHEMA,
    artifact: "ling-edge-runtime",
    version,
    target: { os: process.platform, arch: process.arch, triple: hostTarget() },
    runtime: {
      kind: "node",
      nativeBinary: true,
      launcher: `native/${LAUNCHER_NAME}`,
      nodeDeployment: "pnpm-deploy-prod",
      entrypoint: `node/${DAEMON_ENTRYPOINT}`,
      module: `node/${DAEMON_EDGE_MODULE}`,
      archive: NATIVE_PACKAGE_ARCHIVE,
    },
    files: runtimeFileRecords(payload),
    acceptance: {
      source: "local-native-build",
      physicalHardware: false,
      crossNetwork: false,
      nativePackaging: true,
      distributionSignature: "not_verified",
    },
  };
  assertManifestCoreFiles(manifest);
  const signingMaterial = signingKey ?? process.env.LING_EDGE_RUNTIME_NATIVE_SIGNING_KEY;
  const signerKeyId = signingKeyId ?? process.env.LING_EDGE_RUNTIME_NATIVE_SIGNING_KEY_ID;
  if (signingMaterial && !signerKeyId) throw new Error("edge_runtime_native_release_signing_key_id_required");
  if (!signingMaterial && signerKeyId) throw new Error("edge_runtime_native_release_signing_key_missing");
  if (signingMaterial) manifest.acceptance.distributionSignature = "ed25519";
  const signature = signatureRecord(manifest, signingMaterial, signerKeyId);
  if (signature) {
    manifest.signature = signature;
  }
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(join(outputRoot, "manifest.json"), manifestBytes, { mode: 0o600, flag: "wx" });
  const archiveFiles = { "manifest.json": manifestBytes, ...payload };
  await writeFile(join(outputRoot, NATIVE_PACKAGE_ARCHIVE), zipSync(archiveFiles, { level: 6 }), { mode: 0o600, flag: "wx" });
  return manifest;
}

export async function verifyEdgeRuntimeNativeRelease(manifestPath, { publicKey } = {}) {
  const absoluteManifest = resolve(manifestPath);
  const outputRoot = dirname(absoluteManifest);
  const manifestBytes = await readFile(absoluteManifest);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  if (!manifest || manifest.schema !== EDGE_RUNTIME_NATIVE_RELEASE_SCHEMA
    || manifest.artifact !== "ling-edge-runtime"
    || manifest.runtime?.nativeBinary !== true
    || manifest.runtime?.launcher !== `native/${LAUNCHER_NAME}`
    || manifest.runtime?.entrypoint !== `node/${DAEMON_ENTRYPOINT}`
    || manifest.runtime?.module !== `node/${DAEMON_EDGE_MODULE}`
    || !Array.isArray(manifest.files) || manifest.files.length < 4
    || manifest.acceptance?.nativePackaging !== true
    || manifest.runtime?.archive !== NATIVE_PACKAGE_ARCHIVE
    || manifest.target?.os !== process.platform || manifest.target?.arch !== process.arch || manifest.target?.triple !== hostTarget()) {
    throw new Error("edge_runtime_native_release_manifest_contract");
  }
  assertManifestCoreFiles(manifest);
  assertManifestSignature(manifest, publicKey ?? process.env.LING_EDGE_RUNTIME_NATIVE_PUBLIC_KEY);
  const actualFiles = runtimeFileRecords(await collectArchiveFiles(outputRoot, { includeManifest: false }));
  if (actualFiles.length !== manifest.files.length) throw new Error("edge_runtime_native_release_file_set_mismatch");
  for (const [index, actual] of actualFiles.entries()) {
    const file = manifest.files[index];
    if (actual.path !== file?.path || actual.size !== file.size || actual.sha256 !== file.sha256) {
      throw new Error(`edge_runtime_native_release_digest_mismatch:${actual.path}`);
    }
  }
  const archiveBytes = await readFile(join(outputRoot, NATIVE_PACKAGE_ARCHIVE));
  const expected = new Set([...manifest.files.map(file => file.path), "manifest.json"]);
  const archive = unzipSync(archiveBytes, { filter({ name }) {
    if (!expected.delete(name)) throw new Error("edge_runtime_native_release_archive_file_set_mismatch");
    return true;
  } });
  if (expected.size) throw new Error("edge_runtime_native_release_archive_file_set_mismatch");
  const archivedManifest = archive["manifest.json"];
  if (!archivedManifest || Buffer.compare(Buffer.from(archivedManifest), manifestBytes) !== 0) {
    throw new Error("edge_runtime_native_release_archive_manifest_mismatch");
  }
  for (const file of manifest.files) {
    const archived = archive[file.path];
    if (!archived || archived.byteLength !== file.size || hash(archived) !== file.sha256) {
      throw new Error(`edge_runtime_native_release_archive_digest_mismatch:${file.path}`);
    }
  }
  return manifest;
}

export async function collectArchiveFiles(root, { includeManifest = true } = {}) {
  const files = {};
  async function visit(directory, prefix) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = `${prefix}/${entry.name}`;
      if (entry.name.includes("\\")) throw new Error(`edge_runtime_native_release_archive_entry_invalid:${path}`);
      if (entry.name === ".ling-stack") continue;
      if (prefix.endsWith("/node_modules") && [".bin", ".pnpm", ".modules.yaml"].includes(entry.name)) continue;
      if (/^node\/node_modules\/@ling-stack\/[^/]+$/u.test(prefix)
        && !["dist", "fixtures", "package.json", "node_modules", "LICENSE"].includes(entry.name)) continue;
      // Source maps and declarations are large, but the language service
      // needs its standard library declarations at runtime.
      if (/\.(?:[cm]?js|[cm]?ts)\.map$/u.test(path)
        || (/\.d\.[cm]?ts$/u.test(path) && !path.includes("/typescript-language-service/lib/"))) continue;
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) await visit(absolute, path);
      else if (entry.isFile()) files[path] = await readFile(absolute);
      else throw new Error(`edge_runtime_native_release_archive_entry_invalid:${path}`);
    }
  }
  for (const prefix of ["native", "node"]) {
    const directory = join(root, prefix);
    if (!(await lstat(directory)).isDirectory()) throw new Error(`edge_runtime_native_release_archive_entry_invalid:${prefix}`);
    await visit(directory, prefix);
  }
  if (Object.keys(files).length + 1 >= 65535) throw new Error("edge_runtime_native_release_zip_entry_limit");
  if (includeManifest) files["manifest.json"] = await readFile(join(root, "manifest.json"));
  return files;
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  if (args.command === "verify") {
    const publicKey = args.publicKey === undefined ? undefined : await readFile(resolve(args.publicKey));
    const manifest = await verifyEdgeRuntimeNativeRelease(args.manifest, { publicKey });
    process.stdout.write(`${JSON.stringify({ schema: manifest.schema, artifact: manifest.artifact, verified: true })}\n`);
    return;
  }
  const signingKey = args.signingKey === undefined ? undefined : await readFile(resolve(args.signingKey));
  const manifest = await buildEdgeRuntimeNativeRelease({
    root: args.root,
    out: args.out,
    signingKey,
    signingKeyId: args.signingKeyId,
  });
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === thisFile) await main();
