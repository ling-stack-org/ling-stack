import { getDaemonHealth } from "./control-plane.js";
import { daemonBaseUrl } from "./client.js";
import { readActiveWorkspaceCwd, readInitialWorkspaceCwd } from "../lib/local-storage.js";

export async function readStartupAnimationVideo(): Promise<Blob | undefined> {
  let cwd = readActiveWorkspaceCwd() || readInitialWorkspaceCwd();
  if (!cwd) {
    const health = await Promise.race([
      getDaemonHealth(),
      new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 500)),
    ]);
    cwd = health?.defaultWorkspaceCwd?.trim() ?? "";
  }
  if (!cwd) return undefined;
  const url = new URL("/plugins/startup-animation/media", daemonBaseUrl);
  url.searchParams.set("cwd", cwd);
  const response = await fetch(url, { signal: AbortSignal.timeout(1200), cache: "no-store" });
  if (response.status === 204) return undefined;
  if (!response.ok || response.headers.get("content-type") !== "video/mp4") throw new Error("Startup animation video is unavailable.");
  return await response.blob();
}
