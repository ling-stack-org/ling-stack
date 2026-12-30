import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { availableParallelism, networkInterfaces, totalmem } from "node:os";
import { posix } from "node:path";
import { promisify } from "node:util";
import type { JsonValue } from "@ling-stack/contracts";
import { PcTargetExecutorError, type PcTargetDescription, type PcPlatformV1, type PcTargetExecutor } from "./device-pc.js";

export interface LocalPcTargetExecutorOptions {
  readonly serviceNames?: readonly string[];
  readonly restartServiceNames?: readonly string[];
  readonly logSources?: Readonly<Record<string, { readonly path: string; readonly fields: readonly string[] }>>;
  readonly softwareVersionFiles?: Readonly<Record<string, string>>;
}

const runFile = promisify(execFile);
export const labelPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9][A-Za-z0-9_-]*)*$/u;
const versionPattern = /^[0-9]+(?:\.[0-9]+)*(?:[-+][A-Za-z0-9.-]+){0,2}$/u;

export function denied(): never { throw new PcTargetExecutorError("permission_denied", "The requested local resource is not allowed"); }
export function unavailable(): never { throw new PcTargetExecutorError("service_unavailable", "The configured local resource is unavailable"); }

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new TypeError("Expected a local PC executor configuration object");
  }
  return value as Record<string, unknown>;
}

function keys(input: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new TypeError("Unknown local PC executor configuration field");
}

function names(value: unknown, limit: number, check: (name: string) => boolean): string[] {
  if (!Array.isArray(value) || value.length > limit || new Set(value).size !== value.length
    || [...value].some(name => typeof name !== "string" || !check(name))) throw new TypeError("Invalid or duplicate local PC executor configuration name");
  return [...value];
}

function references<T>(value: unknown, parse: (value: unknown) => T): Readonly<Record<string, T>> {
  const entries = Object.entries(record(value));
  if (entries.length > 32) throw new TypeError("Too many local PC executor resource references");
  return Object.fromEntries(entries.map(([key, entry]) => {
    if (key.length > 128 || !labelPattern.test(key)) throw new TypeError("Expected a local resource alias");
    return [key, parse(entry)];
  }));
}

export function parseLocalPcTargetExecutorOptions(
  value: unknown,
  platform: PcPlatformV1,
  validService: (name: string) => boolean,
  validatePath: (path: string) => boolean = path => posix.isAbsolute(path) && posix.normalize(path) === path,
): LocalPcTargetExecutorOptions {
  function sourcePath(path: unknown): string {
    if (typeof path !== "string" || path.length > 4096 || /[\x00-\x1f\x7f]/u.test(path) || !validatePath(path)) {
      throw new TypeError("Local resource reference must be an absolute file path");
    }
    return path;
  }
  const input = record(value);
  keys(input, ["serviceNames", "restartServiceNames", "logSources", "softwareVersionFiles"]);
  const services = (value: unknown) => names(value, 64, validService);
  const sources = (value: unknown) => references(value, entry => {
    const source = record(entry);
    keys(source, ["path", "fields"]);
    const fields = names(source.fields, 16, name => /^[A-Za-z][A-Za-z0-9_]{0,63}$/u.test(name));
    if (!fields.length) throw new TypeError("Each log source requires an explicit list of scalar JSON fields");
    return { path: sourcePath(source.path), fields };
  });
  const versions = input.softwareVersionFiles === undefined ? undefined : references(input.softwareVersionFiles, sourcePath);
  if (versions && Object.hasOwn(versions, platform)) throw new TypeError(`The ${platform} version reference is provided by the operating system`);
  return {
    ...(input.serviceNames === undefined ? {} : { serviceNames: services(input.serviceNames) }),
    ...(input.restartServiceNames === undefined ? {} : { restartServiceNames: services(input.restartServiceNames) }),
    ...(input.logSources === undefined ? {} : { logSources: sources(input.logSources) }),
    ...(versions ? { softwareVersionFiles: versions } : {}),
  };
}

export async function systemOutput(binary: string, args: string[], signal?: AbortSignal, runtimeDir?: string): Promise<string> {
  signal?.throwIfAborted();
  try {
    const { stdout } = await runFile(binary, args, { encoding: "utf8", signal, timeout: 8000, maxBuffer: 256 * 1024,
      env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LANG: "C", LC_ALL: "C", ...(runtimeDir && { XDG_RUNTIME_DIR: runtimeDir }) } });
    return stdout;
  } catch (error) {
    signal?.throwIfAborted();
    const failure = error as { code?: string | number; killed?: boolean };
    if (failure.killed) throw new PcTargetExecutorError("timeout");
    if (failure.code === "EACCES" || failure.code === "EPERM") denied();
    unavailable();
  }
}

export async function readSlice(path: string, limit: number, fromEnd: boolean, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  try {
    // Windows does not provide O_NOFOLLOW. Reject aliases and verify the opened file identity.
    const expected = process.platform === "win32" ? await lstat(path, { bigint: true }) : undefined;
    if (expected && (!expected.isFile() || await realpath(path) !== path)) denied();
    const file = await open(path, expected ? "r" : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (expected) {
        const actual = await file.stat({ bigint: true });
        if (actual.dev !== expected.dev || actual.ino !== expected.ino) denied();
      }
      const info = await file.stat();
      if (!info.isFile() || (!fromEnd && info.size > limit)) unavailable();
      const start = fromEnd ? Math.max(0, info.size - limit) : 0;
      const content = Buffer.alloc(Math.min(info.size, limit));
      const { bytesRead } = await file.read(content, 0, content.length, start);
      signal?.throwIfAborted();
      if (start === 0) return content.toString("utf8", 0, bytesRead);
      const newline = content.indexOf(10);
      return newline < 0 ? "" : content.toString("utf8", newline + 1, bytesRead);
    } finally { await file.close(); }
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof PcTargetExecutorError) throw error;
    if (["EACCES", "EPERM", "ELOOP"].includes((error as NodeJS.ErrnoException).code ?? "")) denied();
    unavailable();
  }
}

export function safeVersion(text: string): string {
  const version = text.trim();
  if (version.length > 96 || !versionPattern.test(version)) unavailable();
  return version;
}

export abstract class LocalPcTargetExecutor implements PcTargetExecutor {
  protected readonly services: ReadonlySet<string>;
  protected readonly restartable: ReadonlySet<string>;
  private readonly sources = new Map<string, { path: string; fields: readonly string[] }>();
  private readonly versions = new Map<string, string>();

  protected constructor(config: LocalPcTargetExecutorOptions, private readonly platform: PcPlatformV1) {
    this.restartable = new Set(config.restartServiceNames);
    this.services = new Set([...(config.serviceNames ?? []), ...this.restartable]);
    for (const [key, source] of Object.entries(config.logSources ?? {})) this.sources.set(key, source);
    for (const [key, path] of Object.entries(config.softwareVersionFiles ?? {})) this.versions.set(key, path);
  }

  abstract describe(signal?: AbortSignal): Promise<PcTargetDescription>;
  abstract readProcessService(input: { serviceName?: string; signal?: AbortSignal }): Promise<JsonValue>;
  abstract restartService(input: { serviceName: string; signal?: AbortSignal }): Promise<void>;
  protected abstract systemVersion(signal?: AbortSignal): Promise<string>;

  async readInventory(signal?: AbortSignal): Promise<JsonValue> {
    const { hostname: name, platform, architecture, osVersion } = await this.describe(signal);
    return { hostname: name, platform, ...(architecture && { architecture }), ...(osVersion && { osVersion }),
      cpuCount: availableParallelism(), memoryBytes: totalmem() };
  }

  async readNetwork(signal?: AbortSignal): Promise<JsonValue> {
    signal?.throwIfAborted();
    return { interfaces: Object.entries(networkInterfaces()).map(([name, addresses]) => ({
      name, families: [...new Set((addresses ?? []).map(info => info.family))].sort(),
      loopback: (addresses ?? []).some(info => info.internal),
    })).sort((a, b) => a.name.localeCompare(b.name)) };
  }

  async readLogs(input: { source: string; tail?: number; signal?: AbortSignal }): Promise<JsonValue> {
    const source = this.sources.get(input.source);
    if (!source) denied();
    const tail = input.tail ?? 20;
    if (!Number.isInteger(tail) || tail < 1 || tail > 200) denied();
    const content = await readSlice(source.path, 64 * 1024, true, input.signal);
    const lines = content.split(/\r?\n/).filter(Boolean).slice(-tail);
    const entries = lines.map(line => {
      let parsed: unknown;
      try { parsed = JSON.parse(line); } catch (error) { if (error instanceof SyntaxError) unavailable(); throw error; }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) unavailable();
      const row = parsed as Record<string, unknown>;
      return Object.fromEntries(source.fields.filter(field => Object.hasOwn(row, field))
        .map(field => [field, row[field]] as const)
        .filter((item): item is readonly [string, string | number | boolean | null] =>
          item[1] === null || typeof item[1] === "string" || typeof item[1] === "boolean" || typeof item[1] === "number"));
    });
    return { source: input.source, entries };
  }

  async readSoftwareVersion(input: { productId: string; signal?: AbortSignal }): Promise<JsonValue> {
    const file = this.versions.get(input.productId);
    const version = input.productId === this.platform ? await this.systemVersion(input.signal)
      : file ? safeVersion(await readSlice(file, 256, false, input.signal)) : denied();
    return { productId: input.productId, version };
  }
}
