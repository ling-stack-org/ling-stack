import { createHash } from "node:crypto";
import { hostname, machine } from "node:os";
import type { JsonValue } from "@ling-stack/contracts";
import { PcTargetExecutorError } from "./device-pc.js";
import {
  LocalPcTargetExecutor, denied, labelPattern, parseLocalPcTargetExecutorOptions, safeVersion, systemOutput, unavailable,
  type LocalPcTargetExecutorOptions,
} from "./device-pc-local.js";

export type MacosPcTargetExecutorOptions = LocalPcTargetExecutorOptions;

export function parseMacosPcTargetExecutorOptions(value: unknown): MacosPcTargetExecutorOptions {
  return parseLocalPcTargetExecutorOptions(value, "macos", name => name.length <= 128 && labelPattern.test(name));
}

export class MacosPcTargetExecutor extends LocalPcTargetExecutor {
  private readonly uid: number;

  constructor(options: MacosPcTargetExecutorOptions = {}) {
    if (process.platform !== "darwin" || !process.getuid) throw new PcTargetExecutorError("service_unavailable", "This executor requires macOS");
    super(parseMacosPcTargetExecutorOptions(options), "macos");
    this.uid = process.getuid();
  }

  protected async systemVersion(signal?: AbortSignal): Promise<string> {
    return safeVersion(await systemOutput("/usr/bin/sw_vers", ["-productVersion"], signal));
  }

  async describe(signal?: AbortSignal) {
    const [registry, version] = await Promise.all([
      systemOutput("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], signal),
      this.systemVersion(signal),
    ]);
    const id = /"IOPlatformUUID"\s*=\s*"([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})"/iu.exec(registry)?.[1]?.toLowerCase();
    if (!id || /^0{8}(?:-0{4}){3}-0{12}$/u.test(id)) unavailable();
    const stableId = createHash("sha256").update(JSON.stringify(["macos-user-executor", id, this.uid])).digest("hex");
    const name = hostname();
    return { stableId, displayName: name, hostname: name, platform: "macos" as const, architecture: machine(), osVersion: version };
  }

  async readProcessService(input: { serviceName?: string; signal?: AbortSignal }): Promise<JsonValue> {
    input.signal?.throwIfAborted();
    if (input.serviceName === undefined) return { services: [...this.services].sort() };
    const name = input.serviceName;
    if (!this.services.has(name)) denied();
    const target = "gui/" + this.uid + "/" + name;
    const output = await systemOutput("/bin/launchctl", ["print", target], input.signal);
    const header = output.split("\n", 1)[0];
    if (header !== target + " = {") unavailable();
    const state = /^\tstate = ([^\r\n]+)$/mu.exec(output)?.[1];
    if (!state) unavailable();
    const pid = /^\tpid = ([1-9]\d*)$/mu.exec(output)?.[1];
    return { serviceName: name, state: state === "running" ? "running" : "not_running", ...(pid ? { pid: Number(pid) } : {}) };
  }

  async restartService(input: { serviceName: string; signal?: AbortSignal }): Promise<void> {
    if (!this.restartable.has(input.serviceName) || this.uid <= 0 || this.uid !== process.geteuid?.()) denied();
    await systemOutput("/bin/launchctl", ["kickstart", "-k", "gui/" + this.uid + "/" + input.serviceName], input.signal);
  }
}
