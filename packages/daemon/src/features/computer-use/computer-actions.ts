import { createHash, randomUUID } from "node:crypto";
import {
  COMPUTER_LIMITS, parseComputerActionEvidence,
  type ComputerActionError, type ComputerActionEvidence, type ComputerActionReceipt,
} from "@ling-stack/contracts";
import type { PiRunnerMcpToolCallResult as Result } from "@ling-stack/runner-pi";
import type { McpBrokerOptions } from "../../context.js";
import { isComputerMutation, prepareComputerAction, providerData, verifyComputerAction } from "./action-adapter.js";
import { ComputerActionFailure, ComputerSnapshotCache, record, type ComputerScope, type Observation } from "./snapshot-cache.js";
import { LockedControlActionDeniedError } from "./locked-control-registry.js";

type Execution = NonNullable<McpBrokerOptions["lockedControlExecution"]>;
type Target = Pick<Observation, "pid" | "window">;
export interface ComputerActionOwner {
  assertActive(execution: Execution, target?: Target): void;
  publish(execution: Execution, evidence: ComputerActionEvidence, result?: Result): void;
}

interface Call {
  readonly options: McpBrokerOptions;
  readonly name: string;
  readonly input: unknown;
  readonly generation: string;
  readonly assertCurrent: () => void;
  readonly dispatch: (name: string, args: unknown, binding?: Target & { readonly expires: number; readonly token?: string }) => Promise<Result>;
}

function errorCode(error: unknown): ComputerActionError["code"] {
  if (error instanceof ComputerActionFailure) return error.code;
  if (error instanceof LockedControlActionDeniedError) return "locked_control_denied";
  if (error instanceof Error) {
    switch (error.message) {
      case "cua_desktop_lease_unavailable":
      case "cua_desktop_lease_stale":
      case "cua_driver_workspace_mismatch": return error.message;
      case "mcp_result_authority_stale": return "authority_rotated";
    }
  }
  return "provider_error";
}

function providerError(result: Result): ComputerActionError["code"] {
  const data = providerData(result);
  if (data.code === "stale_observation" || data.code === "stale_element_token" ||
    result.content.some(c => c.type === "text" && /\bstale\b/i.test(c.text.slice(0, 256)))) return "stale_observation";
  return data.code === "element_not_found" ? "element_not_found" : "provider_error";
}

function actionResult(receipt: ComputerActionReceipt): Result {
  return { content: [{ type: "text", text: JSON.stringify(receipt) }], details: { receipt }, isError: !receipt.accepted };
}

const observations = new Set(["get_window_state", "list_apps", "list_windows", "get_desktop_state", "get_accessibility_tree"]);

/** Serialize the provider's observation lineage, including the asynchronous client acquisition. */
export class ComputerActions {
  private readonly cache = new ComputerSnapshotCache();
  private busy = false;
  private readonly completed = new Map<string, { digest: string; evidence: ComputerActionEvidence }>();

  constructor(private readonly owner?: ComputerActionOwner) {}

  async call(call: Call): Promise<Result> {
    const { name, options } = call;
    const execution = options.lockedControlExecution;
    const mutation = isComputerMutation(name);
    // Private descriptor ownership probes use list_windows without a Run.
    if (!mutation && (!observations.has(name) || (!execution && name === "list_windows"))) {
      return call.dispatch(name, call.input);
    }
    const owner = this.owner;
    if (!execution || !owner || !execution.toolCallId || execution.runId !== options.runId
      || execution.toolCallId !== options.toolCallId || execution.computerUseSessionId !== "computer_use_" + execution.runId) {
      throw new ComputerActionFailure("authority_rotated");
    }
    const scope = { session: execution.computerUseSessionId, generation: call.generation };
    const assertApproval = () => {
      if (execution.defaultApproval === "deny" || (execution.defaultApproval === "ask" && !execution.approvalId && !execution.policyAllowed)) {
        throw new ComputerActionFailure("approval_revoked");
      }
    };
    let boundTarget: Target | undefined;
    const check = () => {
      options.signal?.throwIfAborted();
      call.assertCurrent();
      owner.assertActive(execution, boundTarget);
    };
    if (!mutation) {
      if (this.busy) throw new ComputerActionFailure("action_in_progress");
      this.busy = true;
      try {
        check();
        assertApproval();
        return await this.observe(call, scope, check);
      } finally { this.busy = false; }
    }
    const actionId = createHash("sha256").update(JSON.stringify([scope.session, execution.toolCallId])).digest("hex");
    const digest = createHash("sha256").update(JSON.stringify([name, call.input, call.generation])).digest("hex");
    const previous = this.completed.get(actionId);
    if (previous) {
      check();
      if (previous.digest !== digest) throw new ComputerActionFailure("invalid_request");
      return actionResult(previous.evidence);
    }
    if (this.busy) throw new ComputerActionFailure("action_in_progress");
    this.busy = true;
    const base = { schemaVersion: 1 as const, actionId, auditId: randomUUID() };
    try {
      let receipt: ComputerActionReceipt;
      let result: Result | undefined;
      try {
        check();
        assertApproval();
        const before = this.cache.current(scope);
        const { request, args } = prepareComputerAction(name, call.input, actionId, before, execution.approvalId);
        if (!before) throw new ComputerActionFailure("stale_observation");
        const element = this.cache.resolveElement(scope, request, args);
        boundTarget = { pid: before.pid, window: before.window };
        if (element) args.element_index = element.nativeIndex;
        // An interrupted or failed write may still have reached the desktop.
        this.cache.forget();
        check();
        result = await call.dispatch(name, args, { ...boundTarget, expires: before.expires, token: element?.token });
        check();
        if (result.isError) throw new ComputerActionFailure(providerError(result));
        const output = { ...providerData(result) };
        const after = await this.readback(call, scope, before, output, check);
        check();
        const delivery = output.delivery;
        receipt = { ...base, accepted: true, verification: verifyComputerAction(request, output, before, after),
          ...(delivery === "background" || delivery === "foreground" ? { delivery } : {}),
          ...(after ? { snapshot: after.snapshot, treeDiff: after.snapshot.treeDiff } : {}) };
      } catch (error) {
        options.signal?.throwIfAborted();
        if (result || error instanceof LockedControlActionDeniedError || errorCode(error) === "authority_rotated") {
          this.cache.forget();
        }
        receipt = { ...base, accepted: false, verification: "rejected", error: { code: errorCode(error) } };
      }
      const evidence = parseComputerActionEvidence(receipt);
      if (!evidence) throw new ComputerActionFailure("invalid_request");
      owner.publish(execution, evidence, receipt.accepted ? result : undefined);
      this.completed.set(actionId, { digest, evidence });
      if (this.completed.size > 2048) this.completed.delete(this.completed.keys().next().value!);
      return actionResult(receipt);
    } finally { this.busy = false; }
  }

  private async observe(call: Call, scope: ComputerScope, check: () => void): Promise<Result> {
    const args = record(call.input) ? structuredClone(call.input) : {};
    const previous = this.cache.current(scope);
    this.cache.forget();
    const window = call.name === "get_window_state";
    const result = await call.dispatch(call.name, window ? { ...args,
      max_elements: Math.min(typeof args.max_elements === "number" ? args.max_elements : COMPUTER_LIMITS.elements, COMPUTER_LIMITS.elements),
    } : args);
    check();
    if (result.isError) return { isError: true, content: [{ type: "text", text: providerError(result) }] };
    const data = providerData(result);
    if (window && (!args.pid || !args.window_id || data.pid !== args.pid
      || String(data.window_id) !== String(args.window_id) || !Array.isArray(data.elements))) {
      throw new ComputerActionFailure("provider_error");
    }
    const execution = call.options.lockedControlExecution;
    const allowReadback = window && execution?.defaultApproval === "allow" && !execution.approvalId
      && args.query === undefined && args.max_depth === undefined && args.max_elements === undefined && args.capture_mode === undefined;
    const { snapshot } = this.cache.remember(scope, args, window ? data : {}, previous, allowReadback);
    const text = { type: "text" as const, text: JSON.stringify({ snapshotId: snapshot.snapshotId,
      snapshotRevision: snapshot.revision, snapshot }) };
    // Discovery results are still consumed by the existing private preview descriptor producer.
    if (!window && call.name !== "get_desktop_state") {
      return { ...result, content: [...result.content.filter(item => item.type === "text"), text] };
    }
    return { content: [text], details: { snapshot } };
  }

  private async readback(call: Call, scope: ComputerScope, before: Observation, output: Record<string, unknown>,
    check: () => void): Promise<Observation | undefined> {
    if (!before.window || !before.pid) return;
    const target = { pid: before.pid, window_id: before.window, ...(before.session ? { session: before.session } : {}) };
    if (!record(output.post_snapshot) && before.allowReadback && call.options.assertComputerReadbackAllowed) {
      call.options.assertComputerReadbackAllowed();
      let result: Result;
      try {
        result = await call.dispatch("get_window_state", { ...target, include_screenshot: false,
          max_elements: COMPUTER_LIMITS.elements });
      } catch (error) {
        check();
        call.options.assertComputerReadbackAllowed();
        if (errorCode(error) !== "provider_error") throw error;
        return;
      }
      check();
      call.options.assertComputerReadbackAllowed();
      if (!result.isError) output.post_snapshot = providerData(result);
    }
    const data = output.post_snapshot;
    if (!record(data) || !Array.isArray(data.elements) || data.pid !== before.pid
      || String(data.window_id) !== String(before.window)) return;
    try {
      return this.cache.remember(scope, target, data, before, before.allowReadback);
    } catch (error) {
      if (!(error instanceof ComputerActionFailure) || error.code !== "provider_error") throw error;
      return;
    }
  }
}
