import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { unzipSync, zipSync } from "fflate";

import {
  collectArchiveFiles, parseArguments, verifyEdgeRuntimeNativeRelease, writeEdgeRuntimeNativeArchive,
} from "../scripts/build-edge-runtime-native-release.mjs";

test("native Edge release arguments require an absolute output or manifest", () => {
  assert.deepEqual(parseArguments(["--out", "/private/tmp/ling-edge-native-release"]), {
    command: "build", root: process.cwd(), out: "/private/tmp/ling-edge-native-release", manifest: undefined,
  });
  assert.deepEqual(parseArguments(["verify", "--manifest", "/private/tmp/ling-edge-native-release/manifest.json"]), {
    command: "verify", root: process.cwd(), out: undefined, manifest: "/private/tmp/ling-edge-native-release/manifest.json",
  });
  assert.throws(() => parseArguments(["--out", "relative"]), /absolute_output/);
  assert.throws(() => parseArguments(["verify", "--manifest", "relative"]), /absolute_manifest/);
});

test("native Edge release arguments reject unknown and duplicate commands", () => {
  assert.throws(() => parseArguments(["--unknown", "value", "--out", "/private/tmp/out"]), /unknown_option/);
  assert.throws(() => parseArguments(["verify", "verify", "--manifest", "/private/tmp/manifest.json"]), /duplicate_command/);
});

test("native Edge release archive runs after extraction with hoisted and nested dependencies", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-archive-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const nodeRoot = join(root, "node");
  const nodeModules = join(nodeRoot, "node_modules");
  const consumerA = join(nodeModules, "consumer-a");
  const consumerB = join(nodeModules, "consumer-b");
  await mkdir(join(root, "native"), { recursive: true });
  await writeFile(join(root, "native", "launcher"), "runtime");
  await writeFile(join(root, "manifest.json"), '{"fixture":true}\n');
  await mkdir(join(nodeRoot, "dist"), { recursive: true });
  await mkdir(join(nodeRoot, ".ling-stack"), { recursive: true });
  await mkdir(join(consumerA, "node_modules", "conflict"), { recursive: true });
  await mkdir(join(consumerB, "node_modules", "conflict"), { recursive: true });
  await mkdir(join(nodeModules, "shared"), { recursive: true });
  await writeFile(join(nodeRoot, "package.json"), '{"type":"module"}\n');
  await writeFile(join(nodeRoot, ".ling-stack", "local.sqlite"), "must-not-be-archived");
  await writeFile(join(nodeRoot, "dist", "entry.js"), [
    'import { value as a } from "consumer-a";',
    'import { value as b } from "consumer-b";',
    'import { value as shared } from "shared";',
    'if (`${a}|${b}|${shared}` !== "a-v1|b-v2|shared-hoisted") process.exit(1);',
    'console.log(`${a}|${b}|${shared}`);',
  ].join("\n"));
  await writeFile(join(consumerA, "package.json"), '{"name":"consumer-a","type":"module","exports":"./index.js"}\n');
  await writeFile(join(consumerA, "index.js"), 'import { value } from "conflict"; export { value };\n');
  await writeFile(join(consumerA, "node_modules", "conflict", "package.json"), '{"name":"conflict","type":"module","exports":"./index.js"}\n');
  await writeFile(join(consumerA, "node_modules", "conflict", "index.js"), 'export const value = "a-v1";\n');
  await writeFile(join(consumerB, "package.json"), '{"name":"consumer-b","type":"module","exports":"./index.js"}\n');
  await writeFile(join(consumerB, "index.js"), 'import { value } from "conflict"; export { value };\n');
  await writeFile(join(consumerB, "node_modules", "conflict", "package.json"), '{"name":"conflict","type":"module","exports":"./index.js"}\n');
  await writeFile(join(consumerB, "node_modules", "conflict", "index.js"), 'export const value = "b-v2";\n');
  await writeFile(join(nodeModules, "shared", "package.json"), '{"name":"shared","type":"module","exports":"./index.js"}\n');
  await writeFile(join(nodeModules, "shared", "index.js"), 'export const value = "shared-hoisted";\n');

  const archiveFiles = await collectArchiveFiles(root);
  assert.equal(Object.keys(archiveFiles).some(path => path.includes(".ling-stack")), false);
  const archiveBytes = zipSync(archiveFiles, { level: 6 });
  const extracted = await mkdtemp(join(tmpdir(), "ling-edge-native-extracted-"));
  t.after(() => rm(extracted, { recursive: true, force: true }));
  for (const [path, bytes] of Object.entries(unzipSync(archiveBytes))) {
    const destination = join(extracted, path);
    await mkdir(join(destination, ".."), { recursive: true });
    await writeFile(destination, bytes);
  }
  const result = spawnSync(process.execPath, [join(extracted, "node", "dist", "entry.js")], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "a-v1|b-v2|shared-hoisted");
});

test("native Edge release archive rejects symlink entries", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-symlink-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "native"), { recursive: true });
  await writeFile(join(root, "native", "real"), "runtime");
  await symlink("real", join(root, "native", "alias"));
  await assert.rejects(collectArchiveFiles(root), /archive_entry_invalid/);
});

test("a signed Edge release binds the complete deployed and archived dependency inventories", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-inventory-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const launcher = "native/ling-edge-runtime-launcher" + (process.platform === "win32" ? ".exe" : "");
  const nested = "node/node_modules/adapter/node_modules/codec/index.js";
  const payload: Record<string, string> = {
    [nested]: "export const codec = 1;",
    "node/node_modules/adapter/empty": "",
    "node/dist/edge-runtime-cli.js": "export const run = 1;",
    "node/package.json": '{"version":"1.0.0","type":"module"}',
    "node/dist/cli.js": "import './edge-runtime-cli.js';",
    [launcher]: "launcher",
  };
  for (const [path, text] of Object.entries(payload)) {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), text);
  }
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const options = { signingKeyId: "test-key", signingKey: privateKey.export({ type: "pkcs8", format: "pem" }) };
  const manifest = await writeEdgeRuntimeNativeArchive(root, "1.0.0", options);
  assert.deepEqual(manifest.files, Object.keys(payload).sort().map(path => ({
    path, size: Buffer.byteLength(payload[path]), sha256: createHash("sha256").update(payload[path]).digest("hex"),
  })));
  const manifestPath = join(root, "manifest.json");
  const archivePath = join(root, "native-package.zip");
  const verify = () => verifyEdgeRuntimeNativeRelease(manifestPath, {
    publicKey: publicKey.export({ type: "spki", format: "pem" }),
  });
  assert.deepEqual(await verify(), manifest);
  const archive = unzipSync(await readFile(archivePath));
  const extra = "node/node_modules/adapter/extra.js";
  for (const action of ["extra", "missing", "drift"]) {
    const files = { ...archive };
    if (action === "extra") files[extra] = Buffer.from("other");
    else if (action === "missing") delete files[nested];
    else files[nested] = Buffer.from("export const codec = 2;");
    await writeFile(archivePath, zipSync(files));
    await assert.rejects(verify, /archive_(file_set|digest)_mismatch/);
  }
  await writeFile(archivePath, zipSync(archive));
  await writeFile(join(root, extra), "other");
  await assert.rejects(verify, /file_set_mismatch/);
  await rm(join(root, extra));
  await writeFile(join(root, nested), "export const codec = 2;");
  await assert.rejects(verify, /digest_mismatch/);
  const changed = manifest.files.find(file => file.path === nested)!;
  changed.sha256 = createHash("sha256").update("export const codec = 2;").digest("hex");
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(verify, /signature_mismatch/);
  await rm(join(root, launcher));
  await assert.rejects(writeEdgeRuntimeNativeArchive(root, "1.0.0", options), /manifest_core_files/);
});
