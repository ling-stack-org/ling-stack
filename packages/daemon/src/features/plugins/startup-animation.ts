import { lstat, readFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import type { RunStore } from "@ling-stack/core";
import { loadPluginPackageFromRoot } from "./manifest.js";
import { readCurrentPluginPointer, verifyPackageIntegrity } from "./remote-package.js";

export const STARTUP_ANIMATION_PLUGIN_ID = "official:inuyasha-startup-animation";
const contributionPath = "ui/startup-animation.json";
const videoPath = "assets/startup.mp4";
const maxVideoBytes = 12 * 1024 * 1024;

interface StartupAnimationDescriptor {
  readonly schemaVersion: 1;
  readonly type: "startup-animation";
  readonly video: typeof videoPath;
  readonly maxDurationMs: 5000;
  readonly muted: true;
  readonly fit: "cover";
}

/** Reads only the selected, enabled official startup video from a verified cache tree. */
export async function readEnabledStartupAnimationVideo(store: RunStore): Promise<Buffer | undefined> {
  const record = store.getManagedPlugin(STARTUP_ANIMATION_PLUGIN_ID);
  const installed = store.getManagedPluginPackage(STARTUP_ANIMATION_PLUGIN_ID);
  if (!record?.enabled || record.sourceKind !== "official-remote"
    || !installed || installed.status !== "installed" || installed.sourceKind !== "official-remote") return undefined;

  const pointer = await readCurrentPluginPointer(store.paths, STARTUP_ANIMATION_PLUGIN_ID);
  if (!pointer || pointer.pluginId !== STARTUP_ANIMATION_PLUGIN_ID
    || pointer.cacheRef !== installed.cacheRef || pointer.packageHash !== installed.packageHash
    || pointer.version !== installed.version || pointer.artifactId !== installed.artifactId) return undefined;

  const expectedPrefix = `official-remote/official-inuyasha-startup-animation/${installed.version}/${installed.platform}/${installed.arch}/`;
  if (!installed.cacheRef.startsWith(expectedPrefix)
    || !/^[a-f0-9]{12}$/u.test(installed.cacheRef.slice(expectedPrefix.length))) return undefined;
  const cacheRoot = resolve(store.paths.pluginCacheDir);
  const packageRoot = resolve(cacheRoot, installed.cacheRef);
  if (!packageRoot.startsWith(`${cacheRoot}${sep}`)) return undefined;

  await verifyPackageIntegrity(packageRoot, { artifactId: installed.artifactId });
  const plugin = loadPluginPackageFromRoot(packageRoot);
  if (!plugin.validation.ok || plugin.manifest.id !== STARTUP_ANIMATION_PLUGIN_ID
    || plugin.manifest.version !== installed.version
    || plugin.manifest.sourceKind !== "official-remote" || plugin.manifest.trustLevel !== "official"
    || plugin.manifest.contributions.length !== 1
    || plugin.manifest.contributions[0]?.kind !== "ui-feature"
    || plugin.manifest.contributions[0]?.id !== "startup-animation"
    || plugin.manifest.contributions[0]?.path !== contributionPath) return undefined;

  const descriptor = JSON.parse(await readFile(join(packageRoot, contributionPath), "utf8")) as StartupAnimationDescriptor | null;
  if (!descriptor || typeof descriptor !== "object" || Array.isArray(descriptor)
    || descriptor.schemaVersion !== 1 || descriptor.type !== "startup-animation"
    || descriptor.video !== videoPath
    || descriptor.maxDurationMs !== 5000 || descriptor.muted !== true || descriptor.fit !== "cover"
    || Object.keys(descriptor).some((key) => !["schemaVersion", "type", "video", "maxDurationMs", "muted", "fit"].includes(key))) return undefined;

  const video = join(packageRoot, videoPath);
  const info = await lstat(video);
  if (!info.isFile() || info.size < 12 || info.size > maxVideoBytes) return undefined;
  const bytes = await readFile(video);
  if (bytes.toString("ascii", 4, 8) !== "ftyp") return undefined;
  return bytes;
}
