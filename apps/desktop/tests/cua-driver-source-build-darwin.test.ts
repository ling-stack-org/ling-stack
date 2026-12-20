import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { PROVIDER_RESOURCE_ROOT } from "../scripts/cua-driver-source-build-lib.mjs";
import { probeCuaDriverProvider } from "../scripts/probe-cua-driver-provider.mjs";

test("Darwin release probe starts the provider inside the managed state directory", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ling-cua-probe-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stateHome = join(root, "Application Support", "Ling 测试", "providers", "cua-driver", "state", "v1", "0.9.1-ling.1");
  assert.ok(Buffer.byteLength(join(stateHome, "run", "cua-driver.sock")) >= 104);
  const intercepted = new Error("spawn intercepted");
  await assert.rejects(probeCuaDriverProvider({
    binaryPath: join(root, "ling-cua-driver"),
    platform: "darwin",
    stateHome,
    performStateAcceptance: false,
    spawnProcess: (...args: unknown[]): never => {
      const options = args[2] as { cwd: string; env: NodeJS.ProcessEnv };
      assert.equal(options.cwd, stateHome);
      assert.equal(options.env.CUA_DRIVER_STATE_HOME, stateHome);
      throw intercepted;
    },
  }), (error) => error === intercepted);
});

test("provider lock is the exact V2 contract and remains fail-closed", async () => {
  const lock = JSON.parse(await readFile(join(PROVIDER_RESOURCE_ROOT, "provider-lock.json"), "utf8"));
  assert.deepEqual(Object.keys(lock).sort(), [
    "componentId",
    "distributionRevision",
    "enabledPlatforms",
    "platforms",
    "schemaVersion",
    "upstream",
  ]);
  assert.deepEqual(Object.keys(lock.upstream).sort(), [
    "commit",
    "license",
    "licenseSha256",
    "releaseStage",
    "repository",
    "tag",
    "tree",
    "version",
  ]);
  assert.deepEqual(lock.enabledPlatforms, ["darwin"]);
  assert.deepEqual(Object.keys(lock.platforms), ["darwin"]);
  assert.equal(lock.platforms.darwin.componentId, "cua-driver-darwin");
  assert.equal(
    lock.platforms.darwin.sourceBuild.binarySha256BeforeSigning,
    "7359e36a4f686c6c80a3b7370480926b159c5e23f5b60a0f7691b0a8271c3952",
  );
  const inputs = JSON.parse(await readFile(join(PROVIDER_RESOURCE_ROOT, "source-build-inputs.json"), "utf8"));
  assert.deepEqual(Object.keys(inputs).sort(), [
    "compatibility",
    "componentId",
    "distributionRevision",
    "packagingGate",
    "patchSet",
    "platformOutputs",
    "productVersionLabel",
    "providerLockRelativePath",
    "referenceArtifacts",
    "runtime",
    "schemaVersion",
    "sourceBuildPlatforms",
    "toolchain",
    "upstreamBuild",
  ]);
  assert.equal(inputs.platformOutputs.win32X64.uiaPackaged, false);
  assert.equal(inputs.packagingGate.eligible, false);
  assert.deepEqual(inputs.runtime.managedDeniedTools, ["check_for_update"]);
  const series = JSON.parse(
    await readFile(join(PROVIDER_RESOURCE_ROOT, inputs.patchSet.manifest), "utf8"),
  );
  assert.deepEqual(series.rustfmtPaths, [
    "libs/cua-driver/rust/crates/cua-driver-core/src/input_fence.rs",
    "libs/cua-driver/rust/crates/cua-driver-core/src/ling_managed.rs",
    "libs/cua-driver/rust/crates/cua-driver-core/src/ling_managed_readiness.rs",
    "libs/cua-driver/rust/crates/cua-driver/src/ling_managed_lifetime.rs",
    "libs/cua-driver/rust/crates/cua-driver/tests/ling_managed_native.rs",
    "libs/cua-driver/rust/crates/platform-windows/src/ling_managed_capability.rs",
    "libs/cua-driver/rust/crates/platform-windows/src/managed_lifetime.rs",
    "libs/cua-driver/rust/crates/platform-windows/src/managed_readiness.rs",
  ]);
});
