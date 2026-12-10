import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && specifier.endsWith(".js") && context.parentURL?.endsWith(".ts")) {
      return nextResolve(specifier.slice(0, -3) + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
});

const src = "../apps/desktop/main/cua-driver/";
const { createCuaDriverStateRoot, reverifyCuaDriverStateRoot } = await import(src + "state-root.ts");
const { createWin32CuaDriverStateRootProtector } = await import(src + "adapters/win32-state-root.ts");
const { WIN32_KERNEL_SYSTEM_ROOT, createBoundedWin32CommandRunner } = await import(src + "adapters/win32-command.ts");
const { createWin32ExecutableSpawnLeaseAcquirer } = await import(src + "adapters/win32-executable-lease.ts");
const systemRoot = await realpath(WIN32_KERNEL_SYSTEM_ROOT);
const runner = createBoundedWin32CommandRunner();
const platformProtector = createWin32CuaDriverStateRootProtector({
  systemRoot,
  commandRunner: {
    async run(invocation) {
      const result = await runner.run(invocation);
      if (invocation.environment.LING_CUA_STATE_ROOT) {
        const acl = JSON.parse(result.stdout);
        console.log(JSON.stringify({
          verdict: acl.verdict,
          errorId: acl.errorId,
          ownerMatches: acl.ownerSid === acl.currentUserSid,
          protected: acl.protected,
          icaclsExitCode: acl.icaclsExitCode,
          icaclsOutputPresent: acl.icaclsOutputPresent,
          rules: acl.rules?.map(({ sid, ...rule }) => ({ currentUser: sid === acl.currentUserSid, ...rule })),
        }));
      }
      return result;
    },
  },
});
const userDataPath = await mkdtemp(join(tmpdir(), "ling-cua-catalog-state-"));
try {
  const stateRoot = await createCuaDriverStateRoot({ platform: "win32", userDataPath, platformProtector });
  await reverifyCuaDriverStateRoot({ platform: "win32", stateRoot, platformProtector });
  const executablePath = join(userDataPath, "ling-cua-driver.exe");
  await copyFile(join(systemRoot, "System32", "whoami.exe"), executablePath);
  const executableDigest = createHash("sha256").update(await readFile(executablePath)).digest("hex");
  const acquire = createWin32ExecutableSpawnLeaseAcquirer({
    systemRoot,
    spawnProcess(path, args, options) {
      const script = Buffer.from(args.at(-1), "base64").toString("utf16le")
        .replace('    if ($LASTEXITCODE -ne 0 -or $links.Count -ne 1)', '    [Console]::Error.WriteLine("fsutil exit=$LASTEXITCODE links=$($links.Count)")\n    if ($LASTEXITCODE -ne 0 -or $links.Count -ne 1)')
        .replace('  [Console]::Error.WriteLine("LING_CUA_SPAWN_LEASE_FAILED_V1")', '  [Console]::Error.WriteLine("lease error: " + $_.Exception.Message)');
      const child = spawn(path, [...args.slice(0, -1), Buffer.from(script, "utf16le").toString("base64")], options);
      child.stderr.setEncoding("utf8").on("data", value => process.stderr.write(value));
      return child;
    },
  });
  const lease = await acquire({executablePath, executableDigest, signal: new AbortController().signal});
  await lease.release();
  console.log("Windows native executable lease acquired and released");
} finally {
  await rm(userDataPath, { force: true, recursive: true, maxRetries: 5 });
}
