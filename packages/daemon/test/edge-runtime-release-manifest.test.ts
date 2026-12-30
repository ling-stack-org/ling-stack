import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  EDGE_RUNTIME_ENTRYPOINT,
  EDGE_RUNTIME_MODULE,
  EDGE_RUNTIME_RELEASE_SCHEMA,
  buildEdgeRuntimeReleaseManifest,
  verifyEdgeRuntimeReleaseManifest,
} from "../scripts/build-edge-runtime-release-manifest.mjs";

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-release-"));
  await mkdir(join(root, "packages/daemon/dist"), { recursive: true });
  await mkdir(join(root, "packages/daemon/src"), { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ engines: { node: ">=22.22.1" } }));
  await writeFile(join(root, "packages/daemon/package.json"), JSON.stringify({
    name: "@ling-stack/daemon", version: "0.0.0-test", bin: { "ling-stack-daemon": "./dist/cli.js" },
  }));
  await writeFile(join(root, EDGE_RUNTIME_ENTRYPOINT), '#!/usr/bin/env node\nif (process.argv[2] === "edge-runtime") { await import("./edge-runtime-cli.js"); }\n');
  await writeFile(join(root, EDGE_RUNTIME_MODULE), 'export async function runEdgeRuntimeCli() {}\n');
  await writeFile(join(root, "packages/daemon/src/edge-runtime-cli.ts"), 'export async function runEdgeRuntimeCli(): Promise<void> {}\n');
  return root;
}

test("builds a Linux Edge manifest with an explicit Node entrypoint contract", async t => {
  const root = await fixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  const manifest = await buildEdgeRuntimeReleaseManifest({ root, out: "release/manifest.json", arch: "x64" });
  assert.equal(manifest.schema, EDGE_RUNTIME_RELEASE_SCHEMA);
  assert.equal(manifest.target.os, "linux");
  assert.equal(manifest.target.arch, "x64");
  assert.equal(manifest.runtime.kind, "node");
  assert.equal(manifest.runtime.nativeBinary, false);
  assert.deepEqual(manifest.entrypoint.args, ["edge-runtime", "run", "--config", "<config-file>"]);
  assert.equal(manifest.files.length, 4);
  assert.equal(JSON.parse(await readFile(join(root, "release/manifest.json"), "utf8")).schema, EDGE_RUNTIME_RELEASE_SCHEMA);
  await verifyEdgeRuntimeReleaseManifest("release/manifest.json", { root });
});

test("rejects a non-Linux target and catches a changed release file", async t => {
  const root = await fixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  await assert.rejects(() => buildEdgeRuntimeReleaseManifest({ root, platform: "darwin" }), /edge_runtime_release_unsupported_platform:darwin/u);
  await buildEdgeRuntimeReleaseManifest({ root, out: "release/manifest.json" });
  await writeFile(join(root, EDGE_RUNTIME_MODULE), "export async function runEdgeRuntimeCli() { return 1; }\n");
  await assert.rejects(() => verifyEdgeRuntimeReleaseManifest("release/manifest.json", { root }), /edge_runtime_release_manifest_digest_mismatch:packages\/daemon\/dist\/edge-runtime-cli\.js/u);
});

test("requires the generated command entrypoint to stay a Node runner", async t => {
  const root = await fixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  await chmod(join(root, EDGE_RUNTIME_ENTRYPOINT), 0o644);
  await writeFile(join(root, EDGE_RUNTIME_ENTRYPOINT), '#!/bin/sh\nexec edge-runtime\n');
  await assert.rejects(() => buildEdgeRuntimeReleaseManifest({ root }), /edge_runtime_release_entrypoint_not_node/u);
});
