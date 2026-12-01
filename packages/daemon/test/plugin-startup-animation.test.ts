import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { RunStore } from "@ling-stack/core";
import { readEnabledStartupAnimationVideo, STARTUP_ANIMATION_PLUGIN_ID } from "../dist/features/plugins/startup-animation.js";

const version = "1.0.0";
const artifactId = `${STARTUP_ANIMATION_PLUGIN_ID}-${version}-darwin-arm64`;
const cacheRef = "official-remote/official-inuyasha-startup-animation/1.0.0/darwin/arm64/123456789abc";
const packageHash = "123456789abc".repeat(5) + "1234";
const video = Buffer.from([0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0]);

async function fixture(): Promise<{
  readonly store: RunStore;
  readonly packageRoot: string;
  readonly cleanup: () => Promise<void>;
  readonly setEnabled: (enabled: boolean) => void;
}> {
  const root = await mkdtemp(join(tmpdir(), "ling-startup-animation-"));
  const cacheRoot = join(root, "cache");
  const packageRoot = join(cacheRoot, cacheRef);
  await mkdir(join(packageRoot, ".ling-plugin"), { recursive: true });
  await mkdir(join(packageRoot, "ui"), { recursive: true });
  await mkdir(join(packageRoot, "assets"), { recursive: true });
  const manifest = {
    id: STARTUP_ANIMATION_PLUGIN_ID,
    displayName: "犬夜叉启动动画",
    version,
    manifestVersion: 2,
    lingInterfaceVersion: "2",
    sourceKind: "official-remote",
    trustLevel: "official",
    trustSummary: "Official static animation",
    artifactId,
    platform: "darwin",
    arch: "arm64",
    contributions: [{ kind: "ui-feature", id: "startup-animation", path: "ui/startup-animation.json" }],
  };
  const descriptor = {
    schemaVersion: 1, type: "startup-animation", video: "assets/startup.mp4",
    maxDurationMs: 5000, muted: true, fit: "cover",
  };
  const files = {
    ".ling-plugin/plugin.json": Buffer.from(JSON.stringify(manifest)),
    "ui/startup-animation.json": Buffer.from(JSON.stringify(descriptor)),
    "assets/startup.mp4": video,
  };
  for (const [name, bytes] of Object.entries(files)) await writeFile(join(packageRoot, name), bytes);
  await writeFile(join(packageRoot, ".ling-plugin/checksums.json"), JSON.stringify({
    algorithm: "sha256",
    files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, createHash("sha256").update(bytes).digest("hex")])),
  }));
  await writeFile(join(packageRoot, ".ling-plugin/provenance.json"), JSON.stringify({ schemaVersion: 1, artifactId }));
  await mkdir(join(cacheRoot, "current"), { recursive: true });
  await writeFile(join(cacheRoot, "current/official-inuyasha-startup-animation.json"), JSON.stringify({
    pluginId: STARTUP_ANIMATION_PLUGIN_ID, version, artifactId, cacheRef, packageHash,
  }));
  let enabled = true;
  const store = {
    paths: { pluginCacheDir: cacheRoot },
    getManagedPlugin: () => ({ enabled, sourceKind: "official-remote" }),
    getManagedPluginPackage: () => ({
      status: "installed", sourceKind: "official-remote", version, artifactId,
      cacheRef, packageHash, platform: "darwin", arch: "arm64",
    }),
  } as unknown as RunStore;
  return {
    store, packageRoot,
    cleanup: () => rm(root, { recursive: true, force: true }),
    setEnabled: (value) => { enabled = value; },
  };
}

test("enabled startup animation reads only the verified selected video", async () => {
  const item = await fixture();
  try {
    assert.deepEqual(await readEnabledStartupAnimationVideo(item.store), video);
    item.setEnabled(false);
    assert.equal(await readEnabledStartupAnimationVideo(item.store), undefined);
  } finally {
    await item.cleanup();
  }
});

test("startup animation refuses a changed video in the cached package", async () => {
  const item = await fixture();
  try {
    await writeFile(join(item.packageRoot, "assets/startup.mp4"), Buffer.from("bad video"));
    await assert.rejects(readEnabledStartupAnimationVideo(item.store), /checksum verification failed/u);
  } finally {
    await item.cleanup();
  }
});
