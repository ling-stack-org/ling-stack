import { createHash } from "node:crypto";
import { isIP, isIPv4 } from "node:net";
import type { JsonValue } from "@ling-stack/contracts";
import {
  DeviceCapabilityBroker, LinuxSshAdapter, LinuxSshAdapterError, LinuxSshCommandTargetExecutor,
  LinuxSshTargetExecutorError, parseLinuxSshTargetExecutorOptions, type LinuxSshCommandRunner,
} from "@ling-stack/core";
import { HttpError } from "../../errors.js";
import { LocalOperatorDeviceTasks } from "./local-operator-device-tasks.js";
import { readPrivateDeviceFile } from "./private-device-file.js";

const network = "linux.observe.network";
const reachability = "linux.observe.reachability";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function enrollment(path: string) {
  let raw: unknown;
  try {
    raw = JSON.parse(readPrivateDeviceFile(path, 65_536));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new TypeError("Invalid Linux SSH configuration JSON.");
  }
  if (!record(raw) || "runner" in raw) throw new TypeError("Invalid Linux SSH configuration.");
  const { probeTargets = [], ...ssh } = raw;
  const options = parseLinuxSshTargetExecutorOptions(ssh);
  const { identityFile, knownHostsFile } = options;
  if (!identityFile || !knownHostsFile || !new URL(options.connectionRef).username ||
    [identityFile, knownHostsFile].some(file => !/^\/[a-zA-Z0-9_./-]+$/u.test(file))) {
    throw new TypeError("Linux SSH requires a user, private identity and dedicated known hosts file.");
  }
  if (!Array.isArray(probeTargets) || probeTargets.length > 32) throw new TypeError("Invalid Linux SSH probe targets.");
  const targets = probeTargets.map((target: unknown) => {
    if (!record(target) || Object.keys(target).length !== 2 || typeof target.host !== "string" || !isIPv4(target.host)
      || typeof target.port !== "number" || !Number.isInteger(target.port) || target.port < 1 || target.port > 65_535) {
      throw new TypeError("Each Linux probe requires an IPv4 address and a TCP port.");
    }
    return { host: target.host, port: target.port };
  });
  const scope = "linux-ssh:" + createHash("sha256").update(JSON.stringify([
    options, targets, readPrivateDeviceFile(identityFile, 65_536), readPrivateDeviceFile(knownHostsFile, 65_536),
  ])).digest("hex");
  return { options, targets, scope };
}

function invalid(): never {
  throw new HttpError(400, "invalid_request", "Select the discovered Linux device and an enrolled read operation.");
}

function interfaceSummary(value: JsonValue): JsonValue {
  if (!record(value) || !Array.isArray(value.interfaces) || value.interfaces.length > 256) {
    throw new LinuxSshTargetExecutorError("service_unavailable");
  }
  const interfaces = value.interfaces.map((item: unknown) => {
    if (!record(item) || typeof item.ifname !== "string" || !/^[A-Za-z0-9_.:-]{1,15}$/u.test(item.ifname)
      || typeof item.operstate !== "string" || !/^[A-Z_]{1,24}$/u.test(item.operstate)
      || (item.addr_info !== undefined && !Array.isArray(item.addr_info))) {
      throw new LinuxSshTargetExecutorError("service_unavailable");
    }
    const addresses = (item.addr_info ?? []).map((entry: unknown) => {
      if (!record(entry) || typeof entry.local !== "string" || !isIP(entry.local)) {
        throw new LinuxSshTargetExecutorError("service_unavailable");
      }
      return entry.local;
    });
    return { name: item.ifname, state: item.operstate, addresses };
  });
  const summary = { interfaces };
  if (Buffer.byteLength(JSON.stringify(summary)) > 128 * 1024) throw new LinuxSshTargetExecutorError("service_unavailable");
  return summary;
}

export class LinuxSshTasks {
  private readonly config;
  private readonly adapter: LinuxSshAdapter;
  private readonly tasks: LocalOperatorDeviceTasks;

  constructor(private readonly path: string, broker: DeviceCapabilityBroker, runner?: LinuxSshCommandRunner) {
    this.config = enrollment(path);
    this.tasks = new LocalOperatorDeviceTasks(broker, this.config.scope, "linux-ssh", "Linux SSH");
    this.adapter = new LinuxSshAdapter({
      executor: new LinuxSshCommandTargetExecutor({ ...this.config.options, runner }),
      allowReachability: this.config.targets.length > 0,
      now: broker.now,
      authorizeRequest: request => {
        this.assertEnrolled();
        if (!this.tasks.permits(request, "execute") || !this.select(request.capabilityId, request.normalizedInput)) {
          throw new LinuxSshAdapterError("permission_denied", "Linux SSH action is outside the current authorization.");
        }
      },
      recordObservation: (request, result) => {
        const at = broker.now();
        const id = "linux-observation:" + createHash("sha256").update(JSON.stringify([request.taskId, request.actionId])).digest("hex");
        const value = request.capabilityId === network ? interfaceSummary(result) : result;
        broker.store.appendObservation(request.taskId, {
          id, subjectId: request.targetDeviceId, source: request.capabilityId, value, observedAt: at, receivedAt: at,
          freshnessUntil: request.approval!.expiresAt, quality: "good", redactionClass: "sensitive",
          provenance: [request.capabilitySnapshotId, request.actionId, "execute"],
        }, at);
        return id;
      },
    });
    broker.registerAdapter(this.adapter);
  }

  private assertEnrolled() {
    if (enrollment(this.path).scope !== this.config.scope) {
      throw new LinuxSshAdapterError("permission_denied", "The Linux SSH enrollment has changed.");
    }
  }

  async discover() {
    try {
      this.assertEnrolled();
      const { profile, snapshot } = await this.tasks.discover(this.adapter, "ssh://enrolled-linux");
      return { deviceId: profile.device.id, label: profile.device.displayName,
        connectionRevision: snapshot.connectionRevision, snapshotId: snapshot.snapshotId, expiresAt: snapshot.freshnessUntil,
        capabilities: snapshot.capabilities.map(c => c.id), probeTargets: this.config.targets };
    } catch (error) {
      if (error instanceof LinuxSshTargetExecutorError || error instanceof LinuxSshAdapterError) {
        throw new HttpError(502, error.code, "Linux SSH discovery failed. Check the enrollment and connection.");
      }
      throw error;
    }
  }

  prepare(body: unknown) {
    if (!record(body) || Object.keys(body).length !== 5) invalid();
    const { deviceId, requestId, connectionRevision, capabilityId, input } = body;
    if (typeof deviceId !== "string" || !/^linux:[a-f0-9]{24}$/u.test(deviceId)
      || typeof requestId !== "string" || !/^[a-zA-Z0-9_-]{1,96}$/u.test(requestId)
      || typeof connectionRevision !== "string" || !/^linux:[a-f0-9]{24}$/u.test(connectionRevision)
      || typeof capabilityId !== "string") invalid();
    const normalizedInput = this.select(capabilityId, input);
    if (!normalizedInput) invalid();
    return this.tasks.prepare({ deviceId, requestId, connectionRevision, capabilityId, normalizedInput, readOnly: true });
  }

  private select(capability: string, input: unknown): JsonValue | undefined {
    if (!record(input)) return;
    if (capability === network && Object.keys(input).length === 0) return {};
    if (capability === reachability && Object.keys(input).length === 2) {
      return this.config.targets.find(({ host, port }) => host === input.host && port === input.port);
    }
  }

  get(taskId: string) { return this.tasks.get(taskId); }

  approve(taskId: string, binding: unknown) { return this.tasks.approve(taskId, binding); }
}
