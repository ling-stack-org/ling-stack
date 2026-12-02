import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { createSqliteRunStore, resolveStoragePaths, type SecretResolver } from "@ling-stack/core";
import { ControlPlaneEventHub } from "../dist/features/control-plane/events.js";
import { ProviderStartupRefreshService } from "../dist/features/providers/startup-refresh.js";

test("provider startup shutdown disconnects an in-flight check without publishing a failure", { timeout: 10_000 }, async t => {
  const cwd = await mkdtemp(join(tmpdir(), "ling-provider-startup-shutdown-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const paths = resolveStoragePaths(cwd, { userRootDir: join(cwd, "home"), workspaceStateLocation: "user-data-dir", env: {} });
  const store = createSqliteRunStore(cwd, paths.workspace);
  const modelServer = createServer();
  const secretResolver: SecretResolver = {
    status: ref => ({ ref, kind: "env", configured: false, errorCode: "secret_missing" }),
    resolve: ref => ({ ref, configured: false }),
  };
  const service = new ProviderStartupRefreshService({ secretResolver, controlPlaneEvents: new ControlPlaneEventHub() });
  let refresh: ReturnType<typeof service.start> | undefined;

  try {
    modelServer.listen(0, "127.0.0.1");
    await once(modelServer, "listening", { signal: t.signal });
    const address = modelServer.address();
    assert.ok(address && typeof address === "object");
    const provider = store.createProviderPreset({
      kind: "openai-compatible", displayName: "Startup check fixture", providerId: "startup-fixture",
      model: "fixture-model", api: "openai-completions", baseUrl: `http://127.0.0.1:${address.port}`,
      authHeader: false, capabilities: ["chat"], enabled: true,
    }, new Date().toISOString());
    const accepted = once(modelServer, "request", { signal: t.signal });
    refresh = service.start(cwd, store);
    const [, response] = await accepted as [unknown, ServerResponse];
    const disconnected = once(response, "close", { signal: t.signal });

    service.beginShutdown();
    const drained = await Promise.race([
      Promise.all([disconnected, service.waitForIdle()]).then(() => true),
      setTimeout(2_000, false, { ref: false }),
    ]);

    assert.equal(drained, true, "shutdown must close the request within Desktop's stop window");
    assert.deepEqual(await refresh, []);
    assert.equal(store.getProviderPreset(provider.id)?.lastCheck, undefined);
  } finally {
    const closed = new Promise<void>((resolve, reject) => modelServer.close(error => error ? reject(error) : resolve()));
    modelServer.closeAllConnections();
    await refresh;
    store.close();
    await closed;
  }
});
