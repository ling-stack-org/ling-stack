import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, rmdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createPackage } from "@electron/asar";
import { inspectContinuityBrowserHost } from "./support/packaged-continuity-browser-host.ts";

async function fixture(t: TestContext, mode?: string) {
  const root = await mkdtemp(join(tmpdir(), "ling-continuity-host-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "app");
  const archive = join(root, "app.asar");
  const host = join(root, "browser-host");
  const native = join(root, "native");
  await mkdir(source);
  await writeFile(join(source, "package.json"), JSON.stringify({ lingPluginResourceMode: mode }));
  await createPackage(source, archive);
  return { host, native, inspect: () => inspectContinuityBrowserHost(archive, native) };
}

test("on-demand Desktop requires an absent browser host and no local native build", async t => {
  const { inspect, host } = await fixture(t, "on-demand");
  assert.deepEqual(await inspect(), { mode: "on-demand", bundledHostPresent: false });
  await mkdir(host);
  await assert.rejects(inspect(), /browser_host_unexpected_on_demand/u);
  if (process.platform !== "win32") {
    await rmdir(host);
    await symlink("missing-host", host);
    await assert.rejects(inspect(), /browser_host_unexpected_on_demand/u);
  }
});

test("an unknown resource mode cannot opt out of bundled browser host checks", async t => {
  const { inspect } = await fixture(t, "external");
  await assert.rejects(inspect(), /browser_host_plugin_mode_invalid/u);
});

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const executable = "ling-browser-host";
const metadata = {
  schema: "ling.browser-host.build.v1", platform: "darwin-arm64", executable,
  sourceCommit: "a".repeat(40), hostSha256: digest("native"),
};

for (const mode of ["bundled", undefined]) {
  test(`${mode ?? "legacy"} Desktop requires build metadata and records the post-signing hash`, async t => {
    const { inspect, host, native } = await fixture(t, mode);
    await mkdir(host);
    await mkdir(native);
    const metadataPath = join(host, "build-metadata.json");
    await assert.rejects(inspect(), { code: "ENOENT", path: metadataPath });
    await writeFile(metadataPath, JSON.stringify(metadata));
    await writeFile(join(native, executable), "wrong build");
    await assert.rejects(inspect(), /browser_host_source_hash_mismatch/u);
    await writeFile(join(native, executable), "native");
    await assert.rejects(inspect(), { code: "ENOENT", path: join(host, executable) });
    await writeFile(join(host, executable), "signed");
    const result = await inspect();
    assert.equal(result.mode, "bundled");
    assert.deepEqual(result.metadata, metadata);
    assert.equal(result.sourceSha256, digest("native"));
    assert.equal(result.packagedSha256, digest("signed"));
    assert.equal(result.packagingChangedBytes, true);
  });
}

test("macOS host metadata cannot redirect the executable or select another platform", async t => {
  const { inspect, host } = await fixture(t, "bundled");
  await mkdir(host);
  for (const change of [{ executable: "../other" }, { platform: "win32-x64" }, { schema: "unknown" }]) {
    await writeFile(join(host, "build-metadata.json"), JSON.stringify({ ...metadata, ...change }));
    await assert.rejects(inspect(), /browser_host_macos_metadata_invalid/u);
  }
});
