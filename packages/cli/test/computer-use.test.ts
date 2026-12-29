import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { promisify } from "node:util";
import test from "node:test";
import { resolve } from "node:path";

const execFileAsync = promisify(execFile);
const cliPath = resolve(import.meta.dirname, "../dist/index.js");

test("ling computer capabilities uses the daemon route and scoped token", async () => {
  let requestHeaders: Record<string, string | string[] | undefined> = {};
  const server = createServer((request, response) => {
    requestHeaders = request.headers;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ cwd: "/tmp/work", provider: "unavailable", capabilities: [], maxElements: 512 }));
  });
  await new Promise<void>((resolveStart) => server.listen(0, "127.0.0.1", resolveStart));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const result = await execFileAsync(process.execPath, [
      cliPath, "--daemon-url", `http://127.0.0.1:${address.port}`, "--cwd", "/tmp/work",
      "computer", "capabilities", "--json",
    ], {
      env: { ...process.env, LING_COMPUTER_USE_ROUTE_TOKEN: "cli-route-token" },
    });
    assert.equal(JSON.parse(result.stdout).provider, "unavailable");
    assert.equal(requestHeaders["x-ling-computer-use-token"], "cli-route-token");
    assert.match(String(requestHeaders.host), /127\.0\.0\.1/u);
  } finally {
    await new Promise<void>((resolveClose, rejectClose) => server.close((error) => error ? rejectClose(error) : resolveClose()));
  }
});
