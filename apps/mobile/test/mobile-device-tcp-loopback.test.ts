import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

test("Apple Network TCP preserves the open connection and frames consecutive responses", {
  skip: process.platform !== "darwin" && "Apple Network.framework requires macOS",
}, async t => {
  const build = await mkdtemp(join(tmpdir(), "ling-tcp-loopback-"));
  t.after(() => rm(build, { recursive: true, force: true }));
  const binary = join(build, "TcpLoopback");
  await run("xcrun", [
    "swiftc", "-swift-version", "5",
    fileURLToPath(new URL("../modules/ling-device-tcp/ios/LingDeviceTcpConnection.swift", import.meta.url)),
    fileURLToPath(new URL("./fixtures/TcpLoopback.swift", import.meta.url)),
    "-o", binary,
  ], { timeout: 120_000 });

  const commands: number[] = [];
  const connections = new Set<Socket>();
  const server = createServer(socket => {
    connections.add(socket);
    socket.on("close", () => connections.delete(socket));
    socket.on("data", (bytes: Buffer) => {
      for (const command of bytes) {
        commands.push(command);
        if (command === 1 || command === 2) {
          socket.write(Buffer.from([command]));
          setTimeout(() => socket.write(Buffer.from([command + 10])), 10);
        } else if (command === 3) {
          socket.write(Buffer.from([0, 3, 0, 0]));
          setTimeout(() => socket.write(Buffer.from([0, 3, 1, 3, 0])), 10);
        } else if (command === 6) {
          socket.end(Buffer.from([0, 6, 0, 0, 0, 3, 1]));
        }
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    for (const socket of connections) socket.destroy();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  await run(binary, [String(address.port)], { timeout: 15_000 });
  assert.deepEqual(commands, [1, 2, 3, 4, 6]);
});
