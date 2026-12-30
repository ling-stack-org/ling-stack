import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import type { JsonValue } from "@ling-stack/contracts";
import { LinuxSshAdapterError, LinuxSshTargetExecutorError, type LinuxSshTargetExecutor as LinuxSshTargetExecutorContract } from "./device-linux.js";

const runFile = promisify(execFile);
const MAX_OUTPUT_BYTES = 256 * 1024;
const HOST_PATTERN = /^(?:[A-Za-z0-9](?:[A-Za-z0-9.-]{0,253}[A-Za-z0-9])?|\[[0-9A-Fa-f:.]+\])$/u;
const USER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u;

export interface LinuxSshTargetExecutorOptions {
  readonly connectionRef: string;
  readonly identityFile?: string;
  readonly knownHostsFile?: string;
  readonly connectTimeoutSeconds?: number;
  readonly runner?: LinuxSshCommandRunner;
}

export interface LinuxSshCommandRunner {
  (file: string, args: readonly string[], options: { readonly signal?: AbortSignal; readonly timeout: number; readonly maxBuffer: number }): Promise<{
    readonly stdout: string;
    readonly stderr: string;
  }>;
}

interface ParsedConnection {
  readonly host: string;
  readonly user?: string;
  readonly port: number;
}

class ProbeUnreachable extends Error {}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Expected a Linux SSH executor configuration object");
  return value as Record<string, unknown>;
}

function parseConnectionRef(value: unknown): ParsedConnection {
  if (typeof value !== "string" || value.length > 512) throw new TypeError("Linux SSH connectionRef is invalid");
  let url: URL;
  try { url = new URL(value); } catch { throw new TypeError("Linux SSH connectionRef is invalid"); }
  if (url.protocol !== "ssh:" || (url.pathname !== "" && url.pathname !== "\/" ) || url.search || url.hash || url.password) {
    throw new TypeError("Linux SSH connectionRef must be an ssh URL without path, query, or password");
  }
  const host = url.hostname;
  if (!HOST_PATTERN.test(host)) throw new TypeError("Linux SSH host is invalid");
  const user = url.username ? decodeURIComponent(url.username) : undefined;
  if (user !== undefined && !USER_PATTERN.test(user)) throw new TypeError("Linux SSH user is invalid");
  const port = url.port ? Number(url.port) : 22;
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new TypeError("Linux SSH port is invalid");
  return { host, ...(user ? { user } : {}), port };
}

export function parseLinuxSshTargetExecutorOptions(value: unknown): LinuxSshTargetExecutorOptions {
  const input = record(value);
  const allowed = ["connectionRef", "identityFile", "knownHostsFile", "connectTimeoutSeconds", "runner"];
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new TypeError("Unknown Linux SSH executor configuration field");
  parseConnectionRef(input.connectionRef);
  for (const key of ["identityFile", "knownHostsFile"] as const) {
    if (input[key] !== undefined && (typeof input[key] !== "string" || input[key].length === 0 || input[key].length > 4096 || /[\x00\r\n]/u.test(input[key]))) {
      throw new TypeError(`Linux SSH ${key} is invalid`);
    }
  }
  if (input.connectTimeoutSeconds !== undefined && (typeof input.connectTimeoutSeconds !== "number" || !Number.isInteger(input.connectTimeoutSeconds) || input.connectTimeoutSeconds < 1 || input.connectTimeoutSeconds > 30)) {
    throw new TypeError("Linux SSH connectTimeoutSeconds is invalid");
  }
  if (input.runner !== undefined && typeof input.runner !== "function") throw new TypeError("Linux SSH runner is invalid");
  return {
    connectionRef: input.connectionRef as string,
    ...(input.identityFile === undefined ? {} : { identityFile: input.identityFile as string }),
    ...(input.knownHostsFile === undefined ? {} : { knownHostsFile: input.knownHostsFile as string }),
    ...(input.connectTimeoutSeconds === undefined ? {} : { connectTimeoutSeconds: input.connectTimeoutSeconds as number }),
    ...(input.runner === undefined ? {} : { runner: input.runner as LinuxSshCommandRunner }),
  };
}

const defaultRunner: LinuxSshCommandRunner = async (file, args, options) => {
  const result = await runFile(file, [...args], {
    encoding: "utf8", signal: options.signal, timeout: options.timeout, maxBuffer: options.maxBuffer,
    env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LANG: "C", LC_ALL: "C" },
  });
  return { stdout: result.stdout, stderr: result.stderr };
};

function safeLine(value: string, field: string): string {
  const line = value.trim().split(/\r?\n/u, 1)[0] ?? "";
  if (!line || line.length > 256 || /[\x00-\x1f\x7f]/u.test(line)) throw new LinuxSshTargetExecutorError("service_unavailable", `Linux SSH ${field} is unavailable`);
  return line;
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (typeof value === "object") return Object.values(value as Record<string, unknown>).every(isJsonValue);
  return false;
}

function mapFailure(error: unknown): LinuxSshTargetExecutorError {
  if (error instanceof LinuxSshTargetExecutorError) return error;
  const failure = error as { readonly code?: string | number; readonly killed?: boolean; readonly stderr?: string };
  const stderr = typeof failure.stderr === "string" ? failure.stderr.toLowerCase() : "";
  if (failure.killed || failure.code === "ETIMEDOUT") return new LinuxSshTargetExecutorError("timeout");
  if (stderr.includes("permission denied") || stderr.includes("publickey") || stderr.includes("authentication")) {
    return new LinuxSshTargetExecutorError("authentication_required");
  }
  if (stderr.includes("host key verification failed") || stderr.includes("could not resolve hostname")) {
    return new LinuxSshTargetExecutorError("connection_failed");
  }
  if (stderr.includes("no route to host") || stderr.includes("network is unreachable") || stderr.includes("connection timed out")) {
    return new LinuxSshTargetExecutorError("device_offline");
  }
  if (stderr.includes("connection refused")) return new LinuxSshTargetExecutorError("connection_failed");
  return new LinuxSshTargetExecutorError("service_unavailable");
}

/**
 * Read-only Linux network executor. Remote commands are fixed argv lists. No
 * shell fragment or caller-provided command is accepted by this boundary.
 */
export class LinuxSshCommandTargetExecutor implements LinuxSshTargetExecutorContract {
  readonly #connection: ParsedConnection;
  readonly #identityFile?: string;
  readonly #knownHostsFile?: string;
  readonly #timeoutSeconds: number;
  readonly #runner: LinuxSshCommandRunner;

  constructor(options: LinuxSshTargetExecutorOptions) {
    const config = parseLinuxSshTargetExecutorOptions(options);
    this.#connection = parseConnectionRef(config.connectionRef);
    this.#identityFile = config.identityFile;
    this.#knownHostsFile = config.knownHostsFile;
    this.#timeoutSeconds = config.connectTimeoutSeconds ?? 8;
    this.#runner = config.runner ?? defaultRunner;
  }

  async describe(signal?: AbortSignal) {
    const [hostname, architecture, kernelVersion, osVersion] = await Promise.all([
      this.#remote(["hostname"], signal),
      this.#remote(["uname", "-m"], signal),
      this.#remote(["uname", "-r"], signal),
      this.#remote(["uname", "-o"], signal),
    ]);
    const normalized = {
      hostname: safeLine(hostname, "hostname"), architecture: safeLine(architecture, "architecture"),
      kernelVersion: safeLine(kernelVersion, "kernel version"), osVersion: safeLine(osVersion, "OS version"),
    };
    const stableId = createHash("sha256").update(JSON.stringify([this.#connection, normalized.hostname])).digest("hex");
    return { stableId, displayName: normalized.hostname, ...normalized };
  }

  async readNetwork(signal?: AbortSignal): Promise<JsonValue> {
    const output = await this.#remote(["ip", "-j", "address", "show"], signal);
    let parsed: unknown;
    try { parsed = JSON.parse(output); } catch { throw new LinuxSshTargetExecutorError("service_unavailable", "Linux network state is not valid JSON"); }
    if (!isJsonValue(parsed) || !Array.isArray(parsed)) throw new LinuxSshTargetExecutorError("service_unavailable", "Linux network state is not a JSON array");
    return { interfaces: parsed };
  }

  async probeReachability(input: { readonly host: string; readonly port?: number; readonly timeoutMs?: number; readonly signal?: AbortSignal }): Promise<JsonValue> {
    if (!HOST_PATTERN.test(input.host) || (input.port !== undefined && (!Number.isInteger(input.port) || input.port < 1 || input.port > 65_535))
      || (input.timeoutMs !== undefined && (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 100 || input.timeoutMs > 10_000))) {
      throw new LinuxSshAdapterError("invalid_request", "Linux reachability target is invalid");
    }
    const port = input.port ?? 22;
    const timeoutSeconds = Math.max(1, Math.ceil((input.timeoutMs ?? 1_000) / 1_000));
    try {
      await this.#remote(["nc", "-z", "-w", String(timeoutSeconds), input.host, String(port)], input.signal);
      return { host: input.host, port, reachable: true };
    } catch (error) {
      if (!(error instanceof ProbeUnreachable)) throw error;
      return { host: input.host, port, reachable: false, reason: "connection_failed" };
    }
  }

  async #remote(command: readonly string[], signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    const destination = this.#connection.user ? `${this.#connection.user}@${this.#connection.host}` : this.#connection.host;
    const args = ["-T", "-F", "/dev/null", "-o", "BatchMode=yes", "-o", "LogLevel=ERROR",
      "-o", "StrictHostKeyChecking=yes", "-o", `ConnectTimeout=${this.#timeoutSeconds}`,
      ...(this.#knownHostsFile ? ["-o", "GlobalKnownHostsFile=/dev/null", "-o", "UpdateHostKeys=no", "-o", `UserKnownHostsFile=${this.#knownHostsFile}`] : []),
      ...(this.#identityFile ? ["-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none", "-i", this.#identityFile] : []),
      ...(this.#connection.port === 22 ? [] : ["-p", String(this.#connection.port)]), destination, ...command];
    try {
      const result = await this.#runner("/usr/bin/ssh", args, { signal, timeout: this.#timeoutSeconds * 1_000 + 2_000, maxBuffer: MAX_OUTPUT_BYTES });
      signal?.throwIfAborted();
      if (Buffer.byteLength(result.stdout) > MAX_OUTPUT_BYTES) throw new LinuxSshTargetExecutorError("service_unavailable", "Linux SSH response is too large");
      return result.stdout;
    } catch (error) {
      signal?.throwIfAborted();
      // OpenSSH returns 255 on transport failure and propagates the remote exit status otherwise.
      if (command[0] === "nc" && error instanceof Error && "code" in error && error.code === 1 &&
        "stderr" in error && typeof error.stderr === "string" &&
        (!error.stderr.trim() || /connection refused|timed out|no route to host|network is unreachable/iu.test(error.stderr))) {
        throw new ProbeUnreachable();
      }
      throw mapFailure(error);
    }
  }
}
