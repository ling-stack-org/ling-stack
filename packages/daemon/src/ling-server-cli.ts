#!/usr/bin/env node
import { createPrivateKey, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import lockfile from "proper-lockfile";
import { LingServerRelayAffinityV1, LingServerRelayManager, LingServerSignalingManager, SqliteLingServerRelayStore, SqliteLingServerSignalingStore } from "@ling-stack/core";
import type { RemoteP256PublicJwkV1 } from "@ling-stack/contracts";
import {
  fingerprintPublicJwkSync, lingServerPeerEnrollmentSigningBytes, turnWebRtcRouteMetadataDigestV1, validateLingServerIdentityV1,
  validateReceiptSharingConfiguration, verifyLingServerEs256,
} from "@ling-stack/remote-protocol";
import { LingServerControlPlaneServer } from "./features/ling-server/control-plane-server.js";
import { loadTurnCredentialIssuer } from "./features/ling-server/turn-credentials.js";
import { exportEnrollments, initializeAuthority, issueGrant, openControlState, readAuthority, writeNewJson } from "./features/ling-server/local-authority.js";
import { readPrivateDeviceFile } from "./features/device-support/private-device-file.js";

const DEFAULT_RELAY_DRAIN_TIMEOUT_MS = 30_000;
const MAX_RELAY_DRAIN_TIMEOUT_MS = 10 * 60_000;

const usage = `ling-server init --state-dir DIR --origin HTTPS_ORIGIN
ling-server serve --state-dir DIR --host HOST --port PORT --tls-cert FILE --tls-key FILE [--turn-config FILE]
ling-server grant --state-dir DIR --installation-id ID --out FILE
ling-server export --state-dir DIR --pc PC_PEER --mobile MOBILE_PEER --out FILE
ling-server check --state-dir DIR --tls-cert FILE --tls-key FILE [--turn-config FILE]
ling-server health --url HTTPS_URL [--ca FILE] [--server-name HOSTNAME] [--server-fingerprint=FINGERPRINT]`;

function options(args: string[], names: string[], optional: string[] = []): Record<string, string> {
  const { values } = parseArgs({ args, strict: true, options: Object.fromEntries([...names, ...optional].map(key => [key, { type: "string" }])) });
  for (const key of names) {
    if (typeof values[key] !== "string" || !values[key].trim()) throw new Error("Required option --" + key);
  }
  return values as Record<string, string>;
}

async function serve(dir: string, flags: Record<string, string>) {
  const port = Number(flags.port);
  if (!/^\d+$/.test(flags.port) || !Number.isInteger(port) || port > 65535) throw new Error("Expected TCP port 0–65535");
  const authority = readAuthority(dir);
  // Validate the deployment boundary before taking the listener lock or
  // opening the control database. A bad certificate or TURN pair must fail
  // during startup rather than leave a half-started server behind.
  checkTlsConfiguration(authority.identity, flags["tls-cert"], flags["tls-key"]);
  const worker = relayWorkerFromEnvironment(authority.identity.serverId);
  if (flags["turn-config"] !== undefined) await checkTurnConfiguration(flags["turn-config"], authority.identity);
  const tls = { key: readFileSync(flags["tls-key"]), cert: readFileSync(flags["tls-cert"]) };
  const release = await lockfile.lock(dir, { lockfilePath: resolve(dir, "listener.lock"), retries: 0, stale: 10_000 });
  try {
    const { manager, store } = openControlState(dir, authority);
    try {
      const { serverId } = authority.identity;
      const signaling = new LingServerSignalingManager({ serverId, store: new SqliteLingServerSignalingStore({ database: store.database }) });
      const relay = new LingServerRelayManager({ serverId, store: new SqliteLingServerRelayStore({ database: store.database }) });
      const issueTurnCredentials = flags["turn-config"] === undefined ? undefined
        : await loadTurnCredentialIssuer(resolve(flags["turn-config"]), manager, store.database);
      const server = new LingServerControlPlaneServer({ host: flags.host, port, tls, manager, signaling, relay,
        relayAffinity: worker?.affinity, issueTurnCredentials });
      const address = await server.listen();
      try {
        const shutdown = waitForShutdown(worker);
        process.stdout.write(JSON.stringify({ listening: address, identity: authority.identity }) + "\n");
        await shutdown;
      } finally { await server.close(); }
    } finally { store.close(); }
  } finally { await release(); }
}

function relayWorkerFromEnvironment(serverId: string) {
  const workerId = process.env.LING_SERVER_RELAY_WORKER_ID;
  const workersValue = process.env.LING_SERVER_RELAY_WORKERS;
  const raw = process.env.LING_SERVER_RELAY_DRAIN_TIMEOUT_MS;
  if (workerId === undefined && workersValue === undefined) {
    if (raw !== undefined) throw new Error("LING_SERVER_RELAY_DRAIN_TIMEOUT_MS requires relay worker affinity configuration.");
    return undefined;
  }
  if (workerId === undefined || workersValue === undefined) {
    throw new Error("LING_SERVER_RELAY_WORKER_ID and LING_SERVER_RELAY_WORKERS must be provided together.");
  }
  const workerIds = workersValue.split(",").map(value => value.trim());
  if (workerIds.some(id => !id) || new Set(workerIds).size !== workerIds.length) {
    throw new Error("LING_SERVER_RELAY_WORKERS requires distinct, non-empty worker IDs.");
  }
  const timeoutMs = raw === undefined ? DEFAULT_RELAY_DRAIN_TIMEOUT_MS : Number(raw);
  if ((raw !== undefined && !/^\d+$/.test(raw)) || timeoutMs <= 0 || timeoutMs > MAX_RELAY_DRAIN_TIMEOUT_MS) {
    throw new Error(`LING_SERVER_RELAY_DRAIN_TIMEOUT_MS must be between 1 and ${MAX_RELAY_DRAIN_TIMEOUT_MS}.`);
  }
  return { affinity: new LingServerRelayAffinityV1({ serverId, workerId, workerIds }), timeoutMs };
}

async function waitForShutdown(worker: ReturnType<typeof relayWorkerFromEnvironment>): Promise<void> {
  let stopImmediately = false;
  let wake: () => void;
  const interrupt = () => { stopImmediately = true; wake(); };
  const terminate = () => {
    if (worker?.affinity.state === "draining") interrupt();
    else wake();
  };
  try {
    await new Promise<void>(resolve => {
      wake = resolve;
      process.on("SIGINT", interrupt);
      process.on("SIGTERM", terminate);
    });
    if (!worker || stopImmediately) return;
    // Use monotonic time so a wall-clock adjustment cannot extend shutdown.
    const deadline = performance.now() + worker.timeoutMs;
    const { workerId, activeRouteCount, drainDeadlineAt } = worker.affinity.beginDrain(worker.timeoutMs);
    process.stdout.write(JSON.stringify({ draining: { workerId, activeRouteCount, drainDeadlineAt } }) + "\n");
    if (!activeRouteCount) return;
    while (!stopImmediately) {
      const remaining = deadline - performance.now();
      if (remaining <= 0) return;
      await delay(Math.min(100, Math.ceil(remaining)));
      if (stopImmediately || performance.now() >= deadline || !worker.affinity.snapshot().activeRouteCount) return;
    }
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
  }
}

function checkTlsConfiguration(identity: ReturnType<typeof readAuthority>["identity"], certificatePath: string, keyPath: string) {
  const origin = new URL(identity.origin);
  if (origin.protocol !== "https:") throw new Error("Ling Server origin must use HTTPS.");
  const certificate = new X509Certificate(readFileSync(resolve(certificatePath)));
  const key = createPrivateKey(readPrivateDeviceFile(resolve(keyPath), 1024 * 1024));
  if (!certificate.checkPrivateKey(key)) throw new Error("TLS certificate and private key do not match.");
  const validFrom = Date.parse(certificate.validFrom);
  const validTo = Date.parse(certificate.validTo);
  const now = Date.now();
  if (!Number.isFinite(validFrom) || !Number.isFinite(validTo) || validFrom > now || validTo <= now) {
    throw new Error("TLS certificate is outside its validity period.");
  }
  if (certificate.checkHost(origin.hostname) === undefined) {
    throw new Error(`TLS certificate does not cover the Ling Server origin hostname ${origin.hostname}.`);
  }
  return {
    origin: identity.origin,
    subject: certificate.subject,
    validFrom: certificate.validFrom,
    validTo: certificate.validTo,
    hostname: origin.hostname,
  };
}

async function checkTurnConfiguration(path: string, identity: ReturnType<typeof readAuthority>["identity"]) {
  const configPath = resolve(path);
  const raw = JSON.parse(readPrivateDeviceFile(configPath, 64 * 1024)) as Record<string, unknown>;
  if (!raw || Array.isArray(raw) || typeof raw.secretFile !== "string" || !Array.isArray(raw.urls)
    || !raw.urls.length || !raw.urls.every(value => typeof value === "string" && value.length > 0)
    || !Array.isArray(raw.pairFiles) || !raw.pairFiles.length || !raw.pairFiles.every(value => typeof value === "string")
    || !Number.isSafeInteger(raw.maxActiveRoutesPerPeer) || Number(raw.maxActiveRoutesPerPeer) < 1
    || Number(raw.maxActiveRoutesPerPeer) > 64) {
    throw new Error("Invalid TURN configuration or per-peer active route limit.");
  }
  turnWebRtcRouteMetadataDigestV1(raw.urls);
  const secret = readPrivateDeviceFile(String(raw.secretFile), 1024).trim();
  if (!/^[A-Za-z0-9_+/=-]{32,256}$/.test(secret)) throw new Error("Invalid TURN shared secret file.");
  for (const pairPath of raw.pairFiles) {
    const selection = validateReceiptSharingConfiguration(JSON.parse(readPrivateDeviceFile(String(pairPath), 32 * 1024)));
    if (selection.server.serverId !== identity.serverId || selection.server.identityEpoch !== identity.identityEpoch
      || selection.server.publicKeyFingerprint !== identity.publicKeyFingerprint) {
      throw new Error("TURN pair pins another server.");
    }
    for (const { serverSignature, ...unsigned } of [selection.pcEnrollment, selection.mobileEnrollment]) {
      if (!await verifyLingServerEs256(identity.publicKeyJwk, lingServerPeerEnrollmentSigningBytes(unsigned), serverSignature)) {
        throw new Error("TURN pair enrollment signature is invalid.");
      }
    }
  }
  return { configPath, urls: raw.urls, pairFiles: raw.pairFiles, maxActiveRoutesPerPeer: raw.maxActiveRoutesPerPeer };
}

async function check(dir: string, flags: Record<string, string>) {
  const authority = readAuthority(dir);
  const tls = checkTlsConfiguration(authority.identity, flags["tls-cert"], flags["tls-key"]);
  relayWorkerFromEnvironment(authority.identity.serverId);
  const turn = flags["turn-config"] === undefined ? undefined : await checkTurnConfiguration(flags["turn-config"], authority.identity);
  console.log(JSON.stringify({ ok: true, stateDir: resolve(dir), serverId: authority.identity.serverId, tls, ...(turn ? { turn } : {}) }));
}

function requestJson(urlText: string, caPath?: string, serverName?: string): Promise<{ status: number; body: unknown }> {
  const url = new URL(urlText);
  if (url.protocol !== "https:") throw new Error("Ling Server health URL must use HTTPS.");
  return new Promise((resolvePromise, reject) => {
    const request = httpsRequest({
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname + url.search,
      method: "GET",
      ca: caPath === undefined ? undefined : readFileSync(resolve(caPath)),
      ...(serverName === undefined ? {} : { servername: serverName }),
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    }, response => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => { body += chunk; });
      response.on("end", () => {
        let parsed: unknown;
        try { parsed = JSON.parse(body); } catch { reject(new Error(`Ling Server health returned invalid JSON (${response.statusCode ?? 0}).`)); return; }
        resolvePromise({ status: response.statusCode ?? 0, body: parsed });
      });
      response.on("error", reject);
    });
    request.on("error", reject);
    request.end();
  });
}

async function health(flags: Record<string, string>) {
  const base = new URL(flags.url);
  if (base.protocol !== "https:") throw new Error("Ling Server health URL must use HTTPS.");
  const healthUrl = new URL("/v1/health", base).toString();
  const identityUrl = new URL("/v1/identity", base).toString();
  const healthResult = await requestJson(healthUrl, flags.ca, flags["server-name"]);
  const identityResult = await requestJson(identityUrl, flags.ca, flags["server-name"]);
  if (healthResult.status !== 200 || identityResult.status !== 200) {
    throw new Error(`Ling Server health probe failed (${healthResult.status}/${identityResult.status}).`);
  }
  const identity = validateLingServerIdentityV1(identityResult.body);
  const healthBody = healthResult.body as Record<string, unknown>;
  if (healthBody.ok !== true || healthBody.protocolVersion !== 1 || healthBody.serverId !== identity.serverId) {
    throw new Error("Ling Server health response is inconsistent with its identity.");
  }
  if (flags["server-fingerprint"] !== undefined && flags["server-fingerprint"] !== identity.publicKeyFingerprint) {
    throw new Error("Ling Server identity fingerprint does not match the pinned value.");
  }
  console.log(JSON.stringify({ ok: true, url: base.toString(), serverId: identity.serverId,
    serverFingerprint: fingerprintPublicJwkSync(identity.publicKeyJwk as RemoteP256PublicJwkV1),
    health: healthBody }));
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h") { console.log(usage); return; }
  if (command === "init") {
    const flags = options(args, ["state-dir", "origin"]);
    console.log(JSON.stringify(initializeAuthority(resolve(flags["state-dir"]), flags.origin)));
  } else if (command === "grant") {
    const flags = options(args, ["state-dir", "installation-id", "out"]);
    writeNewJson(resolve(flags.out), issueGrant(resolve(flags["state-dir"]), flags["installation-id"]));
  } else if (command === "export") {
    const flags = options(args, ["state-dir", "pc", "mobile", "out"]);
    writeNewJson(resolve(flags.out), await exportEnrollments(resolve(flags["state-dir"]), flags.pc, flags.mobile));
  } else if (command === "check") {
    const flags = options(args, ["state-dir", "tls-cert", "tls-key"], ["turn-config"]);
    await check(resolve(flags["state-dir"]), flags);
  } else if (command === "health") {
    // A SHA-256 base64url fingerprint can start with '-' or '--'. Bind only
    // that exact value shape so parseArgs still rejects missing arguments.
    const pin = args.indexOf("--server-fingerprint");
    if (pin >= 0 && /^-[A-Za-z0-9_-]{42}$/u.test(args[pin + 1] ?? "")) {
      args.splice(pin, 2, `--server-fingerprint=${args[pin + 1]}`);
    }
    const flags = options(args, ["url"], ["ca", "server-name", "server-fingerprint"]);
    await health(flags);
  } else if (command === "serve") {
    const flags = options(args, ["state-dir", "host", "port", "tls-cert", "tls-key"], ["turn-config"]);
    await serve(resolve(flags["state-dir"]), flags);
  } else {
    throw new Error(usage);
  }
}

await main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
