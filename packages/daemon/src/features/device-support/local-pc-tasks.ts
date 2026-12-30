import { createHash } from "node:crypto";
import type { JsonValue } from "@ling-stack/contracts";
import {
  DeviceCapabilityBroker, PcAdapter, PcAdapterError, type LocalPcTargetExecutorOptions, type PcPlatformV1,
  type PcTargetExecutor, LinuxPcTargetExecutor, MacosPcTargetExecutor, WindowsPcTargetExecutor,
  parseLinuxPcTargetExecutorOptions, parseMacosPcTargetExecutorOptions, parseWindowsPcTargetExecutorOptions,
  devicePlaybookEvidenceExpiry, PC_SOFTWARE_DIAGNOSIS_PLAYBOOK_V1,
} from "@ling-stack/core";
import { diagnoseLocalDevice } from "./local-device-playbook.js";
import { HttpError } from "../../errors.js";
import { LocalOperatorDeviceTasks } from "./local-operator-device-tasks.js";
import { readPrivateDeviceFile } from "./private-device-file.js";

function invalid(): never {
  throw new HttpError(400, "invalid_request", "Select a discovered local PC, capability and configured resource.");
}

const platforms = [
  { platform: "macos", host: "darwin", label: "macOS", key: "LING_STACK_MACOS_PC_CONFIG",
    parse: parseMacosPcTargetExecutorOptions, Executor: MacosPcTargetExecutor },
  { platform: "linux", host: "linux", label: "Linux", key: "LING_STACK_LINUX_PC_CONFIG",
    parse: parseLinuxPcTargetExecutorOptions, Executor: LinuxPcTargetExecutor },
  { platform: "windows", host: "win32", label: "Windows", key: "LING_STACK_WINDOWS_PC_CONFIG_JSON",
    parse: parseWindowsPcTargetExecutorOptions, Executor: WindowsPcTargetExecutor },
] as const;

export const localPcRoutes = platforms.map(({ platform }) => platform + "-pc");

export class LocalPcTasks {
  private readonly adapter: PcAdapter;
  private readonly tasks: LocalOperatorDeviceTasks;
  private readonly scope: string;
  readonly route: string;

  static fromEnvironment(broker: DeviceCapabilityBroker, env = process.env): LocalPcTasks | undefined {
    // PcAdapter has one local adapter ID. Never let a second enrollment replace its authority.
    const selected = platforms.filter(({ key }) => env[key]);
    if (!selected.length) return undefined;
    const spec = selected[0]!;
    if (selected.length !== 1 || spec.host !== process.platform) {
      throw new Error("Configure only the local PC executor for the current operating system.");
    }
    const value = env[spec.key]!;
    // Windows receives an allowlist directly from the trusted launcher. It has no POSIX owner/mode check.
    const source = spec.platform === "windows" ? value : readPrivateDeviceFile(value, 65_536);
    if (Buffer.byteLength(source) > 65_536) throw new Error("Local PC configuration exceeds 64 KiB.");
    const config = spec.parse(JSON.parse(source));
    return new LocalPcTasks(broker, spec.platform, spec.label, config, new spec.Executor(config));
  }

  private constructor(
    private readonly broker: DeviceCapabilityBroker,
    private readonly platform: PcPlatformV1,
    label: string,
    private readonly config: LocalPcTargetExecutorOptions,
    executor: PcTargetExecutor,
  ) {
    this.route = platform + "-pc";
    this.scope = this.route + ":" + createHash("sha256").update(JSON.stringify(config)).digest("hex");
    this.tasks = new LocalOperatorDeviceTasks(broker, this.scope, "pc-local", label + " PC");
    this.adapter = new PcAdapter({
      executor, allowedServiceNames: config.restartServiceNames ?? [],
      now: broker.now,
      authorizeRequest: (request, phase) => {
        if (!this.tasks.permits(request, phase)) throw new PcAdapterError("permission_denied", "The PC action is outside the current authorization.");
      },
      recordObservation: (request, source, value, phase) => {
        const at = broker.now();
        const id = "pc-observation:" + createHash("sha256").update(JSON.stringify([request.taskId, request.actionId, phase])).digest("hex");
        broker.store.appendObservation(request.taskId, { id, subjectId: request.targetDeviceId, source, value,
          observedAt: at, receivedAt: at, freshnessUntil: devicePlaybookEvidenceExpiry(source, at, request.approval?.expiresAt ?? at), quality: "good", redactionClass: "sensitive",
          provenance: [request.capabilitySnapshotId, request.actionId, phase] }, at);
        return id;
      },
    });
    broker.registerAdapter(this.adapter);
  }

  diagnose(input: unknown) {
    return diagnoseLocalDevice(this.broker, this.scope, PC_SOFTWARE_DIAGNOSIS_PLAYBOOK_V1, input);
  }

  async discover() {
    const { profile, snapshot } = await this.tasks.discover(this.adapter, "local://" + this.platform);
    return { deviceId: profile.device.id, label: profile.device.displayName, connectionRevision: snapshot.connectionRevision,
      snapshotId: snapshot.snapshotId, expiresAt: snapshot.freshnessUntil, capabilities: snapshot.capabilities.map(c => c.id),
      serviceNames: [...new Set([...(this.config.serviceNames ?? []), ...(this.config.restartServiceNames ?? [])])],
      restartServiceNames: this.config.restartServiceNames ?? [], logSources: Object.keys(this.config.logSources ?? {}),
      softwareProducts: [this.platform, ...Object.keys(this.config.softwareVersionFiles ?? {})] };
  }

  prepare(value: unknown) {
    if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
    const body = value as Record<string, unknown>;
    if (Object.keys(body).some(key => !["deviceId", "requestId", "connectionRevision", "capabilityId", "input"].includes(key))) invalid();
    const { deviceId, requestId, connectionRevision, capabilityId, input } = body;
    if (typeof deviceId !== "string" || !/^pc:[a-f0-9]{24}$/.test(deviceId) || typeof requestId !== "string"
      || !/^[a-zA-Z0-9_-]{1,96}$/.test(requestId) || typeof connectionRevision !== "string" || !/^pc:[a-f0-9]{24}$/.test(connectionRevision)
      || typeof capabilityId !== "string" || !input || typeof input !== "object" || Array.isArray(input)) invalid();
    const args = input as Record<string, unknown>;
    const normalizedInput = this.select(capabilityId, args);
    const restart = capabilityId === "pc.repair.restart_service";
    return this.tasks.prepare({ deviceId, requestId, connectionRevision, capabilityId, normalizedInput, readOnly: !restart,
      ...(restart && { expectedVerification: { serviceName: args.serviceName as string, state: "running" } }) });
  }

  private select(id: string, args: Record<string, unknown>): JsonValue {
    const keys = Object.keys(args);
    switch (id) {
      case "pc.observe.inventory":
      case "pc.observe.network":
        if (keys.length !== 0) invalid();
        return {};
      case "pc.observe.process_service":
      case "pc.repair.restart_service": {
        const service = args.serviceName;
        if (keys.length !== 1 || typeof service !== "string") invalid();
        const readable = id === "pc.observe.process_service" && this.config.serviceNames?.includes(service);
        if (!readable && !this.config.restartServiceNames?.includes(service)) invalid();
        return { serviceName: service };
      }
      case "pc.observe.logs": {
        const { source, tail } = args;
        if (typeof source !== "string" || !Object.hasOwn(this.config.logSources ?? {}, source)
          || keys.some(key => key !== "source" && key !== "tail")
          || (tail !== undefined && (typeof tail !== "number" || !Number.isInteger(tail) || tail < 1 || tail > 200))) invalid();
        return tail === undefined ? { source } : { source, tail: tail as number };
      }
      case "pc.observe.software_version": {
        const product = args.productId;
        if (keys.length !== 1 || typeof product !== "string" || (product !== this.platform && !Object.hasOwn(this.config.softwareVersionFiles ?? {}, product))) invalid();
        return { productId: product };
      }
      default: return invalid();
    }
  }

  get(taskId: string) { return this.tasks.get(taskId); }

  approve(taskId: string, binding: unknown) { return this.tasks.approve(taskId, binding); }
}
