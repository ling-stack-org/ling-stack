import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

/** Starts the production CLI and obtains its ephemeral loopback address from its inherited startup pipe. */
export function launchDeviceSupportDaemon(home: string, workspace: string, authToken: string, environment: NodeJS.ProcessEnv) {
  const cli = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
  const child = spawn(process.execPath, [cli], { cwd: workspace, stdio: ["ignore", "ignore", "inherit", "pipe"],
    env: { ...process.env, ...environment, LING_STACK_HOME: home, LING_STACK_DEFAULT_WORKSPACE_CWD: workspace,
      LING_STACK_AUTH_TOKEN: authToken,
      LING_STACK_HOST: "127.0.0.1", LING_STACK_PORT: "0", LING_STACK_ENGINE_AUTHORITY_FD: "3" } });
  const channel = child.stdio[3];
  assert.ok(channel instanceof Readable);
  async function endpoint() {
    const chunks: Buffer[] = [];
    for await (const bytes of channel as Readable) chunks.push(Buffer.from(bytes));
    const { baseUrl, pid } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    assert.equal(pid, child.pid);
    assert.match(baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
    return baseUrl + "/device-support";
  }
  const exited = once(child, "exit");
  return { endpoint, async kill() {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await exited;
  } };
}
