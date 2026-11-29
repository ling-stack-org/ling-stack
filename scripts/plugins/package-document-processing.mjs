#!/usr/bin/env node
import { chmod, cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const runtimeRoot = resolve(repositoryRoot, "packages/document-processing-runtime");
const outputRoot = resolve(repositoryRoot, arg("output") ?? "plugins/dist");
const packageScript = resolve(repositoryRoot, "scripts/plugins/package-plugin.mjs");
const require = createRequire(import.meta.url);
const { build } = require(require.resolve("esbuild", { paths: [resolve(repositoryRoot, "apps/desktop")] }));
const pdfParseEntry = require.resolve("pdf-parse", { paths: [runtimeRoot] });
const workerPath = createRequire(pdfParseEntry).resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
const requestedPlatform = arg("platform");
const requestedArch = arg("arch");
const targets = requestedPlatform && requestedArch
  ? [{ platform: requestedPlatform, arch: requestedArch }]
  : [{ platform: "darwin", arch: "arm64" }, { platform: "win32", arch: "x64" }];
const temporaryRoot = await mkdtemp(resolve(repositoryRoot, ".document-processing-plugin-"));
const plugins = [
  {
    id: "official:pdf-documents",
    entryPoint: "pdf-worker.ts",
    displayName: "PDF Documents",
    description: "Optional PDF text extraction runtime.",
    stagePdfWorker: true,
    stageCanvas: true,
  },
  {
    id: "official:office-processing",
    entryPoint: "office-worker.ts",
    displayName: "Office Processing",
    description: "Optional Office parsing and generation runtime.",
    stagePdfWorker: false,
    stageCanvas: false,
  },
];

try {
  for (const target of targets) {
    for (const plugin of plugins) {
      const root = join(temporaryRoot, `${target.platform}-${target.arch}`, plugin.id.slice("official:".length));
      const runtimeRootForPlugin = join(root, "runtime");
      const runtimeOutput = join(runtimeRootForPlugin, "ling-document-processing.mjs");
      await mkdir(dirname(runtimeOutput), { recursive: true });
      await build({
        entryPoints: [resolve(runtimeRoot, "src", plugin.entryPoint)],
        bundle: true,
        platform: "node",
        format: "esm",
        target: "node22",
        outfile: runtimeOutput,
        sourcemap: false,
        legalComments: "none",
        banner: { js: 'import { createRequire as __lingCreateRequire } from "node:module"; const require = __lingCreateRequire(import.meta.url);' },
        logLevel: "warning",
      });
      await chmod(runtimeOutput, 0o755);
      if (plugin.stagePdfWorker) await cp(workerPath, join(runtimeRootForPlugin, "pdf.worker.mjs"));
      if (plugin.stageCanvas) await stageCanvasRuntime(root, target.platform, target.arch);
      await mkdir(join(root, ".ling-plugin"), { recursive: true });
      await writeFile(join(root, ".ling-plugin", "plugin.json"), `${JSON.stringify({
        id: `bundled:${plugin.id.slice("official:".length)}`,
        displayName: plugin.displayName,
        version: "0.1.0",
        lingInterfaceVersion: "2",
        sourceKind: "bundled",
        trustLevel: "internal",
        description: plugin.description,
        trustSummary: "Ling-signed local document processing runtime.",
        contributions: [{ kind: "runner", id: `document-processing:${plugin.id.slice("official:".length)}`, path: "runtime/ling-document-processing.mjs" }],
        healthChecks: [{ id: "document-processing-runtime", label: "Document processing runtime", kind: "binary" }],
      }, null, 2)}\n`);
      const command = process.execPath;
      const args = [packageScript, "--root", root, "--output", outputRoot, "--pluginId", plugin.id,
        "--platform", target.platform, "--arch", target.arch, "--version", "0.1.0", "--channel", "dev",
        "--releaseTag", "local-dev"];
      const child = await import("node:child_process").then(({ spawn }) => spawn(command, args, { stdio: "inherit", cwd: repositoryRoot }));
      const code = await new Promise((resolveExit) => child.once("exit", resolveExit));
      if (code !== 0) throw new Error(`document_processing_package_failed:${plugin.id}:${target.platform}-${target.arch}`);
    }
  }
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}

async function stageCanvasRuntime(root, platform, arch) {
  const runtimeNodeModules = join(root, "runtime", "node_modules", "@napi-rs");
  await mkdir(runtimeNodeModules, { recursive: true });
  const canvasManifest = require.resolve("@napi-rs/canvas/package.json", { paths: [runtimeRoot] });
  await cp(dirname(canvasManifest), join(runtimeNodeModules, "canvas"), { recursive: true });
  const nativeName = platform === "darwin" && arch === "arm64"
    ? "@napi-rs/canvas-darwin-arm64"
    : platform === "win32" && arch === "x64"
      ? "@napi-rs/canvas-win32-x64-msvc"
      : undefined;
  if (!nativeName) return;
  let nativeManifest;
  try { nativeManifest = require.resolve(`${nativeName}/package.json`, { paths: [runtimeRoot] }); }
  catch {
    const override = process.env.LING_DOCUMENT_PROCESSING_CANVAS_NATIVE_DIR;
    const packagePrefix = `${nativeName.replace("/", "+")}@`;
      const localEntries = (await readdir(join(repositoryRoot, "node_modules/.pnpm"))).filter((entry) => entry.startsWith(packagePrefix));
      const local = localEntries.find((entry) => entry.startsWith(`${packagePrefix}1.1.0`)) ?? localEntries.sort().at(-1);
    if (local) nativeManifest = join(repositoryRoot, "node_modules/.pnpm", local, "node_modules", nativeName, "package.json");
    else if (override) nativeManifest = `${resolve(override, "package")}/package.json`;
    else throw new Error(`Missing ${nativeName}. Install the target optional dependency or set LING_DOCUMENT_PROCESSING_CANVAS_NATIVE_DIR.`);
  }
  await cp(dirname(nativeManifest), join(runtimeNodeModules, nativeName.slice("@napi-rs/".length)), { recursive: true });
}

function arg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
