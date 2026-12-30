import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { hostname, machine, release } from "node:os";
import { win32 } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { JsonValue } from "@ling-stack/contracts";
import {
  LocalPcTargetExecutor, denied, parseLocalPcTargetExecutorOptions, safeVersion, unavailable,
  type LocalPcTargetExecutorOptions,
} from "./device-pc-local.js";
import { PcTargetExecutorError } from "./device-pc.js";

export type WindowsPcTargetExecutorOptions = LocalPcTargetExecutorOptions;

// The kernel resolves SystemRoot independently of PATH, the working directory and user configuration.
const systemDirectory = "\\\\?\\GLOBALROOT\\SystemRoot\\System32";
const servicePattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/u;
const reservedDevice = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]) *(?:\.|$)/iu;

function localFile(path: string): boolean {
  return /^[A-Za-z]:\\/u.test(path) && win32.normalize(path) === path && path.slice(3).split("\\").every(
    part => part.length > 0 && !/[<>:"/|?*\x00-\x1f\x7f]|[ .]$/u.test(part) && !reservedDevice.test(part),
  );
}

export function parseWindowsPcTargetExecutorOptions(value: unknown): WindowsPcTargetExecutorOptions {
  const config = parseLocalPcTargetExecutorOptions(value, "windows", name => servicePattern.test(name), localFile);
  const names = new Set([...(config.serviceNames ?? []), ...(config.restartServiceNames ?? [])]);
  if (new Set([...names].map(name => name.toLowerCase())).size !== names.size) {
    throw new TypeError("Windows service names must be unique ignoring case");
  }
  return config;
}

function systemOutput(binary: "reg.exe" | "whoami.exe" | "sc.exe", args: string[], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    childProcess.execFile(win32.join(systemDirectory, binary), args, {
      cwd: systemDirectory, env: { SystemRoot: process.env.SystemRoot }, encoding: "utf8",
      shell: false, windowsHide: true, signal, timeout: 8_000, maxBuffer: 64 * 1024,
    }, (error, stdout) => {
      if (signal?.aborted) return reject(signal.reason);
      if (!error) return resolve(stdout);
      const accessDenied = error.code === "EACCES" || error.code === "EPERM" || error.code === 5;
      reject(new PcTargetExecutorError(error.killed ? "timeout" : accessDenied ? "permission_denied" : "service_unavailable"));
    });
  });
}

const states = ["", "STOPPED", "START_PENDING", "STOP_PENDING", "RUNNING", "CONTINUE_PENDING", "PAUSE_PENDING", "PAUSED"];

async function serviceStatus(name: string, signal?: AbortSignal) {
  const output = await systemOutput("sc.exe", ["queryex", name], signal);
  const lines = output.split(/\r?\n/u).map(line => line.trim());
  const field = (pattern: RegExp) => {
    const matches = lines.filter(line => pattern.test(line));
    if (matches.length !== 1) unavailable();
    return matches[0].replace(pattern, "");
  };
  const service = field(/^SERVICE_NAME\s*:\s*/u);
  const type = field(/^TYPE\s*:\s*/u);
  const state = /^([1-7])\s+([A-Z_]+)$/u.exec(field(/^STATE\s*:\s*/u));
  const pidText = field(/^PID\s*:\s*/u);
  const pid = Number(pidText);
  if (service !== name || !/^(?:10\s+WIN32_OWN_PROCESS|20\s+WIN32_SHARE_PROCESS)$/u.test(type)
    || !state || states[Number(state[1])] !== state[2] || !/^\d+$/u.test(pidText) || pid > 0xffffffff
    || (state[2] === "RUNNING" && pid === 0)) unavailable();
  return { state: state[2], pid };
}

async function waitForService(name: string, pending: string, expected: string, signal: AbortSignal): Promise<void> {
  while (true) {
    const { state } = await serviceStatus(name, signal);
    if (state === expected) return;
    if (state !== pending) unavailable();
    await delay(100, undefined, { signal });
  }
}

export class WindowsPcTargetExecutor extends LocalPcTargetExecutor {
  constructor(options: WindowsPcTargetExecutorOptions = {}) {
    if (process.platform !== "win32") throw new PcTargetExecutorError("service_unavailable", "This executor requires Windows");
    super(parseWindowsPcTargetExecutorOptions(options), "windows");
  }

  protected async systemVersion(signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    return safeVersion(release());
  }

  async describe(signal?: AbortSignal) {
    const [registry, user] = await Promise.all([
      systemOutput("reg.exe", ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid", "/reg:64"], signal),
      systemOutput("whoami.exe", ["/user", "/fo", "csv", "/nh"], signal),
    ]);
    const id = /^\s*MachineGuid\s+REG_SZ\s+([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\s*$/imu.exec(registry)?.[1]?.toLowerCase();
    const sid = /^"[^"\r\n]+","(S-1-\d+(?:-\d+)+)"$/u.exec(user.trim())?.[1];
    if (!id || /^0{8}(?:-0{4}){3}-0{12}$/u.test(id) || !sid) unavailable();
    const stableId = createHash("sha256").update(JSON.stringify(["windows-user-executor", id, sid])).digest("hex");
    const name = hostname();
    return { stableId, displayName: name, hostname: name, platform: "windows" as const, architecture: machine(), osVersion: await this.systemVersion(signal) };
  }

  async readProcessService(input: { serviceName?: string; signal?: AbortSignal }): Promise<JsonValue> {
    input.signal?.throwIfAborted();
    const name = input.serviceName;
    if (name === undefined) return { services: [...this.services].sort() };
    if (!this.services.has(name)) denied();
    const { state, pid } = await serviceStatus(name, input.signal);
    return { serviceName: name, state: state === "RUNNING" ? "running" : "not_running", ...(pid ? { pid } : {}) };
  }

  async restartService(input: { serviceName: string; signal?: AbortSignal }): Promise<void> {
    const name = input.serviceName;
    if (!this.restartable.has(name)) denied();
    const deadline = AbortSignal.timeout(8_000);
    const signal = input.signal ? AbortSignal.any([input.signal, deadline]) : deadline;
    if ((await serviceStatus(name, signal)).state !== "RUNNING") denied();
    await systemOutput("sc.exe", ["stop", name], signal);
    try {
      await waitForService(name, "STOP_PENDING", "STOPPED", signal);
      await systemOutput("sc.exe", ["start", name], signal);
      await waitForService(name, "START_PENDING", "RUNNING", signal);
    } catch (error) {
      // After SCM accepted the stop, even access denial on the next command is a partial effect.
      if (error instanceof PcTargetExecutorError && error.code === "permission_denied") unavailable();
      throw error;
    }
  }
}
