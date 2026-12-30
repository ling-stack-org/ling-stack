import { createHash } from "node:crypto";
import { hostname, machine, release } from "node:os";
import type { JsonValue } from "@ling-stack/contracts";
import { PcTargetExecutorError } from "./device-pc.js";
import {
  LocalPcTargetExecutor, denied, labelPattern, parseLocalPcTargetExecutorOptions, readSlice, systemOutput, unavailable,
  type LocalPcTargetExecutorOptions,
} from "./device-pc-local.js";

export type LinuxPcTargetExecutorOptions = LocalPcTargetExecutorOptions;

export function parseLinuxPcTargetExecutorOptions(value: unknown): LinuxPcTargetExecutorOptions {
  return parseLocalPcTargetExecutorOptions(value, "linux",
    name => name.length <= 128 && name.endsWith(".service") && labelPattern.test(name));
}

interface LinuxPcHost {
  readonly platform: NodeJS.Platform;
  readonly getuid?: () => number;
  readonly geteuid?: () => number;
  readonly machineId: (signal?: AbortSignal) => Promise<string>;
  readonly systemOutput: typeof systemOutput;
}

const localHost: LinuxPcHost = {
  get platform() { return process.platform; },
  getuid: process.getuid,
  geteuid: process.geteuid,
  machineId: signal => readSlice("/etc/machine-id", 64, false, signal),
  systemOutput,
};

const userArgs = ["--user", "--no-pager", "--no-ask-password"];
const properties = ["Id", "LoadState", "ActiveState", "SubState", "MainPID"];

function serviceStatus(serviceName: string, output: string): JsonValue {
  const fields = new Map<string, string>();
  for (const line of output.trimEnd().split("\n")) {
    const [key, value, extra] = line.split("=");
    if (!properties.includes(key) || fields.has(key) || !value || extra !== undefined) unavailable();
    fields.set(key, value);
  }
  if (fields.size !== properties.length || fields.get("Id") !== serviceName || fields.get("LoadState") !== "loaded") unavailable();
  const pid = fields.get("MainPID")!;
  if (!/^(?:0|[1-9][0-9]{0,9})$/u.test(pid) || Number(pid) > 2147483647) unavailable();
  // A oneshot unit with RemainAfterExit can be active without a running process.
  const running = fields.get("ActiveState") === "active" && fields.get("SubState") === "running";
  if (running && pid === "0") unavailable();
  return running ? { serviceName, state: "running", pid: Number(pid) } : { serviceName, state: "not_running" };
}

export class LinuxPcTargetExecutor extends LocalPcTargetExecutor {
  private readonly uid: number;

  constructor(options: LinuxPcTargetExecutorOptions = {}, private readonly host: LinuxPcHost = localHost) {
    if (host.platform !== "linux" || !host.getuid || !host.geteuid) {
      throw new PcTargetExecutorError("service_unavailable", "This executor requires Linux");
    }
    super(parseLinuxPcTargetExecutorOptions(options), "linux");
    this.uid = host.getuid();
  }

  protected async systemVersion(signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    const version = release();
    if (!/^[0-9][0-9A-Za-z._+-]{0,95}$/u.test(version)) unavailable();
    return version;
  }

  async describe(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const id = (await this.host.machineId(signal)).trim();
    if (!/^[0-9a-f]{32}$/u.test(id) || /^0{32}$/u.test(id)) unavailable();
    const stableId = createHash("sha256").update(JSON.stringify(["linux-user-executor", id, this.uid])).digest("hex");
    const name = hostname();
    return { stableId, displayName: name, hostname: name, platform: "linux" as const, architecture: machine(),
      osVersion: await this.systemVersion(signal) };
  }

  private systemctl(args: string[], signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    if (this.uid <= 0 || this.uid !== this.host.getuid?.() || this.uid !== this.host.geteuid?.()) denied();
    // Only contact the bound user's local systemd manager, ignoring inherited bus and pager settings.
    return this.host.systemOutput("/usr/bin/systemctl", [...userArgs, ...args], signal, "/run/user/" + this.uid);
  }

  async readProcessService(input: { serviceName?: string; signal?: AbortSignal }): Promise<JsonValue> {
    input.signal?.throwIfAborted();
    const name = input.serviceName;
    if (name === undefined) return { services: [...this.services].sort() };
    if (!this.services.has(name)) denied();
    const output = await this.systemctl(["show", "--property=" + properties.join(","), "--", name], input.signal);
    return serviceStatus(name, output);
  }

  async restartService(input: { serviceName: string; signal?: AbortSignal }): Promise<void> {
    if (!this.restartable.has(input.serviceName)) denied();
    await this.systemctl(["restart", "--", input.serviceName], input.signal);
  }
}
